"""A single in-process local sync worker, shared by timer and manual requests."""

import json
from datetime import date, timedelta
from threading import Event, Lock, Thread

from . import db
from .activities import issue, sync_activities
from .garmin import Garmin, GarminError, read_key
from .health import sync_health


def health_coverage(conn):
    """Report contiguous gaps within observed history, separately from sparse metrics."""
    daily = {
        "sleep": "Sleep",
        "hrv": "HRV",
        "resting": "Resting HR",
        "battery": "Body Battery",
        "steps": "Steps",
        "stress": "Stress",
    }
    counts = dict.fromkeys([*daily, "spo2", "hydration"], 0)
    gaps = []
    previous = None
    missing = 0
    for stamp, body in conn.execute("SELECT day,metrics FROM days ORDER BY day"):
        day = date.fromisoformat(stamp)
        if previous and (day - previous).days > 1:
            missing += (day - previous).days - 1
            gaps.append(
                {
                    "from": (previous + timedelta(days=1)).isoformat(),
                    "to": (day - timedelta(days=1)).isoformat(),
                    "missing": ["No daily measurements"],
                }
            )
        metrics = json.loads(body)
        for key in counts:
            counts[key] += int(metrics.get(key) is not None)
        absent = [name for key, name in daily.items() if metrics.get(key) is None]
        if absent:
            if (
                gaps
                and gaps[-1]["missing"] == absent
                and previous
                and gaps[-1]["to"] == previous.isoformat()
            ):
                gaps[-1]["to"] = stamp
            else:
                gaps.append({"from": stamp, "to": stamp, "missing": absent})
        previous = day
    return {"coverage": counts, "missingDates": missing, "gaps": gaps}


class Sync:
    def __init__(self):
        self.lock = Lock()
        self.stop = Event()
        self.phase = ""
        self.thread = None

    def report(self, phase):
        self.phase = phase
        if self.stop.is_set():
            raise InterruptedError

    def trigger(self, force=False):
        if not read_key() or not self.lock.acquire(blocking=False):
            return False
        self.thread = Thread(target=self.run, args=(force,), daemon=True)
        self.thread.start()
        return True

    def run(self, force):
        api = Garmin(read_key(), self.report, sleep=self.wait)
        try:
            self.report("Connecting to Garmin")
            with db.connect() as conn:
                with conn:
                    db.put(conn, "started", db.now())
                    conn.execute("DELETE FROM issues WHERE item='Sync'")
                try:
                    count = sync_activities(conn, api, self.report)
                    sync_health(conn, api, self.report, force)
                    db.put(conn, "updated", count)
                    db.put(conn, "finished", db.now())
                    if not conn.execute("SELECT 1 FROM issues LIMIT 1").fetchone():
                        db.put(conn, "success", db.now())
                except Exception as error:  # noqa: BLE001 - sanitize all worker failures
                    message = (
                        "Sync interrupted"
                        if isinstance(error, InterruptedError)
                        else "Unexpected sync error · " + type(error).__name__
                    )
                    if isinstance(error, GarminError):
                        message = (
                            "Check GARMIN_API_KEY in .env"
                            if error.status in (401, 403)
                            else str(error)
                        )
                    issue(conn, "Sync", message)
        finally:
            api.close()
            self.phase = ""
            self.lock.release()

    def wait(self, seconds):
        if self.stop.wait(seconds):
            raise InterruptedError

    def schedule(self):
        while not self.stop.is_set():
            self.trigger()
            self.stop.wait(3600)

    def status(self, conn):
        summary = dict(
            conn.execute("""SELECT count(*) AS activities,
            count(CASE WHEN fit_status='Imported' THEN 1 END) AS fit FROM sources""").fetchone()
        )
        data = dict(
            conn.execute("""SELECT count(*) AS sessions, min(substr(start,1,10)) AS first,
            max(substr(start,1,10)) AS last, count(CASE WHEN json_extract(stats,'$.hr') IS NULL THEN 1 END) AS noHR,
            count(CASE WHEN histogram='{}' THEN 1 END) AS noSeries FROM sessions""").fetchone()
        )
        health = dict(
            conn.execute(
                "SELECT COUNT(*) AS days,min(day) AS healthFirst,max(day) AS healthLast FROM days"
            ).fetchone()
        )
        issues = [
            dict(r) for r in conn.execute("SELECT * FROM issues ORDER BY at DESC")
        ]
        feeds = [
            dict(r)
            for r in conn.execute(
                "SELECT kind,count(*) AS windows,max(checked) AS checked FROM wellness GROUP BY kind"
            )
        ]
        return dict(
            **summary,
            **data,
            **health,
            **health_coverage(conn),
            issues=issues,
            feeds=feeds,
            configured=bool(read_key()),
            running=self.lock.locked(),
            phase=self.phase,
            started=db.get(conn, "started"),
            finished=db.get(conn, "finished"),
            success=db.get(conn, "success"),
            updated=db.get(conn, "updated"),
        )
