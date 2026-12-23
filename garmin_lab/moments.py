"""Descriptive Timeline prompts. Choose comparable efforts by coverage, never effect size."""

import json
from collections import Counter
from datetime import date, timedelta
from urllib.parse import urlencode

from . import db
from .metrics import calculate
from .progress import period_progress
from .review import SPORTS, compare_periods

DAY = timedelta(days=1)
PERFORMANCE = ("pace", "power", "efficiency", "load", "estimated", "bodyweight")


def key(g):
    return [g[k] for k in ("metric", "event", "condition", "unit")]


def representative(groups):
    usable = [
        g for g in groups if g["metric"] in PERFORMANCE and g["delta"] is not None
    ]
    return next(
        (
            g
            for g in usable
            if g["metric"] in ("load", "efficiency") and g["unit"] != "swim"
        ),
        next(iter(usable), None),
    )


def value(v, unit):
    if v is None:
        return "—"
    if unit in ("pace", "swim"):
        m, s = divmod(round(v), 60)
        return f"{m}:{s:02d}" + ("/km" if unit == "pace" else "/100 m")
    if unit == "seconds":
        return f"{v / 60:.0f} min"
    if unit == "distance":
        return f"{v / 1000:.2f} km"
    return f"{v:.1f} " + {
        "watts": "W",
        "weight": "kg",
        "estimated": "kg",
        "volume": "kg·reps",
    }.get(unit, unit)


def performance(g):
    return (
        f"{g['event']} · {g['condition']} · "
        f"{value(g['previous'], g['unit'])} → {value(g['current'], g['unit'])} "
        f"({g['before']} and {g['after']} matching days)."
    )


def link(sport, previous, start, end, lanes, group=None, scope="all"):
    params = {
        "previous": str(previous),
        "from": str(start),
        "end": str(end),
        "lanes": ",".join(lanes),
        "scope": scope,
    }
    if group:
        # Match the browser's JSON.stringify, including the en dash in HR bands.
        params["group"] = json.dumps(
            key(group), ensure_ascii=False, separators=(",", ":")
        )
    return f"#timeline/{sport}?" + urlencode(params)


def rows_for(conn, start, end):
    zones = db.get(conn, "profile", {}).get("zones", [])
    for r in conn.execute(
        """SELECT id,start,sport,duration,histogram FROM training_sessions
        WHERE start>=? AND start<? ORDER BY start,id""",
        (str(start), str(end + DAY)),
    ):
        row = dict(r)
        hist = json.loads(row.pop("histogram"))
        # Request only the sport-independent histogram calculation.
        stats = calculate("other", None, None, {}, hist, {"zones": zones})
        row.update({k: stats[k] for k in ("hrSeconds", "zones") if k in stats})
        yield row


def returns(rows, days, start, end):
    covered = {d["day"] for d in days}
    covered.update(r["start"][:10] for r in rows)
    last = {}
    for i, r in enumerate(rows):
        sport = r["sport"]
        if sport not in SPORTS:
            continue
        day = date.fromisoformat(r["start"][:10])
        past = last.get(sport)
        last[sport] = day
        if not past or day < start or day > end:
            continue
        gap = (day - past).days - 1
        if gap < 14 or not all(
            str(past + n * DAY) in covered for n in range(1, gap + 1)
        ):
            continue
        between = Counter(
            x["sport"] for x in rows[:i] if str(past) < x["start"][:10] < str(day)
        )
        yield sport, past, day, gap, between


