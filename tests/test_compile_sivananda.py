import hashlib
import importlib.util
from io import BytesIO
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from compile_sivananda import compile_library, html_blocks, epub_documents, inspect_skipped_html
from acquire_sivananda import write_json

EDITION = "edition-" + "a" * 24
WORK = "work-test"
HTML = b'<html><head><title>Example</title></head><body><nav>Navigation</nav><main><h1>Study</h1><p>First <em>passage</em>.</p><p>Second passage.</p></main><footer>Footer</footer></body></html>'


class CompilerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.data = {"schema_version": 1, "works": {WORK: {"id": WORK, "author": "Synthetic author"}},
                     "editions": {EDITION: {"id": EDITION, "work_id": WORK, "title": "Example",
                     "language": "English", "publisher": "Example", "variant": "web",
                     "source_urls": ["https://example.org/book"], "rights": {
                         "local_access": "publisher_offers_free_access", "public_redistribution": "unreviewed"}}},
                     "files": {}, "sources": {}, "leads": {}}

    def add_file(self, fmt, content):
        path = self.root / "originals/sivananda" / fmt / ("source." + fmt)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        file = {"id": "file-" + fmt, "edition_id": EDITION, "format": fmt, "status": "downloaded",
                "local_path": path.relative_to(self.root).as_posix(),
                "sha256": hashlib.sha256(content).hexdigest(), "download_url": "https://example.org/" + fmt}
        self.data["files"][file["id"]] = file
        return path

    def run_compiler(self, **options):
        write_json(self.root / "catalogue/sivananda.json", self.data)
        return compile_library(self.root, **options)

    def test_html_is_private_reproducible_and_source_bound(self):
        original = self.add_file("html", HTML)
        report = self.run_compiler()
        pack_path = self.root / report["editions"][0]["path"]
        first = pack_path.read_bytes()
        pack = json.loads(first)
        self.assertEqual([p["text"] for p in pack["passages"]], ["Study", "First passage.", "Second passage."])
        self.assertEqual(pack["works"][0]["rights"], "local")
        self.assertEqual(pack["concepts"], [])
        self.assertEqual(pack["passages"][0]["source"]["sha256"], hashlib.sha256(HTML).hexdigest())
        self.assertEqual(original.read_bytes(), HTML)
        self.run_compiler()
        self.assertEqual(pack_path.read_bytes(), first)

    def test_publication_and_contents_are_labelled_without_losing_source_blocks(self):
        markup = """<html><body><p>Example</p><p>By</p><p>Synthetic author</p>
        <p>A DIVINE LIFE SOCIETY PUBLICATION</p><p>World Wide Web (WWW) Edition : 1999</p>
        <p>WWW site: https://www.dlshq.org/</p><p>This WWW reprint is for free distribution</p>
        <p>© The Divine Life Trust Society</p><p>Published By THE DIVINE LIFE SOCIETY P.O. Example</p>
        <h2>CONTENTS</h2><p><a href="#chapter">Study</a></p><p><a href="next.xhtml#one">Practice</a></p>
        <h2 id="chapter">Study</h2><p>ॐ</p><p>By</p><p>Abhyāsa.</p>
        <p>See <a href="#note">note</a> for context.</p></body></html>""".encode()
        self.add_file("html", markup)
        entry = self.run_compiler()["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p["text"] for p in pack["passages"]], html_blocks(markup))
        self.assertEqual([p.get("role") for p in pack["passages"]],
                         ["publication"] * 9 + [None] * 8)
        self.assertEqual(entry["structural_blocks"], {"publication": 9})
        for number, passage in enumerate(pack["passages"], 1):
            source = passage["source"]
            identity = json.dumps([EDITION, source["fileId"], source["sha256"], "", number, passage["text"]])
            self.assertEqual(passage["id"], "passage-" + hashlib.sha256(identity.encode()).hexdigest())

    def test_unmarked_linked_invocation_stays_searchable_with_or_without_base(self):
        for base in ('', '<base href="https://example.org/other">'):
            with self.subTest(base=bool(base)):
                self.add_file("html", f'<html><head>{base}</head><body><h2>Contents</h2>'
                                      '<p><a href="#chapter">Chapter</a></p><p><a href="#body">Invocation</a></p>'
                                      '<h2 id="chapter">Chapter</h2><p id="body">Text.</p></body></html>'.encode())
                entry = self.run_compiler()["editions"][0]
                pack = json.loads((self.root / entry["path"]).read_bytes())
                self.assertEqual([p.get("role") for p in pack["passages"]], [None] * 5)

    def test_explicit_toc_container_labels_only_its_blocks(self):
        self.add_file("html", b'<html><head><base href="https://example.org/other"></head><body>'
                              b'<section role="doc-toc"><h1>Outline</h1><p><a href="#a">Entry</a></p></section>'
                              b'<h2 id="a">Chapter</h2><p>Text.</p></body></html>')
        entry = self.run_compiler()["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p.get("role") for p in pack["passages"]], ["contents", "contents", None, None])

    def test_toc_stops_at_linked_body_heading(self):
        self.add_file("html", b'<html><body><h1>Contents</h1><p><a href="#chapter">A</a></p>'
                              b'<h2 id="chapter"><a href="#chapter">A</a></h2><p>Text</p></body></html>')
        entry = self.run_compiler()["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p.get("role") for p in pack["passages"]], [None] * 4)

    def test_empty_unknown_and_self_fragments_are_not_contents_evidence(self):
        for link in ('<a href="#">Empty</a>', '<a href="#unknown">Unknown</a>',
                     '<a href="#same" id="same">Self</a>'):
            with self.subTest(link=link):
                self.add_file("html", f'<html><body><h1>Contents</h1><p>{link}</p><p>Text</p></body></html>'.encode())
                entry = self.run_compiler()["editions"][0]
                pack = json.loads((self.root / entry["path"]).read_bytes())
                self.assertIsNone(pack["passages"][1].get("role"))

    def test_unmarked_epub_toc_continuation_remains_searchable(self):
        self.cover_fixture(("index.xhtml", '<html><body><h1>Contents</h1><p><a href="#target">Index</a></p><p id="target">Index note</p></body></html>'),
                           ("continuation.xhtml", '<html><body><p><a href="chapter.xhtml#start">Yoga</a></p></body></html>'),
                           ("chapter.xhtml", '<html><body><h2 id="start"><a href="#start">Yoga</a></h2><p>Text</p></body></html>'))
        entry = self.run_compiler()["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p.get("role") for p in pack["passages"]], [None] * 6)

    def test_retired_ordered_html_component_blocks_partial_edition(self):
        self.add_file("html", HTML)
        first = self.data["files"]["file-html"]
        first["component_order"] = 1
        self.data["files"]["file-retired"] = {**first, "id": "file-retired", "component_order": 2}
        self.data["active_file_ids"] = [first["id"]]
        report = self.run_compiler()
        self.assertEqual(report["editions"], [])
        self.assertIn("incomplete", str(report["skipped"][0]["errors"]))

    def test_epub_contents_links_do_not_hide_subsequent_chapter(self):
        self.cover_fixture(("intro.xhtml", '<html><body><p>Example</p><p>By</p></body></html>'),
                           ("contents.xhtml", '<html><body><h1>Contents</h1><p><a href="chapter.xhtml#start">Yoga</a></p></body></html>'),
                           ("chapter.xhtml", '<html><body><h1 id="start">Yoga</h1><p>Om.</p></body></html>'))
        entry = self.run_compiler()["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p.get("role") for p in pack["passages"]],
                         ["publication", "publication", None, None, None, None])

    def test_non_english_and_corrupt_original_are_not_compiled(self):
        path = self.add_file("html", HTML)
        self.data["editions"][EDITION]["language"] = "Spanish"
        self.assertEqual(self.run_compiler()["skipped"][0]["reason"], "non-English")
        self.data["editions"][EDITION]["language"] = "English"
        path.write_bytes(HTML + b"changed")
        report = self.run_compiler()
        self.assertEqual(report["editions"], [])
        self.assertIn("SHA-256", report["skipped"][0]["errors"][0]["error"])

    def test_epub_spine_order_and_one_format_per_edition(self):
        self.add_file("html", HTML)
        source = self.root / "fixture.epub"
        with ZipFile(source, "w") as archive:
            archive.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>')
            archive.writestr("OPS/book.opf", '<package><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>')
            archive.writestr("OPS/a.xhtml", '<x:html xmlns:x="http://www.w3.org/1999/xhtml"><x:body><x:p>Alpha</x:p></x:body></x:html>')
            archive.writestr("OPS/b.xhtml", "<html><body><p>Beta</p></body></html>")
        self.add_file("epub", source.read_bytes())
        self.data["files"]["file-epub"]["document_metadata"] = {"rights": ["Publisher notice", "Publisher notice"]}
        report = self.run_compiler()
        pack = json.loads((self.root / report["editions"][0]["path"]).read_bytes())
        self.assertEqual([p["text"] for p in pack["passages"]], ["Beta", "Alpha"])
        self.assertEqual(report["editions"][0]["files"], ["file-epub"])
        self.assertEqual(pack["passages"][0]["source"]["member"], "OPS/b.xhtml")
        self.assertEqual(pack["works"][0]["rightsNotice"].count("Publisher notice"), 1)

    def cover_fixture(self, *chapters, guide_cover=None):
        source = self.root / "cover-fixture.epub"
        with ZipFile(source, "w") as archive:
            archive.writestr("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles></container>')
            manifest = "".join(f'<item id="c{i}" href="{name}" media-type="application/xhtml+xml"/>' for i, (name, _) in enumerate(chapters))
            spine = "".join(f'<itemref idref="c{i}"/>' for i in range(len(chapters)))
            guide = f'<guide><reference type="cover" href="{guide_cover}"/></guide>' if guide_cover else ""
            archive.writestr("OPS/book.opf", f"<package><manifest>{manifest}</manifest><spine>{spine}</spine>{guide}</package>")
            for name, markup in chapters:
                archive.writestr("OPS/" + name, markup)
        return self.add_file("epub", source.read_bytes())

    def test_image_only_cover_is_reported_without_fallback(self):
        for name in ("titlepage.xhtml", "Book-cover.xhtml", "Title.xhtml", "front.xhtml"):
            with self.subTest(name=name):
                self.cover_fixture((name, '<html xmlns="http://www.w3.org/1999/xhtml"><body><svg xmlns="http://www.w3.org/2000/svg"><title>Front cover</title><desc>Cover illustration</desc><image href="cover.jpg"/></svg></body></html>'),
                                   ("chapter.xhtml", "<html><body><p>Actual chapter.</p></body></html>"),
                                   guide_cover=name if name == "front.xhtml" else None)
                self.add_file("html", HTML)
                report = self.run_compiler()
                entry = report["editions"][0]
                self.assertEqual(entry["files"], ["file-epub"])
                self.assertEqual(entry["image_only_covers"], [{"file": "file-epub", "member": "OPS/" + name}])
                self.assertEqual(entry["passages"], 1)
                self.assertEqual(entry["fallback_errors"], [])

    def test_empty_or_image_only_chapters_still_fail(self):
        image = '<html><body><img src="page.jpg"/></body></html>'
        empty = "<html><body></body></html>"
        chapter = ("chapter.xhtml", "<html><body><p>Actual chapter.</p></body></html>")
        for first, second in [
            (("chapter1.xhtml", image), chapter),
            (("titlepage.xhtml", empty), chapter),
            (("Title.xhtml", empty), chapter),
            (chapter, ("Title.xhtml", image)),
            (("titlepage.xhtml", '<html><body><img hidden="hidden" src="cover.gif"/></body></html>'), chapter),
            (("titlepage.xhtml", '<html><body><div hidden=""><img src="cover.gif"/></div></body></html>'), chapter),
            (("titlepage.xhtml", '<html><body><svg xmlns="http://www.w3.org/2000/svg"><image href="cover.jpg"/><text>Visible words</text></svg></body></html>'), chapter),
            (("titlepage.xhtml", '<html><body><svg xmlns="http://www.w3.org/2000/svg"><title>Cover</title>Visible words<image href="cover.jpg"/></svg></body></html>'), chapter),
            (chapter, ("Book-cover.xhtml", image)),
            (("titlepage.xhtml", image), ("chapter.xhtml", empty)),
        ]:
            with self.subTest(first=first[0], second=second[0]):
                self.cover_fixture(first, second)
                self.add_file("html", HTML)
                entry = self.run_compiler()["editions"][0]
                self.assertEqual(entry["files"], ["file-html"])
                self.assertTrue(entry["fallback_errors"])
                self.assertEqual(entry["image_only_covers"], [])

    def test_consecutive_cover_and_title_pages_are_reported(self):
        image = '<html><body><img src="cover.jpg"/></body></html>'
        self.cover_fixture(("Book-cover.xhtml", image), ("Title.xhtml", image),
                           ("chapter.xhtml", "<html><body><p>Actual chapter.</p></body></html>"))
        entry = self.run_compiler()["editions"][0]
        self.assertEqual(entry["passages"], 1)
        self.assertEqual([cover["member"] for cover in entry["image_only_covers"]],
                         ["OPS/Book-cover.xhtml", "OPS/Title.xhtml"])

    def test_skipped_html_diagnostics_do_not_include_prose(self):
        self.add_file("html", b"<html><head><title>Example</title></head><!-- <p>Commented out</p><body><img> --><p>Private example text.</p></html>")
        self.assertEqual(self.run_compiler()["editions"], [])
        diagnostic = inspect_skipped_html(self.root)[0]
        self.assertEqual(diagnostic["paragraph_tags"], 1)
        self.assertEqual(diagnostic["body_tags"], 0)
        self.assertEqual(diagnostic["image_tags"], 0)
        self.assertEqual(diagnostic["selected_blocks"], 0)
        self.assertNotIn("Private example text", json.dumps(diagnostic))

    def test_diagnostics_respect_active_files_and_current_access(self):
        self.add_file("html", b"<html><p>Unreadable example.</p></html>")
        self.data["files"]["file-retired"] = dict(self.data["files"]["file-html"], id="file-retired")
        self.data["active_file_ids"] = ["file-html"]
        self.assertEqual(self.run_compiler()["skipped"][0]["reason"], "no supported complete representation")
        self.assertEqual([item["file"] for item in inspect_skipped_html(self.root)], ["file-html"])
        # A previously failed edition may become inactive or lose local permission.
        self.data["active_file_ids"] = []
        write_json(self.root / "catalogue/sivananda.json", self.data)
        with patch("compile_sivananda.verified_original") as read:
            self.assertEqual(inspect_skipped_html(self.root), [])
            read.assert_not_called()
        self.data["active_file_ids"] = ["file-html"]
        self.data["editions"][EDITION]["rights"]["local_access"] = None
        write_json(self.root / "catalogue/sivananda.json", self.data)
        with patch("compile_sivananda.verified_original") as read:
            self.assertEqual(inspect_skipped_html(self.root), [])
            read.assert_not_called()
        self.assertEqual(self.run_compiler()["skipped"][0]["reason"], "local access not documented")
        self.data["editions"][EDITION]["rights"]["local_access"] = "publisher_offers_free_access"
        write_json(self.root / "catalogue/sivananda.json", self.data)
        with patch("compile_sivananda.verified_original") as read:
            self.assertEqual(inspect_skipped_html(self.root), [])
            read.assert_not_called()

    def test_cover_alone_is_not_a_compiled_book(self):
        self.cover_fixture(("titlepage.xhtml", '<html><body><img src="cover.jpg"/></body></html>'),
                           ("Book-cover.xhtml", '<html><body><img src="cover2.jpg"/></body></html>'))
        self.assertEqual(self.run_compiler()["editions"], [])

    def add_pdf(self, texts, *, scanned_page=None, unsupported_filter=False):
        from pypdf import PdfWriter
        from pypdf.generic import (
            DecodedStreamObject, DictionaryObject, NameObject, NumberObject, TextStringObject,
        )

        writer = PdfWriter()
        for number, text in enumerate(texts, 1):
            page = writer.add_blank_page(width=612, height=792)
            font = DictionaryObject({
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            })
            resources = DictionaryObject({
                NameObject("/Font"): DictionaryObject({NameObject("/F1"): font}),
            })
            encoded = BytesIO()
            TextStringObject(text).write_to_stream(encoded)
            content = b"BT /F1 12 Tf 72 30 Td " + encoded.getvalue() + b" Tj ET"
            if number == scanned_page:
                image = DecodedStreamObject()
                image.set_data(b"\x00")
                image.update({
                    NameObject("/Type"): NameObject("/XObject"),
                    NameObject("/Subtype"): NameObject("/Image"),
                    NameObject("/Width"): NumberObject(1),
                    NameObject("/Height"): NumberObject(1),
                    NameObject("/ColorSpace"): NameObject("/DeviceGray"),
                    NameObject("/BitsPerComponent"): NumberObject(8),
                })
                resources[NameObject("/XObject")] = DictionaryObject({
                    NameObject("/Scan"): writer._add_object(image),
                })
                content = b"q 612 0 0 700 0 60 cm /Scan Do Q\n" + content
            stream = DecodedStreamObject()
            stream.set_data(content)
            if unsupported_filter:
                stream[NameObject("/Filter")] = NameObject("/UnsupportedFilter")
            page[NameObject("/Resources")] = resources
            page[NameObject("/Contents")] = writer._add_object(stream)
        output = BytesIO()
        writer.write(output)
        return self.add_file("pdf", output.getvalue())

    @unittest.skipUnless(importlib.util.find_spec("pypdf"), "optional PDF dependency not installed")
    def test_pdf_fallback_preserves_physical_pages(self):
        self.add_pdf(["First synthetic page.", "Page 2 of 2 contains synthetic body text."])
        self.add_file("html", b"<html><body><main></main></body></html>")
        self.assertEqual(self.run_compiler()["editions"], [])
        report = self.run_compiler(pdf_fallback=True)
        entry = report["editions"][0]
        self.assertEqual(entry["files"], ["file-pdf"])
        self.assertTrue(entry["fallback_errors"])
        self.assertEqual(entry["image_only_covers"], [])
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual([p["text"] for p in pack["passages"]], ["First synthetic page.", "Page 2 of 2 contains synthetic body text."])
        self.assertEqual([p["locator"] for p in pack["passages"]], ["PDF page 1", "PDF page 2"])
        self.assertEqual([p["source"]["page"] for p in pack["passages"]], [1, 2])
        self.assertTrue(all(p["source"]["member"] is None for p in pack["passages"]))
        self.assertEqual(pack["works"][0]["rights"], "local")
        self.add_file("html", HTML)
        self.assertEqual(self.run_compiler(pdf_fallback=True)["editions"][0]["files"], ["file-html"])

    @unittest.skipUnless(importlib.util.find_spec("pypdf"), "optional PDF dependency not installed")
    def test_pdf_empty_page_rejects_incomplete_representation(self):
        self.add_pdf(["First synthetic page.", ""])
        report = self.run_compiler(pdf_fallback=True)
        self.assertEqual(report["editions"], [])
        self.assertIn("PDF page 2", report["skipped"][0]["errors"][0]["error"])

    @unittest.skipUnless(importlib.util.find_spec("pypdf"), "optional PDF dependency not installed")
    def test_pdf_page_number_alone_rejects_scanned_body(self):
        for footer in ("2", "Page 2", "- 2 -", "Page 2 of 2", "2 / 2", "2/2", "PAGE 2 OF 2"):
            with self.subTest(footer=footer):
                self.add_pdf(["First synthetic page.", footer], scanned_page=2)
                report = self.run_compiler(pdf_fallback=True)
                self.assertEqual(report["editions"], [])
                self.assertIn("PDF page 2", report["skipped"][0]["errors"][0]["error"])

    @unittest.skipUnless(importlib.util.find_spec("pypdf"), "optional PDF dependency not installed")
    def test_unsupported_pdf_filter_does_not_stop_later_editions(self):
        self.add_pdf(["Unsupported stream."], unsupported_filter=True)
        later = "edition-" + "b" * 24
        self.data["editions"][later] = dict(self.data["editions"][EDITION], id=later)
        self.add_file("html", HTML)
        self.data["files"]["file-html"]["edition_id"] = later
        report = self.run_compiler(pdf_fallback=True)
        self.assertEqual([item["edition"] for item in report["editions"]], [later])
        self.assertEqual(report["skipped"][0]["edition"], EDITION)
        self.assertIn("NotImplementedError", report["skipped"][0]["errors"][0]["error"])

    @unittest.skipUnless(importlib.util.find_spec("pypdf"), "optional PDF dependency not installed")
    def test_pdf_fixture_preserves_literal_backslash_and_parentheses(self):
        sample = r"Literal \n and (parentheses)."
        self.add_pdf([sample])
        entry = self.run_compiler(pdf_fallback=True)["editions"][0]
        pack = json.loads((self.root / entry["path"]).read_bytes())
        self.assertEqual(pack["passages"][0]["text"], sample)

    def test_bad_epub_falls_back_to_verified_html(self):
        self.add_file("epub", b"not a zip")
        self.add_file("html", HTML)
        report = self.run_compiler()
        self.assertEqual(report["editions"][0]["files"], ["file-html"])
        self.assertTrue(report["editions"][0]["fallback_errors"])

    def test_unordered_html_components_are_not_combined(self):
        self.add_file("html", HTML)
        other = dict(self.data["files"]["file-html"], id="file-html-2")
        self.data["files"][other["id"]] = other
        self.assertEqual(self.run_compiler()["editions"], [])

    def test_unsafe_original_path_is_rejected(self):
        self.add_file("html", HTML)
        self.data["files"]["file-html"]["local_path"] = "../outside.html"
        report = self.run_compiler()
        self.assertEqual(report["editions"], [])
        self.assertTrue(report["skipped"][0]["errors"])

    def test_html_ignores_executable_and_navigation_content(self):
        self.assertEqual(html_blocks(b"<html><body><main><p>A<script>bad</script>B</p><nav>bad</nav><p hidden>Draft</p><div hidden><p>Hidden child</p></div><p>C</p></main></body></html>"),
                         ["A", "B", "C"])


    def test_optional_paragraph_end_tags(self):
        from compile_sivananda import PassageParser
        parser = PassageParser()
        parser.feed("<html><body>" + "<p>Paragraph" * 10000)
        self.assertLess(len(parser.stack), 10)
        self.assertEqual(parser.result(), ["Paragraph"] * 10000)

    def test_git_ancestor_rejected(self):
        self.root = self.root / "nested"
        self.root.mkdir()
        self.add_file("html", HTML)
        (self.root.parent / ".git").mkdir()
        with self.assertRaisesRegex(ValueError, "outside any Git checkout"):
            self.run_compiler()
        self.assertFalse((self.root / "compiled").exists())

    def test_interrupted_report_keeps_previous_pack(self):
        original = self.add_file("html", HTML)
        report = self.run_compiler()
        report_path = self.root / "reports/sivananda-compile.json"
        old_report = report_path.read_bytes()
        old_pack = self.root / report["editions"][0]["path"]
        old_bytes = old_pack.read_bytes()
        self.assertEqual(hashlib.sha256(old_bytes).hexdigest(), report["editions"][0]["sha256"])
        updated = HTML.replace(b"Second passage.", b"Second passage.</p><p>Third passage.")
        original.write_bytes(updated)
        self.data["files"]["file-html"]["sha256"] = hashlib.sha256(updated).hexdigest()
        def interrupt(path, value):
            if path == report_path:
                raise OSError("simulated interruption")
            write_json(path, value)
        with patch("compile_sivananda.write_json", side_effect=interrupt):
            with self.assertRaisesRegex(OSError, "simulated interruption"):
                self.run_compiler()
        self.assertEqual(report_path.read_bytes(), old_report)
        self.assertEqual(old_pack.read_bytes(), old_bytes)
        next_report = self.run_compiler()
        self.assertNotEqual(next_report["editions"][0]["path"], report["editions"][0]["path"])
        self.assertEqual(next_report["editions"][0]["passages"], 4)


if __name__ == "__main__":
    unittest.main()
