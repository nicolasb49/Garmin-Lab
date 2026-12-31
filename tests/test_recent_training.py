from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db, local
from garmin_lab.api import app
from garmin_lab.recent_training import recent_training

TODAY = date(2025, 1, 4)


def ago(n):
    return str(TODAY - timedelta(days=n))


@pytest.fixture
def conn():
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO sources(id,summary,fit_status) VALUES(1,'{}','Imported')"
        )
        conn.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(64)]
        )
        yield conn


def session(
    conn,
    days,
    sport="running",
    distance=None,
    *,
    time="09:00",
    sets=None,
    laps=(),
    exercises=None,
):
    start = ago(days) + "T" + time
    sid = sport + start
    conn.execute(
        """INSERT INTO sessions(id,source,start,sport,name,distance,stats,histogram,laps)
           VALUES(?,1,?,?, 'Session',?,?,'{}',?)""",
        (sid, start, sport, distance, db.encode({"sets": sets}), db.encode(laps)),
    )
    if exercises is not None:
        conn.execute(
            "INSERT INTO strength_entries VALUES(?,?)", (sid, db.encode(exercises))
        )
    return sid


def rows(conn):
    return {row["key"]: row for row in recent_training(conn, TODAY)["rows"]}


def test_complete_rest_weeks_are_zero_missing_days_are_not(conn):
    session(conn, 1, distance=1000)
    session(conn, 8, distance=2000)
    session(conn, 15, distance=4000)
    session(conn, 22, distance=6000)
    conn.execute("DELETE FROM days WHERE day IN (?,?,?)", (ago(1), ago(29), ago(36)))
    run = rows(conn)["running"]
    assert run["current"]["complete"]  # A session covers a missing day.
    assert [w["total"] for w in run["history"]] == [2000, 4000, 6000, 0, 0, 0]
    assert run["usual"] == {"low": 0, "median": 1000, "high": 3500}
    assert run["state"] == "within"
    conn.execute("DELETE FROM days WHERE day=?", (ago(7),))
    run = rows(conn)["running"]
    assert run["current"]["total"] == 1000
    assert not run["current"]["complete"]
    assert run["state"] is None


def test_incomplete_distance_affects_only_that_measure(conn):
    session(conn, 1, distance=1200)
    session(conn, 2)
    session(conn, 1, "swimming", 800)
    for i in range(1, 6):
        session(conn, 7 * i + 1)
    result = rows(conn)
    run = result["running"]
    assert run["current"]["total"] == 1200
    assert not run["current"]["complete"]
    assert len(run["history"]) == 3
    assert run["usual"] is run["state"] is None
    assert len(result["swimming"]["history"]) == 8
    assert result["swimming"]["state"] == "above"
    assert result["swimming"]["usual"] == {"low": 0, "median": 0, "high": 0}


def test_four_weeks_suffice_and_empty_measures_stay_hidden(conn):
    conn.execute("DELETE FROM days WHERE day<?", (ago(35),))
    for n in (8, 15, 22, 29):
        session(conn, n, "cycling", 10000)
    result = rows(conn)
    assert list(result) == ["cycling"]
    ride = result["cycling"]
    assert ride["current"]["total"] == 0
    assert ride["state"] == "below"
    assert len(ride["history"]) == 4
    conn.execute("DELETE FROM days WHERE day=?", (ago(35),))
    session(conn, 1, "cycling", 2000)
    ride = rows(conn)["cycling"]
    assert ride["usual"] is ride["state"] is None
    assert len(ride["history"]) == 3


def test_any_session_today_shifts_all_nine_weeks(conn):
    session(conn, 7, distance=1000)
    session(conn, 6, distance=2000)
    session(conn, 63, distance=3000)
    session(conn, -1, distance=4000)
    data = recent_training(conn, TODAY)
    assert (data["start"], data["end"]) == (ago(7), ago(1))
    assert data["rows"][0]["current"]["total"] == 3000
    assert data["rows"][0]["history"][-1]["total"] == 3000
    session(conn, 0, "football")
    data = recent_training(conn, TODAY)
    assert (data["start"], data["end"]) == (ago(6), ago(0))
    assert data["rows"][0]["current"]["total"] == 2000
    assert [w["total"] for w in data["rows"][0]["history"]] == [1000] + [0] * 7


def active(name):
    return {"kind": "set", "type": "active", "exercise": name, "reps": 5}


