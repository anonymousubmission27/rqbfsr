"""Messages written on each day in the three editions, for the line of time of the first page.

Reads  public/data/<year>/p/*.bin
Writes src/lib/activity.json   {year: {rev, auth, meta: [messages per day, 1 October to 31 January], decision: day,
                                papers: number of papers}}

Usage: python3 scripts/activity.py
"""
import gzip
import json
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
YEARS = ("2025", "2026", "2027")


def edition(year):
    start, end = date(int(year) - 1, 10, 1), date(int(year), 1, 31)
    n = (end - start).days + 1
    series = {k: [0] * n for k in ("rev", "auth", "meta")}
    decisions, outside, papers = Counter(), 0, 0

    def count(who, d):
        nonlocal outside
        g = (date.fromisoformat(d[:10]) - start).days
        if 0 <= g < n:
            series[who][g] += 1
        else:
            outside += 1

    for f in sorted((ROOT / "public/data" / year / "p").glob("*.bin")):
        p = json.loads(gzip.decompress(f.read_bytes()))
        papers += 1
        for t in p["threads"]:
            for m in t["messages"]:
                if m["speaker"] in SIDE:
                    count(SIDE[m["speaker"]], m["date"])
        if p.get("metareview") and p["metareview"].get("date"):
            count("meta", p["metareview"]["date"])
        if p.get("decision_note") and p["decision_note"].get("date"):
            decisions[p["decision_note"]["date"][:10]] += 1
    day = decisions.most_common(1)[0][0]
    return year, {**series, "decision": (date.fromisoformat(day) - start).days, "papers": papers}, outside


SIDE = {"reviewer": "rev", "author": "auth"}

if __name__ == "__main__":
    with ProcessPoolExecutor(3) as ex:
        out = {}
        for year, data, outside in ex.map(edition, YEARS):
            out[year] = data
            print(year, {k: sum(v) for k, v in data.items() if k not in ("decision", "papers")}, "decisions: day", data["decision"], "outside the period:", outside)
    (ROOT / "src/lib/activity.json").write_text(json.dumps(out, separators=(",", ":")))
