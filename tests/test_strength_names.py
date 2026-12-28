"""Tests for unnamed active sets in strength summaries and API responses."""

import json
import zlib
from datetime import date, timedelta

from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.strength import summary


def active_set(exercise=None, reps=8, weight=40):
    lap = {"kind": "set", "type": "active", "t": 0, "reps": reps, "weight": weight}
    if exercise is not None:
        lap["exercise"] = exercise
    return lap


def test_mixed_named_and_unnamed_sets():
    laps = [active_set("barbell_bench_press") for _ in range(8)] + [
        active_set(None),
        active_set(""),
        active_set("   "),
        active_set("_"),
    ]
    stats = {}
    summary(None, json.dumps(laps), stats)
    assert stats["unnamedSets"] == 4
    assert stats["sets"] == 12
    assert stats["reps"] == 96
    assert stats["volume"] == 12 * 8 * 40
    assert "needsSets" not in stats


def test_fully_named_and_fully_unnamed_workouts():
    named_stats = {}
    summary(
        None,
        json.dumps([active_set("barbell_back_squat"), active_set("deadlift")]),
        named_stats,
    )
    assert "unnamedSets" not in named_stats
    assert "needsSets" not in named_stats

    unnamed_stats = {}
    summary(None, json.dumps([active_set() for _ in range(5)]), unnamed_stats)
    assert unnamed_stats["unnamedSets"] == 5
    assert unnamed_stats["sets"] == 5
    assert "needsSets" not in unnamed_stats


def test_placeholder_workouts_never_get_unnamed_sets():
    for laps, initial in (
        ([], {"sets": 1}),
        ([{"kind": "set", "type": "active", "t": 0}], {}),
        ([active_set(None, reps=10)], {"sets": 1}),
        ([{"kind": "set", "type": "active", "exercise": "squat", "t": 0}], {}),
    ):
        stats = dict(initial)
        summary(None, json.dumps(laps), stats)
        assert stats["needsSets"] is True
        assert "unnamedSets" not in stats


def test_warmup_and_rest_sets_are_excluded():
    non_working = [
        {"kind": "set", "type": "warmup", "t": 0, "reps": 10},
        {"kind": "set", "type": "rest", "t": 30},
        {"kind": "lap", "type": "active", "t": 60},
    ]
    only_non_working = {}
    summary(None, json.dumps(non_working), only_non_working)
    assert "unnamedSets" not in only_non_working

    named_active = {}
    summary(
        None,
        json.dumps([*non_working, active_set("pull_up"), active_set("pull_up")]),
        named_active,
    )
    assert "unnamedSets" not in named_active

    mixed_active = {}
    summary(
        None,
        json.dumps([*non_working, active_set("pull_up"), active_set(), active_set()]),
        mixed_active,
    )
    assert mixed_active["unnamedSets"] == 2
    assert mixed_active["sets"] == 3


def test_locally_logged_workouts_never_get_unnamed_sets():
    local = json.dumps(
        [
            {
                "name": "Barbell bench press",
                "sets": [
                    {"reps": 10, "weight": 20, "warmup": True},
                    {"reps": 6, "weight": 60},
                ],
            }
        ]
    )
    laps = json.dumps([active_set() for _ in range(4)])
    stats = {}
    summary(local, laps, stats)
    assert stats == {"sets": 1, "reps": 6, "volume": 360}


def test_unnamed_sets_reach_api_log_and_clear_when_enriched():
    day = (date.today() - timedelta(days=1)).isoformat()
    laps = [active_set("deadlift"), active_set(), active_set()]
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO sources(id,summary,fit_status) VALUES(91,'{}','Imported')"
        )
        conn.execute(
            "INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            (
                "91-0",
                91,
                day + "T10:00:00",
                "strength",
                "Pull day",
                1800,
                None,
                db.encode({"sets": 3, "reps": 24}),
                "{}",
                zlib.compress(b"[]"),
                db.encode(laps),
            ),
        )
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"}) as client:
        [activity] = client.get("/api/log").json()["activities"]
        assert activity["unnamedSets"] == 2
        assert activity["sets"] == 3

        override = {
            "exercises": [
                {"name": "Deadlift", "sets": [{"reps": 8, "weight": 40}]},
                {"name": "Barbell row", "sets": [{"reps": 8, "weight": 40}] * 2},
            ]
        }
        assert client.put("/api/strength/91-0", json=override).status_code == 200
        [updated] = client.get("/api/log").json()["activities"]
        assert "unnamedSets" not in updated
