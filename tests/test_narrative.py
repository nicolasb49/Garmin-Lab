import zlib
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import db
from garmin_lab.analyst import chat, runtime, weekly
from garmin_lab.analyst.evidence import Focus, evidence, fact
from garmin_lab.analyst.language import cues, language
from garmin_lab.analyst.narrative import render
from garmin_lab.api import app

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})
DAY = timedelta(days=1)
END = date(2025, 9, 30)
RETURN = END - 41 * DAY
PAST = RETURN - 63 * DAY


def example(*, late=308, recent_hr=142, skip=None):
    runtime.save(runtime.Preferences(enabled=False))
    with db.connect() as c:
        for i in range((END - PAST).days + 21):
            day = PAST + (i - 20) * DAY
            if day != skip:
                c.execute(
                    "INSERT INTO days VALUES (?,?)",
                    (str(day), db.encode({"sleep": 25200, "hrv": 52, "resting": 55})),
                )
        for i, (start, pace, pulse) in enumerate(
            [
                (PAST - 20 * DAY, 300, 142),
                (RETURN, 332, 142),
                (END - 20 * DAY, late, recent_hr),
            ]
        ):
            for j in (0, 10, 20):
                ident = 100 + i * 30 + j
                points = [
                    {"t": t, "hr": pulse, "distance": t * 1000 / pace, "elevation": 10}
                    for t in range(0, 1801, 5)
                ]
                c.execute(
                    "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                    (ident,),
                )
                c.execute(
                    "INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        str(ident),
                        ident,
                        str(start + j * DAY) + "T09:00:00",
                        "running",
                        "PRIVATE",
                        1800,
                        points[-1]["distance"],
                        db.encode(
                            {"elapsedTime": 1800, "variant": "road", "ascent": 8}
                        ),
                        "{}",
                        zlib.compress(db.encode(points).encode()),
                        "[]",
                    ),
                )


def ask(question, **args):
    res = client.post(
        "/api/analyst/ask",
        json=dict(question=question, start=str(RETURN), end=str(END), **args),
    )
    assert res.status_code == 200
    return res.json()


def summary(result):
    return " ".join(p["text"] for p in result["answer"]["paragraphs"])


def test_return_has_three_verified_windows_and_closing_gap():
    example()
    r = ask("Wie entwickelt sich meine Laufperformance seit meiner Verletzungspause?")
    s = summary(r)
    assert r["focus"]["topic"] == "return" and r["focus"]["sport"] == "running"
    assert "62 Tagen" in s and "32 s/km langsamer" in s and "8 s/km langsamer" in s
    assert "näher" in s and "km" in s and "Verletzung" not in s
    assert "PRIVATE" not in str(r) and len(r["facts"]) == 4
    assert all(
        f["ids"] and f["link"].startswith("#timeline/running?") for f in r["facts"]
    )
    assert r["facts"][1]["reading"]["before"] == r["facts"][2]["reading"]["after"] == 3
    assert r["facts"][1]["reading"]["event"] == r["facts"][2]["reading"]["event"]
    assert r["facts"][2]["reading"]["first"] == r["facts"][1]["reading"]["current"]
    assert all(
        p["source"] in {f["id"] for f in r["facts"]} for p in r["answer"]["paragraphs"]
    )


def test_no_false_improvement_from_leading_question_or_different_hr():
    example(late=345)
    s = summary(ask("Wie viel schneller laufe ich seit meiner Pause?"))
    assert "45 s/km langsamer" in s and "näher" not in s and "schneller" not in s


def test_changed_conditions_never_match_unrelated_heart_rate_bands():
    example(recent_hr=164)
    s = summary(ask("How has my running changed since my break?"))
    assert "before the break" in s
    if "similar heart rate" in s:
        assert "8 s/km" not in s
    assert "continuously" not in s


def test_incomplete_coverage_or_overlapping_windows_cannot_claim_a_trend():
    example(skip=RETURN - 5 * DAY)
    r = ask("Wie ist mein Wiedereinstieg ins Laufen?")
    assert "keinen belegten" in summary(r) and r["facts"][0]["level"] == "insufficient"


