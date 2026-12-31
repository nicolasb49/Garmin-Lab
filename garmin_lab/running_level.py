"""Running pace converted to one heart rate, so that easy and hard runs compare.

On level ground, speed rises about in proportion to heart rate above resting. Every
steady five-minute block is moved along that line to a common heart rate. The choice
of that heart rate changes the paces but never the percentage between two runs. The
line itself is an estimate, so a verdict also needs similar efforts on both sides.
"""

from datetime import date
from statistics import mean, median

from .comparison import selected_sessions, streams, terrain
from .efficiency import steady_blocks
from .moments import DAY, latest_return
from .progress import highlight
from .review import DEFAULT_WEEKS, periods
from .trends import daily_trend, performance

RESTING = 50  # Only stands in while no night has a resting heart rate.
REACH = 20  # bpm. Further away the conversion would outweigh the measurement.
APART = 10  # bpm between two sets of runs. Beyond it the estimate would decide.


def steady_runs(conn, start, end):
    """Outdoor runs only. A treadmill pace depends on its calibration."""
    for s in selected_sessions(conn, "running", start, end):
        if s.get("unlocatedPause") or terrain(s) == "Indoor":
            continue
        blocks = [
            b for f in streams(s["samples"]) for b in steady_blocks(f, True, False)
        ]
        if blocks:
            yield s["id"], s["start"], blocks


def converted(runs, resting, since=""):
    """The usual heart rate since a date, rounded to ten, and every run's pace at it."""
    runs = list(runs)
    usual = [b["hr"] for _, start, blocks in runs if start >= since for b in blocks]
    if not usual:
        return None, []
    bpm = 10 * round(median(usual) / 10)
    if bpm - resting <= REACH:
        return None, []
    rows = []
    for sid, start, blocks in runs:
        near = [b for b in blocks if abs(b["hr"] - bpm) <= REACH]
        if near:
            speeds = [b["output"] * (bpm - resting) / (b["hr"] - resting) for b in near]
            rows.append(
                {
                    "id": sid,
                    "start": start,
                    "day": start[:10],
                    "value": 1000 / median(speeds),
                    "pace": 1000 / mean(b["output"] for b in near),
                    "hr": mean(b["hr"] for b in near),
                    "minutes": 5 * len(near),
                }
            )
    return bpm, rows


def compared(earlier, recent, bpm):
    """The change between two sets of runs. None when their efforts were too different."""
    split = recent[0]["day"] if recent else "9999"
    group = {
        "event": f"{bpm} bpm",
        "condition": "All steady runs",
        "apart": None,
        **daily_trend(earlier + recent, "efficiency", "pace", split),
    }
    if group["delta"] is not None:
        pulse = [round(median(r["hr"] for r in side)) for side in (earlier, recent)]
        if abs(pulse[0] - pulse[1]) > APART:
            group |= dict.fromkeys(("delta", "percent", "earlierRange", "recentRange"))
            group |= {"apart": pulse, "status": "insufficient"}
    return group


def running_level(conn, days, end):
    """The latest six weeks against the six before, or against the six before a break."""
    previous, split = periods(end, DEFAULT_WEEKS)
    # A return today already ends the comparison of the weeks before it.
    _, match = latest_return(conn, days, previous, end + DAY, "running")
    last = returned = pause = None
    if match:
        _, last, returned, gap, _ = match
        pause = {"last": str(last), "day": str(returned), "gap": gap}
    # Right after a break, the weeks before it are the only fair comparison.
    back = bool(match and returned >= split)
    before_break = last - (split - previous) + DAY if match else previous
    start, at = (before_break, returned) if back else (previous, split)
    nights = [d["resting"] for d in days if d.get("resting")]
    bpm, rows = converted(
        steady_runs(conn, before_break, end),
        mean(nights) if nights else RESTING,
        str(start),
    )
    if not rows:
        return None

    def between(first, final):
        return [r for r in rows if str(first) <= r["day"] <= str(final)]

    recent = between(at, end)
    group = compared(between(start, at - DAY), recent, bpm)
    status = performance(group)
    since = goal = None
    if back:
        if recent:
            dates = sorted({r["day"] for r in recent})
            half = date.fromisoformat(dates[len(dates) // 2])
            since = performance(
                compared(between(at, half - DAY), between(half, end), bpm)
            )
    elif match:
        # Weeks later, the level before the break remains the one to return to.
        old = compared(between(before_break, last), recent, bpm)
        if old["delta"] is not None:
            goal = {"value": old["previous"], "days": old["before"]}
    return {
        "bpm": bpm,
        # Slower than before a break is a stage of the way back, not a setback.
        "status": "rebuilding" if back and status == "lower" else status,
        "since": since,
        "back": back,
        "pause": pause,
        "beforeBreak": goal,
        # Median heart rates before and after, when they rule out a verdict.
        "apart": group["apart"],
        "highlight": highlight([group]),
        "windows": [
            {"from": str(a), "to": str(b), "range": group.get(key)}
            for a, b, key in (
                (start, last if back else at - DAY, "earlierRange"),
                (at, max(at, end), "recentRange"),
            )
        ],
        "runs": rows,
    }
