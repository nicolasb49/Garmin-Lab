"""The German handout and its preview use the same local calendar and privacy rules."""

from datetime import date, timedelta
from io import BytesIO

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfReader

from garmin_lab import db
from garmin_lab.api import app

URL = "/api/recovery/physio"
END = "2024-01-07"


@pytest.fixture
def client():
    return TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})


def report(client, **params):
    response = client.get(URL, params={"period": "7", "end": END, **params})
    assert response.status_code == 200
    assert "private" not in response.text
    return response.json()


def observe(conn, day, level, region=1, symptom=4):
    conn.execute(
        """INSERT INTO observations(day,region,symptom,level,notes)
           VALUES(?,?,?,?,'private observation')""",
        (day, region, symptom, level),
    )


def session(conn, start, sport, seconds):
    conn.execute(
        "INSERT OR IGNORE INTO sources(id,summary,fit_status) VALUES(1,'{}','Imported')"
    )
    conn.execute(
        """INSERT INTO sessions(id,source,start,sport,name,duration,stats,histogram,laps)
           VALUES(?,1,?,?,'private session',?, '{}','{}','[]')""",
        (start, start, sport, seconds),
    )


@pytest.mark.parametrize("period", [7, 14, 30])
def test_inclusive_dates_and_unrated_days(client, period):
    result = report(client, period=period)
    assert result["start"] == str(date.fromisoformat(END) - timedelta(days=period - 1))
    assert result["end"] == END and result["days"] == period
    assert result["symptoms"]["rated"] == 0
    assert result["symptoms"]["lastLevel"] is None
    assert result["symptoms"]["lastLabels"] == result["symptoms"]["course"] == []
    assert all(not m["count"] and m["average"] is None for m in result["metrics"])
    assert result["training"]["seconds"] is None
    assert not result["prior"]["events"]


def test_daily_peaks_explicit_zero_and_independent_means(client):
    with db.connect() as conn:
        for level in (1, 5, 2):
            observe(conn, "2024-01-01", level)
        observe(conn, "2024-01-01", 8, 2, 5)
        observe(conn, "2024-01-03", 2)
        observe(conn, "2024-01-04", 4, 2, 5)
        observe(conn, "2024-01-05", 0)
        observe(conn, "2024-01-08", 10)
        conn.execute(
            "UPDATE recovery_labels SET active=0, name='Wade links' WHERE id=2"
        )
        conn.execute(
            "INSERT INTO check_ins VALUES('2024-01-06',4,NULL,'private check-in')"
        )
        conn.execute("INSERT INTO check_ins VALUES('2024-01-07',NULL,2,'private')")
        conn.executemany(
            "INSERT INTO days VALUES (?,?)",
            [
                ("2023-12-31", '{"sleep":10}'),
                ("2024-01-02", '{"sleep":28800,"hrv":60}'),
                ("2024-01-06", '{"hrv":80}'),
                ("2024-01-07", '{"sleep":25200,"hrvWeek":30}'),
            ],
        )
    result = report(client)
    s = result["symptoms"]
    assert s["rated"] == 4 and s["maximum"] == 8
    assert s["lastDay"] == "2024-01-05" and s["lastLevel"] == 0
    assert not s["lastLabels"]
    assert [p["level"] for p in s["course"]] == [8, None, 2, 4, 0, None, None]
    assert s["course"][0]["labels"] == ["Wade links · Spannungsgefühl"]
    assert s["course"][4] == {"day": "2024-01-05", "level": 0, "labels": []}
    assert [b["count"] for b in s["bands"]] == [1, 1, 1, 1]
    assert s["frequent"] == [
        {"label": "Wade links · Spannungsgefühl", "days": 2, "maximum": 8},
        {"label": "Unterer Rücken · Schmerz", "days": 2, "maximum": 5},
    ]
    assert result["split"] == "2024-01-04"
    levels, sleep, hrv, wellbeing, fatigue = result["metrics"]
    assert levels["average"] == "3,5 / 10"
    assert (levels["first"], levels["second"]) == ("5,0 / 10", "2,0 / 10")
    assert sleep["average"] == "7 h 30 min" and sleep["count"] == 2
    assert hrv["average"] == "70 ms" and hrv["count"] == 2
    assert wellbeing["average"] == "4,0 / 5" and wellbeing["first"] is None
    assert fatigue["average"] == "2,0 / 5"
    assert result["prior"]["events"][0]["label"] == "Wade links · Spannungsgefühl"
    assert len(result["prior"]["events"]) == 2
    assert len(report(client, threshold=5)["prior"]["events"]) == 1


