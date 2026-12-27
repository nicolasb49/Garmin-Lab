"""Local CSS selections. Garmin recordings and journal entries remain independent."""

from collections import defaultdict
from datetime import date, timedelta
from math import isfinite
from statistics import median

from . import db
from .comparison import selected_sessions
from .swimming import continuous_sets

WINDOW = 42
MIN_REST = 120


def candidates(session):
    """Only recorded, rested freestyle sets. Ignore overlapping Garmin lap records."""
    pool = session.get("poolLength")
    if (
        session.get("swimSource") != "lengths"
        or session.get("lengthMismatch")
        or not pool
        or pool <= 0
        or not isfinite(pool)
    ):
        return
    for i, lap, previous in continuous_sets(session["laps"], freestyle_pool=pool):
        distance = lap.get("distance")
        seconds = lap.get("duration")
        if (
            lap.get("stroke") != "freestyle"
            or distance not in (200, 400)
            or lap["t"] in session.get("skipSwimPace", ())
            or not 30 <= seconds * 100 / distance <= 300
        ):
            continue
        if previous:
            rest = previous.get("followingRest") or 0
            if (
                rest < MIN_REST
                or abs(lap["t"] - previous["t"] - previous["duration"] - rest) > 2
            ):
                continue
        yield {
            "id": session["id"],
            "day": session["start"][:10],
            "set": i + 1,
            "offset": lap["t"],
            "pool": pool,
            "distance": distance,
            "seconds": seconds,
        }


def options(conn, today, first=date.min):
    return [
        p
        for session in selected_sessions(conn, "swimming", first, today)
        for p in candidates(session)
    ]


def pace(long, short):
    # The shorter effort must be faster per 100 m. Reject discordant pairs.
    if short > 0 and 1 < (long / 4) / (short / 2) <= 1.15:
        return (long - short) / 2


def test_pace(long, short):
    if (
        long["id"] == short["id"]
        and long["distance"] == 400
        and short["distance"] == 200
        and long["pool"] == short["pool"]
        and short["offset"] - long["offset"] - long["seconds"] >= MIN_REST - 2
    ):
        return pace(long["seconds"], short["seconds"])


def estimate(efforts, today):
    """Use one daily median per distance within a single pool length."""
    pools = defaultdict(list)
    for p in efforts:
        if 0 <= (today - date.fromisoformat(p["day"])).days < WINDOW:
            pools[p["pool"]].append(p)
    results = []
    for group in pools.values():
        times = {}
        for metres in (200, 400):
            days = defaultdict(list)
            for p in group:
                if p["distance"] == metres:
                    days[p["day"]].append(p["seconds"])
            values = [median(v) for v in days.values()]
            if len(values) >= 2 and max(values) <= min(values) * 1.05:
                times[metres] = median(values)
        if len(times) == 2 and (value := pace(times[400], times[200])):
            expires = min(date.fromisoformat(p["day"]) for p in group) + timedelta(
                days=WINDOW
            )
            results.append(
                {
                    "source": "estimated",
                    "quality": "Repeated hard efforts",
                    "pace": value,
                    "efforts": group,
                    "expires": str(expires),
                }
            )
    # Resolve multiple qualifying pools by recency, never by faster pace.
    return max(results, key=lambda r: max(p["day"] for p in r["efforts"]), default=None)


def reference(conn, state, today):
    if state.get("manual") is not None:
        return {
            "source": "manual",
            "quality": "User supplied",
            "pace": state["manual"],
            "efforts": [],
        }
    test = state.get("test", [])
    hard = state.get("hard", [])
    if hard or test:
        first = min(date.fromisoformat(p["day"]) for p in test + hard)
        available = options(conn, today, first)
        if test and all(p in available for p in test):
            return {
                "source": "tested",
                "quality": "Confirmed maximal test",
                "pace": test_pace(*test),
                "efforts": test,
            }
        result = estimate([p for p in hard if p in available], today)
        if result:
            return result
    return {
        "source": "insufficient",
        "quality": "Insufficient data",
        "pace": None,
        "efforts": [],
    }


def history(conn, today, *, save=False):
    """Keep immutable snapshots when the active evidence changes, including expiry."""
    state = db.get(conn, "css_selections", {})
    entries = db.get(conn, "css_history", [])
    current = reference(conn, state, today)
    if not entries or any(entries[-1].get(k) != v for k, v in current.items()):
        entries.append({**current, "day": str(today), "calculatedAt": db.now()})
        if save and (len(entries) > 1 or current["pace"] is not None):
            db.put(conn, "css_history", entries)
    return entries


def for_day(entries, day):
    """A later test or override cannot change an earlier swim's reference."""
    for item in reversed(entries):
        if item["day"] <= day:
            if "expires" not in item or day < item["expires"]:
                return item["pace"]
            break
