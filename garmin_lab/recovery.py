"""Private, self-reported recovery observations. No changes to Garmin tables."""

from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Response
from pydantic import Field, StrictBool

from . import db, physio, priorities
from .physio_pdf import render_pdf
from .planning import Input
from .strength import exercise_key

router = APIRouter(prefix="/api/recovery")
Identifier = Annotated[int, Field(strict=True, gt=0)]
Rating = Annotated[int, Field(strict=True, ge=1, le=5)]
# Older entries can also hold "during" or "delayed". They stay as they were recorded.
MOMENTS = ("daily", "morning", "before", "after")


class Label(Input):
    id: Identifier | None = None
    kind: Literal["region", "symptom"]
    name: str = Field(min_length=1, max_length=60, pattern=r"^[^\x00]+$")
    active: StrictBool = True


class GoalMeasures(Input):
    swimDistance: int | None = Field(strict=True, ge=50, le=20000)
    strengthExercise: str | None = Field(min_length=1)


class Preferences(Input):
    # Allow a full legacy list of 30 goals plus the previous 200-character season focus.
    goals: list[Annotated[str, Field(min_length=1, max_length=200)]] = Field(
        max_length=31
    )
    focus: dict[str, str] | None = Field(default=None, max_length=31)
    labels: list[Label] = Field(max_length=200)
    measures: GoalMeasures | None = None


class Observation(Input):
    id: Identifier | None = None
    region: Identifier
    symptom: Identifier
    level: int = Field(strict=True, ge=0, le=10)
    notes: str = Field(default="", max_length=500)
    # Leaving it out keeps the recorded moment.
    phase: str | None = None


class SymptomEntry(Input):
    observations: list[Observation] = Field(default_factory=list)
    # Saved ratings only disappear when they are named here.
    removed: list[Identifier] = Field(default_factory=list)


class CheckIn(SymptomEntry):
    wellbeing: Rating | None = None
    fatigue: Rating | None = None
    notes: str = Field(default="", max_length=3000)


class Rehab(Input):
    day: date
    kind: Literal["physio", "exercise", "mobility", "recovery"]
    minutes: int | None = Field(default=None, strict=True, ge=1, le=1440)
    notes: str = Field(default="", max_length=3000)


def check_date(day):
    if day.year < 1990 or day > date.today():
        raise HTTPException(422, "Choose a current or past date from 1990 onwards")


def labels(conn):
    return [
        dict(row, active=bool(row["active"]))
        for row in conn.execute("SELECT * FROM recovery_labels ORDER BY id")
    ]


def preferences(conn):
    return {
        "goals": priorities.goals(conn),
        "labels": labels(conn),
    }


@router.get("/preferences")
def get_preferences(editor: bool = False):
    with db.connect() as conn:
        conn.execute("BEGIN")
        result = preferences(conn)
        if editor:
            result.update(
                topics=priorities.FOCUS,
                measures=priorities.measures(conn),
                exercises=priorities.exercises(conn),
                focus=db.get(conn, "insight_settings", {}).get("focus", {}),
                suggestions=priorities.resolve(result["goals"], {}),
            )
        return result


@router.put("/preferences")
def set_preferences(data: Preferences):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        current = labels(conn)
        ids = [(item.id, item.kind) for item in data.labels if item.id is not None]
        if sorted(ids) != [(item["id"], item["kind"]) for item in current]:
            raise HTTPException(
                409, "Tracking options changed. Reopen settings and try again."
            )
        if len({(i.kind, i.name.casefold()) for i in data.labels}) != len(data.labels):
            raise HTTPException(422, "Use a different name for each region or symptom")
        if len(set(data.goals)) != len(data.goals):
            raise HTTPException(422, "Use a different name for each priority")
        settings = db.get(conn, "insight_settings", {})
        overrides = data.focus
        if overrides is None:
            overrides = {
                g: k for g, k in settings.get("focus", {}).items() if g in data.goals
            }
        if any(
            g not in data.goals or k not in priorities.FOCUS
            for g, k in overrides.items()
        ):
            raise HTTPException(422, "Choose an analysis area for a current goal.")
        if data.measures is not None:
            measures = data.measures.model_dump()
            if exercise := measures["strengthExercise"]:
                name = exercise_key(exercise).capitalize()
                stored = priorities.measures(conn)["strengthExercise"]
                if name != stored and name not in priorities.exercises(conn):
                    raise HTTPException(422, "Choose a recorded strength exercise.")
                measures["strengthExercise"] = name
            db.put(conn, "goal_measures", measures)
        # Give existing IDs temporary names so two labels can safely swap names.
        conn.execute("UPDATE recovery_labels SET name=printf('%064d',id)")
        for item in data.labels:
            conn.execute(
                """INSERT INTO recovery_labels(id,kind,name,active) VALUES(?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=excluded.active""",
                (item.id, item.kind, item.name, item.active),
            )
        db.put(conn, "recovery_goals", data.goals)
        db.put(conn, "insight_settings", {**settings, "focus": overrides})
        return preferences(conn)


