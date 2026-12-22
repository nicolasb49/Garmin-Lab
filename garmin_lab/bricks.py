"""Pair bike and run legs locally, keeping uncertain links out of the analysis."""

from collections import Counter
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException

from . import db
from .brick_metrics import analyse
from .planning import Input

router = APIRouter(prefix="/api/bricks")
AUTO = 30 * 60
REVIEW = 3 * 3600
MANUAL = 24 * 3600


@dataclass(frozen=True)
class Leg:
    id: str
    source: int | None
    sport: str
    start: datetime
    timer: float | None
    elapsed: float | None
    distance: float | None = None

    @property
    def known_end(self):
        return bool(self.elapsed and self.elapsed + 2 >= (self.timer or 0))

    @property
    def end(self):
        return self.start + timedelta(
            seconds=self.elapsed if self.known_end else self.timer or 0
        )


def legs(conn):
    records = conn.execute(
        """SELECT a.id,s.source,a.sport,a.start,a.duration,a.distance,
                  json_extract(a.stats,'$.elapsedTime') AS elapsed
           FROM training_sessions a LEFT JOIN sessions s ON s.id=a.id
           WHERE a.start<? ORDER BY a.start,a.id""",
        (str(date.today() + timedelta(days=1)),),
    )
    return [
        Leg(
            r["id"],
            r["source"],
            r["sport"],
            datetime.fromisoformat(r["start"]),
            r["duration"],
            r["elapsed"],
            r["distance"],
        )
        for r in records
    ]


def transition(ride, run):
    """Keep unknown finishes blank even if a multisport or manual link exists."""
    if not ride.known_end:
        return None
    return (run.start - ride.end).total_seconds()


def possible(ride, run):
    if ride.sport != "cycling" or run.sport != "running" or ride.start >= run.start:
        return False
    gap = (run.start - ride.end).total_seconds()
    return 0 <= gap <= MANUAL


def pairings(conn):
    events = legs(conn)
    by_id = {leg.id: leg for leg in events}
    counts = Counter(leg.source for leg in events if leg.source is not None)
    decisions = {}
    reserved = {}
    for row in conn.execute("SELECT * FROM brick_links"):
        ride, run = by_id.get(row["ride_id"]), by_id.get(row["run_id"])
        if run and ride and possible(ride, run):
            decisions[run.id] = (ride, row["decision"])
            if row["decision"] == "confirmed":
                reserved[ride.id] = run.id

    # Keep legs from the same recording together even if another device
    # recorded a separate ride or run during that multisport workout.
    previous_leg = {}
    for leg in events:
        if leg.sport == "transition" or counts[leg.source] < 2:
            continue
        prior = previous_leg.get(leg.source)
        if (
            prior
            and leg.id not in decisions
            and prior.id not in reserved
            and possible(prior, leg)
        ):
            decisions[leg.id] = (prior, "multisport")
            reserved[prior.id] = leg.id
        previous_leg[leg.source] = leg

    pairs, options, standalone = [], [], set()
    recent_rides = []
    previous = None
    last_end = None
    for leg in events:
        if leg.sport == "transition":
            continue
        if leg.sport == "cycling":
            recent_rides.append(leg)
        if leg.sport == "running":
            recent_rides = [
                r for r in recent_rides if (leg.start - r.end).total_seconds() <= MANUAL
            ]
            eligible = [
                r
                for r in reversed(recent_rides)
                if reserved.get(r.id, leg.id) == leg.id and possible(r, leg)
            ]
            ride, status = decisions.get(leg.id, (None, None))
            if not ride and previous in eligible:
                seconds = transition(previous, leg)
                if seconds is not None and seconds <= AUTO:
                    ride, status = previous, "automatic"
                    reserved[ride.id] = leg.id
                elif (leg.start - previous.end).total_seconds() <= REVIEW:
                    ride, status = previous, "review"
            if ride:
                pairs.append(
                    {
                        "ride": ride.id,
                        "run": leg.id,
                        "status": status,
                        "transition": transition(ride, leg),
                    }
                )
            elif counts[leg.source] == 1 and (
                last_end is None or (leg.start - last_end).total_seconds() > REVIEW
            ):
                standalone.add(leg.id)
            if eligible:
                options.append(
                    {
                        "run": leg.id,
                        "rides": [
                            {"id": r.id, "transition": transition(r, leg)}
                            for r in eligible
                        ],
                    }
                )
        previous = leg
        last_end = max(last_end or leg.end, leg.end)
    return events, pairs, options, standalone


def linked_sessions(conn):
    _, pairs, _, _ = pairings(conn)
    linked = {}
    for pair in pairs:
        if pair["status"] in ("automatic", "multisport", "confirmed"):
            linked[pair["run"]] = pair["ride"]
            linked[pair["ride"]] = pair["run"]
    return linked


@router.get("")
def report(temperature: bool = False):
    with db.connect() as conn:
        conn.execute("BEGIN")
        events, pairs, options, standalone = pairings(conn)
        return analyse(conn, events, pairs, options, standalone, temperature)


class Decision(Input):
    run: str
    ride: str
    action: Literal["confirmed", "excluded", "reset"]


@router.put("/link")
def decide(data: Decision):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        _, pairs, options, _ = pairings(conn)
        existing = next((p for p in pairs if p["run"] == data.run), None)
        if data.action == "reset":
            if not conn.execute(
                "DELETE FROM brick_links WHERE run_id=? AND ride_id=?",
                (data.run, data.ride),
            ).rowcount:
                raise HTTPException(409, "This link has changed. Refresh and retry.")
        else:
            if not any(
                o["run"] == data.run and r["id"] == data.ride
                for o in options
                for r in o["rides"]
            ):
                raise HTTPException(
                    422,
                    "Choose an available ride that ended before this run within 24 hours.",
                )
            if data.action == "excluded" and (
                not existing or existing["ride"] != data.ride
            ):
                raise HTTPException(409, "This pair has changed. Refresh and retry.")
            if conn.execute(
                "SELECT 1 FROM brick_links WHERE ride_id=? AND run_id<>? AND decision='confirmed'",
                (data.ride, data.run),
            ).fetchone():
                raise HTTPException(409, "This ride already has a confirmed run.")
            conn.execute(
                """INSERT INTO brick_links VALUES(?,?,?) ON CONFLICT(run_id)
                   DO UPDATE SET ride_id=excluded.ride_id, decision=excluded.decision""",
                (data.run, data.ride, data.action),
            )
    return {"saved": True}
