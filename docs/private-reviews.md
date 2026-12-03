# Private concept review notebook

The initial vocabulary supplies candidate matches, not verified associations. This increment lets a reader record a personal, source-checked assessment. It is not independent scholarly review, verified authorship, or a doctrinal relationship.

## Review a passage

1. Open a source-only library, choose a vocabulary concept or search for a passage, and open its source in the reader.
2. Compare the passage and context with the publisher original using the displayed edition, URL and locator. Expand Review a concept association.
3. Choose a concept, select a supporting span in the read-only text (up to 2000 UTF-16 code units), enter a short rationale, confirm checking the original and save.
4. Find saved associations separately from terminology matches in the concept explorer. A review may concern a passage that does not contain the literal term. Labelled publication and contents blocks cannot be reviewed through this workflow.
5. Export the private notebook to the private data directory, outside Git. Open the same source library first when restoring a notebook. Import replaces the current notebook only after every record is validated.

## Storage and safeguards

The notebook is a separate version-1 JSON file, limited to 500 associations and 10 MiB of serialized JSON, enforced on save, import and export. A record contains the vocabulary ID, passage ID, exact UTF-16 start and exclusive end offsets, literal quote, rationale, original-check attestation and SHA-256 binding the full passage, edition/source identity, known structural context and vocabulary entry. Spans cannot split a surrogate pair or CRLF line ending. One association per concept/passage pair can be updated or removed. The selected quote must match exactly; changes elsewhere in the passage, its source identity, recorded heading context or vocabulary entry invalidate the old record. No migration or fuzzy reattachment is attempted.

The application validates literal spans and fingerprints, not whether the reviewer actually consulted an original or whether a philosophical interpretation is correct. Imported notebook attestations and notes are user-supplied. No source packs, passage IDs, rights metadata or relationships are changed. No network service, public export or automatic persistence is involved. A notebook can contain restricted excerpts and personal notes: keep it outside Git and do not upload it or publish it. Export requests a browser download; verify it completed. Since completion cannot be confirmed by the application, the discard warning remains after an export request. Reviews can be lost on reload or corpus replacement; the application warns before discarding edits. Unsaved form edits are not notebook records. Switching passages, concepts or notebooks prompts before discarding a changed draft. Changing a selected span after confirming the original requires confirmation again. Save the draft before exporting; the export includes saved associations only.

Shortcut: explicit private JSON import/export and bounded in-memory notebook; add persistent storage only when the real workflow demonstrates that need. A notebook currently requires every referenced passage to exist and match the open corpus; use the complete matching library, not a partial selection. The reviewer's source check must be done manually.

Next: validate the workflow against representative publisher originals and record a small set of actual associations. Do not infer relationships merely from two concepts appearing in a passage.
