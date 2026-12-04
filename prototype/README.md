# Crossleaf study desk (development prototype)

A dependency-free, static browser application to test the reader, search, focused concept graph and source inspector. The sample data is original synthetic text, not Sivananda, scripture or commentary.

## Run

From the repository root, with Python 3:

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory prototype
```

Open http://127.0.0.1:8000. To search the acquired library, choose **Open compiled library folder** and select the sibling crossleaf-data directory once. The browser reads the current compilation report, acquisition catalogue and only the listed, hash-verified reader packs. It checks current local-access eligibility and source references before replacing the current corpus. Retired packs and originals are not opened. Selecting either picker again cancels the previous folder import before further reads; an already-started file read or hash may finish. Filter passages by edition and navigate adjacent passages within the same edition. Publication matter and contents labelled by the compiler are excluded from study search by default; check Include publication matter and contents to inspect them. Navigation retains every extracted block. Recompile older packs to enable classification. Search for vairagya, select the concept, inspect the incoming relationship and read the highlighted evidence. Select karma yoga to see a clearly labelled unreviewed inference. Import a local version-1 JSON file using the file picker. A failed import leaves the previous corpus intact; importing the same file replaces it rather than duplicating entries.

For source-only imports, the built-in [study vocabulary](../docs/study-vocabulary.md) provides literal concept mentions with highlighted original text, separate from reviewed associations and relationships. Search by term or editorial gloss; edition and structural filters apply to mentions. The synthetic demo retains its supplied concept graph. No recompile is required.

To record a local concept association, open a passage, expand **Review an association or relationship**, select a supporting span, choose a concept, explain the association and confirm checking the publisher original. To record a directional relationship, also choose a distinct target concept and enter a label and a rationale specific to the relationship; the concept map shows only explicitly saved local relationships. Export the private review notebook outside Git and reopen it after importing the same library. See [private reviews](../docs/private-reviews.md) for constraints and source-change handling.

Source-only imports open the vocabulary atlas. Its layout includes isolated concepts, with lines only for explicit private relationships in the active edition filter. Select a concept and expand Compare editions for separate literal-match, local association and local relationship counts; choose an edition to filter the index and explorer. Open reader passages and drafts remain intact, with an explicit notice if outside the filter. The atlas uses a keyboard-accessible catalogue on narrower screens, with the same directional relationship list. See [atlas exploration](../docs/atlas-exploration.md).

For parallel reading, open any passage and choose Pin / replace A or B, then open another passage from the same or a different edition and pin the other slot. Use View comparison to open the collapsible reading spread, with each extracted text alongside its own source details. The reader shows the current pinned passages without requiring the spread to stay open. Pins are session-only, retained across filters and notebook changes, and cleared when a new corpus is successfully imported. See [comparative study](../docs/comparative-study.md).

Choose **Reading journeys** to follow one of three editorial question sequences through the built-in vocabulary. Each step offers scoped source candidates and separately listed local reviews, with optional reversible read marks. Return to the atlas, compare passages or review exact evidence in the reader. Journey progress and last visited steps are session-only and reset on corpus replacement; it is not a measure of learning or spiritual attainment. See [guided study](../docs/guided-study.md).

Choose **Inquiry desk** to search the current library with a question. The local retrieval view identifies whole-word passage matches and recognised vocabulary aliases, then lists private reviews separately. It reports matched terms, edition scope and empty evidence without generating answers or transmitting content. See [local inquiry](../docs/local-inquiry.md).

Run checks with Node 22+ and Python 3.11+ (the round-trip test runs the actual compiler against synthetic HTML; set PYTHON to override the Python executable):

```sh
node --test prototype/core.test.mjs
node --check prototype/app.mjs
```

## Decisions and limits

Vanilla HTML, CSS and JavaScript, with a JSON corpus in memory, are sufficient for the small first slice; no build tool, backend or package installation is needed. The fixture demonstrates the work/edition, passage, concept and attributed relationship contract. Each work record represents one edition and stores source origin, source type and rights notice. Evidence records contain a passage ID, exact quote, UTF-16 start and exclusive end offsets; reviewed relationships require a written rationale; any optional review note must also be a nonempty string. Empty relationship lists are valid before review. It is not the downloader's catalogue format. A later converter will map acquired editions and their extracted passages into this contract once the downloader format is available.

The prototype validates references and literal evidence. It does not prove semantic entailment: review labels are supplied by the corpus author. Unreviewed connections are labelled in the graph and inspector. The bundled demo must pass a public-only rights validation; pending, restricted, local-only and unknown rights fail that gate. local imports are never uploaded. No public export operation exists yet; any future export needs a separate fail-closed gate. The application does not automatically persist user imports or notes. Explicit private review notebook export and import are available for source-only corpora.

Shortcut: 10 MiB per JSON pack and 128 MiB aggregate compiled-library import limit, with cached normalized text and linear in-memory search. Measure the real library on the laptop before introducing an indexed local store. Folder selection uses the browser's directory picker; SHA-256 verification requires a secure context such as localhost. The browser does not rehash original books; the compiler performed that check. The directory import is not a public export or a semantic review. Search shows full match counts and renders 50 results per category initially, with a button to reveal more. Latin transliteration accents are folded without stripping Devanagari vowel signs. The map shows at most four incoming and four outgoing edges, with all relationships listed below. No AI, external fonts or third-party scripts.

## Roadmap status

Foundation, acquisition and compiler are merged. Cross-edition library import is merged and confirmed on 48 acquired English editions. Conservative structural classification and corpus refinement are merged. The study vocabulary and literal mention discovery increment provides candidates for review; representative real matches and source extraction quality still require verification. Do not mark the Sivananda pilot or first public reader release complete until a representative real corpus is integrated and validated.
