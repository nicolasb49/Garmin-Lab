"""Daily symptoms and check-ins are independent of activity journals."""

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
SYMPTOMS = f"/api/recovery/symptoms/{DAY}"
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
        db.put(conn, "profile", {"ftp": 200})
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
    gone = saved["observations"].pop()["id"]
    assert client.put(DAILY, json=saved).status_code == 409
    assert client.put(DAILY, json={**saved, "removed": [gone]}).json() == saved
    assert len(client.get(HISTORY).json()["observations"]) == 2
    assert client.put(DAILY, json={}).status_code == 409
    ids = [o["id"] for o in saved["observations"]]
    assert client.put(DAILY, json={"removed": ids}).status_code == 200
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


def test_symptoms_on_rest_days_and_shared_check_in(client):
    def put(items, removed=(), path=SYMPTOMS):
        return client.put(path, json={"observations": items, "removed": list(removed)})

    assert client.get(SYMPTOMS).json() == {"observations": []}
    assert not client.get("/api/log").json()["activities"]
    saved = put([ZERO, {**ZERO, "level": 4, "notes": "private"}]).json()["observations"]
    assert client.get(DAILY).json()["observations"] == saved
    assert client.get(HISTORY).json()["days"][0]["day"] == DAY
    assert "private" not in client.get(HISTORY).text
    assert put([], [o["id"] for o in saved]).json() == {"observations": []}
    assert client.get(HISTORY).json()["days"] == []
    check = client.put(
        DAILY, json={"fatigue": 4, "wellbeing": 2, "notes": "keep"}
    ).json()
    [item] = put([ZERO]).json()["observations"]
    assert put([item], path=f"/api/recovery/symptoms/{NEXT}").status_code == 409
    assert put([item, item]).status_code == 409
    assert put([{**ZERO, "session_id": "51-0"}], [item["id"]]).status_code == 422
    assert put([ZERO] * 101, [item["id"]]).status_code == 422
    assert client.get(SYMPTOMS).json() == {"observations": [item]}
    assert put([], [item["id"]]).json() == {"observations": []}
    assert client.get(DAILY).json() == check
    assert put([ZERO], path="/api/recovery/symptoms/2099-01-01").status_code == 422


def test_ratings_keep_their_moment_and_an_outdated_form_cannot_delete_them(client):
    opened = client.put(
        DAILY, json={"wellbeing": 4, "observations": [{**ZERO, "phase": "morning"}]}
    ).json()
    [morning] = opened["observations"]
    after = client.put(
        SYMPTOMS,
        json={"observations": [morning, {**ZERO, "level": 5, "phase": "after"}]},
    ).json()["observations"]
    assert [(o["phase"], o["level"]) for o in after] == [("morning", 0), ("after", 5)]
    assert [o["phase"] for o in client.get(HISTORY).json()["observations"]] == [
        "after",
        "morning",
    ]

    # The check-in was opened before the second rating, so it may not replace it.
    assert client.put(DAILY, json={**opened, "wellbeing": 1}).status_code == 409
    assert client.put(DAILY, json={**opened, "removed": [999]}).status_code == 409
    both = {**opened, "observations": after}
    assert client.put(DAILY, json={**both, "removed": [999]}).status_code == 409
    assert client.get(DAILY).json() == both

    untimed = [{k: v for k, v in o.items() if k != "phase"} for o in after]
    assert client.put(SYMPTOMS, json={"observations": untimed}).json() == {
        "observations": after
    }
    bad = [morning, {**after[1], "phase": "delayed"}]
    assert client.put(SYMPTOMS, json={"observations": bad}).status_code == 422
    assert client.get(DAILY).json() == both


def test_usual_symptoms_offer_recurring_labels_without_scores(client):
    def rate(back, *items):
        path = f"/api/recovery/symptoms/{TODAY - timedelta(days=back)}"
        assert client.put(path, json={"observations": list(items)}).status_code == 200

    calf, once = {**ZERO, "region": 2}, {**ZERO, "symptom": 5, "level": 3}
    rate(1, calf, once)
    rate(2, calf, {**calf, "phase": "after"}, ZERO)
    rate(3, ZERO)
    rate(40, {**ZERO, "region": 3})
    rate(41, {**ZERO, "region": 3})
    usual = [{"region": 1, "symptom": 4}, {"region": 2, "symptom": 4}]
    path = "/api/recovery/usual-symptoms/"
    assert client.get(path + str(TODAY)).json() == usual
    # A day never suggests its own rows, and a second rating that day counts once.
    assert client.get(path + str(TODAY - timedelta(days=2))).json() == []
    assert client.get(path + "2099-01-01").status_code == 422
    prefs = client.get(PREF).json()
    next(i for i in prefs["labels"] if i["id"] == 2)["active"] = False
    client.put(PREF, json=prefs)
    assert client.get(path + str(TODAY)).json() == usual[:1]


