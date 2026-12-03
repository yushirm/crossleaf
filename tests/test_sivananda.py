import argparse
from collections import Counter
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import sys
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch
from zipfile import ZipFile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / "scripts"))

import acquire_sivananda as acquisition
import sivananda_sources as sources

BOOK = (TESTS / "fixtures/sivananda_book.html").read_bytes()
PDF = b"%PDF-1.4\nsynthetic test document\n%%EOF\n"


@contextmanager
def publisher(redirect_target=None):
    calls = Counter()

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            calls[self.path] += 1
            responses = {
                "/robots.txt": (200, b"User-agent: *\nDisallow: /blocked\n", "text/plain"),
                "/book": (200, PDF, "application/pdf"),
                "/copy": (200, PDF, "application/pdf"),
                "/html": (200, BOOK, "text/html; charset=utf-8"),
                "/fake": (200, BOOK, "text/html; charset=utf-8"),
                "/wrong-title": (200, BOOK.replace(b"Thought Power", b"Service unavailable"), "text/html"),
                "/missing": (404, b"missing", "text/plain"),
            }
            if self.path == "/short":
                status, body, kind = 200, PDF[:15], "application/pdf"
                self.send_response(status)
                self.send_header("Content-Type", kind)
                self.send_header("Content-Length", str(len(PDF)))
                self.end_headers()
                self.wfile.write(body)
                return
            if self.path == "/retry":
                if calls[self.path] == 1:
                    self.send_response(503)
                    self.send_header("Retry-After", "3")
                    self.end_headers()
                    return
                status, body, kind = responses["/book"]
            elif self.path == "/wait":
                self.send_response(503)
                if calls[self.path] == 4:
                    self.send_header("Retry-After", "120")
                self.end_headers()
                return
            elif self.path in {"/redirect", "/elsewhere"}:
                self.send_response(302)
                self.send_header("Location", redirect_target if self.path == "/elsewhere" else "/blocked")
                self.end_headers()
                return
            else:
                status, body, kind = responses[self.path]
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):
            pass

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}", calls
        finally:
            server.shutdown()
            thread.join()


def record(base, suffix, fmt="pdf", edition=None):
    return sources.file_record(edition or {"id": "edition-test"}, base + suffix, base, fmt)


