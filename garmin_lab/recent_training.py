"""Compare each recorded measure with complete, non-overlapping weeks."""

import json
from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import quantiles

from .strength import exercise_key, missing_set_log, working_sets
from .strength_focus import exercise_focus

DAY = timedelta(days=1)
SPORTS = ("running", "cycling", "swimming")
MEASURES = (*SPORTS, "lower", "upper")


def set_counts(row):
    if row["exercises"]:
        exercises = json.loads(row["exercises"])
        sets = working_sets(exercises)
        complete = bool(exercises) and all(e["sets"] for e in exercises)
    else:
        laps = json.loads(row["laps"])
        reported = row["reported"]
        if missing_set_log(laps, reported):
            return Counter(), False
        sets = [s for s in laps if s["kind"] == "set" and s["type"] == "active"]
        complete = bool(sets) and reported in (None, len(sets))
    # A set without a name could belong anywhere, so the totals are only a minimum.
    named = [s["exercise"] for s in sets if exercise_key(s.get("exercise") or "")]
    return Counter(map(exercise_focus, named)), complete and len(named) == len(sets)


def week(end, covered, by_day):
    dates = [str(end - i * DAY) for i in range(7)]
    observed = covered.issuperset(dates)
    blocks = {
        key: {"start": dates[-1], "complete": observed, "total": 0, "sessions": []}
        for key in MEASURES
    }
    other = 0

    def add(row, key, value, complete):
        block = blocks[key]
        block["complete"] &= complete
        block["total"] += value
        if value or not complete:
            block["sessions"].append(
                {"id": row["id"], "value": value, "complete": complete}
            )

    for row in (r for day in dates for r in by_day[day]):
        if row["sport"] in SPORTS:
            distance = row["distance"]
            valid = distance is not None and distance >= 0
            add(row, row["sport"], distance if valid else 0, valid)
        elif row["sport"] == "strength":
            counts, complete = set_counts(row)
            add(row, "lower", counts["lower"], complete)
            add(row, "upper", counts["upper"], complete)
            other += counts["mixed"] + counts["unknown"]
    return blocks, other


def compare(key, current, previous):
    history = [block for block in previous if block["complete"]]
    total = current["total"]
    usual = state = None
    if len(history) >= 4:
        low, middle, high = quantiles([b["total"] for b in history], method="inclusive")
        usual = {"low": low, "median": middle, "high": high}
        if current["complete"]:
            state = "below" if total < low else "above" if total > high else "within"
    if total or (usual and usual["high"]):
        return {
            "key": key,
            "current": current,
            "history": history,
            "usual": usual,
            "state": state,
        }


def latest_run(runs, start):
    if not runs or runs[0]["start"][:10] < str(start):
        return
    latest = runs[0]
    day = date.fromisoformat(latest["start"][:10])
    since = str(day - 30 * DAY)
    earlier = [r for r in runs if since <= r["start"][:10] < str(day)]
    distance = latest["distance"]
    if (
        distance is None
        or distance < 0
        or any(r["distance"] is None or r["distance"] < 0 for r in earlier)
    ):
        return
    longest = max((r["distance"] for r in earlier), default=None)
    percent = None
    if longest and distance > longest:
        percent = (distance - longest) * 100 / longest
    return {"distance": distance, "longest": longest, "percent": percent}


def recent_training(conn, today):
    # Include one extra day in case the current week ends yesterday.
    bounds = (str(today - 63 * DAY), str(today + DAY))
    rows = conn.execute(
        """SELECT id,start,sport,distance,exercises,
                  CASE WHEN sport='strength' THEN laps END AS laps,
                  json_extract(stats,'$.sets') AS reported
           FROM training_sessions WHERE start>=? AND start<? ORDER BY start DESC,id""",
        bounds,
    ).fetchall()
    by_day = defaultdict(list)
    for row in rows:
        by_day[row["start"][:10]].append(row)
    end = today if str(today) in by_day else today - DAY
    covered = set(by_day)
    covered.update(
        r["day"]
        for r in conn.execute("SELECT day FROM days WHERE day>=? AND day<?", bounds)
    )

    current, other = week(end, covered, by_day)
    previous = [week(end - 7 * i * DAY, covered, by_day)[0] for i in range(1, 9)]
    result = []
    for key in MEASURES:
        row = compare(key, current[key], [w[key] for w in previous])
        if row:
            result.append(row)
    start = end - 6 * DAY
    return {
        "start": str(start),
        "end": str(end),
        "rows": result,
        "otherSets": other,
        "latestRun": latest_run([r for r in rows if r["sport"] == "running"], start),
    }
