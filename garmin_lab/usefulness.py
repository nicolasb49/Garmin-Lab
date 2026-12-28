"""Local counts and explicit feedback on the usefulness of analyses."""

import sqlite3
from collections import Counter
from datetime import date
from math import ceil
from threading import Lock
from typing import Literal

from fastapi import APIRouter, HTTPException, Path
from pydantic import Field, StrictBool

from . import db
from .insights.catalog import Settings, measures
from .insights.data import DAY, prepare
from .insights.engine import screen
from .insights.features import recorded
from .insights.router import cached_question
from .planning import Input
from .review import last_completed_day

router = APIRouter(prefix="/api/usefulness")
FEATURES = {
    "overview": "Overview",
    "timeline": "Timeline",
    "swimming": "Swimming",
    "cycling": "Cycling",
    "running": "Running",
    "strength": "Strength",
    "bricks": "Bricks",
    "recovery": "Recovery",
    "check-in": "Check-in",
    "physio": "Physio",
    "training": "Calendar",
    "activities": "Activities",
    "review": "Training review",
    "insights": "Insights · Findings",
    "insights/explore": "Insights · Explore",
    "ask": "Ask",
    "explain": "Explain",
    "weekly": "Weekly interpretation",
}
ASK_OUTCOMES = ("answered", "insufficient", "unmatched", "failed")
Outcome = Literal["changed", "informed", "unhelpful"]
DAYS = 84
STEP = 28
_lock = Lock()
_cache = {}


class Use(Input):
    feature: str


class Tracking(Input):
    enabled: StrictBool


class Hidden(Input):
    key: str = Field(min_length=1, max_length=500)
    hidden: StrictBool


class Feedback(Input):
    source: Literal["insight", "ask", "explain", "weekly"]
    key: str = Field(min_length=1, max_length=500)
    title: str = Field(min_length=1, max_length=300)
    outcome: Outcome
    note: str = Field(default="", max_length=500)


def recording(conn, today):
    if not db.get(conn, "usefulness_enabled", True):
        return False
    if not db.get(conn, "usefulness_since"):
        db.put(conn, "usefulness_since", today)
    return True


def asked(outcome):
    """Count an Ask result without keeping the question or interrupting the reply."""
    if outcome not in ASK_OUTCOMES:
        return
    try:
        with db.connect() as conn:
            conn.execute("BEGIN IMMEDIATE")
            today = date.today().isoformat()
            if recording(conn, today):
                conn.execute(
                    """INSERT INTO ask_outcomes VALUES(?,?,1)
                       ON CONFLICT(day,outcome) DO UPDATE SET count=count+1""",
                    (today, outcome),
                )
    except (sqlite3.Error, OSError):
        pass


def limits(data, results):
    names, _ = measures(data)
    logged = {"fatigue", "wellbeing", "rpe", "rehab", *data.symptoms}
    counts = Counter()
    for r in results:
        if r["stage"] in ("none", "waiting"):
            keys = {r["query"][k].replace("change:", "symptom:") for k in ("x", "y")}
            counts.update(sorted(keys & logged))
    return [
        {
            "key": key,
            "name": names[key].name,
            "days": sum(recorded(data, d, key) is not None for d in data.dates()),
            "of": DAYS,
            "questions": count,
        }
        for key, count in counts.most_common(5)
    ]


def question(result, recent_from):
    fields = (
        "key",
        "title",
        "topicLabel",
        "decision",
        "stage",
        "n",
        "minimum",
        "reason",
    )
    return {
        **{k: result[k] for k in fields},
        "recent": sum(r["day"] >= recent_from for r in result["rows"]),
        "needed": ceil(result["minimum"] * STEP / DAYS),
    }


def analyze_history(conn, end):
    settings = Settings.model_validate(db.get(conn, "insight_settings", {}))
    points = []
    for i in reversed(range(6)):
        through = end - i * STEP * DAY
        data = prepare(conn, through - (DAYS - 1) * DAY, through)
        results = screen(data, settings)
        stages = Counter(r["stage"] for r in results)
        reported = stages["supported"] + stages["emerging"]
        points.append(
            {
                "end": str(through),
                "total": len(results),
                "ready": reported + stages["inconclusive"],
                "reported": reported,
            }
        )
    recent_from = str(end - (STEP - 1) * DAY)
    questions = [question(r, recent_from) for r in results]
    return points, questions, limits(data, results)


def history(conn, end):
    """Keep compact results separately so an open Insights period stays cached."""
    stamp = conn.execute("SELECT stamp FROM insight_revision").fetchone()[0]
    key = (db.DATABASE, stamp, end)
    with _lock:
        if _cache.get("key") != key:
            _cache.update(key=key, results=analyze_history(conn, end))
        return _cache["results"]