def test_mixed_workouts_and_unknown_sets_in_both_periods(conn):
    session(
        conn,
        1,
        "strength",
        exercises=[
            {"name": "Squat", "sets": [{"warmup": True}, {}, {}]},
            {"name": "Bench press", "sets": [{}]},
            {"name": "Squat to overhead press", "sets": [{}]},
            {"name": "Plank", "sets": [{}]},
        ],
    )
    for n in (2, 8):
        session(
            conn,
            n,
            "strength",
            sets=4,
            laps=[
                active("leg_press"),
                active("Pull-up"),
                active("Crunch"),
                active("Full body"),
                {"kind": "set", "type": "rest"},
            ],
        )
    data = recent_training(conn, TODAY)
    assert data["otherSets"] == 4
    lower, upper = data["rows"]
    assert lower["key"] == "lower" and lower["current"]["total"] == 3
    assert upper["key"] == "upper" and upper["current"]["total"] == 2
    for row in (lower, upper):
        assert row["current"]["complete"]
        assert row["history"][0]["total"] == 1
        assert len(row["history"]) == 8


def test_placeholder_and_incomplete_lists_keep_only_known_sets(conn):
    session(conn, 1, "strength", sets=3, laps=[active("Squat"), active("Row")])
    session(conn, 8, "strength", sets=1, laps=[{**active("Row"), "reps": None}])
    session(conn, 15, "strength", sets=4, laps=[active("Squat")])
    session(conn, 22, "strength")
    session(conn, 29, "strength", sets=1, laps=[active("Row")])
    result = rows(conn)
    assert set(result) == {"lower", "upper"}
    for key, row in result.items():
        assert row["current"]["total"] == 1
        assert not row["current"]["complete"]
        assert row["state"] is None
        assert len(row["history"]) == 5
        assert row["history"][0]["total"] == (1 if key == "upper" else 0)


def test_unnamed_sets_leave_a_gap_instead_of_zero(conn):
    session(conn, 1, "strength", sets=2, laps=[active("Squat"), active("")])
    session(conn, 8, "strength", sets=2, laps=[active(""), active("")])
    session(conn, 15, "strength", sets=1, laps=[active("Squat")])
    [lower] = recent_training(conn, TODAY)["rows"]
    assert lower["key"] == "lower" and lower["current"]["total"] == 1
    assert not lower["current"]["complete"]
    assert len(lower["history"]) == 7 and lower["history"][0]["total"] == 1


def test_linked_manual_sets_replace_recording_once(conn):
    target = session(conn, 1, "strength", sets=1, laps=[active("Row")])
    local.store_manual(
        conn,
        "manual",
        local.Workout(
            name="Session",
            start=ago(1) + "T10:00",
            duration=600,
            exercises=[{"name": "Squat", "sets": [{"reps": 5}]}],
        ),
    )
    assert set(rows(conn)) == {"lower", "upper"}
    conn.commit()
    local.link("manual", target)
    result = rows(conn)
    assert list(result) == ["lower"]
    assert result["lower"]["current"]["sessions"] == [
        {"id": target, "value": 1, "complete": True}
    ]


def test_latest_run_excludes_same_date_and_includes_day_thirty(conn):
    session(conn, 2, distance=6000, time="18:00")
    session(conn, 2, distance=9000)
    session(conn, 3, distance=2000)
    session(conn, 32, distance=5000)
    session(conn, 33, distance=8000)
    assert recent_training(conn, TODAY)["latestRun"] == {
        "distance": 6000,
        "longest": 5000,
        "percent": 20,
    }
    session(conn, 1, distance=4000)
    assert recent_training(conn, TODAY)["latestRun"] == {
        "distance": 4000,
        "longest": 9000,
        "percent": None,
    }


def test_first_run_in_thirty_days_and_missing_distances(conn):
    session(conn, 38, distance=2000)
    assert recent_training(conn, TODAY)["latestRun"] is None
    session(conn, 7, distance=1000)
    assert recent_training(conn, TODAY)["latestRun"] == {
        "distance": 1000,
        "longest": None,
        "percent": None,
    }
    session(conn, 8)
    assert recent_training(conn, TODAY)["latestRun"] is None
    session(conn, 1)
    assert recent_training(conn, TODAY)["latestRun"] is None


def test_endpoint_empty_log():
    client = TestClient(app, base_url="http://127.0.0.1")
    response = client.get("/api/recent-training")
    assert response.status_code == 200
    assert response.json()["rows"] == []
