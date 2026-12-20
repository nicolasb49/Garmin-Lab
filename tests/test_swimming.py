import json
from datetime import UTC, date, datetime, timedelta

import pytest

from garmin_lab import db
from garmin_lab.activities import normalize, refresh_analysis
from garmin_lab.fit import split_sessions
from garmin_lab.metrics import calculate, weekly
from garmin_lab.swimming import swim_sets
from garmin_lab.sync import health_coverage


def pool():
    t = datetime(2026, 1, 1, tzinfo=UTC)
    rows = {
        "session": [
            {
                "start_time": t,
                "sport": "swimming",
                "sub_sport": "lap_swimming",
                "pool_length": 25,
                "num_active_lengths": 3,
                "total_distance": 75,
                "total_timer_time": 104,
                "total_elapsed_time": 114,
            }
        ],
        "length": [
            {
                "start_time": t + timedelta(seconds=start),
                "total_timer_time": seconds,
                "length_type": kind,
                "swim_stroke": stroke,
            }
            for start, seconds, kind, stroke in [
                (0, 2, "idle", None),
                (2, 25, "active", "freestyle"),
                (27, 24, "active", "freestyle"),
                (51, 23, "idle", None),
                (74, 30, "active", "drill"),
            ]
        ],
        "event": [],
        "record": [],
        "lap": [],
    }
    return split_sessions(rows)


def summary(**values):
    return {
        "startTimeLocal": "2026-01-01T10:00:00",
        "activityType": {"typeKey": "lap_swimming"},
        "duration": 104,
        "elapsedDuration": 114,
        "distance": 75,
        **values,
    }


def test_active_pool_with_drill_and_timer_stop():
    [s] = normalize(summary(movingDuration=79, poolLength=2500), {}, pool())
    data = calculate(
        "swimming", s["duration"], s["distance"], s["stats"], {}, {"css": 100}
    )
    assert data["swimSource"] == "lengths"
    assert data["poolLength"] == 25 and data["activeLengths"] == 3
    assert s["duration"] == 104 and data["activeTime"] == 79 and data["restTime"] == 35
    assert data["pace"] == pytest.approx(100 * 79 / 75)
    assert data["elapsedPace"] == pytest.approx(100 * 114 / 75)
    assert data["cssPct"] == pytest.approx(100 * 75 / 79)
    assert data["swimSpeed"] == pytest.approx(75 / 79)
    assert data["elapsedSpeed"] == pytest.approx(75 / 114)
    first, second = [r for r in s["laps"] if r["kind"] == "swim"]
    assert (
        first["lengths"] == 2 and first["followingRest"] == 23 and first["pace"] == 98
    )
    assert (
        second["distance"] == 25
        and second["stroke"] == "drill"
        and second["pace"] == 120
    )
    assert all(
        "pace" not in r and "distance" not in r
        for r in s["laps"]
        if r["type"] == "idle"
    )


def test_incomplete_or_conflicting_lengths():
    incomplete = pool()
    incomplete[0]["laps"].pop()
    [s] = normalize(summary(movingDuration=80), {}, incomplete)
    assert s["stats"]["lengthMismatch"] and s["stats"]["activeTime"] == 80
    assert s["stats"]["swimSource"] == "moving"
    [s] = normalize(summary(distance=100), {}, pool())
    assert s["stats"]["swimSource"] == "unavailable"
    assert not any(l["kind"] == "swim" for l in s["laps"])


def test_moving_time_fallback_or_unknown():
    [s] = normalize(
        summary(activityType={"typeKey": "open_water_swimming"}),
        {"summaryDTO": {"movingDuration": 85}},
        [],
    )
    assert s["stats"]["activeTime"] == 85 and s["stats"]["swimSource"] == "moving"
    for value in (0, None, 150):
        [s] = normalize(summary(movingDuration=value), {}, [])
        data = calculate("swimming", 104, 75, s["stats"], {}, {"css": 120})
        assert data["swimSource"] == "unavailable"
        assert data["elapsedPace"] == 152
        assert not {"pace", "cssPct", "restTime", "swimSpeed"} & data.keys()


def test_weekly_uses_matching_distances_only():
    records = [
        {
            "sport": "swimming",
            "start": "2026-01-01",
            "duration": t,
            "activeTime": active,
            "distance": d,
        }
        for t, active, d in [(180, 120, 100), (210, 180, 200), (360, None, 300)]
    ]
    [w] = weekly(records, [], "swimming", 1, date(2026, 1, 2))
    assert w["duration"] == 750 and w["distance"] == 600 and w["activeTime"] == 300
    assert w["pace"] == 100 and w["swimSpeed"] == 1
    assert weekly(records[2:], [], "swimming", 1, date(2026, 1, 2))[0]["pace"] is None


