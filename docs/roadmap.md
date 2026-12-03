# Roadmap

Status: proposed, not implemented. Build in small, independently reviewable increments. Keep this document current as decisions and work change.

| Milestone | Status | Exit gate |
|---|---|---|
| 0. Foundations | In review | Hinduism-first mission, evidence rules, source-rights plan, and contributor guidance documented |
| 1. First vertical slice | Next | A small rights-cleared or original synthetic corpus imports reproducibly; reader, search, and a focused 2D map link to real source spans; automated tests catch broken evidence |
| 2. Sivananda catalogue and pilot | Planned | Bibliographic inventory with coverage gaps and rights status; a representative authorised collection with reviewed links and source navigation |
| 3. Study and inquiry | Planned | Cross-book comparison, Sanskrit aliases, guided reading; optional AI answers cite source spans and abstain when evidence is insufficient |
| 4. Wider Hindu collections | Planned | Add authorised Gita and Upanishadic material; preserve edition, tradition, language and interpretation boundaries |
| 5. Laboratory | Later | Controlled comparisons of grounded vs ungrounded answers with matched prompts, ordinary retrieval controls, citation checks and human-reviewed evaluation |

## Next engineering increment

Select the simplest stack after a small experiment with representative documents. Prefer local files or SQLite/full-text search before introducing servers or graph databases. Use an ordinary 2D accessible interface and a simple data model. Build one complete workflow: import -> search -> concept -> evidence -> original passage. Do not require an API key. Keep the original text separate from derived indexes.

Acceptance checks:
- No dangling source or concept references; all published relationship evidence resolves to exact source spans.
- Duplicate imports do not create duplicate records; malformed input fails clearly without corrupting existing data.
- Reader and search work without an AI key; navigation is keyboard-accessible.
- Rights policy prevents restricted material entering a public export.
- Tests exercise the end-to-end workflow and at least one broken-evidence case.

## Explicitly deferred

Generic non-Hindu knowledge packs, enterprise hosting, distributed services, plugin systems, 3D rendering, and AI evaluation infrastructure are not part of the first release. Revisit only when real user needs justify them. The Laboratory is a later research tool, not a spiritual authority or clinical decision system.

## Decisions still open

Language/framework and storage selection; source edition inventory and rights; terminology and ontology review; benchmark fixtures and metrics. Record concrete decisions when evidence is available.
