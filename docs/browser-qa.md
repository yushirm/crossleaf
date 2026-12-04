# Study desk browser QA

The browser suite starts the static prototype on `127.0.0.1` and creates its own original synthetic corpus and compiled packs. Bibliographic records, source locators, review notes and excerpts in the fixtures are invented for testing. The application still runs without npm, an API key, a model or an external service. Playwright is an Apache-2.0 development dependency. [Playwright licence](https://github.com/microsoft/playwright/blob/main/LICENSE)

## Reproduce

Run these commands from the repository root with Node 22+ and Python 3.11+.

```sh
node --check prototype/app.mjs
node --test prototype/core.test.mjs
python -m unittest discover -s tests -v
cd prototype
npm ci --ignore-scripts --no-audit --no-fund
npx --no-install playwright install chromium
npm run test:browser -- --repeat-each=2
npm run benchmark
```

The browser job in Prototype checks installs Chromium and runs the suite once with retries disabled. Set `PLAYWRIGHT_CHANNEL=msedge` to use a locally installed Edge instead. Set `PYTHON` to a Python command on `PATH` if it differs from `python`. The suite generates four screenshot files named `synthetic-*.png` under `prototype/test-results/`, which Git ignores. Screenshots cover inquiry candidates, the vocabulary atlas, parallel reading and the narrow-screen reader. Each screenshot is cropped to the synthetic application panel. The next run clears test output.

## Verified with synthetic fixtures

The local run passed 59 Node tests, 65 Python tests and 11 Edge browser tests twice on Windows. Browser assertions cover the following workflows.

| Workflow | Browser evidence |
| --- | --- |
| Imports | A two-edition folder verifies its current packs and skips an unreferenced original. Invalid JSON, broken evidence and a bad second pack preserve the active corpus. A newer JSON selection supersedes in-flight folder or JSON reads. A late demo response preserves the user's import error. |
| Search, reader and atlas | Accent-folded search, edition and contents filters, adjacent navigation, keyboard focus, original URL and hash, out-of-filter reader state and per-edition literal/review counts. Contents remain reachable through adjacent navigation and carry a classification label. |
| Review editor and evidence | Required selection, rationale and renewed attestation. Repeated quotations retain exact UTF-16 offsets across emoji and CRLF. Co-occurrence and two associations yield zero edges. An explicit relationship shows the original direction and exact source span. |
| Drafts and notebook | Accept and dismiss discard prompts. A changed or detached editor cannot save a stale review after asynchronous hashing. A private download round-trips, stale fingerprints fail atomically, and an older upload or concurrent edit cannot replace newer reviews. |
| Parallel reading and journeys | Two attributed pins survive filtering and failed replacement. Duplicate pinning is rejected. Journeys retain drafts across scope changes, resume the prior step and support reversible read marks. Successful replacement clears the session state. |
| Inquiry | Lexical versus vocabulary-expanded hits, individually inspectable spans, edited question labelling and filter refresh. Metadata, substrings, labelled contents, absent subject words and empty queries exercise abstention. Inquiry remains usable with the browser offline after the static app loads. |
| Layout and requests | Keyboard activation and focus transitions, 320 CSS-pixel reflow, a 640 CSS-pixel viewport equivalent to the available width of a 1,280-pixel desktop at 200% zoom, and stacked comparison panels. The suite blocks unexpected browser requests and WebSockets and fails on browser warnings, errors or failed HTTP requests. |

Two functional regressions were fixed. The index and atlas now treat `structure.kind: contents` the same as the legacy contents role, consistent with inquiry and the review editor. A valid demo arriving during startup can now populate the reader without replacing a user import error. Screenshot review also exposed adjoining evidence labels and a cramped relationship input. Evidence metadata now starts on its own line, and the relationship input uses the editor width.

## Synthetic retrieval measurement

The benchmark generates 48 editions and 46,757 passages (23.0 MiB serialized) from varied-length original text with predictable matches, distractors and contents blocks. It runs the production deterministic inquiry function in Node. Eight explicit result checks cover ranking and tie order, edition scope, gloss expansion, the result cap, exact spans, metadata and contents near misses, negation and an empty query. Each timed run must satisfy its expected results. This measures controlled retrieval behaviour rather than human-judged relevance.

Timing excludes fixture generation, corpus validation, folder hashing and UI rendering. Each case records a first call on a fresh corpus and the median and 95th percentile of 20 subsequent calls on a warm corpus. There are no machine-dependent pass or fail latency thresholds. The real library's latency and relevance remain unmeasured by this QA run.

This local Windows x64 run used Node 26.14.0. All eight expected outcomes passed on every timed call. The two-concept cold query took 822 ms in this run, so the first full-library lookup remains worth measuring in the browser on the target laptop.

| Query case | Fresh (ms) | Warm p50 (ms) | Warm p95 (ms) |
| --- | ---: | ---: | ---: |
| Ranked lexical results and ties | 269.7 | 249.5 | 255.0 |
| One edition | 6.9 | 5.9 | 8.1 |
| Gloss expansion and result cap | 507.6 | 249.7 | 268.3 |
| Two concepts and separate spans | 822.0 | 279.3 | 291.2 |
| Title-only near miss | 258.2 | 251.3 | 260.4 |
| Contents-only near miss | 250.1 | 247.4 | 261.3 |
| Negation with an absent subject | 241.8 | 246.2 | 256.9 |
| No usable terms | 0.7 | 0.7 | 1.6 |

## Local-only validation before release

1. Use the exact release commit on your own machine. Start the prototype on loopback, import the current private compiled folder and keep the library, original files, notes, notebooks, screen captures and logs outside Git and cloud tools. Record only aggregate counts, timings and redacted outcomes for sharing. Resolve any current-versus-historical count mismatch against the local compiler report.
2. Select representative authorised originals across available formats and editions. Check author, edition, language, rights notice, publisher URL, original hash, locator, adjacent context, headings and extracted text. Include contents, front matter, Indic text, an imperfect extraction and a work available in multiple editions. Verify each exact highlight in context against its publisher original.
3. Before querying, record expected relevant passage IDs locally for a small set of real questions. Include transliteration variants, multi-concept queries, misleading co-occurrence and negation, title-only hits and questions with insufficient evidence. Assess whether the retrieved spans are relevant and whether they support the specific claim, given their edition and context. Time fresh and repeated queries with and without an edition filter. Keep these measurements separate from the synthetic timings.
4. Save an association after checking its original and separately assess whether a directional relationship is justified. Include a co-occurrence example that merits no edge. Export the private notebook locally, reopen it with the matching library and check that a stale record is rejected using a disposable local copy. Verify the export before replacing the active notebook.
5. Repeat the private workflow with the browser offline after first load. Check actual browser zoom, keyboard and assistive technology on your target devices. Review each edition's permitted use before any release or reuse of source content. Keep unsupported claims, unresolved extraction problems and works with unclear redistribution rights outside any published evidence or bundle.
