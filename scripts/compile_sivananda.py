"""Compile verified local publisher files into private Study Desk collections."""
import argparse
from collections import Counter, defaultdict
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import posixpath
import re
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


class PassageParser(HTMLParser):
    """Collect visible blocks, preferring a publisher's explicit content region."""
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.start_tags = Counter()
        self.buffers = {"body": [], "content": []}
        self.blocks = {"body": [], "content": []}
        self.block_links = {"body": [], "content": []}
        self.links = {"body": set(), "content": set()}
        self.targets = {"body": defaultdict(list), "content": defaultdict(list)}
        self.text_outside_link = {"body": False, "content": False}
        self.has_content = False

    def scope(self):
        if any(tag in IGNORE or hidden for tag, _, hidden, _ in self.stack):
            return None
        if not any(tag == "body" for tag, _, _, _ in self.stack):
            return None
        return "content" if any(content for _, content, _, _ in self.stack) else "body"

    def flush(self):
        for scope, buffer in self.buffers.items():
            text = " ".join("".join(buffer).split())
            if text:
                self.blocks[scope].append(text)
                heading = any(tag in {"h1", "h2", "h3", "h4", "h5", "h6"} for tag, *_ in self.stack)
                links = self.links[scope]
                self.block_links[scope].append(tuple(links) if not (heading or self.text_outside_link[scope]) else ())
            buffer.clear()
            self.links[scope].clear()
            self.text_outside_link[scope] = False

    def handle_starttag(self, tag, attrs):
        self.start_tags[tag] += 1
        if tag == "p":
            self.handle_endtag("p")
        if tag in BLOCKS or tag in IGNORE or tag == "main":
            self.flush()
        if tag == "br" and self.scope():
            self.buffers[self.scope()].append("\n")
        if tag in VOID:
            return
        attrs = dict(attrs)
        content = tag == "main" or "post-content" in (attrs.get("class") or "").split()
        hidden = "hidden" in attrs
        href = attrs.get("href") or ""
        # Only a verified, forward destination in this document is TOC evidence.
        fragment = unquote(href[1:]) if tag == "a" and href.startswith("#") else ""
        self.stack.append((tag, content, hidden, fragment))
        if scope := self.scope():
            if content:
                self.has_content = True
            for target in {attrs.get("id"), attrs.get("name") if tag == "a" else None} - {None, ""}:
                self.targets[scope][target].append(len(self.blocks[scope]))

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
            if data.strip():
                if link := next((item[3] for item in reversed(self.stack) if item[0] == "a"), ""):
                    self.links[scope].add(link)
                else:
                    self.text_outside_link[scope] = True

    def result(self, *, with_structure=False):
        self.close()
        self.flush()
        scope = "content" if self.has_content else "body"
        if with_structure:
            targets = self.targets[scope]
            return [(text, bool(links) and all(len(targets[link]) == 1 and
                     index < targets[link][0] < len(self.blocks[scope]) for link in links))
                    for index, (text, links) in enumerate(zip(self.blocks[scope], self.block_links[scope]))]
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
    in_contents = False
    for text, link_only in blocks:
        if leading and not in_contents and text.casefold() in {"contents", "table of contents"}:
            in_contents = True
            yield text, "contents"
        elif in_contents and link_only:
            yield text, "contents"
        elif leading and not in_contents and publication_block(text, work, edition):
            yield text, "publication"
        else:
            leading = in_contents = False
            yield text, None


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
                    if member and not blocks:
                        image_covers.append({"file": file["id"], "member": member})
                    classified = ((text, None) for text in blocks) if file["format"] == "pdf" else classify_markup_blocks(
                        blocks, work, edition, leading=all(p.get("role") == "publication" for p in passages)
                    )
                    for number, (text, role) in enumerate(classified, 1):
                        pdf_page = member if file["format"] == "pdf" else None
                        locator = f"PDF page {pdf_page}" if pdf_page else (
                            (member + " / " if member else "") + f"block {number}"
                        )
                        if file.get("component_title"):
                            locator = file["component_title"] + " / " + locator
                        identity = json.dumps([edition["id"], file["id"], file["sha256"], member, number, text])
                        passages.append({
                            "id": "passage-" + hashlib.sha256(identity.encode()).hexdigest(),
                            "workId": edition["id"], "locator": locator, "text": text,
                            "conceptIds": [],
                            **({"role": role} if role else {}),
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
        except (OSError, ValueError, KeyError, BadZipFile, ET.ParseError) as error:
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


def compile_library(root, *, pdf_fallback=False):
    root = root.resolve()
    if not (root / CATALOGUE_PATH).is_file():
        raise ValueError("Local acquisition catalogue missing")
    require_private_root(root)
    with library_lock(checked_path(root, Path(".sivananda.lock"))):
        data = read_catalogue(checked_path(root, CATALOGUE_PATH))
        by_edition, html_orders = edition_sources(data)
        output = checked_path(root, Path("compiled/sivananda"))
        report = {"language": "English", "editions": [], "skipped": []}
        for edition in sorted(data["editions"].values(), key=lambda item: item["id"]):
            files = sorted(by_edition[edition["id"]], key=lambda item: item["id"])
            if not any(file.get("status") in {"downloaded", "duplicate"} for file in files):
                continue
            if edition["language"].casefold() != "english":
                report["skipped"].append({"edition": edition["id"], "title": edition["title"], "reason": "non-English"})
                continue
            if edition["rights"].get("local_access") != "publisher_offers_free_access":
                report["skipped"].append({"edition": edition["id"], "title": edition["title"], "reason": "local access not documented"})
                continue
            pack, selected, errors, image_covers = compile_edition(
                root, data["works"][edition["work_id"]], edition, files,
                required_html_orders=html_orders[edition["id"]], pdf_fallback=pdf_fallback
            )
            if pack is None:
                report["skipped"].append({"edition": edition["id"], "title": edition["title"],
                                          "reason": "no supported complete representation",
                                          "formats": sorted({file["format"] for file in files}), "errors": errors})
                continue
            serialized = (json.dumps(pack, ensure_ascii=False, indent=2, sort_keys=True) + "\n").encode("utf-8")
            digest = hashlib.sha256(serialized).hexdigest()
            destination = checked_path(root, output.relative_to(root) / f'{edition["id"]}-{digest}.json')
            if destination.exists():
                if destination.read_bytes() != serialized:
                    raise ValueError("Existing compiled pack does not match its content hash")
            else:
                write_json(destination, pack)
            report["editions"].append({"edition": edition["id"], "title": edition["title"],
                                       "path": destination.relative_to(root).as_posix(), "sha256": digest,
                                       "passages": len(pack["passages"]), "files": selected,
                                       "fallback_errors": errors, "image_only_covers": image_covers,
                                       "structural_blocks": dict(Counter(p["role"] for p in pack["passages"] if "role" in p))})
        write_json(checked_path(root, Path("reports/sivananda-compile.json")), report)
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=DEFAULT_ROOT)
    parser.add_argument("--inspect-skipped-html", action="store_true", help="print structural diagnostics without source text")
    parser.add_argument("--pdf-fallback", action="store_true", help="allow PDF text extraction after EPUB and HTML fail")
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
        report = compile_library(args.root, pdf_fallback=args.pdf_fallback)
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Compilation failed: {error}\n")
    print(f"Compiled {len(report['editions'])} English editions, "
          f"{sum(item['passages'] for item in report['editions'])} passages; "
          f"{len(report['skipped'])} acquired editions skipped. See reports/sivananda-compile.json.")
    return 0 if report["editions"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
