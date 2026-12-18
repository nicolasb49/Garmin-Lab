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

from . import db
from .activities import refresh_analysis
from .comparison import compare, selected_sessions
from .garmin import ROOT
from .metrics import calculate, weekly
from .planning import Plan, Profile
from .review import review
from .sync import Sync

sync = Sync()


@asynccontextmanager
async def lifespan(app):
    db.init()
    with db.connect() as conn:
        refresh_analysis(conn)
    sync.stop.clear()
    timer = Thread(target=sync.schedule, daemon=True)
    timer.start()
    yield
    sync.stop.set()
    timer.join(timeout=2)
    if sync.thread:
        sync.thread.join(timeout=3)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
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


def sessions(conn, profile):
    rows = conn.execute("""SELECT s.id,s.name,s.start,s.sport,s.duration,s.distance,s.stats,s.histogram,g.fit_status
        FROM sessions s JOIN sources g ON s.source=g.id ORDER BY start DESC""")
    for row in rows:
        rec = dict(row)
        rec.update(
            calculate(
                rec["sport"],
                rec["duration"],
                rec["distance"],
                json.loads(rec.pop("stats")),
                json.loads(rec.pop("histogram")),
                profile,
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
        profile = db.get(conn, "profile", Profile().model_dump())
        plans = [
            dict(id=r["id"], **json.loads(r["body"]))
            for r in conn.execute("SELECT * FROM plans ORDER BY day,id")
        ]
        return {
            "profile": profile,
            "plans": plans,
            "activities": list(sessions(conn, profile)),
            "days": days(conn),
        }


@app.get("/api/review")
def training_review(end: date | None = None):
    last = date.today() - timedelta(days=1)
    if end and (end > last or end.year < 1990):
        raise HTTPException(422, "Choose a completed date from 1990 onwards")
    with db.connect() as conn:
        return review(
            sessions(conn, db.get(conn, "profile", {})), days(conn), end or last
        )


@app.get("/api/comparison")
def comparisons(
    sport: Literal["running", "cycling", "swimming", "strength"],
    weeks: Literal["4", "12", "26", "52", "104"],
    mode: Literal["progress", "efficiency"] = "progress",
    match_temperature: bool = False,
):
    today = date.today()
    start = today - timedelta(weeks=int(weeks) - 1, days=today.weekday())
    with db.connect() as conn:
        return compare(
            selected_sessions(conn, sport, start, today),
            mode == "efficiency",
            match_temperature,
        )


@app.get("/api/trends")
def trends(
    sport: Literal["running", "cycling", "swimming", "strength"],
    weeks: Literal["4", "12", "26", "52", "104"],
):
    with db.connect() as conn:
        return weekly(
            list(sessions(conn, db.get(conn, "profile", {}))),
            days(conn),
            sport,
            int(weeks),
            date.today(),
        )


@app.get("/api/activities/{session_id}")
def activity(session_id: str):
    with db.connect() as conn:
        row = conn.execute(
            "SELECT series,laps FROM sessions WHERE id=?", (session_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Session not found")
        series = json.loads(zlib.decompress(row["series"]))
        return {"series": series, "laps": json.loads(row["laps"])}


@app.put("/api/profile")
def profile(data: Profile):
    with db.connect() as conn:
        db.put(conn, "profile", data.model_dump())
    return data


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
