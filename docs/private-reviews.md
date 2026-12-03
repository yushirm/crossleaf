# Private concept review notebook

The initial vocabulary supplies candidate matches, not verified associations. This increment lets a reader record a personal, source-checked assessment. It is not independent scholarly review or verified authorship. A reader may also explicitly record a directional relationship as a private, source-specific interpretation, never as established doctrine.

## Review a passage

1. Open a source-only library, choose a vocabulary concept or search for a passage, and open its source in the reader.
2. Compare the passage and context with the publisher original using the displayed edition, URL and locator. Expand Review an association or relationship.
3. Choose a concept, select a supporting span in the read-only text (up to 2000 UTF-16 code units), enter a short rationale, confirm checking the original and save.
4. Find saved associations separately from terminology matches in the concept explorer. A review may concern a passage that does not contain the literal term. Labelled publication and contents blocks cannot be reviewed through this workflow.
5. Export the private notebook to the private data directory, outside Git. Open the same source library first when restoring a notebook. Import replaces the current notebook only after every record is validated.

## Record a relationship

In the same editor, choose a starting concept and a different target concept. Enter a directional label (up to 120 characters), select the exact supporting span, explain why it supports that particular relationship and confirm against the original. A pair of associations or a co-occurrence does not create a relationship. Changing the selected claim or span requires renewed confirmation. One relationship per ordered concept pair and passage can be updated or removed; a reverse direction is a distinct record. The explorer shows incoming and outgoing connections from saved relationship records, with all evidence accessible below the focused map. Edition filtering applies to this map and evidence list. The record and its rationale are user-supplied, not independently verified. No automatic relationship discovery or published doctrine is added.

## Storage and safeguards

The notebook is a separate JSON file limited to 500 total records and 10 MiB of serialized JSON, enforced on save, import and export. Association-only notebooks retain version 1 and unchanged fingerprints. A notebook containing relationships uses version 2, which older readers reject rather than silently dropping relationship fields. Version 2 accepts both record types; the relationship fingerprint binds both vocabulary entries and the directional label. A record contains the vocabulary ID, passage ID, exact UTF-16 start and exclusive end offsets, literal quote, rationale, original-check attestation and SHA-256 binding the full passage, edition/source identity, known structural context and vocabulary entry. Spans cannot split a surrogate pair or CRLF line ending. One association per concept/passage pair can be updated or removed. The selected quote must match exactly; changes elsewhere in the passage, its source identity, recorded heading context or vocabulary entry invalidate the old record. No migration or fuzzy reattachment is attempted.

The application validates literal spans and fingerprints, not whether the reviewer actually consulted an original or whether a philosophical interpretation is correct. Imported notebook attestations and notes are user-supplied. No source packs, passage IDs, rights metadata or imported corpus relationships are changed. No network service, public export or automatic persistence is involved. A notebook can contain restricted excerpts and personal notes: keep it outside Git and do not upload it or publish it. Export requests a browser download; verify it completed. Since completion cannot be confirmed by the application, the discard warning remains after an export request. Reviews can be lost on reload or corpus replacement; the application warns before discarding edits. Unsaved form edits are not notebook records. Switching passages, concepts or notebooks prompts before discarding a changed draft. Changing a selected span or relationship claim after confirming the original requires confirmation again. Save the draft before exporting; the export includes saved records only.

Shortcut: explicit private JSON import/export and bounded in-memory notebook; add persistent storage only when the real workflow demonstrates that need. A notebook currently requires every referenced passage to exist and match the open corpus; use the complete matching library, not a partial selection. The reviewer's source check must be done manually.

Next: validate the workflow against representative publisher originals and record a small set of actual associations and explicit relationships. Do not infer relationships merely from two concepts appearing in a passage.
