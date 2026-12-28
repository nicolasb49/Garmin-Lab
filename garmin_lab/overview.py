"""One snapshot of completed comparisons and the latest local readings."""

from datetime import date
from statistics import mean

from . import moments, priorities
from .comparison import selected_sessions
from .metrics import rows_for
from .moments import DAY
from .progress import period_progress
from .review import (
    DEFAULT_WEEKS,
    RECOVERY,
    SPORTS,
    compare_periods,
    last_completed_day,
    periods,
)
from .swimming import freestyle_sets


def drivers(sports, delta):
    """Cover at least two thirds of the same-sign changes, before offsets."""
    if not delta:
        return []
    aligned = [s for s in sports if s["delta"] is not None and s["delta"] * delta > 0]
    total = sum(abs(s["delta"]) for s in aligned)
    covered = 0
    result = []
    for row in aligned:
        result.append(row["sport"])
        covered += abs(row["delta"])
        if covered >= 2 * total / 3:
            break
    return result


def training(block):
    changes = block["changes"]
    sports = [
        {
            "sport": sport,
            **{k: changes[sport][k] for k in ("previous", "current", "delta")},
        }
        for sport in (*SPORTS, "other")
        if sport in changes
    ]
    sports.sort(key=lambda s: (s["delta"] is None, -abs(s["delta"] or 0)))
    fields = (
        "from",
        "to",
        "observed",
        "untimed",
        "time",
        "trainingDays",
        "sessions",
        "sports",
    )
    return {
        "previous": {k: block["previous"][k] for k in fields},
        "current": {k: block["current"][k] for k in fields},
        "change": changes["time"],
        "sports": sports,
        "drivers": drivers(sports, changes["time"]["delta"]),
    }


def reading(days, key, today):
    values = {
        d["day"]: d[key]
        for d in days
        if d["day"] <= str(today) and d.get(key) is not None
    }
    if not values:
        return None
    day = max(values)
    first = str(date.fromisoformat(day) - 14 * DAY)
    prior = [v for d, v in values.items() if first <= d < day]
    return {
        "day": day,
        "value": values[day],
        "usual": mean(prior) if len(prior) >= 7 else None,
        "usualDays": len(prior),
    }


def check_in(conn, today):
    rows = conn.execute(
        "SELECT day FROM check_ins WHERE day<=? ORDER BY day DESC", (str(today),)
    )
    latest = next(rows, (None,))[0]
    streak = 0
    if latest and latest >= str(last_completed_day(today)):
        end = date.fromisoformat(latest)
        streak = 1
        for (day,) in rows:
            if day != str(end - streak * DAY):
                break
            streak += 1
    return {"today": latest == str(today), "latest": latest, "streak": streak}


def symptoms(conn, today):
    dates = [str(today - i * DAY) for i in range(13, -1, -1)]
    ratings = {}
    for r in conn.execute(
        """SELECT o.day,o.region,o.symptom,MAX(o.level) AS level,
                  region.name || ' · ' || symptom.name AS name
           FROM observations o JOIN recovery_labels region ON region.id=o.region
           JOIN recovery_labels symptom ON symptom.id=o.symptom
           WHERE o.day BETWEEN ? AND ?
           GROUP BY o.day,o.region,o.symptom ORDER BY o.day DESC,level DESC,o.region,o.symptom""",
        (dates[0], dates[-1]),
    ):
        key = f"symptom-{r['region']}-{r['symptom']}"
        ratings.setdefault((key, r["name"]), {})[r["day"]] = r["level"]
    result = []
    for (key, name), levels in ratings.items():
        latest = next(iter(levels))
        result.append(
            {
                "key": key,
                "name": name,
                "day": latest,
                "level": levels[latest],
                "history": [{"day": day, "level": levels.get(day)} for day in dates],
            }
        )
    return result


def rank(goals, topic):
    for i, goal in enumerate(goals):
        area = goal["area"]
        if topic in priorities.COMBINED.get(area, (area,)):
            return i
    return len(goals)


def changes(events, goals, end):
    """Recent events the rest of the page cannot show, a return to a sport first."""

    def returned(event):
        return event["title"].startswith("Return")

    def order(event):
        topic = event["sport"] or (
            "recovery" if event["metric"] in RECOVERY else "general"
        )
        return (
            returned(event),
            -rank(goals, topic),
            event["matchedDays"],
            event["end"],
        )

    # Training already covers total time and sport shares. The performance rows
    # cover matched efforts, where a second window would show conflicting medians.
    eligible = [
        e
        for e in events
        if e["end"] > str(end - 28 * DAY)
        and (returned(e) or e["metric"] not in ("time", "performance"))
    ]
    fields = ("title", "text", "day", "end", "link", "sport")
    return [
        {k: e[k] for k in fields} for e in sorted(eligible, key=order, reverse=True)[:2]
    ]


def performance(conn, days, goals, today, first, split, end):
    summary = period_progress(conn, days, first, split, end, SPORTS)
    counts = {
        sport: (sessions, last)
        for sport, sessions, last in conn.execute(
            """SELECT sport, count(*) FILTER (WHERE start>=? AND start<?), substr(max(start),1,10)
               FROM training_sessions WHERE start<? GROUP BY sport""",
            (str(first), str(today), str(today + DAY)),
        )
    }
    result = []
    for sport in sorted(SPORTS, key=lambda s: rank(goals, s)):
        sessions, last = counts.get(sport, (0, None))
        item = {
            "sport": sport,
            "sessions": sessions,
            "last": last,
            "highlight": summary["highlights"][sport],
        }
        if sport == "swimming":
            item["longest"] = max(
                (
                    {"id": s["id"], "day": s["start"][:10], "value": lap["distance"]}
                    for s in selected_sessions(conn, sport, date.min, today)
                    for _, lap in freestyle_sets(s)
                ),
                key=lambda p: p["value"],
                default=None,
            )
        result.append(item)
    return result


def overview(conn, days, today):
    end = last_completed_day(today)
    first, split = periods(end, DEFAULT_WEEKS)
    old, recent = periods(end, 4)
    goals = priorities.current(conn)
    block = compare_periods(rows_for(conn, old, end), days, old, recent, end)
    events = moments.discover(conn, days, first, end, latest=block, with_evidence=True)
    return {
        "asOf": str(end),
        "priorities": goals,
        "training": training(block),
        "recovery": {
            "readings": {key: reading(days, key, today) for key in RECOVERY},
            "checkIn": check_in(conn, today),
            "symptoms": symptoms(conn, today),
        },
        "changes": changes(events, goals, end),
        "performance": performance(conn, days, goals, today, first, split, end),
    }
