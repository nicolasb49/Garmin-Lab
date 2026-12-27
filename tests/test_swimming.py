import json
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import css, db
from garmin_lab.activities import normalize, refresh_analysis
from garmin_lab.api import app, log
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


def store_swim(conn, sid, intervals, source="lengths", ago=0, pool=25, rest=180):
    """Build normalized pool sets plus the overlapping Garmin lap records."""
    lengths, laps = [], []
    t = 0
    for distance, seconds, stroke in intervals:
        laps.append(
            {"kind": "lap", "distance": distance, "duration": seconds, "stroke": stroke}
        )
        count = distance // pool
        for i in range(count):
            if stroke == "paused" and i == 2:
                t += 10
            lengths.append(
                {
                    "kind": "length",
                    "type": "active",
                    "distance": pool,
                    "duration": seconds / count,
                    "t": t,
                    "stroke": "freestyle" if stroke == "paused" else stroke,
                }
            )
            t += seconds / count
        lengths.append({"kind": "length", "type": "idle", "duration": rest, "t": t})
        t += rest
    stats = {
        "swimSource": source,
        "poolLength": pool,
        "activeTime": sum(x[1] for x in intervals),
    }
    conn.execute(
        "INSERT OR IGNORE INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
        (sid,),
    )
    conn.execute(
        """INSERT OR REPLACE INTO sessions
        VALUES(?,?,?,'swimming','Pool',?,?,?,'{}',NULL,?)""",
        (
            f"{sid}-0",
            sid,
            str(date.today() - timedelta(days=ago)),
            t,
            sum(x[0] for x in intervals),
            db.encode(stats),
            db.encode(swim_sets(lengths) + lengths + laps),
        ),
    )


client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
pair = [(400, 400, "freestyle"), (200, 190, "freestyle")]


def choices():
    return client.get("/api/css").json()["options"]


def mark(points):
    return client.put(
        "/api/css", json={"action": "hard", "highIntensity": True, "efforts": points}
    )


def test_unmarked_easy_and_invalid_sets_never_supply_css():
    with db.connect() as conn:
        db.put(conn, "profile", {"css": 87, "ftp": 210})
        for i in range(1, 5):
            store_swim(conn, i, pair, ago=i)
        store_swim(conn, 5, pair, source="moving")
        store_swim(
            conn,
            6,
            [
                (200, 210, "drill"),
                (400, 420, "mixed"),
                (200, 190, "paused"),
                (400, 390, "breaststroke"),
                (800, 880, "freestyle"),
                (100, 120, "freestyle"),
            ],
        )
        store_swim(conn, 7, pair, ago=-1)
        store_swim(conn, 8, pair, rest=30)
        conn.execute(
            "INSERT INTO journals VALUES('1-0',?)",
            (db.encode({"rpe": 10, "notes": "private"}),),
        )
    assert len(choices()) == 9
    result = log()
    assert result["profile"]["ftp"] == 210
    assert result["profile"]["css"] is None
    assert result["profile"]["cssReference"]["source"] == "insufficient"
    assert not result["profile"]["cssHistory"]
    assert all("cssPct" not in a for a in result["activities"])
    assert "private" not in db.encode(choices())


