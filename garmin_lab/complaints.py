"""Calendar context for one region and symptom. Ratings belong to days, never sessions."""

import json
from collections import defaultdict
from datetime import date, timedelta
from itertools import islice

from fastapi import APIRouter, HTTPException, Query

from . import db
from .strength import exercise_key, missing_set_log, working_sets
from .strength_focus import strength_focus

router = APIRouter()
DAY = timedelta(days=1)
LABELS = {
    "Lower back": "Unterer Rücken",
    "Left calf": "Linke Wade",
    "Right calf": "Rechte Wade",
    "Pain": "Schmerz",
    "Tightness": "Spannungsgefühl",
    "Soreness": "Muskelkater",
}
# "daily" is the rating for the day itself and needs no name.
MOMENTS = {
    "morning": "morgens",
    "before": "vor",
    "during": "während",
    "after": "nach",
    "delayed": "später",
}
SPORTS = {
    "running": "Laufen",
    "cycling": "Radfahren",
    "swimming": "Schwimmen",
    "strength": "Krafttraining",
    "walking": "Gehen",
    "hiking": "Wandern",
    "football": "Fußball",
    "soccer": "Fußball",
    "soccer_football": "Fußball",
    "transition": "Wechsel",
    "fitness_equipment": "Gerätetraining",
    "cardio_training": "Ausdauertraining",
    "indoor_cardio": "Ausdauertraining (innen)",
    "breathwork": "Atemübungen",
    "flexibility": "Beweglichkeit",
    "rock_climbing": "Klettern",
    "bouldering": "Bouldern",
    "skating": "Skaten",
    "backcountry_skiing": "Skitour",
    "rowing": "Rudern",
    "indoor_rowing": "Ruderergometer",
    "elliptical": "Crosstrainer",
    "alpine_skiing": "Ski alpin",
    "cross_country_skiing": "Langlauf",
    "other": "Sonstiges",
}


def choices(conn, start, end, german):
    """Rank by the last fortnight's peak, then by the latest rated date."""
    rows = conn.execute(
        """SELECT o.region, o.symptom, r.name AS area, s.name AS symptom_name,
                  max(CASE WHEN o.day>=? THEN o.level END) AS recent
           FROM symptom_days o
           JOIN recovery_labels r ON r.id=o.region
           JOIN recovery_labels s ON s.id=o.symptom
           WHERE o.day BETWEEN ? AND ?
           GROUP BY o.region,o.symptom
           ORDER BY recent DESC, max(o.day) DESC, o.region, o.symptom""",
        (str(end - 13 * DAY), str(start), str(end)),
    )
    labels = LABELS if german else {}
    return {
        f"{r['region']}-{r['symptom']}": " · ".join(
            labels.get(r[k], r[k]) for k in ("area", "symptom_name")
        )
        for r in rows
    }


def exercises(row):
    if row["exercises"]:
        sets = working_sets(json.loads(row["exercises"]))
    else:
        sets = json.loads(row["laps"])
        if missing_set_log(sets, row["reported"]):
            return
    groups = defaultdict(list)
    for item in sets:
        if (
            item["kind"] == "set"
            and item["type"] == "active"
            and not item.get("warmup")
        ):
            groups[exercise_key(item.get("exercise") or "")].append(item)
    for key, group in groups.items():
        loads = [s.get("weight") for s in group if not s.get("bodyweight")]
        # Incomplete weights cannot establish a maximum or a comparable change.
        yield (
            key,
            {
                "name": key.capitalize(),
                "sets": len(group),
                "bodyweight": len(group) - len(loads),
                "topKg": max(loads) if loads and all(loads) else None,
                "changeKg": None,
            },
        )


def add_exercises(conn, days):
    selected = {
        s["id"]: s for d in days for s in d["sessions"] if s["sport"] == "strength"
    }
    if not selected:
        return
    # Walk back until each visible movement has its previous performance.
    # An unweighted performance also ends the search for that movement.
    pending = {}
    rows = conn.execute(
        """SELECT id, exercises, CASE WHEN exercises IS NULL THEN laps END AS laps,
                  json_extract(stats, '$.sets') AS reported
           FROM training_sessions WHERE sport='strength' AND start<?
           ORDER BY start DESC, id DESC""",
        (str(date.fromisoformat(days[0]["day"]) + DAY),),
    )
    for row in rows:
        session = selected.pop(row["id"], None)
        for key, item in exercises(row):
            later = pending.pop(key, None)
            if later and item["topKg"] is not None:
                later["changeKg"] = round(later["topKg"] - item["topKg"], 3)
            if session:
                session["exercises"].append(item)
                if key and item["topKg"] is not None:
                    pending[key] = item
        if not selected and not pending:
            break


def matching_days(by_day, start, end, sport):
    # Filter calendar dates, never individual sessions within a matching date.
    for i in range((end - start).days + 1):
        day = end - i * DAY
        sessions = by_day.get(day, [])
        if (
            sport == "all"
            or (sport == "training" and sessions)
            or (sport == "none" and not sessions)
            or any(s["sport"] == sport for s in sessions)
        ):
            yield day


def ratings_for(conn, complaint, dates, today):
    """The day's value, with ratings around training next to it."""
    ratings = defaultdict(lambda: {"level": None, "around": []})
    if not dates:
        return ratings
    region, symptom = complaint.split("-")
    for r in conn.execute(
        """SELECT o.day,o.phase,o.level,d.level AS value
           FROM observations o JOIN symptom_days d USING(day,region,symptom)
           WHERE region=? AND symptom=? AND day BETWEEN ? AND ?
           ORDER BY o.day, CASE o.phase WHEN 'morning' THEN 1 WHEN 'before' THEN 2
             WHEN 'during' THEN 3 WHEN 'after' THEN 4 WHEN 'delayed' THEN 5 ELSE 6 END, o.id""",
        (region, symptom, str(dates[-1] - DAY), str(min(dates[0] + DAY, today))),
    ):
        rating = ratings[date.fromisoformat(r["day"])]
        rating["level"] = r["value"]
        if r["phase"] != "daily":
            rating["around"].append({"phase": r["phase"], "level": r["level"]})
    return ratings


