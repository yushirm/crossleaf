# Roadmap

The foundations are documented and the Sivananda acquisition pipeline has run on the development laptop. Build in small, independently reviewable increments.

| Milestone | Status | Exit gate |
|---|---|---|
| 0. Foundations | Complete | Hinduism-first mission, evidence rules, source-rights plan, and contributor guidance documented |
| 1. First vertical slice (development prototype) | Acquisition and synthetic reader merged; compiler ran locally (48 English editions, 46,757 extracted blocks); extraction verification pending | A small corpus of officially free editions for permitted local use, or original synthetic fixtures, imports reproducibly; reader, search, and a focused 2D map link to real source spans; automated tests catch broken evidence |
| 2. Sivananda catalogue and pilot (first public reader release) | Initial catalogue and local pilot complete; reader pending | Bibliographic inventory with coverage gaps and rights status; a representative Sivananda collection available through authorised free downloads or cleared bundled editions, reviewed links and source navigation |
| 3. Study and inquiry | Planned | Cross-book comparison, Sanskrit aliases, guided reading; optional AI answers cite source spans and abstain when evidence is insufficient |
| 4. Wider Hindu collections | Planned | Add authorised Gita and Upanishadic material; preserve edition, tradition, language and interpretation boundaries |
| 5. Laboratory | Later | Controlled comparisons of grounded vs ungrounded answers with matched prompts, ordinary retrieval controls, citation checks and human-reviewed evaluation |

Milestone 1 is for development and demonstration, not a public reader release. Milestone 2 ships when its representative collection and the first-release features in the README are ready. Where redistribution is not documented, provide official download links and permitted local import instead of hosting the books or derived restricted content. Pending redistribution permission does not block the software or catalogue release.

## Next engineering increment

Both reviewed compiler branches reproduced 48 of 49 English editions and all 46,757 ordered passage IDs, texts, locators and source records. The follow-up requires explicit TOC markup for default exclusions, validates ordered HTML coverage and optional reader structure, and keeps supplemental blocks out of the legacy citation sequence. The compiler distinguishes unavailable editions from retired ones, can recover a damaged current index without assuming prior coverage, and will not select a supplement-only representation. The current private index remains intact. Review PR #10 first, then draft PR #11. See the [validation report and handover](sivananda-refinement.md). Next corpus quality gate: check exclusions and mixed attribution against the originals, review PDF reading order, and test local OCR for Sivananda Vani. Parity is not a gold transcription.

Cross-edition search is merged. Keep non-English processing deferred. After corpus quality verification, add reviewed Hindu concept vocabulary and evidence-bound passage associations; no automatic doctrinal edges.

Select the simplest stack after a small experiment with representative documents. Prefer local files or SQLite/full-text search before introducing servers or graph databases. Use an ordinary 2D accessible interface and a simple data model. Build one complete workflow: import -> search -> concept -> evidence -> original passage. Do not require an API key. Keep the original text separate from derived indexes.

Acceptance checks:
- No dangling source or concept references; all published relationship evidence resolves to exact source spans.
- A relationship whose cited passage opens correctly but does not support the claimed connection is excluded from the map or clearly labelled as an unreviewed inference, never an established teaching. Test this with a passage that mentions two concepts without asserting the proposed relationship.
- Duplicate imports do not create duplicate records; malformed input fails clearly without corrupting existing data.
- Reader and search work without an AI key; navigation is keyboard-accessible.
- Catalogue and collect editions freely offered by authorised sources for permitted local use; preserve source URL, edition and rights notices. Test that an edition with pending redistribution rights remains discoverable by its official link but its text and affected derived material cannot appear in a public export. Bundle only material with documented public redistribution rights, including applicable open licences or public-domain status.
- Tests exercise the end-to-end workflow and at least one broken-evidence case.

## Explicitly deferred

Generic non-Hindu knowledge packs, enterprise hosting, distributed services, plugin systems, 3D rendering, and AI evaluation infrastructure are not part of the first release. Revisit only when real user needs justify them. The Laboratory is a later research tool, not a spiritual authority or clinical decision system.

## Decisions still open

Reader framework and index storage; ongoing edition reconciliation and rights review; terminology and ontology review; benchmark fixtures and metrics. Acquisition uses Python’s standard library, unchanged files and a local JSON catalogue.