class DiscoveryTests(unittest.TestCase):
    def test_author_formats_links_and_variants(self):
        markup = (TESTS / "fixtures/sivananda_downloads.html").read_text(encoding="utf-8")
        records = list(sources.india_downloads(markup))
        self.assertEqual([row[0]["title"] for row in records],
                         ["Thought Power", "Practice of Brahmacharya", "Practice of Brahmacharya",
                          "Kingly Science Kingly Secret"])
        work, edition, files, _links = records[0]
        self.assertEqual(work["author"], "Swami Sivananda")
        self.assertEqual(edition["source_urls"], [sources.DOWNLOADS + "#thought"])
        self.assertEqual([file["format"] for file in files], ["html", "pdf", "epub"])
        self.assertEqual(len({row[1]["id"] for row in records}), 4)
        self.assertEqual(records[2][1]["variant"], "without Hatha Yogic illustrations")
        self.assertEqual(records[3][2][0]["source_url"], sources.DOWNLOADS + "#kingly")

    def test_catalogue_retains_other_languages_and_excludes_other_authors(self):
        row = ('<article class="book"><span class="code">HS99</span><h3>योग</h3>'
               '<div class="meta">Language: Hindi</div></article>')
        markup = (f'<section><h2>Swami Sivananda</h2>{row}</section>'
                  f'<section><h2>Swami Chidananda</h2>{row}</section>')
        ((work, edition, files, _),) = list(sources.india_catalogue(markup))
        self.assertEqual(work["title"], "योग")
        self.assertEqual(edition["language"], "Hindi")
        self.assertEqual(edition["catalogue_code"], "HS99")
        self.assertEqual(edition["availability"], "catalogue_only")
        self.assertEqual(files, [])

    def test_spanish_translation_shares_the_original_work_id(self):
        publisher_page = (
            '<p>LIBROS DE SWAMI SIVANANDA</p><a href="anger_sp.htm">La Conquista de la Ira</a>'
            '<p>LIBROS DE SWAMI VENKATESHANANDA</p><a href="shivananda_yoga_sp.htm">Shivananda Yoga</a>'
        )
        ((work, edition, files, _),) = list(sources.spanish_downloads(publisher_page, sources.SPANISH_INDEX))
        self.assertEqual(work["title"], "Conquest of Anger")
        self.assertEqual(edition["language"], "Spanish")
        self.assertEqual(edition["kind"], "translation")
        self.assertEqual(files[0]["download_url"], sources.DLS + "/spanish/anger_sp.htm")

    def test_moksha_editions_credit_commentator_and_languages(self):
        markup = (
            '<title>Moksha Gita by Swami Sivananda</title>'
            '<a href="/moksha/Moksha_Gita.pdf">PDF of this book</a>'
            '<a href="/moksha/Moksha_Gita.epub">EPUB of this book</a>'
            '<a href="/moksha/Moksha.Gita-French.pdf">PDF French translation</a>'
        )
        english, french = list(sources.moksha_downloads(markup, sources.MOKSHA))
        self.assertEqual(english[0]["id"], french[0]["id"])
        self.assertNotEqual(english[1]["id"], french[1]["id"])
        self.assertEqual(english[1]["attributions"], {"commentator": "Swami Krishnananda"})
        self.assertEqual([record["format"] for record in english[2]], ["pdf", "epub"])
        self.assertEqual(french[1]["language"], "French")

    def test_repaired_link_retains_original_listing_and_identity(self):
        listed = sources.DLS + "/download/vani.zip"
        file = sources.file_record({"id": "edition-test"}, listed, sources.DOWNLOADS, "zip")
        self.assertEqual(file["id"], sources.stable_id("file", listed))
        self.assertEqual(file["listed_url"], listed)
        self.assertEqual(file["download_url"], sources.DLS + "/download2/vani.zip")

    def test_authorized_scan_viewer_preserves_its_frame_manifest(self):
        frames = ["head.htm", "cont.htm", "publish.htm", "footer.htm"]
        markup = ('<html><head><title>Sivananda Vani</title></head><frameset>'
                  + ''.join(f'<frame src="{frame}">' for frame in frames) + '</frameset></html>')
        result = acquisition.html_metadata(markup.encode(), None, "Sivananda Vani", frameset=True)
        self.assertEqual(result["frames"], frames)
        with self.assertRaises(acquisition.AcquisitionError):
            acquisition.html_metadata(markup.encode(), None, "Sivananda Vani")

    def test_related_scripture_is_distinct_from_a_catalogued_translation(self):
        work, _ = sources.book_record("Bhagavad Gita for Busy People", sources.DOWNLOADS,
                                      sources.INDIA_PUBLISHER, "English", "web release", "direct")
        self.assertEqual(work["scripture_subject"], "Bhagavad Gita")
        self.assertNotIn("related", work)

    def test_checked_in_snapshot_has_linked_bibliography_and_public_file_fields(self):
        snapshot = json.loads((TESTS.parent / "data/sivananda-catalogue.json").read_text(encoding="utf-8"))
        works = {work["id"] for work in snapshot["works"]}
        editions = {edition["id"] for edition in snapshot["editions"]}
        self.assertEqual(len(works), len(snapshot["works"]))
        self.assertEqual(len(editions), len(snapshot["editions"]))
        self.assertEqual(len({file["id"] for file in snapshot["files"]}), len(snapshot["files"]))
        self.assertTrue(all(edition["work_id"] in works for edition in snapshot["editions"]))
        file_keys = {"id", "edition_id", "source_url", "download_url", "listed_url", "format",
                     "component_title", "component_order", "representation", "availability"}
        for file in snapshot["files"]:
            self.assertLessEqual(file.keys(), file_keys)
            self.assertIn(file["edition_id"], editions)
            self.assertIn(acquisition.origin(file["download_url"]), sources.ORIGINS)


