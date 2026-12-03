# Crossleaf study room

Development prototype, not a Sivananda corpus or a public reader release. Every bundled passage is original fictional test material, clearly attributed to Crossleaf contributors.

## Run locally

From the repository root, with Python 3 installed:

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory prototype
```

On Windows use `py -3` if `python` is unavailable. Open http://127.0.0.1:8000/ in your browser. Stop the server with Ctrl+C. No installation of JavaScript packages, database, accounts or AI keys required.

Try searching for **abhyasa**, selecting **Abhyāsa**, inspecting the relationship to Attention, and following the highlighted evidence in the source pane. Search **vairagya** to see the concept with an unreviewed relationship withheld.

Use "Open a local corpus" to import a version 1 JSON file, following the shape in [demo.json](demo.json). The file is read in the browser, never uploaded. Imports replace the current in-memory collection, not merge into it. Reopening a file is idempotent. Invalid imports retain the previous collection. Reloading the page resets the session. There is no public export or persistence feature yet.

## Data contract

An edition carries identity, source type, attribution and rights status. Passages refer to editions and have stable IDs and locators. Concepts have aliases. Relationships have explicit endpoints, a passage ID, UTF-16 start/end offsets (end exclusive), an exact quote and a review state. Reviewed relationships require a rationale; unreviewed relationships stay out of the map. A quote match validates location, not semantic support; the fixture's review is manually authored. Imported review labels are not independently authenticated.

Only the bundled demo is checked for documented redistribution rights. Local imported collections never become part of the shipped site. There is no export command. A future public pack compiler must check rights for the entire pack and its derived content, not simply trust arbitrary user-provided labels.

## Tests

Node 22+:

```sh
node --test prototype/model.test.mjs
node --check prototype/app.mjs
```

## Limits

Small collections only (5 MiB local import); search is an in-memory scan and the map shows direct reviewed neighbours. No original book parsing, persistent storage, AI inference or automatic Sivananda attribution. The independent downloader can remain unchanged; a later integration will map its actual manifest and extracted passages to this format. Do not commit local books or restricted derived data.
