"""Running pace converted to one heart rate, so that easy and hard runs compare.

On level ground, speed rises about in proportion to heart rate above resting. Every
steady five-minute block is moved along that line to a common heart rate. The choice
of that heart rate changes the paces but never the percentage between two runs.
"""

from statistics import mean, median

from .comparison import selected_sessions, streams, terrain
from .efficiency import steady_blocks
from .moments import DAY, latest_return
from .progress import highlight
from .review import DEFAULT_WEEKS, periods
from .trends import daily_trend, performance

RESTING = 50  # Only stands in while no night has a resting heart rate.
REACH = 20  # bpm. Further away the conversion would outweigh the measurement.


def steady_runs(conn, start, end):
    """Outdoor runs only. A treadmill pace depends on its calibration."""
    for s in selected_sessions(conn, "running", start, end):
        if s.get("unlocatedPause") or terrain(s) == "Indoor":
            continue
        blocks = [
            b for f in streams(s["samples"]) for b in steady_blocks(f, True, False)
        ]
        if blocks:
            yield s["id"], s["start"][:10], blocks


def converted(runs, resting):
    """The usual heart rate, rounded to ten, and the pace of every run at it."""
    runs = list(runs)
    if not runs:
        return None, []
    bpm = 10 * round(median(b["hr"] for _, _, blocks in runs for b in blocks) / 10)
    if bpm - resting <= REACH:
        return None, []
    rows = []
    for sid, day, blocks in runs:
        near = [b for b in blocks if abs(b["hr"] - bpm) <= REACH]
        if near:
            speeds = [b["output"] * (bpm - resting) / (b["hr"] - resting) for b in near]
            rows.append(
                {
                    "id": sid,
                    "day": day,
                    "value": 1000 / median(speeds),
                    "pace": 1000 / mean(b["output"] for b in near),
                    "hr": mean(b["hr"] for b in near),
                    "minutes": 5 * len(near),
                }
            )
    return bpm, rows


def running_level(conn, days, end):
    """The latest six weeks against the six before, or against the six before a break."""
    previous, split = periods(end, DEFAULT_WEEKS)
    _, match = latest_return(conn, days, previous, end, "running")
    last = returned = pause = None
    if match:
        _, last, returned, gap, _ = match
        pause = {"last": str(last), "day": str(returned), "gap": gap}
    # Right after a break, the weeks before it are the only fair comparison.
    back = bool(match and returned >= split)
    before_break = last - (split - previous) + DAY if match else previous
    nights = [d["resting"] for d in days if d.get("resting")]
    bpm, rows = converted(
        steady_runs(conn, before_break, end), mean(nights) if nights else RESTING
    )
    if not rows:
        return None

    def trend(start, at, stop=end):
        chosen = [r for r in rows if str(start) <= r["day"] <= str(stop)]
        return {
            "event": f"{bpm} bpm",
            "condition": "All steady runs",
            **daily_trend(chosen, "efficiency", "pace", str(at)),
        }

    start, at = (before_break, returned) if back else (previous, split)
    group = trend(start, at)
    status = performance(group)
    since = goal = None
    if back:
        dates = sorted({r["day"] for r in rows if r["day"] >= str(returned)})
        if dates:
            since = performance(trend(returned, dates[len(dates) // 2]))
    elif match:
        # Weeks later, the level before the break remains the one to return to.
        old = trend(before_break, returned, last)
        if old["before"] >= old["window"]:
            goal = {"value": old["previous"], "days": old["before"]}
    return {
        "bpm": bpm,
        # Slower than before a break is a stage of the way back, not a setback.
        "status": "rebuilding" if back and status == "lower" else status,
        "since": since,
        "back": back,
        "pause": pause,
        "beforeBreak": goal,
        "highlight": highlight([group]),
        "windows": [
            {"from": str(a), "to": str(b), "range": group.get(key)}
            for a, b, key in (
                (start, last if back else at - DAY, "earlierRange"),
                (at, end, "recentRange"),
            )
        ],
        "runs": rows,
    }