def test_latest_peak_is_independent_of_frequency_and_training_cutoff(client):
    with db.connect() as conn:
        for day in ("2024-01-01", "2024-01-03"):
            observe(conn, day, 7)
            observe(conn, day, 3, 2, 5)
        observe(conn, "2024-01-06", 1, 1, 4)
        observe(conn, "2024-01-06", 2, 3, 6)
        observe(conn, "2024-01-06", 2, 3, 6)
    result = report(client, threshold=10)
    assert not result["prior"]["events"]
    s = result["symptoms"]
    assert s["lastDay"] == "2024-01-06" and s["lastLevel"] == 2
    assert s["lastLabels"] == ["Rechte Wade · Muskelkater"]
    assert [item["maximum"] for item in s["frequent"]] == [7, 3]
    assert s == report(client, threshold=1)["symptoms"]

    pdf = client.get(
        URL, params={"pdf": True, "period": 7, "end": END, "threshold": 10}
    )
    (page,) = PdfReader(BytesIO(pdf.content)).pages
    summary = page.extract_text().split("Training")[0]
    latest, frequent = summary.split("Häufigste Beschwerden")
    assert "Rechte Wade · Muskelkater" in latest and "Zuletzt am 06.01.2024" in latest
    assert "Tageshöchstwerte" in latest and "kein Eintrag" in latest
    assert "Unterer Rücken · Schmerz" in frequent and "7/10" in frequent
    assert "Linke Wade · Spannungsgefühl" in frequent and "3/10" in frequent
    assert "private" not in summary


def test_previous_two_calendar_days_and_separate_training_totals(client):
    with db.connect() as conn:
        observe(conn, "2024-01-01", 7)
        observe(conn, "2024-01-03", 1)
        observe(conn, "2024-01-07", 7)
        session(conn, "2023-12-29T23:59", "walking", 600)
        session(conn, "2023-12-30T00:01", "running", 1200)
        session(conn, "2023-12-31T23:50", "running", 1800)
        session(conn, "2024-01-01T10:00", "swimming", 2100)
        session(conn, "2024-01-05T14:00", "running", 3000)
        session(conn, "2024-01-07T22:00", "cycling", None)
        session(conn, "2024-01-08T01:00", "running", 600)
        conn.execute(
            "INSERT INTO manual_strength VALUES('s','2024-01-05T16:00','private',900)"
        )
        conn.execute("INSERT INTO strength_entries VALUES('s','[]')")
        conn.execute(
            "INSERT INTO rehab(day,kind,minutes,notes) VALUES('2024-01-05','physio',30,'private')"
        )
        conn.execute("INSERT INTO plans(day,body) VALUES('2024-01-06','{}')")
    result = report(client)
    prior = result["prior"]
    later, first = prior["events"]
    assert later["day"] == END
    assert later["before"] == [[], ["Laufen 50 min", "Krafttraining 15 min"]]
    assert first["before"] == [["Laufen 30 min"], ["Laufen 20 min"]]
    assert "Laufen" in prior["insight"] and "2 von 2" in prior["insight"]
    assert "0 von 1" in prior["insight"]
    t = result["training"]
    assert t["sessions"] == 4 and t["activeDays"] == 3 and t["rehab"] == 1
    assert t["seconds"] == 6000 and t["time"] == "≥ 1 h 40 min"
    assert [sport["seconds"] for sport in t["sports"]] == [3000, 2100, 900, None]
    assert not report(client, threshold=8)["prior"]["events"]


