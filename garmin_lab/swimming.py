"""Pool time comes from active lengths. Keep elapsed time and timer time distinct."""

import json
from itertools import groupby, islice, pairwise
from math import isclose, isfinite
from statistics import fmean


def summarize_swim(session, moving=None):
    """Choose one time basis for the distance, including drills and excluding idle lengths."""
    stats = session["stats"]
    distance = session["distance"]
    lengths = [x for x in session["laps"] if x["kind"] == "length"]
    active = [x for x in lengths if x["type"] == "active"]
    count = stats.get("activeLengths")
    pool = stats.get("poolLength")
    elapsed = stats.get("elapsedTime")
    timer = session["duration"]
    limit = min((v for v in (timer, elapsed) if v and v > 0), default=None)

    def valid(seconds):
        return seconds and seconds > 0 and (limit is None or seconds <= limit + 0.1)

    seconds = sum(x.get("duration") or 0 for x in active)
    complete = (
        active
        and valid(seconds)
        and all(x.get("duration") and x["duration"] > 0 for x in active)
        and all(x["type"] in ("active", "idle") for x in lengths)
        and (count is None or count == len(active))
        and (
            not pool
            or not distance
            or isclose(len(active) * pool, distance, abs_tol=0.5)
        )
        and (not valid(moving) or isclose(seconds, moving, abs_tol=1))
    )
    if complete:
        stats["activeTime"] = round(seconds, 3)
        stats["swimSource"] = "lengths"
        stats["activeLengths"] = len(active)
        session["laps"] = swim_sets(lengths) + session["laps"]
    elif valid(moving):
        stats["activeTime"] = moving
        stats["swimSource"] = "moving"
    else:
        stats["swimSource"] = "unavailable"
    if lengths and not complete:
        stats["lengthMismatch"] = True


def swim_sets(lengths):
    """A continuous group of active lengths ends when the watch records idle time."""
    sets = []
    for kind, group in groupby(lengths, key=lambda x: x["type"]):
        rows = list(group)
        if kind == "idle":
            if sets and all(r.get("duration") is not None for r in rows):
                sets[-1]["followingRest"] = round(sum(r["duration"] for r in rows), 3)
            continue
        block = {
            "kind": "swim",
            "type": "swim",
            "t": rows[0]["t"],
            "lengths": len(rows),
            "duration": round(sum(r["duration"] for r in rows), 3),
        }
        for key in ("distance", "strokes"):
            if all(row.get(key) is not None for row in rows):
                block[key] = sum(row[key] for row in rows)
        strokes = {row.get("stroke") for row in rows}
        if None not in strokes:
            block["stroke"] = strokes.pop() if len(strokes) == 1 else "mixed"
        if block.get("distance"):
            block["pace"] = 100 * block["duration"] / block["distance"]
        sets.append(block)
    return sets


def continuous_sets(laps):
    """Match each recorded swim set to its lengths and reject gaps inside the set."""
    sets = [lap for lap in laps if lap["kind"] == "swim"]
    lengths = iter(
        lap for lap in laps if lap["kind"] == "length" and lap["type"] == "active"
    )
    for i, lap in enumerate(sets):
        active = list(islice(lengths, lap["lengths"]))
        if len(active) != lap["lengths"] or not active:
            continue
        if any(abs(b["t"] - a["t"] - a["duration"]) > 2 for a, b in pairwise(active)):
            continue
        yield i, lap, sets[i - 1] if i else None


def critical_swim_speed(conn):
    """Use every complete freestyle repeat once, regardless of preceding rest."""
    times = {200: [], 400: []}
    for row in conn.execute(
        """SELECT laps FROM sessions WHERE sport='swimming'
           AND json_extract(stats,'$.swimSource')='lengths'
           AND json_extract(stats,'$.poolLength')>0"""
    ):
        for _, lap, _ in continuous_sets(json.loads(row["laps"])):
            distance = lap.get("distance")
            seconds = lap.get("duration")
            if (
                lap.get("stroke") == "freestyle"
                and distance in times
                and seconds
                and seconds > 0
                and isfinite(seconds)
            ):
                times[distance].append(seconds)
    samples = {
        str(distance): {"count": len(values), "mean": fmean(values) if values else None}
        for distance, values in times.items()
    }
    short, long = samples["200"]["mean"], samples["400"]["mean"]
    pace = (long - short) / 2 if short and long and long > short else None
    return pace, samples


def swim_metrics(data, distance, css):
    """Return no active pace when the activity has no independently recorded swim time."""
    elapsed, active = data.get("elapsedTime"), data.get("activeTime")
    if elapsed and distance:
        data["elapsedPace"] = 100 * elapsed / distance
        data["elapsedSpeed"] = distance / elapsed
    if active and elapsed and elapsed >= active:
        data["restTime"] = elapsed - active
    if active and distance:
        data["pace"] = 100 * active / distance
        data["swimSpeed"] = distance / active
        if css:
            data["cssPct"] = 100 * css / data["pace"]
