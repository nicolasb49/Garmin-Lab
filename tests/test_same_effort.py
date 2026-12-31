"""Pace or power at the same heart rate, over ordinary weeks and around a break."""

import zlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.same_effort import pulse, readings
from garmin_lab.swimming import swim_sets

client = TestClient(app, base_url="http://127.0.0.1")
FIT, UNFIT = 0.034, 0.031  # metres per second and beat above resting


def ago(n):
    return str(date.today() - timedelta(days=n))


def level(sport="running"):
    response = client.get("/api/progress/effort", params={"sport": sport})
    assert response.is_success
    return response.json()


def overview_row(sport="running"):
    rows = client.get("/api/overview").json()["rows"]
    return next(r for r in rows if r.get("sport") == sport)


def covered(c, days=140, resting=50):
    c.executemany(
        "INSERT INTO days VALUES(?,?)",
        [(ago(n), db.encode({"resting": resting})) for n in range(days)],
    )


def run(c, n, form, hr=140, *, minutes=30, speed=None, hour=8, **stats):
    """An even run. Unless given, its speed follows heart rate above a resting 50."""
    speed = speed or form * (hr - 50)
    samples = [
        {"t": t, "hr": hr, "distance": speed * t, "elevation": 20}
        for t in range(0, minutes * 60 + 1, 10)
    ]
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?,'running','Run',?,?,?,'{}',?,'[]')",
        (
            f"run-{source}",
            source,
            f"{ago(n)}T{hour:02}:00:00",
            minutes * 60,
            speed * minutes * 60,
            db.encode({"ascent": 0, **stats}),
            zlib.compress(db.encode(samples).encode()),
        ),
    )


def test_harder_runs_are_not_mistaken_for_better_form():
    with db.connect() as c:
        covered(c)
        # Never two weeks apart, so nothing counts as a break.
        for n, hr in [(70, 133), (58, 135), (46, 137), (34, 141), (22, 143), (10, 145)]:
            run(c, n, FIT, hr)
    result = level()
    assert result["bpm"] == 140 and result["status"] == "steady"
    pace = 1000 / (FIT * 90)
    assert [r["value"] for r in result["sessions"]] == pytest.approx([pace] * 6)
    # The recorded pace alone would look like clear progress.
    assert result["sessions"][0]["recorded"] / result["sessions"][-1]["recorded"] > 1.1
    assert result["sessions"][0]["count"] == 4
    assert result["pause"] is result["since"] is result["beforeBreak"] is None


def test_very_different_efforts_get_no_verdict():
    """This athlete never changed. Only the assumed line would show a difference."""
    with db.connect() as c:
        covered(c)
        for n, hr, speed in [(70, 130, 3), (58, 130, 3), (46, 130, 3)] + [
            (34, 150, 3.5),
            (22, 150, 3.5),
            (10, 150, 3.5),
        ]:
            run(c, n, None, hr, speed=speed)
    result = level()
    values = [r["value"] for r in result["sessions"]]
    assert values[-1] / values[0] > 1.05
    assert result["status"] == "open" and result["apart"] == [130, 150]
    assert result["highlight"]["delta"] is None
    assert result["highlight"]["before"] == result["highlight"]["after"] == 3
    assert [w["range"] for w in result["windows"]] == [None, None]
    assert overview_row()["level"]["apart"] == [130, 150]


def test_runs_from_long_ago_do_not_choose_the_heart_rate():
    with db.connect() as c:
        covered(c, 170)
        for n in (125, 120, 115):
            run(c, n, FIT, 165, minutes=90)
        for n in (70, 60, 50, 38, 26, 14):
            run(c, n, UNFIT, 130)
    result = level()
    assert result["bpm"] == 130 and result["status"] == "steady"
    assert result["highlight"]["before"] == result["highlight"]["after"] == 3
    # Runs that were this much harder cannot set the level to return to.
    assert result["pause"] and result["beforeBreak"] is None


