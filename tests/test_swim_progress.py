from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.api import app
from garmin_lab.swimming import pace_fade, swim_sets

client = TestClient(app, base_url="http://127.0.0.1")
url = "/api/progress/swimming?weeks=4"


def swim(
    conn,
    sid,
    ago,
    blocks,
    *,
    stroke="freestyle",
    strokes=16,
    pool=25,
    rest=20,
    gap=False,
):
    lengths = []
    t = 0
    for block in blocks:
        if lengths:
            lengths.append({"kind": "length", "type": "idle", "t": t, "duration": rest})
            t += rest
        for i, seconds in enumerate(block):
            if gap and i == 2:
                t += 10
            lengths.append(
                {
                    "kind": "length",
                    "type": "active",
                    "t": t,
                    "duration": seconds,
                    "distance": pool,
                    "stroke": stroke,
                    "strokes": strokes,
                }
            )
            t += seconds
    stats = {
        "swimSource": "lengths",
        "poolLength": pool,
        "elapsedTime": t,
        "activeTime": sum(map(sum, blocks)),
    }
    conn.execute(
        "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')", (sid,)
    )
    conn.execute(
        """INSERT INTO sessions VALUES(?,?,?,'swimming','Pool',?,?,?,'{}',NULL,?)""",
        (
            f"{sid}-0",
            sid,
            str(date.today() - timedelta(days=ago)),
            t,
            pool * sum(map(len, blocks)),
            db.encode(stats),
            db.encode(swim_sets(lengths) + lengths),
        ),
    )


def test_no_swims_and_invalid_weeks():
    data = client.get(url).json()
    assert data["records"] == data["intervals"] == data["endurance"] == []
    assert data["longest"] is data["restRatio"] is data["sessionDistance"] is None
    assert client.get("/api/progress/swimming?weeks=3").status_code == 422


def test_repeated_intervals_cannot_meet_continuous_goal():
    with db.connect() as c:
        swim(c, 1, 1, [[20, 20, 30, 30]] * 10)
    data = client.get(url).json()
    assert data["longest"]["value"] == 100
    assert data["endurance"][0]["time"]["current"] == 100
    assert data["restRatio"]["current"] == pytest.approx(180 / 1180 * 100)
    assert data["sessionDistance"]["current"] == 1000
    assert len(data["records"]) == 1
    assert len(data["intervals"]) == 2
    g = next(g for g in data["intervals"] if len(g["points"]) == 9)
    assert g["technique"] == {
        "strokeRate": 38.4,
        "distancePerStroke": 100 / 64,
        "swolf": 41,
    }
    assert g["efficiency"][0]["band"] == "16–<18 strokes/length"
    assert g["fade"]["current"] == 50
    assert g["after"] == 1 and g["delta"] is None and g["series"][0]["rolling"] is None


def test_exact_records_exclusions_and_goal():
    with db.connect() as c:
        swim(c, 1, 29, [[20] * 4])
        swim(c, 2, 27, [[25] * 4, [25] * 40])
        swim(c, 3, 2, [[12] * 4, [22] * 44])
        c.execute("""INSERT INTO journals VALUES('3-0','{"skipSwimPace":[0,68]}')""")
        swim(c, 4, 1, [[20] * 48], gap=True)
        swim(c, 5, 1, [[20] * 52], stroke="drill")
        swim(c, 6, -1, [[10] * 56])
    data = client.get(url).json()
    assert data["longest"]["value"] == 1100
    assert data["endurance"][0]["time"]["current"] == 968
    assert data["sessionDistance"]["current"] == 1225
    assert [(r["distance"], r["duration"]) for r in data["records"]] == [
        (100, 80),
        (1000, 1000),
    ]
    assert {p["id"] for g in data["intervals"] for p in g["points"]} == {"2-0"}


@pytest.mark.parametrize("strokes", [None, 0])
def test_missing_strokes_short_set_and_long_rest(strokes):
    with db.connect() as c:
        swim(c, 1, 1, [[24, 24], [25] * 32], rest=180, strokes=strokes)
    data = client.get(url).json()
    (g,) = data["intervals"]
    assert g["distance"] == 50 and g["technique"] == {} and g["efficiency"] == []
    assert g["fade"] is None
    assert data["longest"]["value"] == 800


def test_robust_daily_medians_and_pool_matching():
    with db.connect() as c:
        for i in range(5):
            swim(c, i + 1, 15 + i, [[26] * 4], strokes=17)
            swim(c, i + 6, i + 1, [[25] * 4])
        swim(c, 11, 1, [[50] * 2], pool=50)
        swim(c, 12, 1, [[12] * 4], stroke="breaststroke")
        swim(c, 13, 1, [[35] * 4], strokes=20)
    data = client.get(url).json()
    assert len(data["intervals"]) == 3
    g = data["intervals"][0]
    assert len(g["points"]) == 11 and g["before"] == g["after"] == 5
    assert g["current"] == 100 and g["delta"] == -4
    assert g["series"][-1]["rolling"] == 100 and g["series"][-1]["value"] == 120
    assert g["efficiency"][0]["delta"] == -4 and len(g["efficiency"]) == 2
    assert g["fade"]["status"] == "unchanged"
    assert len(data["endurance"]) == 2
    assert data["restRatio"]["current"] == 0


