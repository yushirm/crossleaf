# Roadmap

Status: proposed, not implemented. Build in small, independently reviewable increments. Keep this document current as decisions and work change.

| Milestone | Status | Exit gate |
|---|---|---|
| 0. Foundations | In review | Hinduism-first mission, evidence rules, source-rights plan, and contributor guidance documented |
| 1. First vertical slice (development prototype) | Next | A small rights-cleared or original synthetic corpus imports reproducibly; reader, search, and a focused 2D map link to real source spans; automated tests catch broken evidence |
| 2. Sivananda catalogue and pilot (first public reader release) | Planned | Bibliographic inventory with coverage gaps and rights status; a representative Sivananda collection with documented public redistribution rights, reviewed links and source navigation |
| 3. Study and inquiry | Planned | Cross-book comparison, Sanskrit aliases, guided reading; optional AI answers cite source spans and abstain when evidence is insufficient |
| 4. Wider Hindu collections | Planned | Add authorised Gita and Upanishadic material; preserve edition, tradition, language and interpretation boundaries |
| 5. Laboratory | Later | Controlled comparisons of grounded vs ungrounded answers with matched prompts, ordinary retrieval controls, citation checks and human-reviewed evaluation |

Milestone 1 is for development and demonstration with permitted fixtures, not a public reader release. Milestone 2 ships only when its authorised Sivananda corpus and the first-release features in the README are ready. Pending permissions delay that release, not development.

## Next engineering increment

Select the simplest stack after a small experiment with representative documents. Prefer local files or SQLite/full-text search before introducing servers or graph databases. Use an ordinary 2D accessible interface and a simple data model. Build one complete workflow: import -> search -> concept -> evidence -> original passage. Do not require an API key. Keep the original text separate from derived indexes.

Acceptance checks:
- No dangling source or concept references; all published relationship evidence resolves to exact source spans.
- A relationship whose cited passage opens correctly but does not support the claimed connection is excluded from the map or clearly labelled as an unreviewed inference, never an established teaching. Test this with a passage that mentions two concepts without asserting the proposed relationship.
- Duplicate imports do not create duplicate records; malformed input fails clearly without corrupting existing data.
- Reader and search work without an AI key; navigation is keyboard-accessible.
- Public exports include only material with documented permission for public redistribution (including documented public-domain status or applicable open licences); unknown, pending and restricted rights are excluded, including affected derived material. Test that an edition with pending rights cannot appear in a public export.
- Tests exercise the end-to-end workflow and at least one broken-evidence case.

## Explicitly deferred

Generic non-Hindu knowledge packs, enterprise hosting, distributed services, plugin systems, 3D rendering, and AI evaluation infrastructure are not part of the first release. Revisit only when real user needs justify them. The Laboratory is a later research tool, not a spiritual authority or clinical decision system.

## Decisions still open

Language/framework and storage selection; source edition inventory and rights; terminology and ontology review; benchmark fixtures and metrics. Record concrete decisions when evidence is available.
