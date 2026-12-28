import zlib
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.comparison import best_power, best_run, compare, streams, summarize
from garmin_lab.fit import exercise_name, split_sessions
from garmin_lab.metrics import exposure
from garmin_lab.swimming import swim_sets


def session(sport, key=1, **fields):
    return {"start": f"2026-03-{key:02d}", "sport": sport, "id": str(key), **fields}


def recording():
    return [
        {
            "t": t,
            "hr": 140 if t < 1200 else 145,
            "distance": 3 * t,
            "power": 200 if t < 1200 else 204,
            "elevation": 10,
        }
        for t in range(0, 1801, 5)
    ]


def test_irregular_power_includes_coasting_and_weighted_pulse():
    samples = [
        {"t": 0, "power": 0, "hr": 120},
        {"t": 3, "power": 200, "hr": 140},
        {"t": 10},
    ]
    [stream] = streams(samples)
    assert best_power(stream, 10) == {"value": 140, "offset": 0, "effort": 134}
    assert best_power(stream, 8)["value"] == 175
    del samples[0]["power"]
    del samples[1]["hr"]
    [stream] = streams(samples)
    assert best_power(stream, 10) is None
    assert best_power(stream, 7) == {"value": 200, "offset": 3}


def test_interpolate_finish_without_crossing_resets_gaps_or_stops():
    samples = recording()
    [stream] = streams(samples)
    assert best_run(stream, 5000)["value"] == pytest.approx(5000 / 3)
    assert best_run(stream, 10000) is None
    for change in (
        {"distance": 0},
        {"distance": None},
        {"distance": 9000},
        {"pauseAfter": True},
        {"t": 920},
    ):
        rows = recording()
        rows[180].update(change)
        assert not any(best_run(s, 5000) for s in streams(rows))
    events = [
        {
            "timestamp": datetime.fromtimestamp(t, UTC),
            "event": "timer",
            "event_type": kind,
        }
        for t, kind in [(902, "stop"), (904, "start")]
    ]
    exposure(samples, events, 0, 1800, mark_pauses=True)
    assert samples[180]["pauseAfter"]
    assert compare([session("running", samples=samples)])["eligible"] == 0


def test_end_event_alone_does_not_explain_timer_difference():
    start = datetime(2026, 1, 1, tzinfo=UTC)
    rows = {k: [] for k in ("set", "lap", "length", "record")}
    rows["session"] = [
        {
            "start_time": start,
            "total_elapsed_time": 600,
            "sport": "cycling",
            "total_timer_time": 580,
        }
    ]
    rows["event"] = [
        {
            "timestamp": start + timedelta(seconds=600),
            "event": "timer",
            "event_type": "stop_all",
        }
    ]
    [s] = split_sessions(rows)
    assert s["stats"]["unlocatedPause"]
    assert not compare([session("cycling", samples=recording(), **s["stats"])])[
        "groups"
    ]
    rows["event"][0]["timestamp"] -= timedelta(seconds=20)
    [s] = split_sessions(rows)
    assert "unlocatedPause" not in s["stats"]


def test_variant_climbing_and_temperature_separate_groups():
    sessions = [
        session(
            "running",
            i,
            samples=recording(),
            variant=v,
            ascent=a,
            distance=5400,
            temperature=c,
        )
        for i, (v, a, c) in enumerate(
            [
                ("road", 2, 4),
                ("road", 2, 24),
                ("road", 55, 4),
                ("treadmill", None, None),
            ],
            1,
        )
    ]
    assert len(compare(sessions)["groups"]) == 3
    filtered = compare(sessions, match_temperature=True)
    assert len(filtered["groups"]) == 3
    assert filtered["excluded"] == {"Missing device temperature": 1}


def test_steady_work_requires_coverage_and_near_level_running():
    samples = recording()
    run = session("running", samples=samples)
    result = compare([run], efficiency=True)
    assert len(result["groups"]) == 2
    assert result["halves"][0]["minutes"] == 20
    assert result["halves"][0]["hrChange"] == 5
    del samples[125]["hr"]
    assert not compare([run], efficiency=True)["halves"]
    for row in samples:
        row["elevation"] = row["distance"] * 0.02
    assert not compare([run], efficiency=True)["eligible"]
    run["variant"] = "treadmill"
    assert compare([run], efficiency=True)["eligible"]


def test_steady_ride_halves_reject_interruptions_and_surges():
    samples = recording()
    ride = session("cycling", samples=samples)
    [h] = compare([ride], efficiency=True)["halves"]
    assert h["start"] == 600 and h["minutes"] == 20
    assert h["outputChange"] == pytest.approx(2)
    assert h["hrChange"] == 5
    samples[240]["pauseAfter"] = True
    assert not compare([ride], efficiency=True)["halves"]
    del samples[240]["pauseAfter"]
    for row in samples[240:252]:
        row["power"] = 400
    assert not compare([ride], efficiency=True)["halves"]


