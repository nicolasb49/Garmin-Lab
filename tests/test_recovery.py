"""Private observations use the same local-only API as the journal."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.activities import import_activity
from garmin_lab.api import app

TODAY = date.today()
DAY = (TODAY - timedelta(days=3)).isoformat()
NEXT = (TODAY - timedelta(days=2)).isoformat()
PREF = "/api/recovery/preferences"
DAILY = f"/api/recovery/check-ins/{DAY}"
HISTORY = f"/api/recovery/history?start={DAY}&end={TODAY}"
REHAB = "/api/recovery/rehab"
ZERO = {"region": 1, "symptom": 4, "level": 0}
LATER = {**ZERO, "phase": "delayed", "level": 4, "observed_at": NEXT + "T16:30:00"}
MANUAL = {
    "name": "Bodyweight",
    "start": DAY + "T12:00",
    "duration": 1200,
    "exercises": [{"name": "Squat", "sets": [{"reps": 5, "bodyweight": True}]}],
}


@pytest.fixture
def client():
    with TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"}) as c:
        yield c


def recording(sport="running", name="Test run"):
    class Source:
        def get(self, path, binary=False):
            return b"" if binary else {}

    with db.connect() as conn:
        import_activity(
            conn,
            Source(),
            {
                "activityId": 51,
                "activityName": name,
                "activityType": {"typeKey": sport},
                "startTimeLocal": DAY + " 10:00:00",
                "duration": 1800,
            },
        )
    return "51-0"


def journal(sid):
    return f"/api/activities/{sid}/journal"


def test_additive_migration_keeps_legacy_data(client):
    sid = client.post("/api/strength", json=MANUAL).json()["id"]
    client.put(journal(sid), json={"notes": "older journal"})
    with db.connect() as conn:
        conn.executescript("""
            DROP TABLE observations;
            DROP TABLE recovery_labels;
            DROP TABLE check_ins;
            DROP TABLE rehab;
        """)
        db.put(conn, "profile", {"name": "Alex"})
        tables = ["manual_strength", "strength_entries", "journals", "meta"]
        before = [conn.execute("SELECT * FROM " + t).fetchall() for t in tables]
    db.init()
    db.init()
    with db.connect() as conn:
        assert before == [conn.execute("SELECT * FROM " + t).fetchall() for t in tables]
    assert client.get(journal(sid)).json()["notes"] == "older journal"
    assert len(client.get(PREF).json()["labels"]) == 6


def test_personal_priorities_and_stable_label_history(client):
    prefs = client.get(PREF).json()
    assert len(prefs["goals"]) == 5
    prefs["goals"] = prefs["goals"][::-1] + ["Sleep regularly"]
    prefs["labels"].extend(
        [
            {"kind": "region", "name": "Left ankle"},
            {"kind": "symptom", "name": "Stiffness"},
        ]
    )
    saved = client.put(PREF, json=prefs).json()
    region, symptom = saved["labels"][-2:]
    item = {"region": region["id"], "symptom": symptom["id"], "level": 4}
    check = client.put(DAILY, json={"observations": [item]}).json()
    region.update(name="Ankle (left)", active=False)
    symptom["active"] = False
    assert client.put(PREF, json=saved).status_code == 200
    db.init()
    assert client.get(PREF).json() == saved
    assert client.put(DAILY, json={**check, "fatigue": 3}).status_code == 200
    assert client.put(DAILY, json={"observations": [item]}).status_code == 422
    assert client.get(DAILY).json()["observations"] == check["observations"]
    assert client.put(PREF, json={**saved, "labels": []}).status_code == 409
    assert client.put(PREF, json={**saved, "goals": []}).status_code == 200
    assert not client.get(PREF).json()["goals"]
    saved["labels"][1]["name"] = "lower BACK"
    assert client.put(PREF, json=saved).status_code == 422
    assert not client.get(PREF).json()["goals"]


def test_optional_check_in_missing_vs_zero_and_multiple_entries(client):
    assert not client.get(HISTORY).json()["days"]
    assert client.get(DAILY).json() == {
        "wellbeing": None,
        "fatigue": None,
        "observations": [],
        "notes": "",
    }
    items = [
        ZERO,
        {**ZERO, "level": 6, "notes": "private observation"},
        {**ZERO, "region": 3},
    ]
    saved = client.put(
        DAILY, json={"fatigue": 1, "observations": items, "notes": "private check-in"}
    ).json()
    assert [o["level"] for o in saved["observations"]] == [0, 6, 0]
    assert client.get(DAILY).json() == saved
    history = client.get(HISTORY)
    assert history.json()["days"] == [{"day": DAY, "wellbeing": None, "fatigue": 1}]
    assert (
        "private" not in history.text and "private" not in client.get("/api/log").text
    )
    saved["observations"].pop()
    assert client.put(DAILY, json=saved).json() == saved
    assert len(client.get(HISTORY).json()["observations"]) == 2
    assert client.put(DAILY, json={}).status_code == 200
    assert not client.get(HISTORY).json()["days"]
    assert not client.get(HISTORY).json()["observations"]


@pytest.mark.parametrize(
    "bad",
    [
        {"fatigue": 0},
        {"wellbeing": 6},
        {"fatigue": True},
        {"unknown": True},
        {"notes": "x" * 3001},
        *[
            {"observations": [{**ZERO, **change}]}
            for change in (
                {"level": -1},
                {"level": 11},
                {"level": 1.5},
                {"level": None},
                {"region": 4},
                {"symptom": 22},
                {"phase": "during"},
                {"phase": "delayed"},
                {"observed_at": DAY + "T11:00"},
            )
        ],
    ],
)
def test_invalid_check_ins_are_atomic(client, bad):
    saved = client.put(DAILY, json={"observations": [ZERO]}).json()
    assert client.put(DAILY, json=bad).status_code == 422
    assert client.get(DAILY).json() == saved


def test_activity_timing_journal_compatibility_and_sync(client):
    sid = recording()
    path = journal(sid)
    items = [
        {**ZERO, "phase": p, "level": i}
        for i, p in enumerate(["before", "during", "after"])
    ]
    saved = client.put(
        path, json={"notes": "keep this", "observations": [*items, LATER]}
    ).json()
    assert [o["phase"] for o in saved["observations"]] == [
        "before",
        "during",
        "after",
        "delayed",
    ]
    assert client.get(path).json() == saved
    assert client.put(path, json={"notes": "old client"}).status_code == 200
    recording(name="Refreshed")
    assert client.get(path).json()["observations"] == saved["observations"]
    history = client.get(HISTORY).json()
    assert not history["days"]
    assert [o["observed_day"] for o in history["observations"]] == [NEXT, DAY, DAY, DAY]
    assert (
        len(
            client.get(f"/api/recovery/history?start={NEXT}&end={NEXT}").json()[
                "observations"
            ]
        )
        == 1
    )
    assert "observations" not in client.get("/api/log").text
    assert client.get(journal("missing")).status_code == 404
    for at in [None, DAY + "T08:30", NEXT + "T13:40:00Z", "2099-12-01T10:00"]:
        assert (
            client.put(
                path,
                json={
                    "notes": "overwrite",
                    "observations": [{**LATER, "observed_at": at}],
                },
            ).status_code
            == 422
        )
    assert client.get(path).json()["notes"] == "old client"
    assert client.put(path, json={"observations": []}).status_code == 200
    assert not client.get(HISTORY).json()["observations"]


def test_link_and_delete_respect_observation_ownership(client):
    manual = client.post("/api/strength", json=MANUAL).json()["id"]
    garmin = recording("strength_training")
    item = client.put(journal(manual), json={"observations": [LATER]}).json()[
        "observations"
    ][0]
    assert client.put(journal(garmin), json={"observations": [item]}).status_code == 409
    assert (
        client.put(
            journal(garmin), json={"observations": [{**ZERO, "phase": "after"}]}
        ).status_code
        == 200
    )
    assert client.post(f"/api/strength/{manual}/link/{garmin}").status_code == 200
    assert len(client.get(journal(garmin)).json()["observations"]) == 2
    client.delete("/api/strength/" + garmin)
    other = client.post("/api/strength", json=MANUAL).json()["id"]
    client.put(journal(other), json={"observations": [LATER]})
    client.delete("/api/strength/" + other)
    rows = client.get(HISTORY).json()["observations"]
    assert len(rows) == 2 and all(r["session_id"] == garmin for r in rows)


def test_rehab_history_separate_from_training(client):
    ids = []
    for kind in ("exercise", "mobility", "physio", "recovery"):
        record = {"kind": kind, "day": DAY, "notes": "private rehab"}
        ids.append(client.post(REHAB, json=record).json()["id"])
    assert not client.get("/api/log").json()["activities"]
    assert "private rehab" not in client.get("/api/log").text
    url = REHAB + "/" + str(ids[0])
    assert (
        client.put(url, json={**record, "minutes": 20, "day": NEXT}).status_code == 200
    )
    rows = client.get(HISTORY).json()["rehab"]
    assert len(rows) == 4 and rows[0]["minutes"] == 20
    assert "private rehab" not in client.get(HISTORY).text
    assert client.get(url).json()["notes"] == "private rehab"
    assert client.delete(url).status_code == 200
    assert client.get(url).status_code == 404
    assert client.put(url, json=record).status_code == 404
    for bad in [{"minutes": 0}, {"kind": "race"}, {"day": "2099-01-01"}]:
        assert client.post(REHAB, json={**record, **bad}).status_code == 422


def test_recovery_api_boundaries(client):
    assert client.get("/api/recovery/check-ins/2099-01-01").status_code == 422
    assert (
        client.get(f"/api/recovery/history?start={NEXT}&end={DAY}").status_code == 422
    )
    assert client.get(PREF).headers["cache-control"] == "no-store"
    assert (
        client.get(HISTORY, headers={"Origin": "https://example.com"}).status_code
        == 403
    )
    assert client.put(DAILY, headers={"X-Lab": ""}, json={}).status_code == 403
