from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.analyst.evidence import Focus, evidence
from garmin_lab.api import app

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})


@pytest.mark.parametrize(
    "topic",
    [
        "performance",
        "overview",
        "bricks",
        "symptoms",
        "return",
        "before",
        "weekly",
        "goals",
        "sessions",
        "training",
        "insight",
        "recovery",
    ],
)
def test_empty_evidence_is_safe(topic):
    r = client.post("/api/analyst/evidence", json={"topic": topic})
    assert r.status_code == 200
    assert r.json()["facts"][0]["id"] == "F1"


def test_no_query_injection_or_made_up_dates():
    for payload in [
        {"sql": "delete from days"},
        {"start": "2040-01-01"},
        {"previous": str(date.today())},
        {"topic": "insight", "query": {"x": "unknown", "y": "hrv"}},
        {"facts": [{"title": "fake"}]},
    ]:
        assert client.post("/api/analyst/evidence", json=payload).status_code == 422


def test_evidence_keeps_only_relevant_fields_and_ids():
    with db.connect() as c:
        for i in range(84):
            d = str(date.today() - timedelta(days=i + 1))
            c.execute(
                "INSERT INTO days VALUES (?,?)",
                (
                    d,
                    db.encode({"sleep": 25200 if i < 42 else 21600, "notes": "secret"}),
                ),
            )
            if i >= 3:
                continue
            c.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            c.execute(
                "INSERT INTO sessions VALUES(?,?,?,?,?,3600,10000,'{}','{}',NULL,'[]')",
                (str(i), i, d, "running", "secret name"),
            )
            c.execute(
                "INSERT INTO journals VALUES (?,?)",
                (str(i), db.encode({"notes": "secret"})),
            )
    result = evidence(Focus(topic="training", sport="running"))
    assert "secret" not in db.encode(result)
    assert "180 min" in result["facts"][0]["text"]
    assert "420 min" in db.encode(result)
    assert set(result["facts"][0]["ids"]) == {"0", "1", "2"}
    assert "previous=" in result["facts"][0]["link"]
    assert (
        evidence(Focus(topic="sessions", sport="cycling"))["facts"][0]["level"]
        == "insufficient"
    )


def test_selected_recovery_chart_honours_baseline_and_measurement():
    with db.connect() as c:
        for i in range(20):
            d = str(date.today() - timedelta(days=i + 1))
            c.execute(
                "INSERT INTO days VALUES (?,?)",
                (d, db.encode({"battery": 75 if i else 82, "score": 66})),
            )
    r = evidence(Focus(topic="chart", lanes=["battery"]))
    assert len(r["facts"]) == 1
    assert "82.0" in r["facts"][0]["text"] and "75.0" in r["facts"][0]["text"]
    assert "66" not in r["facts"][0]["text"]


def test_empty_ftp_and_incomplete_volume_never_claim_a_change():
    for q in (Focus(topic="ftp"), Focus(topic="volume", metric="distance")):
        assert evidence(q)["facts"][0]["level"] == "insufficient"


def test_timeline_explanations_only_include_selected_rows():
    q = Focus(topic="training", sport="running", lanes=["sleep", "rehab"])
    with db.connect() as c:
        c.execute(
            "INSERT INTO rehab(day,kind,minutes,notes) VALUES(?,?,?,?)",
            (str(q.end), "other", 30, "privatenote"),
        )
    data = evidence(q)
    assert [f["title"] for f in data["facts"]] == ["Sleep", "Rehab"]
    assert "1 logged" in data["facts"][1]["text"]
    assert "privatenote" not in db.encode(data)


def test_default_periods_match_insights_and_keep_weekly_summary_separate():
    comparison = Focus(topic="performance")
    insights = Focus(topic="insight")
    weekly = Focus(topic="weekly")
    assert comparison.previous == insights.start == insights.end - timedelta(days=83)
    assert comparison.start == comparison.end - timedelta(days=41)
    assert weekly.start == weekly.end - timedelta(days=6)
    assert weekly.previous == weekly.end - timedelta(days=13)


def test_goal_facts_use_only_selected_targets():
    with db.connect() as c:
        db.put(c, "recovery_goals", ["Swim", "Strength"])
        db.put(
            c,
            "goal_measures",
            {"swimDistance": 1500, "strengthExercise": "Bench press"},
        )
    facts = evidence(Focus(topic="goals"))["facts"]
    assert "1500 m" in facts[0]["text"] and "Bench press" in facts[1]["text"]
    with db.connect() as c:
        db.put(c, "goal_measures", {"swimDistance": None, "strengthExercise": None})
    facts = evidence(Focus(topic="goals"))["facts"]
    assert "target" not in facts[0]["text"] and "exercise" not in facts[1]["text"]
