"""Translate a question into allowlisted read-only operations, then explain the returned facts."""

import calendar
import re
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field, ValidationError

from ..insights.catalog import Query
from ..moments import DAY
from ..planning import Input
from . import runtime
from .evidence import Focus, Sport, evidence
from .language import EN_DAYS as DAYS
from .language import cues, language
from .weekly import completed

router = APIRouter(prefix="/api/analyst")


class Message(Input):
    question: str = Field(min_length=1, max_length=600)
    follow: Focus | None = None
    history: list[str] = Field(default_factory=list, max_length=4)
    start: date | None = None
    end: date | None = None
    sport: Sport | None = None


class Plan(Input):
    task: Literal[
        "overview",
        "performance",
        "training",
        "return",
        "before",
        "recovery",
        "bricks",
        "goals",
        "symptoms",
        "insight",
        "sessions",
        "ftp",
        "repeat",
        "unsupported",
    ]
    sport: Sport
    period: Literal["default", "same", "week", "month", "quarter", "year", "custom"]
    start: str = Field(max_length=10)
    end: str = Field(max_length=10)
    previous: str = Field(max_length=10)
    relationship: Literal[
        "",
        "strength_run",
        "strength_ride",
        "load_ride",
        "sleep_lift",
        "hrv_swim",
        "time_hrv",
        "sleep_run",
        "sleep_ride",
        "sleep_swim",
        "time_fatigue",
    ]


ROUTE = """You are a sports data classifier. Choose ONE task. These are valid questions about recorded training. Do not answer the question yourself.
JSON fields:
task: overview (general), performance (matched pace/power progress), training (training mix, volume), return (coming back from break), before (sessions before workouts or weekdays), recovery, bricks, goals, symptoms, insight (test a relationship), sessions, ftp, repeat (same chart), unsupported (unrelated).
sport: running, cycling, swimming, strength or empty string.
period: default unless the user requests a duration. week for last week, month for 4 weeks, quarter for 12 weeks, year for 52 weeks, same for a follow-up, custom for explicit calendar dates.
start, end, previous: empty strings except custom yyyy-mm-dd dates. previous means the starting date of a prior equal-length period.
relationship: empty string except explicit associations, choose from strength_run, strength_ride, sleep_lift, sleep_run, sleep_ride, sleep_swim, load_ride, time_hrv, time_fatigue, hrv_swim.
Examples:
Coming back to jogging -> {"task":"return","sport":"running","period":"default","start":"","end":"","previous":"","relationship":""}
My swims after poor sleep -> {"task":"insight","sport":"swimming","period":"default","start":"","end":"","previous":"","relationship":"sleep_swim"}
Compare with Mondays -> {"task":"before","sport":"","period":"same","start":"","end":"","previous":"","relationship":""}
Runs after biking -> {"task":"bricks","sport":"running","period":"default","start":"","end":"","previous":"","relationship":""}
Only classify the user's question. Return JSON."""

RELATIONS = {
    "strength_run": Query(x="priorLower", y="runEff", window="24-48"),
    "strength_ride": Query(x="priorStrength", y="ride", window="0-24"),
    "load_ride": Query(x="load7", y="ride"),
    "sleep_lift": Query(x="sleep", y="lift"),
    "hrv_swim": Query(x="hrv", y="swim"),
    "time_hrv": Query(x="minutes", y="hrv", lag=1),
    "time_fatigue": Query(x="minutes", y="fatigue", lag=1),
    "sleep_run": Query(x="sleep", y="runEff"),
    "sleep_ride": Query(x="sleep", y="rideEff"),
    "sleep_swim": Query(x="sleep", y="swim"),
}