def test_a_return_today_ends_the_old_comparison():
    with db.connect() as c:
        covered(c)
        for n in (80, 70, 60, 50):
            run(c, n, FIT)
        for n in (40, 36, 33, 30):
            run(c, n, UNFIT)
    assert level()["pause"] == {"last": ago(30), "day": None, "gap": 29}
    with db.connect() as c:
        run(c, 0, UNFIT)
    result = level()
    assert result["pause"] == {"last": ago(30), "day": ago(0), "gap": 29}
    assert result["back"] and result["since"] is None
    assert result["highlight"]["after"] == 0
    assert overview_row()["status"] == "returning"


def test_two_runs_on_one_date_stay_apart_but_count_as_one_day():
    with db.connect() as c:
        covered(c)
        run(c, 5, FIT)
        run(c, 5, UNFIT, hour=18)
    result = level()
    assert [r["start"] for r in result["sessions"]] == [
        f"{ago(5)}T08:00:00",
        f"{ago(5)}T18:00:00",
    ]
    assert result["highlight"]["after"] == 1


def test_after_a_break_runs_compare_with_the_six_weeks_before_it():
    with db.connect() as c:
        covered(c)
        run(c, 130, UNFIT)  # More than six weeks before the last run.
        for n in (100, 95, 90, 87):
            run(c, n, FIT)
        for n in (30, 25):
            run(c, n, UNFIT)
    row = overview_row()
    assert row["status"] == "returning" and row["level"]["back"]
    assert row["highlight"]["before"] == 4 and row["highlight"]["after"] == 2
    with db.connect() as c:
        for n in (20, 15, 10, 5):
            run(c, n, UNFIT)
    result = level()
    assert result["pause"] == {"last": ago(87), "day": ago(30), "gap": 56}
    assert result["status"] == "rebuilding" and result["since"] == "steady"
    assert [(w["from"], w["to"]) for w in result["windows"]] == [
        (ago(128), ago(87)),
        (ago(30), ago(1)),
    ]
    assert len(result["sessions"]) == 10
    row = overview_row()
    assert row["status"] == "rebuilding" and row["highlight"] == result["highlight"]
    assert "sessions" not in row["level"] and "return" not in row
    # Form that comes back shows first within the weeks since the break.
    with db.connect() as c:
        for n in (4, 3, 2, 1):
            run(c, n, FIT)
    result = level()
    assert result["since"] == "improving"


def test_weeks_later_the_old_level_stays_as_the_one_to_return_to():
    with db.connect() as c:
        covered(c, 160)
        for n in (125, 120, 115):
            run(c, n, FIT)
        for n in (70, 58, 46):
            run(c, n, UNFIT)
        for n in (34, 22, 10):
            run(c, n, (FIT + UNFIT) / 2)
    result = level()
    assert not result["back"] and result["status"] == "improving"
    assert result["beforeBreak"]["days"] == 3
    assert result["beforeBreak"]["value"] == pytest.approx(1000 / (FIT * 90))
    assert result["highlight"]["before"] == result["highlight"]["after"] == 3


def test_runs_without_a_comparable_stretch_are_left_out():
    assert level() is None
    with db.connect() as c:
        covered(c)
        run(c, 9, FIT, variant="treadmill")
        run(c, 8, FIT, unlocatedPause=True)
        run(c, 7, FIT, minutes=12)
    assert level() is None
    assert "level" not in overview_row()
    with db.connect() as c:
        run(c, 6, FIT)
    result = level()
    assert [r["day"] for r in result["sessions"]] == [ago(6)]
    assert result["status"] == overview_row()["status"] == "open"


def test_a_heart_rate_near_resting_cannot_be_converted():
    block = {"output": 3, "hr": 60}
    day = "2026-01-01"
    assert readings("running", [("a", day, [block])], 50) == (None, [])
    # A stray block far from the usual heart rate does not stretch the conversion.
    blocks = [{"output": 3, "hr": hr} for hr in (140, 141, 95)]
    bpm, rows = readings("running", [("a", day, blocks)], 50)
    assert bpm == 140 and rows[0]["count"] == 2


