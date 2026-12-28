"""Synthetic longitudinal logs only. No user database or network access."""

from datetime import date, datetime, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from garmin_lab import db, priorities
from garmin_lab.api import app
from garmin_lab.insights import router
from garmin_lab.insights.catalog import Query, Settings
from garmin_lab.insights.data import DAY, Session, Snapshot, prepare
from garmin_lab.insights.engine import screen, stage, summarize
from garmin_lab.insights.features import Pairs, pair, recorded
from garmin_lab.insights.stats import analyze

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
start = date(2023, 1, 1)
period = "?end=2023-06-30&weeks=26"


def regression(x, y, *, eligible=None, other=None, **options):
    controls = ["Calendar trend"]
    if other is not None:
        controls.append("Training duration")
    rows = []
    for i, (a, b) in enumerate(zip(x, y, strict=True)):
        day = start + DAY * i
        cov = {"Calendar trend": day.toordinal()}
        if other is not None:
            cov["Training duration"] = other[i]
        rows.append({"x": a, "y": b, "day": str(day), "cov": cov})
    pairs = Pairs(rows, eligible or len(rows), "", {}, controls, [])
    return analyze(
        pairs, settings=Settings(), binary=options.pop("binary", False), **options
    )[0]


def test_known_effect_and_multiple_search_penalty():
    rng = np.random.default_rng(42)
    x = rng.normal(size=160)
    y = -2 * x + rng.normal(size=len(x)) + 0.03 * np.arange(len(x))
    auto = regression(x, y, family=20)
    manual = regression(x, y, manual=True)
    assert auto["status"] == "consistent" and manual["status"] == "exploratory"
    assert (
        auto["interval"][0]
        < -2 * (auto["high"] - auto["low"])
        < auto["interval"][1]
        < 0
    )
    assert auto["interval"][1] > manual["interval"][1]
    assert auto == regression(x, y, family=20)


def test_automatic_questions_have_decisions_and_stable_keys():
    snap = Snapshot(start, start + 83 * DAY)
    snap.sports.add("soccer")
    snap.exercises["squat"] = 1
    for region in range(1, 4):
        key = f"symptom:{region}:4"
        snap.symptoms[key] = f"Region {region} · Pain"
        snap.daily.setdefault(start, {})[key] = 0
    questions = screen(snap, Settings())
    assert len({q["key"] for q in questions}) == len(questions) == 34
    assert all(q["decision"].strip() for q in questions)
    assert all("physio" in q["decision"] for q in questions if q["topic"] == "symptoms")
    assert {q["stage"] for q in questions} == {"none", "waiting"}
    snap.sports.clear()
    snap.symptoms["symptom:2:4"] = "Renamed · Pain"
    moved = screen(snap, Settings(minimum=30))
    assert [q["key"] for q in moved] == [
        q["key"] for q in questions if q["topic"] != "football"
    ]


def test_inconclusive_requires_an_estimate_and_ignores_reason_text():
    rng = np.random.default_rng(102)
    x, y = rng.normal(size=(2, 160))
    result = regression(x, y)
    assert "interval" in result
    result["reason"] = "Changed wording"
    assert stage(result) == "inconclusive"
    assert stage(regression(x[:20], y[:20])) == "waiting"
    assert stage(regression(x[:30], y[:30])) == "waiting"


def test_no_claim_for_sparsity_noise_leverage_or_reversed_halves():
    rng = np.random.default_rng(102)
    x = rng.normal(size=160)
    noise = rng.normal(size=160)
    y = x + noise
    for report in (
        regression(x, noise),
        regression(x, y, eligible=360),
        regression(x[:20], y[:20]),
        regression(x[:32], y[:32]),
        regression(x, 2 * x),
        regression(x, np.ones(len(x))),
        regression(np.r_[x, 1000], np.r_[noise, 10000]),
        regression(x, np.where(np.arange(len(x)) < 80, 5, -1) * x + noise),
        regression(np.arange(len(x)) < 5, y, binary=True),
    ):
        assert report["status"] == "insufficient", report


def test_adjustment_blocks_duration_confound_and_shared_fitness_trend():
    rng = np.random.default_rng(22)
    duration = rng.normal(size=200)
    x = duration + rng.normal(size=200)
    y = 4 * duration + rng.normal(size=200)
    assert regression(x, y)["status"] == "consistent"
    assert regression(x, y, other=duration)["status"] == "insufficient"
    trend = np.linspace(-4, 4, len(x))
    noise = rng.normal(size=len(x))
    # These independent draws have a chance correlation. A single nominal
    # interval excludes zero, but the automatic family must withhold it.
    assert regression(trend + x, trend + noise, family=20)["status"] == "insufficient"
    # Enforce a zero partial slope by construction to isolate calendar drift.
    design = np.column_stack([np.ones(len(x)), trend, trend**2, x])
    residual = noise - design @ np.linalg.lstsq(design, noise, rcond=None)[0]
    assert regression(trend + x, trend + residual)["status"] == "insufficient"
    assert regression(trend, trend + y)["status"] == "insufficient"