def fallback(question, follow):
    s = cues(question)
    sport = next(
        (
            k
            for k, p in [
                ("running", "run"),
                ("cycling", "cycl|ride|bik"),
                ("swimming", "swim"),
                ("strength", "strength|lift"),
            ]
            if re.search(p, s)
        ),
        "",
    )
    task = next(
        (
            k
            for k, p in [
                (
                    "bricks",
                    r"brick|off the bike|run.*after.*(?:cycl|ride|bik)|after.*cycl.*run",
                ),
                ("return", "return|break|resum"),
                ("goals", r"priorit|\bgoals?\b"),
                ("symptoms", "symptom|discomfort"),
                ("ftp", "ftp"),
                ("before", "preced|before|strongest|best sessions?|" + "|".join(DAYS)),
                ("insight", "relationship|pattern|associat"),
                ("recovery", "sleep|recovery|hrv|resting"),
                ("training", "volume|distribution|time|hours"),
                ("sessions", "sessions|workouts"),
                ("performance", "pace|improv|progress|power"),
                (
                    "overview",
                    "training|overview|overlook"
                    if follow
                    else "training|overview|overlook|week",
                ),
            ]
            if re.search(p, s)
        ),
        "performance" if sport else "repeat" if follow else "unsupported",
    )
    relationship = ""
    if (
        ("strength" in s or "lift" in s)
        and sport in ("running", "cycling")
        and task != "bricks"
    ):
        task = "insight"
        relationship = "strength_run" if sport == "running" else "strength_ride"
    if "sleep" in s and sport and task == "recovery":
        task = "insight"
        relationship = {
            "running": "sleep_run",
            "swimming": "sleep_swim",
            "cycling": "sleep_ride",
            "strength": "sleep_lift",
        }[sport]
    if (
        follow
        and follow.topic in ("before", "sessions")
        and any(d in s for d in DAYS)
        and not sport
    ):
        task, sport, relationship = follow.topic, follow.sport, ""
    period = "week" if "last week" in s else "same" if follow else "default"
    return Plan(
        task=task,
        sport=sport,
        period=period,
        start="",
        end="",
        previous="",
        relationship=relationship,
    )


def route(message, prefs):
    if any(len(s) > 600 for s in message.history):
        raise HTTPException(422, "Keep each question under 600 characters.")
    if prefs.enabled:
        try:
            last = message.follow
            context = (
                {k: getattr(last, k) for k in ("topic", "sport", "weekday")}
                if last
                else {}
            )
            data = {
                "today": str(date.today()),
                "question": message.question,
                "prior": message.history[-2:],
                "selection": context,
            }
            plan = Plan.model_validate(
                runtime.generate(prefs, ROUTE, data, Plan.model_json_schema(), 180)
            )
            if plan.task == "overview" and re.search(
                r"\b(?:sleep|hrv|resting|recovery)\b", cues(message.question)
            ):
                plan.task = "recovery"
            known = fallback(message.question, last)
            if known.task in ("return", "bricks") and plan.task != known.task:
                plan.task = known.task
                plan.sport = known.sport or plan.sport
            elif plan.task == "unsupported" and known.task not in (
                "unsupported",
                "repeat",
            ):
                return known, True
            return plan, False
        except (runtime.Unavailable, ValidationError):
            pass
    return fallback(message.question, message.follow), True


def calendar_range(text, today):
    """Anchor month names and relative ranges to the real last completed date."""
    yesterday = today - DAY
    dates = re.findall(r"\b\d{4}-\d{2}-\d{2}\b", text)
    if len(dates) == 2:
        return tuple(date.fromisoformat(d) for d in dates)
    if m := re.search(
        r"\b(?:last|past|previous) (\d{1,3}|two|four|eight|twelve) (weeks?|days?)\b",
        text,
    ):
        words = {"two": 2, "four": 4, "eight": 8, "twelve": 12}
        days = int(words.get(m[1], m[1])) * (7 if m[2].startswith("week") else 1)
        return yesterday - (days - 1) * DAY, yesterday
    if "last week" in text:
        last = completed(today)
        return last - 6 * DAY, last
    if "last month" in text:
        last = today.replace(day=1) - DAY
        return last.replace(day=1), last
    months = []
    for i, name in enumerate(calendar.month_name):
        if not i:
            continue
        if m := re.search(r"\b" + name.lower() + r"\b(?:\s+(\d{4}))?", text):
            if (
                name == "May"
                and not m[1]
                and not re.search(r"\b(in|since|from|during|to|vs|and) may\b", text)
            ):
                continue
            y = int(m[1]) if m[1] else yesterday.year - int(i > yesterday.month)
            months.append(date(y, i, 1))
    if len(months) == 1 and not re.search(
        r"\b\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}\b", text
    ):
        first = months[0]
        last = first.replace(day=calendar.monthrange(first.year, first.month)[1])
        return first, yesterday if "since" in text else min(last, yesterday)
    return None


