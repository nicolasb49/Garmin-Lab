"""Chronological pairing, matching and coverage. Missing entries never become zero ratings."""

from collections import Counter
from dataclasses import dataclass
from datetime import timedelta
from statistics import mean, median

from .catalog import PERFORMANCE, SCOPE, TRAINING, WINDOWS, measures
from .data import DAY

LOWER = {
    "squat",
    "barbell squat",
    "back squat",
    "barbell back squat",
    "front squat",
    "goblet squat",
    "bulgarian split squat",
    "split squat",
    "deadlift",
    "barbell deadlift",
    "romanian deadlift",
    "leg press",
    "leg extension",
    "leg curl",
    "lunge",
    "walking lunge",
    "hip thrust",
    "calf raise",
    "standing calf raise",
    "seated calf raise",
}


@dataclass
class Pairs:
    rows: list
    eligible: int
    condition: str
    exclusions: dict
    controls: list
    sports: list


def validate(q, snap):
    x, y = measures(snap)
    if q.x not in x or q.y not in y:
        raise ValueError("Choose available measures.")
    if q.x == q.y or (
        q.y.startswith("change:") and q.x == q.y.replace("change:", "symptom:")
    ):
        raise ValueError("Choose distinct measures without a shared symptom component.")
    if q.x == "hrvDelta" and q.y == "hrv" and not q.lag:
        raise ValueError("The HRV difference contains the same overnight reading.")
    if {q.x, q.y} == {"sleep", "score"} and not q.lag:
        raise ValueError("Choose different nights for sleep duration and quality.")
    if q.x in WINDOWS:
        if q.y not in PERFORMANCE or not q.window or q.lag:
            raise ValueError("Select an hourly window and a performance outcome.")
    elif q.window or (x[q.x].earlier and not q.lag):
        raise ValueError(
            "Choose a lag of at least one full calendar date for this measure."
        )
    if q.sport and q.x not in SCOPE:
        raise ValueError("The activity filter does not apply to this predictor.")
    if q.x == "distance" and not q.sport:
        raise ValueError("Select one sport for distance.")
    if q.x == "mix" and (not q.sport or not q.partner or q.partner == q.sport):
        raise ValueError("Choose two different sports.")
    if q.x != "mix" and q.partner:
        raise ValueError("A second sport applies only to sport combinations.")
    if q.temperature and q.y not in ("run", "runEff", "ride", "rideEff"):
        raise ValueError("Temperature matching requires a run or ride.")
    if (q.tag or q.condition) and q.y not in PERFORMANCE:
        raise ValueError("These matching conditions require a benchmark.")
    if q.condition and q.condition not in snap.conditions.get(q.y, {}):
        raise ValueError("Benchmark unavailable in this period.")
    if q.tag and q.tag not in snap.tags:
        raise ValueError("Tag unavailable in this period.")


