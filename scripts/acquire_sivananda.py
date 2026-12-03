"""Acquire original publisher files into a private, resumable local library."""

import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path
import posixpath
import re
import shutil
import sys
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urldefrag, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.robotparser import RobotFileParser
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

import sivananda_sources as sources

REPO = Path(__file__).resolve().parents[1]
DEFAULT_ROOT = REPO.parent / "crossleaf-data"
CATALOGUE_PATH = Path("catalogue/sivananda.json")
REPORT_PATH = Path("reports/sivananda-last-run.json")
HISTORICAL_TITLES = REPO / "data/sivananda-historical-titles.txt"
USER_AGENT = "CrossleafCorpus/1.0 (+https://github.com/yushirm/crossleaf)"
MAX_BYTES = 150 * 1024**2
CHUNK = 128 * 1024
TRANSIENT = {408, 425, 429, 500, 502, 503, 504}
REDIRECTS = {301, 302, 303, 307, 308}


class AcquisitionError(ValueError):
    pass


class IncompleteDownload(AcquisitionError):
    pass


class ManualRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def origin(url):
    parts = urlsplit(url)
    return f"{parts.scheme}://{parts.netloc}"


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class Client:
    def __init__(self, origins=sources.ORIGINS, interval=1.25, *, sleep=time.sleep):
        self.origins = origins
        self.interval = interval
        self.sleep = sleep
        self.next_request = 0.0
        self.deferred = {}
        self.robots = {}
        self.opener = build_opener(ManualRedirect())

    def authorize(self, url):
        parts = urlsplit(url)
        if origin(url) not in self.origins or parts.username or parts.password:
            raise AcquisitionError(f"URL is outside reviewed sources: {url}")

    def check_robots(self, url):
        host = origin(url)
        if host not in self.robots:
            parser = RobotFileParser(host + "/robots.txt")
            try:
                body, _ = self.page(parser.url, obey_robots=False)
            except ERRORS as error:
                if not isinstance(error, HTTPError) or error.code not in {404, 410}:
                    self.robots[host] = None
                    raise AcquisitionError(f"Cannot verify robots.txt for {host}: {error}") from error
                body = ""
            parser.parse(body.splitlines())
            self.robots[host] = parser
        parser = self.robots[host]
        if parser is None:
            raise AcquisitionError(f"robots.txt for {host} was unavailable earlier in this run")
        if not parser.can_fetch(USER_AGENT, url):
            raise AcquisitionError(f"Blocked by robots.txt: {url}")
        crawl_delay = parser.crawl_delay(USER_AGENT) or 0
        request_rate = parser.request_rate(USER_AGENT)
        seconds_per_request = request_rate.seconds / request_rate.requests if request_rate else 0
        return max(self.interval, crawl_delay, seconds_per_request)

    def open(self, url, obey_robots):
        visited = set()
        for _ in range(6):
            self.authorize(url)
            if url in visited:
                raise AcquisitionError(f"Publisher redirect loop at {url}")
            visited.add(url)
            retry_at = self.deferred.get(origin(url), 0)
            if retry_at - time.monotonic() > 60:
                raise AcquisitionError("Origin deferred by a long Retry-After; try on a later run")
            delay = self.check_robots(url) if obey_robots else self.interval
            self.sleep(max(0, max(self.next_request, retry_at) - time.monotonic()))
            self.next_request = time.monotonic() + delay
            request = Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
            try:
                response = self.opener.open(request, timeout=30)
            except HTTPError as error:
                location = error.headers.get("Location")
                error.close()
                if error.code not in REDIRECTS or not location:
                    raise
                url = urldefrag(urljoin(url, location)).url
                continue
            if response.status != 200:
                response.close()
                raise AcquisitionError(f"Unexpected HTTP status {response.status}")
            return response
        raise AcquisitionError("Too many redirects")

    def fetch(self, url, consume, *, obey_robots=True):
        for attempt in range(4):
            try:
                with self.open(url, obey_robots) as response:
                    return consume(response), response.url
            except HTTPError as error:
                if error.code not in TRANSIENT:
                    raise
                delay = retry_after(error.headers.get("Retry-After"))
                if delay and (attempt == 3 or delay > 60):
                    self.deferred[origin(error.geturl())] = time.monotonic() + delay
                if delay is not None and delay > 60:
                    raise AcquisitionError(f"HTTP {error.code}, server requested a {delay:.0f}s wait") from error
                if attempt == 3:
                    raise
            except (URLError, TimeoutError, ConnectionError, HTTPException, IncompleteDownload):
                if attempt == 3:
                    raise
                delay = None
            wait = max(2 ** (attempt + 1), delay or 0)
            print(f"  retry in {wait:.0f}s: {url}", flush=True)
            self.sleep(wait)

    def page(self, url, *, obey_robots=True):
        def consume(response):
            data = response.read(4 * 1024**2 + 1)
            if len(data) > 4 * 1024**2:
                raise AcquisitionError("Index exceeds 4 MiB")
            length = content_length(response)
            if length is not None and len(data) != length:
                raise IncompleteDownload("Index size differs from Content-Length")
            return decode_html(data, response.headers.get_content_charset())

        return self.fetch(url, consume, obey_robots=obey_robots)