def tracking(conn, today):
    enabled = db.get(conn, "usefulness_enabled", True)
    since = db.get(conn, "usefulness_since", str(today) if enabled else None)
    until = (
        today
        if enabled
        else date.fromisoformat(db.get(conn, "usefulness_paused", str(today)))
    )
    return {
        "enabled": enabled,
        "since": since,
        "days": max(0, (until - date.fromisoformat(since)).days) if since else 0,
        "required": DAYS,
    }


def usage(conn, today):
    span = (str(today - (DAYS - 1) * DAY), str(today))
    opened = {
        row["feature"]: row
        for row in conn.execute(
            """SELECT feature,sum(day>=?) AS days,max(day) AS last
               FROM opened_days WHERE day<=? GROUP BY feature""",
            span,
        )
    }
    features = [
        {
            "key": key,
            "name": name,
            "days": opened[key]["days"] if key in opened else 0,
            "last": opened[key]["last"] if key in opened else None,
        }
        for key, name in FEATURES.items()
    ]
    ask = dict.fromkeys(ASK_OUTCOMES, 0)
    ask.update(
        conn.execute(
            """SELECT outcome,sum(count) FROM ask_outcomes
               WHERE day BETWEEN ? AND ? GROUP BY outcome""",
            span,
        )
    )
    outcomes = dict.fromkeys(("changed", "informed", "unhelpful"), 0)
    outcomes.update(
        conn.execute(
            """SELECT outcome,count(*) FROM feedback
               WHERE day BETWEEN ? AND ? GROUP BY outcome""",
            span,
        )
    )
    return {
        "tracking": tracking(conn, today),
        "features": sorted(features, key=lambda f: -f["days"]),
        "ask": ask,
        "outcomes": outcomes,
        "feedback": [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM feedback ORDER BY day DESC,id DESC LIMIT 30"
            )
        ],
    }


@router.get("")
def overview():
    with db.connect() as conn:
        conn.execute("BEGIN")
        today = date.today()
        points, questions, entries = history(conn, last_completed_day(today))
        hidden = db.get(conn, "hidden_questions", [])
        return {
            "history": points,
            "questions": [{**q, "hidden": q["key"] in hidden} for q in questions],
            "limits": entries,
            **usage(conn, today),
        }


@router.post("/use")
def use(data: Use):
    if data.feature not in FEATURES:
        raise HTTPException(422, "Unknown feature.")
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        today = date.today().isoformat()
        if recording(conn, today):
            conn.execute(
                "INSERT OR IGNORE INTO opened_days VALUES(?,?)", (data.feature, today)
            )
    return {"feature": data.feature}


@router.put("/settings")
def settings(data: Tracking):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        if data.enabled != db.get(conn, "usefulness_enabled", True):
            db.put(conn, "usefulness_enabled", data.enabled)
            key = "usefulness_since" if data.enabled else "usefulness_paused"
            db.put(conn, key, str(date.today()))
    return data


@router.put("/hidden")
def hide(data: Hidden):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        hidden = set(db.get(conn, "hidden_questions", []))
        stamp = conn.execute("SELECT stamp FROM insight_revision").fetchone()[0]
        if data.key not in hidden and not cached_question(stamp, data.key):
            _, questions, _ = history(conn, last_completed_day())
            if not any(q["key"] == data.key for q in questions):
                raise HTTPException(422, "Unknown automatic question.")
        if data.hidden:
            hidden.add(data.key)
        else:
            hidden.discard(data.key)
        db.put(conn, "hidden_questions", sorted(hidden))
    return data


@router.post("/feedback")
def rate(data: Feedback):
    with db.connect() as conn:
        row = conn.execute(
            """INSERT INTO feedback(source,key,day,title,outcome,note)
               VALUES(:source,:key,:day,:title,:outcome,:note)
               ON CONFLICT(source,key,day) DO UPDATE SET
               title=excluded.title,outcome=excluded.outcome,note=excluded.note
               RETURNING *""",
            {**data.model_dump(), "day": str(date.today())},
        ).fetchone()
        return dict(row)


@router.delete("/feedback/{id}")
def remove(id: int = Path(ge=1, le=2**63 - 1)):
    with db.connect() as conn:
        if not conn.execute("DELETE FROM feedback WHERE id=?", (id,)).rowcount:
            raise HTTPException(404, "Feedback not found.")
    return {"deleted": id}


@router.delete("")
def clear():
    with db.connect() as conn:
        conn.execute("DELETE FROM opened_days")
        conn.execute("DELETE FROM ask_outcomes")
        conn.execute("DELETE FROM feedback")
        conn.execute(
            "DELETE FROM meta WHERE key IN ('usefulness_since','usefulness_paused')"
        )
    return {"cleared": True}
