"""Swimming drill-down. Keep exact sets, continuous work and session totals distinct."""

from collections import defaultdict
from datetime import date
from statistics import median

from . import priorities
from .comparison import selected_sessions, stroke_band, swim_efforts
from .metrics import rows_for
from .review import periods, review
from .swimming import (
    freestyle_sets,
    session_sets,
    swim_metrics,
    usual_lengths,
)
from .trends import coverage, daily_trend


def summary(points, field, split, unit):
    """Descriptive daily medians for the supporting measures, without a rating."""
    rows = [
        {"day": p["day"], "id": p["id"], "value": p[field]}
        for p in points
        if p.get(field) is not None
    ]
    if not rows:
        return None
    return daily_trend(rows, field, unit, split)


def interval_group(event, condition, points, split):
    bands = defaultdict(list)
    for p in points:
        if p.get("strokes"):
            p["band"] = stroke_band(p["strokes"])
            bands[p["band"]].append(p)
    efficiency = [
        {
            "band": band,
            "event": event,
            "condition": condition + " · " + band,
            **daily_trend(rows, "efficiency", "swim", split),
        }
        for band, rows in bands.items()
    ]
    # Stroke summaries use the same sets as the scatterplot, one vote per date.
    technique = {}
    for key in ("swolf", "distancePerStroke", "strokeRate"):
        dates = defaultdict(list)
        for p in points:
            if key in p:
                dates[p["day"]].append(p[key])
        if dates:
            technique[key] = median(median(values) for values in dates.values())
    return {
        "event": event,
        "condition": condition,
        "distance": points[0]["distance"],
        "stroke": points[0]["stroke"],
        "points": points,
        **daily_trend(points, "pace", "swim", split),
        "efficiency": sorted(efficiency, key=coverage, reverse=True),
        "technique": technique,
        "fade": summary(points, "fade", split, "percent"),
    }


def swimming_progress(conn, days, end, weeks, *, records_end=None):
    """Read each swim once for records, retaining detailed efforts only within range."""
    start, recent = periods(end, weeks)
    split = str(recent)
    period = review(rows_for(conn, start, end), days, end, weeks)
    groups, runs = defaultdict(list), defaultdict(list)
    records, sessions, swims = {}, [], []
    longest = None
    history = list(selected_sessions(conn, "swimming", date.min, records_end or end))
    usual = usual_lengths(history)
    for s in history:
        day = s["start"][:10]
        in_range = str(start) <= day <= str(end)
        identity = {"day": day, "id": s["id"]}
        sets = session_sets(s, usual)
        for event, condition, _, p in swim_efforts(s, details=True):
            key = p["stroke"], p["distance"]
            if not sets[p["set"] - 1]["doubtful"] and (
                key not in records or p["duration"] < records[key]["duration"]
            ):
                records[key] = {**identity, "condition": condition, **p}
            if in_range:
                groups[event, condition].append({**identity, **p})
        free = list(freestyle_sets(s))
        # The list of swims includes today. Period comparisons end yesterday.
        if day >= str(start):
            swims.append(
                {
                    **identity,
                    "pool": s.get("poolLength"),
                    "distance": s["distance"],
                    "longest": max((lap["distance"] for _, lap in free), default=None),
                    "sets": sets,
                }
            )
        for i, lap in free:
            point = {
                **identity,
                "set": i + 1,
                "value": lap["distance"],
                "duration": lap["duration"],
                "pool": s["poolLength"],
            }
            if longest is None or point["value"] > longest["value"]:
                longest = point
            if in_range:
                runs[s["poolLength"]].append(point)
        if in_range:
            swim_metrics(s, s["distance"], None)
            row = {**identity, "sessionDistance": s["distance"]}
            if s.get("restTime") is not None and s.get("elapsedTime"):
                row["restRatio"] = 100 * s["restTime"] / s["elapsedTime"]
            sessions.append(row)

    endurance = []
    for pool, points in runs.items():
        endurance.append(
            {
                "pool": pool,
                "event": "Longest freestyle set",
                "condition": f"{pool:g} m pool",
                **daily_trend(points, "endurance", "distance", split),
                "time": daily_trend(
                    [dict(p, value=p["duration"]) for p in points],
                    "endurance",
                    "seconds",
                    split,
                ),
                "longest": max(points, key=lambda p: p["value"]),
            }
        )
    return {
        **{k: period[k] for k in ("current", "previous", "weeks", "changes")},
        "intervals": sorted(
            (interval_group(*key, points, split) for key, points in groups.items()),
            key=coverage,
            reverse=True,
        ),
        "records": list(records.values()),
        "swims": swims[::-1],
        "longest": longest,
        "target": priorities.measures(conn)["swimDistance"],
        "endurance": sorted(
            endurance, key=lambda g: g["longest"]["value"], reverse=True
        ),
        "sessionDistance": summary(sessions, "sessionDistance", split, "distance"),
        "restRatio": summary(sessions, "restRatio", split, "percent"),
    }
