import zlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app, log
from garmin_lab.cycling import WINDOW_DAYS, effort, ftp_estimates


def samples(watts, seconds=1200):
    return [{"t": t, "power": watts} for t in range(0, seconds + 1, 5)]


def add(conn, sid, start, series, name="Ride", sport="cycling", **stats):
    conn.execute(
        "INSERT OR IGNORE INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
        (sid,),
    )
    conn.execute(
        """INSERT OR REPLACE INTO sessions
        VALUES(?,?,?,?,?,1800,12000,?,'{}',?,'[]')""",
        (
            str(sid),
            sid,
            start,
            sport,
            name,
            db.encode(stats),
            zlib.compress(db.encode(series).encode()) if series else None,
        ),
    )


def test_best_20_minutes_time_weighted_including_coasting_and_short_gaps():
    series = [{"t": 0, "power": 10}, {"t": 5, "power": 0}, {"t": 7, "power": 200}]
    series.extend({"t": t, "power": 200} for t in range(10, 1206, 5))
    result = effort({"name": "Ride", "samples": series})
    assert result["power20Offset"] == 5
    assert result["power20"] == pytest.approx((1198 * 200) / 1200)


def test_no_power_no_effort_and_pauses_never_bridge():
    for series in ([], samples(0), samples(200, 1195)):
        assert not effort({"name": "Ride", "samples": series})
    for change in ({"pauseAfter": True}, {"power": None}, {"t": 856}):
        rows = samples(220)
        rows[170].update(change)
        assert not effort({"name": "Ride", "samples": rows})
    assert not effort({"name": "Ride", "samples": samples(300), "unlocatedPause": True})


def test_rolling_window_is_inclusive_and_never_uses_future_information():
    end = date(2026, 6, 30)

    def stamp(ago):
        return str(end - timedelta(days=ago))

    with db.connect() as conn:
        add(conn, 1, stamp(WINDOW_DAYS), samples(300))
        add(conn, 2, stamp(WINDOW_DAYS - 1), samples(243))
        add(conn, 3, stamp(30), samples(200))
        add(conn, 4, stamp(0), samples(210))
        add(conn, 5, stamp(-1), samples(400))
        add(conn, 6, stamp(1), samples(450), sport="running")
        add(conn, 7, stamp(0), None, power=350)
        current, rides = ftp_estimates(conn, end)
        assert set(rides) == {"1", "2", "3", "4", "7"}
        assert rides["3"]["ftpSourceId"] == "1"
        assert rides["3"]["ftpEstimate"] == 285
        assert current == {
            "windowDays": 90,
            "ftpEstimate": pytest.approx(230.85),
            "ftpSourceId": "2",
        }
        assert rides["4"]["ftpSourceId"] == "2"
        assert "power20" not in rides["7"]
        assert ftp_estimates(conn, end + timedelta(days=91))[0] == {"windowDays": 90}


def test_backfill_same_day_and_reimport_change_only_the_supported_dates():
    end = date(2026, 10, 10)
    with db.connect() as conn:
        add(conn, 2, "2026-10-10T18:00:00", samples(250))
        add(conn, 1, "2026-10-10T07:00:00", samples(200))
        _, rides = ftp_estimates(conn, end)
        assert rides["1"]["ftpEstimate"] == 190
        assert rides["2"]["ftpEstimate"] == 237.5
        add(conn, 3, "2026-10-02", samples(225))
        _, rides = ftp_estimates(conn, end)
        assert rides["1"]["ftpEstimate"] == 213.75
        assert rides["2"]["ftpEstimate"] == 237.5
        add(conn, 2, "2026-10-10T18:00:00", samples(240), unlocatedPause=True)
        current, rides = ftp_estimates(conn, end)
        assert current["ftpEstimate"] == 213.75
        assert "power20" not in rides["2"]
        assert rides["2"]["ftpSourceId"] == "3"


def test_only_twenty_minutes_qualify_regardless_of_title():
    end = date.today()
    with db.connect() as conn:
        add(conn, 1, str(end), samples(320, 600), name="Zwift - FTP Ramp Test")
        current, rides = ftp_estimates(conn, end)
        assert current == {"windowDays": 90}
        assert not rides["1"]
        add(conn, 2, str(end), samples(200), name="Zwift - Ramp Test Lite")
        current, rides = ftp_estimates(conn, end)
        assert current["ftpEstimate"] == 190
        assert rides["2"]["power20"] == 200


def test_outdoor_ride_without_watts_is_training_but_not_ftp_evidence():
    end = date.today()
    with db.connect() as conn:
        add(conn, 1, str(end - timedelta(days=1)), samples(210), power=210)
        add(
            conn,
            2,
            str(end),
            [{"t": t, "hr": 150, "distance": t * 10} for t in range(0, 1801, 5)],
            variant="road_biking",
            hr=150,
        )
    result = log()
    outdoor, powered = result["activities"]
    assert outdoor["noPower"]
    assert (
        outdoor["hr"] == 150
        and outdoor["duration"] == 1800
        and outdoor["distance"] == 12000
    )
    assert all(
        k not in outdoor for k in ("power20", "ftpEstimate", "ftpPct", "ftpSourceId")
    )
    assert result["profile"]["cyclingFtp"]["ftpSourceId"] == powered["id"]
    assert result["profile"]["cyclingFtp"]["ftpEstimate"] == pytest.approx(199.5)


def test_log_and_profile_keep_manual_override_separate_from_historical_estimates():
    end = date.today()
    with db.connect() as conn:
        add(conn, 1, str(end - timedelta(days=3)), samples(200), power=152)
        add(conn, 2, str(end), samples(260), power=190)
        add(conn, 3, str(end - timedelta(days=4)), None, power=100)
        db.put(conn, "profile", {"ftp": 240})
    data = log()
    assert data["profile"]["cyclingFtp"]["ftpEstimate"] == 247
    assert data["profile"]["ftp"] == 240 and data["profile"]["ftpHistory"] == {}
    latest, early, missing = data["activities"]
    assert latest["ftpReference"] == 240 and latest["ftpManual"]
    assert early["ftpEstimate"] == 190 and early["ftpPct"] == pytest.approx(
        100 * 152 / 240
    )
    assert "ftpEstimate" not in missing
    client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
    saved = client.put("/api/profile", json={"ftp": None}).json()
    assert saved["cyclingFtp"] == data["profile"]["cyclingFtp"]
    latest, early, missing = client.get("/api/log").json()["activities"]
    assert early["ftpReference"] == 190 and early["ftpPct"] == 80
    assert not early["ftpManual"] and latest["ftpReference"] == 247
    assert "ftpPct" not in missing