class DownloadTests(unittest.TestCase):
    def test_unsafe_format_digest_and_path_are_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            for fmt, digest in (("../pdf", "a" * 64), ("pdf", "../../CON.exe"), ("CON", "a" * 64)):
                with self.assertRaises(acquisition.AcquisitionError):
                    acquisition.file_path(root, fmt, digest)
            with self.assertRaises(acquisition.AcquisitionError):
                acquisition.checked_path(root, Path("../escape"))

    def test_exact_duplicate_has_one_unchanged_original(self):
        with publisher() as (base, _), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            client = acquisition.Client({base}, 0)
            digests = {}
            first, second = record(base, "/book"), record(base, "/copy")
            for file in first, second:
                acquisition.acquire_file(client, root, file, "Thought Power", digests)
            self.assertEqual(second["duplicate_of"], first["id"])
            self.assertEqual(second["sha256"], first["sha256"])
            self.assertEqual(second["local_path"], first["local_path"])
            self.assertEqual((root / first["local_path"]).read_bytes(), PDF)
            self.assertEqual(len(list(root.rglob("*.pdf"))), 1)

    def test_short_transfer_retries_then_leaves_no_original_or_partial(self):
        with publisher() as (base, calls), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            delays = []
            client = acquisition.Client({base}, 0, sleep=delays.append)
            file = record(base, "/short")
            with self.assertRaises(acquisition.IncompleteDownload):
                acquisition.acquire_file(client, root, file, "Thought Power", {})
            self.assertEqual(calls["/short"], 4)
            self.assertEqual([delay for delay in delays if delay], [2, 4, 8])
            self.assertEqual(list(root.rglob("*.pdf")) + list(root.rglob("*.part")), [])

    def test_interruption_before_checkpoint_can_reuse_completed_file(self):
        with publisher() as (base, _), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            client = acquisition.Client({base}, 0)
            file = record(base, "/book")
            acquisition.acquire_file(client, root, file, "Thought Power", {})
            path = root / file["local_path"]
            before = path.stat().st_mtime_ns
            retry = record(base, "/book")
            acquisition.acquire_file(client, root, retry, "Thought Power", {})
            self.assertEqual(path.stat().st_mtime_ns, before)
            self.assertEqual(retry["local_path"], file["local_path"])

    def test_invalid_and_blocked_responses_do_not_publish(self):
        with publisher() as (base, calls), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            client = acquisition.Client({base}, 0)
            for suffix, fmt in (("/fake", "pdf"), ("/wrong-title", "html"),
                                ("/missing", "pdf"), ("/redirect", "pdf")):
                with self.subTest(suffix=suffix), self.assertRaises(acquisition.ERRORS):
                    acquisition.acquire_file(client, root, record(base, suffix, fmt), "Thought Power", {})
            self.assertEqual(calls["/missing"], 1)
            self.assertEqual(calls["/blocked"], 0)
            self.assertFalse(any(path.is_file() for path in root.rglob("*")))

    def test_retry_after_is_honoured(self):
        with publisher() as (base, calls), tempfile.TemporaryDirectory() as folder:
            delays = []
            client = acquisition.Client({base}, 0, sleep=delays.append)
            file = record(base, "/retry")
            acquisition.acquire_file(client, Path(folder).resolve(), file, "Thought Power", {})
            self.assertEqual(calls["/retry"], 2)
            self.assertIn(3, delays)

    def test_final_retry_after_defers_the_redirect_target_only(self):
        with publisher() as (target, requests), publisher(target + "/wait") as (base, calls):
            client = acquisition.Client({base, target}, 0, sleep=lambda _: None)
            with self.assertRaisesRegex(acquisition.AcquisitionError, "120s wait"):
                client.page(base + "/elsewhere")
            with self.assertRaisesRegex(acquisition.AcquisitionError, "Origin deferred"):
                client.page(target + "/book")
            client.page(base + "/book")
            self.assertEqual(requests["/wait"], 4)
            self.assertEqual(requests["/book"], 0)
            self.assertEqual(calls["/book"], 1)

    def test_epub_reading_order_must_reference_a_packaged_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "book.epub"
            with ZipFile(path, "w") as archive:
                archive.writestr("mimetype", "application/epub+zip")
                archive.writestr("META-INF/container.xml", '<container><rootfile full-path="book.opf"/></container>')
                archive.writestr("book.opf", '<package><manifest><item id="text" href="chapter.xhtml"/>'
                                 '</manifest><spine><itemref idref="text"/></spine></package>')
            with self.assertRaisesRegex(acquisition.AcquisitionError, "missing or external resource"):
                acquisition.validate(path, "epub", "Example book", None)
            with ZipFile(path, "a") as archive:
                archive.writestr("chapter.xhtml", "<html><body>Example chapter</body></html>")
            self.assertEqual(acquisition.validate(path, "epub", "Example book", None), {})

    def test_resume_skips_complete_files_and_preserves_rights(self):
        args = argparse.Namespace(cached=True, verify=False, discover_only=False, limit=None, export=None)
        with publisher() as (base, calls), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state = acquisition.read_catalogue(root / acquisition.CATALOGUE_PATH)
            work, edition = sources.book_record("Thought Power", base, "Example Publisher",
                                                "English", "web release", "direct")
            edition["rights"]["private_notes"] = "Example local review"
            file = record(base, "/html", "html", edition)
            acquisition.add_records(state, [(work, edition, [file], [])])
            state["active_file_ids"] = [file["id"]]
            acquisition.write_json(root / acquisition.CATALOGUE_PATH, state)
            client = acquisition.Client({base}, 0)
            with patch.object(acquisition, "Client", return_value=client):
                self.assertFalse(acquisition.run_acquisition(args, root))
                self.assertFalse(acquisition.run_acquisition(args, root))
            self.assertEqual(calls["/html"], 1)
            saved = acquisition.read_catalogue(root / acquisition.CATALOGUE_PATH)
            local = saved["files"][file["id"]]
            self.assertEqual((root / local["local_path"]).read_bytes(), BOOK)
            self.assertIn("Copyright © Example Publisher", local["document_metadata"]["rights_notices"])
            self.assertIn("Revised Edition: 2006", local["document_metadata"]["edition_statements"])
            export = acquisition.public_catalogue(saved)
            self.assertNotIn("private_notes", export["editions"][0]["rights"])
            public = export["files"][0]
            self.assertEqual(public["download_url"], base + "/html")
            self.assertNotIn("document_metadata", public)
            self.assertNotIn("local_path", public)

    def test_cached_run_does_not_download_a_delisted_file(self):
        args = argparse.Namespace(cached=True, verify=False, discover_only=False, limit=None, export=None)
        with publisher() as (base, calls), tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state = acquisition.read_catalogue(root / acquisition.CATALOGUE_PATH)
            work, edition = sources.book_record("Thought Power", base, "Example Publisher",
                                                "English", "web release", "direct")
            file = record(base, "/book", edition=edition)
            acquisition.add_records(state, [(work, edition, [file], [])])
            state["active_file_ids"] = []
            acquisition.write_json(root / acquisition.CATALOGUE_PATH, state)
            with patch.object(acquisition, "Client", return_value=acquisition.Client({base}, 0)):
                self.assertFalse(acquisition.run_acquisition(args, root))
            self.assertFalse(calls)
            snapshot = acquisition.public_catalogue(state)
            self.assertEqual(snapshot["files"][0]["availability"], "previously_listed")
            self.assertEqual(snapshot["editions"][0]["availability"], "previously_listed")
            self.assertEqual(snapshot["reconciliation"]["direct_works"], 0)

    def test_export_cannot_replace_private_catalogue(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state_path = root / acquisition.CATALOGUE_PATH
            acquisition.write_json(state_path, {"untouched": True})
            with patch.object(sys, "argv", ["acquire_sivananda.py", "--root", str(root),
                                            "--export", str(state_path)]):
                with self.assertRaises(SystemExit) as error:
                    acquisition.main()
            self.assertEqual(error.exception.code, 2)
            self.assertEqual(json.loads(state_path.read_text(encoding="utf-8")), {"untouched": True})

    def test_report_distinguishes_partial_html_editions(self):
        args = {"attempted": 0}
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            state = acquisition.read_catalogue(root / acquisition.CATALOGUE_PATH)
            work, edition = sources.book_record("Thought Power", "https://example.test", "Example Publisher",
                                                "German", "web release", "direct")
            host = "https://example.test"
            first = dict(record(host, "/first", "html", edition), component_order=1)
            second = dict(record(host, "/second", "html", edition), component_order=2)
            acquisition.add_records(state, [(work, edition, [first, second], [])])
            state["files"][first["id"]].update(status="downloaded", size_bytes=123)
            report = acquisition.report(root, state, {}, args)
            self.assertEqual(report["acquired_editions"], 0)
            self.assertEqual(report["partial_editions"], [edition["id"]])
