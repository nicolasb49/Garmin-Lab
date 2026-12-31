import json
import zlib
from contextlib import asynccontextmanager
from datetime import date, timedelta
from threading import Thread
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import bricks, css, db, local, moments, priorities, recovery, strength
from .activities import refresh_analysis
from .analyst import weekly as weekly_analyst
from .analyst.chat import router as chat_router
from .analyst.evidence import router as evidence_router
from .analyst.runtime import router as runtime_router
from .comparison import compare, selected_sessions
from .complaints import router as complaints_router
from .cycling import ftp_estimates
from .garmin import ROOT
from .insights.router import router as insights_router
from .metrics import calculate, rows_for, weekly
from .overview import overview
from .planning import Plan, Profile, analysis_profile
from .progress import period_progress, progress, records_for_sport
from .recent_training import recent_training
from .review import DEFAULT_WEEKS, last_completed_day, periods, review
from .same_effort import same_effort
from .swim_progress import swimming_progress
from .sync import Sync
from .usefulness import router as usefulness_router

sync = Sync()


@asynccontextmanager
async def lifespan(app):
    db.init()
    with db.connect() as conn:
        refresh_analysis(conn)
    sync.stop.clear()
    timer = Thread(target=sync.schedule, daemon=True)
    timer.start()
    reviewer = Thread(target=weekly_analyst.schedule, args=(sync,), daemon=True)
    reviewer.start()
    yield
    sync.stop.set()
    timer.join(timeout=2)
    if sync.thread:
        sync.thread.join(timeout=3)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(local.router)
app.include_router(bricks.router)
app.include_router(evidence_router)
app.include_router(runtime_router)
app.include_router(chat_router)
app.include_router(weekly_analyst.router)
app.include_router(recovery.router)
app.include_router(complaints_router)
app.include_router(insights_router)
app.include_router(usefulness_router)
app.add_middleware(
    TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]"]
)


