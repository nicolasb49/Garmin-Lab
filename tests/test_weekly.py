from datetime import date, timedelta

import pytest
from fastapi import HTTPException

from garmin_lab import db
from garmin_lab.analyst import runtime, weekly


def test_sunday_is_only_complete_on_monday():
    sunday = date(2025, 2, 2)
    assert weekly.completed(sunday) == date(2025, 1, 26)
    assert weekly.completed(sunday + timedelta(days=1)) == sunday
    with pytest.raises(HTTPException):
        weekly.create(weekly.Week(end=sunday + timedelta(days=1)))


def test_archive_is_idempotent_private_and_independent_of_model():
    d = date(2025, 2, 2)
    runtime.save(runtime.Preferences(enabled=False))
    assert weekly.build(d, automatic=True) is None
    with db.connect() as c:
        c.execute(
            "INSERT INTO days VALUES (?,?)",
            (str(d), db.encode({"sleep": 25200, "notes": "secret"})),
        )
    r = weekly.build(d, automatic=True)
    assert r["focus"]["start"] == "2025-01-27"
    assert r["focus"]["previous"] == "2025-01-20"
    assert r["notice"] and not r["model"]
    assert "secret" not in db.encode(r)
    assert weekly.build(d, automatic=True) is None
    db.init()
    assert weekly.archive(d)["report"] == r
    assert weekly.archive()["dates"] == [str(d)]
    assert weekly.create(weekly.Week(end=d))["facts"] == r["facts"]


def test_weekly_opt_out_and_fallback(monkeypatch):
    end = weekly.completed(date.today())
    with db.connect() as c:
        c.execute("INSERT INTO days VALUES (?,?)", (str(end), "{}"))
    runtime.save(runtime.Preferences(weekly=False, language="en"))
    assert weekly.build(end, automatic=True) is None

    def offline(*args):
        raise runtime.Unavailable("Disconnected")

    monkeypatch.setattr(runtime, "request", offline)
    assert weekly.create(weekly.Week(end=end))["notice"] == "Disconnected"
    assert weekly.archive()["report"]["facts"]