def match(snap, q):
    """Match one exact stratum, chosen without seeing x, y or model results."""
    counts = Counter()
    sessions = {}
    for d in snap.dates():
        options = {}
        for s in snap.sessions.get(d, []):
            if q.tag and q.tag not in s.tags:
                continue
            for (key, condition), value in s.results.items():
                if key != q.y or q.condition and condition != q.condition:
                    continue
                if q.temperature:
                    temp = s.stats.get("temperature")
                    if temp is None:
                        continue
                    floor = int(temp // 10) * 10
                    condition += f" · {floor}–<{floor + 10} °C"
                options.setdefault(condition, (s, value))
        counts.update(options.keys())
        sessions[d] = options
    if not counts:
        return "", {}
    chosen = min(counts, key=lambda k: (-counts[k], k))
    return chosen, {
        d: options[chosen] for d, options in sessions.items() if chosen in options
    }


def total(items, key):
    if not items:
        return None
    values = [s.stats.get(key) for s in items]
    return sum(values) if all(v is not None for v in values) else None


def training(items, q):
    key = q.x
    if not items:
        return None
    if key == "mix":
        sports = {s.sport for s in items}
        return (
            int(q.partner in sports)
            if sports in ({q.sport}, {q.sport, q.partner})
            else None
        )
    if key.startswith("exercise:"):
        if not all(s.complete for s in items):
            return None
        return int(any(key[9:] in s.lifts for s in items))
    if key == "rpe":
        rated = [s.stats["rpe"] for s in items if s.stats.get("rpe") is not None]
        return median(rated) if rated else None
    if key == "distance":
        return (
            sum(s.distance for s in items) / 1000
            if all(s.distance for s in items)
            else None
        )
    if key in ("minutes", "longest"):
        if any(not s.duration for s in items):
            return None
        return (max if key == "longest" else sum)(s.duration for s in items) / 60
    return total(items, key)


def recorded(snap, d, key):
    if key.startswith("change:"):
        name = key.replace("change:", "symptom:")
        now = snap.daily.get(d, {}).get(name)
        before = snap.daily.get(d - DAY, {}).get(name)
        return now - before if now is not None and before is not None else None
    if key == "hrvDelta":
        current = recorded(snap, d, "hrv")
        past = [
            v
            for i in range(1, 15)
            if (v := recorded(snap, d - i * DAY, "hrv")) is not None
        ]
        return current - mean(past) if current is not None and len(past) >= 7 else None
    if key == "streak":
        for i in range(7):
            day = d - i * DAY
            if day not in snap.monitored:
                return None
            if not snap.sessions.get(day):
                return i
        return 7
    if key == "rpe":
        values = [
            s.stats["rpe"]
            for s in snap.sessions.get(d, [])
            if s.stats.get("rpe") is not None
        ]
        return median(values) if values else None
    return snap.daily.get(d, {}).get(key)


def prior(snap, q, target):
    d = target.time.date()
    days = [d - i * DAY for i in range(3 if q.window == "24-48" else 2)]
    if not all(day in snap.monitored for day in days):
        return None, []
    items = []
    for day in days:
        for s in snap.sessions.get(day, []):
            if s.sport != "strength":
                continue
            delay = (target.time - s.time) / timedelta(hours=1)
            if delay == 0:
                return None, []
            if delay < 0 or delay > 48:
                continue
            if delay <= 24 and q.window == "24-48":
                return None, []
            if delay > 24 and q.window == "0-24":
                continue
            if not s.duration or delay * 3600 < s.duration:
                return None, []
            items.append(s)
    if q.x == "priorLower" and items and not any(s.lifts & LOWER for s in items):
        # Unclassified strength work isn't evidence of an unexposed day.
        return None, []
    return int(bool(items)), items


def predictor(snap, q, d, items, target):
    if q.x in WINDOWS:
        return prior(snap, q, target)
    if q.x in ("load7", "garmin7"):
        days = [d - i * DAY for i in range(1, 8)]
        if not all(day in snap.monitored for day in days):
            return None, []
        past = [
            s
            for day in days
            for s in snap.sessions.get(day, [])
            if not q.sport or s.sport == q.sport
        ]
        return total(past, "load" if q.x == "load7" else "garminLoad"), past
    if q.x in TRAINING or q.x.startswith("exercise:"):
        return training(items, q), items
    if q.x == "streak":
        n = recorded(snap, d, q.x)
        return n, [s for i in range(n or 0) for s in snap.sessions.get(d - DAY * i, [])]
    return recorded(snap, d, q.x), []


def related(snap, d, key):
    if key == "rpe":
        return {
            s.id for s in snap.sessions.get(d, []) if s.stats.get("rpe") is not None
        }
    if key.startswith("change:"):
        name = key.replace("change:", "symptom:")
        return snap.links.get((d, name), set()) | snap.links.get((d - DAY, name), set())
    return snap.links.get((d, key), set())


def pair(snap, q):
    validate(q, snap)
    performance = q.y in PERFORMANCE
    condition, targets = match(snap, q) if performance else ("", {})
    by_sport = q.sport or (
        "strength" if q.x in ("sets", "volume") or q.x.startswith("exercise:") else ""
    )
    exposure = q.x in TRAINING or q.x.startswith("exercise:")
    rows = []
    missing = Counter()
    eligible = 0
    controls = ["Calendar trend"]
    # Anchor context to the start of the exposure window, including on control
    # days. Sleep on a race morning could itself follow the strength workout.
    history = {"0-24": 1, "24-48": 2}.get(q.window, 0)
    if q.x in ("load7", "garmin7", "streak"):
        history = 7
    if q.y.startswith(("change:", "symptom:")):
        controls.append("Symptom level before exposure")
    if q.x in ("minutes", "longest", "distance"):
        controls.append("Training heart rate (bpm)")
    if q.x in ("rpe", "mix") or q.x.startswith("exercise:"):
        controls.append("Training duration (min)")
    if q.x not in ("sleep", "score") and q.y not in ("sleep", "score"):
        controls.append("Prior sleep (h)")
    sports = set()
    for day in snap.dates():
        d = day - DAY * q.lag
        if d < snap.start:
            continue
        target, y = targets.get(day, (None, None))
        if performance and not target:
            continue
        if not performance:
            y = recorded(snap, day, q.y)
        if q.y == "rpe" and not snap.sessions.get(day):
            continue
        items = [
            s
            for s in snap.sessions.get(d, [])
            if q.x == "mix" or not by_sport or s.sport == by_sport
        ]
        if not performance and exposure and not items:
            continue
        if q.x == "mix" and {s.sport for s in items} not in (
            {q.sport},
            {q.sport, q.partner},
        ):
            continue
        if not performance and q.x == "rehab" and "rehab" not in snap.daily.get(d, {}):
            continue
        eligible += 1
        x, exposed = predictor(snap, q, d, items, target)
        if x is None or y is None:
            missing[
                "Missing or ineligible predictor" if x is None else "Missing outcome"
            ] += 1
            continue
        sports.update(s.sport for s in exposed)
        anchor = d - history * DAY
        cov = {"Calendar trend": day.toordinal()}
        if "Prior sleep (h)" in controls:
            cov["Prior sleep (h)"] = recorded(snap, anchor, "sleep")
        if "Symptom level before exposure" in controls:
            cov["Symptom level before exposure"] = recorded(
                snap, anchor - DAY, q.y.replace("change:", "symptom:")
            )
        if items and all(s.duration for s in items):
            seconds = sum(s.duration for s in items)
            cov["Training duration (min)"] = seconds / 60
            if all(s.stats.get("hr") for s in items):
                cov["Training heart rate (bpm)"] = (
                    sum(s.stats["hr"] * s.duration for s in items) / seconds
                )
        ids = {s.id for s in exposed} | related(snap, day, q.y)
        if q.x.startswith("symptom:"):
            ids.update(related(snap, d, q.x))
        if target:
            ids.add(target.id)
        start = (
            anchor
            if q.window or q.x in ("load7", "garmin7")
            else min((s.time.date() for s in exposed), default=d)
        )
        rows.append(
            {
                "day": day.isoformat(),
                "from": start.isoformat(),
                "x": x,
                "y": y,
                "ids": sorted(ids),
                "cov": {name: cov.get(name) for name in controls},
            }
        )
    return Pairs(rows, eligible, condition, dict(missing), controls, sorted(sports))
