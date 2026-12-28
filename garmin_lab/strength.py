"""One effective set list per workout. Garmin originals stay in sessions."""

import json
from itertools import groupby


def exercise_key(name):
    return " ".join(name.replace("_", " ").split()).casefold()


def missing_set_log(laps, reported=None):
    """Distinguish a Garmin placeholder from a real single working set."""
    active = [s for s in laps if s["kind"] == "set" and s["type"] == "active"]
    if not active:
        return reported == 1
    return (
        len(active) == 1
        and reported in (None, 1)
        and not (active[0].get("exercise") and active[0].get("reps"))
    )


def recorded_exercises(laps):
    """Keep unknown sets editable without guessing a movement or body weight."""
    active = (s for s in laps if s["kind"] == "set" and s["type"] == "active")
    return [
        {
            "name": name.replace("_", " ").capitalize(),
            "notes": "",
            "sets": [
                {"reps": s.get("reps") or None, "weight": s.get("weight") or None}
                for s in group
            ],
        }
        for name, group in groupby(active, lambda s: s.get("exercise") or "")
    ]


def working_sets(exercises):
    return [
        {**s, "exercise": e["name"], "type": "active", "kind": "set"}
        for e in exercises
        for s in e["sets"]
        if not s.get("warmup")
    ]


def external_volume(sets):
    loaded = [s for s in sets if not s.get("bodyweight")]
    if loaded and all(s.get("reps") and s.get("weight") for s in loaded):
        return round(sum(s["reps"] * s["weight"] for s in loaded), 3)


def summary(local, laps, stats):
    if local:
        sets = working_sets(json.loads(local))
        stats.update(sets=len(sets), reps=sum(s["reps"] for s in sets))
    else:
        recorded = json.loads(laps)
        if missing_set_log(recorded, stats.get("sets")):
            stats["needsSets"] = True
            for key in ("sets", "reps", "volume"):
                stats.pop(key, None)
            return
        sets = working_sets(recorded_exercises(recorded))
        if not sets:
            return
        unnamed = sum(1 for s in sets if not exercise_key(s["exercise"]))
        if unnamed:
            stats["unnamedSets"] = unnamed
        stats.setdefault("sets", len(sets))
        if stats["sets"] != len(sets):
            return
        if all(s.get("reps") for s in sets):
            reps = sum(s["reps"] for s in sets)
            stats.setdefault("reps", reps)
            if stats["reps"] != reps:
                return
    stats["volume"] = external_volume(sets)


def estimated_max(s):
    """Epley estimate for short, hard sets with a known external weight."""
    reps = s.get("reps")
    if (
        s.get("warmup")
        or s.get("bodyweight")
        or not s.get("weight")
        or not reps
        or not 2 <= reps <= 10
    ):
        return None
    rpe, rir = s.get("rpe"), s.get("rir")
    if (rpe is not None and rpe >= 9) or (rir is not None and rir <= 1):
        return round(s["weight"] * (1 + reps / 30), 2)


def records(sessions):
    """Actual best sets and estimates are separate, including their provenance."""
    best = {}
    for session in sessions:
        for s in session["laps"]:
            if (
                s["kind"] != "set"
                or s["type"] != "active"
                or not s.get("exercise")
                or not s.get("reps")
            ):
                continue
            key = exercise_key(s["exercise"]).capitalize()
            results = best.setdefault(key, {})
            for unit, value in (
                ("kg", s.get("weight")),
                ("bodyReps", s["reps"] if s.get("bodyweight") else None),
                ("estimated", estimated_max(s)),
            ):
                if value and value > results.get(unit, {}).get("value", 0):
                    results[unit] = {
                        "day": session["start"][:10],
                        "id": session["id"],
                        "value": value,
                        "reps": s["reps"],
                        "weight": s.get("weight"),
                    }
    return best
