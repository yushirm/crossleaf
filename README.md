# Crossleaf

**Explore the living connections within Hindu thought.**

Crossleaf is a local-first, open-source knowledge explorer for Hindu scriptures, philosophical traditions and teachers. Beginning with the works of Swami Sivananda, it is building towards a knowledge atlas where concepts, passages and interpretations can be explored together without losing their original context.

The aim is not to replace reading, a teacher or a tradition with a chatbot. It is to make the journey from a question to an original passage easier, and the evidence behind a connection visible.

[![Code licence: Apache-2.0](https://img.shields.io/badge/code%20license-Apache--2.0-blue.svg)](LICENSE)

## Explore the Study Desk

The Study Desk is a working development prototype. It runs in your browser, with no backend, AI account or JavaScript package installation.

- **Read and search** passages across locally compiled editions, with edition filters and adjacent-passage navigation.
- **Discover concepts** through an editorial search vocabulary and highlighted literal mentions.
- **Inspect evidence** through source references and exact supporting text spans.
- **Build a private knowledge map** by recording reviewed concept associations and directional relationships, with explanations and source fingerprints.
- **Keep your library local**, including imported books, compiled indexes and exported review notebooks.

Literal mentions are discovery candidates, not verified philosophical relationships. The bundled demonstration uses original synthetic text, not quotations from Sivananda or Hindu scriptures.

## Quick start

Requirements: Python 3.11 or later and a modern browser.

Clone the repository and run the Study Desk:

```sh
git clone https://github.com/yushirm/crossleaf.git
cd crossleaf
python3 -m http.server 8000 --bind 127.0.0.1 --directory prototype
```

On Windows, use `py` in place of `python3` throughout this README.

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Try searching for **vairagya** in the synthetic demo, then select a concept and inspect the evidence behind a displayed connection.

No book downloads are needed for this demonstration.

## Build a local Sivananda library

Crossleaf maintains a [public bibliographic catalogue](data/sivananda-catalogue.json) of works, editions and source links. Its acquisition tools obtain files from reviewed publisher sources, including the [Divine Life Society](https://www.dlshq.org/download/), for permitted local use.

From the repository root:

```sh
# Acquire a small pilot collection
python3 scripts/acquire_sivananda.py --limit 8

# Compile acquired English editions
python3 scripts/compile_sivananda.py

# Verify the original files
python3 scripts/acquire_sivananda.py --verify
```

For a full acquisition, run `python3 scripts/acquire_sivananda.py` without the limit. The downloader supports resuming interrupted acquisitions and verifies saved originals using SHA-256.

By default, the library is stored in a sibling directory named `crossleaf-data`, outside the Git checkout. Both scripts accept `--root` to select another location outside Git. Use a local filesystem that supports hard links.

Start the Study Desk as above, choose **Open compiled library folder**, and select the library directory. The browser checks the compilation report and pack hashes before importing the library.

The standard compiler supports English EPUB and HTML. An optional PDF text-layer extractor can be installed separately; see the [compiler guide](docs/sivananda-compiler.md). Extraction quality still needs checking against publisher originals.

The [remote content pilot](docs/remote-content-handover.md) delivers a checksum-verified synthetic library to authorised pilot readers. It uses the same Study Desk and preserves the local import workflow. See the [hosting eligibility report](docs/remote-content-rights.md) for publisher rights.

## How it works

```mermaid
flowchart LR
    A[Authorised sources] --> B[Local originals and provenance]
    B --> C[Local compiler]
    C --> D[Study Desk]
    D --> E[Private evidence reviews]
    E --> F[Reviewed concept map]
```

Crossleaf preserves original files separately from its derived reading and search data. It aims to distinguish scriptures, translations, commentaries, editorial descriptions and interpretations. A matching phrase is not proof of a doctrinal relationship; meaningful connections require supporting evidence and review.

## Development status

Crossleaf is under active development, before its first public reader release.

| Area | Status |
| --- | --- |
| Source catalogue and acquisition | Implemented |
| English-first local compilation | Implemented; extraction validation ongoing |
| Cross-edition reader and search | Working prototype |
| Concept vocabulary and private evidence review | Working prototype; real-corpus review pending |
| Public Sivananda reader pilot | In development |

The documented compiler run produced **46,757 extracted blocks across 48 English editions**. These are extraction results, not a claim of transcription accuracy, complete bibliography coverage or independently validated philosophical relationships.

The first public reader release will focus on Sivananda. The Bhagavad Gita, principal Upanishads and other Hindu collections are future candidates. Optional source-grounded AI inquiry and guided study are also planned, not required for reading or exploration.

## Documentation

| Guide | Description |
| --- | --- |
| [Vision and principles](docs/vision.md) | Mission, evidence standards and source boundaries |
| [Roadmap](docs/roadmap.md) | Milestones, acceptance criteria and future direction |
| [Acquisition](docs/sivananda-acquisition.md) | Publisher sources, catalogue coverage and local downloads |
| [Compiler](docs/sivananda-compiler.md) | Extraction, optional PDF support and limitations |
| [Study Desk](prototype/README.md) | Reader, search, import and development instructions |
| [Study vocabulary](docs/study-vocabulary.md) | Editorial terminology and literal mention discovery |
| [Private reviews](docs/private-reviews.md) | Evidence-backed associations and relationships |

## Development and contributions

The acquisition and default compilation tools use Python's standard library. The Study Desk uses vanilla HTML, CSS and JavaScript.

Run the checks from the repository root with Python 3.11+ and Node.js 22+:

```sh
python3 -m unittest discover -s tests -v
node --test prototype/core.test.mjs
node --check prototype/app.mjs
```

Issues and pull requests are welcome, particularly for source corrections, accessibility, extraction quality and evidence integrity. Keep changes focused, document provenance, and use original synthetic fixtures for tests. Do not commit downloaded books, private notebooks, local paths or restricted derived content.

## Source rights and licence

The source code is licensed under the [Apache License 2.0](LICENSE). Texts, translations, commentaries and other source materials have separate rights.

A freely downloadable edition is not automatically licensed for redistribution. Crossleaf keeps locally acquired originals and private compiled libraries outside public Git. The software and bibliographic catalogue are distinct from the underlying texts; only material with documented redistribution rights may be publicly bundled.

Crossleaf is an independent study tool, not a spiritual authority or an official publication of the organisations whose materials it references.

Inspired by [GitaViśva](https://github.com/HimanshuMohanty-Git24/gitaviswa) and [UpaSārathi](https://github.com/HimanshuMohanty-Git24/upasarathi).