@app.middleware("http")
async def local_only(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        origin = request.headers.get("origin")
        if (
            origin and origin != f"http://{request.headers.get('host')}"
        ) or request.headers.get("sec-fetch-site") == "cross-site":
            return JSONResponse(
                {"detail": "Only same-origin requests are accepted"}, 403
            )
        if request.method != "GET" and request.headers.get("x-lab") != "1":
            return JSONResponse({"detail": "Missing local request header"}, 403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def sessions(conn, profile, ride_estimates=None):
    rows = conn.execute("""SELECT id,name,start,sport,duration,distance,stats,histogram,fit_status,origin,
        exercises, CASE WHEN sport='strength' THEN laps END AS strength_laps,
        EXISTS(SELECT 1 FROM journals WHERE session_id=training_sessions.id) AS hasJournal
        FROM training_sessions ORDER BY start DESC""")
    for row in rows:
        rec = dict(row)
        rec["hasJournal"] = bool(rec["hasJournal"])
        sets = rec.pop("exercises")
        laps = rec.pop("strength_laps")
        stats = json.loads(rec.pop("stats"))
        if ride_estimates and rec["sport"] == "cycling":
            stats.update(ride_estimates.get(rec["id"], {}))
        if rec["sport"] == "strength":
            strength.summary(sets, laps, stats)
        rec.update(
            calculate(
                rec["sport"],
                rec["duration"],
                rec["distance"],
                stats,
                json.loads(rec.pop("histogram")),
                profile,
                day=rec["start"][:10],
            )
        )
        yield rec


def days(conn):
    return [
        dict(day=r["day"], **json.loads(r["metrics"]))
        for r in conn.execute("SELECT * FROM days ORDER BY day DESC")
    ]


@app.get("/api/log")
def log():
    with db.connect() as conn:
        conn.execute("BEGIN")
        profile = analysis_profile(conn)
        # Recheck under the write lock only on expiry or changes to a recording.
        if profile["cssHistory"] and profile["cssHistory"] != db.get(
            conn, "css_history", []
        ):
            conn.rollback()
            with conn:
                conn.execute("BEGIN IMMEDIATE")
                css.history(conn, date.today(), save=True)
            conn.execute("BEGIN")
            profile = analysis_profile(conn)
        profile["cyclingFtp"], estimates = ftp_estimates(conn, date.today())
        linked = bricks.linked_sessions(conn)
        plans = [
            dict(id=r["id"], **json.loads(r["body"]))
            for r in conn.execute("SELECT * FROM plans ORDER BY day,id")
        ]
        return {
            "profile": profile,
            "plans": plans,
            "activities": [
                {**a, "brickPartner": linked[a["id"]]} if a["id"] in linked else a
                for a in sessions(conn, profile, estimates)
            ],
            "days": days(conn),
        }


@app.get("/api/overview")
def dashboard():
    with db.connect() as conn:
        conn.execute("BEGIN")
        return overview(conn, days(conn), date.today())


@app.get("/api/recent-training")
def last_seven_days():
    with db.connect() as conn:
        conn.execute("BEGIN")
        return recent_training(conn, date.today())


@app.get("/api/progress")
def training_progress(
    weeks: Literal["4", "12", "26", "52", "104"] = "12", end: date | None = None
):
    if end and (end > date.today() or end.year < 1990):
        raise HTTPException(422, "Choose a date through today")
    with db.connect() as conn:
        conn.execute("BEGIN")
        today = date.today()
        return progress(
            conn,
            days(conn),
            end or last_completed_day(today),
            int(weeks),
            records_end=end or today,
        )


@app.get("/api/progress/swimming")
def swimming_development(weeks: Literal["4", "12", "26", "52", "104"] = "12"):
    with db.connect() as conn:
        conn.execute("BEGIN")
        today = date.today()
        return swimming_progress(
            conn, days(conn), last_completed_day(today), int(weeks), records_end=today
        )


@app.get("/api/progress/return")
def sport_return(sport: Literal["running", "cycling", "swimming", "strength"]):
    with db.connect() as conn:
        conn.execute("BEGIN")
        return moments.sport_return(conn, days(conn), sport, last_completed_day())


@app.get("/api/progress/effort")
def output_at_the_same_heart_rate(sport: Literal["running", "cycling", "swimming"]):
    with db.connect() as conn:
        conn.execute("BEGIN")
        return same_effort(conn, days(conn), sport, last_completed_day())


@app.get("/api/progress/records")
def benchmark_records(sport: Literal["running", "cycling", "swimming", "strength"]):
    with db.connect() as conn:
        return records_for_sport(conn, sport, date.today())


@app.get("/api/timeline/events")
def timeline_events(
    weeks: Literal["4", "12", "26", "52", "104"] = "12", end: date | None = None
):
    last = end or last_completed_day()
    if last > date.today() or last.year < 1990:
        raise HTTPException(422, "Choose a date through today")
    start = last - timedelta(weeks=int(weeks)) + timedelta(days=1)
    # Events always describe completed days, even in a range through today.
    last = min(last, last_completed_day())
    with db.connect() as conn:
        conn.execute("BEGIN")
        return moments.discover(conn, days(conn), start, last)


@app.get("/api/timeline")
def timeline(
    sport: Literal["running", "cycling", "swimming", "strength"],
    start: date,
    end: date,
    previous: date | None = None,
):
    length = (end - start).days + 1
    if start.year < 1990 or end > date.today() or not 1 <= length <= 728:
        raise HTTPException(422, "Select up to 104 weeks through today")
    previous = previous or start - timedelta(days=length)
    if previous.year < 1990 or (start - previous).days < length:
        raise HTTPException(422, "Choose an earlier, non-overlapping comparison period")
    with db.connect() as conn:
        conn.execute("BEGIN")
        result = period_progress(conn, days(conn), previous, start, end, (sport,))
        del result["heat"], result["weeks"]
        return result


@app.get("/api/review")
def training_review(end: date | None = None):
    last = last_completed_day()
    if end and (end > last or end.year < 1990):
        raise HTTPException(422, "Choose a completed date from 1990 onwards")
    with db.connect() as conn:
        conn.execute("BEGIN")
        through = end or last
        first, _ = periods(through, DEFAULT_WEEKS)
        return {
            **review(rows_for(conn, first, through), days(conn), through),
            "priorities": priorities.current(conn),
        }


@app.get("/api/comparison")
def comparisons(
    sport: Literal["running", "cycling", "swimming", "strength"],
    weeks: Literal["4", "12", "26", "52", "104"],
    mode: Literal["progress", "efficiency"] = "progress",
    match_temperature: bool = False,
):
    today = date.today()
    end = last_completed_day(today)
    start, split = periods(end, int(weeks))
    with db.connect() as conn:
        result = compare(
            selected_sessions(conn, sport, start, end),
            mode == "efficiency",
            match_temperature,
            split=str(split),
        )
        if sport == "strength" and mode == "progress":
            result["records"] = strength.records(
                selected_sessions(conn, sport, date.min, today)
            )
        return result


@app.get("/api/trends")
def trends(
    sport: Literal["running", "cycling", "swimming", "strength"],
    weeks: Literal["4", "12", "26", "52", "104"],
):
    with db.connect() as conn:
        return weekly(
            list(sessions(conn, analysis_profile(conn))),
            days(conn),
            sport,
            int(weeks),
            date.today(),
        )


@app.get("/api/activities/{session_id}")
def activity(session_id: str):
    with db.connect() as conn:
        row = conn.execute(
            "SELECT series,laps FROM training_sessions WHERE id=?", (session_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Session not found")
        series = json.loads(zlib.decompress(row["series"])) if row["series"] else []
        return {"series": series, "laps": json.loads(row["laps"])}


@app.put("/api/profile")
def profile(data: Profile):
    with db.connect() as conn:
        # Power reconstruction is independent of the profile. Keep it outside the write lock.
        automatic, _ = ftp_estimates(conn, date.today())
        conn.execute("BEGIN IMMEDIATE")
        if data.ftp is not None:
            history = db.get(conn, "ftp_history", {})
            last = history[max(history)] if history else None
            if data.ftp != last or data.ftp != db.get(conn, "profile", {}).get("ftp"):
                history[date.today().isoformat()] = data.ftp
                db.put(conn, "ftp_history", history)
        db.put(conn, "profile", data.model_dump())
        result = analysis_profile(conn)
        result["cyclingFtp"] = automatic
        return result


@app.post("/api/plans")
def create(data: Plan):
    with db.connect() as conn:
        result = conn.execute(
            "INSERT INTO plans(day,body) VALUES (?,?)",
            (data.day.isoformat(), db.encode(data.record())),
        )
        return {"id": result.lastrowid}


@app.put("/api/plans/{plan_id}")
def update(plan_id: int, data: Plan):
    with db.connect() as conn:
        if not conn.execute(
            "UPDATE plans SET day=?,body=? WHERE id=?",
            (data.day.isoformat(), db.encode(data.record()), plan_id),
        ).rowcount:
            raise HTTPException(404, "Plan not found")
        return {"id": plan_id}


@app.delete("/api/plans/{plan_id}")
def delete(plan_id: int):
    with db.connect() as conn:
        if not conn.execute("DELETE FROM plans WHERE id=?", (plan_id,)).rowcount:
            raise HTTPException(404, "Plan not found")
        return {"deleted": plan_id}


@app.get("/api/status")
def status():
    with db.connect() as conn:
        return sync.status(conn)


@app.post("/api/sync")
def trigger():
    if not sync.trigger(force=True):
        raise HTTPException(409, "Sync already running or key missing")
    return {"running": True}


dist = ROOT / "web" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True))
