import json
from datetime import UTC, date, datetime, timedelta
from io import BytesIO
from struct import pack
from zipfile import ZipFile

import fitdecode
import pytest
from fitdecode.utils import compute_crc

from garmin_lab import db
from garmin_lab.activities import import_activity, sync_activities
from garmin_lab.api import activity, log
from garmin_lab.fit import parse_fit, split_sessions, unpack
from garmin_lab.garmin import GarminError
from garmin_lab.health import save, sync_health, windows


def fit_bytes():
    def definition(idx, msg, fields):
        return pack("<BBBH B", 0x40 + idx, 0, 0, msg, len(fields)) + b"".join(
            bytes(f) for f in fields
        )

    ts = 1000000000
    data = definition(0, 20, [(253, 4, 0x86), (3, 1, 2)])
    data += pack("<BIB", 0, ts, 140) + pack("<BIB", 0, ts + 5, 150)
    data += definition(1, 18, [(2, 4, 0x86), (7, 4, 0x86), (8, 4, 0x86), (5, 1, 0)])
    data += pack("<BIIIB", 1, ts, 10000, 10000, 1)
    binary = pack("<BBHI4s", 12, 0x10, 2100, len(data), b".FIT") + data
    return binary + pack("<H", compute_crc(binary))


def test_fit_archive_and_crc():
    f = fit_bytes()
    buf = BytesIO()
    with ZipFile(buf, "w") as archive:
        archive.writestr("folder/a.FIT", f)
        archive.writestr("ignore.txt", "")
    assert unpack(buf.getvalue()) == [f]
    [s] = parse_fit(f)
    assert s["sport"] == "running" and s["duration"] == 10
    assert s["histogram"] == {"140": 5, "150": 5}
    with pytest.raises(fitdecode.FitCRCError):
        parse_fit(f[:-1] + bytes([f[-1] ^ 1]))


def test_multisport_boundary_no_double_count():
    t = datetime(2026, 1, 1, tzinfo=UTC)
    rows = {
        "session": [
            {
                "start_time": t + timedelta(seconds=i * 10),
                "sport": sp,
                "total_elapsed_time": 10,
            }
            for i, sp in enumerate(["swimming", "cycling"])
        ],
        "record": [
            {"timestamp": t + timedelta(seconds=i), "heart_rate": 139}
            for i in [0, 5, 10, 10, 15]
        ],
        "event": [],
        "lap": [{"start_time": t + timedelta(seconds=10), "total_timer_time": 10}],
    }
    first, second = split_sessions(rows)
    assert len(first["series"]) == len(second["series"]) == 2
    assert not first["laps"] and len(second["laps"]) == 1


class Source:
    fail = False
    calls = 0

    def __init__(self):
        self.summary = {
            "activityId": 123,
            "activityName": "Test session",
            "startTimeLocal": "2026-03-04 10:00:00",
            "activityType": {"typeKey": "running"},
            "distance": 41,
            "startLatitude": 15,
        }

    def pages(self):
        yield [self.summary]
        yield [self.summary]

    def get(self, path, binary=False):
        self.calls += 1
        if binary:
            if self.fail:
                raise GarminError("Garmin HTTP 503", 503)
            return fit_bytes()
        return [] if path.endswith("/workouts") else {}


def test_sync_idempotence_and_edit():
    g = Source()
    with db.connect() as conn:
        assert sync_activities(conn, g, lambda x: None) == 1
        assert sync_activities(conn, g, lambda x: None) == 0
        assert g.calls == 3
        g.summary = {**g.summary, "activityName": "Changed"}
        assert sync_activities(conn, g, lambda x: None) == 1
        assert conn.execute("select count(*) from sources").fetchone()[0] == 1
    [s] = log()["activities"]
    assert s["name"] == "Changed" and "startLatitude" not in s
    assert len(activity(s["id"])["series"]) == 2


def test_failed_original_preserves_summary_and_retries():
    g = Source()
    g.fail = True
    with db.connect() as conn:
        import_activity(conn, g, g.summary)
        assert (
            conn.execute("select fit_status from sources").fetchone()[0]
            == "Unavailable"
        )
        assert conn.execute("select count(*) from issues").fetchone()[0] == 1
        g.fail = False
        import_activity(conn, g, g.summary)
        assert conn.execute("select count(*) from issues").fetchone()[0] == 0
        assert conn.execute("select count(*) from sessions").fetchone()[0] == 1


def test_window_coverage_and_merge():
    a, b = date(2023, 1, 1), date(2024, 3, 7)
    periods = list(windows(a, b, 28))
    assert all(0 <= (end - start).days < 28 for start, end in periods)
    assert sum((e - s).days + 1 for s, e in periods) == (b - a).days + 1
    with db.connect() as conn:
        save(
            conn,
            "HRV",
            a,
            b,
            {"hrvSummaries": [{"calendarDate": str(b), "lastNightAvg": 42}]},
        )
        save(conn, "Sleep", a, b, [{"calendarDate": str(b), "sleepTimeSeconds": 21000}])
        assert json.loads(conn.execute("select metrics from days").fetchone()[0]) == {
            "sleep": 21000,
            "hrv": 42,
        }


def test_recover_failed_window_without_redownloading_others():
    class Empty:
        calls = 0

        def get(self, path, params):
            self.calls += 1
            if self.calls == 1:
                raise GarminError("Network error")

    g = Empty()
    with db.connect() as conn:
        sync_health(conn, g, lambda _: None)
        assert conn.execute("select count(*) from issues").fetchone()[0] == 1
        g.calls = 1
        sync_health(conn, g, lambda _: None)
        assert g.calls == 2
        assert conn.execute("select count(*) from issues").fetchone()[0] == 0


def test_removed_health_fields_are_cleared():
    from garmin_lab.health import rebuild_days

    d = date(2026, 1, 1)
    with db.connect() as conn:
        save(conn, "Sleep", d, d, [{"calendarDate": str(d), "sleepTimeSeconds": 21000}])
        save(conn, "Sleep", d, d, [])
        rebuild_days(conn)
        assert not conn.execute("select * from days").fetchall()


def test_bad_update_preserves_previously_valid_fit():
    g = Source()
    with db.connect() as conn:
        import_activity(conn, g, g.summary)
        g.get = lambda path, binary=False: fit_bytes()[:-1] if binary else {}
        import_activity(conn, g, {**g.summary, "activityName": "Changed"})
        assert conn.execute("select original from sources").fetchone()[0] == fit_bytes()
        assert conn.execute("select count(*) from issues").fetchone()[0] == 1


def test_sleep_keeps_breathing_stress_and_a_night_without_waking():
    from garmin_lab.health import rebuild_days

    d = date(2026, 1, 1)
    night = {
        "calendarDate": str(d),
        "sleepTimeSeconds": 21000,
        "averageRespirationValue": 14.0,
        "avgSleepStress": 16.0,
        "awakeSleepSeconds": 0,
    }
    with db.connect() as conn:
        save(conn, "Sleep", d, d, [night])
        # Stored responses fill the new measures for the whole history.
        conn.execute("DELETE FROM days")
        rebuild_days(conn)
        assert json.loads(conn.execute("select metrics from days").fetchone()[0]) == {
            "sleep": 21000,
            "respiration": 14,
            "sleepStress": 16,
            "awake": 0,
        }


def test_undated_sleep_metadata_is_not_a_measurement():
    from garmin_lab.health import fields

    assert (
        list(fields("Sleep", [{"nextSleepNeed": {}, "deviceRemCapable": True}])) == []
    )
    with pytest.raises(ValueError):
        list(fields("Sleep", [{"sleepTimeSeconds": 7000}]))