def observations(conn, day):
    return [
        dict(r)
        for r in conn.execute(
            "SELECT id,region,symptom,level,notes,phase FROM observations WHERE day=? ORDER BY id",
            (day,),
        )
    ]


def save_observations(conn, day, entry):
    """Keep stable IDs, archived labels and any timing metadata from older entries."""
    items = entry.observations
    previous = {o["id"]: o for o in observations(conn, day)}
    # A day can already contain more than 100 ratings after merging old journals.
    if len(items) > max(100, len(previous)):
        raise HTTPException(422, "Choose up to 100 observations per day")
    active = {(item["kind"], item["id"]) for item in labels(conn) if item["active"]}
    for item in items:
        old = previous.pop(item.id, None)
        if item.id is not None and not old:
            raise HTTPException(
                409, "Observation changed. Reopen the entry and try again."
            )
        for kind in ("region", "symptom"):
            value = getattr(item, kind)
            if (kind, value) not in active and (not old or value != old[kind]):
                raise HTTPException(422, "Choose an active region and symptom")
        phase = item.phase or (old["phase"] if old else "daily")
        if phase not in MOMENTS and (not old or phase != old["phase"]):
            raise HTTPException(422, "Choose when you felt it")
        conn.execute(
            """INSERT INTO observations(id,day,region,symptom,level,notes,phase)
            VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
            region=excluded.region, symptom=excluded.symptom, level=excluded.level,
            notes=excluded.notes, phase=excluded.phase""",
            (item.id, day, item.region, item.symptom, item.level, item.notes, phase),
        )
    # An outdated form doesn't know about ratings saved since it was opened.
    if set(previous) != set(entry.removed):
        raise HTTPException(
            409, "This day has changed since you opened it. Reopen it and try again."
        )
    conn.executemany(
        "DELETE FROM observations WHERE id=?", [(key,) for key in previous]
    )


def check_in(conn, day):
    row = conn.execute(
        "SELECT wellbeing,fatigue,notes FROM check_ins WHERE day=?", (day,)
    ).fetchone()
    return {
        **(dict(row) if row else {"wellbeing": None, "fatigue": None, "notes": ""}),
        "observations": observations(conn, day),
    }


@router.get("/check-ins/{day}")
def read_check_in(day: date):
    check_date(day)
    with db.connect() as conn:
        return check_in(conn, day.isoformat())


@router.put("/check-ins/{day}")
def write_check_in(day: date, data: CheckIn):
    check_date(day)
    key = day.isoformat()
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        save_observations(conn, key, data)
        if data == CheckIn(removed=data.removed):
            conn.execute("DELETE FROM check_ins WHERE day=?", (key,))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO check_ins VALUES(?,?,?,?)",
                (key, data.wellbeing, data.fatigue, data.notes),
            )
        return check_in(conn, key)


@router.get("/symptoms/{day}")
def read_symptoms(day: date):
    check_date(day)
    with db.connect() as conn:
        return {"observations": observations(conn, day.isoformat())}


