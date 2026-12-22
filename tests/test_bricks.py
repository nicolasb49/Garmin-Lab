import zlib
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import bricks, db
from garmin_lab.activities import normalize
from garmin_lab.api import app, log
from garmin_lab.brick_metrics import match_run, measured_power, opening_splits
from garmin_lab.fit import split_sessions

START = datetime(2024, 6, 12, 8)
MINUTE = timedelta(minutes=1)
DAY = timedelta(days=1)


def add(
    conn,
    sid,
    sport,
    start,
    *,
    source=None,
    timer=1200,
    elapsed=1200,
    pace=302,
    watts=None,
    hr=142,
    temp=17,
):
    source = source or sid
    conn.execute(
        "INSERT OR IGNORE INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
        (source,),
    )
    samples = []
    for t in range(0, timer + 1, 5):
        point = {"t": t, "hr": hr, "distance": t * 1000 / pace, "elevation": 10}
        if watts is not None:
            point["power"] = watts
        samples.append(point)
    stats = {"elapsedTime": elapsed, "temperature": temp, "ascent": 8}
    conn.execute(
        """INSERT OR REPLACE INTO sessions
        VALUES(?,?,?,?,?,?,?,?,'{}',?,'[]')""",
        (
            str(sid),
            source,
            start.isoformat(),
            sport,
            sport,
            timer,
            samples[-1]["distance"],
            db.encode(stats),
            zlib.compress(db.encode(samples).encode()),
        ),
    )


def test_timer_and_elapsed_are_separate_for_fit_and_summary_imports():
    fit = split_sessions(
        {
            "session": [
                {
                    "start_time": START,
                    "sport": "cycling",
                    "total_timer_time": 1200,
                    "total_elapsed_time": 1550,
                }
            ],
            "event": [],
            "record": [],
        }
    )
    summary = {
        "startTimeLocal": START.isoformat(),
        "activityType": {"typeKey": "cycling"},
        "duration": 1200,
        "elapsedDuration": 1500,
    }
    assert normalize(summary, {}, fit)[0]["stats"]["elapsedTime"] == 1550
    assert normalize(summary, {}, [])[0]["stats"]["elapsedTime"] == 1500
    assert fit[0]["duration"] == 1200


@pytest.mark.parametrize(
    ("gap", "expected"),
    [
        (-1, None),
        (0, "automatic"),
        (1800, "automatic"),
        (1801, "review"),
        (10800, "review"),
        (10801, None),
        (86401, None),
    ],
)
def test_transition_from_finish_including_pauses(gap, expected):
    with db.connect() as conn:
        add(conn, 1, "cycling", START, elapsed=2400)
        add(conn, 2, "running", START + timedelta(seconds=2400 + gap))
        _, pairs, options, controls = bricks.pairings(conn)
        assert [p["status"] for p in pairs] == ([expected] if expected else [])
        assert bool(options) == (0 <= gap <= 86400)
        assert ("2" in controls) == (gap > 10800)


def test_multisport_accepts_transition_legs_and_midnight_but_separate_sports_break_pairs():
    with db.connect() as conn:
        start = START.replace(hour=23, minute=30)
        add(conn, 1, "cycling", start)
        add(conn, 2, "transition", start + 20 * MINUTE, source=1)
        add(conn, 3, "running", start + 60 * MINUTE, source=1)
        add(conn, 4, "cycling", start + DAY)
        add(conn, 5, "swimming", start + DAY + 20 * MINUTE)
        add(conn, 6, "running", start + DAY + 40 * MINUTE)
        _, pairs, _, controls = bricks.pairings(conn)
        assert pairs == [
            {"ride": "1", "run": "3", "status": "multisport", "transition": 2400}
        ]
        assert not controls
        assert bricks.linked_sessions(conn) == {"1": "3", "3": "1"}


def test_multisport_takes_precedence_over_a_second_recording():
    with db.connect() as conn:
        add(conn, 1, "cycling", START)
        add(conn, 2, "cycling", START + MINUTE)
        add(conn, 3, "running", START + 25 * MINUTE, source=1)
        _, pairs, _, _ = bricks.pairings(conn)
        assert pairs == [
            {"ride": "1", "run": "3", "status": "multisport", "transition": 300}
        ]


@pytest.mark.parametrize("elapsed", [None, 200])
def test_missing_finish_requires_review_and_never_uses_timer_as_transition(elapsed):
    with db.connect() as conn:
        add(conn, 1, "cycling", START, elapsed=elapsed)
        add(conn, 2, "running", START + 25 * MINUTE)
    report = bricks.report()
    assert report["pairs"][0]["status"] == "review"
    assert report["pairs"][0]["transition"] is None
    assert report["standalone"] == []


