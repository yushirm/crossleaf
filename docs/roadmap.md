# Roadmap

The foundations are documented and the Sivananda acquisition pipeline has run on the development laptop. Build in small, independently reviewable increments.

| Milestone | Status | Exit gate |
|---|---|---|
| 0. Foundations | Complete | Hinduism-first mission, evidence rules, source-rights plan, and contributor guidance documented |
| 1. First vertical slice (development prototype) | Acquisition and synthetic reader merged; compiler ran locally (48 English editions, 46,757 extracted blocks); extraction verification pending | A small corpus of officially free editions for permitted local use, or original synthetic fixtures, imports reproducibly; reader, search, and a focused 2D map link to real source spans; automated tests catch broken evidence |
| 2. Sivananda catalogue and pilot (first public reader release) | Initial catalogue and local pilot complete. Synthetic browser QA passed. Representative publisher-original and release validation pending | Bibliographic inventory with coverage gaps and rights status; a representative Sivananda collection available through authorised free downloads or cleared bundled editions, reviewed links and source navigation |
| 3. Study and inquiry | Parallel reading, guided study and deterministic local inquiry implemented and tested with synthetic fixtures | Cross-book comparison, Sanskrit aliases, guided reading; optional AI answers cite source spans and abstain when evidence is insufficient |
| 4. Wider Hindu collections | Planned | Add authorised Gita and Upanishadic material; preserve edition, tradition, language and interpretation boundaries |
| 5. Laboratory | Later | Controlled comparisons of grounded vs ungrounded answers with matched prompts, ordinary retrieval controls, citation checks and human-reviewed evaluation |

Milestone 1 is for development and demonstration, not a public reader release. Milestone 2 ships when its representative collection and the first-release features in the README are ready. Where redistribution is not documented, provide official download links and permitted local import instead of hosting the books or derived restricted content. Pending redistribution permission does not block the software or catalogue release.

## Next engineering increment

Compiler follow-ups #10 and #11 are merged. They preserved 48 of 49 English editions and all 46,757 ordered passage IDs, texts, locators, and source records in the reviewed runs; parity is not a gold transcription. See the [compiler validation report](sivananda-refinement.md) and the [document intelligence and ML pilot handover](corpus-pilot-handover.md).

Cross-edition search is merged. Keep the existing compiler, defer broad OCR and automatic semantic tagging, and retain Docling only as a candidate for specialist PDF extraction. Refine the corpus progressively as the knowledge atlas develops: start with a reviewed Hindu concept vocabulary and a small set of evidence-bound passage associations. Where the atlas exposes a concrete gap, verify the affected passages against the originals and record source-linked annotations without replacing the underlying text or passage IDs. Keep non-English processing deferred and do not generate automatic doctrinal edges.

First knowledge-layer increment: [study vocabulary and literal discovery](study-vocabulary.md) adds 14 editorial search entries and exact source-span candidates for source-only imports. This is not a reviewed ontology; no relationships are generated. A [private review notebook](private-reviews.md) adds the ability to record user-reviewed concept associations with exact source spans, rationale, original-check attestation and source fingerprints. The notebook supports separately attested, directional relationships with source fingerprints for both concepts, a focused local map and evidence inspection. Association-only version-1 notebooks remain compatible. The [vocabulary atlas](atlas-exploration.md) adds whole-vocabulary navigation and cross-edition evidence counts, without automatic edges or corpus changes. The [parallel reading view](comparative-study.md) adds two independently pinned source passages for cross-edition study without generated interpretation. [Guided study journeys](guided-study.md) add editorial reading questions, scoped source discovery and reversible session-only read marks. The [local inquiry desk](local-inquiry.md) adds question-driven deterministic retrieval with exact source spans, explicit vocabulary expansion and abstention from generated conclusions. Verify representative real matches and the local review workflow before treating any recorded claims as reviewed atlas evidence; no actual relationships have been independently reviewed yet.

The [browser QA handover](browser-qa.md) records the synthetic workflow checks, reproduced regressions, retrieval benchmark and local-only release checklist. Keep the dependency-free runtime and in-memory retrieval. Keep the original text separate from derived indexes.

The [remote content pilot](remote-content-handover.md) adds private R2 archives and versioned, checksum-verified reader releases behind a Worker, with public static hosting for the Study Desk. The pilot exercises the remote path with original synthetic content. [Edition eligibility](remote-content-rights.md) clears zero publisher editions for hosting. A publisher-backed release requires edition- and artifact-specific permissions, explicit operator approval, and representative source and release validation.

### Local inquiry ranking evaluation

The [local inquiry desk](local-inquiry.md) ranks exact topics, nearby context and rarer words in the active edition scope. A before-and-after evaluation on the same local snapshot of 48 editions and 46,757 passages used 52 questions and 67 query-and-scope cases. All ten negative controls passed, and result statuses, candidate counts and full-term-match counts were preserved across all 67 cases.

| Held-out top-ten measure | Before | After |
|---|---:|---:|
| Full-library lexical entries without a topic marker | 47 / 210 | 0 / 210 |
| Full-library lexical entries with a context anchor | 119 / 210 | 177 / 210 |
| Full-library vocabulary entries with a context anchor | 72 / 190 | 157 / 190 |
| Single-edition lexical entries without a topic marker | 32 / 80 | 9 / 80 |

The full-library rows cover 22 held-out questions and the single-edition row covers eight. The marker and context rules were fixed before tuning. One misleading relationship question still returned no context anchor in either top-ten list. Independent assessment of passage-level support remains a release gate.

In nine paired offline Edge cases, full-library repeat p95 decreased from 934 to 393 ms. Single-edition repeat p95 decreased from 30 to 18 ms, and its median first lookup increased from 326 to 339 ms. The frozen cases, private reference labels, before-and-after rankings and raw timings stay in the ignored local regression baseline. PDF visual reading order is the next source-validation task.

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
