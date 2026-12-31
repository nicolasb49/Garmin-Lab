"""Pain the day after each kind of training, by one rule on every page."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app

client = TestClient(app, base_url="http://127.0.0.1")
SQUAT, PRESS = "Squat", "Bench press"


def ago(n):
    return str(date.today() - timedelta(days=n))


def board():
    return client.get("/api/overview").json()["training"]


def rows():
    return {r["kind"]: r for r in board()["rows"]}


def synced(c, *days):
    c.executemany("INSERT INTO days VALUES(?,'{}')", [(ago(n),) for n in days])


def rate(c, levels, region=1):
    """Levels from the oldest day through today. None leaves a date unrated."""
    for i, level in enumerate(reversed(levels)):
        if level is not None:
            c.execute(
                """INSERT INTO observations(day,region,symptom,level,phase,notes)
                   VALUES(?,?,4,?,'daily','')""",
                (ago(i), region, level),
            )


def session(c, n, sport, seconds=1800):
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?,?,'Session',?,NULL,'{}','{}',NULL,'[]')",
        (f"{sport}-{source}", source, ago(n), sport, seconds),
    )


def lift(c, n, *names):
    start = ago(n) + ("T08:00" if names == (SQUAT,) else "T18:00")
    sets = [{"name": name, "notes": "", "sets": [{"reps": 5}]} for name in names]
    c.execute("INSERT INTO manual_strength VALUES(?,?,'Workout',3600)", (start, start))
    c.execute("INSERT INTO strength_entries VALUES(?,?)", (start, db.encode(sets)))


def test_each_kind_of_training_meets_the_complaint_that_hurts_most():
    with db.connect() as c:
        rate(c, [0, 2, 2, 4, 1, 1, 1, 3])
        rate(c, [9, None, None, None, None, None, None, 0], region=2)
        lift(c, 5, SQUAT)
        lift(c, 1, SQUAT)
        session(c, 1, "swimming", 1200)
        session(c, 1, "swimming", 600)
        lift(c, 3, PRESS)
        session(c, 13, "running", None)
        session(c, 14, "cycling")
    result = board()
    assert result["complaint"] == {"key": "1-4", "name": "Lower back · Pain"}
    assert result["days"] == [ago(n) for n in range(13, -1, -1)]
    # The ride fell on the day before the grid starts.
    assert [r["kind"] for r in result["rows"]] == [
        "lower",
        "upper",
        "swimming",
        "running",
    ]
    lower, upper, swim, run = result["rows"]
    assert lower["after"] == {
        "days": 2,
        "worse": 2,
        "same": 0,
        "better": 0,
        "shared": 1,
    }
    assert upper["after"] == {
        "days": 1,
        "worse": 0,
        "same": 0,
        "better": 1,
        "shared": 0,
    }
    assert swim["after"]["worse"] == swim["after"]["shared"] == 1
    assert swim["seconds"][-2] == 1800 and swim["seconds"].count(None) == 13
    # A session without a time stays visible. Without ratings there is nothing to count.
    assert run["seconds"][0] == 0 and run["after"] is None


def test_every_page_counts_the_day_after_alike():
    with db.connect() as c:
        synced(c, *range(12))
        rate(c, [1, 3, 2, 2, 4, 0, 1, 1, 5, 2])
        lift(c, 7, SQUAT)
        lift(c, 7, PRESS)
        lift(c, 5, SQUAT, PRESS)
        session(c, 5, "soccer")
        session(c, 3, "running")
        session(c, 2, "swimming")
    insights = client.get("/api/complaints").json()["changes"]
    overview = [r for r in board()["rows"] if r["after"]]
    assert [{"kind": r["kind"], **r["after"]} for r in overview] == insights
    names = {
        "Kraft · Unterkörper": "lower",
        "Kraft · Oberkörper": "upper",
        "Kraft · Gemischt": "mixed",
        "Fußball": "football",
        "Laufen": "running",
        "Schwimmen": "swimming",
        "Ohne Training": "rest",
    }
    report = client.get("/api/recovery/physio").json()["glance"]["response"]["rows"]
    assert {names[r["name"]]: (r["higher"], r["same"], r["lower"]) for r in report} == {
        r["kind"]: (r["worse"], r["same"], r["better"]) for r in insights
    }


def test_rest_needs_a_synced_date_and_never_includes_today():
    with db.connect() as c:
        synced(c, 0, 1, 2, 4)
        rate(c, [2, None, 1, 0, 0])
        session(c, 2, "running")
    rest = rows()["rest"]
    assert [ago(13 - i) for i, s in enumerate(rest["seconds"]) if s == 0] == [
        ago(4),
        ago(1),
    ]
    # Day 3 has no daily record, so it is a gap rather than a rest day.
    assert rest["after"] == {"days": 1, "worse": 0, "same": 0, "better": 1, "shared": 0}


@pytest.mark.parametrize("rated", [False, True])
def test_training_stands_alone_without_a_recent_complaint(rated):
    with db.connect() as c:
        session(c, 9, "swimming")
        if rated:
            rate(c, [3, 5, 5, *[None] * 8])
    result = board()
    assert result["complaint"] is None
    assert [r["after"] for r in result["rows"]] == [None]


def test_only_twelve_weeks_count():
    with db.connect() as c:
        for n in (84, 83, 1):
            session(c, n, "running")
        for n, level in ((85, 0), (84, 0), (83, 5), (82, 5), (2, 3), (0, 1)):
            c.execute(
                """INSERT INTO observations(day,region,symptom,level,phase,notes)
                   VALUES(?,1,4,?,'daily','')""",
                (ago(n), level),
            )
    assert board()["since"] == ago(83)
    after = rows()["running"]["after"]
    assert (after["days"], after["worse"], after["better"]) == (2, 1, 1)
