"""Pace or power at the same heart rate, so that a harder session is not better form.

Running and cycling: speed on level ground and watts rise about in proportion to heart
rate above resting. Every steady five-minute block moves along that line to a common
heart rate. The choice of that heart rate changes the values but never the percentage
between two sessions. The line is an estimate, so both sides need similar efforts.

Swimming has no such line. Heart rate lags behind a short set and falls in each rest, so
sets are never converted. Only sets of one distance and pool at a similar heart rate count.
"""

import json
import zlib
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import date
from itertools import pairwise
from statistics import fmean, mean, median

from .comparison import selected_sessions, streams, swim_efforts, terrain
from .efficiency import steady_blocks
from .moments import DAY, latest_return
from .progress import highlight
from .review import DEFAULT_WEEKS, periods
from .swimming import active_blocks, miscounted, usual_lengths
from .trends import daily_trend, paused, performance

UNITS = {"running": "pace", "cycling": "watts", "swimming": "swim"}
REACH = 20  # bpm. Further away the conversion would outweigh the measurement.
SWIM_REACH = 10  # bpm. Sets are compared as recorded, so they must be closer.
SWIM_MINIMUM = 50  # metres. Heart rate cannot follow a shorter set.
SWIM_DAYS = 5  # per side, as for every swimming pace
APART = 10  # bpm between two sets of sessions. Beyond it the estimate would decide.


def steady_sessions(conn, sport, start, end):
    """A treadmill pace depends on its calibration, and indoor watts on the trainer."""
    for s in selected_sessions(conn, sport, start, end):
        indoor = terrain(s) == "Indoor"
        if s.get("unlocatedPause") or (indoor and sport == "running"):
            continue
        blocks = [
            b
            for f in streams(s["samples"])
            for b in steady_blocks(f, sport == "running", False)
        ]
        if blocks:
            yield {"indoor": indoor}, s["id"], s["start"], blocks


def pulse(times, beats, start, stop):
    """Mean heart rate of one set. None when more than ten seconds lack a reading."""
    inside = slice(bisect_left(times, start), bisect_right(times, stop))
    edges = [start, *times[inside], stop]
    if len(edges) < 3 or any(b - a > 10 for a, b in pairwise(edges)):
        return None
    # A reading holds until the next one, and the first also covers the start.
    holds = [b - a for a, b in pairwise([start, *edges[2:]])]
    return fmean(beats[inside], holds)


def swim_sessions(conn, start, end):
    """Freestyle sets of one distance per swim, with the heart rate during each set."""
    sessions = list(selected_sessions(conn, "swimming", start, end))
    usual = usual_lengths(sessions)
    for s in sessions:
        lengths = {block[0].get("t"): block for block in active_blocks(s["laps"])}
        sets = [
            p
            for *_, p in swim_efforts(s, details=True)
            if p["stroke"] == "freestyle"
            and p["distance"] >= SWIM_MINIMUM
            and not miscounted(lengths[p["offset"]], s["poolLength"], usual)
        ]
        if not sets:
            continue
        blob = conn.execute(
            "SELECT series FROM sessions WHERE id=?", (s["id"],)
        ).fetchone()["series"]
        samples = [
            (p["t"], p["hr"])
            for p in (json.loads(zlib.decompress(blob)) if blob else [])
            if 30 <= (p.get("hr") or 0) <= 240
        ]
        times, beats = [t for t, _ in samples], [hr for _, hr in samples]
        groups = defaultdict(list)
        for p in sets:
            hr = pulse(times, beats, p["offset"], p["offset"] + p["duration"])
            if hr is not None:
                groups[p["distance"]].append({"output": 100 / p["value"], "hr": hr})
        for distance, blocks in groups.items():
            match = {"distance": distance, "pool": s["poolLength"]}
            yield match, s["id"], s["start"], blocks


def shown(output, sport):
    """Metres per second as time per kilometre or 100 m. Watts stay watts."""
    return output if sport == "cycling" else (100, 1000)[sport == "running"] / output


def usual_rate(sport, sessions, since, at):
    """The usual heart rate in steps of ten.

    Swims are not converted, so they take the closest one with enough days on both sides.
    Easier ranges would leave only the freshest sets of a harder period.
    """
    chosen = [(start, b["hr"]) for _, start, blocks in sessions for b in blocks]
    chosen = [(start, hr) for start, hr in chosen if start >= since]
    if not chosen:
        return None
    usual = median(hr for _, hr in chosen)
    middle = 10 * round(usual / 10)
    if sport != "swimming":
        return middle

    def suited(bpm):
        days = [set(), set()]
        for start, hr in chosen:
            if abs(hr - bpm) <= SWIM_REACH:
                days[start >= at].add(start[:10])
        thinner = min(map(len, days))
        total = 0 if thinner >= SWIM_DAYS else sum(map(len, days))
        return min(thinner, SWIM_DAYS), total, -abs(bpm - usual)

    return max(range(middle - 50, middle + 60, 10), key=suited)