def test_repeated_daily_values_widen_uncertainty():
    rng = np.random.default_rng(862)
    x = np.repeat(rng.normal(size=40), 5)
    y = 2 * x + np.repeat(rng.normal(size=40), 5)
    shuffled = rng.permutation(len(x))
    clustered = regression(x, y)
    mixed = regression(x[shuffled], y[shuffled])
    assert np.ptp(clustered["interval"]) > 1.3 * np.ptp(mixed["interval"])


def test_automatic_screen_detail_privacy_caching_and_invalidation(monkeypatch):
    rng = np.random.default_rng(12)
    with db.connect() as c:
        for i in range(170):
            day = start + i * DAY
            minutes = int(rng.integers(1, 9)) * 10
            stats = {"hr": int(rng.integers(115, 155)), "garminLoad": minutes}
            c.execute(
                "INSERT INTO days VALUES(?,?)",
                (str(day), db.encode({"sleep": int(rng.integers(19000, 30000))})),
            )
            c.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            c.execute(
                "INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (
                    str(i),
                    i,
                    str(day) + "T07:30:00",
                    "cycling",
                    "Ride",
                    minutes * 60,
                    10000,
                    db.encode(stats),
                    "{}",
                    None,
                    "[]",
                ),
            )
            c.execute(
                "INSERT INTO journals VALUES(?,?)",
                (
                    str(i),
                    db.encode({"notes": "private diary", "rpe": 5, "tags": ["road"]}),
                ),
            )
            if i % 5:
                level = minutes // 10 + int(rng.integers(-1, 2))
                c.execute(
                    "INSERT INTO observations(day,region,symptom,level,phase,notes) VALUES(?,2,4,?,'daily','private note')",
                    (str(day + DAY), level),
                )
    root = "/api/insights"
    response = client.get(root + period)
    assert response.status_code == 200, response.text[:150]
    log = response.json()
    assert "private" not in response.text
    result = log["questions"][log["top"][0]]
    assert result["query"]["x"] == "longest" and result["status"] == "exploratory"
    assert result["omitted"] == ["Symptom level before exposure"]
    assert "the day after longer cycling sessions" in result["title"]
    assert result["n"] == 136 and result["coverage"] == 0.8 and "rows" not in result
    assert result["interval"][0] > 0
    url = f"{root}/questions/{result['index']}{period}&revision={log['revision']}"
    with monkeypatch.context() as m:
        m.setattr(router, "prepare", lambda *a: pytest.fail("snapshot cache miss"))
        m.setattr(router, "screen", lambda *a: pytest.fail("screen cache miss"))
        detail = client.get(url)
        assert "private" not in detail.text
        row = detail.json()["rows"][0]
        assert (
            row["ids"] == ["1"]
            and row["from"] == "2023-01-02"
            and row["day"] == "2023-01-03"
        )
    custom = client.post(root + "/explore" + period, json=result["query"]).json()
    assert custom["status"] == "exploratory" and custom["effect"] == result["effect"]
    with db.connect() as c:
        c.execute("UPDATE observations SET level=0")
    assert client.get(url).status_code == 409
    assert not client.get(root + period).json()["top"]


def test_empty_state_settings_goals_and_validation():
    root = "/api/insights"
    empty = client.get(root + period).json()
    assert empty["top"] == [] and empty["order"][:2] == ["symptoms", "recovery"]
    assert client.get(root + "?end=" + str(date.today())).status_code == 422
    assert client.get(root + "?weeks=999").status_code == 422
    for data in ({"minimum": 5}, {"focus": {"missing": "swimming"}}, {"coverage": 0}):
        assert client.put(root + "/settings", json=data).status_code == 422
    data = {"minimum": 35, "coverage": 85, "focus": {empty["goals"][0]: "football"}}
    assert client.put(root + "/settings", json=data).is_success
    saved = client.get(root + period).json()
    assert saved["order"][0] == "football" and all(
        q["minimum"] == 35 for q in saved["questions"]
    )
    focus = priorities.resolve(["Swim", "Recover after injury"], {})
    assert priorities.topic_order(focus)[0] == "swimming"
    for q in (
        {"x": "hrv", "y": "hrv"},
        {"x": "hrvDelta", "y": "hrv"},
        {"x": "minutes", "y": "hrv"},
        {"x": "sleep", "y": "run", "lag": -1},
        {"x": "priorLower", "y": "runEff"},
        {"x": "load7", "y": "unknown"},
    ):
        assert client.post(root + "/explore" + period, json=q).status_code == 422