def test_explain_return_event_uses_selected_dates_instead_of_future_data():
    example()
    r = runtime.explain(
        Focus(
            topic="training",
            sport="running",
            start=RETURN,
            previous=PAST - 20 * DAY,
            end=RETURN + 20 * DAY,
            lanes=["performance", "time", "sleep"],
            event="Return to running",
        )
    )
    assert "32 s/km" in summary(r) and "8 s/km" not in summary(r)
    assert "näher" not in summary(r)


@pytest.mark.parametrize(
    "question,topic",
    [
        (
            "Wie viel langsamer laufe ich nach 90 Minuten Radfahren bei 80% FTP?",
            "bricks",
        ),
        ("Wie hat sich meine Laufpace verändert?", "performance"),
        ("Was war vor meinen stärksten Läufen am Montag?", "before"),
        ("Wie war mein Schlaf in den letzten vier Wochen?", "recovery"),
        ("Wie hat sich meine Trainingszeit verändert?", "training"),
    ],
)
def test_german_routing_and_readable_offline_answers(question, topic):
    runtime.save(runtime.Preferences(enabled=False, language="en"))
    r = chat.ask(chat.Message(question=question))
    assert r["answer"]["language"] == "de" and r["focus"]["topic"] == topic
    assert len(summary(r)) > 50
    if topic == "bricks":
        assert "75–85% FTP" in summary(r) and "mindestens drei" in summary(r)
    if topic == "recovery":
        assert "Schlaf" in summary(r) and "HRV" not in summary(r)
        assert (
            date.fromisoformat(r["focus"]["end"])
            - date.fromisoformat(r["focus"]["start"])
            == 27 * DAY
        )


def test_german_sleep_question_overrides_wrong_model_overview(monkeypatch):
    plan = chat.fallback("my training", None).model_dump()
    monkeypatch.setattr(runtime, "generate", lambda *a: plan)
    r = chat.ask(chat.Message(question="Wie war mein Schlaf?"))
    assert r["focus"]["topic"] == "recovery" and "Schlaf" in summary(r)


def test_sparse_bricks_and_insight_never_infer_a_cause():
    row = fact(
        "Pace",
        "",
        "#bricks",
        level="insufficient",
        kind="brick",
        metric="Steady pace",
        count=2,
    )
    s = render(row, {}, True, True)
    assert "2 Tage" in s and "drei" in s and "langsamer" not in s
    row = fact(
        "association",
        "",
        "#insights",
        level="exploratory",
        kind="insight",
        query={"x": "sleep", "y": "runEff", "window": "", "lag": 0},
        xName="Sleep",
        yName="Run",
        n=42,
        effect=-3.24,
        yUnit="s/km",
    )
    s = render(row, {}, True, True)
    assert "3,24 s/km schneller" in s and "keine Ursache" in s


def test_archive_settings_and_chart_fallback():
    example()
    runtime.save(runtime.Preferences(enabled=False, language="en"))
    result = weekly.build(weekly.completed(END))
    assert (
        result["answer"]["language"] == "en"
        and result["answer"]
        == weekly.archive(weekly.completed(END))["report"]["answer"]
    )
    chart = runtime.explain(Focus(topic="chart", end=END, lanes=["sleep"]))
    assert "7 h" in summary(chart) and "resting" not in summary(chart)
    assert language("What about Wednesdays?") == "en"
    assert "last four weeks" in cues("die letzten vier Wochen")
    assert (
        evidence(Focus(topic="recovery", end=END))["facts"][0]["reading"]["kind"]
        == "recovery"
    )


def test_analyst_distinguishes_small_changes_from_exact_equality():
    row = fact(
        "Matched pace",
        "",
        "#timeline",
        kind="effort",
        phase="comparison",
        sport="running",
        unit="pace",
        metric="pace",
        previous=300,
        current=299.98,
        before=5,
        after=4,
    )
    text = render(row, {}, False, True)
    assert "<0.1 s/km faster" in text and "both round to 5:00/km" in text
    assert "5 earlier and 4 recent" in text
    row["reading"]["current"] = 300
    assert "unchanged" in render(row, {}, False, True)
