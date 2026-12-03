# Sivananda corpus refinement: laptop validation

## Operate the pipeline

Run from the checkout in PowerShell. These commands read the sibling `crossleaf-data` directory; pass `--root PATH` to the compiler for a different private library. Keep the library outside Git.

```powershell
py -m pip install -r requirements-pdf.txt
# Representative HTML, EPUB, digital PDF, mixed attribution, and the deferred scan:
py scripts/compile_sivananda.py --pdf-fallback --sample edition-5c89870c1ac9b4dba5250136 --sample edition-771e4f8969504f1e74fa5314 --sample edition-8eb75f29ea4c375e51cd5215 --sample edition-6df178bcefaf6cc5df8edaae --sample edition-de34a0c80edd62a2580888ac --sample edition-af57c92f1456149fd808419f
node scripts/verify_study_library.mjs ../crossleaf-data sample
# Full eligible English library; rerun the same command to resume or incorporate changes:
py scripts/compile_sivananda.py --pdf-fallback
node scripts/verify_study_library.mjs ../crossleaf-data
py scripts/acquire_sivananda.py --verify
```

To retry one edition, repeat `--sample EDITION_ID` with the ID from `skipped` in the private report. A successful sample does not change the reader's current report. After a retry, run the full command to publish it. If a full run cannot rebuild a previously published, still-eligible edition, it exits nonzero, writes `reports/sivananda-attempt.json`, and leaves the current report in place. Fix the issue in that report before retrying; the old report does not imply its inputs are still valid. Do not delete old packs or edit original bytes. View the reader through the [Study Desk instructions](../prototype/README.md). To review one sample pack in the UI without replacing the current library, open the individual JSON pack listed in `reports/sivananda-sample.json` with the file picker.

If the report points to a pack whose SHA-256 no longer matches, first verify the originals. Move just the confirmed corrupt pack to a quarantine directory inside the private library (keep its original filename for investigation), then rerun the full compile and reader verifier. The compiler will not overwrite an existing file at a content-addressed pack path, even when that file is damaged.

### Local data layers

- **Bronze:** unchanged original publisher bytes and `catalogue/sivananda.json` (URLs, checksums, identities, rights and acquisition state).
- **Silver:** extracted source blocks and optional `structure` in the private edition packs. It shares the same files as Gold to avoid duplicating source text. `structure.headings` references earlier heading passage IDs in the same source file; `headingLevel`, `element`, and `kind` come from markup. `lines` retains explicit line boundaries without changing searchable passage text. Recognised navigation and publication matter stay in the pack, marked with `role`; the existing reader switch can include them in search. Explicit source semantics can identify a verse or footnote, but not who wrote it.
- **Gold:** the same version-1 private packs, indexed by `reports/sivananda-compile.json`, retaining original rights, text, source URL, SHA-256 and locator. The verifier uses the reader's actual folder loader and search; it checks same-source heading references, line/text parity, and the public-only rights gate. It does not prove the original source itself was transcribed correctly.

`compiled/sivananda-checkpoints/` records editions that built without an earlier representation failing. A fallback pack can still be used, but the next run retries the preferred representation. Keys include the Python and PDF library versions, compiler/acquisition code, and each edition's catalogue inputs. Even a cache hit checks relevant original hashes, the checkpoint entry checksum and the saved pack's hash. The compiler processes one edition at a time; the report records selected files, fallback errors and known leading image covers, and the catalogue retains alternate formats. Exact normalized block repetitions are grouped by SHA-256 in the private index at `quality.repeat_index`. The index contains passage IDs, not matching text. Repetition is not evidence of boilerplate, a common author, or equivalent translations. No passages are removed for repetition.

## Results

| Measure | Windows laptop result |
| --- | ---: |
| Original files passing SHA-256, before and after | 183 |
| English editions compiled | 48 of 49 (30 HTML, 16 EPUB, 2 PDF) |
| English scan deferred / non-English skipped | 1 / 25 |
| Source blocks, before and after | 46,757 |
| Editions with exact ordered passage ID, text and provenance parity against the prior report | 48 of 48 |
| Publication and contents blocks excluded from default search, retained in packs | 176 + 556 |
| Heading blocks / blocks with heading context / blocks with explicit lines | 3,994 / 44,519 / 2,850 |
| Blocks with Devanagari / blocks with Unicode replacement characters | 1,675 / 2 |
| Exact-text repeat groups / associated passage IDs | 3,695 / 9,122 |
| Known leading image-only EPUB covers omitted and reported | 18 |
| Full run with 4 sample cache hits / warm run with 46 hits and 2 retried fallbacks | 2.891 s / 1.082 s |
| Peak compiler working set (Windows process measurement) | 86,110,208 bytes |
| Study Desk loader + search under Node; peak RSS | 0.524 s / 242,020 KiB |
| Gold packs (size before → after) | 37,291,625 → 48,302,833 bytes |

Parity compared each ordered `(passage ID, text, source)` tuple before and after and emitted counts only. It proves retention against the existing compiler, not full coverage against the publisher originals. The baseline report snapshot is kept locally in `reports/sivananda-baseline-pre-refinement.json` on the development laptop. The five readable samples matched all of their 9,778 baseline blocks. The exclusion count measures the resulting library against unfiltered search, not 732 new exclusions beyond PR #10. Per-edition summaries and review leads stay in the private reports. No private source text was included in console diagnostics or this report.

## Engine choice and review queue

Keep the existing HTML and EPUB parsing path: it already selects publisher content and follows the EPUB spine. The sample added structure without losing or rewriting the baseline blocks, so a wholesale parser migration is not justified for this increment. For the two selected digital PDFs (21 and 71 pages), `pypdf` plain extraction produced 8,465 and 19,461 whitespace tokens; layout mode produced 8,468 and 19,443. Only 3 and 6 pages respectively had identical token order. This does not establish which ordering is correct. Keep plain extraction with physical page locators, and review PDF reading order and paragraph boundaries before any switch. `pypdf` provides both modes and is not an OCR engine.[1] No Docling dependency or model was installed; its OCR configuration would add an engine or model to evaluate.[2]

- **Sivananda Vani**: the acquired frameset and ZIP contain 120 JPEG scans and eight HTML members. Tesseract was not installed on the native laptop or the checked WSL distro; no OCR quality test was run.[3] Establish image order, use local OCR, and review a sample against the originals before reader import.
- **Attribution and exclusions**: the compiler does not infer scripture/translation/commentary boundaries or authorship from the edition credits. Real sample markup did not yield a verified attribution split. Review *Moksha Gita* and *Brahma Sutras*, the 732 default exclusions, and the two replacement-character blocks locally. `unidentified` counts blocks without an assigned role or source-semantic classification; these remain searchable.
- **Fidelity**: explicit line breaks are not verified verse boundaries. Block hierarchy is based on markup, not independently verified chapters. Table cells are not reconstructed into tables, and existing navigation, non-linear EPUB items, publisher layout, and PDF reading order can still hide or fragment material. Alternate file formats were not aligned or deduplicated. No semantic or approximate matching was attempted.

## Sources

[1] https://pypdf.readthedocs.io/en/latest/user/extract-text.html
[2] https://docling-project.github.io/docling/getting_started/installation
[3] https://tesseract-ocr.github.io/tessdoc/Installation.html
