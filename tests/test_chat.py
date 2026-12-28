from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from garmin_lab import priorities, usefulness
from garmin_lab.analyst import chat, runtime
from garmin_lab.analyst.evidence import Focus, previous_days
from garmin_lab.api import app

client = TestClient(app, base_url="http://127.0.0.1", headers={"X-Lab": "1"})


@pytest.mark.parametrize(
    "text,first,last",
    [
        ("in October", "2026-10-01", "2026-10-31"),
        ("since October 2025", "2025-10-01", "2026-12-21"),
        ("last week", "2026-12-14", "2026-12-20"),
        ("last month", "2026-11-01", "2026-11-30"),
        ("last 12 weeks", "2026-09-29", "2026-12-21"),
        ("the last four weeks", "2026-11-24", "2026-12-21"),
        ("2025-02-01 to 2025-03-01", "2025-02-01", "2025-03-01"),
    ],
)
def test_relative_dates_use_local_clock(text, first, last):
    dates = chat.calendar_range(text.lower(), date(2026, 12, 22))
    assert tuple(map(str, dates)) == (first, last)


def test_wrong_model_year_cannot_replace_named_month_or_manual_range():
    q = chat.Message(question="What happened in October?")
    plan = chat.fallback("training", None).model_copy(
        update={"period": "custom", "start": "2001-10-01", "end": "2001-10-31"}
    )
    assert chat.resolve(q, plan).start.year >= date.today().year - 1
    manual = chat.Message(
        question=q.question, start=date(2023, 1, 1), end=date(2023, 1, 31)
    )
    assert chat.resolve(manual, plan).start == manual.start


def test_weekday_followups_keep_selected_period_and_target():
    runtime.save(runtime.Preferences(enabled=False))
    end = date.today() - timedelta(days=2)
    prev = Focus(topic="before", sport="running", weekday=6, end=end)
    response = client.post(
        "/api/analyst/ask",
        json={
            "question": "Include strength and compare with Thursdays",
            "follow": prev.model_dump(mode="json"),
        },
    )
    assert response.status_code == 200
    q = response.json()["focus"]
    assert q["topic"] == "before" and q["sport"] == "running"
    assert q["end"] == str(end) and q["weekday"] == 3
    assert len({f["id"] for f in response.json()["facts"]}) == 2
    assert [f["title"].split(" · ")[0] for f in response.json()["facts"]] == [
        "Thursday",
        "Sunday",
    ]


def test_chat_does_not_accept_model_issued_commands_and_never_uses_prompt_data_as_results(
    monkeypatch,
):
    def generate(*args):
        return {"sql": "drop table days", "facts": ["fake"]}

    monkeypatch.setattr(runtime, "generate", generate)
    r = client.post("/api/analyst/ask", json={"question": "Compare my running pace"})
    assert r.status_code == 200 and "fake" not in r.text and "keyword" in r.text
    for data in (
        {"question": "x", "sql": "select * from meta"},
        {"question": "q" * 601},
        {"question": "?", "follow": {"topic": "execute"}},
    ):
        assert client.post("/api/analyst/ask", json=data).status_code == 422


@pytest.mark.parametrize(
    "question,topic",
    [
        ("What happened before my strongest swims?", "before"),
        ("How is my return to running?", "return"),
        ("How did I run after cycling 90 minutes at 80% FTP?", "bricks"),
        ("How do I run after 90 minutes of cycling at 80% FTP?", "bricks"),
        ("How was sleep last week?", "recovery"),
        ("My training priorities?", "goals"),
        ("Does lifting affect running pace?", "insight"),
        ("How are my rides after poor sleep?", "insight"),
    ],
)
def test_offline_analysis_and_brick_tolerances(question, topic):
    runtime.save(runtime.Preferences(enabled=False))
    answer = chat.ask(chat.Message(question=question))
    assert answer["focus"]["topic"] == topic
    if topic == "bricks":
        assert answer["focus"]["filters"]["intensity"] == [75, 85]
        assert answer["focus"]["filters"]["duration"] == [75, 105]
        assert "75–85% FTP" in answer["facts"][0]["text"]
        assert answer["facts"][0]["level"] == "insufficient"
    if topic == "insight":
        assert answer["facts"][0]["level"] == "insufficient"


def test_invalid_prompt_does_not_invent_response():
    runtime.save(runtime.Preferences(enabled=False))
    assert "clarify" in chat.ask(chat.Message(question="How old is the moon?"))


def test_selected_efforts_count_preceding_days_once_and_do_not_infer_patterns(
    monkeypatch,
):
    group = {"event": "140–<145 bpm", "unit": "pace", "condition": "Level"}
    series = [
        {"day": f"2025-11-0{i}", "value": 300 + i, "ids": [str(i)]} for i in range(2, 8)
    ]
    rows = [
        {"start": "2025-11-01", "sport": "strength", "duration": 1200, "id": i}
        for i in ("a", "b")
    ]
    days = [{"day": p["day"], "sleep": 25200} for p in series]
    facts = list(previous_days(group, series, rows, days, "running", "#timeline"))
    assert len(facts) == 6 and "Strongest 5 of 6" in facts[0]["text"]
    assert "strength 1/5" in facts[0]["text"] and "identical" in facts[0]["text"]
    assert "4/5 previous days" in facts[0]["text"]
    assert "b" in facts[0]["ids"] and "7" not in facts[0]["ids"]
    monkeypatch.setattr(
        runtime, "generate", lambda *a: pytest.fail("No inference from selected dates")
    )
    result = runtime.interpret(
        {
            "facts": [dict(f, id=f"F{i + 1}") for i, f in enumerate(facts)],
            "focus": {"topic": "before"},
        },
        lang="en",
    )
    assert not result["comments"] and "cannot establish" in result["notice"]