def test_fade_omits_middle_and_requires_two_lengths_each_side():
    assert pace_fade([{"duration": d} for d in (25, 25, 50, 20, 20)]) == -20
    assert pace_fade([{"duration": 20}] * 3) is None


def test_swim_chart_agrees_with_shared_trends_and_week_coverage():
    with db.connect() as c:
        for i in range(10):
            swim(c, i + 1, i * 3 + 1, [[25 + i] * 4, [25] * 8])
    data = client.get(url).json()
    shared = client.get("/api/progress?weeks=4").json()
    assert data["weeks"] == shared["weeks"]
    groups = [
        *data["intervals"],
        *data["endurance"],
        *(g for interval in data["intervals"] for g in interval["efficiency"]),
    ]
    for benchmark in shared["sports"]["swimming"]:
        assert any(benchmark.items() <= row.items() for row in groups)


def test_no_pool_evidence_still_allows_measured_session_distance():
    with db.connect() as c:
        swim(c, 1, 1, [[20] * 40])
        c.execute(
            """UPDATE sessions SET stats='{"swimSource":"unavailable","elapsedTime":800}'"""
        )
    data = client.get(url).json()
    assert data["sessionDistance"]["current"] == 1000
    assert data["longest"] is data["restRatio"] is None
    assert data["intervals"] == data["endurance"] == []


def test_today_counts_for_records_and_longest_but_not_comparisons():
    with db.connect() as c:
        swim(c, 1, 1, [[25] * 4])
        swim(c, 2, 0, [[20] * 4, [25] * 8])
        swim(c, 3, -1, [[10] * 12])
    data = client.get(url).json()
    assert data["current"]["to"] == str(date.today() - timedelta(days=1))
    assert data["current"]["sessions"] == 1
    assert data["longest"]["value"] == 200 and data["longest"]["id"] == "2-0"
    assert {r["id"] for r in data["records"]} == {"2-0"}
    assert data["endurance"][0]["current"] == 100
    assert data["intervals"][0]["current"] == 100
    records = client.get("/api/progress/records?sport=swimming").json()
    assert {r["id"] for r in records} == {"2-0"}
    progress = client.get("/api/overview").json()["progress"]
    swim_status = next(
        s
        for group in progress
        for s in group["evidence"]
        if s.get("sport") == "swimming"
    )
    assert swim_status["target"] == data["target"] == 1000
    assert swim_status["sessions"] == 1 and swim_status["last"] == str(date.today())
    assert swim_status["longest"] == {
        "id": "2-0",
        "value": 200,
        "day": str(date.today()),
    }
    assert swim_status["highlight"]["current"] == 100


def test_swims_list_sets_in_order_newest_first_through_today():
    with db.connect() as c:
        swim(c, 1, 40, [[25] * 4])
        swim(c, 2, 3, [[25] * 2, [25] * 8], rest=30)
        swim(c, 3, 0, [[25] * 4], stroke="drill")
        c.execute("UPDATE sessions SET laps='[]' WHERE id='2-0'")
        swim(c, 4, 2, [[25] * 2, [25] * 8], rest=30)
    swims = client.get(url).json()["swims"]
    assert [s["id"] for s in swims] == ["3-0", "4-0", "2-0"]
    assert swims[0]["longest"] is None and swims[0]["sets"][0]["stroke"] == "drill"
    assert swims[1]["longest"] == 200 and swims[1]["pool"] == 25
    assert [(s["distance"], s["pace"], s["rest"]) for s in swims[1]["sets"]] == [
        (50, 100, 30),
        (200, 100, None),
    ]
    assert swims[2]["sets"] == [] and swims[2]["longest"] is None


def test_a_set_with_a_timing_gap_is_shown_but_not_as_uninterrupted_freestyle():
    with db.connect() as c:
        swim(c, 1, 1, [[25] * 48], gap=True)
    (row,) = client.get(url).json()["swims"]
    assert row["longest"] is None
    assert row["sets"][0]["distance"] == 1200 and not row["sets"][0]["freestyle"]


def test_a_missed_turn_is_no_personal_best_and_has_no_pace():
    with db.connect() as c:
        swim(c, 1, 3, [[28, 28], [27, 28]] * 6)
        swim(c, 2, 2, [[8, 15]])
        swim(c, 3, 1, [[17, 20]])
    data = client.get(url).json()
    (record,) = data["records"]
    assert record["id"] == "3-0" and record["duration"] == 37
    assert data["swims"][1]["sets"] == [
        {
            "distance": 50,
            "stroke": "freestyle",
            "freestyle": True,
            "pace": None,
            "doubtful": True,
            "rest": None,
        }
    ]
