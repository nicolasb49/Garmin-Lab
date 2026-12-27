"""Comparable efforts derived only from normalized measurements."""

import itertools
import json
import zlib
from collections import defaultdict
from datetime import timedelta

import numpy as np

from .efficiency import half_comparison, steady_blocks
from .strength import (
    estimated_max,
    exercise_key,
    external_volume,
    missing_set_log,
    working_sets,
)
from .swimming import continuous_blocks, pace_fade
from .trends import daily_trend


def title(key):
    return key.replace("_", " ").capitalize()


def context(s):
    variant = s.get("variant")
    return title(variant if variant and variant != "generic" else s["sport"])


def streams(series):
    """Split at timer stops, missing time or gaps. Never bridge two fragments."""
    cuts = (
        [0]
        + [
            i + 1
            for i, (a, b) in enumerate(itertools.pairwise(series))
            if a.get("pauseAfter") or not 0 < b["t"] - a["t"] <= 10
        ]
        + [len(series)]
    )
    for start, end in itertools.pairwise(cuts):
        if end - start >= 2:
            fragment = series[start:end]
            stream = {
                k: np.asarray([p.get(k, np.nan) for p in fragment], dtype=float)
                for k in ("t", "hr", "power", "distance", "elevation")
            }
            hr, power = stream["hr"], stream["power"]
            hr[(hr < 30) | (hr > 240)] = np.nan
            power[power < 0] = np.nan
            yield stream


def terrain(s):
    if any(w in s.get("variant", "") for w in ("treadmill", "indoor", "virtual")):
        return "Indoor"
    if s.get("ascent") is None or not s.get("distance"):
        return "Unmeasured climb"
    gain = s["ascent"] * 1000 / s["distance"]
    return (
        "<5 m/km climb"
        if gain < 5
        else "5–15 m/km climb"
        if gain < 15
        else "15+ m/km climb"
    )


def benchmark(stream, start, duration, value):
    """Include the heart rate of this precise effort only if coverage is complete."""
    point = {"value": float(value), "offset": float(start)}
    t = stream["t"]
    weights = np.diff(np.clip(t - start, 0, duration))
    hr = stream["hr"][:-1][weights > 0]
    if np.isfinite(hr).all():
        point["effort"] = float(np.average(hr, weights=weights[weights > 0]))
    return point


def best_run(stream, metres):
    """Fastest sampled start and interpolated finish over a continuous distance."""
    t, d = stream["t"], stream["distance"]
    # Dropouts, resets and invalid GPS jumps cannot form a timed segment.
    changes = np.diff(d)
    bad = ~np.isfinite(changes) | (changes < 0) | (changes > 12 * np.diff(t))
    errors = np.r_[0, np.cumsum(bad)]
    work = np.r_[0, np.cumsum(np.where(bad, 0, changes))]
    finish = np.searchsorted(work, work + metres)
    start = np.flatnonzero(finish < len(t))
    finish = finish[start]
    good = errors[start] == errors[finish]
    a, b = start[good], finish[good]
    if not len(a):
        return None
    fraction = (work[a] + metres - work[b - 1]) / (work[b] - work[b - 1])
    times = t[b - 1] + fraction * (t[b] - t[b - 1]) - t[a]
    i = int(times.argmin())
    return benchmark(stream, t[a[i]], times[i], times[i])


def best_power(stream, seconds):
    """Time integral of recorded power, including zeros. Missing samples invalidate a window."""
    t, w = stream["t"], stream["power"][:-1]
    if t[-1] - t[0] < seconds:
        return None
    dt = np.diff(t)
    missing = ~np.isfinite(w)
    # A maximum of a piecewise constant signal starts or ends at a sample boundary.
    starts = np.unique(np.r_[t[t <= t[-1] - seconds], t[t >= t[0] + seconds] - seconds])

    def windows(signal):
        area = np.r_[0, np.cumsum(signal * dt)]
        return np.interp(starts + seconds, t, area) - np.interp(starts, t, area)

    valid = windows(missing) < 1e-6
    if not valid.any():
        return None
    values = np.where(valid, windows(np.where(missing, 0, w)) / seconds, -1)
    i = int(values.argmax())
    if values[i] <= 0:
        return None
    return benchmark(stream, starts[i], seconds, values[i])


def endurance_bests(s, fragments):
    running = s["sport"] == "running"
    conditions = context(s)
    if running:
        conditions += " · " + terrain(s)
    for n in (5, 10) if running else (5, 20, 60):
        results = [
            best_run(f, n * 1000) if running else best_power(f, n * 60)
            for f in fragments
        ]
        valid = [v for v in results if v]
        if valid:
            best = (min if running else max)(valid, key=lambda r: r["value"])
            yield (
                f"{n} km" if running else f"{n} min",
                conditions,
                "time" if running else "watts",
                dict(best, kilometres=n) if running else best,
            )