@router.put("/symptoms/{day}")
def write_symptoms(day: date, data: SymptomEntry):
    """Edit just the day's ratings without reading or overwriting other check-in fields."""
    check_date(day)
    key = day.isoformat()
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        save_observations(conn, key, data)
        if data.observations:
            conn.execute(
                "INSERT OR IGNORE INTO check_ins(day,notes) VALUES(?,'')", (key,)
            )
        else:
            conn.execute(
                "DELETE FROM check_ins WHERE day=? AND wellbeing IS NULL AND fatigue IS NULL AND notes=''",
                (key,),
            )
        return {"observations": observations(conn, key)}


@router.get("/usual-symptoms/{day}")
def usual_symptoms(day: date):
    """Complaints rated on at least two other days within four weeks of this one.

    Only the labels: an earlier score is never suggested. The order follows the
    label list so that each row keeps its place from day to day."""
    check_date(day)
    around = timedelta(days=28)
    with db.connect() as conn:
        rows = conn.execute(
            """SELECT o.region,o.symptom FROM observations o
            JOIN recovery_labels r ON r.id=o.region AND r.active
            JOIN recovery_labels s ON s.id=o.symptom AND s.active
            WHERE o.day BETWEEN ? AND ? AND o.day!=?
            GROUP BY o.region,o.symptom HAVING COUNT(DISTINCT o.day)>1
            ORDER BY COUNT(DISTINCT o.day) DESC,MAX(o.day) DESC LIMIT 6""",
            (str(day - around), str(day + around), str(day)),
        ).fetchall()
    return [
        {"region": region, "symptom": symptom}
        for region, symptom in sorted(map(tuple, rows))
    ]


@router.get("/history")
def history(start: date, end: date):
    if start > end or (end - start).days > 760:
        raise HTTPException(422, "Choose up to 104 weeks with baseline history")
    with db.connect() as conn:

        def rows(query):
            return [
                dict(r)
                for r in conn.execute(query, (start.isoformat(), end.isoformat()))
            ]

        return {
            "preferences": preferences(conn),
            "days": rows("""SELECT day,wellbeing,fatigue FROM check_ins
                        WHERE day BETWEEN ? AND ? ORDER BY day DESC"""),
            "observations": rows("""SELECT id,region,symptom,level,phase,day AS observed_day
                FROM observations WHERE day BETWEEN ? AND ? ORDER BY day DESC,id DESC"""),
            "rehab": rows(
                "SELECT id,day,kind,minutes FROM rehab WHERE day BETWEEN ? AND ? ORDER BY day DESC,id DESC"
            ),
        }


@router.get("/physio")
def physio_report(
    period: Literal["7", "14", "30", "all"] = "14",
    end: date | None = None,
    threshold: int = Query(default=4, ge=1, le=10),
    complaint: str | None = None,
    sport: str | None = None,
    pdf: bool = False,
):
    end = end or date.today()
    check_date(end)
    with db.connect() as conn:
        conn.execute("BEGIN")
        report = physio.summary(
            conn, period, end, threshold, complaint=complaint, sport=sport
        )
    if not pdf:
        return report
    name = f"Physio-Bericht_{report['start']}_{end}.pdf"
    return Response(
        render_pdf(report),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@router.get("/rehab/{entry_id}")
def read_rehab(entry_id: int):
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM rehab WHERE id=?", (entry_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Rehab entry not found")
        return dict(row)


@router.post("/rehab")
@router.put("/rehab/{entry_id}")
def save_rehab(data: Rehab, entry_id: int | None = None):
    check_date(data.day)
    args = (data.day.isoformat(), data.kind, data.minutes, data.notes)
    with db.connect() as conn:
        if entry_id is None:
            entry_id = conn.execute(
                "INSERT INTO rehab(day,kind,minutes,notes) VALUES(?,?,?,?)", args
            ).lastrowid
        elif not conn.execute(
            "UPDATE rehab SET day=?,kind=?,minutes=?,notes=? WHERE id=?",
            (*args, entry_id),
        ).rowcount:
            raise HTTPException(404, "Rehab entry not found")
    return {"id": entry_id}


@router.delete("/rehab/{entry_id}")
def delete_rehab(entry_id: int):
    with db.connect() as conn:
        if not conn.execute("DELETE FROM rehab WHERE id=?", (entry_id,)).rowcount:
            raise HTTPException(404, "Rehab entry not found")
    return {"deleted": entry_id}
