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


def init():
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
        """)
        DATABASE.chmod(0o600)


def get(db, key, default=None):
    row = db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
    return json.loads(row[0]) if row else default


def put(db, key, value):
    db.execute("INSERT OR REPLACE INTO meta VALUES (?,?)", (key, encode(value)))
