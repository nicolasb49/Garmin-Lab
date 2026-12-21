"""Integration tests against an isolated legacy-compatible Garmin database."""

import zlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.activities import import_activity
from garmin_lab.api import app
from garmin_lab.strength import estimated_max

YESTERDAY = (date.today() - timedelta(days=1)).isoformat()
SETS = [
    {
        "name": "Barbell bench press",
        "notes": "Narrow grip",
        "sets": [
            {"weight": 20, "reps": 12, "warmup": True},
            {"weight": 60, "reps": 5, "rir": 1},
            {"weight": 55, "reps": 8, "rpe": 7},
        ],
    },
    {"name": "Push-ups", "sets": [{"bodyweight": True, "reps": 14}]},
]
MANUAL = {
    "name": "Upper body",
    "start": YESTERDAY + "T16:30",
    "duration": 2400,
    "exercises": SETS,
}
JOURNAL = {
    "notes": "Worked on technique",
    "feedback": "Felt good",
    "tags": ["gym", "short"],
    "rpe": 7.5,
}
GARMIN = "47-0"


@pytest.fixture
def client():
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"}) as c:
        yield c


def seed(sport="strength"):
    laps = [
        {
            "type": "active",
            "kind": "set",
            "exercise": "barbell_bench_press",
            "t": 2,
            "weight": 50,
            "reps": 10,
        }
    ]
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO sources(id,summary,fit_status) VALUES(47,'{}','Imported')"
        )
        conn.execute(
            "INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (
                GARMIN,
                47,
                YESTERDAY + "T16:00:00",
                sport,
                "From Garmin",
                2700,
                None,
                db.encode({"sets": 1, "reps": 10, "hr": 140}),
                "{}",
                zlib.compress(b'[{"t":0,"hr":140}]'),
                db.encode(laps),
            ),
        )
    return laps


def log(c):
    return c.get("/api/log").json()["activities"]


def comparison(c, mode="progress"):
    return c.get("/api/comparison?sport=strength&weeks=4&mode=" + mode).json()


def totals(c):
    weeks = c.get("/api/trends?sport=strength&weeks=4").json()
    return [
        sum(w[k] or 0 for w in weeks)
        for k in ["count", "sets", "reps", "duration", "volume"]
    ]


def test_upgrade_preserves_existing_database():
    seed()
    with db.connect() as conn:
        # Simulate the pre-journal schema in the fixture's temporary database.
        conn.executescript("""
            DROP VIEW training_sessions;
            DROP TABLE manual_strength;
            DROP TABLE strength_entries;
            DROP TABLE strength_templates;
            DROP TABLE journals;
            INSERT INTO plans(day,body) VALUES('2026-03-01','{}');
            INSERT INTO days VALUES('2026-03-01','{"steps":123}');
        """)
        db.put(conn, "success", "checkpoint")
        tables = ["sources", "sessions", "days", "meta", "plans"]
        before = [conn.execute("SELECT * FROM " + t).fetchall() for t in tables]
    db.init()
    db.init()
    with db.connect() as conn:
        assert before == [conn.execute("SELECT * FROM " + t).fetchall() for t in tables]
        [session] = conn.execute("SELECT * FROM training_sessions")
        assert session["id"] == GARMIN and session["origin"] == "garmin"


def test_history_groups_exact_variants_and_keeps_all_time_records(client):
    seed()
    old = (date.today() - timedelta(days=100)).isoformat() + "T12:00"
    sets = [
        {"name": "Barbell  BENCH press", "sets": [{"reps": 3, "weight": 70}]},
        {"name": "Incline bench press", "sets": [{"reps": 10}]},
    ]
    sid = client.post(
        "/api/strength", json={**MANUAL, "start": old, "exercises": sets}
    ).json()["id"]
    assert log(client)[1]["volume"] is None
    data = comparison(client)
    assert data["total"] == 1
    assert data["records"]["Barbell bench press"]["kg"]["id"] == sid
    groups = client.get("/api/comparison?sport=strength&weeks=26&mode=progress").json()[
        "groups"
    ]
    volumes = [g for g in groups if g["unit"] == "volume"]
    assert len(volumes) == 1 and volumes[0]["event"] == "Barbell bench press"
    assert [p["value"] for p in volumes[0]["points"]] == [210, 500]