def readings(sport, sessions, resting=None, since="", at="9999"):
    """The common heart rate and every session's value at it."""
    bpm = usual_rate(sport, sessions, since, at)
    swim = sport == "swimming"
    if bpm is None or (not swim and bpm - resting <= REACH):
        return None, []
    rows = []
    for sid, start, blocks in sessions:
        near = [
            b for b in blocks if abs(b["hr"] - bpm) <= (SWIM_REACH if swim else REACH)
        ]
        if near:
            outputs = [
                b["output"] * (1 if swim else (bpm - resting) / (b["hr"] - resting))
                for b in near
            ]
            rows.append(
                {
                    "id": sid,
                    "start": start,
                    "day": start[:10],
                    "value": shown(median(outputs), sport),
                    "recorded": shown(mean(b["output"] for b in near), sport),
                    "hr": mean(b["hr"] for b in near),
                    # Steady blocks of five minutes, or sets of a swim.
                    "count": len(near),
                }
            )
    return bpm, rows


def between(rows, first, final):
    return [r for r in rows if str(first) <= r["day"] <= str(final)]


def usual_pulse(rows):
    """Every date counts once, as it does for pace and power."""
    dates = defaultdict(list)
    for r in rows:
        dates[r["day"]].append(r["hr"])
    return round(median(map(median, dates.values())))


def compared(sport, earlier, recent, bpm):
    """The change between two periods. None when their efforts were too different."""
    split = recent[0]["day"] if recent else "9999"
    group = {
        "event": f"{bpm} bpm",
        "condition": "Same heart rate",
        "apart": None,
        **daily_trend(earlier + recent, "efficiency", UNITS[sport], split),
    }
    if group["delta"] is not None:
        usual = [usual_pulse(earlier), usual_pulse(recent)]
        if abs(usual[0] - usual[1]) > APART:
            group |= dict.fromkeys(("delta", "percent", "earlierRange", "recentRange"))
            group |= {"apart": usual, "status": "insufficient"}
    return group


def best_compared(sport, sessions, resting, start, at, end):
    """One kind of session: a possible verdict first, then days on the thinner side."""
    kinds = defaultdict(list)
    for match, *session in sessions:
        kinds[tuple(match.items())].append(session)
    found = []
    for match, kind in kinds.items():
        bpm, rows = readings(sport, kind, resting, str(start), str(at))
        if rows:
            group = compared(
                sport, between(rows, start, at - DAY), between(rows, at, end), bpm
            )
            found.append((dict(match), bpm, rows, group))

    def rank(kind):
        sides = kind[-1]["before"], kind[-1]["after"]
        return kind[-1]["delta"] is not None, min(sides), sum(sides)

    return max(found, key=rank, default=None)


def same_effort(conn, days, sport, end):
    """The latest six weeks against the six before, or against the six before a break."""
    previous, split = periods(end, DEFAULT_WEEKS)
    today = end + DAY
    nights = [d["resting"] for d in days if d.get("resting")]
    if not nights and sport != "swimming":
        return None  # Nothing to convert with, and a guess could decide the verdict.
    last = conn.execute(
        "SELECT substr(max(start),1,10) FROM training_sessions WHERE sport=? AND start<?",
        (sport, str(today + DAY)),
    ).fetchone()[0]
    if not last:
        return None
    last = date.fromisoformat(last)
    returned = pause = None
    idle = paused(str(last), today)
    if idle:
        # The weeks before stay visible as the level to return to.
        pause = {"last": str(last), "day": None, "gap": (end - last).days}
    else:
        # A return today already ends the comparison of the weeks before it.
        _, match = latest_return(conn, days, previous, today, sport)
        if match:
            _, last, returned, gap, _ = match
            pause = {"last": str(last), "day": str(returned), "gap": gap}
    # Right after a break, the weeks before it are the only fair comparison.
    back = bool(returned and returned >= split)
    before_break = last - (split - previous) + DAY if pause else previous
    start, at = previous, split
    if idle or back:
        start, at = before_break, returned or last + DAY
    sessions = (
        swim_sessions(conn, before_break, end)
        if sport == "swimming"
        else steady_sessions(conn, sport, before_break, end)
    )
    resting = mean(nights) if nights else None
    best = best_compared(sport, sessions, resting, start, at, end)
    if not best:
        return None
    match, bpm, rows, group = best
    recent = between(rows, at, end)
    status = performance(group)
    since = goal = None
    if back:
        if recent:
            dates = sorted({r["day"] for r in recent})
            half = date.fromisoformat(dates[len(dates) // 2])
            since = performance(
                compared(
                    sport, between(rows, at, half - DAY), between(rows, half, end), bpm
                )
            )
    elif returned:
        # Weeks later, the level before the break remains the one to return to.
        old = compared(sport, between(rows, before_break, last), recent, bpm)
        if old["delta"] is not None:
            goal = {"value": old["previous"], "days": old["before"]}
    return {
        "sport": sport,
        "bpm": bpm,
        # Swims are compared as recorded, within this many beats of the usual one.
        "reach": SWIM_REACH if sport == "swimming" else None,
        "match": match,
        # Below the level from before a break is a stage of the way back, no setback.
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
                (start, last if idle or back else at - DAY, "earlierRange"),
                (at, max(at, end), "recentRange"),
            )
        ],
        "sessions": rows,
    }
