from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient

from garmin_lab.api import app
from garmin_lab.metrics import calculate, exposure, weekly


def test_timer_gap_and_load():
    events = [
        {
            "timestamp": datetime.fromtimestamp(t, UTC),
            "event": "timer",
            "event_type": kind,
        }
        for t, kind in [(2, "stop"), (5, "start")]
    ]
    points = [{"t": 0, "hr": 110}, {"t": 6, "hr": 130}, {"t": 20, "hr": 170}]
    hist, gaps = exposure(points, events, 0, 25)
    assert hist == {"110": 3, "170": 5} and gaps == 1
    result = calculate(
        "running", 25, None, {}, hist, {"zones": [90, 110, 130, 150, 170]}
    )
    assert result["hrSeconds"] == 8 and result["load"] == pytest.approx(31 / 60)
    assert "load" not in calculate("running", 25, None, {}, hist, {})


def test_sport_metrics():
    assert calculate("running", 300, 1000, {}, {}, {})["pace"] == 300
    swim = calculate("swimming", 1200, 1000, {"activeTime": 1000}, {}, {"css": 90})
    assert swim["cssPct"] == 90 and swim["pace"] == 100
    bike = calculate("cycling", 3600, 30000, {"power": 200}, {}, {"ftp": 250})
    assert bike["ftpPct"] == 80 and bike["kph"] == pytest.approx(30)
    assert calculate("strength", 0, 0, {}, {}, {}) == {}


def test_missing_weeks_and_weighted_averages():
    samples = [
        {
            "start": "2025-01-08",
            "sport": "running",
            "duration": t,
            "hr": h,
            "distance": 1000,
        }
        for t, h in [(200, 150), (400, 120)]
    ]
    empty, week = weekly(
        samples, [{"day": "2025-01-08", "hrv": 55}], "running", 2, date(2025, 1, 9)
    )
    assert empty["duration"] is None and empty["hrv"] is None
    assert week["hr"] == 130 and week["pace"] == 300 and week["hrv"] == 55


def test_local_api_profile_plan_and_guards():
    with TestClient(app, base_url="http://127.0.0.1") as c:
        assert c.get("/api/log").json()["activities"] == []
        assert c.get("/api/status").json()["configured"] is False
        assert c.get("/api/log", headers={"host": "example.com"}).status_code == 400
        assert c.post("/api/sync").status_code == 403
        c.headers.update({"X-Lab": "1"})
        assert (
            c.post("/api/sync", headers={"origin": "https://example.com"}).status_code
            == 403
        )
        assert c.post("/api/sync").status_code == 409
        assert (
            c.put("/api/profile", json={"zones": [80, 90, 90, 140, 170]}).status_code
            == 422
        )
        assert c.put("/api/profile", json={"ftp": 220}).status_code == 200
        plan = {
            "day": "2026-04-04",
            "kind": "workout",
            "sport": "running",
            "title": "Test",
            "steps": [{"label": "Test", "minutes": 1.5, "repeat": 2}],
        }
        pid = c.post("/api/plans", json=plan).json()["id"]
        assert c.get("/api/log").json()["plans"][0]["duration"] == 180
        assert (
            c.put(f"/api/plans/{pid}", json={**plan, "day": "2026-05-01"}).status_code
            == 200
        )
        assert c.delete(f"/api/plans/{pid}").status_code == 200
        assert c.get("/api/log").json()["plans"] == []
        assert c.get("/.env").status_code == 404
        assert c.get("/api/trends?sport=running&weeks=4").status_code == 200


def test_weekly_cutoff_coverage_and_real_zero_power():
    today = date(2026, 1, 7)
    ride = {
        "start": "2026-01-08",
        "sport": "cycling",
        "duration": 300,
        "distance": 1000,
        "power": 200,
    }
    health = [{"day": f"2026-01-0{i}", "hrv": 40 if i < 8 else 80} for i in range(5, 9)]
    [empty] = weekly([ride], [], "cycling", 1, today)
    assert empty["count"] is None and empty["power"] is None
    [covered] = weekly([ride], health, "cycling", 1, today)
    assert covered["count"] == 0 and covered["hrv"] == 40
    [week] = weekly(
        [ride, dict(ride, start=str(today), power=0)], health, "cycling", 1, today
    )
    assert week["count"] == 1 and week["power"] == 0
    assert week["duration"] == 300
