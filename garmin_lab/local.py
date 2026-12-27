"""Local workout and journal writes, independent of Garmin import transactions."""

import json
import sqlite3
from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool, model_validator

from . import css, db
from .comparison import swim_efforts
from .planning import Input
from .strength import exercise_key, missing_set_log, recorded_exercises

router = APIRouter(prefix="/api")
Rating = Annotated[float, Field(strict=True, ge=1, le=10)]
Name = Annotated[str, Field(min_length=1, max_length=100)]


class SwimChoice(Input):
    id: str
    day: date
    set: int = Field(gt=0)
    offset: float = Field(ge=0)
    distance: Literal[200, 400]
    pool: float = Field(gt=0)
    seconds: float = Field(gt=0)


class ManualCSS(Input):
    action: Literal["manual"]
    pace: float | None = Field(strict=True, ge=30, le=300)


class SwimTest(Input):
    action: Literal["test"]
    efforts: tuple[SwimChoice, SwimChoice] | None
    maximal: StrictBool = False


class HardSwims(Input):
    action: Literal["hard"]
    efforts: list[SwimChoice] = Field(max_length=500)
    highIntensity: StrictBool = False


@router.get("/css")
def swim_choices():
    with db.connect() as conn:
        conn.execute("BEGIN")
        today = date.today()
        state = db.get(conn, "css_selections", {})
        return {
            "options": css.options(conn, today),
            "selection": state,
            "since": str(today - timedelta(days=css.WINDOW - 1)),
        }


@router.put("/css")
def update_css(data: ManualCSS | SwimTest | HardSwims):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        today = date.today()
        state = db.get(conn, "css_selections", {})
        if isinstance(data, ManualCSS):
            state["manual"] = data.pace
        else:
            efforts = [p.model_dump(mode="json") for p in (data.efforts or [])]
            if efforts:
                available = css.options(conn, today)
                if any(p not in available for p in efforts):
                    raise HTTPException(
                        422, "Pool sets changed or unavailable. Reload the page."
                    )
                if isinstance(data, SwimTest):
                    if not data.maximal or not css.test_pace(*efforts):
                        raise HTTPException(
                            422,
                            "Confirm a compatible maximal 400 m then 200 m in one test.",
                        )
                elif (
                    not data.highIntensity
                    or len({(p["id"], p["offset"]) for p in efforts}) != len(efforts)
                    or any((today - p.day).days >= css.WINDOW for p in data.efforts)
                ):
                    raise HTTPException(
                        422, "Confirm distinct high-intensity sets in the last 42 days."
                    )
            state[data.action] = efforts
        db.put(conn, "css_selections", state)
        return css.history(conn, today, save=True)[-1]


class Journal(Input):
    notes: str = Field(default="", max_length=8000)
    feedback: str = Field(default="", max_length=1000)
    rpe: Rating | None = None
    tags: list[
        Annotated[str, Field(min_length=1, max_length=40, pattern="^[^,]+$")]
    ] = Field(default_factory=list, max_length=20)
    # Identify a set by its recorded start offset, independent of the current grouping.
    skipSwimPace: list[Annotated[float, Field(strict=True, ge=0)]] = Field(
        default_factory=list, max_length=2000
    )

    def record(self):
        return self.model_dump(exclude=None if self.skipSwimPace else {"skipSwimPace"})


class WorkingSet(Input):
    reps: int = Field(strict=True, ge=1, le=10000)
    weight: float | None = Field(default=None, strict=True, gt=0, le=3000)
    bodyweight: StrictBool = False
    warmup: StrictBool = False
    rpe: Rating | None = None
    rir: int | None = Field(default=None, strict=True, ge=0, le=10)

    @model_validator(mode="after")
    def consistent(self):
        if self.bodyweight and self.weight is not None:
            raise ValueError("Choose bodyweight or enter an external weight")
        if self.rpe is not None and self.rir is not None:
            raise ValueError("Choose either RPE or RIR for each set")
        return self


class Exercise(Input):
    name: Name
    notes: str = Field(default="", max_length=1500)
    sets: list[WorkingSet] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def valid_name(self):
        if not exercise_key(self.name):
            raise ValueError("Enter an exercise name")
        return self


class SetList(Input):
    exercises: list[Exercise] = Field(min_length=1, max_length=80)

    def encoded(self):
        return db.encode(self.model_dump()["exercises"])


class Template(SetList):
    name: Name


