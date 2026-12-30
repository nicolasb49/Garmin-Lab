"""One private SQLite file. Raw responses are never served to the browser."""

import json
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime

from .garmin import ROOT

DATABASE = ROOT / "private" / "lab.sqlite3"


def now():
    return datetime.now(UTC).isoformat(timespec="seconds")


def encode(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False, sort_keys=True)


@contextmanager
def connect():
    DATABASE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    conn = sqlite3.connect(DATABASE, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        with conn:
            yield conn
    finally:
        conn.close()


def init_observations(db):
    """Keep earlier timing details as history, but give each rating a fixed local day."""
    legacy = any(
        row["name"] == "session_id"
        for row in db.execute("PRAGMA table_info(observations)")
    )
    if legacy:
        db.execute("DROP VIEW IF EXISTS symptom_days")
        db.execute("ALTER TABLE observations RENAME TO old_observations")
    db.execute("""CREATE TABLE IF NOT EXISTS observations(
        id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL,
        region INTEGER NOT NULL REFERENCES recovery_labels(id),
        symptom INTEGER NOT NULL REFERENCES recovery_labels(id),
        level INTEGER NOT NULL CHECK(level BETWEEN 0 AND 10),
        notes TEXT NOT NULL, phase TEXT NOT NULL DEFAULT 'daily', observed_at TEXT)""")
    if legacy:
        # Match the dates previously shown in Recovery, including moved or missing sessions.
        db.execute("""INSERT INTO observations(id,day,region,symptom,level,notes,phase,observed_at)
            SELECT o.id, CASE WHEN o.phase IN ('before','during','after')
                THEN coalesce(substr(s.start,1,10),substr(m.start,1,10),o.day)
                ELSE o.day END, o.region,o.symptom,o.level,o.notes,o.phase,o.observed_at
            FROM old_observations o
            LEFT JOIN sessions s ON s.id=o.session_id
            LEFT JOIN manual_strength m ON m.id=o.session_id""")
        db.execute("DROP TABLE old_observations")
        db.execute("""INSERT OR IGNORE INTO check_ins(day,notes)
                      SELECT DISTINCT day,'' FROM observations""")
        db.execute("UPDATE insight_revision SET stamp=hex(randomblob(16)) WHERE id=1")
    db.execute("CREATE INDEX IF NOT EXISTS observation_day ON observations(day)")
    # One value per complaint and day. Ratings around training add detail and only
    # count when the day itself has no rating, so days stay comparable.
    db.execute("""CREATE VIEW IF NOT EXISTS symptom_days AS
        SELECT day,region,symptom,
            coalesce(max(CASE WHEN phase='daily' THEN level END),max(level)) AS level
        FROM observations GROUP BY day,region,symptom""")


def init():
    from .priorities import migrate_profile

    with connect() as db:
        db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sources(
            id INTEGER PRIMARY KEY, summary TEXT NOT NULL, detail TEXT, workouts TEXT,
            original BLOB, fit_status TEXT NOT NULL, checked TEXT);
        CREATE TABLE IF NOT EXISTS sessions(
            id TEXT PRIMARY KEY, source INTEGER REFERENCES sources(id) ON DELETE CASCADE,
            start TEXT NOT NULL, sport TEXT NOT NULL, name TEXT NOT NULL, duration REAL, distance REAL,
            stats TEXT NOT NULL, histogram TEXT NOT NULL, series BLOB, laps TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS sessions_start ON sessions(start);
        CREATE TABLE IF NOT EXISTS wellness(
            kind TEXT, start TEXT, end TEXT, payload BLOB, checked TEXT NOT NULL,
            PRIMARY KEY(kind,start,end));
        CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, metrics TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS issues(
            item TEXT PRIMARY KEY,message TEXT NOT NULL,at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS plans(
            id INTEGER PRIMARY KEY, day TEXT NOT NULL, body TEXT NOT NULL);

        -- Garmin refresh replaces sessions. Never cascade local data from them.
        CREATE TABLE IF NOT EXISTS manual_strength(
            id TEXT PRIMARY KEY, start TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL, duration INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS strength_entries(
            session_id TEXT PRIMARY KEY, exercises TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS strength_templates(
            id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE NOT NULL,
            exercises TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS journals(
            session_id TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS weekly_reviews(
            ending TEXT PRIMARY KEY, body TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS brick_links(
            run_id TEXT PRIMARY KEY, ride_id TEXT NOT NULL,
            decision TEXT NOT NULL CHECK(decision IN ('confirmed','excluded')));
        CREATE UNIQUE INDEX IF NOT EXISTS confirmed_brick_ride
            ON brick_links(ride_id) WHERE decision='confirmed';

        CREATE TABLE IF NOT EXISTS recovery_labels(
            id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('region','symptom')),
            name TEXT NOT NULL COLLATE NOCASE, active INTEGER NOT NULL DEFAULT 1,
            UNIQUE(kind,name));
        CREATE TABLE IF NOT EXISTS check_ins(
            day TEXT PRIMARY KEY, wellbeing INTEGER CHECK(wellbeing BETWEEN 1 AND 5),
            fatigue INTEGER CHECK(fatigue BETWEEN 1 AND 5), notes TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS rehab(
            id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL,
            kind TEXT NOT NULL, minutes INTEGER, notes TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS rehab_day ON rehab(day);
        CREATE TABLE IF NOT EXISTS opened_days(
            feature TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(feature,day));
        CREATE TABLE IF NOT EXISTS ask_outcomes(
            day TEXT NOT NULL, outcome TEXT NOT NULL, count INTEGER NOT NULL,
            PRIMARY KEY(day,outcome));
        CREATE TABLE IF NOT EXISTS feedback(
            id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, key TEXT NOT NULL,
            day TEXT NOT NULL, title TEXT NOT NULL, outcome TEXT NOT NULL, note TEXT NOT NULL,
            UNIQUE(source,key,day));
        CREATE TABLE IF NOT EXISTS insight_revision(
            id INTEGER PRIMARY KEY CHECK(id=1), stamp TEXT NOT NULL);
        INSERT OR IGNORE INTO insight_revision VALUES(1,hex(randomblob(16)));

        CREATE VIEW IF NOT EXISTS training_sessions AS
            SELECT s.id,s.name,s.start,s.sport,s.duration,s.distance,s.stats,
                s.histogram,s.laps,s.series,g.fit_status,e.exercises,
                CASE WHEN e.session_id IS NULL THEN 'garmin' ELSE 'enriched' END AS origin
            FROM sessions s JOIN sources g ON s.source=g.id
            LEFT JOIN strength_entries e ON e.session_id=s.id AND s.sport='strength'
            UNION ALL
            SELECT m.id,m.name,m.start,'strength',m.duration,NULL,'{}','{}',
                '[]',NULL,'Manual',e.exercises,'manual'
            FROM manual_strength m JOIN strength_entries e ON e.session_id=m.id;
        """)
        db.execute("BEGIN IMMEDIATE")
        init_observations(db)
        # Transactional invalidation includes refresh jobs and other SQLite connections.
        for table in (
            "sessions",
            "days",
            "journals",
            "strength_entries",
            "manual_strength",
            "observations",
            "check_ins",
            "recovery_labels",
            "rehab",
            "meta",
        ):
            for event in ("INSERT", "UPDATE", "DELETE"):
                key = "OLD.key" if event == "DELETE" else "NEW.key"
                when = ""
                if table == "meta":
                    when = (
                        f"WHEN {key} IN ('profile','recovery_goals','insight_settings')"
                    )
                db.execute(f"""CREATE TRIGGER IF NOT EXISTS insight_{table}_{event}
                    AFTER {event} ON {table} {when} BEGIN
                    UPDATE insight_revision SET stamp=hex(randomblob(16)) WHERE id=1;
                    END""")
        migrate_profile(db)
        if not db.execute("SELECT 1 FROM recovery_labels LIMIT 1").fetchone():
            db.executemany(
                "INSERT OR IGNORE INTO recovery_labels(kind,name) VALUES(?,?)",
                [
                    ("region", "Lower back"),
                    ("region", "Left calf"),
                    ("region", "Right calf"),
                    ("symptom", "Pain"),
                    ("symptom", "Tightness"),
                    ("symptom", "Soreness"),
                ],
            )
        DATABASE.chmod(0o600)


def get(db, key, default=None):
    row = db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else default


def put(db, key, value):
    db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, encode(value)))