def test_refresh_is_local_and_idempotent(monkeypatch):
    from garmin_lab import activities

    monkeypatch.setattr(activities, "unpack", lambda blob: [blob])
    monkeypatch.setattr(activities, "parse_fit", lambda blob: pool())
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO sources VALUES (1,?,'{}','[]',?,'Imported',NULL)",
            (json.dumps(summary()), b"original"),
        )
        conn.execute(
            "INSERT INTO sessions VALUES ('1-0',1,'2026-01-01','swimming','Test',104,75,'{}','{}',NULL,'[]')"
        )
        refresh_analysis(conn)
        first = tuple(conn.execute("SELECT stats,laps FROM sessions").fetchone())
        assert json.loads(first[0])["activeTime"] == 79
        refresh_analysis(conn)
        assert (
            tuple(conn.execute("SELECT stats,laps FROM sessions").fetchone()) == first
        )
        assert conn.execute("SELECT original FROM sources").fetchone()[0] == b"original"


def test_health_coverage_shows_calendar_and_sensor_gaps():
    with db.connect() as conn:
        assert health_coverage(conn)["gaps"] == []
        for d in (1, 2, 5):
            conn.execute(
                "insert into days values (?,?)",
                (
                    f"2026-01-0{d}",
                    json.dumps({"steps": 0, "stress": 0, "resting": 50, "battery": 40}),
                ),
            )
        result = health_coverage(conn)
        assert result["missingDates"] == 2 and result["coverage"]["steps"] == 3
        assert result["gaps"][0] == {
            "from": "2026-01-01",
            "to": "2026-01-02",
            "missing": ["Sleep", "HRV"],
        }
        assert result["gaps"][1] == {
            "from": "2026-01-03",
            "to": "2026-01-04",
            "missing": ["No daily measurements"],
        }
        assert len(result["gaps"]) == 3


def store_swim(conn, sid, intervals, source="lengths"):
    """Build normalized pool sets plus the overlapping Garmin lap records."""
    lengths, laps = [], []
    t = 0
    for distance, seconds, stroke in intervals:
        laps.append(
            {"kind": "lap", "distance": distance, "duration": seconds, "stroke": stroke}
        )
        count = distance // 25
        for i in range(count):
            if stroke == "paused" and i == 2:
                t += 10
            lengths.append(
                {
                    "kind": "length",
                    "type": "active",
                    "distance": 25,
                    "duration": seconds / count,
                    "t": t,
                    "stroke": "freestyle" if stroke == "paused" else stroke,
                }
            )
            t += seconds / count
        lengths.append({"kind": "length", "type": "idle", "duration": 180, "t": t})
        t += 180
    stats = {
        "swimSource": source,
        "poolLength": 25,
        "activeTime": sum(x[1] for x in intervals),
    }
    conn.execute(
        "INSERT OR IGNORE INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
        (sid,),
    )
    conn.execute(
        """INSERT OR REPLACE INTO sessions
        VALUES(?,?,'2020-01-01','swimming','Pool',?,?,?,'{}',NULL,?)""",
        (
            f"{sid}-0",
            sid,
            t,
            sum(x[0] for x in intervals),
            db.encode(stats),
            db.encode(swim_sets(lengths) + lengths + laps),
        ),
    )


def test_automatic_css_uses_each_continuous_freestyle_set_once():
    from garmin_lab.api import log

    with db.connect() as conn:
        db.put(conn, "profile", {"css": 87, "ftp": 210})
        store_swim(conn, 1, [(200, 180.25, "freestyle"), (200, 191.5, "freestyle")])
        store_swim(
            conn,
            2,
            [
                (200, 192.25, "freestyle"),
                (400, 390, "freestyle"),
                (400, 401, "freestyle"),
            ],
        )
        store_swim(
            conn,
            3,
            [
                (200, 240, "drill"),
                (200, 240, "mixed"),
                (400, 420, "breaststroke"),
                (400, 460, "paused"),
                (100, 110, "freestyle"),
                (800, 900, "freestyle"),
            ],
        )
        store_swim(conn, 4, [(200, 190, "freestyle")], source="moving")
    result = log()
    assert result["profile"]["ftp"] == 210
    assert result["profile"]["cssSamples"] == {
        "200": {"count": 3, "mean": 188.0},
        "400": {"count": 2, "mean": 395.5},
    }
    assert result["profile"]["css"] == 103.75
    for activity in result["activities"]:
        assert activity["cssPct"] == pytest.approx(100 * 103.75 / activity["pace"])
    with db.connect() as conn:
        store_swim(conn, 2, [(400, 399, "freestyle")])
    result = log()
    assert result["profile"]["cssSamples"]["200"]["count"] == 2
    assert result["profile"]["css"] == (399 - (180.25 + 191.5) / 2) / 2


def test_css_unavailable_until_both_distances_give_a_positive_pace():
    from garmin_lab.api import log

    assert log()["profile"]["css"] is None
    with db.connect() as conn:
        db.put(conn, "profile", {"css": 99})
        store_swim(conn, 1, [(200, 240, "freestyle")])
    result = log()
    assert result["profile"]["cssSamples"]["400"] == {"count": 0, "mean": None}
    assert result["profile"]["css"] is None
    assert "cssPct" not in result["activities"][0]
    with db.connect() as conn:
        store_swim(conn, 2, [(400, 230, "freestyle")])
    assert log()["profile"]["css"] is None
    with db.connect() as conn:
        store_swim(conn, 2, [(400, 500, "freestyle")])
    assert log()["profile"]["css"] == 130