def test_manual_link_survives_reimport_and_can_be_excluded_and_reset():
    with db.connect() as conn:
        add(conn, 1, "cycling", START)
        add(conn, 2, "running", START + 135 * MINUTE)
        add(conn, 3, "running", START + 400 * MINUTE)
    client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})

    def put(action, run="2", ride="1"):
        return client.put(
            "/api/bricks/link", json={"ride": ride, "run": run, "action": action}
        )

    def pair():
        return client.get("/api/bricks").json()["pairs"][0]

    assert pair()["status"] == "review"
    assert "pace" not in pair()
    assert put("confirmed", "1", "2").status_code == 422
    assert put("confirmed", "2", "999").status_code == 422
    assert put("confirmed").is_success
    assert put("confirmed", "3").status_code == 422
    db.init()
    with db.connect() as conn:
        add(conn, 2, "running", START + 135 * MINUTE)
    assert pair()["status"] == "confirmed"
    assert pair()["transition"] == 115 * 60
    assert pair()["intensity"] is None
    assert pair()["pace"]["difference"] is None
    assert {a["id"]: a.get("brickPartner") for a in log()["activities"]} == {
        "1": "2",
        "2": "1",
        "3": None,
    }
    assert put("excluded").is_success
    assert pair()["status"] == "excluded"
    assert [r["id"] for r in bricks.report()["standalone"]] == ["3"]
    assert put("reset", ride="999").status_code == 409
    assert put("reset").is_success
    assert pair()["status"] == "review"
    assert put("confirmed", "3").is_success
    assert bricks.report()["standalone"] == []


def test_opening_splits_interpolate_and_stop_at_first_pause_or_gap():
    samples = [{"t": t, "distance": t * 1000 / 307} for t in range(0, 1000, 5)]
    assert opening_splits(samples) == pytest.approx([307] * 3)
    samples[80]["pauseAfter"] = True
    assert opening_splits(samples) == pytest.approx([307])
    assert not opening_splits(samples[:3] + samples[5:])
    samples[5]["distance"] += 200
    assert not opening_splits(samples)


def test_power_includes_coasting_and_requires_coverage():
    ride = {
        "duration": 20,
        "samples": [{"t": 0, "power": 200}, {"t": 8, "power": 0}, {"t": 18}],
    }
    assert measured_power(ride) == pytest.approx(1600 / 18)
    assert measured_power({**ride, "duration": 21}) is None
    assert measured_power({**ride, "unlocatedPause": True}) is None
    ride["samples"][1].pop("power")
    assert measured_power(ride) is None


def test_only_completed_prior_rides_in_the_window_set_ftp():
    with db.connect() as conn:
        add(conn, 1, "cycling", START - 90 * DAY, watts=450)
        add(conn, 2, "cycling", START - 89 * DAY, watts=200)
        add(conn, 3, "cycling", START - 10 * MINUTE, watts=400)
        add(conn, 4, "cycling", START, watts=230)
        add(conn, 5, "running", START + 25 * MINUTE)
        add(conn, 6, "cycling", START + DAY, watts=500)
    pair = bricks.report()["pairs"][0]
    assert pair["ftp"] == pytest.approx(190)
    assert pair["source"] == "2"
    assert pair["intensity"] == pytest.approx(23000 / 190)


def test_pace_pulse_and_opening_splits_are_independent_and_traceable():
    with db.connect() as conn:
        for i in range(1, 4):
            add(
                conn,
                i,
                "running",
                START - i * DAY,
                pace=301 + i,
                temp=25 if i == 3 else 15,
            )
        add(conn, 4, "cycling", START, watts=170)
        add(conn, 5, "running", START + 25 * MINUTE, pace=308, hr=144)
        add(conn, 6, "running", START + DAY, pace=330)
    pair = bricks.report()["pairs"][0]
    assert pair["intensity"] is None
    assert pair["pace"]["ids"] == ["3", "2", "1"]
    assert pair["pace"]["difference"] == pytest.approx(5)
    assert pair["pulse"]["difference"] == pytest.approx(2)
    assert pair["splits"][0]["difference"] == pytest.approx(5)
    restricted = bricks.report(temperature=True)["pairs"][0]
    assert restricted["pace"]["days"] == 2
    assert restricted["pace"]["difference"] is None
    assert restricted["reason"]


def test_matching_counts_distinct_prior_days_and_honours_conditions():
    run = {
        "day": START.date(),
        "id": "r",
        "type": "Road",
        "terrain": "Flat",
        "temp": 10,
        "pace": {140: 325, 145: 315},
        "pulse": {},
        "splits": [310],
    }

    def ref(days, **fields):
        return {**run, "day": run["day"] - days * DAY, "pace": {145: 300}, **fields}

    controls = [
        ref(0),
        ref(-1),
        ref(85),
        ref(1, type="Trail"),
        ref(1, terrain="Hills"),
        ref(2),
        ref(2),
        ref(84),
    ]
    matched = match_run(run, controls, False)
    assert matched["pace"]["days"] == 2
    assert matched["pace"]["difference"] is None
    matched = match_run(run, controls + [ref(10)], False)
    assert matched["pace"]["band"] == 145
    assert matched["pace"]["difference"] == 15
    assert matched["pulse"] is None
    assert matched["splits"][0]["difference"] == 0


def test_analyst_recomputes_selected_bricks_and_keeps_unknown_intensity_out():
    from garmin_lab.analyst.evidence import Focus, evidence

    with db.connect() as conn:
        add(conn, 1, "cycling", START)
        add(conn, 2, "running", START + 25 * MINUTE)
    focus = {"topic": "bricks", "end": START.date()}
    assert evidence(Focus(**focus))["facts"][0]["ids"] == ["1", "2"]
    for field in ("duration", "transition", "distance", "intensity"):
        q = Focus(**focus, filters={field: [99, 100]})
        assert not evidence(q)["facts"][0]["ids"]