def test_swim_matches_by_preceding_rest_stroke_distance_pool_and_strokes():
    lengths = []

    def add_set(rest=20, stroke="freestyle", count=4, strokes=16):
        t = sum(l["duration"] for l in lengths)
        for i in range(count):
            lengths.append(
                {
                    "kind": "length",
                    "type": "active",
                    "t": t + i * 25,
                    "stroke": stroke,
                    "duration": 25,
                    "strokes": strokes,
                    "distance": 25,
                }
            )
        lengths.append(
            {"kind": "length", "type": "idle", "t": t + 25 * count, "duration": rest}
        )

    add_set()
    add_set(40)
    add_set(125)
    add_set()
    add_set(stroke="drill")
    add_set(stroke="mixed")
    add_set(stroke="backstroke")
    add_set(count=8)
    add_set(strokes=18)
    swim = session(
        "swimming",
        swimSource="lengths",
        poolLength=25,
        laps=swim_sets(lengths) + lengths,
    )
    groups = compare([swim])["groups"]
    assert len(groups) == 5
    assert [p["set"] for p in groups[0]["points"]] == [2, 9]
    assert groups[0]["points"][0]["rest"] == 20
    assert groups[0]["points"][0]["swolf"] == 41
    assert len(compare([swim], efficiency=True)["groups"]) == 6
    long = [{**l, "distance": 50} for l in lengths[:2]]
    longer_pool = {**swim, "poolLength": 50, "laps": swim_sets(long) + long}
    assert len(compare([swim, longer_pool])["groups"]) == 6
    assert not compare([{**swim, "swimSource": "moving"}])["eligible"]
    lengths[2]["t"] += 8
    assert len(compare([swim])["groups"]) == 4
    swim["laps"][1]["t"] += 10
    assert all(p["set"] != 2 for g in compare([swim])["groups"] for p in g["points"])


def test_exact_exercise_rep_count_and_incomplete_load():
    exercise = exercise_name({"category": (0, 2), "category_subtype": (1, 3)})
    assert exercise == "barbell_bench_press"
    assert exercise_name({"category": 0}) is None
    assert exercise_name({"category": 0, "category_subtype": 65535}) is None
    active = {
        "kind": "set",
        "type": "active",
        "exercise": exercise,
        "weight": 40,
        "reps": 6,
        "t": 0,
    }
    sets = [active, {**active, "weight": 30, "reps": 8}, {**active, "type": "rest"}]
    lift = session("strength", laps=sets)
    groups = compare([lift])["groups"]
    assert {g["unit"]: g["best"] for g in groups} == {
        "sets": 2,
        "reps": 14,
        "volume": 480,
    }
    assert len(compare([lift], efficiency=True)["groups"]) == 2
    del sets[1]["weight"]
    assert len(compare([lift])["groups"]) == 2
    del sets[1]["reps"]
    assert not compare([lift])["eligible"]
    assert len(compare([lift], efficiency=True)["groups"]) == 1


def test_median_weights_days_equally_and_requires_disjoint_triplets():
    rows = [
        {"day": str(i), "id": str(i), "value": v}
        for i, v in enumerate([100, 100, 100, 90, 90, 90])
    ]
    assert summarize(rows[:-1], "pace", "3")["change"] is None
    assert summarize(rows, "pace")["change"] is None
    result = summarize(rows + [rows[1]] * 15, "pace", "3")
    assert result["change"] == -10 and result["best"] == 90
    assert [d["median"] for d in result["daily"]] == [None, None, 100, 100, 90, 90]


def test_analysis_endpoints_select_only_valid_period_and_sport():
    with TestClient(app, base_url="http://127.0.0.1") as c:
        assert (
            c.get("/api/review", params={"end": str(date.today())}).status_code == 422
        )
        assert c.get("/api/review").json()["current"]["observed"] == 0
        url = "/api/comparison?sport=cycling&weeks=4"
        assert not c.get(url).json()["groups"]
        assert c.get(url + "&mode=invalid").status_code == 422
        with db.connect() as conn:
            for i, days in enumerate([0, 28, 31]):
                conn.execute(
                    "INSERT INTO sources VALUES (?,'{}','{}','[]',NULL,'Imported',NULL)",
                    (i,),
                )
                conn.execute(
                    "INSERT INTO sessions VALUES (?,?,?,'cycling','Test',1800,5400,'{}','{}',?,'[]')",
                    (
                        str(i),
                        i,
                        str(date.today() - timedelta(days=days)),
                        zlib.compress(db.encode(recording()).encode()),
                    ),
                )
        data = c.get(url + "&mode=efficiency").json()
        assert data["total"] == 1 and len(data["halves"]) == 1
        assert data["groups"][0]["points"][0]["id"] == "1"
        assert "samples" not in data["groups"][0]["points"][0]


def test_steady_halves_never_bridge_fragments_with_adjacent_offsets():
    samples = recording()
    samples.insert(240, dict(samples[240], pauseAfter=True))
    result = compare([session("cycling", samples=samples)], efficiency=True)
    assert result["eligible"] == 1
    assert not result["halves"]


def test_invalid_sensor_values_are_missing_and_coasting_still_counts():
    samples = recording()
    for item in samples:
        item["hr"] = 0
    assert not compare([session("cycling", samples=samples)], efficiency=True)[
        "eligible"
    ]
    samples[1]["power"] = -1
    [fragment] = streams(samples)
    assert best_power(fragment, 1800) is None
    assert "effort" not in best_power(fragment, 300)