def ride(c, n, form, hr=130, *, variant="virtual_ride", minutes=40):
    """Even watts that follow heart rate above a resting 50."""
    samples = [
        {"t": t, "hr": hr, "power": form * (hr - 50), "distance": 8 * t}
        for t in range(0, minutes * 60 + 1, 5)
    ]
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?,'cycling','Ride',?,?,?,'{}',?,'[]')",
        (
            f"ride-{source}",
            source,
            f"{ago(n)}T08:00:00",
            minutes * 60,
            8 * minutes * 60,
            db.encode({"ascent": 0, "variant": variant}),
            zlib.compress(db.encode(samples).encode()),
        ),
    )


def test_rides_compare_watts_and_more_is_better():
    with db.connect() as c:
        covered(c)
        for n, hr in [(70, 128), (58, 130), (46, 132)]:
            ride(c, n, 2, hr)
        for n, hr in [(34, 133), (22, 135), (10, 137)]:
            ride(c, n, 2.2, hr)
        # Another power source never joins the comparison.
        ride(c, 5, 1, variant="road_biking")
    result = level("cycling")
    assert result["match"] == {"indoor": True} and len(result["sessions"]) == 6
    assert result["status"] == "improving" and result["bpm"] == 130
    assert result["highlight"]["unit"] == "watts"
    assert result["highlight"]["previous"] == pytest.approx(160)
    assert result["highlight"]["current"] == pytest.approx(176)
    row = overview_row("cycling")
    assert row["status"] == "improving" and row["highlight"] == result["highlight"]


def test_a_lasting_break_keeps_the_level_to_return_to():
    with db.connect() as c:
        covered(c)
        for n in (100, 75, 70, 65, 63):
            ride(c, n, 2)
    result = level("cycling")
    assert result["pause"] == {"last": ago(63), "day": None, "gap": 62}
    assert not result["back"] and result["status"] == "open"
    # Six weeks through the last ride, even though the calendar has moved on.
    assert result["windows"][0]["from"] == ago(104)
    assert result["highlight"]["before"] == 5 and result["highlight"]["after"] == 0
    assert result["highlight"]["previous"] == pytest.approx(160)
    row = overview_row("cycling")
    assert row["status"] == "paused" and "level" not in row
    with db.connect() as c:
        ride(c, 0, 1.8)
    result = level("cycling")
    assert result["back"] and result["pause"]["day"] == ago(0)
    assert overview_row("cycling")["status"] == "returning"


def swim(c, n, seconds, hr, *, sets=4, lengths=2, pool=25, readings=True):
    """Equal freestyle sets with 30 seconds of rest and an even heart rate."""
    rows, t = [], 0
    for i in range(sets):
        if i:
            rows.append({"kind": "length", "type": "idle", "t": t, "duration": 30})
            t += 30
        for _ in range(lengths):
            rows.append(
                {
                    "kind": "length",
                    "type": "active",
                    "t": t,
                    "duration": seconds,
                    "distance": pool,
                    "stroke": "freestyle",
                    "strokes": 10,
                }
            )
            t += seconds
    samples = [{"t": x, "hr": hr if readings else None} for x in range(t + 1)]
    source = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        "INSERT INTO sessions VALUES(?,?,?,'swimming','Pool',?,?,?,'{}',?,?)",
        (
            f"swim-{source}",
            source,
            f"{ago(n)}T08:00:00",
            t,
            pool * lengths * sets,
            db.encode({"swimSource": "lengths", "poolLength": pool, "elapsedTime": t}),
            zlib.compress(db.encode(samples).encode()),
            db.encode(swim_sets(rows) + rows),
        ),
    )


EARLIER, RECENT = (80, 72, 64, 56, 48), (40, 32, 24, 16, 8)


