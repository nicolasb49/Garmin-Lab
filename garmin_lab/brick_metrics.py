"""Descriptive bike-to-run comparisons. Every benchmark is as of the brick date."""

from collections import defaultdict
from datetime import date
from statistics import median

import numpy as np

from . import comparison, cycling
from .efficiency import steady_blocks

LOOKBACK = 84
MIN_DAYS = 3


def opening_splits(samples):
    """Time the first ten full km from the start, stopping at the first uncertain interval."""
    results = []
    last_t = last_d = boundary = 0
    for p in samples:
        t, d = p["t"], p.get("distance")
        if d is None or t < last_t or t - last_t > 10 or d < last_d:
            break
        if d - last_d > 12 * (t - last_t) + (15 if t == 0 else 0):
            break
        target = 1000 * (len(results) + 1)
        if d >= target:
            finish = last_t + (target - last_d) * (t - last_t) / (d - last_d)
            results.append(finish - boundary)
            boundary = finish
        if len(results) == 10 or p.get("pauseAfter"):
            break
        last_t, last_d = t, d
    return results


def run_profile(session):
    grade = comparison.terrain(session)
    temp = session.get("temperature")
    speed_at_hr, hr_at_speed = defaultdict(list), defaultdict(list)
    splits = []
    if not session.get("unlocatedPause"):
        splits = opening_splits(session["samples"])
        for fragment in comparison.streams(session["samples"]):
            for point in steady_blocks(fragment, True, grade == "Indoor"):
                bpm, pace = point["hr"], 1000 / point["output"]
                speed_at_hr[int(bpm // 5) * 5].append(pace)
                hr_at_speed[int(pace // 10) * 10].append(bpm)
    return {
        "id": session["id"],
        "day": date.fromisoformat(session["start"][:10]),
        "terrain": grade,
        "type": comparison.context(session),
        "temp": int(temp // 10) * 10 if temp is not None else None,
        "pace": {band: median(v) for band, v in speed_at_hr.items()},
        "pulse": {band: median(v) for band, v in hr_at_speed.items()},
        "splits": splits,
    }


def measured_power(ride):
    """Average over measured timer intervals, including zero watts."""
    if not ride.get("duration") or ride.get("unlocatedPause"):
        return None
    work = seconds = 0
    for fragment in comparison.streams(ride["samples"]):
        dt = np.diff(fragment["t"])
        watts = fragment["power"][:-1]
        valid = np.isfinite(watts) & (watts >= 0)
        work += float(watts[valid] @ dt[valid])
        seconds += float(dt[valid].sum())
    if seconds >= 0.9 * ride["duration"] and seconds <= ride["duration"] + 2:
        return work / seconds
    return None


def ride_profiles(conn, by_id):
    peaks = []
    rides = {}
    for ride in comparison.selected_sessions(conn, "cycling", date.min, date.today()):
        leg = by_id[ride["id"]]
        peaks = [
            (p, watts)
            for p, watts in peaks
            if (leg.start.date() - p.start.date()).days < cycling.WINDOW_DAYS
        ]
        # Never let a hard brick ride set its own FTP. A same-day effort must
        # have a known finish before the start of this ride.
        source, best = max(
            (
                (p, w)
                for p, w in peaks
                if p.end <= leg.start
                and (p.known_end or p.start.date() < leg.start.date())
            ),
            key=lambda row: row[1],
            default=(None, None),
        )
        ftp = 0.95 * best if best else None
        avg = measured_power(ride)
        rides[leg.id] = {
            "power": avg,
            "ftp": ftp,
            "source": source.id if source else None,
            "intensity": 100 * avg / ftp if avg is not None and ftp else None,
        }
        if current := cycling.effort(ride).get("power20"):
            peaks.append((leg, current))
    return rides


def compared(value, observations):
    """Weight each standalone date once, retaining the contributing session ids."""
    days = defaultdict(list)
    ids = []
    for run, reading in observations:
        days[run["day"]].append(reading)
        ids.append(run["id"])
    baseline = (
        median(median(v) for v in days.values()) if len(days) >= MIN_DAYS else None
    )
    return {
        "value": value,
        "baseline": baseline,
        "days": len(days),
        "ids": ids,
        "difference": value - baseline if baseline is not None else None,
    }


def match_run(run, controls, temperature):
    same = [
        c
        for c in controls
        if 0 < (run["day"] - c["day"]).days <= LOOKBACK
        and c["type"] == run["type"]
        and c["terrain"] == run["terrain"]
        and (not temperature or (run["temp"] is not None and c["temp"] == run["temp"]))
    ]

    def by_band(key):
        # Choose on coverage alone. Ties use the lowest band.
        options = []
        for band, value in sorted(run[key].items()):
            ref = compared(value, ((c, c[key][band]) for c in same if band in c[key]))
            options.append({**ref, "band": band})
        return max(options, key=lambda row: row["days"], default=None)

    pace = by_band("pace")
    reason = None
    if not pace:
        reason = "No eligible steady five-minute block after minute ten."
    elif temperature and run["temp"] is None:
        reason = "No temperature for this run."
    elif not same:
        reason = "No standalone run under these conditions in the preceding 12 weeks."
    elif pace["days"] < MIN_DAYS:
        reason = "Fewer than three standalone dates in the same heart rate band."
    return {
        "condition": run["type"] + " · " + run["terrain"],
        "temp": run["temp"],
        "reason": reason,
        "pace": pace,
        "pulse": by_band("pulse"),
        "splits": [
            compared(v, ((c, c["splits"][i]) for c in same if i < len(c["splits"])))
            for i, v in enumerate(run["splits"])
        ],
    }


def analyse(conn, events, pairs, options, standalone, temperature):
    by_id = {leg.id: leg for leg in events}
    rides = ride_profiles(conn, by_id)
    runs = {
        r["id"]: run_profile(r)
        for r in comparison.selected_sessions(conn, "running", date.min, date.today())
    }
    controls = [r for key, r in runs.items() if key in standalone]
    results = []
    for p in pairs:
        row = {**p, **rides[p["ride"]]}
        if p["status"] in ("automatic", "multisport", "confirmed"):
            row.update(match_run(runs[p["run"]], controls, temperature))
        results.append(row)
    return {
        "pairs": results[::-1],
        "options": options[::-1],
        "coverage": {
            "rides": len(rides),
            "runs": len(runs),
            "power": sum(r["power"] is not None for r in rides.values()),
            "intensity": sum(r["intensity"] is not None for r in rides.values()),
            "standalone": len(controls),
            "steady": sum(bool(r["pace"]) for r in controls),
        },
        "standalone": [
            {
                "id": c["id"],
                "first": c["splits"][0] if c["splits"] else None,
                "bands": sorted(c["pace"]),
                "condition": c["type"] + " · " + c["terrain"],
            }
            for c in reversed(controls)
        ],
    }
