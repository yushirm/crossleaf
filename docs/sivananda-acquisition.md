# Sivananda corpus acquisition

Crossleaf collects publisher-offered files for permitted local use. The original bytes retain the rights notices. The local catalogue also captures front-matter notices from HTML and metadata from EPUB when available. PDF and MOBI rights often require reading the original. Record permission for any intended public reuse at the edition and format level. For example, the English HTML *Self-Knowledge* identifies a free-distribution web reprint, and *Guru-Bhakti Yoga* restricts redistribution from other sites. [Self-Knowledge](https://www.dlshq.org/download/self-knowledge/), [Guru-Bhakti Yoga](https://www.dlshq.org/download/guru-bhakti-yoga/), [DLS publishing contact](https://www.dlshq.org/books/complete-works-of-swami-sivananda/)

## Sources and coverage

| Source | How it is used |
| --- | --- |
| [DLS free books](https://www.dlshq.org/download/) | Collect listed formats from Sivananda’s section. Keep both versions of *Practice of Brahmacharya*, distinguished by their illustrations. |
| [DLS catalogue](https://www.dlshq.org/catalogue/dls-catalogue.html) | Record title, language, catalogue code and detail links. Includes English, Hindi and Telugu editions in the Sivananda section. |
| [DLS Complete Works](https://www.dlshq.org/books/complete-works-of-swami-sivananda/) and [historical copy](https://venkatesalibrary.wordpress.com/wp-content/uploads/2014/10/complete-works-of-swami-sivananda.pdf) | The live page omits the actual bibliography. The historical copy and checked-in transcription supply title leads and spelling variants. |
| [DLS Spanish books](https://www.dlshq.org/spanish/index_sp.htm) | Collect the Spanish translations linked by the Sivananda book section. Articles and Venkatesananda’s book appear under separate headings. |
| [Brahma Sutras](https://www.swami-krishnananda.org/bs_0.html) and [Moksha Gita](https://www.swami-krishnananda.org/moksha_00.html) | Collect the full-book releases. The former is referred by the DLS free-books page. The latter credits Sivananda for the poem and Krishnananda for the commentary. |
| [Yoga Vidya books](https://www.yoga-vidya.de/yoga-buch/sivananda/) | Catalogue reviewed German translations and acquire the publisher’s full *Autobiographie* PDF and its separately served HTML pages for *Feste und Fastentage im Hinduismus*. The German editor records DLS permission for the latter translation. [Autobiographie copyright page](https://www.yoga-vidya.de/fileadmin/yv/onlinebuecher_pdf/Autobiographie-SwamiSivananda.pdf#page=2), [German publisher’s foreword](https://www.yoga-vidya.de/yoga-buch/sivananda/feste-und-fasten/vorwort-des-deutschen-herausgebers/) |
| [DLS South Africa publications](https://sivananda.dls.org.za/online-resources/publications/hard-cover.html) and [free PDF shop](https://worldshop.sivananda.dls.org.za/product-category/free-pdfs/) | The publications range and reading room provide titles and excerpts. The zero-price PDF products require checkout and individual authorship is unclear. Keep their links as leads. The Society also reports several previously free event booklets. [2021 Parliament report](https://sivananda.dls.org.za/news/news-reports/report-2021-parliament-of-the-world-s-religions.html) |

The catalogued works are provisional title groups. Jesus, Krishna and other figures in titles do not determine authorship. Attribution comes from the source’s author section or edition credits. The older bibliography includes *Inspiring Talks of Gurudev Sivananda* and *Sivananda: Day-to-Day*, which have separate editorial authorship and were left out of the author-title transcription. The *Daily Readings* record credits Sivananda as the source author. Books by Venkatesananda such as *Sivananda Yoga* and biographies such as *Saint Sivananda* fall outside the authored collection. Unaffiliated mirrors, including GurudevSivananda.org, yielded leads whose edition-specific permission remained unverified. [DLS author sections](https://www.dlshq.org/download/), [mirror listings](https://gurudevsivananda.org/)

## Verified acquisition on 3 December 2026

| Measure | Result |
| --- | ---: |
| Provisional work records | 362 |
| Edition records and sales catalogue listings | 289 |
| Locally acquired works and editions | 58 works, 74 editions |
| Catalogue or bibliography only | 296 work records |
| Online reading links only | 8 work records |
| Original files stored | 183 |
| Exact duplicate responses and unresolved downloads | 0 duplicates, 0 failures |
| Original file bytes | 108,467,626 |

The stored files include 101 HTML, 51 PDF, 16 EPUB, 14 MOBI and one ZIP. The acquired editions include 49 English, 22 Spanish, two German and one French. The first full run exposed obsolete links for *Sivananda Vani* and the Spanish *Life and Teachings of Lord Jesus*. The downloader retains the listed URLs and uses the replacements verified on the same publisher’s site. *Sivananda Vani* includes a frameset and a companion ZIP with 120 scanned images and eight HTML files. The final SHA-256 check passed on all 183 originals. A cached rerun skipped all 183 files. Thirteen automated tests passed.

## What the catalogue measures

- A work is a provisional title group with an author role and any known alternate titles or relationships. A scripture subject identifies the text being discussed without assigning the relationship to a particular translation. Unresolved title matches and translations can still produce separate work records.
- An edition groups formats offered as one release. Illustrated and unillustrated versions of the same work have separate edition IDs. Sales catalogue listings retain their own codes and may describe the same edition as a web release. Counts identify them as listings.
- A file record represents one publisher URL. A multi-page HTML edition has one file record per component. Byte-identical originals share a path and retain each URL’s provenance. Different hashes show a byte difference and do not establish a new text or edition.
- `catalogue_only_works` lists title groups with a bibliographic record and no direct or reviewed online-reading edition in this inventory. Availability elsewhere remains unknown. The public catalogue contains the underlying work IDs and titles.
- A download can be marked `previously_listed` after a complete index refresh. The public catalogue retains the former source link with that label. The local library retains any acquired original. An edition issued as multiple HTML pages counts as acquired after all its components are present.
- A null date means that the release date is unknown. A front-matter list of print editions is evidence about the source text and may give no date for that format’s digital release.

## Local operation

The normal run refreshes indexes and then uses only download links discovered on that run. `--cached` reuses the most recent complete discovery. Run discovery once to initialise this list for an existing library. All requests, including redirects, are limited to reviewed HTTPS origins and checked against robots rules. One request runs at a time with at least 1.25 seconds between starts. Transient failures retry up to three times and honour `Retry-After`. A longer server-requested delay defers requests to that origin.

Downloads are staged in the original’s directory, then validated and published atomically under a SHA-256 filename. Catalogue updates are atomic too. Restarting retries an interrupted file from its beginning and skips successfully catalogued files. A process killed between publishing a file and checkpointing its URL may fetch that file once more and reuse the existing bytes. Leftover `.part` files from a forced stop are ignored. The program retains existing originals and fails if a destination already contains different bytes.

`--verify` hashes the saved originals offline. The latest run report records current transfer failures, missing or changed originals, source errors, stored bytes and free space. Those failures produce exit status 1. The public snapshot is a derived view of the local catalogue. It includes bibliographic facts and publisher links. Choose an export destination outside the private library. Original files, local paths, extracted notices and raw acquisition state stay in the sibling library.

MOBI validation checks the container signature. PDF validation checks the PDF header and end marker. EPUB and ZIP validation checks archive CRCs. EPUB validation also checks that the package reading order refers to files in the archive. HTML validation checks the expected book or chapter title and presence of content. Original HTML can reference external assets or legacy fonts. The downloader preserves assets bundled inside publisher archives. Some HTML editions depend on their publisher for complete rendering.
