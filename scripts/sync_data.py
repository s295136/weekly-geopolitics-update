#!/usr/bin/env python3
"""
Validate data/geopolitics.json, save a weekly archive snapshot, regenerate
data/geopolitics-data.js, and optionally commit & push data updates to GitHub
(`--push`) to trigger automatic GitHub Pages deployment.
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
ARCHIVE_DIR = DATA_DIR / "archive"
JSON_PATH = DATA_DIR / "geopolitics.json"
JS_PATH = DATA_DIR / "geopolitics-data.js"

VALID_RISK_LEVELS = {"critical", "high", "elevated", "watch"}
VALID_TRENDS = {"escalating", "stable", "de-escalating"}
VALID_POSTURES = {"direct", "indirect", "hybrid"}


def validate(data: dict) -> None:
    required_top = [
        "meta",
        "regions",
        "classifications",
        "hotspots",
        "indirectStrategies",
        "combatantCommands",
        "commandLogic",
        "overseasBases",
        "weeklyReports",
    ]
    for key in required_top:
        if key not in data:
            raise ValueError(f"Missing required top-level key: {key}")

    region_ids = {r["id"] for r in data["regions"]}
    command_ids = {c["id"] for c in data["combatantCommands"]}
    hotspot_ids = set()

    for h in data["hotspots"]:
        hid = h["id"]
        if hid in hotspot_ids:
            raise ValueError(f"Duplicate hotspot id: {hid}")
        hotspot_ids.add(hid)
        if h["regionId"] not in region_ids:
            raise ValueError(f"Hotspot {hid} has unknown regionId: {h['regionId']}")
        if h["commandId"] not in command_ids:
            raise ValueError(f"Hotspot {hid} has unknown commandId: {h['commandId']}")
        if h["riskLevel"] not in VALID_RISK_LEVELS:
            raise ValueError(f"Hotspot {hid} has invalid riskLevel: {h['riskLevel']}")
        if h["trend"] not in VALID_TRENDS:
            raise ValueError(f"Hotspot {hid} has invalid trend: {h['trend']}")
        if h["usPosture"] not in VALID_POSTURES:
            raise ValueError(f"Hotspot {hid} has invalid usPosture: {h['usPosture']}")
        lon, lat = h["coordinates"]
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError(f"Hotspot {hid} has out-of-range coordinates: {h['coordinates']}")

    for b in data["overseasBases"]:
        if b["regionId"] not in region_ids:
            raise ValueError(f"Base {b['id']} has unknown regionId: {b['regionId']}")
        if b["commandId"] not in command_ids:
            raise ValueError(f"Base {b['id']} has unknown commandId: {b['commandId']}")
        lon, lat = b["coordinates"]
        if not (-180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError(f"Base {b['id']} has out-of-range coordinates: {b['coordinates']}")

    if not data["weeklyReports"]:
        raise ValueError("weeklyReports must contain at least one report")

    for rpt in data["weeklyReports"]:
        for ch in rpt.get("changes", []):
            if ch.get("hotspotId") and ch["hotspotId"] not in hotspot_ids:
                raise ValueError(
                    f"Weekly report {rpt['weekId']} change {ch['id']} references unknown hotspotId: {ch['hotspotId']}"
                )


def git_push_updates(week_id: str) -> None:
    env = os.environ.copy()
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + env.get("PATH", "")

    def run_git(*args: str, check: bool = True) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["git", *args],
            cwd=str(ROOT),
            env=env,
            text=True,
            capture_output=True,
            check=check,
        )

    run_git("add", "data/geopolitics.json", "data/geopolitics-data.js", "data/archive")
    diff_check = run_git("diff", "--cached", "--quiet", check=False)
    if diff_check.returncode == 0:
        print("Git: No staged data changes to commit or push.")
        return

    commit_msg = f"Weekly geopolitics update ({week_id})"
    run_git("commit", "-m", commit_msg)
    push_res = run_git("push", "origin", "main")
    print(f"Git: Committed '{commit_msg}' and pushed to origin/main.")
    if push_res.stderr.strip():
        print(push_res.stderr.strip())


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate, archive, bundle, and optionally push geopolitics data.")
    parser.add_argument("--push", action="store_true", help="Commit and push updated data/ files to origin/main")
    args = parser.parse_args()

    if not JSON_PATH.exists():
        print(f"ERROR: {JSON_PATH} does not exist.", file=sys.stderr)
        return 1

    with JSON_PATH.open("r", encoding="utf-8") as f:
        data = json.load(f)

    validate(data)

    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    current_week = data["meta"]["currentWeek"]
    snapshot = {
        "weekId": current_week,
        "lastUpdated": data["meta"]["lastUpdated"],
        "executiveSummary": data["meta"]["executiveSummary"],
        "hotspotSnapshot": [
            {
                "id": h["id"],
                "name": h["name"],
                "riskLevel": h["riskLevel"],
                "riskScore": h["riskScore"],
                "trend": h["trend"],
                "usPosture": h["usPosture"],
                "latestStatus": h["latestStatus"],
            }
            for h in data["hotspots"]
        ],
        "report": data["weeklyReports"][0],
    }
    snapshot_path = ARCHIVE_DIR / f"{current_week}.json"
    with snapshot_path.open("w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)
        f.write("\n")

    js_content = (
        "// Auto-generated by scripts/sync_data.py from data/geopolitics.json\n"
        "// Do not edit this file directly; edit data/geopolitics.json and run sync_data.py.\n"
        "window.GEOPOLITICS_DATA = "
        + json.dumps(data, ensure_ascii=False, indent=2)
        + ";\n"
    )
    with JS_PATH.open("w", encoding="utf-8") as f:
        f.write(js_content)

    print(
        f"OK: Validated {len(data['hotspots'])} hotspots, "
        f"{len(data['combatantCommands'])} commands, "
        f"{len(data['overseasBases'])} bases, "
        f"{len(data['weeklyReports'])} weekly report(s)."
    )
    print(f"Snapshot written: {snapshot_path}")
    print(f"Bundle written:   {JS_PATH}")

    if args.push:
        git_push_updates(current_week)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
