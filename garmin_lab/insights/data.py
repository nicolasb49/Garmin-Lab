"""Build a compact read-only snapshot. Never pass raw streams or journal text to the engine."""

import json
import zlib
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from statistics import median

import numpy as np

from .. import comparison, strength
from ..metrics import calculate
from ..planning import analysis_profile

DAY = timedelta(days=1)


@dataclass
class Session:
    id: str
    time: datetime
    sport: str
    duration: float | None
    distance: float | None
    stats: dict
    tags: tuple
    lifts: set[str]
    complete: bool
    # (outcome, matching stratum) -> one session estimate
    results: dict[tuple[str, str], float]


@dataclass
class Snapshot:
    start: date
    end: date
    daily: dict = field(default_factory=dict)
    sessions: dict = field(default_factory=lambda: defaultdict(list))
    monitored: set = field(default_factory=set)
    symptoms: dict = field(default_factory=dict)
    exercises: Counter = field(default_factory=Counter)
    conditions: dict = field(default_factory=lambda: defaultdict(Counter))
    sports: set = field(default_factory=set)
    tags: set = field(default_factory=set)

    @property
    def split(self):
        """First recent outcome date, fixed before filtering missing measurements."""
        return self.start + ((self.end - self.start).days + 1) // 2 * DAY

    def dates(self):
        for i in range((self.end - self.start).days + 1):
            yield self.start + DAY * i


def benchmarks(s, series):
    """Reuse the sport pages' eligibility rules before collapsing repeats."""
    sport = s["sport"]
    groups = defaultdict(list)

    def add(key, efforts):
        for event, condition, unit, point in efforts:
            v = point["value"]
            if np.isfinite(v) and v > 0:
                groups[key, event + " · " + condition].append(v)

    if sport == "swimming":
        add("swim", comparison.swim_efforts(s))
        add("swimEff", comparison.swim_efforts(s, True))
    elif sport == "strength":
        add("lift", comparison.strength_efforts(s, True))
        add("max", (g for g in comparison.strength_efforts(s) if g[2] == "estimated"))
    elif series and sport in ("running", "cycling") and not s.get("unlocatedPause"):
        fragments = list(comparison.streams(json.loads(zlib.decompress(series))))
        key = "run" if sport == "running" else "ride"
        add(key, comparison.endurance_bests(s, fragments))
        add(key + "Eff", comparison.steady_efforts(s, fragments, []))
    return {
        k: float(max(v) if k[0] == "lift" else median(v)) for k, v in groups.items()
    }


def session(row, profile):
    stats = json.loads(row["stats"])
    sport = row["sport"]
    local = row["exercises"]
    laps = (
        strength.working_sets(json.loads(local)) if local else json.loads(row["laps"])
    )
    lifts = set()
    complete = False
    if sport == "strength":
        strength.summary(local, row["laps"], stats)
        if stats.get("needsSets"):
            laps = []
        sets = [s for s in laps if s["kind"] == "set" and s["type"] == "active"]
        lifts = {
            strength.exercise_key(s["exercise"]) for s in sets if s.get("exercise")
        }
        complete = (
            bool(sets)
            and stats.get("sets") == len(sets)
            and all(s.get("exercise") and s.get("reps") for s in sets)
        )
    duration, distance = row["duration"], row["distance"]
    stats = calculate(
        sport,
        duration,
        distance,
        stats,
        json.loads(row["histogram"]),
        profile,
        day=row["start"][:10],
    )
    if not duration or stats.get("hrSeconds", 0) < 0.8 * duration:
        stats.pop("load", None)
    stats["rpe"] = row["rpe"]
    s = dict(
        stats,
        id=row["id"],
        start=row["start"],
        sport=sport,
        laps=laps,
        skipSwimPace=set(json.loads(row["skipped"] or "[]")),
        distance=distance,
        duration=duration,
    )
    return Session(
        row["id"],
        datetime.fromisoformat(row["start"]).replace(tzinfo=None),
        sport,
        duration,
        distance,
        stats,
        tuple(json.loads(row["tags"] or "[]")),
        lifts,
        complete,
        benchmarks(s, row["series"]),
    )


def prepare(conn, start, end):
    snap = Snapshot(start, end)
    first = start - 21 * DAY
    limits = (first.isoformat(), (end + DAY).isoformat())
    profile = analysis_profile(conn)
    for r in conn.execute(
        """
        SELECT s.id,s.start,s.sport,s.duration,s.distance,s.stats,s.histogram,s.laps,s.exercises,
               CASE WHEN sport IN ('running','cycling') THEN s.series END AS series,
               json_extract(j.body,'$.skipSwimPace') AS skipped,
               json_extract(j.body,'$.rpe') AS rpe, json_extract(j.body,'$.tags') AS tags
          FROM training_sessions s LEFT JOIN journals j ON j.session_id=s.id
          WHERE s.start>=? AND s.start<? ORDER BY s.start,s.id""",
        limits,
    ):
        item = session(r, profile)
        d = item.time.date()
        snap.sessions[d].append(item)
        snap.monitored.add(d)
    for d, items in snap.sessions.items():
        if d < start:
            continue
        matched = set()
        lifts = set()
        for item in items:
            snap.tags.update(item.tags)
            snap.sports.add(item.sport)
            lifts.update(item.lifts)
            matched.update(item.results)
        snap.exercises.update(lifts)
        for key, condition in matched:
            snap.conditions[key][condition] += 1

    def rows(sql):
        return conn.execute(sql, limits)

    for row in rows("SELECT day,metrics FROM days WHERE day>=? AND day<?"):
        d = date.fromisoformat(row["day"])
        values = json.loads(row["metrics"])
        if any(
            values.get(k) is not None
            for k in ("sleep", "steps", "hrv", "resting", "stress", "battery")
        ):
            snap.monitored.add(d)
        if values.get("sleep") is not None:
            values["sleep"] /= 3600
        snap.daily[d] = values
    for row in rows(
        "SELECT day,wellbeing,fatigue FROM check_ins WHERE day>=? AND day<?"
    ):
        snap.daily.setdefault(date.fromisoformat(row["day"]), {}).update(
            fatigue=row["fatigue"], wellbeing=row["wellbeing"]
        )
    for row in rows(
        """SELECT day,CASE WHEN count(minutes)=count(*) THEN sum(minutes) END AS minutes
             FROM rehab WHERE day>=? AND day<? GROUP BY day"""
    ):
        snap.daily.setdefault(date.fromisoformat(row["day"]), {})["rehab"] = row[
            "minutes"
        ]
    for row in rows("""SELECT o.region,o.symptom,o.level,o.day,
          r.name AS region_name,c.name AS symptom_name
          FROM observations o JOIN recovery_labels r ON r.id=o.region
          JOIN recovery_labels c ON c.id=o.symptom
          WHERE o.day>=? AND o.day<? ORDER BY o.day,o.id"""):
        d = date.fromisoformat(row["day"])
        key = f"symptom:{row['region']}:{row['symptom']}"
        if d >= start:
            snap.symptoms[key] = row["region_name"] + " · " + row["symptom_name"]
        values = snap.daily.setdefault(d, {})
        values[key] = max(values.get(key, 0), row["level"])
    return snap
