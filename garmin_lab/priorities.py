"""One ordered list of training goals shared by the dashboard and Insights."""

from datetime import date

from . import db
from .comparison import selected_sessions, strength_efforts

DEFAULT_GOALS = [
    "Reduce existing symptoms and return to injury-free training",
    "Improve strength and build muscle",
    "Improve swimming performance",
    "Improve cycling and running performance",
    "Return to football",
]
TOPICS = {
    "symptoms": "Symptoms",
    "recovery": "Training tolerance & recovery",
    "strength": "Strength",
    "swimming": "Swimming",
    "cycling": "Cycling",
    "running": "Running",
    "football": "Football",
}
COMBINED = {"health": ("symptoms", "recovery"), "endurance": ("cycling", "running")}
FOCUS = {
    "health": "Symptoms & recovery",
    **TOPICS,
    "endurance": "Cycling & running",
    "general": "Other",
}


def default_focus(goal):
    text = goal.casefold()

    def mentions(*terms):
        return any(term in text for term in terms)

    if mentions(
        "health", "symptom", "injur", "pain", "gesund", "verletz", "schmerz", "rehab"
    ):
        return "health"
    if mentions("football", "soccer", "fussball"):
        return "football"
    if mentions("tolerance", "recover", "sleep", "erhol", "schlaf", "regeneration"):
        return "recovery"
    if mentions("strength", "muscle", "kraft", "muskel"):
        return "strength"
    if mentions("swim", "schwimm", "kraul"):
        return "swimming"
    cycling = (
        mentions("cycl", "bike", "radfahr", "rennrad", "radsport", "ftp")
        or "rad" in text.split()
    )
    running = (
        mentions("running", "lauf", "läuf", "marathon", "jogg") or "run" in text.split()
    )
    if cycling and running:
        return "endurance"
    if cycling:
        return "cycling"
    if running:
        return "running"
    if mentions("endurance", "ausdauer"):
        return "endurance"
    return "general"


def goals(conn):
    return db.get(conn, "recovery_goals", DEFAULT_GOALS)


def measures(conn):
    return db.get(
        conn, "goal_measures", {"swimDistance": 1000, "strengthExercise": None}
    )


def exercises(conn):
    return sorted(
        {
            name
            for session in selected_sessions(conn, "strength", date.min, date.today())
            for name, *_ in strength_efforts(session, efficiency=True)
            if name
        }
    )


def resolve(names, overrides):
    return {name: overrides.get(name, default_focus(name)) for name in names}


def topic_order(focus):
    ordered = [
        t for key in focus.values() for t in COMBINED.get(key, (key,)) if t in TOPICS
    ]
    return list(dict.fromkeys([*ordered, *TOPICS]))


def current(conn):
    overrides = db.get(conn, "insight_settings", {}).get("focus", {})
    return [
        {"goal": name, "area": area}
        for name, area in resolve(goals(conn), overrides).items()
    ]


def migrate_profile(conn):
    """Promote the legacy season text once, keeping the spelling of an existing match."""
    profile = db.get(conn, "profile", {})
    if not {"name", "focus"}.intersection(profile):
        return
    profile.pop("name", None)
    focus = profile.pop("focus", "").strip()
    if focus:
        existing = list(goals(conn))
        for i, name in enumerate(existing):
            if name.casefold() == focus.casefold():
                focus = existing.pop(i)
                break
        db.put(conn, "recovery_goals", [focus, *existing])
    db.put(conn, "profile", profile)
