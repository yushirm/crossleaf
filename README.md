# Crossleaf

**Explore the living connections within Hindu thought.**

Crossleaf is an open-source, local-first knowledge explorer for Hindu scriptures, philosophical traditions and teachers. Its first major collection is the works of Swami Sivananda, starting with editions freely offered by the Divine Life Society and other authorised sources.

The goal is not to replace reading, a teacher or a tradition with a chatbot. It is to help readers find original passages, follow relationships between teachings, compare interpretations in context and investigate questions with evidence.

## First public release

The first public reader release is milestone 2: the Sivananda pilot. Readers can obtain freely available editions from their official sources for local use. The public release need not wait for blanket redistribution permission: it can ship the software and source catalogue, plus material with documented public redistribution rights. Milestone 1 remains a development prototype.

- A searchable library with stable, inspectable source references.
- A focused two-dimensional map of concepts, passages and relationships.
- Clear separation of original texts, translations, commentaries and interpretations.
- Reading and exploration without an AI account.

Later releases can add source-grounded inquiry, guided study, private notes and controlled AI evaluation. See the [roadmap](docs/roadmap.md) and [project principles](docs/vision.md).

## Scope

Hinduism is the product's centre of gravity, not a demonstration dataset for a generic platform. Sivananda comes first; the Bhagavad Gita, principal Upanishads and other Hindu traditions are future candidates. No single teacher or school represents all Hindu thought.

## Status

The Sivananda acquisition pipeline and [public source catalogue](data/sivananda-catalogue.json) are available. A [Study Desk prototype](prototype/README.md) is available. The English-first local compiler ran successfully on 46 acquired English editions (46,665 passages); the optional PDF fallback is merged. Extraction quality still requires validation.

## Acquire the Sivananda corpus

Install Python 3.11 or later. The downloader uses the standard library. From the repository root on Windows, run these commands in PowerShell.

```powershell
py -m unittest discover -s tests -v
py scripts/acquire_sivananda.py --limit 8
py scripts/acquire_sivananda.py
```

The second command downloads a small pilot. The third refreshes publisher listings and acquires new or failed files. Run it again to resume or update. Completed URLs are skipped when the original matches its recorded SHA-256.

The default location is a sibling directory called `crossleaf-data`. On Windows, keep one copy on the Windows drive. If using WSL, point to the same directory through `/mnt/c` and run one downloader at a time. Use a local filesystem that supports hard links.

```powershell
py scripts/acquire_sivananda.py --root 'D:\crossleaf-data'
py scripts/acquire_sivananda.py --verify
py scripts/acquire_sivananda.py --discover-only --export data/sivananda-catalogue.json
```

Files are stored under `originals/sivananda/<format>/`, their provenance and acquisition state under `catalogue/sivananda.json`, and the latest run report under `reports/sivananda-last-run.json`. The [acquisition notes](docs/sivananda-acquisition.md) describe source coverage, rights and edition matching.

## Compile the private reader library

After acquisition, run `py scripts/compile_sivananda.py` (or use `--root` with your acquisition directory). See [compiler instructions and limits](docs/sivananda-compiler.md). Originals stay unchanged. The generated private JSON collections are not for public redistribution.

To search all current compiled editions, start `py -m http.server 8000 --bind 127.0.0.1 --directory prototype`, open http://127.0.0.1:8000 and choose **Open compiled library folder**. Select the sibling `crossleaf-data` directory. The browser validates the current report and pack hashes; originals are not uploaded or opened. See the [Study Desk instructions](prototype/README.md).


## Sources and licence

Inspired by [GitaViśva](https://github.com/HimanshuMohanty-Git24/gitaviswa) and [UpaSārathi](https://github.com/HimanshuMohanty-Git24/upasarathi). Source code is Apache-2.0; texts, translations, commentaries and other materials have separate rights. No restricted texts are included in this repository.
