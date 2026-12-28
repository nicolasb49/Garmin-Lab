"""Descriptive Timeline prompts. Choose comparable efforts by coverage, never effect size."""

import json
from collections import Counter
from dataclasses import dataclass
from datetime import date, timedelta
from urllib.parse import urlencode

from .metrics import rows_for
from .progress import period_progress
from .review import DEFAULT_WEEKS, SPORTS, compare_periods, periods
from .trends import representative

DAY = timedelta(days=1)
RETURN_LANES = ["performance", "time", "high", "sleep"]


def key(g):
    return [g[k] for k in ("metric", "event", "condition", "unit")]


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


@dataclass
class ReturnWindows:
    baseline: date
    first_end: date
    latest: date
    initial: dict | None
    current: dict | None
    has_recent: bool


def return_windows(conn, days, sport, past, day, end, benchmark=None):
    """Prefer a benchmark shared by all three windows, then the first comparison."""
    length = min(21, (end - day).days + 1)
    baseline = past - (length - 1) * DAY
    first_end = day + (length - 1) * DAY
    latest = end - (length - 1) * DAY

    def groups(start, stop):
        return period_progress(conn, days, baseline, start, stop, (sport,))["sports"][
            sport
        ]

    early = groups(day, first_end)
    recent = groups(latest, end) if latest > first_end else []
    by_key = {tuple(key(g)): g for g in recent}
    eligible = [g for g in early if not benchmark or tuple(key(g)) == benchmark]
    common = [
        g for g in eligible if by_key.get(tuple(key(g)), {}).get("delta") is not None
    ]
    initial = representative(common) or representative(eligible)
    current = (
        by_key.get(tuple(key(initial)))
        if initial
        else representative(
            [g for g in recent if not benchmark or tuple(key(g)) == benchmark]
        )
    )
    return ReturnWindows(baseline, first_end, latest, initial, current, bool(recent))


def latest_return(conn, days, start, end, sport, *, at_start=False):
    rows = list(
        conn.execute(
            "SELECT id,sport,start,distance FROM training_sessions WHERE start>=? AND start<? ORDER BY start,id",
            (str(start - 366 * DAY), str(end + DAY)),
        )
    )
    matches = [
        r
        for r in returns(rows, days, start, end)
        if (not sport or r[0] == sport) and (not at_start or r[2] == start)
    ]
    return rows, matches[-1] if matches else None


def sport_return(conn, days, sport, end):
    start, _ = periods(end, DEFAULT_WEEKS)
    _, match = latest_return(conn, days, start, end, sport)
    if not match:
        return None
    _, past, day, _, _ = match
    windows = return_windows(conn, days, sport, past, day, end)
    return return_summary(match, windows, end)


def return_summary(match, windows, end):
    sport, past, day, gap, _ = match
    initial, current = windows.initial, windows.current
    group = initial or current

    def window(first, last, g, field, count):
        if g and g["delta"] is not None:
            return {
                "from": str(first),
                "to": str(last),
                "value": g[field],
                "days": g[count],
            }

    return {
        "sport": sport,
        "last": str(past),
        "day": str(day),
        "gap": gap,
        "link": link(
            sport,
            windows.baseline,
            day,
            windows.first_end,
            RETURN_LANES,
            initial,
            "sport",
        ),
        **{
            k: group[k] if group else None
            for k in ("metric", "event", "condition", "unit")
        },
        "before": window(windows.baseline, past, group, "previous", "before"),
        "first": window(day, windows.first_end, initial, "current", "after"),
        "recent": window(windows.latest, end, current, "current", "after"),
    }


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


def discover(conn, days, start, end, *, latest=None, return_details=None):
    rows = list(rows_for(conn, start - 366 * DAY, end))
    events = []

    def add(title, text, sport, old, first, last, lanes, g=None, scope="all", pairs=0):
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
        if return_details is not None:
            events[-1]["matchedDays"] = min(g["before"], g["after"]) if g else pairs

    found = list(returns(rows, days, start, end))
    for i, match in enumerate(reversed(found)):
        sport, past, day, gap, between = match
        # Overview also needs each sport's latest return beyond Timeline's eight events.
        include = return_details is not None and sport not in return_details
        if i >= 8 and not include:
            continue
        windows = return_windows(conn, days, sport, past, day, end)
        if include:
            return_details[sport] = return_summary(match, windows, end)
        if i >= 8:
            continue
        old, last, g = windows.baseline, windows.first_end, windows.initial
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
            RETURN_LANES,
            g,
            "sport",
        )
    # Compare consecutive completed fortnights. Show the most recent occurrence per signal.
    seen = set()
    last = end
    while last - 13 * DAY >= start:
        old, first = last - 27 * DAY, last - 13 * DAY
        block = (
            latest
            if last == end and latest
            else compare_periods(rows, days, old, first, last)
        )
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
            reading = block["recovery"].get(lanes[0])
            pairs = (
                reading["pairs"]
                if reading
                else min(block[k]["trainingDays"] for k in ("previous", "current"))
            )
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
                pairs=pairs,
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