def test_manual_source_totals_comparison_edit_and_delete(client):
    c = client
    sid = c.post("/api/strength", json=MANUAL).json()["id"]
    assert c.post("/api/strength", json=MANUAL).status_code == 409
    [session] = log(c)
    assert session["origin"] == "manual" and session["volume"] == 740
    assert "exercises" not in session and "notes" not in session
    assert totals(c) == [1, 3, 27, 2400, 740]
    assert c.get("/api/status").json()["activities"] == 0
    assert c.get("/api/review").json()["current"]["time"] == 2400
    assert c.get("/api/activities/" + sid).json() == {"series": [], "laps": []}
    data = comparison(c)
    assert data["eligible"] == data["total"] == 1
    best = {
        g["unit"]: g["best"]
        for g in data["groups"]
        if g["event"] == "Barbell bench press"
    }
    assert best == {"volume": 740, "reps": 13, "sets": 2, "estimated": 70}
    records = data["records"]
    assert records["Barbell bench press"]["kg"]["value"] == 60
    assert records["Push-ups"]["bodyReps"]["value"] == 14
    assert len(comparison(c, "efficiency")["groups"]) == 2
    library = c.get("/api/strength/library").json()["workouts"]
    assert len(library) == 1 and "notes" not in library[0]["exercises"][0]
    assert "rir" not in library[0]["exercises"][0]["sets"][1]
    path = "/api/strength/" + sid
    assert c.get(path).json()["exercises"][0]["notes"] == "Narrow grip"
    journal = "/api/activities/" + sid + "/journal"
    assert c.put(journal, json=JOURNAL).status_code == 200
    assert (
        c.put(
            path,
            json={**MANUAL, "name": "Updated", "duration": 900, "exercises": SETS[1:]},
        ).status_code
        == 200
    )
    assert c.get(journal).json() == JOURNAL
    assert totals(c) == [1, 1, 14, 900, 0]
    assert log(c)[0]["volume"] is None
    assert c.delete(path).status_code == 200
    assert not log(c) and not comparison(c)["records"]
    assert c.get(journal).status_code == 404
    with db.connect() as conn:
        for table in [
            "journals",
            "strength_entries",
            "manual_strength",
            "sessions",
            "sources",
        ]:
            assert not conn.execute("SELECT * FROM " + table).fetchall()


def test_enrichment_survives_reimport_and_restores_garmin(client):
    c = client
    laps = seed()
    path = "/api/strength/" + GARMIN
    journal = "/api/activities/" + GARMIN + "/journal"
    assert c.get(path).json()["exercises"][0]["sets"][0]["weight"] == 50
    assert c.put(journal, json=JOURNAL).status_code == 200
    assert c.put(path, json=MANUAL).status_code == 422
    assert c.put(path, json={"exercises": SETS}).status_code == 200
    assert totals(c) == [1, 3, 27, 2700, 740]
    assert log(c)[0]["origin"] == "enriched" and log(c)[0]["hr"] == 140
    assert c.get("/api/activities/" + GARMIN).json()["laps"] == laps
    assert comparison(c)["total"] == 1
    assert len(comparison(c, "efficiency")["groups"]) == 2

    class Source:
        def get(self, path, binary=False):
            return b"" if binary else {}

    summary = {
        "activityId": 47,
        "activityName": "Renamed",
        "activityType": {"typeKey": "strength_training"},
        "startTimeLocal": YESTERDAY + " 16:00:00",
        "duration": 2800,
        "activeSets": 5,
        "totalReps": 55,
    }
    with db.connect() as conn:
        import_activity(conn, Source(), summary)
    db.init()
    assert totals(c) == [1, 3, 27, 2800, 740]
    assert log(c)[0]["name"] == "Renamed"
    assert c.get(journal).json() == JOURNAL
    assert c.get(path).json()["exercises"][0]["notes"] == "Narrow grip"
    assert c.delete(path).status_code == 200
    assert log(c)[0]["origin"] == "garmin"
    assert totals(c) == [1, 5, 55, 2800, 0]
    assert c.get(journal).json() == JOURNAL
    assert c.delete(path).status_code == 409


def test_late_upload_link_is_explicit_atomic_and_preserves_journal(client):
    c = client
    sid = c.post("/api/strength", json=MANUAL).json()["id"]
    seed()
    journal = "/api/activities/" + sid + "/journal"
    other = "/api/activities/" + GARMIN + "/journal"
    url = "/api/strength/" + sid + "/link/" + GARMIN
    c.put(journal, json=JOURNAL)
    c.put(other, json={"notes": "do not overwrite"})
    assert c.post(url).status_code == 409
    assert len(log(c)) == 2 and c.get(journal).json() == JOURNAL
    c.put(other, json={})
    assert c.post(url).json() == {"id": GARMIN}
    assert totals(c) == [1, 3, 27, 2700, 740]
    assert c.get(other).json() == JOURNAL
    assert c.post(url).status_code == 404


@pytest.mark.parametrize("sport", ["swimming", "running", "cycling", "other"])
def test_optional_journal_any_garmin_session(client, sport):
    seed(sport)
    path = "/api/activities/" + GARMIN + "/journal"
    assert client.get(path).json()["notes"] == ""
    assert client.put(path, json=JOURNAL).json() == JOURNAL
    assert client.put(path, json={"notes": "Revision"}).status_code == 200
    assert client.get(path).json() == {
        "notes": "Revision",
        "feedback": "",
        "tags": [],
        "rpe": None,
    }
    assert client.put(path, json={}).json()["notes"] == ""
    assert (
        client.put("/api/strength/" + GARMIN, json={"exercises": SETS}).status_code
        == 422
    )
    assert client.get("/api/activities/unknown/journal").status_code == 404
    assert client.put(path, json={"rpe": 11}).status_code == 422
    assert client.put(path, json={"tags": [" "]}).status_code == 422
    assert client.put(path, json={"notes": "x" * 8001}).status_code == 422