def resolve(message, plan):
    text = cues(message.question)
    prev = message.follow
    task = plan.task
    add_context = (
        prev
        and prev.topic == "before"
        and re.search(
            r"\b(include|add|including)\b.*\b(strength|lifting|sleep)\b", text
        )
    )
    if add_context:
        task = "before"
    if task == "unsupported" or task == "repeat" and not prev:
        return None
    if task == "repeat":
        task = prev.topic
    follow = prev is not None and plan.period in ("same", "default")
    sport = plan.sport
    if prev and (add_context or (not sport and (follow or task == prev.topic))):
        sport = prev.sport
    if message.sport is not None:
        sport = message.sport
    end = date.today() - DAY
    length = {"week": 7, "month": 28, "quarter": 84, "year": 364}.get(
        plan.period,
        364
        if task in ("insight", "symptoms", "bricks", "return", "before", "ftp")
        else 28,
    )
    if plan.period == "week":
        end = completed(date.today())
    start = end - (length - 1) * DAY
    previous = None
    if follow:
        start, end, previous = prev.start, prev.end, prev.previous
    requested = calendar_range(text, date.today())
    if requested:
        start, end = requested
        previous = None
    elif plan.period == "custom" and (
        re.search(r"\d|this year|this month|dieses jahr|diesen monat", text)
        or any(m.lower() in text.split() for m in calendar.month_name[1:])
    ):
        if plan.end:
            end = date.fromisoformat(plan.end)
        start = (
            date.fromisoformat(plan.start) if plan.start else end - (length - 1) * DAY
        )
        if plan.previous:
            previous = date.fromisoformat(plan.previous)
    if message.start or message.end:
        end = message.end or end
        start = message.start or (end - (length - 1) * DAY if message.end else start)
        previous = None
    if task in ("insight", "symptoms") and end == date.today():
        end -= DAY
    params = {}
    if prev and task == prev.topic and sport == prev.sport:
        params = prev.model_dump(exclude={"topic", "sport", "start", "end", "previous"})
        if (start, end) != (prev.start, prev.end):
            params.pop("event", None)
    if task == "before" and prev and prev.sport == sport and prev.benchmark:
        params["benchmark"] = prev.benchmark
    if task == "insight" and plan.relationship:
        params.update(query=RELATIONS[plan.relationship], automatic=False)
    if task == "bricks":
        f = prev.filters.model_dump() if prev and prev.topic == "bricks" else {}
        if prev and (start, end) != (prev.start, prev.end):
            f["run"] = ""
        for field, pattern, tolerance in [
            ("intensity", r"(\d{1,3})\s*%", 5),
            ("duration", r"(\d{1,3})\s*min", 15),
        ]:
            if m := re.search(pattern, text):
                v = int(m[1])
                f[field] = [max(0, v - tolerance), v + tolerance]
                f["run"] = ""
        params["filters"] = f
    if task in ("before", "sessions"):
        weekdays = [i for i, d in enumerate(DAYS) if d in text]
        if weekdays:
            params["weekday"] = weekdays[0]
    return Focus(
        topic=task, sport=sport, start=start, end=end, previous=previous, **params
    )


@router.post("/ask")
def ask(message: Message):
    prefs = runtime.preferences()
    lang = language(
        message.question,
        language(message.history[-1], prefs.language)
        if message.history
        else prefs.language,
    )
    plan, offline = route(message, prefs)
    try:
        focus = resolve(message, plan)
    except (ValueError, OverflowError) as exc:
        raise HTTPException(
            422,
            "Der Zeitraum ist ungültig. Bitte passe die Datumsfilter an."
            if lang == "de"
            else "I could not match the requested dates. Choose a valid range in the date filters.",
        ) from exc
    if not focus:
        return {
            "clarify": "Ich kann Training, Erholung, Beschwerden und Leistung vergleichen. Welche Sportart oder welchen Zeitraum meinst du?"
            if lang == "de"
            else "I can compare recorded training, recovery, symptoms and performance. Try asking about a sport, a return from a break or what preceded a session."
        }
    report = evidence(focus)
    # A follow-up can add a second weekday while preserving the original comparison.
    text = cues(message.question)
    days = [i for i, d in enumerate(DAYS) if d in text]
    if focus.topic in ("before", "sessions") and focus.weekday is not None:
        if (
            message.follow
            and message.follow.topic == focus.topic
            and message.follow.sport == focus.sport
            and message.follow.weekday is not None
            and days
            and message.follow.weekday not in days
        ):
            days.append(message.follow.weekday)
        groups = [report["facts"]]
        for day in days[1:]:
            groups.append(evidence(focus.model_copy(update={"weekday": day}))["facts"])
        # Show a summary for each weekday before the supporting sessions.
        for day, group in zip(days or [focus.weekday], groups):
            for row in group:
                row["title"] = DAYS[day].title() + " · " + row["title"]
                row["reading"]["weekday"] = day
        report["facts"] = [g[0] for g in groups] + [r for g in groups for r in g[1:]]
        for i, row in enumerate(report["facts"]):
            row["id"] = f"F{i + 1}"
    result = runtime.interpret(report, message.question, prefs, lang=lang)
    if offline and prefs.enabled:
        result["notice"] = (
            "Frage anhand von Stichwörtern zugeordnet. "
            if lang == "de"
            else "Used keyword matching for this question. "
        ) + result["notice"]
    return result