class Workout(Template):
    start: datetime
    duration: int = Field(strict=True, ge=1, le=86400)

    @model_validator(mode="after")
    def local_time(self):
        if self.start.tzinfo or self.start.year < 1990 or self.start > datetime.now():
            raise ValueError(
                "Enter a past or current local start time from 1990 onwards"
            )
        return self


def find(conn, sid, strength=False):
    row = conn.execute(
        "SELECT id,origin,sport,start FROM training_sessions WHERE id=?", (sid,)
    ).fetchone()
    if not row:
        raise HTTPException(404, "Activity not found")
    if strength and row["sport"] != "strength":
        raise HTTPException(422, "Choose a strength activity")
    return row


def pace_sets(conn, sid):
    """Include previously skipped sets so a journal edit can always restore them."""
    row = conn.execute(
        "SELECT start,sport,stats,laps FROM training_sessions WHERE id=?",
        (sid,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Activity not found")
    if row["sport"] != "swimming":
        raise HTTPException(422, "Choose a swimming activity")
    session = dict(json.loads(row["stats"]), laps=json.loads(row["laps"]))
    choices = {
        p["offset"]: {
            "event": event,
            "set": p["set"],
            "offset": p["offset"],
            "value": p["value"],
        }
        for event, _, _, p in swim_efforts(session)
    }
    # Longer recoveries can qualify for CSS even when excluded from trend matching.
    for p in css.candidates(dict(session, id=sid, start=row["start"])):
        choices.setdefault(
            p["offset"],
            {
                "event": f"{p['distance']:g} m · Freestyle",
                "set": p["set"],
                "offset": p["offset"],
                "value": p["seconds"] * 100 / p["distance"],
            },
        )
    return sorted(choices.values(), key=lambda p: p["set"])


@router.get("/activities/{sid}/swim-sets")
def swim_pace_sets(sid: str):
    with db.connect() as conn:
        return pace_sets(conn, sid)


@router.get("/activities/{sid}/journal")
def read_journal(sid: str):
    with db.connect() as conn:
        find(conn, sid)
        row = conn.execute(
            "SELECT body FROM journals WHERE session_id=?", (sid,)
        ).fetchone()
        entry = json.loads(row[0]) if row else Journal().record()
        if skipped := entry.get("skipSwimPace"):
            # A refreshed recording may no longer contain every marked set.
            eligible = {p["offset"] for p in pace_sets(conn, sid)}
            entry["skipSwimPace"] = [t for t in skipped if t in eligible]
        return entry


@router.put("/activities/{sid}/journal")
def write_journal(sid: str, data: Journal):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        session = find(conn, sid)
        if data.skipSwimPace:
            offsets = {p["offset"] for p in pace_sets(conn, sid)}
            if not offsets.issuperset(data.skipSwimPace):
                raise HTTPException(422, "Swimming sets changed. Reopen this activity.")
        if data == Journal():
            conn.execute("DELETE FROM journals WHERE session_id=?", (sid,))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO journals VALUES (?,?)",
                (sid, db.encode(data.record())),
            )
        if session["sport"] == "swimming":
            css.history(conn, date.today(), save=True)
        return data.record()


def exercises(row):
    if row["exercises"]:
        return json.loads(row["exercises"])
    laps = json.loads(row["laps"])
    if missing_set_log(laps, row["reported"]):
        return []
    return recorded_exercises(laps)


def reusable(movements, *, keep_notes=False):
    """Reuse planned loads, never a previous session's effort ratings."""
    result = []
    for exercise in movements:
        sets = [
            {key: value for key, value in item.items() if key not in ("rpe", "rir")}
            for item in exercise["sets"]
        ]
        copy = {"name": exercise["name"], "sets": sets}
        if keep_notes:
            copy["notes"] = exercise["notes"]
        result.append(copy)
    return result


@router.get("/strength/library")
def library():
    with db.connect() as conn:
        templates = [
            {**dict(row), "exercises": exercises(row)}
            for row in conn.execute("SELECT * FROM strength_templates ORDER BY name")
        ]
        workouts = []
        for row in conn.execute("""
            SELECT id,name,start,origin,exercises,laps,json_extract(stats,'$.sets') AS reported FROM training_sessions
            WHERE sport='strength' ORDER BY start DESC
        """):
            movements = exercises(row)
            if movements:
                workouts.append(
                    {
                        "id": row["id"],
                        "name": row["name"],
                        "start": row["start"],
                        "origin": row["origin"],
                        "exercises": reusable(movements),
                    }
                )
        return {"templates": templates, "workouts": workouts}


@router.post("/strength/templates")
@router.put("/strength/templates/{template_id}")
def save_template(data: Template, template_id: int | None = None):
    with db.connect() as conn:
        sets = reusable(data.model_dump()["exercises"], keep_notes=True)
        args = (data.name, db.encode(sets))
        try:
            if template_id is None:
                template_id = conn.execute(
                    "INSERT INTO strength_templates(name,exercises) VALUES (?,?)", args
                ).lastrowid
            elif not conn.execute(
                "UPDATE strength_templates SET name=?,exercises=? WHERE id=?",
                (*args, template_id),
            ).rowcount:
                raise HTTPException(404, "Template not found")
        except sqlite3.IntegrityError:
            raise HTTPException(409, "That template name is already in use") from None
    return {"id": template_id, "name": data.name, "exercises": sets}


@router.delete("/strength/templates/{template_id}")
def delete_template(template_id: int):
    with db.connect() as conn:
        if not conn.execute(
            "DELETE FROM strength_templates WHERE id=?", (template_id,)
        ).rowcount:
            raise HTTPException(404, "Template not found")
    return {"deleted": template_id}


@router.get("/strength/{sid}")
def read_sets(sid: str):
    with db.connect() as conn:
        row = conn.execute(
            """SELECT exercises,laps,origin,json_extract(stats,'$.sets') AS reported
                FROM training_sessions WHERE id=? AND sport='strength'""",
            (sid,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Strength activity not found")
        return {"origin": row["origin"], "exercises": exercises(row)}


def store_sets(conn, sid, data):
    conn.execute(
        "INSERT OR REPLACE INTO strength_entries VALUES (?,?)", (sid, data.encoded())
    )
    return {"id": sid}


def store_manual(conn, sid, data):
    start = data.start.replace(second=0, microsecond=0).isoformat()
    if conn.execute(
        """SELECT 1 FROM training_sessions
        WHERE sport='strength' AND substr(start,1,16)=? AND id<>?""",
        (start[:16], sid),
    ).fetchone():
        raise HTTPException(
            409,
            "A strength workout already starts at this time. Open it to edit or link sets.",
        )
    conn.execute(
        """INSERT INTO manual_strength VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        start=excluded.start,name=excluded.name,duration=excluded.duration""",
        (sid, start, data.name, data.duration),
    )
    return store_sets(conn, sid, data)


@router.post("/strength")
def create_manual(data: Workout):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        return store_manual(conn, "manual-" + uuid4().hex, data)


@router.put("/strength/{sid}")
def save_sets(sid: str, data: Workout | SetList):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        target = find(conn, sid, True)
        if target["origin"] == "manual":
            if not isinstance(data, Workout):
                raise HTTPException(422, "Enter the name, start time and duration")
            return store_manual(conn, sid, data)
        if isinstance(data, Workout):
            raise HTTPException(422, "Garmin activity metadata cannot be edited")
        return store_sets(conn, sid, data)


@router.post("/strength/{sid}/link/{garmin_id}")
def link(sid: str, garmin_id: str):
    """Explicitly reconcile a late upload. Never guess which sessions match."""
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        source = find(conn, sid, True)
        target = find(conn, garmin_id, True)
        if source["origin"] != "manual" or target["origin"] != "garmin":
            raise HTTPException(
                409, "Link a manual workout to an unedited Garmin recording"
            )
        if source["start"][:10] != target["start"][:10]:
            raise HTTPException(422, "Choose a recording from the same local day")
        if (
            conn.execute(
                "SELECT count(*) FROM journals WHERE session_id IN (?,?)",
                (sid, garmin_id),
            ).fetchone()[0]
            == 2
        ):
            raise HTTPException(
                409,
                "Both activities have journals. Combine their notes and clear one before linking.",
            )
        conn.execute(
            "UPDATE journals SET session_id=? WHERE session_id=?", (garmin_id, sid)
        )
        conn.execute(
            "UPDATE strength_entries SET session_id=? WHERE session_id=?",
            (garmin_id, sid),
        )
        conn.execute("DELETE FROM manual_strength WHERE id=?", (sid,))
    return {"id": garmin_id}


@router.delete("/strength/{sid}")
def remove(sid: str):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        target = find(conn, sid, True)
        if target["origin"] == "garmin":
            raise HTTPException(409, "No local sets to remove")
        conn.execute("DELETE FROM strength_entries WHERE session_id=?", (sid,))
        if target["origin"] == "manual":
            conn.execute("DELETE FROM journals WHERE session_id=?", (sid,))
            conn.execute("DELETE FROM manual_strength WHERE id=?", (sid,))
    return {"deleted": sid}
