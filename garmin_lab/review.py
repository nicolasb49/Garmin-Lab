"""Descriptive comparisons over two equal blocks of local calendar days."""

from datetime import date, timedelta
from math import ceil, isfinite
from statistics import mean, median, quantiles

DEFAULT_WEEKS = 12
SPORTS = ("swimming", "cycling", "running", "strength")
RECOVERY = ("sleep", "hrv", "resting")


def last_completed_day(today=None):
    return (today or date.today()) - timedelta(days=1)


def difference(current, previous, usable=True):
    """Never infer a percentage from an empty or zero baseline."""
    comparable = usable and current is not None and previous is not None
    delta = current - previous if comparable else None
    return {
        "current": current,
        "previous": previous,
        "delta": delta,
        "percent": 100 * delta / previous if comparable and previous else None,
    }


def median_change(values, n, minimum=3):
    """Compare equally weighted training days either side of the period boundary."""
    return difference(
        median(values[n:]) if n < len(values) else None,
        median(values[:n]) if n else None,
        min(n, len(values) - n) >= minimum,
    )


def periods(end, weeks):
    """Two complete, adjacent blocks of local calendar dates including end."""
    half = timedelta(days=weeks * 7 // 2)
    recent = end + timedelta(days=1) - half
    return recent - half, recent


def review(sessions, days, end, weeks=DEFAULT_WEEKS):
    previous, start = periods(end, weeks)
    return compare_periods(sessions, days, previous, start, end)


def paired_recovery(older, newer, by_day, *, ranges=False):
    # Pair first Monday with first Monday, etc. For partial weeks, never
    # substitute another weekday or shift a pair to fill a missing reading.
    earlier_dates = {
        (i // 7, date.fromisoformat(d).weekday()): d for i, d in enumerate(older)
    }
    paired_dates = [
        (d, earlier_dates.get((i // 7, date.fromisoformat(d).weekday())))
        for i, d in enumerate(newer)
    ]
    minimum = ceil(0.75 * max(len(older), len(newer)))
    recovery = {}
    for key in RECOVERY:
        pairs = [
            (by_day.get(day, {}).get(key), by_day.get(prev, {}).get(key))
            for day, prev in paired_dates
        ]
        matched = [
            (a, b)
            for a, b in pairs
            if a is not None and b is not None and isfinite(a) and isfinite(b)
        ]
        current = mean(a for a, _ in matched) if matched else None
        previous = mean(b for _, b in matched) if matched else None
        recovery[key] = {
            **difference(current, previous, len(matched) >= minimum),
            "pairs": len(matched),
        }
        if ranges and len(matched) >= minimum:
            recent, earlier = zip(*matched)
            recovery[key].update(
                window=minimum,
                earlierRange=quantiles(earlier, method="inclusive")[::2],
                recentRange=quantiles(recent, method="inclusive")[::2],
            )
    return recovery


def compare_periods(sessions, days, previous, start, end):
    half = (end - start).days + 1
    calendar = [
        (first + timedelta(days=i)).isoformat()
        for first in (previous, start)
        for i in range(half)
    ]
    by_day = {d["day"]: d for d in days}
    daily = {stamp: [] for stamp in calendar}
    for session in sessions:
        if session["start"][:10] in daily:
            daily[session["start"][:10]].append(session)

    def totals(dates):
        rows = [s for d in dates for s in daily[d]]
        timed = [s for s in rows if s.get("duration") and s["duration"] > 0]
        observed = sum(bool(daily[d]) or d in by_day for d in dates)
        seconds = sum(s["duration"] for s in timed)
        durations = {}
        untimed_sports = set()
        for s in rows:
            k = s["sport"] if s["sport"] in SPORTS else "other"
            if (s.get("duration") or 0) > 0:
                durations[k] = durations.get(k, 0) + s["duration"]
            else:
                untimed_sports.add(k)
        longest = gap = 0
        for d in dates:
            gap = gap + 1 if d in by_day and not daily[d] else 0
            longest = max(longest, gap)
        zones = [sum(s["zones"][i] for s in timed if s.get("zones")) for i in range(6)]
        return {
            "from": dates[0],
            "to": dates[-1],
            "sessions": len(rows),
            "observed": observed,
            "time": seconds if timed or (not rows and observed == len(dates)) else None,
            "untimed": len(rows) - len(timed),
            "sports": durations,
            "untimedSports": sorted(untimed_sports),
            "longest": longest,
            "trainingDays": sum(bool(daily[d]) for d in dates),
            "zones": zones,
            "hrSeconds": sum(s.get("hrSeconds", 0) for s in timed),
        }

    old, new = totals(calendar[:half]), totals(calendar[half:])
    complete = old["observed"] == new["observed"] == half
    timed = complete and not (old["untimed"] or new["untimed"])
    changes = {}
    for key in ("time", "sessions", "trainingDays", "longest"):
        changes[key] = difference(
            new[key] if new["observed"] else None,
            old[key] if old["observed"] else None,
            timed if key == "time" else complete,
        )

    def sport_time(block, sport):
        if sport in block["sports"]:
            return block["sports"][sport]
        if block["observed"] == half and sport not in block["untimedSports"]:
            return 0

    for sport in (*SPORTS, "other"):
        if sport in SPORTS or any(
            sport in p["sports"] or sport in p["untimedSports"] for p in (old, new)
        ):
            changes[sport] = difference(
                sport_time(new, sport),
                sport_time(old, sport),
                complete and all(sport not in p["untimedSports"] for p in (old, new)),
            )
    heat = []
    for d, rows in daily.items():
        seconds = sum(s["duration"] for s in rows if (s.get("duration") or 0) > 0)
        heat.append(
            {
                "day": d,
                "ids": [s["id"] for s in rows],
                "seconds": seconds or (0 if d in by_day and not rows else None),
            }
        )
    return {
        "previous": old,
        "current": new,
        "changes": changes,
        "recovery": paired_recovery(calendar[:half], calendar[half:], by_day),
        "weeks": [
            totals(block[i : i + 7])
            for block in (calendar[:half], calendar[half:])
            for i in range(0, half, 7)
        ],
        "heat": heat,
    }
