# English-first local compilation

The acquisition catalogue is the input; no new downloads or network calls. Run from the repository root on the laptop after updating the checkout:

```powershell
py -m unittest discover -s tests -v
py scripts/compile_sivananda.py
```

The default root is the sibling crossleaf-data directory, as for acquisition; supply --root for a different location.

The compiler checks each selected original's SHA-256, uses one representation per English edition (EPUB spine first, HTML fallback), and writes private JSON files under `compiled/sivananda/` in the library. The latest `reports/sivananda-compile.json` lists compiled editions, selected source IDs, passage counts, skipped editions and fallback errors, and explicitly omitted leading image-only EPUB covers. Use the report as the current index; filenames include the SHA-256 of the serialized pack, so a failed or interrupted run leaves the previous report and its referenced packs intact. Older packs are retained but not listed if no longer compiled. A rerun produces the same bytes from unchanged inputs. No originals are modified.

Start the Study Desk with `py -m http.server 8000 --bind 127.0.0.1 --directory prototype`, open http://127.0.0.1:8000 and use the local JSON picker to open one pack listed in the report. Search passages without an AI key. The graph will be empty until concepts and relationships have actually been reviewed.

For unresolved English HTML editions, run `py scripts/compile_sivananda.py --inspect-skipped-html` after compilation. This prints structural counts from verified originals without emitting publisher prose or writing packs.

## Limits and quality gates

- English only; other downloaded languages remain untouched. PDF, MOBI, ZIP and scanned frameset editions are deferred. HTML sets with multiple files require unique explicit component order; incomplete representations are not compiled. Alternative files are preserved but not concatenated.
- Extracts visible HTML blocks and EPUB spine in source order. Only leading image-only pages identified by cover/title-page filenames or EPUB guide cover references may be omitted; every omission is reported. Other unreadable spine documents still reject the representation. The compiler prefers explicit main/post-content regions. Whitespace is normalized, not a diplomatic transcription; headings, tables, verse line breaks, navigation contamination and mixed author/commentary attribution require inspection on the actual books. Block locators are compiler-specific, not publisher page numbers. Each passage keeps original URL, SHA-256, file ID, block number and EPUB member where applicable. Do not treat the edition-level author as verified passage-level attribution.
- One pack per edition, not a deduplicated work across editions. No automatic philosophical relationships, concept matching, or public export. All packs fail the public-only reader gate. Keep the library outside every Git checkout (including ancestor directories).
- The 10 MiB reader limit is enforced. Report oversize and unsupported editions rather than silently truncating. Current corpus compiler must be exercised on the laptop originals; fixture tests cannot establish actual extraction quality.