def test_missing_sport_comparison_cannot_be_replaced_with_recovery(monkeypatch):
    data = runtime.synthetic()
    data["facts"].reverse()
    data["focus"].update(topic="performance", sport="swimming")
    monkeypatch.setattr(
        runtime, "generate", lambda *a: pytest.fail("Missing primary comparison")
    )
    r = runtime.interpret(data, lang="en")
    assert not r["comments"] and "not enough" in r["notice"]


def test_changing_only_dates_preserves_brick_filters_but_drops_selected_run():
    prev = Focus(topic="bricks", filters={"duration": [80, 100], "run": "abc"})
    message = chat.Message(question="What about last month?", follow=prev)
    result = chat.resolve(message, chat.fallback(message.question, prev))
    assert result.filters.duration == (80, 100) and not result.filters.run


def test_last_week_followup_keeps_the_benchmark_and_sport():
    prev = Focus(
        topic="performance", sport="running", benchmark=("pace", "5 km", "flat", "pace")
    )
    message = chat.Message(question="What about last week?", follow=prev)
    result = chat.resolve(message, chat.fallback(message.question, prev))
    assert result.topic == prev.topic and result.sport == prev.sport
    assert result.benchmark == prev.benchmark
    assert result.end.weekday() == 6 and (result.end - result.start).days == 6


@pytest.mark.parametrize(
    "question,link",
    [
        ("Should I run tomorrow?", "#recovery"),
        ("Soll ich morgen laufen?", "#recovery"),
        ("What is my longest swim?", "#swimming"),
        ("Was ist mein Rekord?", "#performance"),
        ("How many km did I run?", "#running/trends"),
        ("How much did I train this week?", "#overview"),
        ("Wie habe ich heute morgen geschlafen?", "#overview"),
    ],
)
def test_questions_outside_the_comparisons_point_to_a_view(monkeypatch, question, link):
    monkeypatch.setattr(
        runtime, "generate", lambda *a: pytest.fail("Decided without a model")
    )
    answer = chat.ask(chat.Message(question=question))
    assert answer["clarify"] and answer["link"] == link


@pytest.mark.parametrize(
    "question",
    [
        "What happened before my longest runs?",
        "How is my return to running?",
        "How do I run after 90 minutes of cycling at 80% FTP?",
        "Wie habe ich am Morgen trainiert?",
        "How did sleep change in the last four weeks?",
    ],
)
def test_supported_questions_are_not_redirected(question):
    assert chat.elsewhere(question) is None


def test_symptom_and_frequency_questions_do_not_become_performance():
    for text, task in (
        ("Did my calf pain get worse after running?", "symptoms"),
        ("How often did I swim?", "training"),
        ("Wie oft war ich schwimmen?", "training"),
    ):
        assert chat.fallback(text, None).task == task


def test_this_month_and_year_end_on_the_last_completed_day():
    today = date(2026, 12, 22)
    assert chat.calendar_range("this month", today) == (
        date(2026, 12, 1),
        date(2026, 12, 21),
    )
    assert chat.calendar_range("dieses jahr", today)[0] == date(2026, 1, 1)


def test_named_exercise_needs_two_shared_words():
    names = [
        "Leg press",
        "Parallel grip pull up",
        "Weighted leg extensions",
        "Weighted leg extensions unilateral",
    ]
    find = chat.named_exercise
    assert find("Has my leg_press improved?", names) == ["Leg press"]
    assert find("Is my pull up better?", names) == ["Parallel grip pull up"]
    assert find("How are my leg extensions?", names)[0] == "Weighted leg extensions"
    assert not find("Are my legs weighted?", names)
    assert not find("How is my running pace?", names)


def test_named_exercise_never_falls_back_to_another_sport(monkeypatch):
    runtime.save(runtime.Preferences(enabled=False))
    monkeypatch.setattr(priorities, "exercises", lambda conn: ["Leg press"])
    ask = lambda: chat.ask(chat.Message(question="Has my leg press improved?"))
    result = ask()
    assert "Leg press" in result["clarify"] and result["link"] == "#strength"
    group = {
        "metric": "load",
        "event": "Leg press",
        "condition": "12 reps",
        "unit": "kg",
    }
    monkeypatch.setattr(chat, "exercise_benchmark", lambda *a: group)
    focus = ask()["focus"]
    assert focus["sport"] == "strength"
    assert list(focus["benchmark"]) == ["load", "Leg press", "12 reps", "kg"]


def test_suggestions_leave_out_questions_without_evidence(monkeypatch):
    def evidence(focus):
        enough = focus.topic in ("recovery", "before")
        return {"facts": [{"level": "observed" if enough else "insufficient"}]}

    monkeypatch.setattr(chat, "evidence", evidence)
    rows = client.get("/api/analyst/suggestions").json()
    assert {r["label"] for r in rows} == {"Recovery", "Session history"}
    monkeypatch.setattr(
        chat, "evidence", lambda f: {"facts": [{"level": "insufficient"}]}
    )
    assert client.get("/api/analyst/suggestions").json() == []


def test_ask_outcomes_are_counted_without_the_question(monkeypatch):
    runtime.save(runtime.Preferences(enabled=False))
    counted = []
    monkeypatch.setattr(usefulness, "asked", counted.append)
    for text in ("How old is the moon?", "Does lifting affect running pace?"):
        chat.ask(chat.Message(question=text))
    client.post(
        "/api/analyst/ask",
        json={"question": "running pace", "start": "2026-02-01", "end": "2026-01-01"},
    )
    assert counted == ["unmatched", "insufficient", "failed"]
