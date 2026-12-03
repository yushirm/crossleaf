"""Compile verified local publisher files into private Study Desk collections."""
import argparse
from collections import Counter, defaultdict
import hashlib
from html.parser import HTMLParser
from importlib.metadata import version
import json
import logging
import os
from pathlib import Path
import posixpath
import re
import sys
from tempfile import NamedTemporaryFile
from time import perf_counter
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree as ET
from zipfile import ZipFile, BadZipFile

from acquire_sivananda import (
    DEFAULT_ROOT, CATALOGUE_PATH, MAX_BYTES, checked_path, decode_html,
    read_catalogue, write_json, library_lock, require_private_root,
)

BLOCKS = {"p", "div", "section", "article", "li", "blockquote", "pre",
          "td", "th", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "hr"}
IGNORE = {"head", "script", "style", "nav", "footer", "header", "aside",
          "noscript", "template", "iframe", "svg"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr"}
MAX_READER_BYTES = 10 * 1024**2
# Larger than the maximum original or expanded EPUB size (one block requires
# source bytes). Preserve positive, unique v1 block numbers without renumbering.
SUPPLEMENTAL_BLOCK_BASE = 1_000_000_000
HEADINGS = {f"h{level}": level for level in range(1, 7)}
SEMANTICS = {"toc": "contents", "footnote": "footnote", "endnotes": "footnote",
             "foreword": "editorial", "preface": "editorial", "bibliography": "references",
             "verse": "verse"}
EPUB_TYPE = "{http://www.idpf.org/2007/ops}type"


class PassageParser(HTMLParser):
    """Collect visible blocks, preferring a publisher's explicit content region."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.start_tags = Counter()
        self.buffers = {"body": [], "content": []}
        self.blocks = {"body": [], "content": []}
        self.structure = {"body": [], "content": []}
        self.has_content = False

    def scope(self):
        if any(hidden or (tag in IGNORE and (tag, kind) not in {("nav", "contents"), ("aside", "footnote")})
               for tag, _, hidden, kind in self.stack):
            return None
        if not any(tag == "body" for tag, *_ in self.stack):
            return None
        return "content" if any(item[1] for item in self.stack) else "body"

    def in_supplement(self):
        return any(tag in IGNORE for tag, *_ in self.stack)

    def flush(self):
        for scope, buffer in self.buffers.items():
            text = " ".join("".join(part if part is not None else "\n" for part in buffer).split())
            if text:
                self.blocks[scope].append(text)
                tag = next((item[0] for item in reversed(self.stack) if item[0] in BLOCKS), None)
                kind = next((item[3] for item in reversed(self.stack) if item[3]), None)
                structure = {}
                if self.in_supplement():
                    structure["_supplemental"] = True
                elif tag in HEADINGS:
                    structure["headingLevel"] = HEADINGS[tag]
                elif tag in {"li", "td", "th", "pre", "blockquote"}:
                    structure["element"] = tag
                if kind:
                    structure["kind"] = kind
                if None in buffer or tag == "pre":
                    line_text = "".join("\n" if part is None else part if tag == "pre" else
                                        part.translate({10: 32, 13: 32}) for part in buffer)
                    lines = [" ".join(line.split()) for line in line_text.split("\n")]
                    if sum(bool(line) for line in lines) > 1:
                        structure["lines"] = lines
                self.structure[scope].append(structure)
            buffer.clear()

    def handle_starttag(self, tag, attrs):
        self.start_tags[tag] += 1
        if tag == "p":
            self.handle_endtag("p")
        if tag in BLOCKS or tag in IGNORE or tag == "main":
            self.flush()
        if tag == "br" and (scope := self.scope()):
            self.buffers[scope].append(None)
        if tag in VOID:
            return
        attrs = dict(attrs)
        content = tag == "main" or "post-content" in (attrs.get("class") or "").split()
        hidden = "hidden" in attrs
        kind = None
        # Block semantics can label a passage; inline roles must not split its text.
        if tag in BLOCKS or tag in {"nav", "aside", "main"}:
            roles = (attrs.get("role") or "").split()
            epub_types = (attrs.get(EPUB_TYPE) or "").split()
            kind = next((SEMANTICS[value] for value in epub_types +
                         [role[4:] for role in roles if role.startswith("doc-")] if value in SEMANTICS), None)
        self.stack.append((tag, content, hidden, kind))
        if content and self.scope() and not self.in_supplement():
            self.has_content = True

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in BLOCKS or tag in IGNORE or tag in {"body", "main"}:
            self.flush()
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if scope := self.scope():
            self.buffers[scope].append(data)

    def result(self, *, with_structure=False):
        self.close()
        self.flush()
        scope = "content" if self.has_content else "body"
        if with_structure:
            return list(zip(self.blocks[scope], self.structure[scope]))
        return self.blocks[scope]


def html_blocks(data, *, with_structure=False):
    parser = PassageParser()
    parser.feed(decode_html(data))
    return parser.result(with_structure=with_structure)


def xhtml_blocks(root, *, with_structure=False):
    """XML parsing resolves XHTML prefixes while preserving text and tails."""
    parser = PassageParser()

    def visit(element):
        tag = element.tag
        if tag.startswith("{http://www.w3.org/1999/xhtml}"):
            tag = tag.split("}", 1)[1]
        elif tag.startswith("{"):
            # Foreign content is not book prose (e.g. embedded SVG).
            return
        parser.handle_starttag(tag, list(element.attrib.items()))
        if element.text:
            parser.handle_data(element.text)
        for child in element:
            visit(child)
            if child.tail:
                parser.handle_data(child.tail)
        parser.handle_endtag(tag)

    visit(root)
    return parser.result(with_structure=with_structure)


def archive_member(base, href):
    parts = urlsplit(href)
    if parts.scheme or parts.netloc or parts.query:
        raise ValueError("External EPUB resource")
    member = posixpath.normpath(posixpath.join(base, unquote(parts.path)))
    if member.startswith(("/", "../")) or member in {".", ".."} or "\\" in member:
        raise ValueError("Unsafe EPUB resource path")
    return member


def is_image_cover(root, member, opf, package_path):
    """Recognize leading image-only covers, not arbitrary empty chapters."""
    body = root.find(".//{*}body")
    if body is None:
        return False

    def visible_content(element):
        if "hidden" in element.attrib or element.tag in {
            "{http://www.w3.org/2000/svg}title", "{http://www.w3.org/2000/svg}desc"
        }:
            return False, False
        has_text = bool((element.text or "").strip())
        has_image = element.tag in {
            "img", "{http://www.w3.org/1999/xhtml}img",
            "{http://www.w3.org/2000/svg}image",
        }
        for child in element:
            child_text, child_image = visible_content(child)
            has_text |= child_text or bool((child.tail or "").strip())
            has_image |= child_image
        return has_text, has_image

    has_text, has_image = visible_content(body)
    if has_text or not has_image:
        return False
    if re.fullmatch(r"(?:book[-_ ]?)?cover|title(?:[-_ ]?page)?", Path(member).stem, re.I):
        return True
    for reference in opf.findall(".//{*}guide/{*}reference"):
        href = reference.get("href")
        if reference.get("type") == "cover" and href:
            if archive_member(posixpath.dirname(package_path), href) == member:
                return True
    return False


def epub_documents(path, *, with_structure=False):
    # Read only spine documents; never extract archive members to disk.
    with ZipFile(path) as archive:
        if sum(info.file_size for info in archive.infolist()) > MAX_BYTES:
            raise ValueError("EPUB uncompressed contents exceed acquisition limit")
        if len(set(archive.namelist())) != len(archive.namelist()):
            raise ValueError("Duplicate EPUB member names")
        container = ET.fromstring(archive.read("META-INF/container.xml"))
        package = container.find(".//{*}rootfile")
        if package is None:
            raise ValueError("EPUB package missing")
        package_path = archive_member("", package.attrib["full-path"])
        opf = ET.fromstring(archive.read(package_path))
        manifest = {item.attrib["id"]: item.attrib for item in opf.findall(".//{*}manifest/{*}item")}
        spine = opf.findall(".//{*}spine/{*}itemref")
        if not spine:
            raise ValueError("EPUB spine missing")
        seen_text = False
        for ref in spine:
            if ref.get("linear") == "no":
                continue
            item = manifest[ref.attrib["idref"]]
            if item.get("media-type") != "application/xhtml+xml":
                raise ValueError("Unsupported EPUB spine media type")
            member = archive_member(posixpath.dirname(package_path), item["href"])
            root = ET.fromstring(archive.read(member))
            blocks = xhtml_blocks(root, with_structure=with_structure)
            if not blocks:
                if not seen_text and is_image_cover(root, member, opf, package_path):
                    yield member, []
                    continue
                raise ValueError(f"No readable blocks in EPUB spine member: {member}")
            seen_text = True
            yield member, blocks


def verified_original(root, file):
    path = checked_path(root, Path(file["local_path"]))
    if not path.is_relative_to(root / "originals" / "sivananda"):
        raise ValueError("Source is not an acquired original")
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("Original exceeds size limit")
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != file["sha256"]:
        raise ValueError("Original SHA-256 mismatch")
    return path


def pdf_documents(path):
    """Read the PDF text layer, with physical page locators; never perform OCR."""
    try:
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError
    except ImportError as error:
        raise ValueError("PDF fallback requires requirements-pdf.txt") from error
    try:
        with path.open("rb") as stream:
            reader = PdfReader(stream)
            if reader.is_encrypted:
                raise ValueError("Encrypted PDF is not supported")
            for number, page in enumerate(reader.pages, 1):
                text = " ".join(page.extract_text().split())
                if not text or re.fullmatch(r"(?:page\s+)?[-–—(\[]*\s*\d+(?:\s+of\s+\d+|\s*/\s*\d+)?\s*[-–—)\]]*", text, re.I):
                    # A selectable page number alone cannot establish readable body text.
                    raise ValueError(f"No readable body text on PDF page {number}; review or OCR required")
                yield number, [text]
    except (PdfReadError, NotImplementedError) as error:
        raise ValueError("PDF text extraction failed: " + type(error).__name__) from error


def publication_block(text, work, edition):
    """Recognize narrow publisher front-matter patterns, not arbitrary short text."""
    folded = text.casefold()
    author = work["author"].casefold()
    if folded in {"by", edition["title"].casefold(), author, "sri " + author,
                  "a divine life society publication", "this www reprint is for free distribution",
                  "© the divine life trust society", "© the divine life society"}:
        return True
    return bool(re.fullmatch(r"isbn\s+[0-9xX -]+", text, re.I)
                or re.fullmatch(r"www site:\s*https?://(?:www\.)?dlshq\.org\S*", text, re.I)
                or re.fullmatch(r"world wide web \(www\) edition\s*:\s*\d{4}", text, re.I)
                or re.fullmatch(r"[a-z]+ edition:\s*\d{4}\s*\([\d,]+ copies\)(?: world wide web \(www\) edition\s*:\s*\d{4})?", text, re.I)
                or (folded.startswith("printed under the auspices of ") and "the divine life society" in folded
                    and re.search(r"\d{4}\s*\(copies [\d,]+\)$", folded))
                or (folded.startswith("published by the divine life society") and
                    ("p.o." in folded or folded == "published by the divine life society")))


def classify_markup_blocks(blocks, work, edition, *, leading):
    """Retain all source blocks; label only identifiable publication matter and contents."""
    for text, structure in blocks:
        if structure.get("kind") == "contents":
            leading = False
            role = "contents"
        elif leading and publication_block(text, work, edition):
            role = "publication"
        else:
            leading = False
            role = None
        yield text, role, structure


def compile_edition(root, work, edition, files, *, required_html_orders=(), pdf_fallback=False):
    """Use one representation per edition; never merge alternate formats."""
    if not re.fullmatch(r"edition-[0-9a-f]{24}", edition["id"]):
        raise ValueError("Invalid edition ID")
    candidates = []
    for file in files:
        if file["format"] == "epub":
            candidates.append([file])
    html = [file for file in files if file["format"] == "html"]
    missing_orders = set(required_html_orders) - {file.get("component_order") for file in html}
    if html and not missing_orders and not any(file.get("representation") == "frameset" for file in html):
        if len(html) == 1:
            candidates.append(html)
        elif all(isinstance(file.get("component_order"), int) for file in html):
            orders = [file["component_order"] for file in html]
            if len(set(orders)) == len(orders):
                candidates.append(sorted(html, key=lambda file: file["component_order"]))
    if pdf_fallback:
        candidates.extend([file] for file in files if file['format'] == 'pdf')
    errors = ([{"files": [file["id"] for file in html], "error": "HTML component set incomplete",
                "missing_component_orders": sorted(missing_orders)}] if missing_orders else [])
    for group in candidates:
        try:
            passages = []
            used = []
            image_covers = []
            for file in group:
                if file.get("status") not in {"downloaded", "duplicate"}:
                    raise ValueError("Representation has an incomplete file")
                path = verified_original(root, file)
                if file["format"] == "epub":
                    docs = epub_documents(path, with_structure=True)
                elif file["format"] == "pdf":
                    docs = pdf_documents(path)
                else:
                    docs = [("", html_blocks(path.read_bytes(), with_structure=True))]
                count = 0
                for member, blocks in docs:
                    # An independent spine member is not evidence of continuation.
                    headings = []
                    legacy_number = supplemental_number = 0
                    if member and not blocks:
                        image_covers.append({"file": file["id"], "member": member})
                    classified = ((text, None, {}) for text in blocks) if file["format"] == "pdf" else classify_markup_blocks(
                        blocks, work, edition, leading=all(p.get("role") == "publication" for p in passages)
                    )
                    for text, role, structure in classified:
                        supplemental = structure.pop("_supplemental", False)
                        if supplemental:
                            supplemental_number += 1
                            number = SUPPLEMENTAL_BLOCK_BASE + supplemental_number
                            block_label = f"supplemental block {supplemental_number}"
                        else:
                            legacy_number += 1
                            number = legacy_number
                            block_label = f"block {number}"
                        pdf_page = member if file["format"] == "pdf" else None
                        locator = f"PDF page {pdf_page}" if pdf_page else (
                            (member + " / " if member else "") + block_label
                        )
                        if file.get("component_title"):
                            locator = file["component_title"] + " / " + locator
                        identity = json.dumps([edition["id"], file["id"], file["sha256"], member, number, text])
                        passage_id = "passage-" + hashlib.sha256(identity.encode()).hexdigest()
                        level = structure.get("headingLevel") if role is None else None
                        if level:
                            while headings and headings[-1][0] >= level:
                                headings.pop()
                        if headings and role is None:
                            structure = {**structure, "headings": [heading_id for _, heading_id in headings]}
                        if level:
                            headings.append((level, passage_id))
                        passages.append({
                            "id": passage_id,
                            "workId": edition["id"], "locator": locator, "text": text,
                            "conceptIds": [],
                            **({"role": role} if role else {}),
                            **({"structure": structure} if structure else {}),
                            "source": {"url": file.get("resolved_url") or file["download_url"],
                                       "fileId": file["id"], "sha256": file["sha256"],
                                       "member": member if file["format"] == "epub" else None,
                                       "block": number,
                                       **({"page": pdf_page} if pdf_page else {})},
                        })
                        count += 1
                if not count:
                    raise ValueError("No readable blocks")
                used.append(file)
            if not any("role" not in p and p["source"]["block"] < SUPPLEMENTAL_BLOCK_BASE for p in passages):
                raise ValueError("Representation has no body blocks outside contents, publication matter or supplements")
            notices = [notice for file in used for key in ("rights_notices", "rights")
                       for notice in file.get("document_metadata", {}).get(key, [])]
            rights = edition["rights"].get("public_redistribution", "unreviewed")
            attribution = work["author"] + " (" + work.get("author_role", "author") + ")"
            credits = edition.get("attributions", {})
            if credits:
                attribution += "; " + "; ".join(f"{role}: {name}" for role, name in sorted(credits.items()))
            pack = {"version": 1, "works": [{
                "id": edition["id"], "title": edition["title"], "author": attribution,
                "edition": edition["publisher"] + " / " + edition["variant"],
                "language": edition["language"], "source": " | ".join(edition["source_urls"]),
                "sourceType": "Publisher " + group[0]["format"].upper() + " edition; passage-level attribution not reviewed",
                "rights": "restricted" if rights == "publisher_restricts_other_sites" else "local",
                "rightsNotice": "Private local compilation; redistribution not cleared. " + rights
                                + (" | " + " | ".join(dict.fromkeys(notices)) if notices else ""),
            }], "concepts": [], "passages": passages, "relationships": []}
            # write_json uses this exact serialization plus one newline.
            if len((json.dumps(pack, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")) > MAX_READER_BYTES:
                raise ValueError("Compiled edition exceeds the 10 MiB reader limit")
            return pack, [file["id"] for file in used], errors, image_covers
        except (OSError, ValueError, KeyError, BadZipFile, ET.ParseError, RecursionError) as error:
            errors.append({"files": [file["id"] for file in group], "error": str(error)})
    return None, [], errors, []


def edition_sources(data):
    """Inactive files contribute coverage requirements, not extraction inputs."""
    files = defaultdict(list)
    html_orders = defaultdict(set)
    active = set(data.get("active_file_ids", data["files"]))
    for file in data["files"].values():
        eid = file["edition_id"]
        if file["id"] in active:
            files[eid].append(file)
        if file["format"] == "html" and type(file.get("component_order")) is int:
            html_orders[eid].add(file["component_order"])
    return files, html_orders


def read_json(path):
    return json.loads(path.read_bytes())


def content_digest(value):
    serialized = json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def file_digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def cached_edition(root, cache_path, key, eid, files, pdf_fallback):
    """Only reuse a completed pack with current, verified source bytes."""
    try:
        cache = read_json(cache_path)
        if cache["key"] != key:
            return None
        entry = cache["entry"]
        # Detect damaged report metadata independently of the saved pack bytes.
        if cache["entry_sha256"] != content_digest(entry) or entry["fallback_errors"]:
            return None
        digest = entry["sha256"]
        if (not re.fullmatch(r"[0-9a-f]{64}", digest) or entry["edition"] != eid
                or entry["path"] != f"compiled/sivananda/{eid}-{digest}.json"):
            return None
        formats = {"html", "epub"} | ({"pdf"} if pdf_fallback else set())
        for file in files:
            if file["format"] in formats and file.get("status") in {"downloaded", "duplicate"}:
                verified_original(root, file)
        pack = checked_path(root, Path(entry["path"]))
        if pack.stat().st_size <= MAX_READER_BYTES and file_digest(pack) == digest:
            return entry
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def publish_edition(root, work, edition, files, fingerprint, *, required_html_orders, pdf_fallback):
    eid = edition["id"]
    if not re.fullmatch(r"edition-[0-9a-f]{24}", eid):
        raise ValueError("Invalid edition ID")
    key = content_digest([fingerprint, work, edition, files, sorted(required_html_orders)])
    checkpoint = checked_path(root, Path(f"compiled/sivananda-checkpoints/{eid}.json"))
    if entry := cached_edition(root, checkpoint, key, eid, files, pdf_fallback):
        return entry, [], True
    pack, selected, errors, covers = compile_edition(
        root, work, edition, files, required_html_orders=required_html_orders, pdf_fallback=pdf_fallback
    )
    if pack is None:
        return None, errors, False
    digest = content_digest(pack)
    relative = Path(f"compiled/sivananda/{eid}-{digest}.json")
    destination = checked_path(root, relative)
    if destination.exists():
        if destination.stat().st_size > MAX_READER_BYTES or file_digest(destination) != digest:
            raise ValueError("Existing compiled pack does not match its content hash")
    else:
        write_json(destination, pack)
    format_ = next(file["format"] for file in files if file["id"] == selected[0])
    entry = {"edition": eid, "title": edition["title"], "path": relative.as_posix(), "sha256": digest,
             "passages": len(pack["passages"]), "files": selected, "fallback_errors": errors,
             "image_only_covers": covers, "extraction": "pypdf/plain" if format_ == "pdf" else format_,
             "structural_blocks": dict(Counter(p["role"] for p in pack["passages"] if "role" in p))}
    # Retry higher-priority candidates on the next run rather than making a
    # transient parser or file error sticky.
    if not errors:
        write_json(checkpoint, {"key": key, "entry": entry, "entry_sha256": content_digest(entry)})
    return entry, errors, False


def quality_report(root, entries):
    """Read one pack at a time. Exact matches are review leads, not deletions."""
    repeats = defaultdict(list)
    totals = Counter()
    for entry in entries:
        counts = Counter()
        pack = read_json(checked_path(root, Path(entry["path"])))
        for passage in pack["passages"]:
            text, meta = passage["text"], passage.get("structure", {})
            digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
            repeats[digest].append(passage["id"])
            counts[passage.get("role") or meta.get("kind") or
                   ("heading" if "headingLevel" in meta else "unidentified")] += 1
            counts["with_heading_context"] += bool(meta.get("headings"))
            counts["with_line_breaks"] += bool(meta.get("lines"))
            counts["with_replacement_character"] += "\ufffd" in text
            counts["with_devanagari"] += bool(re.search(r"[\u0900-\u097f]", text))
        entry["quality"] = dict(counts)
        totals.update(counts)
    groups = {digest: ids for digest, ids in repeats.items() if len(ids) > 1}
    relative = Path(f"compiled/sivananda-quality/repeats-{content_digest(groups)}.json")
    destination = checked_path(root, relative)
    if not destination.exists() or file_digest(destination) != relative.stem.removeprefix("repeats-"):
        write_json(destination, groups)
    return {"blocks": dict(totals), "repeat_index": relative.as_posix(),
            "exact_repeat_groups": len(groups), "exact_repeat_passages": sum(map(len, groups.values())),
            "review_required": ["passage attribution", "classification and exclusions",
                                "reading order and coverage", "PDF page segmentation", "scanned editions"]}


def retirement_reason(edition, files):
    if not edition:
        return "edition no longer catalogued"
    if edition["language"].casefold() != "english":
        return "non-English"
    if edition["rights"].get("local_access") != "publisher_offers_free_access":
        return "local access not documented"
    if not files:
        return "no active source files"
    return None


def prior_packs_intact(root, entries):
    try:
        return all(file_digest(checked_path(root, Path(entry["path"]))) == entry["sha256"] for entry in entries)
    except (OSError, ValueError, KeyError):
        return False


def valid_report_shape(report):
    """Validate the historical fields used to reconcile coverage or keep an index."""
    def matches(value, pattern):
        return isinstance(value, str) and bool(re.fullmatch(pattern, value))

    def has_edition(entry):
        return isinstance(entry, dict) and matches(entry.get("edition"), r"edition-[0-9a-f]{24}")

    if not isinstance(report, dict) or report.get("language") != "English":
        return False
    if "catalogue_sha256" in report and not matches(report["catalogue_sha256"], r"[0-9a-f]{64}"):
        return False
    if "previous_report" in report and not matches(report["previous_report"], r"reports/sivananda-history/[0-9a-f]{64}\.json"):
        return False
    for field in ("editions", "skipped", "retired", "unavailable"):
        entries = report.get(field, [] if field in {"retired", "unavailable"} else None)
        if not isinstance(entries, list) or not all(has_edition(entry) for entry in entries):
            return False
        if len({entry["edition"] for entry in entries}) != len(entries):
            return False
        if field != "editions" and any(not isinstance(entry.get("reason"), str) for entry in entries):
            return False
    if any(type(entry.get("previously_published")) is not bool for entry in report.get("unavailable", [])):
        return False
    for entry in report["editions"]:
        eid, digest, files = entry["edition"], entry.get("sha256"), entry.get("files")
        if (not matches(digest, r"[0-9a-f]{64}") or entry.get("path") != f"compiled/sivananda/{eid}-{digest}.json"
                or not isinstance(entry.get("title"), str) or not entry["title"].strip()
                or type(entry.get("passages")) is not int or entry["passages"] <= 0
                or not isinstance(files, list) or not files or not all(isinstance(f, str) and f for f in files)
                or len(set(files)) != len(files)):
            return False
    return True


def read_prior_report(root, current):
    """Quarantine invalid bytes before publishing a replacement; do not move current."""
    if not current.exists():
        return {}, None
    raw = current.read_bytes()
    try:
        previous = json.loads(raw)
        if valid_report_shape(previous):
            return previous, None
    except (ValueError, RecursionError):
        pass
    relative = Path(f"reports/sivananda-history/damaged-{hashlib.sha256(raw).hexdigest()}.bin")
    archive = checked_path(root, relative)
    if not archive.is_file() or archive.read_bytes() != raw:
        archive.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=archive.parent, suffix=".part", delete=False) as stream:
            temp = Path(stream.name)
            try:
                stream.write(raw)
                stream.flush()
                os.fsync(stream.fileno())
                stream.close()
                temp.replace(archive)
            finally:
                stream.close()
                temp.unlink(missing_ok=True)
    return {}, relative.as_posix()


def compile_library(root, *, pdf_fallback=False, sample_ids=None):
    start = perf_counter()
    root = root.resolve()
    if not (root / CATALOGUE_PATH).is_file():
        raise ValueError("Local acquisition catalogue missing")
    require_private_root(root)
    with library_lock(checked_path(root, Path(".sivananda.lock"))):
        data = read_catalogue(checked_path(root, CATALOGUE_PATH))
        if sample_ids is not None and (not sample_ids or set(sample_ids) - data["editions"].keys()):
            raise ValueError("Sample edition IDs must be present in the acquisition catalogue")
        by_edition, html_orders = edition_sources(data)
        current = checked_path(root, Path("reports/sivananda-compile.json"))
        previous, damaged = read_prior_report(root, current) if sample_ids is None else ({}, None)
        previous_entries = previous.get("editions", [])
        previous_ids = {entry["edition"] for entry in previous_entries}
        previous_retired = {entry["edition"] for entry in previous.get("retired", [])}
        previously_published = previous_ids | previous_retired | {
            item["edition"] for item in previous.get("unavailable", []) if item.get("previously_published")}
        retired = []
        for eid in sorted(previously_published):
            if reason := retirement_reason(data["editions"].get(eid), by_edition[eid]):
                retired.append({"edition": eid, "reason": reason})
        report = {"language": "English", "editions": [], "skipped": [], "unavailable": [], "retired": retired,
                  "catalogue_sha256": content_digest(data)}
        code = Path(__file__).parent
        try:
            pdf_version = version("pypdf") if pdf_fallback else None
        except ImportError:
            pdf_version = None
        fingerprint = [sys.version, pdf_fallback, pdf_version, *(
            file_digest(code / name) for name in ("compile_sivananda.py", "acquire_sivananda.py", "sivananda_sources.py"))]
        cache_hits = 0
        for edition in sorted(data["editions"].values(), key=lambda item: item["id"]):
            eid = edition["id"]
            if sample_ids is not None and eid not in sample_ids:
                continue
            files = sorted(by_edition[eid], key=lambda item: item["id"])
            if not files and sample_ids is None:
                continue
            details = {"edition": eid, "title": edition["title"]}
            if reason := retirement_reason(edition, files):
                report["skipped"].append({**details, "reason": reason})
                continue
            try:
                entry, errors, hit = publish_edition(root, data["works"][edition["work_id"]], edition,
                                                    files, fingerprint, required_html_orders=html_orders[eid],
                                                    pdf_fallback=pdf_fallback)
            except (OSError, ValueError, KeyError, RecursionError, TypeError) as error:
                entry, errors, hit = None, [{"error": type(error).__name__}], False
            if entry is None:
                reason = ("no supported complete representation" if any(
                    file.get("status") in {"downloaded", "duplicate"} for file in files)
                    else "active sources unavailable")
                unavailable = {**details, "reason": reason, "previously_published": eid in previously_published,
                               "formats": sorted({file["format"] for file in files}), "errors": errors}
                report["skipped"].append(unavailable)
                report["unavailable"].append(unavailable)
                continue
            cache_hits += hit
            report["editions"].append(entry)
        quality = quality_report(root, report["editions"])
        quality.update(cache_hits=cache_hits, seconds=round(perf_counter() - start, 3), pypdf=pdf_version)
        report["quality"] = quality
        regressions = {item["edition"] for item in report["unavailable"] if item["previously_published"]}
        report["coverage_regressed"] = None if damaged else bool(regressions)
        if damaged:
            report.update(prior_coverage="unknown", damaged_previous_report=damaged)
        report_path = current
        if sample_ids is not None:
            report_path = checked_path(root, Path("reports/sivananda-sample.json"))
        elif (previous_ids & regressions and report["catalogue_sha256"] == previous.get("catalogue_sha256")
              and prior_packs_intact(root, previous_entries)):
            # Same catalogue and unchanged packs: the last good index is still usable.
            report_path = checked_path(root, Path("reports/sivananda-attempt.json"))
        elif (regressions & previous_ids) or any(item["edition"] not in previous_retired for item in retired):
            # The old index is history, not a promise that its packs are admissible now.
            relative = Path(f"reports/sivananda-history/{content_digest(previous)}.json")
            history = checked_path(root, relative)
            if not history.exists():
                write_json(history, previous)
            report["previous_report"] = relative.as_posix()
        elif previous.get("previous_report"):
            report["previous_report"] = previous["previous_report"]
        report["report_path"] = report_path.relative_to(root).as_posix()
        write_json(report_path, report)
        return report


def inspect_skipped_html(root):
    """Report structure, not publisher prose, for unresolved English HTML files."""
    root = root.resolve()
    require_private_root(root)
    with library_lock(checked_path(root, Path(".sivananda.lock"))):
        data = read_catalogue(checked_path(root, CATALOGUE_PATH))
        report_path = checked_path(root, Path("reports/sivananda-compile.json"))
        report = json.loads(report_path.read_text(encoding="utf-8"))
        failed = {entry["edition"] for entry in report["skipped"]
                  if entry["reason"] == "no supported complete representation"}
        active = set(data.get("active_file_ids", data["files"]))
        result = []
        for file in sorted(data["files"].values(), key=lambda item: item["id"]):
            if file["id"] not in active or file["edition_id"] not in failed or file["format"] != "html":
                continue
            if file.get("status") not in {"downloaded", "duplicate"}:
                continue
            edition = data["editions"][file["edition_id"]]
            if edition["language"].casefold() != "english":
                continue
            if edition["rights"].get("local_access") != "publisher_offers_free_access":
                continue
            entry = {"title": edition["title"], "file": file["id"]}
            try:
                path = verified_original(root, file)
                markup = decode_html(path.read_bytes())
                parser = PassageParser()
                parser.feed(markup)
                blocks = parser.result()
                entry.update({
                    "bytes": path.stat().st_size,
                    "body_tags": parser.start_tags["body"],
                    "frameset_tags": parser.start_tags["frameset"],
                    "iframe_tags": parser.start_tags["iframe"],
                    "paragraph_tags": parser.start_tags["p"],
                    "image_tags": parser.start_tags["img"],
                    "body_blocks": len(parser.blocks["body"]),
                    "content_blocks": len(parser.blocks["content"]),
                    "selected_blocks": len(blocks),
                    "publisher_content_region": parser.has_content,
                })
            except (OSError, ValueError, KeyError) as error:
                entry["error"] = type(error).__name__
            result.append(entry)
        return result


def main():
    # PDF warnings may contain document data. Keep them off console logs.
    logging.getLogger("pypdf").addHandler(logging.NullHandler())
    logging.getLogger("pypdf").propagate = False
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--inspect-skipped-html", action="store_true", help="print structural diagnostics without source text")
    parser.add_argument("--pdf-fallback", action="store_true", help="allow PDF text extraction after EPUB and HTML fail")
    parser.add_argument("--sample", action="append", metavar="EDITION_ID",
                        help="compile into a separate sample report; repeat for multiple editions")
    args = parser.parse_args()
    try:
        if args.inspect_skipped_html:
            print(json.dumps(inspect_skipped_html(args.root), ensure_ascii=True, indent=2))
            return 0
        if args.pdf_fallback:
            try:
                import pypdf
            except ImportError:
                parser.error("Install the optional PDF extractor: python -m pip install -r requirements-pdf.txt")
        report = compile_library(args.root, pdf_fallback=args.pdf_fallback,
                                 sample_ids=set(args.sample) if args.sample else None)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Compilation failed ({type(error).__name__}); check the private root and catalogue.\n")
    print(f"Compiled {len(report['editions'])} English editions, "
          f"{sum(item['passages'] for item in report['editions'])} passages; "
          f"{len(report['skipped'])} skipped ({len(report['unavailable'])} unavailable); "
          f"{len(report['retired'])} retired. See {report['report_path']}.")
    if report.get("prior_coverage") == "unknown":
        print("Prior coverage unknown: saved the damaged report and rebuilt from verified sources.")
    return 0 if report["editions"] and not report["coverage_regressed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
