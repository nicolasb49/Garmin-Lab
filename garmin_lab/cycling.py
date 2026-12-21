"""Reconstruct cycling power estimates in ride order from the original sample streams."""

from collections import deque
from datetime import date, timedelta

from .comparison import best_power, selected_sessions, streams

WINDOW_DAYS = 90


def effort(ride):
    """Only time-weighted watts over a continuous 20-minute interval qualify."""
    if ride.get("unlocatedPause"):
        return {}
    best = max(
        (
            point
            for fragment in streams(ride["samples"])
            if (point := best_power(fragment, 1200)) is not None
        ),
        key=lambda point: point["value"],
        default=None,
    )
    if best is None:
        return {}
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
        if ride.get("power") is None and not any(
            sample.get("power") is not None for sample in ride["samples"]
        ):
            rides[ride["id"]] = {"noPower": True}
            continue
        measurement = effort(ride)
        if watts := measurement.get("power20"):
            while peaks and peaks[-1][2] <= watts:
                peaks.pop()
            peaks.append((day, ride["id"], watts))
        rides[ride["id"]] = {**measurement, **reference(day)}

    return {"windowDays": WINDOW_DAYS, **reference(through)}, rides