def test_rank_uses_objectives_then_size_and_excludes_failed_tests():
    results = [
        {
            "status": "consistent",
            "topic": t,
            "n": 90,
            "coverage": 0.9,
            "standardized": v,
        }
        for t, v in [
            ("strength", 0.4),
            ("swimming", 0.9),
            ("swimming", 0.95),
            ("strength", 0.99),
        ]
    ]
    results[-1]["status"] = "insufficient"
    assert summarize(results, ["strength", "swimming"])["top"] == [0, 2, 1]
    assert summarize(results, ["swimming", "strength"])["top"] == [2, 1, 0]


def test_local_sets_repeated_sessions_and_daily_peak_not_imputed():
    with db.connect() as c:
        c.execute("INSERT INTO days VALUES(?,?)", (str(start), '{"sleep":28800}'))
        for i in range(2):
            c.execute(
                "INSERT INTO manual_strength VALUES(?,?,?,?)",
                (str(i), f"{start}T1{i}:00:00", "Legs", 1800),
            )
            sets = [
                {"reps": 5, "weight": 200, "warmup": True},
                {"reps": 5, "weight": 60},
                {"reps": 5, "weight": 70 + 10 * i, "rir": 1},
            ]
            c.execute(
                "INSERT INTO strength_entries VALUES(?,?)",
                (str(i), db.encode([{"name": "Squat", "sets": sets}])),
            )
        for i, level in [(0, 0), (2, 2), (2, 4)]:
            c.execute(
                "INSERT INTO observations(day,region,symptom,level,phase,notes) VALUES(?,2,4,?,'daily','')",
                (str(start + DAY * i), level),
            )
        snap = prepare(c, start, start + DAY * 2)
    result = pair(snap, Query(x="sleep", y="lift"))
    assert (
        result.eligible == 1 and result.rows[0]["x"] == 8 and result.rows[0]["y"] == 70
    )
    assert len(snap.conditions["max"]) == 1
    assert recorded(snap, start, "symptom:2:4") == 0
    assert recorded(snap, start + DAY, "symptom:2:4") is None
    assert recorded(snap, start + 2 * DAY, "symptom:2:4") == 4
    assert recorded(snap, start + 2 * DAY, "change:2:4") is None
    assert not pair(snap, Query(x="volume", y="symptom:2:4", lag=1)).rows


def test_no_future_information_in_baseline_load_or_exact_windows():
    snap = Snapshot(start, start + 14 * DAY)
    day = snap.end
    for d in snap.dates():
        snap.monitored.add(d)
        snap.daily[d] = {"hrv": 40 if d < day else 60}
    assert recorded(snap, day, "hrvDelta") == 20
    now = datetime.combine(day, datetime.min.time()) + timedelta(hours=12)
    run = Session(
        "r",
        now,
        "running",
        1800,
        5000,
        {"load": 200},
        ("shoes",),
        set(),
        False,
        {("runEff", "level"): 320},
    )
    snap.sessions[day].append(run)
    squat = Session(
        "s",
        now - timedelta(hours=25),
        "strength",
        1200,
        None,
        {"load": 50},
        (),
        {"squat"},
        True,
        {},
    )
    snap.sessions[day - DAY].append(squat)
    late = Query(x="priorLower", y="runEff", window="24-48", tag="shoes")
    snap.tags.add("shoes")
    assert pair(snap, late).rows[0]["x"] == 1
    load = Query(x="load7", y="runEff")
    assert pair(snap, load).rows[0]["x"] == 50
    squat.time = now - timedelta(hours=24)
    assert not pair(snap, late).rows
    assert (
        pair(snap, Query(x="priorLower", y="runEff", window="0-24")).rows[0]["x"] == 1
    )
    squat.lifts.clear()
    assert not pair(snap, Query(x="priorLower", y="runEff", window="0-24")).rows
    snap.monitored.remove(day - 3 * DAY)
    assert not pair(snap, load).rows


