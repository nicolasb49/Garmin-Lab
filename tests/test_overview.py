"""Overview turns recorded measurements into one status row per priority."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.overview import performance

client = TestClient(app, base_url="http://127.0.0.1")


def ago(n):
    return str(date.today() - timedelta(days=n))


def snapshot():
    res = client.get("/api/overview")
    assert res.is_success and "private note" not in res.text
    return res.json()


def sports_for(data):
    return [
        r for r in data["rows"] if r["kind"] == "sport" and r["sport"] != "football"
    ]


def sport_row(sport):
    return next(r for r in snapshot()["rows"] if r.get("sport") == sport)


def recovery():
    return next(r for r in snapshot()["rows"] if r["kind"] == "recovery")


def session(c, n, sport, seconds):
    sid = c.execute(
        "INSERT INTO sources(summary,fit_status) VALUES('{}','Imported')"
    ).lastrowid
    c.execute(
        """INSERT INTO sessions VALUES(?,?,?,?, 'Session',?,NULL,'{}','{}',NULL,'[]')""",
        (str(sid), sid, ago(n), sport, seconds),
    )
    return str(sid)


def test_empty_overview_has_no_inferred_zeroes_or_verdicts():
    data = snapshot()
    assert data["asOf"] == ago(1) and data["checkedIn"] is False
    assert data["focus"].startswith("Reduce existing symptoms")
    symptoms, nights, *sports = data["rows"]
    assert symptoms == {"kind": "symptoms", "status": "none"}
    assert nights["status"] == "open"
    assert nights["feeling"] is None and nights["night"] is None
    for r in nights["readings"].values():
        assert r == {
            "day": None,
            "value": None,
            "recent": None,
            "usual": None,
            "status": "open",
        }
    assert [s["sport"] for s in sports] == [
        "strength",
        "swimming",
        "cycling",
        "running",
        "football",
    ]
    assert all(s["status"] == "none" and s["last"] is None for s in sports)
    assert sports[1]["longest"] is None and sports[1]["target"] == 1000
    with db.connect() as c:
        db.put(c, "recovery_goals", [])
    # Without a goal, an area appears once something is recorded.
    data = snapshot()
    assert data["focus"] is None
    assert [r["kind"] for r in data["rows"]] == ["recovery"]


def nights(c, key, usual, recent, *, first=1):
    """Alternate one unit either side of the usual level, so its spread is about one."""
    for i in range(35):
        value = recent if i < 7 else usual + (1 if i % 2 else -1)
        if value is None:
            continue
        c.execute("INSERT OR IGNORE INTO days VALUES(?, '{}')", (ago(first + i),))
        c.execute(
            "UPDATE days SET metrics=json_set(metrics,?,?) WHERE day=?",
            ("$." + key, value, ago(first + i)),
        )


def test_recovery_scales_by_own_spread_and_only_flags_the_adverse_direction():
    with db.connect() as c:
        nights(c, "hrv", 50, 52)
        nights(c, "resting", 50, 48)
        nights(c, "sleep", 28000, 28002)
    row = recovery()
    assert row["status"] == "usual"
    assert row["readings"]["hrv"] == {
        "day": ago(1),
        "value": 52,
        "recent": 52,
        "usual": 50,
        "status": "usual",
    }
    with db.connect() as c:
        nights(c, "hrv", 50, 49.5)
    assert recovery()["status"] == "usual"
    with db.connect() as c:
        nights(c, "hrv", 50, 48)
    row = recovery()
    assert row["status"] == "changed" and row["readings"]["hrv"]["status"] == "outside"
    with db.connect() as c:
        nights(c, "resting", 50, 52)
    assert recovery()["status"] == "watch"


def feel(c, n, wellbeing, fatigue):
    c.execute(
        "INSERT OR REPLACE INTO check_ins VALUES(?,?,?,'private note')",
        (ago(n), wellbeing, fatigue),
    )


def test_usual_nights_never_overrule_a_poor_self_rating():
    with db.connect() as c:
        for key in ("sleep", "hrv", "resting"):
            nights(c, key, 50, 50)
        feel(c, 2, 1, 5)
    row = recovery()
    assert row["status"] == "usual" and row["feeling"] is None
    with db.connect() as c:
        feel(c, 1, None, 4)
    row = recovery()
    assert row["status"] == "mixed"
    assert row["feeling"] == {
        "day": ago(1),
        "wellbeing": None,
        "fatigue": 4,
        "poor": ["fatigue"],
    }
    # An unrated check-in today keeps yesterday's rating. A rated one replaces it.
    with db.connect() as c:
        feel(c, 0, None, None)
    assert recovery()["status"] == "mixed"
    with db.connect() as c:
        feel(c, 0, 3, 3)
    assert recovery()["status"] == "usual"
    with db.connect() as c:
        feel(c, 0, 2, 1)
        nights(c, "hrv", 50, 48)
    row = recovery()
    assert row["status"] == "watch" and row["feeling"]["poor"] == ["wellbeing"]


def test_last_night_stands_out_only_when_two_signs_agree():
    def tonight(c, **metrics):
        c.execute(
            "INSERT OR REPLACE INTO days VALUES(?,?)", (ago(0), db.encode(metrics))
        )

    with db.connect() as c:
        for key, usual in {
            "respiration": 14,
            "awake": 600,
            "sleepStress": 15,
            "hrv": 50,
            "resting": 50,
            "sleep": 28000,
        }.items():
            nights(c, key, usual, usual)
        # Each usual spread is just below one. Better values never count.
        tonight(c, respiration=17, awake=500, sleepStress=10, hrv=60, resting=40)
    assert recovery()["night"] is None
    with db.connect() as c:
        tonight(c, respiration=17, awake=700, hrv=50)
    row = recovery()
    assert row["night"] == [
        {"key": "respiration", "value": 17, "usual": pytest.approx(14, abs=0.1)},
        {"key": "awake", "value": 700, "usual": pytest.approx(600, abs=0.1)},
    ]
    assert row["status"] == "mixed"
    with db.connect() as c:
        feel(c, 0, 4, 4)
    assert recovery()["status"] == "watch"


def test_last_night_needs_a_reading_from_today_and_21_of_28_dates():
    with db.connect() as c:
        for i in range(1, 29):
            # Whole breaths barely vary, so one extra breath stays unremarkable.
            c.execute(
                "INSERT INTO days VALUES(?,?)",
                (ago(i), db.encode({"respiration": 14, "hrv": 50 + i % 2, "awake": 0})),
            )
    # An unusual night two mornings ago is no longer last night.
    with db.connect() as c:
        c.execute(
            "UPDATE days SET metrics=? WHERE day=?",
            (db.encode({"respiration": 20, "hrv": 20}), ago(1)),
        )
    assert recovery()["night"] is None
    with db.connect() as c:
        c.execute("DELETE FROM days WHERE day=?", (ago(1),))
        c.execute(
            "INSERT INTO days VALUES(?,?)",
            (ago(0), db.encode({"respiration": 15, "hrv": 40})),
        )
    assert recovery()["night"] is None
    with db.connect() as c:
        c.execute(
            "UPDATE days SET metrics=json_set(metrics,'$.respiration',16) WHERE day=?",
            (ago(0),),
        )
    assert [s["key"] for s in recovery()["night"]] == ["respiration", "hrv"]
    with db.connect() as c:
        c.execute("DELETE FROM days WHERE day<?", (ago(21),))
    assert recovery()["night"] is None


def test_ratings_around_a_workout_do_not_complete_the_check_in():
    with db.connect() as c:
        c.execute("INSERT INTO check_ins(day,notes) VALUES(?,'')", (ago(0),))
        c.execute(
            """INSERT INTO observations(day,region,symptom,level,notes,phase)
               VALUES(?,1,4,2,'','after')""",
            (ago(0),),
        )
    assert snapshot()["checkedIn"] is False
    with db.connect() as c:
        rate(c, [2])
    assert snapshot()["checkedIn"] is True


def test_recovery_needs_enough_nights_and_counts_today_once_recorded():
    with db.connect() as c:
        for key in ("sleep", "resting"):
            nights(c, key, 50, 50)
        nights(c, "hrv", 50, 50)
        c.execute(
            "UPDATE days SET metrics=json_remove(metrics,'$.hrv') WHERE day IN (?,?,?)",
            (ago(1), ago(2), ago(3)),
        )
    row = recovery()
    assert row["readings"]["hrv"]["status"] == "open" and row["status"] == "open"
    assert row["readings"]["hrv"]["recent"] == 50
    assert row["readings"]["hrv"]["day"] == ago(4)
    with db.connect() as c:
        c.execute("INSERT INTO days VALUES(?,?)", (ago(0), db.encode({"hrv": 57})))
    # Seven dates through today hold four readings, still too few.
    assert recovery()["readings"]["hrv"]["status"] == "open"
    with db.connect() as c:
        c.execute(
            "UPDATE days SET metrics=json_set(metrics,'$.hrv',50) WHERE day=?",
            (ago(3),),
        )
    r = recovery()["readings"]["hrv"]
    assert r["status"] == "usual" and r["value"] == 57 and r["recent"] == 51.4


def test_a_flat_baseline_has_no_spread_to_exceed():
    with db.connect() as c:
        for i in range(1, 36):
            c.execute(
                "INSERT INTO days VALUES(?,?)",
                (ago(i), db.encode({"hrv": 40 if i <= 7 else 50})),
            )
    assert recovery()["readings"]["hrv"]["status"] == "usual"


def rate(c, levels, *, region=1, symptom=4, first=0):
    """Levels from the latest date backwards. None leaves a date unrated."""
    c.executemany(
        "INSERT INTO observations(day,region,symptom,level,notes) VALUES(?,?,?,?,'private note')",
        [
            (ago(first + i), region, symptom, level)
            for i, level in enumerate(levels)
            if level is not None
        ],
    )


@pytest.mark.parametrize(
    ("levels", "status", "change"),
    [
        # A steady complaint at 3 or more never reads as fine.
        ([4, 3, 4, 4, 4, 3, 4, 4, 3, 4], "watch", 0),
        ([3, 3, 3, 6, 6, 6, 6, 6, 6, 6], "watch", -3),
        # One high latest rating shows before the median moves.
        ([5, 0, 0, 0, 0, 0, 0, 0, 0, 0], "watch", 0),
        ([1, 1, 1, 0, 0, 0, 0, 0, 0, 0], "watch", 1),
        ([1, 1, 0, 2, 2, 2, 2, 2, 2, 2], "better", -1),
        ([1, 1, 1, 1, 1, 1, 1, 1, 1, 1], "low", 0),
        ([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "clear", 0),
        ([0, 0], "clear", None),
        # Too few ratings on either side leave a gap.
        ([0, None, None, 2, 2, 2, 2, 2, 2, 2], "open", None),
        ([1, 1, None, 0, 0, 0, 0], "low", None),
    ],
)
def test_symptom_status_combines_level_and_direction(levels, status, change):
    with db.connect() as c:
        rate(c, levels)
    row = snapshot()["rows"][0]
    assert (row["status"], row["change"]) == (status, change)
    assert row["level"] == levels[0] and row["day"] == ago(0)


def test_symptoms_keep_day_ratings_and_drop_complaints_unrated_for_a_week():
    with db.connect() as c:
        c.execute("UPDATE recovery_labels SET name='Calf', active=0 WHERE id=2")
        rate(c, [0], region=2)
        rate(c, [6], region=2, symptom=5)
        rate(c, [3], region=2, symptom=5)
        rate(c, [8], region=2, symptom=5, first=13)
        rate(c, [9], region=3, symptom=5, first=6)
        rate(c, [10], first=7)
    rows = [r for r in snapshot()["rows"] if r["kind"] == "symptom"]
    first, second, third = rows
    assert first["key"] == "2-5" and first["name"] == "Calf · Tightness"
    assert first["level"] == 6 and first["status"] == "watch"
    assert [r["day"] for r in first["history"]] == [ago(i) for i in range(13, -1, -1)]
    assert [r["level"] for r in first["history"]] == [8] + [None] * 12 + [6]
    # A single rating is too little for a verdict, whatever its level below 3.
    assert second["key"] == "2-4" and second["status"] == "open"
    assert third["level"] == 9 and third["day"] == ago(6)
    assert third["history"][-1]["level"] is None


def test_yesterday_leads_until_today_is_rated():
    with db.connect() as c:
        rate(c, [2, 2, 2, 0, 0, 0, 0, 0, 0, 0], first=1)
    row = snapshot()["rows"][0]
    assert row["status"] == "watch" and row["change"] == 2 and row["day"] == ago(1)


def test_performance_needs_a_clear_shift_in_a_known_direction():
    def group(previous, current, unit="kg", spread=(0, 0)):
        delta = current - previous
        return {
            "previous": previous,
            "current": current,
            "delta": delta,
            "percent": 100 * delta / previous,
            "unit": unit,
            "earlierRange": [previous + spread[0], previous + spread[1]],
        }

    assert performance(None) == performance({"delta": None}) == "open"
    assert performance(group(100, 110)) == "improving"
    assert performance(group(100, 90)) == "lower"
    assert performance(group(100, 102)) == performance(group(100, 98)) == "steady"
    assert performance(group(120, 110, "swim")) == "improving"
    assert performance(group(300, 330, "pace")) == "lower"
    # Inside the middle half of the earlier days, 10% is ordinary variation.
    assert performance(group(100, 110, spread=(-5, 12))) == "steady"


def test_sports_pause_after_28_days_and_football_reports_participation():
    with db.connect() as c:
        session(c, 27, "cycling", 1800)
        session(c, 28, "running", 1800)
        session(c, 0, "soccer", 1800)
        session(c, 30, "football", 1800)
        session(c, -1, "strength", 1800)
    rows = {r["sport"]: r for r in snapshot()["rows"] if r["kind"] == "sport"}
    assert {k: r["status"] for k, r in rows.items()} == {
        "strength": "none",
        "swimming": "none",
        "cycling": "open",
        "running": "paused",
        "football": "active",
    }
    assert rows["football"] == {
        "kind": "sport",
        "sport": "football",
        "status": "active",
        "last": ago(0),
        "sessions": 1,
    }


def test_rows_follow_priorities_once_and_append_recorded_areas():
    with db.connect() as c:
        db.put(c, "recovery_goals", ["Run", "Race", "Recovery", "Health", "Endurance"])
        session(c, 90, "swimming", 800)
        session(c, 5, "running", 720)
        c.execute(
            "INSERT INTO check_ins(day,notes) VALUES(?,'private note')", (ago(0),)
        )
    data = snapshot()
    assert data["focus"] == "Run" and data["checkedIn"] is True
    assert [r.get("sport", r["kind"]) for r in data["rows"]] == [
        "running",
        "recovery",
        "symptoms",
        "cycling",
        "swimming",
    ]
    assert data["rows"][-1]["status"] == "paused"


def test_timeline_events_describe_completed_dates_and_accept_today():
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?, '{}')", [(ago(i),) for i in range(101)]
        )
        for i in (100, 84, 0):
            session(c, i, "running", 1800)
    path = "/api/timeline/events"
    assert client.get(path).json() == client.get(path + "?end=" + ago(1)).json()
    assert [
        e["day"] for e in client.get(path).json() if e["title"] == "Return to running"
    ] == [ago(84)]
    selected = client.get(path + "?end=" + ago(0)).json()
    assert all(e["end"] <= ago(1) for e in selected)
    assert not any(e["day"] == ago(0) for e in selected)
    assert client.get(path + "?end=" + ago(-1)).status_code == 422


def lift(c, n, *sets):
    sid = session(c, n, "strength", 900)
    laps = [
        {"kind": "set", "type": "active", "exercise": name, "weight": kg, "reps": reps}
        for name, kg, reps in sets
    ]
    c.execute("UPDATE sessions SET laps=? WHERE id=?", (db.encode(laps), sid))


def test_overview_follows_chosen_lift_at_best_covered_rep_count():
    with db.connect() as c:
        lift(c, 90, ("Deadlift", 60, 6))
        for i in [51, 50, 49, 48, 8, 7, 6, 5]:
            sets = [("Squat", 60, 6)]
            if i not in (51, 8):
                sets.append(
                    (
                        "BENCH_PRESS" if i > 42 else "Bench press",
                        40 if i > 42 else 45,
                        5,
                    )
                )
            if i == 5:
                sets.append(("Bench press", 75, 1))
            lift(c, i, *sets)

    assert sport_row("strength")["highlight"]["event"] == "Squat"
    prefs = client.get("/api/recovery/preferences").json()
    for name in ("Bench press", "Deadlift"):
        prefs["measures"] = {"swimDistance": None, "strengthExercise": name}
        assert client.put(
            "/api/recovery/preferences", json=prefs, headers={"X-Lab": "1"}
        ).is_success
        row = sport_row("strength")
        assert row["exercise"] == name
        if name == "Deadlift":
            assert row["highlight"] is None and row["status"] == "open"
        else:
            assert row["highlight"]["event"] == name
            assert row["highlight"]["condition"] == "5 reps"
            assert row["highlight"]["delta"] == 5
            assert row["status"] == "improving"


def test_return_requires_a_covered_gap_and_a_return_in_completed_window():
    path = "/api/progress/return?sport=running"
    assert client.get(path).json() is None
    assert client.get("/api/progress/return?sport=football").status_code == 422
    with db.connect() as c:
        for i in (101, 85, 0):
            session(c, i, "running", 600)
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, 102)]
        )
    assert client.get(path).json() is None
    with db.connect() as c:
        c.execute("UPDATE sessions SET start=? WHERE start=?", (ago(84), ago(85)))
        c.execute("DELETE FROM days WHERE day=?", (ago(90),))
    assert client.get(path).json() is None
    with db.connect() as c:
        c.execute("INSERT INTO days VALUES(?,'{}')", (ago(90),))
    r = client.get(path).json()
    assert r["day"] == ago(84) and r["last"] == ago(101) and r["gap"] == 16
    assert all(
        r[k] is None
        for k in ("before", "first", "recent", "metric", "event", "condition", "unit")
    )
    # Back after a break, but outside the recent six weeks and paused since then.
    assert sport_row("running")["return"] == r


@pytest.mark.parametrize("offset", [12, 41, 42])
def test_return_uses_one_benchmark_for_timeline_and_disjoint_windows(offset):
    past = offset + 15
    with db.connect() as c:
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, past + 22)]
        )
        for first, kg in [(past + 10, 60), (offset, 50)]:
            for i in [0, 3, 6, 10]:
                sets = [("Squat", kg, 6)]
                if i != 6:
                    sets.append(("Press", kg / 2, 5))
                lift(c, first - i, *sets)
        if offset >= 41:
            for i in [21, 11, 1]:
                lift(c, i, ("Press", 29, 5))
    r = client.get("/api/progress/return?sport=strength").json()
    data = snapshot()
    assert sports_for(data)[0]["return"] == r
    event = next(
        e
        for e in client.get("/api/timeline/events").json()
        if e["title"] == "Return to strength"
    )
    assert event["link"] == r["link"] and event["day"] == r["day"] == ago(offset)
    status = sports_for(data)[0]["status"]
    assert status == ("returning" if offset == 12 else status)
    assert r["gap"] == 14 and r["last"] == ago(past)
    length = min(21, offset)
    recent = offset >= 42
    assert r["event"] == ("Press" if recent else "Squat")
    assert r["before"] == {
        "from": ago(past + length - 1),
        "to": ago(past),
        "days": 3 if recent else 4,
        "value": 30 if recent else 60,
    }
    assert r["first"] == {
        "from": ago(offset),
        "to": ago(offset - length + 1),
        "days": 3 if recent else 4,
        "value": 25 if recent else 50,
    }
    assert (
        f"{r['before']['value']:.1f} kg → {r['first']['value']:.1f} kg" in event["text"]
    )
    if recent:
        assert r["recent"] == {"from": ago(21), "to": ago(1), "days": 3, "value": 29}
    else:
        assert r["recent"] is None


def test_latest_return_per_sport_is_independent_of_the_eight_event_limit():
    with db.connect() as c:
        db.put(c, "recovery_goals", [])
        c.executemany(
            "INSERT INTO days VALUES(?,'{}')", [(ago(i),) for i in range(1, 101)]
        )
        for i in (99, 84):
            session(c, i, "running", 600)
        for sport in ("cycling", "strength"):
            for i in (65, 50, 35, 20, 5):
                session(c, i, sport, 600)
    events = client.get("/api/timeline/events").json()
    assert len([e for e in events if e["title"].startswith("Return")]) == 8
    assert not any(e["title"] == "Return to running" for e in events)
    data = snapshot()
    assert data["focus"] is None
    assert {s["sport"]: s["return"]["day"] for s in sports_for(data)} == {
        "running": ago(84),
        "cycling": ago(5),
        "strength": ago(5),
    }