def retry_after(value):
    if not value:
        return None
    if value.isdigit():
        return float(value)
    try:
        return max(0, (parsedate_to_datetime(value) - datetime.now(timezone.utc)).total_seconds())
    except (TypeError, ValueError, OverflowError):
        return None


def content_length(response):
    value = response.headers.get("Content-Length")
    return int(value) if value and value.isascii() and value.isdigit() else None


def decode_html(data, encoding=None):
    match = re.search(rb"charset\s*=\s*[\x22\x27]?([\w-]+)", data[:4096], re.I)
    bom = "utf-16" if data.startswith((b"\xff\xfe", b"\xfe\xff")) else None
    for codec in (bom, encoding, match[1].decode("ascii") if match else None, "utf-8-sig", "cp1252"):
        if codec:
            try:
                return data.decode(codec)
            except (LookupError, UnicodeError):
                continue
    return data.decode("latin-1")


def html_metadata(data, charset, title, *, frameset=False):
    markup = decode_html(data, charset)
    headings = sources.blocks("title", markup) + sources.blocks("h1", markup)
    if not headings or not re.search(r"</(?:body|html)\s*>", markup, re.I):
        raise AcquisitionError("HTML is missing a title or closing document tag")
    # Compare the publisher heading with the discovery title and known aliases.
    expected = sources.title_key(title)
    names = [sources.title_key(sources.visible(h)) for h in headings]
    if any(re.search(r"\b(?:page not found|service unavailable|access denied|just a moment)\b", name)
           for name in names):
        raise AcquisitionError("HTML contains a publisher error or access challenge")
    if not any(re.search(rf"(?:^| ){re.escape(expected)}(?: |$)", name) for name in names):
        raise AcquisitionError(f"HTML titles do not match {title!r}: {names[:3]}")
    start = re.search(r'<div class="post-content"[^>]*>|<main\b[^>]*>', markup, re.I)
    start = start or re.search(r"<body\b[^>]*>", markup, re.I)
    front = markup[start.end():] if start else markup
    front_matter = sources.Markup(front[:28000])
    lines = front_matter.lines
    if len(" ".join(lines)) < 250:
        # The publisher's Vani viewer is an index into the companion scan archive.
        if frameset and set(front_matter.frames) == {"head.htm", "cont.htm", "publish.htm", "footer.htm"}:
            return {"frames": front_matter.frames}
        raise AcquisitionError("HTML has too little visible book content")
    notices, editions = [], []
    for line in lines[:75]:
        if re.search(r"^.{0,24}(?:©|copyright)|^all rights reserved|^this (?:www reprint|e-?book)"
                     r"|^no part of|^todos los derechos reservados|^esta (?:edición|versión|reimpresión)",
                     line, re.I):
            if len(line) < 1000 and line not in notices:
                notices.append(line)
        if re.match(r"^(?:\w+ Edition|\w+ Reprint|\w+ Edición)\s*[:–-]", line, re.I):
            editions.append(line[:250])
    return {"rights_notices": notices, "edition_statements": editions}


