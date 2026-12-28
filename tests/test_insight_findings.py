"""Descriptive changes, evidence tiers and calendar-window regressions."""

from datetime import date, datetime

import numpy as np
import pytest
from fastapi.testclient import TestClient

from garmin_lab import db, usefulness
from garmin_lab.api import app
from garmin_lab.insights import router
from garmin_lab.insights.catalog import Query, Settings
from garmin_lab.insights.data import DAY, Session, Snapshot
from garmin_lab.insights.engine import evaluate
from garmin_lab.insights.observations import observations

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
url = "/api/insights"


def recorded_example(c, end):
    """HRV has all adjustments. The symptom series lacks many prior ratings."""
    rng = np.random.default_rng(42)
    previous = 40
    for i in range(84):
        day = end - (83 - i) * DAY
        minutes = int(rng.integers(1, 9)) * 10
        stats = {"hr": int(rng.integers(115, 155))}
        metrics = {
            "sleep": int(rng.integers(22000, 27000)) + (1800 if i >= 42 else 0),
            "resting": 60 if i < 42 else 58,
            "hrv": round(90 - previous * 0.5 + rng.normal(), 2),
        }
        c.execute("INSERT INTO days VALUES(?,?)", (str(day), db.encode(metrics)))
        c.execute(
            "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')", (i,)
        )
        c.execute(
            """INSERT INTO sessions VALUES(?,?,?,'cycling','Ride',?,10000,?,'{}',NULL,'[]')""",
            (str(i), i, str(day), minutes * 60, db.encode(stats)),
        )
        if i % 5:
            c.execute(
                """INSERT INTO observations(day,region,symptom,level,phase,notes)
               VALUES(?,2,4,?,'daily','private note')""",
                (str(day), previous // 10 + int(rng.integers(-1, 2))),
            )
        previous = minutes


def test_default_screen_ranked_tiers_and_manual_limits():
    end = date.today() - DAY
    with db.connect() as c:
        recorded_example(c, end)
    data = client.get(url).json()
    assert data["start"] == str(end - 83 * DAY) and data["recentFrom"] == str(
        end - 41 * DAY
    )
    assert data["end"] == str(end)
    assert data["supported"] and data["emerging"] and data["observations"]
    assert data["recordedDays"] == 84 and "private note" not in str(data)
    assert set(data["supported"]).isdisjoint(data["emerging"])
    for key, status in [("supported", "consistent"), ("emerging", "exploratory")]:
        for i in data[key]:
            q = data["questions"][i]
            assert q["stage"] == key and not q["hidden"]
            assert q["status"] == status and q["family"] == len(data["questions"])
            assert bool(q["cautions"]) == (status == "exploratory")
            assert q["interval"][0] * q["interval"][1] > 0
            assert sum(q["halfCounts"]) == q["n"]
            detail = client.get(
                f"{url}/questions/{i}?revision={data['revision']}"
            ).json()
            assert detail["start"] == data["start"] and detail["effect"] == q["effect"]
    selected = data["questions"][data["supported"][0]]
    manual = client.post(url + "/explore", json=selected["query"]).json()
    assert (
        manual["status"] == "exploratory" and manual["family"] == 1 and manual["manual"]
    )
    assert (
        manual["effect"] == selected["effect"]
        and manual["recentFrom"] == data["recentFrom"]
    )


def test_hiding_keeps_the_family_and_intervals_and_both_caches(monkeypatch):
    with db.connect() as c:
        recorded_example(c, date.today() - DAY)
    review = "/api/usefulness"
    original = client.get(url).json()
    before = client.get(review).json()
    assert before["history"][-1]["reported"] == len(
        original["supported"] + original["emerging"]
    )
    hidden = [original["supported"][0], original["emerging"][0]]

    def miss(*args):
        pytest.fail("Hiding or reviewing usefulness evicted a cached screen")

    with monkeypatch.context() as patch:
        patch.setattr(router, "prepare", miss)
        patch.setattr(router, "screen", miss)
        patch.setattr(usefulness, "prepare", miss)
        for i in hidden:
            key = original["questions"][i]["key"]
            assert client.put(
                review + "/hidden", json={"key": key, "hidden": True}
            ).is_success
            detail = client.get(
                f"{url}/questions/{i}?revision={original['revision']}"
            ).json()
            assert detail["hidden"]
        current = client.get(url).json()
        after = client.get(review).json()
    assert after["history"] == before["history"]
    assert all(after["questions"][i]["hidden"] for i in hidden)
    assert not set(hidden).intersection(
        current["top"] + current["supported"] + current["emerging"]
    )
    assert current["revision"] == original["revision"]
    # Force a fresh fit with the preferences in place.
    client.get(url + "?weeks=4")
    fresh = client.get(url).json()
    assert fresh == current
    for i, q in enumerate(original["questions"]):
        assert fresh["questions"][i] == {**q, "hidden": i in hidden}


def test_observations_without_associations_and_no_history_leakage():
    anchor = date(2025, 2, 14)
    with db.connect() as c:
        for i in (-1, 0, 1, 2, 41, 42, 43, 83, 84):
            metrics = {
                "hrv": 42,
                "sleep": 3600 * (7 if i < 42 else 8),
                "score": 80 if i < 42 else 90,
            }
            if i < 43:
                metrics["resting"] = 60
            c.execute(
                "INSERT INTO days VALUES(?,?)",
                (str(anchor + i * DAY), db.encode(metrics)),
            )
    data = client.get(url + "?end=" + str(anchor + 83 * DAY)).json()
    assert not data["emerging"] and not data["supported"]
    assert data["recordedDays"] == 7
    (score,) = data["observations"]
    assert score["key"] == "score"
    assert (score["previous"], score["current"], score["delta"]) == (80, 90, 10)
    assert (score["before"], score["after"]) == (4, 3)
    assert "effect" not in score


@pytest.mark.parametrize("pairs", [31, 32])
def test_review_and_insights_use_the_same_pairs_means_and_minimum(pairs):
    end = date.today() - DAY
    with db.connect() as c:
        for i in range(84):
            day = end - (83 - i) * DAY
            j = i % 42
            # Outliers move the mean. Large unpaired readings must not move it.
            if i < 42:
                metrics = {"sleep": 25200, "hrv": 42, "resting": 60}
                if j >= pairs:
                    metrics = {"sleep": 36000, "hrv": 120, "resting": 90}
            elif j < pairs:
                metrics = {
                    "sleep": 28800 + (3600 if j == 0 else 0),
                    "hrv": 42,
                    "resting": 50 if j == 0 else 60,
                }
            else:
                metrics = {}
            c.execute("INSERT INTO days VALUES(?,?)", (str(day), db.encode(metrics)))
    review = client.get("/api/review").json()["recovery"]
    assert client.get("/api/progress").json()["recovery"] == review
    assert all(row["pairs"] == pairs for row in review.values())
    observed = {o["key"]: o for o in client.get(url).json()["observations"]}
    if pairs == 31:
        assert not observed
        assert all(row["delta"] is None for row in review.values())
        return
    assert observed.keys() == review.keys()
    for key, row in observed.items():
        assert row["before"] == row["after"] == row["window"] == pairs
        for field in ("previous", "current", "delta"):
            scale = 3600 if key == "sleep" else 1
            assert row[field] * scale == pytest.approx(review[key][field])
    assert observed["sleep"]["earlierRange"] == [7, 7]
    assert observed["sleep"]["recentRange"] == [8, 8]
    assert observed["sleep"]["delta"] == 1 + 1 / pairs
    assert observed["hrv"]["delta"] == 0
    assert observed["resting"]["delta"] == -10 / pairs


def test_one_sided_data_cannot_pass_even_with_many_observations():
    start = date(2025, 1, 1)
    snap = Snapshot(start, start + 167 * DAY)
    rng = np.random.default_rng(2)
    for i in range(84):
        x = rng.uniform(6, 9)
        snap.daily[start + i * DAY] = {"sleep": x * 3600, "hrv": x * 10 + rng.normal()}
    report = evaluate(
        snap,
        Query(x="sleep", y="hrv"),
        Settings(coverage=50),
        topic="recovery",
        family=20,
    )
    assert report["halfCounts"] == [84, 0] and report["halves"][1] is None
    assert report["status"] == "insufficient"
    assert "tended" not in report["title"]


def test_uneven_calendar_coverage_is_exploratory():
    start = date(2025, 1, 1)
    snap = Snapshot(start, start + 167 * DAY)
    rng = np.random.default_rng(8)
    for i in [*range(0, 84, 5), *range(84, 168)]:
        x = rng.uniform(6, 9)
        snap.daily[start + i * DAY] = {"sleep": x * 3600, "hrv": x * 10 + rng.normal()}
    report = evaluate(
        snap, Query(x="sleep", y="hrv"), Settings(), topic="recovery", family=20
    )
    assert report["halfCounts"] == [17, 84]
    assert report["status"] == "exploratory"
    assert any("quarter" in reason for reason in report["cautions"])


def test_observed_pace_needs_five_distinct_dates_per_window_under_one_condition():
    start = date(2025, 1, 1)
    snap = Snapshot(start, start + 83 * DAY)
    for i in [*range(5), *range(42, 47)]:
        day = start + i * DAY
        when = datetime.combine(day, datetime.min.time())
        for j in range(2):
            condition = "25 m pool" if i != 46 or j else "50 m pool"
            result = {("swim", condition): 110 if i < 42 else 105} if j == 0 else {}
            snap.sessions[day].append(
                Session(
                    str(j), when, "swimming", 600, None, {}, (), set(), False, result
                )
            )
    (volume,) = observations(snap, ["swimming"])
    assert volume["key"] == "minutes" and volume["current"] == 20
    last = snap.sessions[start + 46 * DAY]
    last[1].results[("swim", "25 m pool")] = 105
    pace, volume = observations(snap, ["swimming"])
    assert pace["before"] == pace["after"] == 5
    assert pace["match"] == "25 m pool" and pace["delta"] == -5
    last[0].duration = None
    assert observations(snap, ["swimming"])[1]["after"] == 4


def test_symptom_observations_keep_explicit_zero_and_ignore_unrated_dates():
    with db.connect() as c:
        for i in [1, 2, 3, 44, 45, 46]:
            for level in [0, 2 if i > 42 else 0]:
                c.execute(
                    """INSERT INTO observations(day,region,symptom,level,phase,notes)
                      VALUES(?,2,4,?,'daily','private note')""",
                    (str(date.today() - i * DAY), level),
                )
    (rating,) = client.get(url).json()["observations"]
    assert rating["topic"] == "symptoms"
    assert rating["after"] == rating["before"] == 3
    assert rating["previous"] == 2 and rating["current"] == 0 and rating["delta"] == -2


def test_equal_sleep_means_stay_equal_when_converted_to_hours():
    with db.connect() as c:
        for i in range(84):
            seconds = 22019 if i < 42 else (22018 if i % 2 else 22020)
            c.execute(
                "INSERT INTO days VALUES(?,?)",
                (
                    str(date.today() - (84 - i) * DAY),
                    db.encode({"sleep": seconds}),
                ),
            )
    (sleep,) = client.get(url).json()["observations"]
    assert sleep["previous"] == sleep["current"] == 22019 / 3600
    assert (
        sleep["delta"]
        == client.get("/api/review").json()["recovery"]["sleep"]["delta"]
        == 0
    )
