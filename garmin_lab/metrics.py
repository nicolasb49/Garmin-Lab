"""Compute active heart rate exposure and sport-specific measures in SI units."""

import numpy as np
import pandas as pd

from .swimming import swim_metrics


def active_integral(times, events, start, end):
    """Integral of timer-active time at arbitrary timestamps; exact pause overlap."""
    times = np.asarray(times)
    changes = []
    for e in events:
        if e.get("event") == "timer" and e.get("event_type") in (
            "start",
            "stop",
            "stop_all",
            "stop_disable",
            "stop_disable_all",
        ):
            changes.append(
                (pd.Timestamp(e["timestamp"]).timestamp(), e["event_type"] == "start")
            )
    changes.sort(key=lambda x: x[0])
    intervals = []
    active = not changes or changes[0][1] is False
    last = start
    for t, state in changes:
        t = max(start, min(end, t))
        if active and t > last:
            intervals.append((last, t))
        active, last = state, t
    if active and end > last:
        intervals.append((last, end))
    out = np.zeros(len(times))
    for lo, hi in intervals:
        out += np.clip(times - lo, 0, hi - lo)
    return out, bool(changes)


def exposure(points, events, start, end, *, mark_pauses=False):
    if not points:
        return {}, 0
    secs = np.array([p["t"] + start for p in points])
    until = np.minimum(np.r_[secs[1:], end], end)
    gaps = until - secs
    before, _ = active_integral(secs, events, start, end)
    after, _ = active_integral(until, events, start, end)
    if mark_pauses:
        for i in np.flatnonzero(after - before < gaps - 0.001):
            points[i]["pauseAfter"] = True
    weights = np.where((gaps > 0) & (gaps <= 10), np.maximum(after - before, 0), 0)
    hr = np.array([p.get("hr", 0) for p in points], dtype=int)
    hist = np.bincount(hr, weights=weights)
    return {str(k): round(v, 3) for k, v in enumerate(hist) if v and k}, int(
        sum(gaps > 10)
    )


def calculate(sport, duration, distance, stats, histogram, profile):
    data = dict(stats)
    if sport == "swimming":
        swim_metrics(data, distance, profile.get("css"))
    elif duration and distance:
        if sport == "cycling":
            data["kph"] = distance / duration * 3.6
        elif sport == "running":
            data["pace"] = 1000 * duration / distance
    if sport == "cycling" and data.get("power") is not None:
        reference = profile.get("ftp") or data.get("ftpEstimate")
        if reference:
            data["ftpPct"] = 100 * data["power"] / reference
            data["ftpReference"] = reference
            data["ftpManual"] = bool(profile.get("ftp"))
    if histogram:
        data["hrSeconds"] = sum(histogram.values())
    if histogram and profile.get("zones"):
        # Five lower bounds. Below Z1 counts as observed time, but adds no load.
        idx = np.searchsorted(
            profile["zones"], np.asarray(list(histogram), dtype=int), side="right"
        )
        seconds = np.bincount(idx, weights=list(histogram.values()), minlength=6)
        data["zones"] = seconds.tolist()
        data["load"] = float(seconds @ np.arange(6) / 60)
    return data


def weekly(sessions, days, sport, weeks, today):
    """Monday weeks. Nulls preserve missing sensor coverage."""
    monday = pd.Timestamp(today) - pd.Timedelta(days=today.weekday())
    first = monday - pd.Timedelta(weeks=weeks - 1)
    results = []
    for start in pd.date_range(first, monday, freq="7D"):
        a, b = (
            start.date().isoformat(),
            (start + pd.Timedelta(days=7)).date().isoformat(),
        )
        group = [
            s for s in sessions if a <= s["start"][:10] < b and s["sport"] == sport
        ]
        health = [d for d in days if a <= d["day"] < b]

        def total(key, group=group):
            values = [s[key] for s in group if s.get(key) is not None]
            return sum(values) if values else None

        def avg(key, health=health):
            values = [d[key] for d in health if d.get(key) is not None]
            return float(np.mean(values)) if values else None

        def weighted(key, group=group):
            values = [
                (s[key], s["duration"])
                for s in group
                if s.get(key) is not None and s["duration"]
            ]
            return (
                float(
                    np.average([v for v, _ in values], weights=[w for _, w in values])
                )
                if values
                else None
            )

        time_key = "activeTime" if sport == "swimming" else "duration"
        pairs = [s for s in group if s.get("distance") and s.get(time_key)]
        speed = (
            sum(s["distance"] for s in pairs) / sum(s[time_key] for s in pairs)
            if pairs
            else None
        )
        results.append(
            {
                "day": a,
                "duration": total("duration"),
                "activeTime": total("activeTime"),
                "elapsedTime": total("elapsedTime"),
                "restTime": total("restTime"),
                "swimSpeed": speed if sport == "swimming" else None,
                "distance": total("distance"),
                "count": len(group),
                "load": total("load"),
                "garminLoad": total("garminLoad"),
                "hr": weighted("hr"),
                "power": weighted("power"),
                "pace": (100 if sport == "swimming" else 1000) / speed
                if speed and sport in ("running", "swimming")
                else None,
                "kph": speed * 3.6 if speed and sport == "cycling" else None,
                "reps": total("reps"),
                "sets": total("sets"),
                "volume": total("volume"),
                "sleep": avg("sleep"),
                "hrv": avg("hrv"),
                "resting": avg("resting"),
                "vo2": avg("bikeVo2" if sport == "cycling" else "vo2")
                if sport in ("cycling", "running")
                else None,
            }
        )
    return results
