# Hosting eligibility for the Sivananda pilot

Reviewed on 4 December 2026 against the laptop's private acquisition catalogue and current compile report. The inventory covers 289 edition records and listings, 74 editions with downloaded files, 183 originals and 48 current reader packs with 46,757 extracted blocks. Historical packs and checkpoints do not establish hosting eligibility. The inventory counts explicit rights records and wording found in available local metadata. It does not establish rights for files or representations missing notices.

| Outcome | Editions or listings | Treatment |
|---|---:|---|
| Publisher material eligible for this deployment | 0 | Original synthetic fixtures are cleared for the pilot. |
| Needs clarification | 71 | Keep downloaded files and affected derivatives local while confirming permissions per edition, format and intended cloud use. This includes 47 current reader packs. |
| Must remain local on present evidence | 3 | The recorded restriction or reserved rights applies to the named edition. This includes one current reader pack. |
| Catalogue or official reading link only | 215 | The inventory lists 203 catalogue-only records and 12 online-reading entries with no locally acquired artifact for hosting review. |

- **Self-Knowledge, English HTML web edition.** The 2002 web reprint gives free-distribution language and identifies a copyright holder. This is a candidate for clarification about third-party mirroring, cloud archiving, extracted passages and derived indexes. The wording applies to that reprint and supplies no evidence about other formats or editions. Forty-four acquired editions had a free-distribution wording signal in the available file metadata. The signal alone does not clear an edition. [Divine Life Society edition](https://www.dlshq.org/download/self-knowledge/)
- **Guru-Bhakti Yoga, English edition.** The 2007 web-reprint notice restricts redistribution from other sites. Keep the original and corresponding current pack local. [Divine Life Society edition](https://www.dlshq.org/download/guru-bhakti-yoga/)
- **Autobiographie von Swami Sivananda, German PDF.** The copyright page reserves rights and identifies the German publisher. Keep it local. [Yoga Vidya copyright page](https://www.yoga-vidya.de/fileadmin/yv/onlinebuecher_pdf/Autobiographie-SwamiSivananda.pdf#page=2)
- **Feste und Fastentage im Hinduismus, German HTML.** The catalogue records reserved rights. The German foreword documents permission to the German publisher for the translation. Crossleaf needs its own evidence for further use. [Yoga Vidya foreword](https://www.yoga-vidya.de/yoga-buch/sivananda/feste-und-fasten/vorwort-des-deutschen-herausgebers/)

Generate the full local report with edition IDs, publisher links, acquired formats, active pack presence and notice signals. The report contains neither publisher text nor raw rights notices and should stay outside Git with the rights review records.

```powershell
py scripts/report_hosting_eligibility.py --root ../crossleaf-data --out crossleaf-eligibility-sivananda.json
```

Archive, extract, index and serve are separate uses. Record permission for each artifact and the intended audience, including any conditions on access, attribution and licence notices. Obtain Crossleaf operator approval before staging publisher artifacts. Continue publishing catalogue metadata and links while these questions are open.