def test_journal_and_workout_changes_leave_symptoms_untouched(client):
    manual = client.post("/api/strength", json=MANUAL).json()["id"]
    garmin = recording("strength_training")
    saved = client.put(
        SYMPTOMS, json={"observations": [{**ZERO, "notes": "private"}]}
    ).json()
    path = journal(manual)
    entry = client.put(path, json={"notes": "keep this"}).json()
    assert "observations" not in entry
    assert client.put(path, json={"observations": [ZERO]}).status_code == 422
    assert client.get(path).json() == entry
    assert client.post(f"/api/strength/{manual}/link/{garmin}").status_code == 200
    assert client.get(journal(garmin)).json() == entry
    assert client.put(journal(garmin), json={}).status_code == 200
    recording("strength_training", name="Refreshed")
    other = client.post("/api/strength", json=MANUAL).json()["id"]
    assert client.delete("/api/strength/" + other).status_code == 200
    assert client.get(SYMPTOMS).json() == saved
    assert "observations" not in client.get("/api/log").text
    assert client.get(journal("missing")).status_code == 404


def test_old_activity_observations_move_once_to_their_observed_day(client):
    sid = client.post("/api/strength", json=MANUAL).json()["id"]
    client.put(journal(sid), json={"notes": "journal"})
    client.put(DAILY, json={"wellbeing": 4, "notes": "check-in"})
    with db.connect() as conn:
        conn.executescript("""
            DROP TABLE observations;
            CREATE TABLE observations(
                id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT, region INTEGER, symptom INTEGER,
                level INTEGER, phase TEXT, session_id TEXT, observed_at TEXT, notes TEXT);
            CREATE INDEX observation_day ON observations(day);
            CREATE INDEX observation_session ON observations(session_id);
        """)
        conn.executemany(
            "INSERT INTO observations VALUES(?,?,1,4,?,?,?,?,?)",
            [
                (1, DAY, 0, "daily", None, None, "daily"),
                (2, NEXT, 2, "before", sid, None, "moved workout"),
                (3, DAY, 3, "during", sid, None, "during"),
                (4, DAY, 4, "after", "missing", None, "orphan"),
                (5, NEXT, 5, "delayed", sid, NEXT + "T16:30:00", "private follow-up"),
            ],
        )
    db.init()
    db.init()
    check = client.get(DAILY).json()
    assert check["wellbeing"] == 4 and check["notes"] == "check-in"
    assert [o["id"] for o in check["observations"]] == [1, 2, 3, 4]
    assert client.get(journal(sid)).json()["notes"] == "journal"
    assert "observations" not in client.get(journal(sid)).json()
    assert client.delete("/api/strength/" + sid).status_code == 200
    history = client.get(HISTORY).json()
    assert [d["day"] for d in history["days"]] == [NEXT, DAY]
    assert [o["observed_day"] for o in history["observations"]] == [
        NEXT,
        DAY,
        DAY,
        DAY,
        DAY,
    ]
    assert all(
        "session_id" not in o and "notes" not in o for o in history["observations"]
    )
    path = f"/api/recovery/symptoms/{NEXT}"
    [later] = client.get(path).json()["observations"]
    assert later["notes"] == "private follow-up" and later["phase"] == "delayed"
    edited = {**later, "level": 6}
    assert client.put(path, json={"observations": [edited]}).json() == {
        "observations": [edited]
    }
    with db.connect() as conn:
        assert (
            conn.execute("SELECT observed_at FROM observations WHERE id=5").fetchone()[
                0
            ]
            == NEXT + "T16:30:00"
        )
        assert (
            conn.execute(
                "SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='observations'"
            ).fetchone()[0]
            == 3
        )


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
