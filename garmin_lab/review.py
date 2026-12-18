"""Descriptive comparisons over adjacent blocks of four complete weeks."""

from datetime import timedelta
from statistics import mean

SPORTS = ("swimming", "cycling", "running", "strength")
RECOVERY = ("sleep", "hrv", "resting")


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


def review(sessions, days, end):
    calendar = [(end - timedelta(days=i)).isoformat() for i in reversed(range(56))]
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
        for s in timed:
            k = s["sport"] if s["sport"] in SPORTS else "other"
            durations[k] = durations.get(k, 0) + s["duration"]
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
            "time": seconds if timed or (not rows and observed) else None,
            "untimed": len(rows) - len(timed),
            "sports": durations,
            "longest": longest,
            "trainingDays": sum(bool(daily[d]) for d in dates),
            "zones": zones,
            "hrSeconds": sum(s.get("hrSeconds", 0) for s in timed),
        }

    old, new = totals(calendar[:28]), totals(calendar[28:])
    complete = old["observed"] == new["observed"] == 28
    timed = complete and not (old["untimed"] or new["untimed"])
    changes = {}
    for key in ("time", "sessions", "trainingDays", "longest"):
        changes[key] = difference(
            new[key] if new["observed"] else None,
            old[key] if old["observed"] else None,
            timed if key == "time" else complete,
        )
    for sport in (*SPORTS, "other"):
        if sport in old["sports"] or sport in new["sports"] or sport in SPORTS:
            changes[sport] = difference(
                new["sports"].get(sport, 0) if new["time"] is not None else None,
                old["sports"].get(sport, 0) if old["time"] is not None else None,
                timed,
            )
    recovery = {}
    for key in RECOVERY:
        pairs = [
            (by_day.get(day, {}).get(key), by_day.get(prev, {}).get(key))
            for day, prev in zip(calendar[28:], calendar[:28], strict=True)
        ]
        matched = [(a, b) for a, b in pairs if a is not None and b is not None]
        current = mean(a for a, _ in matched) if matched else None
        previous = mean(b for _, b in matched) if matched else None
        recovery[key] = {
            **difference(current, previous, len(matched) >= 21),
            "pairs": len(matched),
        }
    heat = []
    for d, rows in daily.items():
        seconds = sum(s.get("duration") or 0 for s in rows)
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
        "recovery": recovery,
        "weeks": [totals(calendar[i : i + 7]) for i in range(0, 56, 7)],
        "heat": heat,
    }
