"""Private, self-reported recovery observations. No changes to Garmin tables."""

from datetime import date, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field, StrictBool, model_validator

from . import db
from .planning import Input

router = APIRouter(prefix="/api/recovery")
DEFAULT_GOALS = [
    "Reduce existing symptoms and return to injury-free training",
    "Improve strength and build muscle",
    "Improve swimming performance",
    "Improve cycling and running performance",
    "Return to football",
]
Identifier = Annotated[int, Field(strict=True, gt=0)]
Rating = Annotated[int, Field(strict=True, ge=1, le=5)]


class Label(Input):
    id: Identifier | None = None
    kind: Literal["region", "symptom"]
    name: str = Field(min_length=1, max_length=60, pattern=r"^[^\x00]+$")
    active: StrictBool = True


class Preferences(Input):
    goals: list[Annotated[str, Field(min_length=1, max_length=180)]] = Field(
        max_length=30
    )
    labels: list[Label] = Field(max_length=200)


class Observation(Input):
    id: Identifier | None = None
    region: Identifier
    symptom: Identifier
    level: int = Field(strict=True, ge=0, le=10)
    phase: Literal["daily", "before", "during", "after", "delayed"] = "daily"
    observed_at: datetime | None = None
    notes: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def timing(self):
        if (self.phase == "delayed") != (self.observed_at is not None):
            raise ValueError("Only delayed observations need a local date and time")
        if self.observed_at and (
            self.observed_at.tzinfo or self.observed_at > datetime.now()
        ):
            raise ValueError("Enter a current or past local time")
        return self


Observations = Annotated[list[Observation], Field(max_length=100)]


class CheckIn(Input):
    wellbeing: Rating | None = None
    fatigue: Rating | None = None
    notes: str = Field(default="", max_length=3000)
    observations: Observations = Field(default_factory=list)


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
        "goals": db.get(conn, "recovery_goals", DEFAULT_GOALS),
        "labels": labels(conn),
    }


@router.get("/preferences")
def get_preferences():
    with db.connect() as conn:
        return preferences(conn)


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
        # Give existing IDs temporary names so two labels can safely swap names.
        conn.execute("UPDATE recovery_labels SET name=printf('%064d',id)")
        for item in data.labels:
            conn.execute(
                """INSERT INTO recovery_labels(id,kind,name,active) VALUES(?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=excluded.active""",
                (item.id, item.kind, item.name, item.active),
            )
        db.put(conn, "recovery_goals", data.goals)
        return preferences(conn)


def observations(conn, *, day=None, sid=None):
    columns = "id,region,symptom,level,phase,observed_at,notes"
    if sid is None:
        query, param = "day=? AND session_id IS NULL", day
    else:
        query, param = "session_id=?", sid
    return [
        dict(r)
        for r in conn.execute(
            f"SELECT {columns} FROM observations WHERE {query} ORDER BY id", (param,)
        )
    ]


def replace_observations(conn, items, *, day=None, activity=None):
    """Update one check-in or journal, retaining stable IDs and archived labels."""
    sid = activity["id"] if activity else None
    previous = {o["id"]: o for o in observations(conn, day=day, sid=sid)}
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
        if (item.phase == "daily") != (sid is None):
            raise HTTPException(422, "Choose the appropriate observation timing")
        when = item.observed_at
        if when:
            start = datetime.fromisoformat(activity["start"]).replace(tzinfo=None)
            if when < start and (not old or old["observed_at"] != when.isoformat()):
                raise HTTPException(
                    422, "The observation must follow the activity start"
                )
        observed_day = (
            when.date().isoformat()
            if when
            else activity["start"][:10]
            if activity
            else day
        )
        conn.execute(
            """INSERT INTO observations(id, day, region, symptom, level, phase, session_id, observed_at, notes)
            VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,
            region=excluded.region, symptom=excluded.symptom, level=excluded.level,
            phase=excluded.phase, observed_at=excluded.observed_at, notes=excluded.notes""",
            (
                item.id,
                observed_day,
                item.region,
                item.symptom,
                item.level,
                item.phase,
                sid,
                when.isoformat() if when else None,
                item.notes,
            ),
        )
    conn.executemany(
        "DELETE FROM observations WHERE id=?", [(key,) for key in previous]
    )


def check_in(conn, day):
    row = conn.execute(
        "SELECT wellbeing,fatigue,notes FROM check_ins WHERE day=?", (day,)
    ).fetchone()
    return {
        **(dict(row) if row else CheckIn().model_dump()),
        "observations": observations(conn, day=day),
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
        replace_observations(conn, data.observations, day=key)
        if data == CheckIn():
            conn.execute("DELETE FROM check_ins WHERE day=?", (key,))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO check_ins VALUES(?,?,?,?)",
                (key, data.wellbeing, data.fatigue, data.notes),
            )
        return check_in(conn, key)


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
            "observations": rows("""SELECT o.id, o.region, o.symptom, o.level, o.phase, o.session_id,
                o.observed_at, CASE WHEN o.phase IN ('before','during','after')
                    THEN coalesce(substr(s.start,1,10),substr(m.start,1,10),o.day)
                    ELSE o.day END AS observed_day
                FROM observations o
                LEFT JOIN sessions s ON s.id=o.session_id
                LEFT JOIN manual_strength m ON m.id=o.session_id
                WHERE observed_day BETWEEN ? AND ? ORDER BY observed_day DESC, o.id DESC"""),
            "rehab": rows(
                "SELECT id,day,kind,minutes FROM rehab WHERE day BETWEEN ? AND ? ORDER BY day DESC,id DESC"
            ),
        }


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
