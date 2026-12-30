"""The history is per complaint, across calendar days, with effective strength sets."""

from datetime import date, timedelta
from io import BytesIO

from fastapi.testclient import TestClient
from pypdf import PdfReader

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.complaints import history

client = TestClient(app, base_url="http://127.0.0.1")
WEEK = {"start": "2024-01-01", "end": "2024-01-07"}


def get(**params):
    response = client.get("/api/complaints", params=params)
    assert response.status_code == 200
    assert "private" not in response.text
    assert "notes" not in response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def rate(c, day, value, phase="daily", region=1, symptom=4):
    c.execute(
        """INSERT INTO observations(day,region,symptom,level,phase,notes)
           VALUES(?,?,?,?,?,'private observation')""",
        (str(day), region, symptom, value, phase),
    )


def session(c, start, sport, laps=()):
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        """INSERT INTO sessions VALUES(?,?,?,?,'private name',900,1200,'{}','{}',?,?)""",
        (start, source, start, sport, b"not a compressed series", db.encode(laps)),
    )


def lift(name, *sets):
    return {
        "name": name,
        "notes": "private exercise",
        "sets": [{"reps": 5, **s} for s in sets],
    }


def manual(c, start, *exercises):
    c.execute(
        "INSERT INTO manual_strength VALUES(?,?,'private workout',900)", (start, start)
    )
    c.execute("INSERT INTO strength_entries VALUES(?,?)", (start, db.encode(exercises)))


def test_timing_separate_complaints_and_no_future_values():
    today = date.today()
    yesterday = today - timedelta(days=1)
    with db.connect() as c:
        session(c, str(today), "strength")
        session(c, str(yesterday), "walking")
        session(c, str(today + timedelta(days=1)), "running")
        rate(c, today - timedelta(days=20), 10, region=2)
        rate(c, today, 0, region=2)
        rate(c, today, 0, region=3)
        rate(c, today, 3, symptom=5)
        rate(c, yesterday, 0)
        rate(c, today, 6, "after")
        rate(c, today, 5, "during")
        rate(c, today, 4, "before")
        rate(c, today, 2, "morning")
        rate(c, today, 1, "delayed")
        rate(c, today, 3, "after")
        rate(c, today + timedelta(days=1), 10, symptom=6)
    result = get()
    assert result["complaint"] == "1-4"
    assert set(result["complaints"]) == {"1-4", "1-5", "2-4", "3-4"}
    latest, earlier = result["days"]
    assert latest["previous"] == earlier["same"]["level"] == 0
    assert latest["next"] is None and latest["nextPending"]
    assert earlier["previous"] is None and not earlier["nextPending"]
    assert [(r["phase"], r["level"]) for r in latest["same"]["around"]] == [
        ("morning", 2),
        ("before", 4),
        ("during", 5),
        ("after", 6),
        ("after", 3),
        ("delayed", 1),
    ]
    # Without a rating for the day itself, the highest of the others stands in.
    assert latest["same"]["level"] == earlier["next"] == 6
    assert get(complaint="2-4")["days"][0]["same"] == {
        "level": 0,
        "around": [],
    }


def test_week_limits_filter_middle_day_only_keep_every_session_and_calendar_gaps():
    with db.connect() as c:
        for i, sport in enumerate(
            ["cycling", "running", "strength", "swimming", "soccer", "rock_climbing"], 1
        ):
            session(c, f"2024-01-0{i}T08:00", sport)
        session(c, "2024-01-03T19:00", "walking")
        session(c, "2023-12-31T23:59", "rowing")
        session(c, "2024-01-08", "hiking")
        rate(c, "2023-12-31", 1)
        rate(c, "2024-01-03", 2)
        rate(c, "2024-01-08", 3)
    week = get(**WEEK, sport="all")
    assert set(week["sports"]) == {
        "cycling",
        "running",
        "strength",
        "swimming",
        "soccer",
        "rock_climbing",
        "walking",
    }
    assert [r["day"] for r in week["days"]] == [
        f"2024-01-0{i}" for i in range(7, 0, -1)
    ]
    assert week["days"][0]["next"] == 3
    assert week["days"][-1]["previous"] == 1
    (empty,) = get(**WEEK, sport="none")["days"]
    assert empty == week["days"][0]
    assert empty["sessions"] == [] and empty["same"] == {"level": None, "around": []}
    (matching,) = get(**WEEK, sport="walking")["days"]
    assert [s["sport"] for s in matching["sessions"]] == ["strength", "walking"]
    first = get(**WEEK, limit=3)
    assert first["more"] and len(first["days"]) == 3
    assert first["days"] + get(**WEEK, limit=3, offset=3)["days"] == week["days"][1:]