def archive_metadata(path, fmt):
    with ZipFile(path) as archive:
        entries = archive.infolist()
        if not entries or sum(info.file_size for info in entries) > 500 * 1024**2:
            raise AcquisitionError("Archive is empty or exceeds the validation size limit")
        if archive.testzip():
            raise AcquisitionError("Archive checksum failed")
        if fmt == "zip":
            if not any(Path(info.filename).suffix.lower() in
                       {".htm", ".html", ".pdf", ".epub", ".mobi", ".jpg", ".jpeg", ".png", ".tif", ".tiff"}
                       for info in entries):
                raise AcquisitionError("ZIP has no recognized document files")
            return {}
        if archive.read("mimetype") != b"application/epub+zip":
            raise AcquisitionError("ZIP has the wrong EPUB mimetype")
        container = ElementTree.fromstring(archive.read("META-INF/container.xml"))
        package = container.find(".//{*}rootfile")
        if package is None:
            raise AcquisitionError("EPUB container has no package reference")
        package_path = package.attrib["full-path"]
        root = ElementTree.fromstring(archive.read(package_path))
        if root.tag.rsplit("}", 1)[-1] != "package":
            raise AcquisitionError("EPUB package has an invalid root element")
        manifest = {item.get("id"): item.get("href") for item in root.findall("{*}manifest/{*}item")}
        spine = root.findall("{*}spine/{*}itemref")
        names = set(archive.namelist())
        if not spine:
            raise AcquisitionError("EPUB package has no reading order")
        for item in spine:
            href = manifest.get(item.get("idref"))
            entry = urlsplit(href or "")
            path = posixpath.normpath(posixpath.join(posixpath.dirname(package_path), unquote(entry.path)))
            if not href or entry.scheme or entry.netloc or path not in names:
                raise AcquisitionError("EPUB reading order references a missing or external resource")
        metadata = {}
        for key in ("rights", "publisher", "date", "language", "creator", "title"):
            values = [element.text.strip() for element in root.findall(f"{{*}}metadata/{{*}}{key}")
                      if element.text and element.text.strip()]
            if values:
                metadata[key] = values
        return metadata


def validate(path, fmt, title, charset, *, frameset=False):
    with path.open("rb") as stream:
        head = stream.read(1024)
        if fmt == "pdf":
            stream.seek(-min(path.stat().st_size, 4096), os.SEEK_END)
            if not head.startswith(b"%PDF-"):
                raise AcquisitionError("Response is not a PDF")
            if not stream.read().rstrip().endswith(b"%%EOF"):
                raise IncompleteDownload("PDF is missing its end marker")
        elif fmt == "mobi":
            if head[60:68] != b"BOOKMOBI" or len(head) < 128:
                raise AcquisitionError("Response is not a MOBI book")
        elif fmt == "html":
            stream.seek(0)
            return html_metadata(stream.read(), charset, title, frameset=frameset)
    if fmt in {"epub", "zip"}:
        try:
            return archive_metadata(path, fmt)
        except (BadZipFile, ElementTree.ParseError, KeyError, RuntimeError) as error:
            raise AcquisitionError(f"Invalid {fmt.upper()} document: {error}") from error
    return {}


def file_path(root, fmt, digest):
    if fmt not in sources.FORMATS or not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise AcquisitionError("Unsafe format or invalid SHA-256")
    parent = checked_path(root, Path("originals/sivananda") / fmt)
    parent.mkdir(parents=True, exist_ok=True)
    return checked_path(root, parent.relative_to(root) / f"{digest}.{fmt}")


def checked_path(root, relative):
    target = root / relative
    if target.resolve() != target or not target.is_relative_to(root):
        raise AcquisitionError(f"Path is outside the library or traverses a link: {relative}")
    return target


def digest_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def receive(response, temp, file, title):
    fingerprint = hashlib.sha256()
    length = content_length(response)
    if length is not None and length > MAX_BYTES:
        raise AcquisitionError("Document exceeds 150 MiB")
    if response.headers.get("Content-Encoding", "identity").lower() != "identity":
        raise AcquisitionError("Server returned an unsupported Content-Encoding")
    size = 0
    with temp.open("wb") as output:
        while chunk := response.read(CHUNK):
            size += len(chunk)
            if size > MAX_BYTES:
                raise AcquisitionError("Document exceeds 150 MiB")
            output.write(chunk)
            fingerprint.update(chunk)
        output.flush()
        os.fsync(output.fileno())
    if length is not None and length != size:
        raise IncompleteDownload(f"Expected {length} bytes, received {size}")
    if size == 0:
        raise AcquisitionError("Empty response")
    metadata = validate(temp, file["format"], title, response.headers.get_content_charset(),
                        frameset=file.get("representation") == "frameset")
    return fingerprint.hexdigest(), size, metadata


