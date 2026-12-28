"""Local API. The cache holds one database revision and date range in RAM only."""

from datetime import date, timedelta
from threading import RLock

from fastapi import APIRouter, HTTPException
from fastapi import Query as Param

from .. import db, priorities
from ..review import DEFAULT_WEEKS, last_completed_day
from .catalog import Query, Settings, describe
from .data import DAY, prepare
from .engine import evaluate, screen, summarize
from .observations import observations

router = APIRouter(prefix="/api/insights")
_lock = RLock()
_cache = {}


def snapshot(end, weeks):
    end = end or last_completed_day()
    if end >= date.today() or end.year < 1990 or not 4 <= weeks <= 260:
        raise HTTPException(422, "Choose a completed date and 4–260 weeks.")
    start = end - timedelta(weeks=weeks) + DAY
    with _lock, db.connect() as conn:
        conn.execute("BEGIN")
        stamp = conn.execute("SELECT stamp FROM insight_revision").fetchone()[0]
        settings = Settings.model_validate(db.get(conn, "insight_settings", {}))
        goals = priorities.goals(conn)
        key = (db.DATABASE, stamp, start, end)
        if _cache.get("key") != key:
            data = prepare(conn, start, end)
            _cache.clear()
            _cache.update(key=key, data=data)
        hidden = db.get(conn, "hidden_questions", [])
        return _cache["data"], stamp, settings, goals, hidden


def cached_question(stamp, key):
    """A question may be on screen for a period other than the latest 12 weeks."""
    with _lock:
        return _cache.get("key", ())[:2] == (db.DATABASE, stamp) and any(
            r["key"] == key for r in _cache.get("results", [])
        )


def screened(data, settings, hidden):
    key = (settings.minimum, settings.coverage)
    with _lock:
        if _cache.get("data") is data and _cache.get("thresholds") == key:
            results = _cache["results"]
        else:
            results = screen(data, settings)
            if _cache.get("data") is data:
                _cache.update(thresholds=key, results=results)
        return [{**r, "hidden": r["key"] in hidden} for r in results]


def period(data, stamp):
    return {
        "start": data.start,
        "end": data.end,
        "revision": stamp,
        "method": "1.2",
        "recentFrom": data.split,
    }


@router.get("")
def overview(weeks: int = DEFAULT_WEEKS, end: date | None = None):
    data, stamp, settings, goals, hidden = snapshot(end, weeks)
    focus = priorities.resolve(goals, settings.focus)
    order = priorities.topic_order(focus)
    return {
        **period(data, stamp),
        **summarize(screened(data, settings, hidden), order),
        "observations": observations(data, order),
        "recordedDays": sum(
            bool(data.daily.get(d) or data.sessions.get(d)) for d in data.dates()
        ),
        **describe(data),
        "settings": {**settings.model_dump(), "focus": focus},
        "topics": priorities.FOCUS,
        "goals": goals,
        "order": order,
    }


@router.get("/questions/{index}")
def question(
    index: int,
    revision: str = Param(min_length=1),
    weeks: int = DEFAULT_WEEKS,
    end: date | None = None,
):
    data, stamp, settings, _, hidden = snapshot(end, weeks)
    if revision != stamp:
        raise HTTPException(
            409, "The log changed. Refresh Insights to use the latest data."
        )
    results = screened(data, settings, hidden)
    if not 0 <= index < len(results):
        raise HTTPException(404, "Unknown comparison.")
    return {**period(data, stamp), **results[index]}


@router.post("/explore")
def explore(query: Query, weeks: int = DEFAULT_WEEKS, end: date | None = None):
    data, stamp, settings, _, _ = snapshot(end, weeks)
    try:
        return {**period(data, stamp), **evaluate(data, query, settings)}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None


@router.put("/settings")
def save_settings(settings: Settings):
    with db.connect() as conn:
        conn.execute("BEGIN IMMEDIATE")
        goals = priorities.goals(conn)
        if "focus" not in settings.model_fields_set:
            stored = db.get(conn, "insight_settings", {}).get("focus", {})
            settings.focus = {g: stored[g] for g in goals if g in stored}
        if any(
            goal not in goals or key not in priorities.FOCUS
            for goal, key in settings.focus.items()
        ):
            raise HTTPException(422, "Choose an analysis area for a current goal.")
        db.put(conn, "insight_settings", settings.model_dump())
    return settings
