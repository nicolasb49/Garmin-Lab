"""English and German question cues, also available when Ollama is offline."""

import re

WEEKDAYS = (
    "montag",
    "dienstag",
    "mittwoch",
    "donnerstag",
    "freitag",
    "samstag",
    "sonntag",
)
EN_DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")


def language(question, default="de"):
    text = question.lower()
    if re.search(
        r"[äöüß]|\b(wie|was ist|was war|was hat|welch\w*|wieso|warum|kann|bin|habe|hat|zeigt|sind|war|ist|mein\w*|ich|mir|sich|mich|der|die|das|nach|vor|bei|im|mit|zum|und|seit|vergleiche?|bitte|letzte\w*|schneller|langsamer|schlaf\w*|lauf\w*|rad\w*|schwimm\w*|kraft\w*|erholung|ruhepuls|wochen?)\b",
        text,
    ):
        return "de"
    if re.search(
        r"\b(how|what|when|did|can|why|which|my|am|i|compare|before|after|about|with|and|since|last|sleep|run\w*|cycling|swim\w*|recovery|strength|week\w*)\b",
        text,
    ):
        return "en"
    return default


_CUES = {
    r"letzte\w* woche\b": "last week",
    r"letzte\w* monat\b": "last month",
    r"letzte\w*|vergangene\w*": "last",
    r"wochen?": "weeks",
    r"tage[n]?": "days",
    r"seit": "since",
    r"zwei": "two",
    r"vier": "four",
    r"acht": "eight",
    r"zwölf": "twelve",
    r"laufpause": "running break",
    r"(?:verletzungs|trainings|sport)?pause|wiedereinstieg\w*|rückkehr": "break",
    r"(?:koppel|wechsel)\w*": "brick",
    r"laufen|lauf\w*|läuf\w*|gelaufen|jogg\w*": "running",
    r"(?:renn|fahr)?rad\w*|geradelt": "cycling",
    r"schwimm\w*|geschwommen": "swimming",
    r"kraft\w*|beintraining": "strength",
    r"ruhepuls|ruheherzfrequenz": "resting",
    r"schlaf\w*|geschlafen": "sleep",
    r"erholung|regeneration": "recovery",
    r"beschwerden|symptom\w*|schmerz\w*": "symptoms",
    r"ziel\w*|priorität\w*": "goals",
    r"einheiten|trainingseinheiten": "sessions",
    r"umfang|volumen|trainingsumfang|trainingszeit|verteilung": "volume",
    r"stärksten|besten|schnellsten": "strongest",
    r"vor|davor": "before",
    r"entwicklung|leistung|fortschritt\w*|verbessert|schneller|langsamer": "progress",
    r"nach": "after",
    r"zusammenhang|muster": "relationship",
}
_CUES.update({day + "s?": en for day, en in zip(WEEKDAYS, EN_DAYS)})
_CUES.update(
    dict(
        zip(
            [
                "januar",
                "februar",
                "märz",
                "april",
                "mai",
                "juni",
                "juli",
                "august",
                "september",
                "oktober",
                "november",
                "dezember",
            ],
            [
                "january",
                "february",
                "march",
                "april",
                "may",
                "june",
                "july",
                "august",
                "september",
                "october",
                "november",
                "december",
            ],
        )
    )
)
_PATTERNS = [(re.compile(r"\b(?:" + k + r")\b"), v) for k, v in _CUES.items()]


def cues(text):
    """Normalize keywords only for the existing deterministic filters, never for display."""
    text = text.lower()
    for pattern, word in _PATTERNS:
        text = pattern.sub(word, text)
    return text
