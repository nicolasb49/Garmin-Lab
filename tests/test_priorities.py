"""Season priorities change presentation without changing the athlete's measurements."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db, priorities
from garmin_lab.api import app

PREFS = "/api/recovery/preferences"
EDITOR = PREFS + "?editor=true"
INSIGHTS = "/api/insights"
client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})


@pytest.mark.parametrize(
    ("legacy", "first"),
    [("  swim  ", "Swim"), ("Gesund werden", "Gesund werden"), ("", "Run")],
)
def test_migration_promotes_season_once_and_keeps_thresholds_and_mappings(
    legacy, first
):
    thresholds = {"ftp": 225, "zones": [90, 110, 125, 145, 165]}
    with db.connect() as conn:
        db.put(conn, "profile", {**thresholds, "name": "Alex", "focus": legacy})
        db.put(conn, "recovery_goals", ["Run", "Swim"])
        db.put(conn, "insight_settings", {"minimum": 35, "focus": {"Swim": "strength"}})
    db.init()
    db.init()
    with db.connect() as conn:
        assert db.get(conn, "profile") == thresholds
        assert priorities.goals(conn) == [first] + [
            g for g in ["Run", "Swim"] if g != first
        ]
        areas = {p["goal"]: p["area"] for p in priorities.current(conn)}
        assert areas["Swim"] == "strength"
    profile = client.get("/api/log").json()["profile"]
    assert "name" not in profile and "focus" not in profile
    assert client.put("/api/profile", json={"ftp": 180}).is_success
    assert client.get(PREFS).json()["goals"][0] == first
    assert client.get(INSIGHTS).json()["settings"]["minimum"] == 35


def test_full_legacy_list_plus_long_focus_remains_editable():
    with db.connect() as conn:
        db.put(conn, "profile", {"focus": "X" * 200})
        db.put(conn, "recovery_goals", [str(i) for i in range(30)])
    db.init()
    prefs = client.get(PREFS).json()
    assert len(prefs["goals"]) == 31 and len(prefs["goals"][0]) == 200
    assert client.put(PREFS, json=prefs).is_success


def test_priority_order_shared_and_evidence_settings_independent():
    prefs = client.get(PREFS).json()
    prefs.update(goals=["Laufen", "Schwimmen", "Race"], focus={"Race": "cycling"})
    assert client.put(PREFS, json=prefs).is_success
    before = client.get(INSIGHTS).json()
    assert before["order"][:3] == ["running", "swimming", "cycling"]
    assert client.put(
        INSIGHTS + "/settings", json={"minimum": 31, "coverage": 75}
    ).is_success
    assert client.get(EDITOR).json()["focus"] == prefs["focus"]
    prefs.update(goals=["Race", "Laufen", "Schwimmen"])
    assert client.put(PREFS, json=prefs).is_success
    info = client.get(INSIGHTS).json()
    assert info["revision"] != before["revision"]
    assert info["order"][:3] == ["cycling", "running", "swimming"]
    assert info["settings"]["minimum"] == 31 and info["settings"]["coverage"] == 75
    assert [q["query"] for q in info["questions"]] == [
        q["query"] for q in before["questions"]
    ]
    progress = client.get("/api/progress").json()
    assert progress["priorities"][0] == {"goal": "Race", "area": "cycling"}
    assert client.get("/api/review").json()["priorities"] == progress["priorities"]
    assert "tracking" not in progress
    assert (
        client.put(PREFS, json={**prefs, "focus": {"Race": "invalid"}}).status_code
        == 422
    )
    assert (
        client.put(PREFS, json={**prefs, "goals": ["Race", "Race"]}).status_code == 422
    )
    assert client.get(EDITOR).json()["focus"] == {"Race": "cycling"}
    assert client.put(PREFS, json={"goals": [], "labels": prefs["labels"]}).is_success
    assert client.get("/api/progress").json()["priorities"] == []
    assert client.get(EDITOR).json()["focus"] == {}


def test_tracking_counts_only_rated_days_in_recent_half_without_notes():
    end = date.today() - timedelta(days=1)
    with db.connect() as conn:
        db.put(conn, "recovery_goals", ["Stay healthy"])
        for offset, level in [(0, 0), (0, 4), (13, 0), (14, 3)]:
            conn.execute(
                """INSERT INTO observations(day,region,symptom,level,notes)
                   VALUES (?,1,4,?,'private note')""",
                (str(end - timedelta(days=offset)), level),
            )
        conn.execute(
            "INSERT INTO check_ins(day,notes) VALUES(?,'private note')", (str(end),)
        )
        conn.execute(
            "INSERT INTO rehab(day,kind,notes) VALUES(?,'exercise','private note')",
            (str(end),),
        )
    res = client.get("/api/progress?weeks=4")
    assert res.json()["tracking"] == {
        "ratedDays": 2,
        "zeroDays": 1,
        "rehab": 1,
        "checkIns": 1,
    }
    assert "private note" not in res.text
    assert res.json()["recovery"]["sleep"]["delta"] is None


def test_area_suggestions_and_combined_goals():
    areas = priorities.resolve(
        [
            "Gesundheit",
            "Kraftaufbau",
            "Radfahren und Laufen",
            "Fußball",
            "Schlaf",
            "Kraulen",
        ],
        {},
    )
    assert list(areas.values()) == [
        "health",
        "strength",
        "endurance",
        "football",
        "recovery",
        "swimming",
    ]
    assert priorities.topic_order(areas) == [
        "symptoms",
        "recovery",
        "strength",
        "cycling",
        "running",
        "football",
        "swimming",
    ]


def test_measures_follow_weighted_working_sets_and_survive_an_omitted_update():
    editor = client.get(EDITOR).json()
    assert editor["measures"] == {"swimDistance": 1000, "strengthExercise": None}
    assert editor["exercises"] == []
    prefs = client.get(PREFS).json()
    assert "measures" not in prefs and "exercises" not in prefs
    workout = {
        "name": "Workout",
        "start": str(date.today() - timedelta(days=1)) + "T10:00",
        "duration": 1200,
        "exercises": [
            {"name": name, "sets": [{"reps": 5, **item}]}
            for name, item in [
                ("Squat", {"weight": 60}),
                ("BENCH_PRESS", {"weight": 30}),
                ("Bench press", {"weight": 40}),
                ("Pull up", {"bodyweight": True}),
                ("Curl", {"warmup": True, "weight": 10}),
                ("Row", {}),
            ]
        ],
    }
    sid = client.post("/api/strength", json=workout).json()["id"]
    assert client.get(EDITOR).json()["exercises"] == ["Bench press", "Squat"]
    chosen = {"swimDistance": 20000, "strengthExercise": "Bench press"}
    assert client.put(PREFS, json={**prefs, "measures": chosen}).is_success
    assert client.put(PREFS, json=prefs).is_success
    assert client.get(EDITOR).json()["measures"] == chosen
    assert client.get("/api/progress/swimming").json()["target"] == 20000
    assert client.delete("/api/strength/" + sid).is_success
    assert client.get(EDITOR).json()["exercises"] == []
    chosen["swimDistance"] = 50
    assert client.put(PREFS, json={**prefs, "measures": chosen}).is_success
    assert client.get(EDITOR).json()["measures"] == chosen
    cleared = {"swimDistance": None, "strengthExercise": None}
    assert client.put(PREFS, json={**prefs, "measures": cleared}).is_success
    assert client.get(EDITOR).json()["measures"] == cleared
    assert client.get("/api/progress/swimming").json()["target"] is None
    groups = client.get("/api/overview").json()["progress"]
    assert (
        next(g for g in groups if g["area"] == "swimming")["evidence"][0]["target"]
        is None
    )


@pytest.mark.parametrize(
    "distance, exercise",
    [
        (49, None),
        (20001, None),
        (100.5, None),
        ("100", None),
        (True, None),
        (100, "Unrecorded"),
        (100, ""),
    ],
)
def test_bad_measures_reject_the_whole_preference_edit(distance, exercise):
    prefs = client.get(PREFS).json()
    measures = {"swimDistance": distance, "strengthExercise": exercise}
    assert (
        client.put(PREFS, json={**prefs, "goals": [], "measures": measures}).status_code
        == 422
    )
    assert client.get(PREFS).json() == prefs
    assert client.get(EDITOR).json()["measures"] == {
        "swimDistance": 1000,
        "strengthExercise": None,
    }