def test_swims_compare_recorded_sets_at_a_similar_heart_rate():
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 127)
        for n in RECENT:
            swim(c, n, 27, 133)
        # Another distance, a far harder swim and one without readings stay out.
        swim(c, 6, 20, 130, lengths=4)
        swim(c, 5, 20, 165)
        swim(c, 4, 20, 130, readings=False)
    result = level("swimming")
    assert result["match"] == {"distance": 50, "pool": 25}
    assert result["bpm"] == 130 and result["reach"] == 10
    assert result["status"] == "improving" and len(result["sessions"]) == 10
    # No conversion, although both sides differ by six beats.
    assert result["highlight"]["previous"] == pytest.approx(120)
    assert result["highlight"]["current"] == pytest.approx(108)
    assert result["sessions"][0]["count"] == 4


def test_a_faster_swim_that_was_only_harder_is_not_improving():
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 125)
        for n in RECENT:
            swim(c, n, 27, 150)
        # On their easy days, these swims are as fast as before.
        for n in (41, 33, 25, 17, 9):
            swim(c, n, 30, 128)
        for n in (81, 73, 65, 57, 49, 47, 45):
            swim(c, n, 30, 127)
    row = overview_row("swimming")
    assert row["effort"]["bpm"] == 130
    assert row["status"] == row["effort"]["status"] == "steady"


def test_too_few_swims_at_one_heart_rate_leave_the_matched_sets():
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 120)
        for n in RECENT:
            swim(c, n, 27, 155)
    result = level("swimming")
    assert result["status"] == "open" and result["highlight"]["delta"] is None
    assert len(result["sessions"]) == 5
    row = overview_row("swimming")
    assert row["status"] == "improving" and "effort" not in row


def test_the_heart_rate_of_a_set_needs_readings_throughout():
    times, beats = [0, 5, 10, 15, 40], [100, 110, 120, 130, 140]
    assert pulse(times, beats, 5, 15) == 115  # Each reading holds until the next.
    assert pulse(times, beats, 5, 40) is None
    assert pulse(times, beats, 20, 28) is None
    assert pulse([], [], 0, 30) is None
    # Ten dense seconds do not outweigh fifty with fewer readings.
    times = [*range(10), *range(10, 60, 10)]
    assert pulse(times, [110] * 10 + [150] * 5, 0, 60) == pytest.approx(143.3, abs=0.1)


def test_a_second_swim_on_one_date_does_not_change_the_usual_heart_rate():
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 120)
        for n, hr in zip(RECENT, (140, 140, 140, 120, 120), strict=True):
            swim(c, n, 27, hr)
    assert level("swimming")["apart"] == [120, 140]
    with db.connect() as c:
        swim(c, RECENT[-1], 27, 120)
    assert level("swimming")["apart"] == [120, 140]


def test_a_distance_that_can_be_compared_goes_before_a_more_frequent_one():
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 130, lengths=4)
            swim(c, n - 1, 30, 120)
        for n in RECENT:
            swim(c, n, 30, 130, lengths=4)
            swim(c, n - 1, 25, 155)
        swim(c, 82, 30, 120)
        swim(c, 4, 25, 155)
    result = level("swimming")
    assert result["match"] == {"distance": 100, "pool": 25}
    assert result["status"] == "steady" and result["highlight"]["before"] == 5


def test_nothing_is_converted_without_a_resting_heart_rate():
    with db.connect() as c:
        for n in (70, 58, 46, 34, 22, 10):
            ride(c, n, 2)
    assert level("cycling") is None
    assert "level" not in overview_row("cycling")


def test_swims_use_the_heart_rate_closest_to_the_usual_one():
    """Not the best covered one, which would keep only the easy start of hard swims."""
    with db.connect() as c:
        covered(c)
        for n in EARLIER:
            swim(c, n, 30, 130)
            swim(c, n - 1, 30, 131)
        for n in RECENT:
            swim(c, n, 27, 131)
            swim(c, n - 1, 20, 115, sets=1)
        for n in (79, 71):
            swim(c, n - 2, 30, 115, sets=1)
    result = level("swimming")
    assert result["bpm"] == 130
    assert result["highlight"]["current"] == pytest.approx(108)
