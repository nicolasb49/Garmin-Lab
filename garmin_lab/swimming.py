"""Pool time comes from active lengths. Keep elapsed time and timer time distinct."""

from collections import defaultdict
from itertools import groupby, pairwise
from math import isclose, isfinite
from statistics import median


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


def continuous_blocks(laps, *, freestyle_pool=None):
    """Match each recorded swim set to its lengths and reject gaps inside the set."""
    sets = [lap for lap in laps if lap["kind"] == "swim"]
    blocks = active_blocks(laps)
    if len(blocks) != len(sets):
        return
    for i, (lap, active) in enumerate(zip(sets, blocks, strict=True)):
        count = len(active)
        if count != lap.get("lengths"):
            continue
        if any(
            a.get("t") is None
            or not isfinite(a["t"])
            or not (a.get("duration") or 0) > 0
            or not isfinite(a["duration"])
            for a in active
        ):
            continue
        if freestyle_pool is not None and (
            any(
                a.get("stroke") != "freestyle" or a.get("distance") != freestyle_pool
                for a in active
            )
            or lap.get("t") != active[0]["t"]
            or lap.get("distance") != count * freestyle_pool
            or not isclose(
                sum(a["duration"] for a in active),
                lap.get("duration") or 0,
                abs_tol=0.001,
            )
        ):
            continue
        if any(abs(b["t"] - a["t"] - a["duration"]) > 2 for a, b in pairwise(active)):
            continue
        yield i, lap, sets[i - 1] if i else None, active


def continuous_sets(laps, *, freestyle_pool=None):
    for i, lap, previous, _ in continuous_blocks(laps, freestyle_pool=freestyle_pool):
        yield i, lap, previous


def freestyle_sets(session):
    """Endurance is recorded work, independent of filters for pace and rest."""
    pool = session.get("poolLength")
    if (
        session.get("swimSource") != "lengths"
        or not pool
        or pool <= 0
        or session.get("lengthMismatch")
    ):
        return
    for i, lap, _ in continuous_sets(session["laps"], freestyle_pool=pool):
        if lap.get("stroke") == "freestyle":
            yield i, lap


def usual_lengths(sessions):
    """Median seconds per length for each pool and stroke recorded at least 20 times."""
    times = defaultdict(list)
    for s in sessions:
        for row in s["laps"]:
            if (
                row["kind"] == "length"
                and row["type"] == "active"
                and (row.get("duration") or 0) > 0
            ):
                times[s.get("poolLength"), row.get("stroke")].append(row["duration"])
    return {key: median(rows) for key, rows in times.items() if len(rows) >= 20}


def miscounted(lengths, pool, usual):
    """A length in under 60% of the usual time is far more likely a missed turn."""
    return any(
        (row.get("duration") or 0) < 0.6 * usual.get((pool, row.get("stroke")), 0)
        for row in lengths
    )


def active_blocks(laps):
    lengths = (lap for lap in laps if lap["kind"] == "length")
    return [
        list(group)
        for kind, group in groupby(lengths, key=lambda x: x["type"])
        if kind == "active"
    ]


def session_sets(session, usual):
    """Every recorded set in order. A doubtful or missing pace stays unknown."""
    sets = [lap for lap in session["laps"] if lap["kind"] == "swim"]
    blocks = active_blocks(session["laps"])
    if len(blocks) != len(sets):
        blocks = [[] for _ in sets]
    verified = {i for i, _ in freestyle_sets(session)}
    rows = []
    for i, (lap, lengths) in enumerate(zip(sets, blocks, strict=True)):
        doubtful = miscounted(lengths, session.get("poolLength"), usual)
        rows.append(
            {
                "distance": lap.get("distance"),
                "stroke": lap.get("stroke"),
                "freestyle": i in verified,
                "pace": None if doubtful else lap.get("pace"),
                "doubtful": doubtful,
                "rest": lap.get("followingRest"),
            }
        )
    return rows


def pace_fade(lengths):
    """Percent change in time for equal-distance early and late portions."""
    n = len(lengths) // 2
    if n < 2:
        return None
    first = sum(row["duration"] for row in lengths[:n])
    last = sum(row["duration"] for row in lengths[-n:])
    return 100 * (last - first) / first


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
