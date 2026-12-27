"""One private snapshot for each completed Monday–Sunday week."""

import json
import logging
from datetime import date
from threading import Lock

from fastapi import APIRouter, HTTPException

from .. import db
from ..moments import DAY, SPORTS, link, performance
from ..planning import Input
from ..progress import period_progress
from ..review import DEFAULT_WEEKS, periods
from ..trends import representative
from .evidence import Focus, effort, fact, report
from .runtime import interpret, preferences

router = APIRouter(prefix="/api/analyst/weeks")
lock = Lock()


def completed(today):
    return today - (today.weekday() + 1) * DAY


def weekly_data(conn, end):
    q = Focus(topic="weekly", start=end - 6 * DAY, end=end)
    result = report(conn, q)
    # A weekly change in time and a six-week change in performance have
    # different evidence requirements. Label and link their windows separately.
    days = [
        {"day": r["day"], **json.loads(r["metrics"])}
        for r in conn.execute("SELECT day,metrics FROM days")
    ]
    previous, recent = periods(end, DEFAULT_WEEKS)
    comparison = period_progress(conn, days, previous, recent, end, SPORTS)
    for sport, groups in comparison["sports"].items():
        g = representative(groups)
        if not g:
            continue
        result["facts"].append(
            fact(
                f"{sport.title()} · last six weeks vs preceding six",
                performance(g),
                link(
                    sport,
                    previous,
                    recent,
                    end,
                    ["performance", "time", "sleep"],
                    g,
                    "sport",
                ),
                [i for p in g["series"] for i in p["ids"]],
                **effort(g, sport, "six_weeks"),
            )
        )
    races = conn.execute(
        "SELECT day,body FROM plans WHERE day>? AND day<=? ORDER BY day",
        (str(end), str(end + 28 * DAY)),
    )
    for row in races:
        plan = json.loads(row["body"])
        if plan.get("kind") == "race":
            result["facts"].append(
                fact(
                    "Upcoming race",
                    f"{row['day']} · {plan.get('sport', '')} · {plan['title']}",
                    "#training",
                    kind="race",
                    day=row["day"],
                )
            )
            break
    for i, f in enumerate(result["facts"]):
        f["id"] = f"F{i + 1}"
    return result


def build(end, *, automatic=False):
    if not lock.acquire(blocking=False):
        if automatic:
            return None
        raise HTTPException(409, "The weekly review is being prepared.")
    try:
        prefs = preferences()
        if automatic and not prefs.weekly:
            return None
        with db.connect() as conn:
            conn.execute("BEGIN")
            if (
                automatic
                and conn.execute(
                    "SELECT 1 FROM weekly_reviews WHERE ending=?", (str(end),)
                ).fetchone()
            ):
                return None
            if (
                automatic
                and not conn.execute(
                    """SELECT 1 FROM training_sessions WHERE start>=? AND start<?
                UNION ALL SELECT 1 FROM days WHERE day>=? AND day<? LIMIT 1""",
                    (str(end - 6 * DAY), str(end + DAY)) * 2,
                ).fetchone()
            ):
                return None
            data = weekly_data(conn, end)
        summary = interpret(
            data,
            "Review the completed week against the preceding week. Include training time, the season priority and one relevant performance or recovery comparison. Respect the separate six-week comparisons.",
            prefs,
        )
        summary["created"] = db.now()
        with db.connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO weekly_reviews(ending,body) VALUES(?,?)",
                (str(end), db.encode(summary)),
            )
        return summary
    finally:
        lock.release()


def schedule(sync):
    """Wait for startup sync. Retry after an empty log or a Monday rollover."""
    while not sync.stop.wait(10):
        if sync.thread and sync.thread.is_alive():
            continue
        try:
            build(completed(date.today()), automatic=True)
        except Exception:  # noqa: BLE001 - isolate the worker without logging health payloads
            logging.getLogger(__name__).warning(
                "Could not prepare weekly review. Retry from Overview."
            )
        if sync.stop.wait(890):
            return


class Week(Input):
    end: date


@router.post("")
def create(q: Week):
    if q.end > completed(date.today()) or q.end.weekday() != 6 or q.end.year < 1991:
        raise HTTPException(422, "Choose a completed Sunday.")
    return build(q.end)


@router.get("")
def archive(end: date | None = None):
    latest = completed(date.today())
    with db.connect() as conn:
        dates = [
            r[0]
            for r in conn.execute(
                "SELECT ending FROM weekly_reviews ORDER BY ending DESC"
            )
        ]
        row = conn.execute(
            "SELECT body FROM weekly_reviews WHERE ending=?", (str(end or latest),)
        ).fetchone()
        return {
            "dates": dates,
            "latest": str(latest),
            "report": json.loads(row[0]) if row else None,
            "busy": lock.locked(),
        }
