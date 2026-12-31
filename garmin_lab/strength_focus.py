"""Classify the movements in a locally logged or corrected strength workout."""

import json
import re
from typing import Literal

from .insights.features import LOWER
from .strength import exercise_key, working_sets

# Recognize the Insights exercise names inside variants such as "single leg press".
# These broader display rules do not change the exact matches used for Insights.
LOWER_BODY = re.compile(
    r"\b(?:"
    + "|".join(re.escape(name) for name in sorted(LOWER))
    + r"|hamstring curl|hip raise|glute bridge|clam ?shell|step up|rdl|tib\w+ raise|hip shift)(?:s|es)?\b"
    r"|\b(?:lower ?body|leg day|unterkoerper(?:training)?|beine|beintraining|"
    r"kniebeugen?|kreuzheben|ausfallschritte?|beinpresse|beinstrecker|beinbeuger|"
    r"wadenheben|hueftheben)\b|^(?:lower|uk)$"
)
UPPER_BODY = re.compile(
    r"\b(?:(?:bench|chest|overhead|shoulder|military|arnold) press(?:es)?|"
    r"(?:push|pull|chin) ?ups?|dips?|rows?|(?:lat )?pull ?downs?|face pulls?|"
    r"lateral raises?|chest fl(?:y|ies)|biceps?|triceps?|hammer curls?|butterfly|scott (?:bank )?curls?|"
    r"(?:dumbbell|barbell|preacher|cable) curls?|upper ?body|"
    r"oberkoerper(?:training)?|bankdruecken|schulterdruecken|klimm(?:zug|zuege)|"
    r"liegestuetze?|latzug|(?:kurzhantel|langhantel|kabel)?rudern|seitheben|"
    r"bizeps\w*|trizeps\w*)\b|^(?:upper|ok|curls?)$"
)
FULL_BODY = re.compile(r"\b(?:full ?body|ganzkoerper(?:training)?)\b")


Focus = Literal["upper", "lower", "mixed", "unknown"]


def exercise_focus(exercise: str) -> Focus:
    name = (
        exercise_key(re.sub(r"[\W_]+", " ", exercise))
        .replace("ö", "oe")
        .replace("ü", "ue")
    )
    upper = UPPER_BODY.search(name)
    lower = LOWER_BODY.search(name)
    if (upper and lower) or FULL_BODY.search(name):
        return "mixed"
    if upper:
        return "upper"
    if lower:
        return "lower"
    return "unknown"


def strength_focus(local: str | None) -> Focus:
    """Use only the saved exercise names from working sets, never titles or notes."""
    if not local:
        return "unknown"
    focuses = {
        exercise_focus(item["exercise"]) for item in working_sets(json.loads(local))
    }
    focuses.discard("unknown")
    if len(focuses) > 1:
        return "mixed"
    return next(iter(focuses), "unknown")
