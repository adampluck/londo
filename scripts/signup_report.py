#!/usr/bin/env python3
"""The weekly-email sign-up funnel from GoatCounter, split by experiment arm.

signup.js counts each step as an event, signup/<step>/<page kind>/<arms>,
where <arms> is "ca-mb" (callout arm a, modal arm b). Events from before
the experiments (2026-11-30) have no arms segment.

  .venv/bin/python scripts/signup_report.py              # since the tests began
  .venv/bin/python scripts/signup_report.py --since 2026-11-01

Reads the read-only GoatCounter key from ~/.config/londo/goatcounter-key.
Pages are small and retried: big API responses get cut off in some
sandboxes.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

API = "https://psyconnect.goatcounter.com/api/v0"
KEY_FILE = Path.home() / ".config/londo/goatcounter-key"
STARTED = "2026-11-30"


def gc_get(path: str, **query) -> dict:
    key = KEY_FILE.read_text().strip()
    req = urllib.request.Request(
        f"{API}/{path}?{urllib.parse.urlencode(query)}",
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "User-Agent": "curl/8.7.1",  # GoatCounter drops Python's default
        },
    )
    err: Exception | None = None
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.load(resp)
        except Exception as e:  # IncompleteRead, timeouts
            err = e
            time.sleep(2 + attempt)
    raise err  # type: ignore[misc]


def fetch_hits(since: str, until: str) -> list[dict]:
    hits: list[dict] = []
    seen: list[str] = []
    while True:
        r = gc_get(
            "stats/hits", start=since, end=until, limit=8,
            exclude_paths=",".join(seen),
        )
        hits += r["hits"]
        seen += [str(h["path_id"]) for h in r["hits"]]
        if not r.get("more") or not r["hits"]:
            return hits
        time.sleep(0.5)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--since", default=STARTED)
    ap.add_argument("--until", default=(date.today() + timedelta(days=1)).isoformat())
    a = ap.parse_args()

    # counts[test][arm][step]
    counts: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(int)))
    for h in fetch_hits(a.since, a.until):
        parts = h["path"].split("/")
        if parts[0] != "signup" or len(parts) < 4:
            continue
        step, armseg = parts[1], parts[3]
        n = sum(s["daily"] for s in h["stats"])
        arm = {x[0]: x[1:] for x in armseg.split("-") if x}
        if step in ("seen-callout", "shown-callout", "joined-callout", "dismissed-callout"):
            counts["callout"][arm.get("c", "?")][step] += n
        elif step in ("shown", "dismissed", "joined"):
            counts["modal (automatic)"][arm.get("m", "?")][step] += n
        counts["all"][armseg][step] += n

    print(f"Sign-up experiments, {a.since} to {a.until}\n")
    # The headline: every join, by whatever route, per arm of each test.
    # Visitors are split 50/50 at random, so equal traffic is assumed and
    # no denominator is needed; the per-route rates below compare unlike
    # things (arm b's card shows at most once a day, and an inline callout
    # form can take joins that the card would have had).
    print("All joins per arm (the measure to judge each test by)")
    for test, letter in [("callout", "c"), ("modal", "m")]:
        tot: dict = defaultdict(int)
        for armseg, c in counts["all"].items():
            arm = {x[0]: x[1:] for x in armseg.split("-") if x}
            tot[arm.get(letter, "?")] += sum(n for s, n in c.items() if s.startswith("joined"))
        print(f"  {test:8} " + "   ".join(f"{k}: {tot[k]}" for k in sorted(tot)))
    print()
    print("By route (detail; don't judge the tests by these rates)\n")
    for test, steps, rate in [
        ("callout", ["seen-callout", "shown-callout", "joined-callout"],
         ("joined-callout", "seen-callout")),
        ("modal (automatic)", ["shown", "dismissed", "joined"], ("joined", "shown")),
    ]:
        print(test)
        print("  arm  " + "".join(s.rjust(16) for s in steps) + "   join rate")
        for arm in sorted(counts[test]):
            c = counts[test][arm]
            num, den = c[rate[0]], c[rate[1]]
            pct = f"{100 * num / den:5.1f}%" if den else "   –"
            print(f"  {arm:4} " + "".join(str(c[s]).rjust(16) for s in steps) + f"   {pct}  ({num}/{den})")
        print()
    print("callout a: button opens the card · b: email field in the callout")
    print("modal   a: centred over a dimmed page · b: slides in at the corner")
    print("With a few sign-ups a week, let it run several weeks before reading much into it.")


if __name__ == "__main__":
    main()