def changes(old, new, recovery):
    a, b = old["time"], new["time"]
    if (
        a is not None
        and b is not None
        and all(p["observed"] == 14 and not p["untimed"] for p in (old, new))
    ):
        if abs(b - a) >= max(3600, 0.25 * a):
            yield (
                "Training time shifted",
                f"{a / 3600:.1f} → {b / 3600:.1f} hours across all sports.",
                ["time", "sleep", "hrv"],
            )
        if min(a, b) > 0:
            for sport in SPORTS:
                x, y = old["sports"].get(sport, 0) / a, new["sports"].get(sport, 0) / b
                if abs(y - x) >= 0.2:
                    yield (
                        f"{sport.title()} share changed",
                        f"{x:.0%} → {y:.0%} of recorded training time.",
                        ["time", "performance"],
                    )
        if min(a, b) > 0 and all(p.get("covered") for p in (old, new)):
            x, y = [sum(p["zones"][4:]) / 60 for p in (old, new)]
            if abs(y - x) >= max(20, 0.25 * x):
                yield (
                    "High intensity changed",
                    f"{x:.0f} → {y:.0f} min in HR zones 4–5.",
                    ["high", "time", "hrv"],
                )
    for k, name, unit, limit in (
        ("sleep", "Sleep", "seconds", 2700),
        ("hrv", "Overnight HRV", "ms", 0),
        ("resting", "Resting HR", "bpm", 5),
    ):
        m = recovery[k]
        if m["delta"] is not None and abs(m["delta"]) >= (
            limit or max(5, 0.15 * m["previous"])
        ):
            yield (
                f"{name} shifted",
                f"{value(m['previous'], unit)} → {value(m['current'], unit)} across {m['pairs']} weekday pairs.",
                [k, "time", "high"],
            )


def discover(conn, days, start, end):
    rows = list(rows_for(conn, start - 366 * DAY, end))
    events = []

    def add(title, text, sport, old, first, last, lanes, g=None, scope="all"):
        events.append(
            {
                "title": title,
                "text": text,
                "day": str(first),
                "end": str(last),
                "sport": sport,
                "metric": lanes[0],
                "previous": str(old),
                "link": link(sport, old, first, last, lanes, g, scope),
            }
        )

    found = list(returns(rows, days, start, end))
    for sport, past, day, gap, between in found[::-1][:8]:
        length = min(21, (end - day).days + 1)
        old = past - (length - 1) * DAY
        last = day + (length - 1) * DAY
        block = period_progress(conn, days, old, day, last, (sport,))
        g = representative(block["sports"][sport])
        text = f"{gap} days without a recorded {sport} session. "
        if between:
            text += (
                "Other sessions · "
                + ", ".join(
                    f"{n} {s.replace('_', ' ')}" for s, n in between.most_common()
                )
                + ". "
            )
        text += (
            performance(g)
            if g
            else "Too few comparable efforts for a pace, power or strength change."
        )
        add(
            "Return to " + sport,
            text,
            sport,
            old,
            day,
            last,
            ["performance", "time", "high", "sleep"],
            g,
            "sport",
        )
    # Compare consecutive completed fortnights. Show the most recent occurrence per signal.
    seen = set()
    last = end
    while last - 13 * DAY >= start:
        old, first = last - 27 * DAY, last - 13 * DAY
        block = compare_periods(rows, days, old, first, last)
        for k in ("previous", "current"):
            p = block[k]
            p["covered"] = all(
                r.get("hrSeconds", 0) >= 0.8 * r["duration"]
                for r in rows
                if p["from"] <= r["start"][:10] <= p["to"] and r["duration"]
            )
        for title, text, lanes in changes(
            block["previous"], block["current"], block["recovery"]
        ):
            if title in seen:
                continue
            seen.add(title)
            sport = title.split()[0].lower()
            add(
                title,
                text,
                sport if sport in SPORTS else "",
                old,
                first,
                last,
                lanes,
                None,
                "sport" if sport in SPORTS else "all",
            )
            if title.endswith("share changed"):
                events[-1]["share"] = {
                    k: block[k]["sports"].get(sport, 0) / block[k]["time"]
                    for k in ("previous", "current")
                }
        last -= 14 * DAY
    first, old = end - 27 * DAY, end - 55 * DAY
    block = period_progress(conn, days, old, first, end, SPORTS)
    for sport, groups in block["sports"].items():
        g = representative(groups)
        if first >= start and g and abs(g["percent"] or 0) >= 3:
            faster = (g["delta"] < 0) == (g["unit"] in ("pace", "swim"))
            add(
                f"{sport.title()} · " + ("faster" if faster else "slower")
                if g["unit"] in ("pace", "swim")
                else f"{sport.title()} · " + ("higher" if faster else "lower"),
                performance(g),
                sport,
                old,
                first,
                end,
                ["performance", "time", "sleep", "hrv"],
                g,
                "sport",
            )
    return sorted(
        events, key=lambda e: (e["title"].startswith("Return"), e["end"]), reverse=True
    )