def acquire_file(client, root, file, title, digests):
    directory = checked_path(root, Path("originals/sivananda") / file["format"])
    directory.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=directory, suffix=".part", delete=False) as output:
        temp = Path(output.name)
    try:
        (digest, size, metadata), final_url = client.fetch(
            file["download_url"], lambda response: receive(response, temp, file, title)
        )
        existing = digests.get(digest)
        if existing:
            path = checked_path(root, Path(existing["local_path"]))
        else:
            path = file_path(root, file["format"], digest)
            # A crash may have promoted this file before the catalogue checkpoint.
            if path.exists():
                if digest_file(path) != digest:
                    raise AcquisitionError(f"Existing original has different contents: {path}")
            else:
                # A hard link publishes the completed file atomically without overwriting a path.
                os.link(temp, path)
        file.update({
            "status": "duplicate" if existing else "downloaded",
            "duplicate_of": existing["id"] if existing else None,
            "sha256": digest,
            "size_bytes": size,
            "local_path": path.relative_to(root).as_posix(),
            "retrieved_at": utc_now(),
            "resolved_url": final_url,
            "document_metadata": metadata,
        })
        file.pop("error", None)
        if not existing:
            digests[digest] = file
    finally:
        temp.unlink(missing_ok=True)


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".part", delete=False,
                                     mode="w", encoding="utf-8", newline="\n") as stream:
        temp = Path(stream.name)
        try:
            json.dump(value, stream, ensure_ascii=False, indent=2, sort_keys=True)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
            stream.close()
            os.replace(temp, path)
        finally:
            stream.close()
            temp.unlink(missing_ok=True)


@contextmanager
def library_lock(path):
    with path.open("a+b") as lock:
        try:
            if os.name == "nt":
                import msvcrt
                lock.seek(0)
                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as error:
            raise AcquisitionError("Could not lock the library. Check for another acquisition run.") from error
        yield


