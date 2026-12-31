"""Running pace at one heart rate, over ordinary weeks and around a break."""

import zlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.running_level import converted

client = TestClient(app, base_url="http://127.0.0.1")
FIT, UNFIT = 0.034, 0.031  # metres per second and beat above resting


def ago(n):
    return str(date.today() - timedelta(days=n))


def level():
    response = client.get("/api/progress/running")
    assert response.is_success
    return response.json()


def overview_row():
    rows = client.get("/api/overview").json()["rows"]
    return next(r for r in rows if r.get("sport") == "running")


def covered(c, days=140, resting=50):
    c.executemany(
        "INSERT INTO days VALUES(?,?)",
        [(ago(n), db.encode({"resting": resting})) for n in range(days)],
    )


def run(c, n, form, hr=140, *, minutes=30, **stats):
    """An even run whose speed follows heart rate above a resting 50."""
    speed = form * (hr - 50)
    samples = [
        {"t": t, "hr": hr, "distance": speed * t, "elevation": 20}
        for t in range(0, minutes * 60 + 1, 10)
    ]
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?,'running','Run',?,?,?,'{}',?,'[]')",
        (
            f"run-{source}",
            source,
            ago(n),
            minutes * 60,
            speed * minutes * 60,
            db.encode({"ascent": 0, **stats}),
            zlib.compress(db.encode(samples).encode()),
        ),
    )


def test_harder_runs_are_not_mistaken_for_better_form():
    with db.connect() as c:
        covered(c)
        # Never two weeks apart, so nothing counts as a break.
        for n, hr in [(70, 125), (58, 128), (46, 131), (34, 145), (22, 150), (10, 155)]:
            run(c, n, FIT, hr)
    result = level()
    assert result["bpm"] == 140 and result["status"] == "steady"
    pace = 1000 / (FIT * 90)
    assert [r["value"] for r in result["runs"]] == pytest.approx([pace] * 6)
    # The recorded pace alone would look like clear progress.
    assert result["runs"][0]["pace"] / result["runs"][-1]["pace"] > 1.3
    assert result["runs"][0]["minutes"] == 20
    assert result["pause"] is result["since"] is result["beforeBreak"] is None


def test_after_a_break_runs_compare_with_the_six_weeks_before_it():
    with db.connect() as c:
        covered(c)
        run(c, 130, UNFIT)  # More than six weeks before the last run.
        for n in (100, 95, 90, 87):
            run(c, n, FIT)
        for n in (30, 25):
            run(c, n, UNFIT)
    row = overview_row()
    assert row["status"] == "returning" and row["level"]["back"]
    assert row["highlight"]["before"] == 4 and row["highlight"]["after"] == 2
    with db.connect() as c:
        for n in (20, 15, 10, 5):
            run(c, n, UNFIT)
    result = level()
    assert result["pause"] == {"last": ago(87), "day": ago(30), "gap": 56}
    assert result["status"] == "rebuilding" and result["since"] == "steady"
    assert [(w["from"], w["to"]) for w in result["windows"]] == [
        (ago(128), ago(87)),
        (ago(30), ago(1)),
    ]
    assert len(result["runs"]) == 10
    row = overview_row()
    assert row["status"] == "rebuilding" and row["highlight"] == result["highlight"]
    assert "runs" not in row["level"] and "return" not in row
    # Form that comes back shows first within the weeks since the break.
    with db.connect() as c:
        for n in (4, 3, 2, 1):
            run(c, n, FIT)
    result = level()
    assert result["since"] == "improving"


def test_weeks_later_the_old_level_stays_as_the_one_to_return_to():
    with db.connect() as c:
        covered(c, 160)
        for n in (125, 120, 115):
            run(c, n, FIT)
        for n in (70, 58, 46):
            run(c, n, UNFIT)
        for n in (34, 22, 10):
            run(c, n, (FIT + UNFIT) / 2)
    result = level()
    assert not result["back"] and result["status"] == "improving"
    assert result["beforeBreak"]["days"] == 3
    assert result["beforeBreak"]["value"] == pytest.approx(1000 / (FIT * 90))
    assert result["highlight"]["before"] == result["highlight"]["after"] == 3


def test_runs_without_a_comparable_stretch_are_left_out():
    assert level() is None
    with db.connect() as c:
        covered(c)
        run(c, 9, FIT, variant="treadmill")
        run(c, 8, FIT, unlocatedPause=True)
        run(c, 7, FIT, minutes=12)
    assert level() is None
    assert "level" not in overview_row()
    with db.connect() as c:
        run(c, 6, FIT)
    result = level()
    assert [r["day"] for r in result["runs"]] == [ago(6)]
    assert result["status"] == overview_row()["status"] == "open"


def test_a_heart_rate_near_resting_cannot_be_converted():
    block = {"output": 3, "hr": 60}
    assert converted([("a", "2026-01-01", [block])], 50) == (None, [])
    # A stray block far from the usual heart rate does not stretch the conversion.
    blocks = [{"output": 3, "hr": hr} for hr in (140, 141, 95)]
    bpm, rows = converted([("a", "2026-01-01", blocks)], 50)
    assert bpm == 140 and rows[0]["minutes"] == 10