def test_template_independent_of_history(client):
    url = "/api/strength/templates"
    data = {"name": "Upper", "exercises": SETS}
    tid = client.post(url, json=data).json()["id"]
    assert client.post(url, json=data).status_code == 409
    assert client.put(f"{url}/{tid}", json={**data, "name": "Push"}).status_code == 200
    [template] = client.get("/api/strength/library").json()["templates"]
    assert template["name"] == "Push"
    [warmup, hard, easy] = template["exercises"][0]["sets"]
    assert warmup["warmup"] and hard["weight"] == 60
    assert "rir" not in hard and "rpe" not in easy
    assert not log(client)
    assert client.delete(f"{url}/{tid}").status_code == 200
    assert client.get("/api/strength/library").json()["templates"] == []


@pytest.mark.parametrize(
    "change",
    [
        {"duration": 0},
        {"start": "2099-12-11T12:05"},
        {"name": " "},
        {"exercises": []},
        *[
            {"exercises": [{"name": "Squat", "sets": [s]}]}
            for s in [
                {"reps": 0},
                {"reps": 2.5},
                {"reps": 5, "weight": -5},
                {"reps": 5, "bodyweight": True, "weight": 10},
                {"reps": 5, "rir": 2, "rpe": 10},
                {"reps": 5, "rir": -1},
                {"reps": 5, "rpe": 11},
            ]
        ],
    ],
)
def test_bad_entry_no_partial_write(client, change):
    assert client.post("/api/strength", json={**MANUAL, **change}).status_code == 422
    assert not log(client)


def test_estimate_requires_weight_reps_and_high_effort():
    eligible = {"reps": 6, "weight": 100, "rpe": 9}
    assert estimated_max(eligible) == 120
    for patch in [
        {"reps": 1},
        {"reps": 11},
        {"weight": None},
        {"rpe": None},
        {"rpe": 6},
        {"warmup": True},
        {"bodyweight": True},
    ]:
        assert estimated_max({**eligible, **patch}) is None


@pytest.mark.parametrize("kind", ["unnamed", "no-reps", "summary-only"])
def test_unlogged_garmin_single_sets_can_be_completed_without_duplicating_workout(
    client, kind
):
    c = client
    laps = seed()
    if kind == "unnamed":
        del laps[0]["exercise"]
    elif kind == "no-reps":
        laps[0]["reps"] = 0
    else:
        laps = []
    with db.connect() as conn:
        conn.execute("UPDATE sessions SET laps=? WHERE id=?", (db.encode(laps), GARMIN))
    path = "/api/strength/" + GARMIN
    original = "/api/activities/" + GARMIN
    [session] = log(c)
    assert session["needsSets"] and session["origin"] == "garmin"
    assert session["duration"] == 2700 and session["hr"] == 140
    assert not any(key in session for key in ["sets", "reps", "volume"])
    assert c.get(original).json()["laps"] == laps
    assert c.get(path).json()["exercises"] == []
    assert c.get("/api/strength/library").json()["workouts"] == []
    [week] = [
        w for w in c.get("/api/trends?sport=strength&weeks=4").json() if w["count"]
    ]
    assert week["count"] == 1 and week["duration"] == 2700
    assert week["sets"] is week["reps"] is week["volume"] is None
    data = c.get("/api/progress?weeks=4").json()
    assert data["current"]["trainingDays"] == 1
    assert data["current"]["sports"]["strength"] == 2700
    assert data["sports"]["strength"] == [] and data["records"] == {}
    assert not comparison(c)["groups"] and not comparison(c, "efficiency")["groups"]

    one_set = [{"name": "Squat", "sets": [{"weight": 65, "reps": 6}]}]
    assert c.put(path, json={"exercises": one_set}).status_code == 200
    [completed] = log(c)
    assert not completed.get("needsSets") and completed["origin"] == "enriched"
    assert completed["hr"] == 140 and completed["id"] == GARMIN
    assert totals(c) == [1, 1, 6, 2700, 390]
    assert comparison(c)["records"]["Squat"]["kg"]["value"] == 65
    assert c.put(path, json={"exercises": SETS}).status_code == 200
    assert totals(c) == [1, 3, 27, 2700, 740]
    assert c.get(original).json()["laps"] == laps
    assert c.delete(path).status_code == 200
    assert log(c)[0]["needsSets"]


def test_identified_garmin_single_set_counts_normally(client):
    seed()
    [workout] = log(client)
    assert not workout.get("needsSets")
    assert totals(client) == [1, 1, 10, 2700, 500]
    assert len(client.get("/api/strength/library").json()["workouts"]) == 1
    assert comparison(client)["records"]["Barbell bench press"]["kg"]["value"] == 50
