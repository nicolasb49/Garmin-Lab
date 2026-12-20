"""Reconstruct cycling power estimates in ride order from the original sample streams."""

from collections import deque
from datetime import date, timedelta
from re import fullmatch

from .comparison import best_power, selected_sessions, streams

WINDOW_DAYS = 90


def effort(ride):
    """Use one uninterrupted effort. Only a labelled Zwift ramp may use a minute."""
    if ride.get("unlocatedPause"):
        return {}
    name = " ".join(ride["name"].casefold().split())
    ramp = fullmatch(r"zwift *[-–—:] *(ftp )?ramp test( lite)?", name)
    seconds = 60 if ramp else 1200
    best = max(
        (
            point
            for fragment in streams(ride["samples"])
            if (point := best_power(fragment, seconds)) is not None
        ),
        key=lambda point: point["value"],
        default=None,
    )
    if best is None:
        return {}
    if ramp:
        return {
            "rampFtp": best["value"] * 0.75,
            "rampPower": best["value"],
            "rampOffset": best["offset"],
        }
    return {"power20": best["value"], "power20Offset": best["offset"]}


def ftp_estimates(conn, through):
    """Return today's reference and the evidence available as of each logged ride.

    A trailing maximum avoids averaging recovery rides into hard efforts. When
    the peak ages out the next highest eligible effort can take its place.
    """
    peaks = deque()
    rides = {}

    def reference(day):
        first = day - timedelta(days=WINDOW_DAYS - 1)
        while peaks and peaks[0][0] < first:
            peaks.popleft()
        if not peaks:
            return {}
        _, source_id, watts = peaks[0]
        return {"ftpEstimate": watts * 0.95, "ftpSourceId": source_id}

    for ride in selected_sessions(conn, "cycling", date.min, through):
        day = date.fromisoformat(ride["start"][:10])
        measurement = effort(ride)
        if watts := measurement.get("power20"):
            while peaks and peaks[-1][2] <= watts:
                peaks.pop()
            peaks.append((day, ride["id"], watts))
        rides[ride["id"]] = {**measurement, **reference(day)}

    return {"windowDays": WINDOW_DAYS, **reference(through)}, rides
