# Exploring the vocabulary atlas

The source-only Study Desk opens a whole-vocabulary overview, including concepts without any source matches or reviewed records. Choose a concept to open its existing focused view, or return using Open vocabulary atlas. Private notebook imports and edition filters update the overview. Existing supplied corpus graphs and synthetic demonstration remain unchanged.

The overview uses native buttons arranged in a stable two-column catalogue. When the atlas panel is at least 320 CSS pixels wide and ResizeObserver is available, strokes connect concept pairs only when explicitly saved local relationship records support the connection. Grid rows grow to fit labels; strokes follow measured button bounds. These strokes are undirected visual guides; the expandable list gives the actual directions, labels and individual source records. Reciprocal connections share one stroke, without combining directional evidence. No proximity, node position, line or record count establishes a philosophical hierarchy, confidence, or doctrinal truth. In narrow panels or without ResizeObserver, the same buttons remain usable without strokes; the directional list remains available. All evidence records can be opened in the reader. No automatic relationships are inferred, including from shared sources or reviewed associations.

## Compare editions

In a focused vocabulary concept, expand Compare editions to see the whole open library, independent of the current edition filter. Each row identifies a particular edition and shows three separate quantities:

- Literal matches: distinct matching passage records, using the existing structural-content toggle.
- Local associations: saved single-concept assessments.
- Local relationships: explicit saved directional relationship records involving the concept, in either direction.

An edition can appear because it has a saved review even if it contains no literal match. Zero-evidence editions are omitted, not declared philosophically irrelevant. Select a row to filter the index and focused explorer to that edition, or use Explore all editions. The comparison stays open and focus returns to the selected control. An already open passage and its review draft remain intact; the reader explicitly labels when that passage belongs to a different edition. Both atlas and focused concept display the active edition scope. Counts do not measure independent corroboration, doctrinal importance or coverage of the entire bibliography. No passages are recompiled, copied into the repo, or transmitted.

## Limits and next gate

The overview derives from the small built-in vocabulary and bounded private notebook; it does not scan all source passages to draw a network. Edition comparisons use cached per-concept literal matches. The layout is deliberately simple, not a force simulation. Measure usability and lookup latency on the actual library before changing storage or adding graph dependencies. Browser interaction and representative publisher-original review are still required before claiming a validated public reader or scholarly atlas.
