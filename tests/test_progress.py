from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.comparison import compare
from garmin_lab.insights.data import prepare
from garmin_lab.progress import measurements, trends
from garmin_lab.review import review
from garmin_lab.swimming import swim_sets


def client():
    return TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})


def test_progress_windows_are_equal_and_default_to_completed_days():
    c = client()
    end = date.today() - timedelta(days=1)
    assert c.get("/api/progress?weeks=7").status_code == 422
    for weeks in (4, 12, 26, 52, 104):
        data = c.get(f"/api/progress?weeks={weeks}").json()
        assert len(data["weeks"]) == weeks
        assert data["previous"]["from"] == str(end - timedelta(days=7 * weeks - 1))
        assert data["current"]["from"] == str(end - timedelta(days=7 * weeks // 2 - 1))
        assert data["weeks"][-1]["to"] == str(end)
        assert data["changes"]["time"]["delta"] is None
        assert not any(data["sports"].values())
        assert not data["records"]

    explicit = c.get(f"/api/progress?end={date.today()}").json()
    assert explicit["current"]["to"] == str(date.today())


def test_recovery_pairing_and_coverage_scale_with_range():
    today = date.today()
    days = [
        {"day": str(today - timedelta(days=i)), "sleep": 3600 if i < 14 else 7200}
        for i in range(28)
    ]
    for row in days[:3]:
        del row["sleep"]
    data = review([], days, today, 4)
    assert data["recovery"]["sleep"]["pairs"] == 11
    assert data["recovery"]["sleep"]["delta"] == -3600
    assert data["changes"]["trainingDays"]["delta"] == 0
    data = review([], days[:-4], today, 4)
    assert data["recovery"]["sleep"]["delta"] is None
    assert data["changes"]["trainingDays"]["delta"] is None


def lift(day, weight, reps=6, exercise="Squat"):
    return {
        "sport": "strength",
        "start": day,
        "id": day + "-" + str(weight),
        "laps": [
            {
                "kind": "set",
                "type": "active",
                "weight": weight,
                "reps": reps,
                "exercise": exercise,
            }
        ],
    }


def test_training_days_weighted_once_and_fixed_reps_kept_separate():
    sessions = [lift(str(i), kg) for i, kg in enumerate([20, 40, 50, 50, 60, 75])]
    sessions += [lift("0", 40), lift("0", 95, 1), lift("4", 30, exercise="Lunge")]
    groups = trends(sessions, "3")
    result = next(g for g in groups if g["metric"] == "load" and g["delta"] is not None)
    assert result["event"] == "Squat"
    assert result["condition"] == "6 reps"
    assert result["before"] == result["after"] == 3
    assert result["previous"] == 40
    assert result["current"] == 60
    assert result["delta"] == 20
    assert result["percent"] == 50
    assert result["series"][0] == {
        "day": "0",
        "value": 30,
        "rolling": None,
        "ids": ["0-20", "0-40"],
    }
    assert [p["rolling"] for p in result["series"]] == [None, None, 40, 50, 50, 60]
    assert all(g["delta"] is None for g in trends(sessions, "4"))


def swim(day, seconds, strokes, pause=False):
    lengths = [
        {
            "kind": "length",
            "type": "active",
            "stroke": "freestyle",
            "distance": 25,
            "strokes": strokes,
            "duration": seconds / 4,
            "t": i * seconds / 4 + (5 if pause and i >= 2 else 0),
        }
        for i in range(4)
    ]
    return {
        "id": day,
        "sport": "swimming",
        "start": day,
        "swimSource": "lengths",
        "poolLength": 25,
        "laps": swim_sets(lengths) + lengths,
    }


def test_swim_pace_and_efficiency_use_different_groups_and_reject_pauses():
    sessions = [
        swim(str(i), 110 if i < 5 else 105, 18 if i < 5 else 21) for i in range(10)
    ]
    sessions.append(swim("9", 75, 18, True))
    groups = trends(sessions, "5")
    pace = next(g for g in groups if g["metric"] == "pace")
    efficiency = [g for g in groups if g["metric"] == "efficiency"]
    assert pace["delta"] == -5 and pace["after"] == 5
    assert pace["series"][-1]["value"] == 105
    assert len(efficiency) == 2 and all(g["delta"] is None for g in efficiency)
    assert next(g for g in groups if g["metric"] == "endurance")["current"] == 100


@pytest.mark.parametrize("efficiency", [False, True])
def test_swim_pace_uses_five_dates_and_resists_an_assisted_or_easy_day(efficiency):
    paces = [70, 110, 110, 110, 110, 108, 109, 110, 111, 155]
    sessions = [swim(str(i), t, 18) for i, t in enumerate(paces)]
    sessions += [swim("9", 155, 18)] * 8
    metric = "efficiency" if efficiency else "pace"

    def summary(split):
        group = next(g for g in trends(sessions, split) if g["metric"] == metric)
        [detail] = compare(sessions, efficiency, split=split)["groups"]
        assert group["window"] == detail["window"] == 5
        assert group["percent"] == detail["change"]
        assert [p["rolling"] for p in group["series"]] == [
            d["median"] for d in detail["daily"]
        ]
        return group

    assert summary("4")["delta"] is None
    assert "paceRange" not in summary("6")
    result = summary("5")
    assert result["before"] == result["after"] == 5
    assert result["previous"] == result["current"] == 110
    assert result["paceRange"] == [109, 111]
    assert [p["rolling"] for p in result["series"][:5]] == [None] * 4 + [110]
    assert result["series"][-1]["value"] == 155
    assert result["series"][-1]["rolling"] == 110


def test_swim_journal_exclusions_are_reversible_and_keep_training_volume():
    c = client()
    day = date.today() - timedelta(days=1)
    lengths = []
    for start, pace in [(0, 100), (120, 70), (210, 110)]:
        if start:
            lengths.append({"kind": "length", "type": "idle", "duration": 20})
        lengths.extend(
            {**lap, "t": lap["t"] + start}
            for lap in swim("0", pace, 18)["laps"]
            if lap["kind"] == "length"
        )
    laps = swim_sets(lengths) + lengths
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO sources VALUES (1,'{}','{}','[]',NULL,'Imported',NULL)"
        )
        conn.execute(
            """INSERT INTO sessions VALUES
            ('pool',1,?,'swimming','Pool',320,300,?,'{}',NULL,?)""",
            (
                str(day) + "T07:30:00",
                db.encode(
                    {"poolLength": 25, "swimSource": "lengths", "activeTime": 280}
                ),
                db.encode(laps),
            ),
        )
    journal = "/api/activities/pool/journal"
    choices = "/api/activities/pool/swim-sets"
    available = c.get(choices).json()
    assert [s["offset"] for s in available] == [0, 120, 210]
    assert c.put(journal, json={"skipSwimPace": [99]}).status_code == 422
    assert c.put(journal, json={"skipSwimPace": [120], "notes": "Fins"}).is_success
    assert c.get(journal).json()["skipSwimPace"] == [120]
    assert c.get(choices).json() == available
    progress = c.get("/api/progress").json()
    for mode in ("progress", "efficiency"):
        detail = c.get(f"/api/comparison?sport=swimming&weeks=12&mode={mode}").json()
        assert sorted(p["set"] for g in detail["groups"] for p in g["points"]) == [1, 3]
        assert "Fins" not in str(detail)
    for g in progress["sports"]["swimming"]:
        if "rest" in g["condition"]:
            assert g["series"][0]["value"] == 110
    assert c.put(journal, json={"skipSwimPace": [0, 120, 210]}).is_success
    skipped = c.get("/api/progress").json()
    assert skipped["current"] == progress["current"]
    [longest] = skipped["sports"]["swimming"]
    assert longest["metric"] == "endurance" and longest["current"] == 100
    with db.connect() as conn:
        [session] = prepare(conn, day, day).sessions[day]
        assert not session.results and session.distance == 300
    assert c.get(choices).json() == available
    assert c.put(journal, json={}).is_success
    assert any(
        g["metric"] == "pace" and g["current"] == 90
        for g in c.get("/api/progress").json()["sports"]["swimming"]
    )


def endurance(day, sport="running", hr=142, speed=3, watts=210):
    return {
        "id": day,
        "start": day,
        "sport": sport,
        "variant": "road",
        "ascent": 8,
        "distance": 1800 * speed,
        "samples": [
            {"t": t, "hr": hr, "distance": t * speed, "elevation": 1, "power": watts}
            for t in range(0, 1801, 5)
        ],
    }


def test_running_converts_km_pace_and_keeps_different_hr_and_terrain_separate():
    sessions = [
        endurance(str(i), hr=142 if i < 3 else 155, speed=3 if i < 3 else 3.2)
        for i in range(6)
    ]
    sessions.append({**endurance("6"), "variant": "treadmill"})
    groups = trends(sessions, "3")
    pace = next(g for g in groups if g["metric"] == "pace" and g["delta"] is not None)
    assert pace["current"] == pytest.approx(1000 / 3.2)
    assert pace["previous"] == pytest.approx(1000 / 3)
    assert all(g["delta"] is None for g in groups if g["metric"] == "efficiency")
    paused = {**sessions[0], "unlocatedPause": True}
    assert [m[0] for m in measurements(paused)] == ["endurance"]


def test_cycling_compares_watts_in_same_pulse_band_and_longest_session_links():
    rows = [endurance(str(i), "cycling", watts=210 if i < 3 else 190) for i in range(6)]
    rows.append({**endurance("3", "cycling", speed=9, watts=190), "id": "long"})
    groups = trends(rows, "3")
    efficiency = next(g for g in groups if g["metric"] == "efficiency")
    assert efficiency["before"] == efficiency["after"] == 3
    assert efficiency["delta"] == -20
    assert all(g["delta"] == -20 for g in groups if g["metric"] == "power")
    longest = next(g for g in groups if g["metric"] == "endurance")
    assert longest["series"][3]["ids"] == ["long"]


def test_records_include_older_entries_and_exclude_warmups_and_plans():
    c = client()
    with db.connect() as conn:
        for i, days in enumerate([61, 28, 25, 21, 15, 14, 10, 1, 0]):
            start = str(date.today() - timedelta(days=days))
            key = f"manual-{i}"
            conn.execute(
                "INSERT INTO manual_strength VALUES(?,?,?,?)",
                (key, start, "Strength", 1800),
            )
            exercises = [
                {
                    "name": "Back_squat",
                    "sets": [
                        {"reps": 1, "weight": 200, "warmup": True},
                        {"reps": 5, "weight": 100 if i == 0 else 50 + i},
                    ],
                },
                {"name": "Pull up", "sets": [{"reps": i + 1, "bodyweight": True}]},
            ]
            conn.execute(
                "INSERT INTO strength_entries VALUES(?,?)", (key, db.encode(exercises))
            )
        conn.execute("INSERT INTO plans(day,body) VALUES(?,'{}')", (start,))
    data = c.get("/api/progress?weeks=4").json()
    assert data["previous"]["sessions"] == 4 and data["current"]["sessions"] == 3
    assert data["records"]["Back squat"]["kg"]["value"] == 100
    record = data["records"]["Pull up"]["bodyReps"]
    assert record["reps"] == 9 and record["day"] == str(date.today())
    assert (
        c.get("/api/comparison?sport=strength&weeks=4").json()["records"]
        == data["records"]
    )
    groups = data["sports"]["strength"]
    assert next(g for g in groups if g["metric"] == "bodyweight")["current"] == 7
    load = next(g for g in groups if g["metric"] == "load")
    assert load["previous"] == 52.5 and load["current"] == 56
    detail = c.get("/api/comparison?sport=strength&mode=efficiency&weeks=4").json()
    assert detail["groups"][0]["change"] == pytest.approx(load["percent"])


def test_ftp_history_is_local_dated_and_never_backfilled_from_power():
    c = client()
    today = str(date.today())
    yesterday = str(date.today() - timedelta(days=1))
    with db.connect() as conn:
        db.put(conn, "profile", {"ftp": 210})
    assert c.get("/api/log").json()["profile"]["ftpHistory"] == {}
    profile = c.put("/api/profile", json={"ftp": 210}).json()
    assert profile["ftpHistory"] == {today: 210}
    with db.connect() as conn:
        db.put(conn, "ftp_history", {yesterday: 210})
    assert c.put(
        "/api/profile", json={"ftp": 210, "zones": [80, 100, 120, 140, 160]}
    ).json()["ftpHistory"] == {yesterday: 210}
    c.put("/api/profile", json={"ftp": 215})
    c.put("/api/profile", json={"ftp": 220})
    assert c.put("/api/profile", json={"ftp": -1}).status_code == 422
    profile = c.put("/api/profile", json={"ftp": None}).json()
    assert profile["ftp"] is None
    assert profile["ftpHistory"] == {today: 220, yesterday: 210}


def test_timeline_disjoint_comparison_excludes_gap_and_uses_same_benchmarks():
    c = client()
    today = date.today()
    # Two four-day blocks, separated by an exceptionally heavy intervening lift.
    start = today - timedelta(days=3)
    earlier = start - timedelta(days=14)
    with db.connect() as conn:
        for i, weight in enumerate([20, 25, 30, 35, 100, 25, 30, 35, 40]):
            day = (
                earlier + timedelta(days=i) if i < 5 else start + timedelta(days=i - 5)
            )
            key = f"manual-{i}"
            conn.execute(
                "INSERT INTO manual_strength VALUES(?,?,?,?)",
                (key, str(day), "Gym", 1500),
            )
            exercises = [{"name": "Squat", "sets": [{"reps": 5, "weight": weight}]}]
            conn.execute(
                "INSERT INTO strength_entries VALUES(?,?)", (key, db.encode(exercises))
            )
            conn.execute(
                "INSERT INTO days VALUES(?,?)", (str(day), db.encode({"hrv": i}))
            )
        conn.execute(
            "INSERT INTO journals VALUES(?,?)",
            (key, db.encode({"notes": "private text"})),
        )
    result = c.get(
        f"/api/timeline?sport=strength&previous={earlier}&start={start}&end={today}"
    ).json()
    assert result["previous"]["sessions"] == result["current"]["sessions"] == 4
    assert result["changes"]["time"]["delta"] == 0
    assert result["recovery"]["hrv"]["delta"] == 5
    assert list(result["sports"]) == ["strength"]
    b = next(g for g in result["sports"]["strength"] if g["metric"] == "load")
    assert b["delta"] == 5
    assert b["earlierRange"] == [23.75, 31.25]
    assert b["recentRange"] == [28.75, 36.25]
    assert all("manual-4" not in p["ids"] for p in b["series"])
    records = c.get("/api/progress/records?sport=strength").json()
    assert records == [
        {
            "metric": "load",
            "event": "Squat",
            "condition": "5 reps",
            "unit": "kg",
            "day": str(earlier + timedelta(days=4)),
            "id": "manual-4",
            "value": 100,
        }
    ]
    log = c.get("/api/log").json()
    assert [a["id"] for a in log["activities"] if a["hasJournal"]] == [key]
    assert "private text" not in str([result, records, log])


def test_custom_timeline_matches_progress_and_rejects_bad_windows():
    c = client()
    yesterday = date.today() - timedelta(days=1)
    start = yesterday - timedelta(days=13)
    endpoint = f"/api/timeline?sport=running&start={start}&end={yesterday}"
    result = c.get(endpoint).json()
    progress = c.get(f"/api/progress?weeks=4&end={yesterday}").json()
    for field in ("current", "previous", "recovery", "changes"):
        assert result[field] == progress[field]
    assert result["sports"]["running"] == progress["sports"]["running"]
    assert (
        c.get(endpoint + f"&previous={start - timedelta(days=13)}").status_code == 422
    )
    for a, b in [
        (yesterday, start),
        (start, date.today() + timedelta(days=1)),
        (yesterday - timedelta(days=728), yesterday),
        ("0001-01-01", "0001-01-02"),
    ]:
        assert (
            c.get(f"/api/timeline?sport=running&start={a}&end={b}").status_code == 422
        )
    assert c.get("/api/progress?end=9999-12-31").status_code == 422


def test_partial_weeks_pair_weekdays_without_replacing_missing_readings():
    from garmin_lab.review import compare_periods

    monday = date(2025, 1, 6)
    wednesday = date(2025, 2, 5)
    days = [
        {"day": str(start + timedelta(days=i)), "hrv": i + 10}
        for start in [monday, wednesday]
        for i in range(7)
    ]
    data = compare_periods([], days, monday, wednesday, wednesday + timedelta(days=6))
    assert data["recovery"]["hrv"]["pairs"] == 7
    # The only common weekdays in two four-day windows are Wednesday and Thursday.
    short = compare_periods([], days, monday, wednesday, wednesday + timedelta(days=3))
    assert short["recovery"]["hrv"]["pairs"] == 2
    assert short["recovery"]["hrv"]["previous"] == 12.5
    assert short["recovery"]["hrv"]["current"] == 10.5
    assert short["recovery"]["hrv"]["delta"] is None
    assert short["changes"]["time"]["delta"] == 0


def test_progress_breaks_require_covered_days_and_end_at_any_session():
    end = date.today() - timedelta(days=1)
    with db.connect() as conn:
        for i in (0, 1, 2, 4, 5, 6, 7, 8):
            conn.execute(
                "INSERT INTO days VALUES(?, '{}')",
                (str(end - timedelta(days=i)),),
            )
        conn.execute(
            "INSERT INTO manual_strength VALUES('gym',?,'Gym',1000)",
            (str(end - timedelta(days=6)),),
        )
        conn.execute(
            "INSERT INTO strength_entries VALUES('gym',?)",
            (db.encode([{"name": "Squat", "sets": [{"reps": 5, "weight": 40}]}]),),
        )
    data = client().get("/api/progress?weeks=4").json()
    assert data["breaks"] == [{"from": str(end - timedelta(days=2)), "to": str(end)}]


def test_more_work_can_coexist_with_less_strength_and_never_ranks_as_performance():
    from garmin_lab.trends import representative

    sessions = []
    for day in range(6):
        s = lift(str(day), 50 if day < 3 else 40)
        if day >= 3:
            s["laps"] *= 3
        sessions.append(s)
    groups = trends(sessions, "3")
    result = representative(groups)
    assert result["metric"] == "load" and result["status"] == "decreased"
    assert result["category"] == "performance"
    work = [g for g in groups if g["category"] == "volume"]
    assert {g["metric"] for g in work} == {"sets", "reps", "volume"}
    assert all(g["status"] == "increased" and "direction" not in g for g in work)
    assert representative(work, include_sparse=True) is None
    detail = compare(sessions, split="3")["groups"]
    assert all("direction" not in g for g in detail)


def test_volume_sums_same_day_while_comparable_lifts_use_medians():
    rows = [lift("1", 50), lift("1", 60)]
    groups = {g["metric"]: g for g in trends(rows, "1")}
    assert groups["load"]["current"] == 55
    assert groups["sets"]["current"] == 2
    assert groups["volume"]["current"] == 660
    detail = {g["unit"]: g for g in compare(rows, split="1")["groups"]}
    assert detail["reps"]["latest"] == 12
    assert detail["volume"]["latest"] == groups["volume"]["current"]
    assert all(g["status"] == "insufficient" for g in groups.values())


def test_performance_efficiency_and_endurance_separate_missing_from_equal():
    rows = [endurance(str(i), speed=3 if i < 3 else 3.2) for i in range(6)]
    for row in rows[3:]:
        row["distance"] *= 2
    groups = {g["category"]: g for g in trends(rows, "3")}
    assert groups["endurance"]["status"] == "increased"
    assert groups["performance"]["status"] == "decreased"
    assert groups["efficiency"]["status"] == "decreased"
    rows = [endurance(str(i), "cycling") for i in range(6)]
    for g in trends(rows, "3", separated=True):
        assert g["status"] == "unchanged" and g["percent"] == 0
        assert "direction" not in g
        assert g["series"][3]["rolling"] is None
    assert all(
        g["status"] == "insufficient" and "direction" not in g
        for g in trends(rows, "4")
    )


def test_volume_only_never_fills_a_performance_card_or_analyst_answer():
    c = client()
    end = date.today() - timedelta(days=1)
    with db.connect() as conn:
        for i in (0, 1, 2, 14, 15, 16):
            start = str(end - timedelta(days=i))
            conn.execute(
                "INSERT INTO manual_strength VALUES(?,?,?,?)",
                (str(i), start, "Gym", 1800),
            )
            conn.execute(
                "INSERT INTO strength_entries VALUES(?,?)",
                (
                    str(i),
                    db.encode(
                        [{"name": "Squat", "sets": [{"reps": 10 if i < 14 else 5}]}]
                    ),
                ),
            )
    data = c.get("/api/progress?weeks=4").json()
    assert data["highlights"]["strength"] is None
    assert any(g["delta"] == 5 for g in data["sports"]["strength"])
    for benchmark in [None, ["reps", "Squat", "Recorded reps", "reps"]]:
        response = c.post(
            "/api/analyst/evidence",
            json={
                "topic": "performance",
                "sport": "strength",
                "end": str(end),
                "start": str(end - timedelta(days=13)),
                "benchmark": benchmark,
            },
        )
        assert response.is_success
        assert not any(
            f["reading"]["kind"] == "effort" for f in response.json()["facts"]
        )


def test_highlight_and_zone_totals_match_review_and_comparison():
    c = client()
    today = date.today()
    with db.connect() as conn:
        db.put(conn, "profile", {"zones": [90, 110, 130, 150, 170]})
        for i in [1, 2, 3, 43, 44, 45]:
            sid, start = str(i), str(today - timedelta(days=i))
            conn.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            conn.execute(
                """INSERT INTO sessions VALUES(?,?,?,'strength','Gym',600,NULL,'{}','{"140":580}',NULL,'[]')""",
                (sid, i, start),
            )
            exercises = [
                {
                    "name": "Bench press",
                    "sets": [{"reps": 5, "weight": 100.5 if i < 42 else 100}],
                }
            ]
            conn.execute(
                "INSERT INTO strength_entries VALUES(?,?)", (sid, db.encode(exercises))
            )
    end = today - timedelta(days=1)
    data = c.get(
        f"/api/timeline?sport=strength&start={end - timedelta(days=41)}&end={end}"
    ).json()
    summary = data["highlights"]["strength"]
    assert "direction" not in summary
    assert summary["status"] == "increased" and summary["percent"] == 0.5
    assert "series" not in summary
    assert data["current"]["zones"][3] == 1740
    assert data["current"] == c.get("/api/review").json()["current"]
