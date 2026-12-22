"""Descriptive performance trends from comparable days, independent of workout volume."""

from collections import defaultdict
from datetime import date, timedelta
from itertools import chain
from statistics import median, quantiles

from . import comparison as match
from . import priorities, strength
from .review import SPORTS, compare_periods, median_change
from .swimming import continuous_sets


def measurements(s, *, records_only=False):
    """Reuse the detailed comparison filters. Workload is kept separate from performance."""
    sport = s["sport"]
    if sport == "swimming":
        for mode, efficient in (("pace", False), ("efficiency", True)):
            if records_only and efficient:
                return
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
        if not records_only:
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


def records_for_sport(conn, sport, end):
    """Best individual efforts per matching group, loaded only on request."""
    records = {}
    for session in match.selected_sessions(conn, sport, date.min, end):
        for mode, event, condition, unit, value in measurements(
            session, records_only=True
        ):
            if mode not in ("pace", "power", "load", "bodyweight", "estimated"):
                continue
            key = mode, event, condition, unit
            old = records.get(key)
            if old and (
                value >= old["value"] if mode == "pace" else value <= old["value"]
            ):
                continue
            records[key] = {
                "metric": mode,
                "event": event,
                "condition": condition,
                "unit": unit,
                "value": value,
                "day": session["start"][:10],
                "id": session["id"],
            }
    return list(records.values())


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
        for field, sample in (
            ("earlierRange", values[:n]),
            ("recentRange", values[n:]),
        ):
            if len(sample) >= window:
                result[field] = quantiles(sample, method="inclusive")[::2]
        if unit == "swim" and recent >= window:
            result["paceRange"] = result["recentRange"]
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


def period_progress(conn, days, previous, start, end, sports):
    """Read only the two periods, including when a season separates them."""
    earlier_end = previous + (end - start)
    periods = [(previous, earlier_end), (start, end)]
    if earlier_end + timedelta(days=1) == start:
        periods = [(previous, end)]
    rows = (
        dict(row)
        for first, last in periods
        for row in conn.execute(
            """SELECT id, start, sport, duration FROM training_sessions
           WHERE start>=? AND start<? ORDER BY start""",
            (str(first), str(last + timedelta(days=1))),
        )
    )
    summary = compare_periods(rows, days, previous, start, end)
    split = summary["current"]["from"]
    summary["sports"] = {
        sport: trends(
            chain.from_iterable(
                match.selected_sessions(conn, sport, first, last)
                for first, last in periods
            ),
            split,
        )
        for sport in sports
    }
    return summary


def progress(conn, days, end, weeks):
    start = end - timedelta(weeks=weeks) + timedelta(days=1)
    summary = period_progress(
        conn, days, start, start + timedelta(weeks=weeks // 2), end, SPORTS
    )
    # Keep no-session dates only if the day has coverage. Missing data breaks a gap.
    gaps = []
    for day in summary.pop("heat"):
        if day["seconds"] != 0:
            continue
        stamp = date.fromisoformat(day["day"])
        if not gaps or stamp - gaps[-1]["to"] != timedelta(days=1):
            gaps.append({"from": stamp, "to": stamp})
        gaps[-1]["to"] = stamp
    summary["breaks"] = [gap for gap in gaps if (gap["to"] - gap["from"]).days >= 2]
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
    summary["records"] = strength.records(
        match.selected_sessions(conn, "strength", date.min, end)
    )
    return summary
