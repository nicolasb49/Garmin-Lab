"""Local usefulness accounting and the rolling automatic screen."""

from datetime import date

import numpy as np
import pytest
from fastapi.testclient import TestClient

from garmin_lab import db, usefulness
from garmin_lab.api import app
from garmin_lab.insights.data import DAY

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
url = "/api/usefulness"
rating = {
    "source": "insight",
    "key": "comparison",
    "title": "Finding",
    "outcome": "changed",
}


def review():
    response = client.get(url)
    assert response.is_success
    return response.json()


def stamp():
    with db.connect() as conn:
        return conn.execute("SELECT stamp FROM insight_revision").fetchone()[0]


def test_history_recomputes_complete_periods_and_uses_current_settings():
    end = date.today() - DAY
    rng = np.random.default_rng(42)
    with db.connect() as conn:
        for i in range(84):
            day = str(end - i * DAY)
            hours = int(rng.integers(5, 10))
            level = 10 - hours + int(rng.integers(-1, 2))
            conn.execute(
                "INSERT INTO days VALUES(?,?)",
                (day, db.encode({"sleep": 3600 * hours})),
            )
            conn.execute(
                "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,2,4,?,'')",
                (day, level),
            )
    data = review()
    assert data["history"] == [
        {
            "end": str(end - i * 28 * DAY),
            "total": 20 if i < 3 else 15,
            "ready": int(i < 2),
            "reported": int(i < 2),
        }
        for i in reversed(range(6))
    ]
    best = next(q for q in data["questions"] if q["stage"] == "supported")
    assert (best["n"], best["recent"], best["needed"]) == (83, 28, 8)
    assert client.put("/api/insights/settings", json={"minimum": 100}).is_success
    updated = review()
    assert not any(h["ready"] for h in updated["history"])
    assert all(q["needed"] == 34 and q["minimum"] == 100 for q in updated["questions"])


def test_limits_count_dates_for_self_logged_measures_and_group_symptom_changes():
    end = date.today() - DAY
    with db.connect() as conn:
        for i in [-1, 0, 27, 28, 83, 84]:
            day = str(end - i * DAY)
            conn.execute("INSERT INTO days VALUES(?,?)", (day, '{"sleep":25200}'))
            conn.execute(
                "INSERT INTO check_ins VALUES(?,3,?,'')", (day, 1 if i != 0 else None)
            )
            for _ in range(2):
                conn.execute(
                    "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,2,4,0,'')",
                    (day,),
                )
            conn.execute(
                "INSERT INTO rehab(day,kind,minutes,notes) VALUES(?,'exercise',?,'')",
                (day, 10 if i == 27 else None),
            )
        for i in range(2):
            conn.execute(
                "INSERT INTO manual_strength VALUES(?,?, 'Session', 1800)",
                (str(i), f"{end}T1{i}:00:00"),
            )
            conn.execute("INSERT INTO strength_entries VALUES(?,'[]')", (str(i),))
            conn.execute("INSERT INTO journals VALUES(?,?)", (str(i), '{"rpe":6}'))
    data = review()
    assert [(m["key"], m["days"], m["questions"]) for m in data["limits"]] == [
        ("symptom:2:4", 4, 5),
        ("fatigue", 3, 4),
        ("rpe", 1, 1),
        ("rehab", 1, 1),
    ]
    assert all(m["of"] == 84 for m in data["limits"])
    assert data["limits"][0]["name"] == "Left calf · Pain"
    sleep = next(
        q
        for q in data["questions"]
        if q["title"].startswith("Sleep duration and Left calf")
    )
    assert (sleep["n"], sleep["recent"]) == (4, 2)
    with db.connect() as conn:
        for region in [1, 3]:
            conn.execute(
                "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,?,4,0,'')",
                (str(end), region),
            )
    assert len(review()["limits"]) == 5


def test_recording_is_local_daily_optional_and_independent_of_revision():
    original = stamp()
    data = review()
    today = str(date.today())
    assert data["tracking"] == {
        "enabled": True,
        "since": today,
        "days": 0,
        "required": 84,
    }
    assert len(data["features"]) == 18
    assert all(f["last"] is None and f["days"] == 0 for f in data["features"])
    for _ in range(2):
        assert client.post(url + "/use", json={"feature": "weekly"}).is_success
        usefulness.asked("answered")
    for outcome in ("failed", "insufficient", "unmatched", "unknown"):
        usefulness.asked(outcome)
    key = data["questions"][0]["key"]
    assert client.put(url + "/hidden", json={"key": key, "hidden": True}).is_success
    assert client.put(url + "/settings", json={"enabled": False}).is_success
    assert client.post(url + "/use", json={"feature": "overview"}).is_success
    usefulness.asked("answered")
    assert client.post(url + "/feedback", json=rating).is_success
    data = review()
    assert data["features"][0] == {
        "key": "weekly",
        "name": "Weekly interpretation",
        "days": 1,
        "last": today,
    }
    assert sum(f["days"] for f in data["features"]) == 1
    assert data["ask"] == {
        "answered": 2,
        "failed": 1,
        "insufficient": 1,
        "unmatched": 1,
    }
    assert data["outcomes"]["changed"] == 1
    assert client.delete(url).is_success
    cleared = review()
    assert not cleared["feedback"] and not any(cleared["ask"].values())
    assert not any(f["days"] for f in cleared["features"])
    assert cleared["questions"][0]["hidden"]
    assert cleared["tracking"] == {
        "enabled": False,
        "since": None,
        "days": 0,
        "required": 84,
    }
    assert client.put(url + "/settings", json={"enabled": True}).is_success
    usefulness.asked("answered")
    assert review()["ask"]["answered"] == 1
    assert stamp() == original