def read_catalogue(path):
    if not path.exists():
        return {"schema_version": 1, "works": {}, "editions": {}, "files": {},
                "sources": {}, "leads": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1:
        raise AcquisitionError("Unrecognized catalogue schema")
    return data


def add_records(data, records):
    discovered_files = set()
    referrals = set()
    for work, edition, files, links in records:
        # Brahma Sutras is described by the primary index and offered by its referral.
        if not files and links:
            referrals.update(links)
            continue
        stored = data["works"].setdefault(work["id"], work)
        if work["kind"]:
            stored.update(kind=work["kind"], author_role=work["author_role"])
        if work.get("scripture_subject"):
            stored["scripture_subject"] = work["scripture_subject"]
            stored.pop("related", None)
        if work["title"] != stored["title"]:
            aliases = stored.setdefault("alternate_titles", [])
            if work["title"] not in aliases:
                aliases.append(work["title"])
        edition["source_urls"] = sorted(set(
            edition["source_urls"] + data["editions"].get(edition["id"], {}).get("source_urls", [])
        ))
        data["editions"][edition["id"]] = edition
        for file in files:
            discovered_files.add(file["id"])
            data["files"].setdefault(file["id"], {"status": "pending"}).update(file)
    return discovered_files, referrals


ERRORS = (ValueError, OSError, HTTPException)


def add_historical_titles(data):
    titles = [line.strip() for line in HISTORICAL_TITLES.read_text(encoding="utf-8").splitlines()
              if line.strip() and not line.startswith("#")]
    for title in titles:
        key = sources.title_key(title)
        preferred = sources.HISTORICAL_ALIASES.get(key, key)
        work_id = sources.stable_id("work", preferred)
        work, _ = sources.book_record(title, sources.HISTORICAL_BIBLIOGRAPHY, None, None,
                                      None, "bibliography_only")
        work["id"] = work_id
        stored = data["works"].setdefault(work_id, work)
        stored["historical_title"] = title
        stored["historical_source_url"] = sources.HISTORICAL_BIBLIOGRAPHY
    data["sources"][sources.HISTORICAL_BIBLIOGRAPHY] = {
        "coverage": "Reviewed title transcription from a third-party copy of the older DLS bibliography"
    }


def discover(client, data):
    discovered_files, errors = set(), {}

    def index(url, parse):
        try:
            markup, resolved = client.page(url)
            note = parse(markup, resolved)
        except ERRORS as error:
            errors[url] = str(error)
            print(f"source failed: {url}: {error}", flush=True)
            return
        data["sources"][url] = {"resolved_url": resolved, "checked_at": utc_now(), **(note or {})}
        print(f"source checked: {url}", flush=True)

    def india(markup, resolved):
        ids, referrals = add_records(data, list(sources.india_downloads(markup, resolved)))
        if not ids:
            raise AcquisitionError("The publisher index has no recognized book files")
        discovered_files.update(ids)
        for referral in sorted(referrals):
            def brahma(page, url):
                ids, _ = add_records(data, [sources.brahma_downloads(page, url)])
                discovered_files.update(ids)
                return {"referred_by": resolved, "files_found": len(ids)}
            index(referral, brahma)
        return {"files_found": len(ids)}

    def sales(markup, resolved):
        records = list(sources.india_catalogue(markup, resolved))
        if not records:
            raise AcquisitionError("The publisher catalogue has no recognized records")
        add_records(data, records)
        return {"listings_found": len(records)}

    def bibliography(markup, _resolved):
        if "Complete Works of Swami Sivananda" not in markup:
            raise AcquisitionError("Publisher bibliography title is missing")
        return {"coverage": "Live page describes the bibliography but omits its title list"}

    def sa_home(markup, _resolved):
        if "Divine Life Society of South Africa" not in markup:
            raise AcquisitionError("South African publisher homepage title is missing")
        return {"coverage": "Publisher homepage and reading-room links"}

    def sa_shop(markup, resolved):
        leads = list(sources.sa_checkout_leads(markup, resolved))
        if not leads:
            raise AcquisitionError("No clearly labelled PDF product listings were found")
        data["leads"].update((lead["source_url"], lead) for lead in leads)
        return {"listings_found": len(leads), "coverage": "Free shop titles offered through checkout"}

    def german(markup, resolved):
        records = list(sources.german_editions(markup, resolved))
        if not records:
            raise AcquisitionError("No reviewed German translation entries found")
        ids, _ = add_records(data, records)
        discovered_files.update(ids)
        for work, edition, _files, _links in records:
            if sources.FESTIVALS not in edition["source_urls"]:
                continue

            def festivals(page, url):
                ids, _ = add_records(data, [sources.festival_chapters(page, url, work, edition)])
                discovered_files.update(ids)
                return {"files_found": len(ids)}

            index(sources.FESTIVALS, festivals)
        return {"listings_found": len(records)}

    def book_index(parse):
        def register(markup, resolved):
            ids, _ = add_records(data, list(parse(markup, resolved)))
            if not ids:
                raise AcquisitionError("No recognized book files")
            discovered_files.update(ids)
            return {"files_found": len(ids)}
        return register

    index(sources.DOWNLOADS, india)
    index(sources.SPANISH_INDEX, book_index(sources.spanish_downloads))
    index(sources.MOKSHA, book_index(sources.moksha_downloads))
    index(sources.COMPLETE, bibliography)
    index(sources.CATALOGUE, sales)
    index(sources.SA + "/", sa_home)
    index(sources.SA_FREE, sa_shop)
    index(sources.GERMAN_INDEX, german)
    add_historical_titles(data)
    return discovered_files, errors


def previously_listed_files(data):
    if "active_file_ids" not in data:
        return set()
    return data["files"].keys() - set(data["active_file_ids"])


def reconcile(data):
    editions = data["editions"].values()
    inactive = previously_listed_files(data)
    active_editions = {file["edition_id"] for file in data["files"].values() if file["id"] not in inactive}
    direct_editions = {edition["id"] for edition in editions
                       if edition["availability"] == "direct" and edition["id"] in active_editions}
    direct = {edition["work_id"] for edition in editions if edition["id"] in direct_editions}
    online = {edition["work_id"] for edition in editions if edition["availability"] == "online_reading"}
    listed = {edition["work_id"] for edition in editions if edition["availability"] == "catalogue_only"}
    previous = {edition["work_id"] for edition in editions
                if edition["availability"] == "direct" and edition["id"] not in direct_editions}
    historic = {work["id"] for work in data["works"].values() if work.get("historical_source_url")}
    return {
        "works": len(data["works"]),
        "editions_and_listings": len(editions),
        "direct_editions": len(direct_editions),
        "direct_works": len(direct),
        "catalogue_works": len(listed),
        "historical_works": len(historic),
        "online_reading_only_works": sorted(online - direct),
        "previously_listed_only_works": sorted(previous - direct - online),
        "catalogue_only_works": sorted((listed | historic) - direct - online - previous),
    }


def public_catalogue(data):
    """Project bibliographic fields only. No contents or acquisition-machine details."""
    def fields(record, *keys):
        return {key: record[key] for key in keys if key in record}

    inactive = previously_listed_files(data)
    active_editions = {file["edition_id"] for file in data["files"].values() if file["id"] not in inactive}

    def public_edition(edition):
        displayed = fields(edition, "id", "work_id", "title", "language", "publisher", "publication_date",
                           "variant", "kind", "catalogue_code", "source_urls", "availability", "attributions")
        displayed["rights"] = fields(edition["rights"], "local_access", "public_redistribution",
                                     "evidence_url", "notice_url", "translation_permission_notice_url")
        if edition["availability"] == "direct" and edition["id"] not in active_editions:
            displayed["availability"] = "previously_listed"
            displayed["rights"]["local_access"] = None
        return displayed

    return {
        "schema_version": data["schema_version"],
        "works": [
            fields(work, "id", "title", "author", "kind", "author_role", "alternate_titles",
                   "related", "scripture_subject", "historical_title", "historical_source_url")
            for work in sorted(data["works"].values(), key=lambda work: work["id"])
        ],
        "editions": [
            public_edition(edition)
            for edition in sorted(data["editions"].values(), key=lambda edition: edition["id"])
        ],
        "files": [
            {
                **fields(file, "id", "edition_id", "source_url", "download_url", "listed_url", "format",
                         "component_title", "component_order", "representation"),
                **({"availability": "previously_listed"} if file["id"] in inactive else {}),
            }
            for file in sorted(data["files"].values(), key=lambda file: file["id"])
        ],
        "source_urls": sorted(data["sources"]),
        "additional_leads": [
            fields(lead, "title", "author", "source_url", "publisher", "availability")
            for lead in sorted(data["leads"].values(), key=lambda lead: lead["source_url"])
        ],
        "reconciliation": reconcile(data),
    }


def audit(root, data):
    """Verify saved originals once per digest, including files shared by duplicate URLs."""
    valid = {}
    digests = {}
    for file in data["files"].values():
        if file["status"] not in {"downloaded", "duplicate"}:
            continue
        path = checked_path(root, Path(file["local_path"]))
        key = file["sha256"], path
        if key not in valid:
            valid[key] = path.is_file() and digest_file(path) == file["sha256"]
        if not valid[key]:
            file["status"] = "failed"
            file["error"] = "Original is missing or its SHA-256 changed"
            print(f"failed integrity check: {path}", flush=True)
        elif file["status"] == "downloaded" or file["sha256"] not in digests:
            digests[file["sha256"]] = file
    return digests


def report(root, data, source_errors, run):
    files = data["files"].values()
    inactive = previously_listed_files(data)
    complete_files, complete_components, missing_components = set(), set(), set()
    for file in files:
        edition_id = file["edition_id"]
        present = file["status"] in {"downloaded", "duplicate"}
        if "component_order" in file:
            (complete_components if present else missing_components).add(edition_id)
        elif present:
            complete_files.add(edition_id)
    acquired_editions = complete_files | (complete_components - missing_components)
    totals = reconcile(data)
    totals.update({
        "file_urls": len(files),
        "acquired_works": len({data["editions"][edition_id]["work_id"] for edition_id in acquired_editions}),
        "acquired_editions": len(acquired_editions),
        "partial_editions": sorted(complete_components - acquired_editions),
        "downloaded": sum(file["status"] == "downloaded" for file in files),
        "duplicates": sum(file["status"] == "duplicate" for file in files),
        "pending": sum(file["status"] == "pending" and file["id"] not in inactive for file in files),
        "previously_listed_files": len(inactive),
        "failures": [{"url": file["download_url"], "error": file["error"],
                      "title": data["editions"][file["edition_id"]]["title"]} for file in files
                     if file["status"] == "failed" and (file["id"] not in inactive or file.get("local_path"))],
        "stored_bytes": sum(file["size_bytes"] for file in files if file["status"] == "downloaded"),
        "free_disk_bytes": shutil.disk_usage(root).free,
        "finished_at": utc_now(),
        "source_errors": source_errors,
        "run": run,
    })
    return totals


def run_acquisition(args, root):
    state_path = checked_path(root, CATALOGUE_PATH)
    data = read_catalogue(state_path)
    client = Client()
    if args.cached or args.verify:
        if not state_path.exists():
            raise AcquisitionError("No local catalogue yet. Run discovery first.")
        if args.cached and "active_file_ids" not in data:
            raise AcquisitionError("No complete discovery is cached. Run discovery first.")
        discovered_files, source_errors = set(data.get("active_file_ids", ())), {}
    else:
        discovered_files, source_errors = discover(client, data)
        if not source_errors:
            data["active_file_ids"] = sorted(discovered_files)
    # Existing files survive index changes; only currently authorized URLs are
    # acquired by default. --cached explicitly reuses saved authorization.
    files = data["files"].values()
    digests = audit(root, data)
    write_json(state_path, data)
    run = {"attempted": 0, "already_present": 0, "new_files": 0, "new_duplicates": 0, "failed": 0}
    if not args.verify and not args.discover_only:
        priority = {"html": 0, "epub": 1, "pdf": 2, "mobi": 3, "zip": 4}
        ordered = sorted((file for file in files if file["id"] in discovered_files),
                         key=lambda file: (
                             data["editions"][file["edition_id"]]["language"] != "English",
                             data["editions"][file["edition_id"]]["title"].casefold(),
                             priority[file["format"]], file["download_url"],
                         ))
        for file in ordered:
            if file["status"] in {"downloaded", "duplicate"}:
                run["already_present"] += 1
                continue
            if args.limit is not None and run["attempted"] >= args.limit:
                break
            run["attempted"] += 1
            title = file.get("component_title") or data["editions"][file["edition_id"]]["title"]
            try:
                acquire_file(client, root, file, title, digests)
            except ERRORS as error:
                file.update(status="failed", error=str(error))
            status = file["status"]
            counter = {"downloaded": "new_files", "duplicate": "new_duplicates", "failed": "failed"}[status]
            run[counter] += 1
            detail = f" · {file['error']}" if status == "failed" else f" · {file['size_bytes']:,} bytes"
            print(f"{run['attempted']:>3} {status:10} {title} [{file['format']}]{detail}", flush=True)
            write_json(state_path, data)
    summary = report(root, data, source_errors, run)
    write_json(checked_path(root, REPORT_PATH), summary)
    if args.export:
        write_json(args.export, public_catalogue(data))
    print(f"{summary['downloaded']} stored, {summary['duplicates']} duplicates, "
          f"{len(summary['failures'])} failed, {summary['pending']} pending, "
          f"{summary['stored_bytes']:,} bytes. Report: {root / REPORT_PATH}", flush=True)
    return bool(source_errors or summary["failures"])


def require_private_root(root):
    if root.is_relative_to(REPO) or any((parent / ".git").exists() or (parent / ".git").is_symlink()
                                        for parent in (root, *root.parents)):
        raise AcquisitionError("--root must be outside any Git checkout")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT, help="corpus directory outside Git")
    parser.add_argument("--limit", type=int, help="maximum number of files to attempt this run")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--cached", action="store_true", help="use last discovery without fetching indexes")
    mode.add_argument("--discover-only", action="store_true", help="check indexes without acquiring books")
    mode.add_argument("--verify", action="store_true", help="check stored SHA-256 hashes without networking")
    parser.add_argument("--export", type=Path, help="write a public metadata JSON snapshot")
    args = parser.parse_args()
    if args.limit is not None and args.limit < 1:
        parser.error("--limit must be positive")
    root = args.root.resolve()
    try:
        require_private_root(root)
    except AcquisitionError as error:
        parser.error(str(error))
    if args.export:
        args.export = args.export.resolve()
        if args.export.is_relative_to(root):
            parser.error("--export must be outside the private corpus directory")
    try:
        root.mkdir(parents=True, exist_ok=True)
        with library_lock(checked_path(root, Path(".sivananda.lock"))):
            return run_acquisition(args, root)
    except ERRORS as error:
        print(f"Acquisition stopped: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Acquisition interrupted. Completed files and checkpoints are retained.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