def test_strength_lookback_uses_previous_performance_including_unknown_and_same_day():
    with db.connect() as c:
        rate(c, "2024-01-06", 4)
        session(
            c,
            "2022-01-05",
            "strength",
            [
                {
                    "kind": "set",
                    "type": "active",
                    "exercise": "BENCH_PRESS",
                    "weight": 45,
                    "reps": 8,
                },
            ],
        )
        manual(
            c, "2023-12-01", lift("Squat", {"weight": 100}), lift("Dip", {"weight": 10})
        )
        manual(
            c,
            "2023-12-27",
            lift("Squat", {}),
            lift("Dip", {"bodyweight": True}),
            lift("Bench press", {"weight": 90, "warmup": True}),
        )
        start = "2024-01-06T09:00"
        session(
            c,
            start,
            "strength",
            [{"kind": "set", "type": "active", "exercise": "private original"}],
        )
        c.execute(
            "INSERT INTO strength_entries VALUES(?,?)",
            (
                start,
                db.encode(
                    [
                        lift(
                            "Bench  press",
                            {"weight": 100, "warmup": True},
                            {"weight": 50},
                        ),
                        lift("BENCH_press", {"weight": 52.5}),
                        lift("Squat", {"weight": 80}),
                        lift("Dip", {"weight": 20}),
                        lift("Chin-up", {"bodyweight": True}),
                        lift("Row", {"weight": 40}, {}),
                    ]
                ),
            ),
        )
        manual(c, "2024-01-06T16:00", lift("Bench press", {"weight": 50}))
        c.execute("PRAGMA query_only=ON")
        result = history(c, date(2024, 1, 1), date(2024, 1, 7))
    assert get(**WEEK) == result
    one, two = result["days"][0]["sessions"]
    bench, squat, dip, chin, row = one["exercises"]
    assert bench == {
        "name": "Bench press",
        "sets": 2,
        "bodyweight": 0,
        "topKg": 52.5,
        "changeKg": 7.5,
    }
    assert squat["changeKg"] is dip["changeKg"] is None
    assert chin["bodyweight"] == 1 and chin["topKg"] is None
    assert row["sets"] == 2 and row["bodyweight"] == 0 and row["topKg"] is None
    assert two["exercises"][0]["changeKg"] == -2.5


def test_physio_selected_complaint_and_sport_preserve_summary_and_pdf_privacy():
    with db.connect() as c:
        rate(c, "2024-01-05", 10, region=2)
        rate(c, "2024-01-05", 0)
        rate(c, "2024-01-06", 2, "before")
        rate(c, "2024-01-06", 4, "after")
        manual(c, "2023-12-01", lift("Kniebeuge", {"weight": 50}))
        manual(c, "2024-01-06", lift("Kniebeuge", {"weight": 55}))
        session(c, "2024-01-07", "running")
    path = "/api/recovery/physio"
    params = {"period": 7, "end": WEEK["end"]}
    baseline = client.get(path, params=params).json()
    assert baseline.pop("history")["complaint"] == "2-4"
    params.update(complaint="1-4", sport="strength")
    report = client.get(path, params=params).json()
    detail = report.pop("history")
    assert report == baseline
    assert detail == get(
        **WEEK, sport="strength", complaint="1-4", limit=3, german=True
    )
    response = client.get(path, params={**params, "pdf": True})
    (page,) = PdfReader(BytesIO(response.content)).pages
    text = page.extract_text()
    assert "private" not in text
    assert "Unterer Rücken · Schmerz" in text
    assert "vor 2 · nach 4" in text
    assert "0/10" in text.splitlines() and "Nicht bewertet" in text
    assert "Kniebeuge · 1 Satz · max. 55 kg (+5 kg)" in text


def test_empty_and_invalid_filters():
    assert not get(**WEEK)["days"]
    with db.connect() as c:
        rate(c, "2024-01-05", 0)
    assert get(**WEEK)["sport"] == "all"
    assert get(**WEEK, sport="training")["days"] == []
    for query in [
        {"start": "2024-01-08"},
        {"complaint": "99-2"},
        {"offset": -1},
        {"limit": 0},
    ]:
        assert (
            client.get("/api/complaints", params={**WEEK, **query}).status_code == 422
        )


def test_overview_reaches_older_training_and_preserves_explicit_zero_in_pdf():
    today = date.today()
    old = today - timedelta(days=100)
    with db.connect() as c:
        session(c, str(old), "football")
        rate(c, old + timedelta(days=1), 7)
        rate(c, today, 0)
    (day,) = get(limit=3)["days"]
    assert day["same"]["level"] is None and day["next"] == 7
    response = client.get("/api/recovery/physio", params={"pdf": True, "sport": "none"})
    (page,) = PdfReader(BytesIO(response.content)).pages
    text = page.extract_text()
    assert "Kein Training erfasst" in text
    assert "0/10" in text.splitlines() and "Noch nicht" in text


def test_day_rating_leads_everywhere_and_training_ratings_stay_visible():
    today = date.today()
    with db.connect() as c:
        rate(c, today, 0)
        rate(c, today, 2, "before")
        rate(c, today, 6, "after")
    (day,) = get(sport="all", limit=1)["days"]
    assert day["same"] == {
        "level": 0,
        "around": [{"phase": "before", "level": 2}, {"phase": "after", "level": 6}],
    }
    (status,) = client.get("/api/overview").json()["recovery"]["symptoms"]
    assert status["level"] == status["history"][-1]["level"] == 0
    path = "/api/recovery/physio"
    symptoms = client.get(path).json()["symptoms"]
    assert symptoms["maximum"] == 0 and symptoms["frequent"] == []
    higher = "Unterer Rücken · Schmerz nach dem Training 6/10"
    assert symptoms["lastAround"] == higher
    (page,) = PdfReader(BytesIO(client.get(path, params={"pdf": True}).content)).pages
    text = page.extract_text()
    assert "vor 2 · nach 6" in text and "nach dem Training" in text
    with db.connect() as c:
        rate(c, today, 7)
    symptoms = client.get(path).json()["symptoms"]
    assert symptoms["maximum"] == 7 and symptoms["lastAround"] is None