def test_rolling_counts_and_newest_feedback():
    today = date.today()
    with db.connect() as conn:
        db.put(conn, "usefulness_since", str(today - 100 * DAY))
        for i in [0, 83, 84]:
            day = str(today - i * DAY)
            conn.execute("INSERT INTO opened_days VALUES('ask',?)", (day,))
            conn.execute("INSERT INTO ask_outcomes VALUES(?,'failed',2)", (day,))
            conn.execute(
                "INSERT INTO feedback(source,key,day,title,outcome,note) VALUES('ask','k',?,'Title','changed','')",
                (day,),
            )
    data = review()
    assert data["tracking"]["days"] == 100
    assert data["features"][0]["days"] == 2 and data["ask"]["failed"] == 4
    assert data["outcomes"]["changed"] == 2 and len(data["feedback"]) == 3
    with db.connect() as conn:
        conn.executemany(
            "INSERT INTO feedback(source,key,day,title,outcome,note) VALUES('ask',?,?,'Title','informed','')",
            [(str(i), str(today)) for i in range(31)],
        )
    data = review()
    assert len(data["feedback"]) == 30 and data["feedback"][0]["key"] == "30"
    assert data["outcomes"]["informed"] == 31


def test_paused_days_do_not_count_toward_the_recording_period(monkeypatch):
    class Later(date):
        @classmethod
        def today(cls):
            return date.today() + 85 * DAY

    usefulness.asked("insufficient")
    client.put(url + "/settings", json={"enabled": False})
    monkeypatch.setattr(usefulness, "date", Later)
    assert review()["tracking"]["days"] == 0
    client.put(url + "/settings", json={"enabled": True})
    resumed = review()["tracking"]
    assert resumed["days"] == 0 and resumed["since"] == str(Later.today())


def test_rating_trims_replaces_and_deletes_only_its_source_key_and_day():
    original = stamp()
    first = client.post(url + "/feedback", json=rating).json()
    assert first["note"] == ""
    changed = {
        **rating,
        "title": " New title ",
        "key": " comparison ",
        "note": " Test ",
        "outcome": "informed",
    }
    second = client.post(url + "/feedback", json=changed).json()
    assert second == {
        **first,
        "title": "New title",
        "note": "Test",
        "outcome": "informed",
    }
    assert client.post(
        url + "/feedback", json={**rating, "source": "weekly"}
    ).is_success
    assert review()["outcomes"] == {"changed": 1, "informed": 1, "unhelpful": 0}
    assert client.delete(url + f"/feedback/{first['id']}").is_success
    assert review()["feedback"][0]["source"] == "weekly"
    assert stamp() == original


@pytest.mark.parametrize(
    "change",
    [
        {"title": " "},
        {"title": "x" * 301},
        {"key": ""},
        {"key": "x" * 501},
        {"note": "x" * 501},
        {"outcome": "maybe"},
        {"source": "other"},
        {"extra": "private"},
    ],
)
def test_feedback_validation(change):
    assert client.post(url + "/feedback", json={**rating, **change}).status_code == 422


def test_unknown_keys_off_and_write_header():
    assert client.put(url + "/settings", json={"enabled": "no"}).status_code == 422
    assert client.put(url + "/settings", json={"enabled": False}).is_success
    assert client.post(url + "/use", json={"feature": "unknown"}).status_code == 422
    assert (
        client.put(url + "/hidden", json={"key": "unknown", "hidden": True}).status_code
        == 422
    )
    untrusted = TestClient(app, base_url="http://127.0.0.1")
    assert untrusted.delete(url).status_code == 403
    assert untrusted.post(url + "/feedback", json=rating).status_code == 403
    with db.connect() as conn:
        db.put(conn, "hidden_questions", ["retired"])
    assert client.put(
        url + "/hidden", json={"key": "retired", "hidden": False}
    ).is_success
    with db.connect() as conn:
        assert db.get(conn, "hidden_questions") == []


def test_upgrade_adds_tables_without_modifying_log_and_ask_survives_db_errors():
    with db.connect() as conn:
        conn.execute("INSERT INTO check_ins VALUES('2020-02-02',4,NULL,'kept')")
        conn.execute("DROP TABLE opened_days")
        conn.execute("DROP TABLE feedback")
        conn.execute("DROP TABLE ask_outcomes")
    original = stamp()
    usefulness.asked("answered")
    db.init()
    db.init()
    assert stamp() == original
    with db.connect() as conn:
        assert conn.execute("SELECT notes FROM check_ins").fetchone()[0] == "kept"
        assert not conn.execute("SELECT 1 FROM ask_outcomes").fetchall()
    assert not review()["feedback"]
