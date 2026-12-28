"""Overview combines completed comparisons with the latest recorded measurements."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.overview import changes

client = TestClient(app, base_url="http://127.0.0.1")


def ago(n):
    return str(date.today() - timedelta(days=n))


def snapshot():
    res = client.get("/api/overview")
    assert res.is_success and "private note" not in res.text
    return res.json()


def sports_for(data):
    return [
        item
        for area in data["progress"]
        for item in area["evidence"]
        if item["kind"] == "sport"
    ]


def session(c, n, sport, seconds):
    sid = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        """INSERT INTO sessions VALUES(?,?,?,?, 'Session',?,NULL,'{}','{}',NULL,'[]')""",
        (str(sid), sid, ago(n), sport, seconds),
    )
    return str(sid)


def test_empty_overview_has_no_inferred_zeroes():
    data = snapshot()
    assert data["asOf"] == ago(1)
    assert data["changes"] == []
    assert data["recovery"] == {
        "readings": {"sleep": None, "hrv": None, "resting": None},
        "checkIn": {"today": False, "latest": None, "streak": 0},
        "symptoms": [],
    }
    block = data["training"]
    assert block["previous"]["from"] == ago(28) and block["previous"]["to"] == ago(15)
    assert block["current"]["from"] == ago(14) and block["current"]["to"] == ago(1)
    assert block["drivers"] == [] and all(v is None for v in block["change"].values())
    assert len(block["sports"]) == 4
    for s in block["sports"]:
        assert s["current"] is s["previous"] is s["delta"] is None
    assert [s["sport"] for s in sports_for(data)] == [
        "strength",
        "swimming",
        "cycling",
        "running",
    ]
    assert all(
        s["last"] is s["highlight"] is s["return"] is None and not s["sessions"]
        for s in sports_for(data)
    )
    assert sports_for(data)[1]["longest"] is None
    assert sports_for(data)[1]["target"] == 1000
    assert sports_for(data)[0]["exercise"] is None
    assert "performance" not in data
    assert data["progress"][-1]["evidence"] == [
        {"kind": "football", "sessions": 0, "last": None}
    ]


@pytest.mark.parametrize("sign", [1, -1])
def test_training_drivers_ignore_offsets_and_stop_at_two_thirds(sign):
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?, '{}')", [(ago(i),) for i in range(1, 29)]
        )
        db.put(c, "recovery_goals", ["Running", "Cycling", "Swimming"])
        old, new = (15, 14) if sign > 0 else (14, 15)
        session(c, old, "running", 5400)
        session(c, new, "swimming", 4000)
        session(c, new, "cycling", 3900)
        session(c, new, "walking", 1100)
        session(c, 0, "running", 10000)
        session(c, 84, "cycling", 2000)
        session(c, 85, "strength", 2000)
    data = snapshot()
    block = data["training"]
    review = client.get("/api/progress?weeks=4").json()
    assert block["change"] == review["changes"]["time"]
    for field in ("previous", "current"):
        assert block[field].items() <= review[field].items()
    assert block["change"]["delta"] == sign * 3600
    assert [s["sport"] for s in block["sports"]] == [
        "running",
        "swimming",
        "cycling",
        "other",
        "strength",
    ]
    assert block["drivers"] == ["swimming", "cycling"]
    assert not data["changes"]
    sports = sports_for(data)
    assert [s["sport"] for s in sports] == [
        "running",
        "cycling",
        "swimming",
        "strength",
    ]
    assert sports[0]["sessions"] == 1 and sports[0]["last"] == ago(0)
    assert sports[1]["sessions"] == 2
    assert sports[-1]["sessions"] == 0 and sports[-1]["last"] == ago(85)


def test_partial_log_and_untimed_sessions_do_not_infer_sport_changes():
    with db.connect() as c:
        session(c, 1, "running", 1800)
        session(c, 3, "strength", None)
    block = snapshot()["training"]
    assert block["current"]["observed"] == 2 and block["current"]["untimed"] == 1
    assert block["current"]["time"] == 1800
    assert block["change"]["delta"] is block["change"]["percent"] is None
    assert not block["drivers"]
    assert all(s["delta"] is None and s["previous"] is None for s in block["sports"])
    assert all(s["current"] is None for s in block["sports"] if s["sport"] != "running")
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?, '{}')", [(ago(i),) for i in range(1, 29)]
        )
    block = snapshot()["training"]
    assert not block["drivers"] and block["change"]["delta"] is None
    assert block["sports"][0]["delta"] == 1800
    assert block["sports"][-1] == {
        "sport": "strength",
        "current": None,
        "previous": 0,
        "delta": None,
    }


def test_complete_rest_and_empty_baseline():
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?, '{}')", [(ago(i),) for i in range(1, 29)]
        )
    block = snapshot()["training"]
    assert block["change"]["delta"] == 0 and not block["drivers"]
    with db.connect() as c:
        session(c, 1, "running", 3000)
        session(c, 2, "cycling", 1500)
    block = snapshot()["training"]
    assert block["change"] == {
        "previous": 0,
        "current": 4500,
        "delta": 4500,
        "percent": None,
    }
    assert block["drivers"] == ["running"]


def test_readings_anchor_the_prior_14_dates_to_each_latest_reading():
    with db.connect() as c:
        for i in (-1, 0, 3, 4, 5, 6, 7, 8, 9, 17, 18):
            metrics = {"sleep": 25000} if i == 0 else {}
            if i >= 3 or i < 0:
                metrics["hrv"] = 40 + i
            if i != 17 and "hrv" in metrics:
                metrics["resting"] = 60 + i
            c.execute("INSERT INTO days VALUES(?,?)", (ago(i), db.encode(metrics)))
    readings = snapshot()["recovery"]["readings"]
    assert readings["sleep"] == {
        "value": 25000,
        "day": ago(0),
        "usual": None,
        "usualDays": 0,
    }
    assert readings["hrv"] == {"value": 43, "day": ago(3), "usual": 48, "usualDays": 7}
    assert readings["resting"] == {
        "value": 63,
        "day": ago(3),
        "usual": None,
        "usualDays": 6,
    }


@pytest.mark.parametrize(("offset", "streak"), [(0, 3), (1, 3), (2, 0)])
def test_check_in_streak_stops_at_first_gap(offset, streak):
    with db.connect() as c:
        c.executemany(
            "INSERT INTO check_ins(day, notes) VALUES(?,'private note')",
            [(ago(offset + i),) for i in (0, 1, 2, 4)],
        )
    assert snapshot()["recovery"]["checkIn"] == {
        "today": offset == 0,
        "latest": ago(offset),
        "streak": streak,
    }


def test_symptoms_keep_peak_and_explicit_zero_and_sort_by_latest_date_then_level():
    with db.connect() as c:
        c.execute("UPDATE recovery_labels SET name='Calf', active=0 WHERE id=2")
        c.executemany(
            "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,?,?,?,'private note')",
            [
                (ago(0), 2, 4, 0),
                (ago(0), 2, 5, 6),
                (ago(0), 2, 5, 3),
                (ago(13), 2, 5, 8),
                (ago(1), 3, 5, 9),
                (ago(14), 1, 4, 10),
            ],
        )
    first, second, third = snapshot()["recovery"]["symptoms"]
    assert first["key"] == "symptom-2-5" and first["name"] == "Calf · Tightness"
    assert first["day"] == ago(0) and first["level"] == 6
    assert [r["day"] for r in first["history"]] == [ago(i) for i in range(13, -1, -1)]
    assert [r["level"] for r in first["history"]] == [8] + [None] * 12 + [6]
    assert second["level"] == 0 and second["history"][-1]["level"] == 0
    assert third["level"] == 9 and third["history"][-1]["level"] is None


def test_changes_use_timeline_evidence_and_recency_without_repeating_training():
    with db.connect() as c:
        for i in range(1, 43):
            metrics = {
                "sleep": 25200 if i <= 14 else 28800,
                "resting": 55 if i <= 28 else 60,
                "hrv": 20 if i <= 14 else 100,
            }
            if i == 1:
                del metrics["hrv"]
            c.execute("INSERT INTO days VALUES(?,?)", (ago(i), db.encode(metrics)))
        session(c, 16, "swimming", 3600)
        session(c, 2, "cycling", 8000)
    events = client.get("/api/timeline/events").json()
    assert {
        "Training time shifted",
        "Cycling share changed",
        "Overnight HRV shifted",
    } <= {e["title"] for e in events}
    shown = snapshot()["changes"]
    assert [e["title"] for e in shown] == ["Sleep shifted", "Resting HR shifted"]
    assert [e["end"] for e in shown] == [ago(1), ago(15)]
    for e in shown:
        assert set(e) == {"title", "text", "sport", "link", "day", "end"}
        assert any(e.items() <= item.items() for item in events)
    with db.connect() as c:
        db.put(c, "recovery_goals", ["Running", "Recovery"])
        session(c, 30, "running", 1800)
        session(c, 1, "running", 1800)
    assert [e["title"] for e in snapshot()["changes"]] == [
        "Return to running",
        "Sleep shifted",
    ]


def test_changes_skip_stale_events_and_second_performance_windows():
    end = date(2026, 3, 31)

    def event(title, metric, last, sport="", days=9):
        return {
            "title": title,
            "text": "",
            "day": last,
            "end": last,
            "link": "",
            "sport": sport,
            "metric": metric,
            "matchedDays": days,
        }

    events = [
        event("Sleep shifted", "sleep", "2026-03-03"),
        event("Swimming · faster", "performance", "2026-03-31", "swimming"),
        event("Training time shifted", "time", "2026-03-31"),
        event("Overnight HRV shifted", "hrv", "2026-03-31"),
        event("Return to running", "performance", "2026-03-20", "running", 3),
    ]
    goals = [{"goal": "Health", "area": "health"}, {"goal": "Run", "area": "running"}]
    assert [e["title"] for e in changes(events, goals, end)] == [
        "Return to running",
        "Overnight HRV shifted",
    ]


def test_timeline_events_describe_completed_dates_and_accept_today():
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?, '{}')", [(ago(i),) for i in range(101)]
        )
        for i in (100, 84, 0):
            session(c, i, "running", 1800)
    path = "/api/timeline/events"
    assert client.get(path).json() == client.get(path + "?end=" + ago(1)).json()
    assert [
        e["day"] for e in client.get(path).json() if e["title"] == "Return to running"
    ] == [ago(84)]
    selected = client.get(path + "?end=" + ago(0)).json()
    assert all(e["end"] <= ago(1) for e in selected)
    assert not any(e["day"] == ago(0) for e in selected)
    assert client.get(path + "?end=" + ago(-1)).status_code == 422


def test_goal_groups_keep_priority_order_and_share_measurements_once():
    with db.connect() as c:
        db.put(
            c,
            "recovery_goals",
            ["Health", "Run", "Recovery", "Injury", "Race", "Endurance", "Symptoms"],
        )
        db.put(c, "insight_settings", {"focus": {"Symptoms": "symptoms"}})
        session(c, 90, "swimming", 800)
        session(c, 0, "soccer", 900)
        session(c, 5, "running", 720)
        session(c, -1, "strength", 200)
        for i in range(1, 85):
            c.execute("INSERT INTO days VALUES (?,?)", (ago(i), db.encode({"hrv": i})))
    groups = snapshot()["progress"]
    assert [g["area"] for g in groups] == [
        "health",
        "running",
        "recovery",
        "general",
        "endurance",
        "symptoms",
        "other",
    ]
    assert groups[0]["goals"] == ["Health", "Injury"]
    assert [e["kind"] for e in groups[0]["evidence"]] == ["symptoms", "recovery"]
    assert (
        groups[0]["evidence"][1]["readings"]
        == client.get("/api/review").json()["recovery"]
    )
    assert groups[1]["evidence"][0]["sport"] == "running"
    assert groups[2] == {"goals": ["Recovery"], "area": "recovery", "evidence": []}
    assert groups[3] == {"goals": ["Race"], "area": "general", "evidence": []}
    assert [s["sport"] for s in groups[4]["evidence"]] == ["cycling"]
    assert groups[5]["evidence"] == []
    assert groups[6]["goals"] == []
    swim, football = groups[6]["evidence"]
    assert swim["sport"] == "swimming" and swim["last"] == ago(90)
    assert football == {"kind": "football", "last": ago(0), "sessions": 0}


def test_exposures_include_older_sessions_keep_zero_and_leave_unrated_dates_unknown():
    with db.connect() as c:
        session(c, -1, "running", 1)
        session(c, 1, "cycling", 100)
        run = session(c, 0, "running", None)
        soccer = session(c, 2, "soccer", 800)
        football = session(c, 96, "football", 900)
        session(c, 105, "running", 100)
        c.execute("UPDATE sessions SET distance=3200 WHERE id=?", (run,))
        c.executemany(
            "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,1,4,?,'private note')",
            [
                (ago(n), v)
                for n, v in [(-1, 5), (0, 0), (2, 3), (2, 6), (13, 1), (14, 2), (95, 7)]
            ],
        )
    groups = snapshot()["progress"]
    symptoms = groups[0]["evidence"][0]
    assert symptoms["ratedDays"] == 3
    assert symptoms["exposures"] == [
        {
            "id": run,
            "day": ago(0),
            "sport": "running",
            "distance": 3200,
            "duration": None,
            "sameDay": 0,
            "nextDay": None,
        },
        {
            "id": soccer,
            "day": ago(2),
            "sport": "soccer",
            "distance": None,
            "duration": 800,
            "sameDay": 6,
            "nextDay": None,
        },
        {
            "id": football,
            "day": ago(96),
            "sport": "football",
            "distance": None,
            "duration": 900,
            "sameDay": None,
            "nextDay": 7,
        },
    ]
    assert groups[-1]["evidence"] == [
        {"kind": "football", "last": ago(2), "sessions": 1}
    ]


def lift(c, n, *sets):
    sid = session(c, n, "strength", 900)
    laps = [
        {"kind": "set", "type": "active", "exercise": name, "weight": kg, "reps": reps}
        for name, kg, reps in sets
    ]
    c.execute("UPDATE sessions SET laps=? WHERE id=?", (db.encode(laps), sid))


def test_overview_follows_chosen_lift_at_best_covered_rep_count():
    with db.connect() as c:
        lift(c, 90, ("Deadlift", 60, 6))
        for i in [51, 50, 49, 48, 8, 7, 6, 5]:
            sets = [("Squat", 60, 6)]
            if i not in (51, 8):
                sets.append(
                    (
                        "BENCH_PRESS" if i > 42 else "Bench press",
                        40 if i > 42 else 45,
                        5,
                    )
                )
            if i == 5:
                sets.append(("Bench press", 75, 1))
            lift(c, i, *sets)

    def strength():
        return next(s for s in sports_for(snapshot()) if s["sport"] == "strength")

    assert strength()["highlight"]["event"] == "Squat"
    prefs = client.get("/api/recovery/preferences").json()
    for name in ("Bench press", "Deadlift"):
        prefs["measures"] = {"swimDistance": None, "strengthExercise": name}
        assert client.put(
            "/api/recovery/preferences", json=prefs, headers={"X-Lab": "1"}
        ).is_success
        row = strength()
        assert row["exercise"] == name
        if name == "Deadlift":
            assert row["highlight"] is None
        else:
            assert row["highlight"]["event"] == name
            assert row["highlight"]["condition"] == "5 reps"
            assert row["highlight"]["delta"] == 5


def test_return_requires_a_covered_gap_and_a_return_in_completed_window():
    path = "/api/progress/return?sport=running"
    assert client.get(path).json() is None
    assert client.get("/api/progress/return?sport=football").status_code == 422
    with db.connect() as c:
        for i in (101, 85, 0):
            session(c, i, "running", 600)
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, 102)]
        )
    assert client.get(path).json() is None
    with db.connect() as c:
        c.execute("UPDATE sessions SET start=? WHERE start=?", (ago(84), ago(85)))
        c.execute("DELETE FROM days WHERE day=?", (ago(90),))
    assert client.get(path).json() is None
    with db.connect() as c:
        c.execute("INSERT INTO days VALUES(?,'{}')", (ago(90),))
    r = client.get(path).json()
    assert r["day"] == ago(84) and r["last"] == ago(101) and r["gap"] == 16
    assert all(
        r[k] is None
        for k in ("before", "first", "recent", "metric", "event", "condition", "unit")
    )
    assert (
        next(s for s in sports_for(snapshot()) if s["sport"] == "running")["return"]
        == r
    )


@pytest.mark.parametrize("offset", [12, 41, 42])
def test_return_uses_one_benchmark_for_timeline_and_disjoint_windows(offset):
    past = offset + 15
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, past + 22)]
        )
        for first, kg in [(past + 10, 60), (offset, 50)]:
            for i in [0, 3, 6, 10]:
                sets = [("Squat", kg, 6)]
                if i != 6:
                    sets.append(("Press", kg / 2, 5))
                lift(c, first - i, *sets)
        if offset >= 41:
            for i in [21, 11, 1]:
                lift(c, i, ("Press", 29, 5))
    r = client.get("/api/progress/return?sport=strength").json()
    data = snapshot()
    assert sports_for(data)[0]["return"] == r
    event = next(
        e
        for e in client.get("/api/timeline/events").json()
        if e["title"] == "Return to strength"
    )
    assert event["link"] == r["link"] and event["day"] == r["day"] == ago(offset)
    assert event["text"] == data["changes"][0]["text"]
    assert r["gap"] == 14 and r["last"] == ago(past)
    length = min(21, offset)
    recent = offset >= 42
    assert r["event"] == ("Press" if recent else "Squat")
    assert r["before"] == {
        "from": ago(past + length - 1),
        "to": ago(past),
        "days": 3 if recent else 4,
        "value": 30 if recent else 60,
    }
    assert r["first"] == {
        "from": ago(offset),
        "to": ago(offset - length + 1),
        "days": 3 if recent else 4,
        "value": 25 if recent else 50,
    }
    assert (
        f"{r['before']['value']:.1f} kg → {r['first']['value']:.1f} kg" in event["text"]
    )
    if recent:
        assert r["recent"] == {"from": ago(21), "to": ago(1), "days": 3, "value": 29}
    else:
        assert r["recent"] is None


def test_latest_return_per_sport_is_independent_of_the_eight_event_limit():
    with db.connect() as c:
        db.put(c, "recovery_goals", [])
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, 101)]
        )
        for i in (99, 84):
            session(c, i, "running", 600)
        for sport in ("cycling", "strength"):
            for i in (65, 50, 35, 20, 5):
                session(c, i, sport, 600)
    events = client.get("/api/timeline/events").json()
    assert len([e for e in events if e["title"].startswith("Return")]) == 8
    assert not any(e["title"] == "Return to running" for e in events)
    data = snapshot()
    assert len(data["progress"]) == 1 and not data["progress"][0]["goals"]
    assert {s["sport"]: s["return"]["day"] for s in sports_for(data)} == {
        "running": ago(84),
        "cycling": ago(5),
        "strength": ago(5),
    }