def sport_group(sport):
    return "football" if "soccer" in sport or "football" in sport else sport


def day_focus(focuses):
    if "unknown" in focuses:
        return "Unknown"
    if "mixed" in focuses or len(focuses) > 1:
        return "Mixed"
    return "Upper body" if "upper" in focuses else "Lower body"


def training_changes(conn, complaint, by_day, focuses, start, end, today):
    """Group exposure dates independently of the session filter and pagination."""

    def count(groups, label, outcome):
        group = groups.setdefault(
            label, {"label": label, "days": 0, "worse": 0, "same": 0, "better": 0}
        )
        group["days"] += 1
        group[outcome] += 1
        return group

    rows = conn.execute(
        """WITH ratings AS (
               SELECT day,level FROM symptom_days
               WHERE region=? AND symptom=? AND day BETWEEN ? AND ?
           )
           SELECT date(a.day,'+1 day') AS exposure, b.level-a.level AS change,
                  d.day IS NOT NULL AS synced
           FROM ratings a JOIN ratings b ON b.day=date(a.day,'+2 days')
           LEFT JOIN days d ON d.day=date(a.day,'+1 day')""",
        (*complaint.split("-"), str(start - DAY), str(min(end + DAY, today))),
    )
    groups = {}
    strength = {}
    for row in rows:
        day = date.fromisoformat(row["exposure"])
        sports = {sport_group(s["sport"]) for s in by_day.get(day, [])}
        if not sports:
            if not row["synced"]:
                continue
            label = "No recorded training"
        elif len(sports) > 1:
            label = "Several sports"
        else:
            label = next(iter(sports)).replace("_", " ").capitalize() + " only"
        change = row["change"]
        outcome = "worse" if change > 0 else "better" if change < 0 else "same"
        count(groups, label, outcome)
        if day in focuses:
            group = count(strength, day_focus(focuses[day]), outcome)
            group["withOtherSport"] = group.get("withOtherSport", 0) + (len(sports) > 1)

    def ordered(groups):
        return sorted(groups.values(), key=lambda g: (-g["days"], g["label"]))

    return {"changes": ordered(groups), "strengthChanges": ordered(strength)}


def history(
    conn, start, end, complaint=None, sport=None, limit=14, german=False, offset=0
):
    options = choices(conn, start or date.min, end, german)
    if complaint is not None and complaint not in options:
        raise HTTPException(422, "Choose a complaint rated during this period")
    complaint = complaint or next(iter(options), None)
    changes = {"changes": []} if german else {"changes": [], "strengthChanges": []}
    if not complaint:
        return {
            "complaints": {},
            "complaint": None,
            "sports": {},
            "sport": "all",
            **changes,
            "days": [],
            "more": False,
        }

    by_day = defaultdict(list)
    focuses = defaultdict(set)
    sports = {}
    for row in conn.execute(
        """SELECT id, substr(start,1,10) AS day, sport, duration, distance, exercises
           FROM training_sessions WHERE start>=? AND start<? ORDER BY start,id""",
        (str(start or date.min), str(end + DAY)),
    ):
        key = row["sport"]
        if key not in sports:
            name = key.replace("_", " ").capitalize()
            sports[key] = SPORTS.get(key, name) if german else name
        session = dict(row, exercises=[])
        day = date.fromisoformat(session.pop("day"))
        by_day[day].append(session)
        if key == "strength" and not german:
            focuses[day].add(strength_focus(row["exercises"]))
    sport = sport or ("training" if sports else "all")
    if sport not in ("training", "none", "all") and sport not in sports:
        raise HTTPException(422, "Choose a sport recorded during this period")
    if not start:
        first = conn.execute("SELECT min(day) FROM observations").fetchone()[0]
        start = min(min(by_day, default=end), date.fromisoformat(first))

    matches = matching_days(by_day, start, end, sport)
    dates = list(islice(matches, offset, offset + limit))
    today = date.today()
    ratings = ratings_for(conn, complaint, dates, today)
    days = [
        {
            "day": str(day),
            "sessions": by_day.get(day, []),
            "previous": ratings[day - DAY]["level"],
            "same": ratings[day],
            "next": ratings[day + DAY]["level"],
            "nextPending": day == today,
        }
        for day in dates
    ]
    add_exercises(conn, days)
    if not german:
        changes = training_changes(conn, complaint, by_day, focuses, start, end, today)
    return {
        "complaints": options,
        "complaint": complaint,
        "sports": sports,
        "sport": sport,
        **changes,
        "days": days,
        "more": next(matches, None) is not None,
    }


@router.get("/api/complaints")
def complaints(
    start: date | None = None,
    end: date | None = None,
    complaint: str | None = None,
    sport: str | None = None,
    limit: int = Query(default=14, ge=1, le=366),
    german: bool = False,
    offset: int = Query(default=0, ge=0, le=date.max.toordinal()),
):
    end = end or date.today()
    if not date(1990, 1, 1) <= (start or end) <= end <= date.today():
        raise HTTPException(422, "Choose dates from 1990 through today")
    with db.connect() as conn:
        conn.execute("BEGIN")
        return history(conn, start, end, complaint, sport, limit, german, offset)
