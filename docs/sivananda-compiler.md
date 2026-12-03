# English-first local compilation

For the current laptop results, sample and resume commands, and the Study Desk verification command, see [corpus refinement](sivananda-refinement.md).

Default study search excludes only conservative front matter and contents. The legacy contents heuristic stops at body headings or the first uncertain entry. It requires link-only text with a unique forward fragment in the same document; empty, self, missing, ambiguous and cross-file links remain searchable. An unmarked EPUB contents continuation in a different spine member is intentionally not inferred. This can leave real TOC entries searchable, but avoids hiding a new chapter. The toggle and source navigation still include structural blocks.

An ordered HTML set is incomplete if an active component is missing for a catalogue-known position, even if the missing URL is retired. Retired files are not read or restored. An active replacement at the same position or a complete alternate format can still supply the edition.

The acquisition catalogue is the input; no new downloads or network calls. Run from the repository root on the laptop after updating the checkout:

```powershell
py -m unittest discover -s tests -v
py scripts/compile_sivananda.py
```

The default root is the sibling crossleaf-data directory, as for acquisition; supply --root for a different location.

The compiler checks each selected original's SHA-256, uses one representation per English edition (EPUB spine first, HTML fallback), and writes private JSON files under `compiled/sivananda/` in the library. The latest `reports/sivananda-compile.json` lists compiled editions, selected source IDs, passage counts, skipped editions and fallback errors, and explicitly omitted leading image-only EPUB covers. Use the report as the current index; filenames include the SHA-256 of the serialized pack, so a failed or interrupted run leaves the previous report and its referenced packs intact. Older packs are retained but not listed if no longer compiled. A rerun produces the same bytes from unchanged inputs. No originals are modified.

Start the Study Desk with `py -m http.server 8000 --bind 127.0.0.1 --directory prototype`, open http://127.0.0.1:8000 and use the local JSON picker to open one pack listed in the report. Search passages without an AI key. The graph will be empty until concepts and relationships have actually been reviewed.

For unresolved English HTML editions, run `py scripts/compile_sivananda.py --inspect-skipped-html` after compilation. This prints structural counts from verified originals without emitting publisher prose or writing packs.

## Optional PDF fallback

For English editions that cannot be read as EPUB or HTML, install the pinned BSD-3-Clause PDF text extractor and opt in:

```powershell
py -m pip install -r requirements-pdf.txt
py scripts/compile_sivananda.py --pdf-fallback
```

PDF extraction retains one normalized passage per physical PDF page and its source hash. It does not reconstruct printed page numbers, verse boundaries, columns or reading order. Empty pages and pages containing only a numeric page label or page counter (such as Page 2 of 2 or 2 / 2) reject that representation rather than silently omitting possible scanned content. This conservative check also rejects a genuinely numeric-only page; it is not a general scan detector. Unsupported PDF stream filters are reported as representation failures, and compilation continues with other candidates or editions. Inspect the actual books before relying on the output. The default command remains dependency-free; EPUB and HTML retain priority. No external service or OCR is used.

## Study content classification

The compiler retains every extracted block and its existing identifier and locator. It labels a narrow leading sequence of identifiable publication blocks and explicit contents headings with subsequent link-only entries. The report records counts per edition as `structural_blocks`. Search excludes those labels by default; the full-source toggle and adjacent-passage navigation still expose them. No length-based discard, rewriting, or semantic attribution is performed. PDF text remains page-level and unclassified. Unlabelled blocks are not certified teachings: unlinked contents, other boilerplate and malformed extraction may still require review. Recompile with the same PDF fallback option to regenerate the labelled packs.

## Limits and quality gates

- English only; other downloaded languages remain untouched. PDF text-layer extraction is optional; MOBI, ZIP and scanned frameset OCR are deferred. HTML sets with multiple files require unique explicit component order; incomplete representations are not compiled. Alternative files are preserved but not concatenated.
- Extracts visible HTML blocks and EPUB spine in source order. Only leading image-only pages identified by cover/title-page filenames or EPUB guide cover references may be omitted; every omission is reported. Other unreadable spine documents still reject the representation. The compiler prefers explicit main/post-content regions. Whitespace is normalized, not a diplomatic transcription; headings, tables, verse line breaks, navigation contamination and mixed author/commentary attribution require inspection on the actual books. Block locators are compiler-specific, not publisher page numbers. Each passage keeps original URL, SHA-256, file ID, block number and EPUB member where applicable. Do not treat the edition-level author as verified passage-level attribution.
- One pack per edition, not a deduplicated work across editions. No automatic philosophical relationships, concept matching, or public export. All packs fail the public-only reader gate. Keep the library outside every Git checkout (including ancestor directories).
- The 10 MiB reader limit is enforced. Report oversize and unsupported editions rather than silently truncating. Current corpus compiler must be exercised on the laptop originals; fixture tests cannot establish actual extraction quality.