def test_dedicated_test_manual_priority_journal_and_reimport():
    with db.connect() as conn:
        store_swim(conn, 1, pair + [(200, 250, "freestyle")])
        store_swim(conn, 2, pair, ago=1)
    old_long, old_short, long, short, easy = choices()

    def submit(*points, confirmed=True):
        return client.put(
            "/api/css", json={"action": "test", "maximal": confirmed, "efforts": points}
        )

    for invalid in [
        (short, long),
        (long, old_short),
        (long, easy),
        (long, long),
        (old_long, short),
        (dict(long, seconds=399), short),
    ]:
        assert submit(*invalid).status_code == 422
    assert submit(long, short, confirmed=False).status_code == 422
    ref = submit(long, short).json()
    assert ref["pace"] == 105 and ref["source"] == "tested" and ref["calculatedAt"]
    assert ref["efforts"] == [long, short]
    assert ref["day"] == str(date.today())
    result = log()
    assert result["activities"][0]["cssPct"] == pytest.approx(
        100 * 105 / result["activities"][0]["pace"]
    )
    assert "cssPct" not in result["activities"][1]

    def manual(v):
        return client.put("/api/css", json={"action": "manual", "pace": v})

    for value in [False, -1, 0, 301, "105"]:
        assert manual(value).status_code == 422
    assert manual(98.25).json()["source"] == "manual"
    assert client.put("/api/profile", json={"ftp": 200}).json()["css"] == 98.25
    assert manual(None).json()["pace"] == 105
    path = "/api/activities/1-0/journal"
    assert client.put(
        path, json={"skipSwimPace": [short["offset"]], "notes": "fins"}
    ).is_success
    assert log()["profile"]["css"] is None
    assert submit(long, short).status_code == 422
    assert client.put(path, json={"notes": "fins"}).is_success
    assert log()["profile"]["css"] == 105
    with db.connect() as conn:
        store_swim(conn, 1, [(400, 401, "freestyle"), pair[1]])
    assert log()["profile"]["css"] is None
    assert client.get(path).json()["notes"] == "fins"
    history = log()["profile"]["cssHistory"]
    assert [r["source"] for r in history] == [
        "tested",
        "manual",
        "tested",
        "insufficient",
        "tested",
        "insufficient",
    ]
    assert history[0] == ref
    assert log()["profile"]["cssHistory"] == history


def test_estimated_repeated_hard_days_recent_comparable_and_expiring():
    with db.connect() as conn:
        store_swim(conn, 1, pair * 4, ago=41)
        store_swim(
            conn,
            2,
            [(400, 408, "freestyle"), (200, 192, "freestyle"), (200, 280, "freestyle")],
        )
        store_swim(conn, 3, pair, ago=42)
        store_swim(conn, 4, pair, ago=7, pool=50)
    points = choices()
    stale = points[:2]
    first = points[2:10]
    other = points[10:12]
    second = points[12:14]
    assert mark(stale + second).status_code == 422
    assert mark(first * 2).status_code == 422
    assert (
        client.put(
            "/api/css", json={"action": "hard", "efforts": first + second}
        ).status_code
        == 422
    )
    assert mark(first).json()["pace"] is None
    assert mark(first + other).json()["pace"] is None
    assert mark(first + second[:1]).json()["pace"] is None
    assert mark(first + second + [points[-1]]).json()["pace"] is None
    ref = mark(first + second).json()
    assert ref["source"] == "estimated"
    assert ref["pace"] == (404 - 191) / 2
    assert ref["efforts"] == first + second
    tomorrow = date.today() + timedelta(days=1)
    assert css.for_day([ref], str(tomorrow)) is None
    with db.connect() as conn:
        assert css.history(conn, tomorrow)[-1]["source"] == "insufficient"
    assert mark([]).json()["pace"] is None


@pytest.mark.parametrize("long,short", [(380, 190), (370, 190), (500, 190), (230, 240)])
def test_css_rejects_inverted_or_discordant_paces(long, short):
    assert css.pace(long, short) is None


def test_css_rejects_mismatched_individual_lengths_and_hidden_idle_breaks():
    with db.connect() as conn:
        store_swim(conn, 1, pair)
        laps = json.loads(conn.execute("SELECT laps FROM sessions").fetchone()[0])
        laps[2]["stroke"] = "drill"
        conn.execute("UPDATE sessions SET laps=?", (db.encode(laps),))
    assert [p["distance"] for p in choices()] == [200]
    with db.connect() as conn:
        laps[2]["stroke"] = "freestyle"
        laps.insert(4, {"kind": "length", "type": "idle", "duration": 1, "t": 50})
        conn.execute("UPDATE sessions SET laps=?", (db.encode(laps),))
    assert not choices()
