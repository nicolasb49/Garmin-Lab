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


def session(c, n, sport, seconds):
    sid = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        """INSERT INTO sessions VALUES(?,?,?,?, 'Session',?,NULL,'{}','{}',NULL,'[]')""",
        (str(sid), sid, ago(n), sport, seconds),
    )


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
    assert [s["sport"] for s in data["performance"]] == [
        "strength",
        "swimming",
        "cycling",
        "running",
    ]
    assert all(
        s["last"] is s["highlight"] is None and not s["sessions"]
        for s in data["performance"]
    )
    assert data["performance"][1]["longest"] is None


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
    sports = data["performance"]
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