def test_mixed_sports_vs_one_sport_balanced_groups_and_timing():
    rng = np.random.default_rng(103)
    snap = Snapshot(start, start + 119 * DAY)
    for i, d in enumerate(snap.dates()):
        now = datetime.combine(d, datetime.min.time())
        both = bool(rng.integers(2))
        for sport in ["cycling", "strength"] if both else ["cycling"]:
            snap.sessions[d].append(
                Session(
                    sport,
                    now,
                    sport,
                    int(rng.integers(800, 4500)),
                    None,
                    {},
                    (),
                    set(),
                    False,
                    {},
                )
            )
        snap.daily.setdefault(d, {})["sleep"] = float(rng.uniform(6, 9)) * 3600
        snap.daily.setdefault(d + DAY, {})["hrv"] = float(55 + 8 * both + rng.normal())
    q = Query(x="mix", y="hrv", sport="cycling", partner="strength", lag=1)
    pairs = pair(snap, q)
    report, _ = analyze(pairs, True, Settings(), family=20)
    assert report["status"] == "consistent" and sum(report["groups"]) == 119
    assert report["interval"][0] < 8 < report["interval"][1]
    snap.sessions[start].append(
        Session("third", now, "swimming", 3600, None, {}, (), set(), False, {})
    )
    assert pair(snap, q).eligible == 118


def test_comparable_swim_sets_exact_tags_and_chronological_aggregation():
    with db.connect() as c:
        for i, stroke in enumerate(["freestyle", "freestyle", "backstroke"]):
            d = start + i * DAY
            c.execute(
                "INSERT INTO days VALUES(?,?)", (str(d), db.encode({"hrv": 50 + i}))
            )
            c.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            laps = [
                {
                    "t": 0,
                    "kind": "swim",
                    "lengths": 1,
                    "stroke": stroke,
                    "pace": 110 + i,
                    "distance": 25,
                    "duration": 28,
                    "strokes": 18,
                },
                {"t": 0, "kind": "length", "type": "active", "duration": 28},
            ]
            c.execute(
                "INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (
                    str(i),
                    i,
                    str(d) + "T07:30:00",
                    "swimming",
                    "Pool",
                    28,
                    25,
                    '{"poolLength":25,"swimSource":"lengths"}',
                    "{}",
                    None,
                    db.encode(laps),
                ),
            )
        c.execute("""INSERT INTO journals VALUES('1','{"tags":["Buoy"],"rpe":6}')""")
        snap = prepare(c, start, start + DAY * 2)
    result = pair(snap, Query(x="hrv", y="swimEff"))
    assert [r["y"] for r in result.rows] == [110, 111]
    assert "Freestyle" in result.condition and "strokes/length" in result.condition
    tagged = pair(snap, Query(x="hrv", y="swim", tag="Buoy"))
    assert tagged.eligible == 1 and tagged.rows[0]["ids"] == ["1"]
    assert recorded(snap, start + DAY, "rpe") == 6
    other = next(c for c in snap.conditions["swim"] if "Backstroke" in c)
    assert pair(snap, Query(x="hrv", y="swim", condition=other)).rows[0]["y"] == 112


def test_rehab_missing_minutes_and_partial_hr_do_not_become_exposures():
    with db.connect() as c:
        db.put(c, "profile", {"zones": [100, 120, 140, 160, 180]})
        for i in range(3):
            day = str(start + i * DAY)
            c.execute(
                "INSERT INTO rehab(day,kind,minutes,notes) VALUES(?,'mobility',20,'')",
                (day,),
            )
            c.execute("INSERT INTO check_ins VALUES(?,4,1,'')", (day,))
            c.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            c.execute(
                "INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                (
                    str(i),
                    i,
                    day + "T09:00:00",
                    "running",
                    "Run",
                    600,
                    1500,
                    "{}",
                    db.encode({"145": 479 + i}),
                    None,
                    "[]",
                ),
            )
        c.execute(
            "INSERT INTO rehab(day,kind,minutes,notes) VALUES(?,'mobility',NULL,'')",
            (str(start),),
        )
        snap = prepare(c, start, start + DAY * 2)
    timed = pair(snap, Query(x="rehab", y="fatigue", lag=1))
    assert timed.eligible == 2 and [r["x"] for r in timed.rows] == [20]
    loads = pair(snap, Query(x="load", y="fatigue", lag=1))
    assert loads.eligible == 2 and [r["x"] for r in loads.rows] == [24]


def test_atomic_revision_migration_and_rollback_preserve_the_log():
    with db.connect() as c:
        c.execute("INSERT INTO check_ins VALUES('2023-01-02',4,1,'unchanged')")
    db.init()
    original = client.get("/api/insights" + period).json()["revision"]
    with pytest.raises(RuntimeError), db.connect() as c:
        c.execute("DELETE FROM check_ins")
        raise RuntimeError("cancel")
    assert client.get("/api/insights" + period).json()["revision"] == original
    with db.connect() as c:
        assert c.execute("SELECT notes FROM check_ins").fetchone()[0] == "unchanged"
        db.put(c, "profile", {"zones": [100, 120, 140, 160, 180]})
    assert client.get("/api/insights" + period).json()["revision"] != original