def test_all_time_unbounded_and_private_pdf(client):
    with db.connect() as conn:
        session(conn, "2019-03-26T09:00", "running", 900)
        session(conn, "2024-01-03T11:00", "strength", 2400)
        observe(conn, "2020-06-15", 2)
        for i in range(1, 6):
            observe(conn, f"2024-01-0{i}", i + 3)
        observe(conn, "2024-01-08", 10)
    result = report(client, period="all")
    assert result["start"] == "2019-03-26" and result["days"] > 760
    assert result["symptoms"]["rated"] == 6 and len(result["prior"]["events"]) == 5
    course = result["symptoms"]["course"]
    assert len(course) == 30
    assert course[0]["day"] == "2023-12-07" and course[-1]["day"] == "2024-01-05"
    assert result["symptoms"]["frequent"][0]["days"] == 6
    assert result["symptoms"]["average"] == "5,3"
    response = client.get(
        URL, params={"pdf": True, "period": "all", "end": END, "threshold": 5}
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["cache-control"] == "no-store"
    assert (
        'attachment; filename="Physio-Bericht_2019-03-26_2024-01-07.pdf"'
        == response.headers["content-disposition"]
    )
    pdf = PdfReader(BytesIO(response.content))
    assert len(pdf.pages) == 1
    page = pdf.pages[0]
    assert (round(page.mediabox.width), round(page.mediabox.height)) == (595, 420)
    text = page.extract_text()
    assert "26.03.2019" in text and "07.01.2024" in text
    assert "4 Tage ab 5/10" in text and "Krafttraining 40 min" in text
    assert "05.01.2024" in text and "02.01.2024" not in text
    assert "Unterer Rücken" in text and "private" not in text


def test_single_rated_day_and_no_exposure_is_not_a_rest_day_claim(client):
    with db.connect() as conn:
        observe(conn, END, 0)
    result = report(client, period="all")
    assert result["start"] == END and result["days"] == 1
    assert result["symptoms"]["average"] == "0,0"
    assert not result["symptoms"]["frequent"]
    assert not result["prior"]["events"]
    with db.connect() as conn:
        observe(conn, END, 4)
        observe(conn, END, 4, 2, 5)
    result = report(client, period="all")
    assert result["symptoms"]["lastLabels"] == [
        "Unterer Rücken · Schmerz",
        "Linke Wade · Spannungsgefühl",
    ]
    prior = result["prior"]
    assert len(prior["events"]) == 1
    assert prior["events"][0]["before"] == [[], []]
    assert "Linke Wade" in prior["events"][0]["label"]
    assert "Unterer Rücken" in prior["events"][0]["label"]
    assert "kein Training eingetragen" in prior["insight"]


def test_many_sports_keep_totals_and_full_prior_sessions(client):
    with db.connect() as conn:
        for i, sport in enumerate(
            ["walking", "hiking", "running", "strength", "swimming", "soccer"], 1
        ):
            session(conn, f"2024-01-06T1{i}:00", sport, 600 * i)
        observe(conn, END, 10)
    result = report(client)
    sports = result["training"]["sports"]
    assert len(sports) == 5
    assert sports[0]["name"] == "Fußball" and sports[-1]["sessions"] == 2
    assert sum(s["seconds"] for s in sports) == result["training"]["seconds"] == 12600
    assert len(result["prior"]["events"][0]["before"][0]) == 6


def test_strength_breakdown_uses_corrected_sets_once_in_report_and_pdf(client):
    def exercises(*names):
        return db.encode(
            [
                {"name": name, "notes": "private", "sets": [{"reps": 5}]}
                for name in names
            ]
        )

    with db.connect() as conn:
        # A session before the start is relevant only to the two-day lookback.
        for day, lift in [
            ("2023-12-31", "Beinpresse"),
            ("2024-01-03", "Bankdrücken"),
            ("2024-01-04", None),
            ("2024-01-05", "Kniebeuge"),
        ]:
            start = day + "T12:00"
            session(conn, start, "strength", 4500)
            if lift:
                conn.execute(
                    "INSERT INTO strength_entries VALUES(?,?)", (start, exercises(lift))
                )
        conn.execute(
            "INSERT INTO manual_strength VALUES('s','2024-01-06T14:00','private',1200)"
        )
        conn.execute(
            "INSERT INTO strength_entries VALUES('s',?)",
            (exercises("Pull-up", "Leg press"),),
        )
        observe(conn, "2024-01-01", 5)
        observe(conn, "2024-01-04", 6)
        observe(conn, END, 7)
    result = report(client)
    t = result["training"]
    assert t["sessions"] == 4 and t["seconds"] == 14700
    assert t["sports"][0]["breakdown"] == [
        "1× Oberkörper",
        "1× Unterkörper",
        "1× Gemischt",
        "1× Unklar",
    ]
    assert [s["focus"] for s in t["strengthLog"]] == [
        "Gemischt",
        "Unterkörper",
        "Unklar",
        "Oberkörper",
    ]
    last, middle, first = result["prior"]["events"]
    assert last["before"] == [
        ["Kraft · Gemischt 20 min"],
        ["Kraft · Unterkörper 75 min"],
    ]
    assert middle["before"][0] == ["Kraft · Oberkörper 75 min"]
    assert first["before"][0] == ["Kraft · Unterkörper 75 min"]
    assert result["symptoms"]["recent"] == [5, 6, 7]
    pdf = client.get(URL, params={"pdf": True, "period": "7", "end": END})
    (page,) = PdfReader(BytesIO(pdf.content)).pages
    text = page.extract_text()
    for label in t["sports"][0]["breakdown"]:
        assert label in text
    assert "Kraft · Unterkörper 75 min" in text
    assert "Kraft · Oberkörper 75 min" in text
    assert "Bankdrücken" not in text and "private" not in text


def test_hoisted_strength_and_recovery_changes(client):
    with db.connect() as conn:
        for i, sport in enumerate(
            ["strength", "hiking", "walking", "running", "swimming", "cycling"], 1
        ):
            session(conn, f"2024-01-0{i}T08:00", sport, i * 600)
        conn.executemany(
            "INSERT INTO days VALUES (?,?)",
            [
                ("2024-01-01", '{"sleep":27000,"hrv":60}'),
                ("2024-01-02", '{"sleep":27000,"hrv":58}'),
                ("2024-01-05", '{"sleep":28800,"hrv":55}'),
                ("2024-01-06", '{"sleep":28800,"hrv":57}'),
            ],
        )
        for day, level in (("2024-01-02", 1), ("2024-01-04", 3), ("2024-01-06", 5)):
            observe(conn, day, level)
    result = report(client)
    sports = result["training"]["sports"]
    assert len(sports) == 5 and sports[3]["breakdown"] == ["1× Unklar"]
    assert sum(s["seconds"] for s in sports) == 21 * 600
    assert [m["delta"] for m in result["metrics"]] == [
        None,
        "+30 min",
        "-3 ms",
        None,
        None,
    ]


@pytest.mark.parametrize(
    "query",
    ["period=8", "threshold=0", "threshold=11", "end=1989-12-31", "end=2099-01-01"],
)
def test_invalid_report_parameters(client, query):
    assert client.get(URL + "?" + query).status_code == 422
