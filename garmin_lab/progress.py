"""Descriptive performance trends from comparable days, independent of workout volume."""

from collections import defaultdict
from datetime import date, timedelta
from statistics import median, quantiles

from . import comparison as match
from . import priorities, strength
from .review import SPORTS, median_change, review
from .swimming import continuous_sets


def measurements(s):
    """Reuse the detailed comparison filters. Workload is kept separate from performance."""
    sport = s["sport"]
    if sport == "swimming":
        for mode, efficient in (("pace", False), ("efficiency", True)):
            for event, condition, unit, point in match.swim_efforts(s, efficient):
                yield mode, event, condition, unit, point["value"]
        if s.get("swimSource") == "lengths" and s.get("poolLength"):
            longest = max(
                (
                    lap.get("distance") or 0
                    for _, lap, _ in continuous_sets(s["laps"])
                    if lap.get("stroke") == "freestyle"
                ),
                default=0,
            )
            if longest:
                yield (
                    "endurance",
                    "Longest freestyle set",
                    f"{s['poolLength']:g} m pool",
                    "distance",
                    longest,
                )
    elif sport == "strength":
        for event, condition, unit, p in match.strength_efforts(s, True):
            yield "load", event, condition, unit, p["value"]
        for event, condition, unit, p in match.strength_efforts(s):
            yield unit, event, condition, unit, p["value"]
        for lap in s["laps"]:
            if (
                lap["kind"] == "set"
                and lap["type"] == "active"
                and lap.get("exercise")
                and lap.get("bodyweight")
                and lap.get("reps")
            ):
                name = strength.exercise_key(lap["exercise"]).capitalize()
                yield "bodyweight", name, "Bodyweight", "reps", lap["reps"]
    else:
        running = sport == "running"
        if s.get("distance") and s["distance"] > 0:
            yield (
                "endurance",
                "Longest run" if running else "Longest ride",
                match.context(s),
                "distance",
                s["distance"],
            )
        if s.get("unlocatedPause"):
            return
        fragments = list(match.streams(s["samples"]))
        for event, condition, unit, point in match.steady_efforts(s, fragments):
            yield "efficiency", event, condition, unit, point["value"]
        for event, condition, unit, point in match.endurance_bests(s, fragments):
            if running:
                yield (
                    "pace",
                    event,
                    condition,
                    "pace",
                    point["value"] / point["kilometres"],
                )
            else:
                yield "power", event, condition, unit, point["value"]


def trends(sessions, split):
    groups = defaultdict(lambda: defaultdict(list))
    for s in sessions:
        for mode, event, condition, unit, value in measurements(s):
            groups[mode, event, condition, unit][s["start"][:10]].append(
                (value, s["id"])
            )

    def summarize(key, dates):
        mode, event, condition, unit = key
        window = match.trend_window(unit)
        series = []
        values = []
        for day, points in sorted(dates.items()):
            # A single long session or many repeated sets can't dominate the comparison.
            if mode == "endurance":
                longest = max(v for v, _ in points)
                points = [(v, sid) for v, sid in points if v == longest]
            values.append(median(v for v, _ in points))
            series.append(
                {
                    "day": day,
                    "value": values[-1],
                    "rolling": match.rolling_median(values, window),
                    "ids": sorted({sid for _, sid in points}),
                }
            )
        n = sum(p["day"] < split for p in series)
        recent = len(values) - n
        result = {
            "metric": mode,
            "event": event,
            "condition": condition,
            "unit": unit,
            "series": series,
            "window": window,
            "before": n,
            "after": recent,
            **median_change(values, n, window),
        }
        if unit == "swim" and recent >= window:
            # Describe the middle half of daily paces without rating a change in fitness.
            result["paceRange"] = quantiles(values[n:], method="inclusive")[::2]
        return result

    result = [summarize(k, v) for k, v in groups.items()]
    # Rank by evidence and recency only, never by the direction or size of a change.
    result.sort(
        key=lambda g: (
            g["delta"] is not None,
            bool(g["after"]),
            min(g["before"], g["after"]),
            len(g["series"]),
            g["series"][-1]["day"],
        ),
        reverse=True,
    )
    return result


def progress(conn, days, end, weeks):
    start = end - timedelta(weeks=weeks) + timedelta(days=1)
    rows = (
        dict(row)
        for row in conn.execute(
            """SELECT id, start, sport, duration FROM training_sessions
           WHERE start>=? AND start<? ORDER BY start""",
            (str(start), str(end + timedelta(days=1))),
        )
    )
    summary = review(rows, days, end, weeks)
    del summary["heat"]
    split = summary["current"]["from"]
    summary["priorities"] = priorities.current(conn)
    if summary["priorities"] and summary["priorities"][0]["area"] in (
        "health",
        "symptoms",
        "recovery",
    ):
        # Only count dates with explicit reports. An unlogged day is not a zero.
        summary["tracking"] = dict(
            conn.execute(
                """SELECT COUNT(*) AS ratedDays, COUNT(*) FILTER (WHERE peak=0) AS zeroDays,
                (SELECT COUNT(*) FROM rehab WHERE day BETWEEN ?1 AND ?2) AS rehab,
                (SELECT COUNT(*) FROM check_ins WHERE day BETWEEN ?1 AND ?2) AS checkIns
            FROM (SELECT MAX(level) AS peak FROM observations
                  WHERE day BETWEEN ?1 AND ?2 GROUP BY day)""",
                (split, str(end)),
            ).fetchone()
        )
    summary["sports"] = {
        sport: trends(match.selected_sessions(conn, sport, start, end), split)
        for sport in SPORTS
    }
    summary["records"] = strength.records(
        match.selected_sessions(conn, "strength", date.min, end)
    )
    return summary