def stroke_band(strokes):
    low = 2 * int(strokes // 2)
    return f"{low}–<{low + 2} strokes/length"


def swim_efforts(s, efficiency=False, *, details=False):
    """Use uninterrupted swim sets, grouped by the recovery BEFORE them."""
    if (
        s.get("swimSource") != "lengths"
        or (s.get("poolLength") or 0) <= 0
        or s.get("lengthMismatch")
    ):
        return
    skipped = s.get("skipSwimPace", ())
    for i, lap, previous, lengths in continuous_blocks(s["laps"]):
        stroke = lap.get("stroke")
        if (
            lap["t"] in skipped
            or stroke not in ("freestyle", "breaststroke", "backstroke", "butterfly")
            or (lap.get("pace") or 0) <= 0
            or (lap.get("duration") or 0) <= 0
            or lap.get("distance") != len(lengths) * s["poolLength"]
            or any(
                row.get("stroke", stroke) != stroke
                or row.get("distance", s["poolLength"]) != s["poolLength"]
                for row in lengths
            )
        ):
            continue
        rest = previous.get("followingRest") if previous else None
        if not i:
            pause = "Opening set"
        elif not rest or not 0 < rest <= 120:
            continue
        else:
            if abs(lap["t"] - previous["t"] - previous["duration"] - rest) > 2:
                continue
            pause = (
                next(
                    text
                    for limit, text in (
                        (15, "≤15 s"),
                        (30, ">15–30 s"),
                        (60, ">30–60 s"),
                        (120, ">60–120 s"),
                    )
                    if rest <= limit
                )
                + " rest"
            )
        conditions = f"{s['poolLength']:g} m pool · {pause}"
        point = {"value": lap["pace"], "offset": lap["t"], "rest": rest, "set": i + 1}
        if details:
            point.update(
                distance=lap["distance"],
                stroke=stroke,
                duration=lap["duration"],
                fade=pace_fade(lengths),
            )
        if (lap.get("strokes") or 0) > 0 and all(
            ("strokes" not in row or (row["strokes"] or 0) > 0) for row in lengths
        ):
            strokes = lap["strokes"] / lap["lengths"]
            point.update(
                strokes=strokes, swolf=strokes + lap["duration"] / lap["lengths"]
            )
            if details:
                point.update(
                    distancePerStroke=lap["distance"] / lap["strokes"],
                    strokeRate=60 * lap["strokes"] / lap["duration"],
                )
        if efficiency:
            if "strokes" not in point:
                continue
            conditions += " · " + stroke_band(strokes)
            point["effort"] = strokes
        yield (f"{lap['distance']:g} m · {title(stroke)}", conditions, "swim", point)


def strength_efforts(s, efficiency=False):
    exercises = defaultdict(list)
    for lap in s["laps"]:
        if lap["kind"] == "set" and lap["type"] == "active" and lap.get("exercise"):
            exercises[exercise_key(lap["exercise"])].append(lap)
    for exercise, sets in exercises.items():
        name = title(exercise)
        if efficiency:
            for lap in sets:
                if lap.get("weight") and lap.get("reps"):
                    yield (
                        name,
                        f"{lap['reps']} reps",
                        "kg",
                        {
                            "value": lap["weight"],
                            "effort": lap["reps"],
                            "offset": lap.get("t"),
                        },
                    )
            continue
        estimates = [value for lap in sets if (value := estimated_max(lap)) is not None]
        if estimates:
            yield name, "Estimated 1RM", "estimated", {"value": max(estimates)}
        if not all(l.get("reps") for l in sets):
            continue
        reps = sum(l["reps"] for l in sets)
        loads = [l["weight"] for l in sets if l.get("weight")]
        point = {"sets": len(sets), "reps": reps, "weight": max(loads, default=None)}
        yield (name, "Recorded reps", "reps", dict(point, value=reps))
        yield (name, "Working sets", "sets", dict(point, value=len(sets)))
        volume = external_volume(sets)
        if volume is not None:
            yield (
                name,
                "External volume",
                "volume",
                dict(point, value=volume),
            )


def summarize(rows, unit, split=None, *, efficiency=False):
    metric = {"kg": "load", "watts": "power", "time": "pace", "swim": "pace"}.get(
        unit, unit
    )
    if efficiency and unit != "kg":
        metric = "efficiency"
    result = daily_trend(rows, metric, unit, split)
    series = result.pop("series")
    choose = min if unit in ("time", "swim", "pace") else max
    return {
        **result,
        "points": rows,
        "daily": [
            {"day": p["day"], "value": p["value"], "median": p["rolling"]}
            for p in series
        ],
        "change": result["percent"],
        "best": choose(r["value"] for r in rows),
        "latest": series[-1]["value"],
        "sessions": len({r["id"] for r in rows}),
    }


def selected_sessions(conn, sport, start, end):
    for r in conn.execute(
        """SELECT s.id,start,sport,distance,duration,stats,laps,exercises,
            CASE WHEN sport IN ('running','cycling') THEN series END AS series,
            json_extract(j.body,'$.skipSwimPace') AS skipped
            FROM training_sessions s LEFT JOIN journals j ON sport='swimming' AND j.session_id=s.id
            WHERE sport=? AND start>=? AND start<? ORDER BY start,s.id""",
        (sport, str(start), str(end + timedelta(days=1))),
    ):
        row = dict(r)
        row.update(json.loads(row.pop("stats")))
        if skipped := row.pop("skipped"):
            row["skipSwimPace"] = set(json.loads(skipped))
        local = row.pop("exercises")
        row["laps"] = (
            working_sets(json.loads(local)) if local else json.loads(row["laps"])
        )
        if (
            sport == "strength"
            and not local
            and missing_set_log(row["laps"], row.get("sets"))
        ):
            row["laps"] = []
        blob = row.pop("series")
        if sport in ("running", "cycling"):
            row["samples"] = json.loads(zlib.decompress(blob)) if blob else []
        yield row


def steady_efforts(s, fragments, halves=None):
    running = s["sport"] == "running"
    indoor = terrain(s) == "Indoor"
    conditions = context(s)
    if running and not indoor:
        conditions += " · near level"
    blocks = []
    longest = None
    for fragment in fragments:
        stretch = list(steady_blocks(fragment, running, indoor))
        blocks.extend(stretch)
        if (
            halves is not None
            and (result := half_comparison(stretch, running))
            and (not longest or result["minutes"] > longest["minutes"])
        ):
            longest = result
    if longest:
        halves.append({"id": s["id"], "day": s["start"][:10], **longest})
    for b in blocks:
        floor = int(b["hr"] // 5) * 5
        value = 1000 / b["output"] if running else b["output"]
        yield (
            f"{floor}–<{floor + 5} bpm",
            conditions,
            "pace" if running else "watts",
            {"value": value, "offset": b["offset"], "effort": b["hr"]},
        )


def compare(sessions, efficiency=False, match_temperature=False, split=None):
    halves = []
    groups = defaultdict(list)
    total = eligible = 0
    excluded = defaultdict(int)
    for s in sessions:
        total += 1
        sport = s["sport"]
        if sport == "swimming":
            efforts = swim_efforts(s, efficiency)
            reason = (
                "No matching sets left after journal exclusions"
                if s.get("skipSwimPace")
                else "No matching pool sets with stroke and rest data"
            )
        elif sport == "strength":
            efforts = strength_efforts(s, efficiency)
            reason = (
                "Missing exercise, reps or load"
                if efficiency
                else "No identified exercise with complete reps"
            )
        else:
            if match_temperature and s.get("temperature") is None:
                excluded["Missing device temperature"] += 1
                continue
            if s.get("unlocatedPause"):
                excluded["Timer stops without timestamps"] += 1
                continue
            fragments = list(streams(s["samples"]))
            efforts = (
                steady_efforts(s, fragments, halves)
                if efficiency
                else endurance_bests(s, fragments)
            )
            reason = (
                "No continuous 5 km segment"
                if sport == "running"
                else "No complete 5 min power window"
            )
            if efficiency:
                reason = "No steady 5 min with complete HR and output after warm-up"
        used = False
        for event, condition, unit, point in efforts:
            if match_temperature and sport in ("running", "cycling"):
                floor = int(s["temperature"] // 10) * 10
                condition += f" · {floor}–<{floor + 10} °C"
            used = True
            groups[event, condition, unit].append(
                {
                    "id": s["id"],
                    "day": s["start"][:10],
                    "temperature": s.get("temperature"),
                    **point,
                }
            )
        if used:
            eligible += 1
        else:
            excluded[reason] += 1
    results = [
        {
            "event": e,
            "condition": c,
            **summarize(rows, u, split, efficiency=efficiency),
        }
        for (e, c, u), rows in groups.items()
    ]
    results.sort(
        key=lambda g: (-len(g["daily"]), -g["sessions"], -len(g["points"]), g["event"])
    )
    return {
        "halves": halves,
        "total": total,
        "eligible": eligible,
        "excluded": excluded,
        "groups": results,
    }
