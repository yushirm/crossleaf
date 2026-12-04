"""Summarize local edition-rights evidence without copying notices or private paths."""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import re


LOCAL_ONLY = {"all_rights_reserved", "publisher_restricts_other_sites"}
LOCAL_FILES = {"downloaded", "duplicate"}
NOTICE_PATTERNS = {
    "free_distribution_wording": re.compile(r"free distribution|distributed freely", re.I),
    "rights_reserved_wording": re.compile(r"all rights reserved|alle rechte vorbehalten", re.I),
    "redistribution_restriction_wording": re.compile(
        r"not.{0,40}redistribut|redistribut.{0,30}other sites|no part.{0,100}reproduc", re.I
    ),
    "open_licence_wording": re.compile(r"creative commons|\bcc.by\b|open licen[cs]e", re.I),
}


def eligibility(catalogue, compilation):
    if catalogue.get("schema_version") != 1:
        raise ValueError("Unsupported local catalogue version.")

    active_ids = set(catalogue.get("active_file_ids", catalogue["files"]))
    formats = defaultdict(Counter)
    notices = defaultdict(set)
    for file_id, file in catalogue["files"].items():
        if file_id not in active_ids or file["status"] not in LOCAL_FILES:
            continue
        edition = file["edition_id"]
        formats[edition][file["format"]] += 1
        metadata = file.get("document_metadata") or {}
        for notice in [*(metadata.get("rights_notices") or []), metadata.get("rights")]:
            if isinstance(notice, str):
                notices[edition].update(label for label, pattern in NOTICE_PATTERNS.items() if pattern.search(notice))

    compiled = {entry["edition"]: entry for entry in compilation["editions"]}
    editions = []
    for edition_id, entry in sorted(catalogue["editions"].items()):
        rights = entry["rights"]
        recorded = rights.get("public_redistribution", "unreviewed")
        signals = notices[edition_id]
        if recorded in LOCAL_ONLY:
            status = "must_remain_local"
        elif not formats[edition_id] and edition_id not in compiled:
            status = "catalogue_link_only"
        else:
            status = "needs_clarification"
        editions.append({
            "edition": edition_id,
            "title": entry["title"],
            "language": entry.get("language"),
            "availability": entry.get("availability"),
            "status": status,
            "recorded_redistribution": recorded,
            "notice_signals_for_review": sorted(signals),
            "original_formats": dict(sorted(formats[edition_id].items())),
            "compiled_pack": edition_id in compiled,
            "compiled_representation": compiled.get(edition_id, {}).get("extraction"),
            "publisher_links": entry.get("source_urls", []),
        })
    counts = Counter(entry["status"] for entry in editions)
    return {"version": 1, "publisher_editions_eligible": 0, "counts": dict(sorted(counts.items())), "editions": editions}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="Private crossleaf-data directory")
    parser.add_argument("--out", type=Path, help="Optional, Git-ignored full eligibility report")
    args = parser.parse_args()
    catalogue = json.loads((args.root / "catalogue/sivananda.json").read_text(encoding="utf-8"))
    compilation = json.loads((args.root / "reports/sivananda-compile.json").read_text(encoding="utf-8"))
    report = eligibility(catalogue, compilation)
    if args.out:
        with args.out.open("x", encoding="utf-8") as output:
            json.dump(report, output, ensure_ascii=False, indent=2)
            output.write("\n")
    print(json.dumps({key: value for key, value in report.items() if key != "editions"}, indent=2))


if __name__ == "__main__":
    main()
