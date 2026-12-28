"""Explicit measure definitions and the bounded discovery family."""

from collections import Counter
from dataclasses import asdict, dataclass
from typing import Literal

from pydantic import Field

from ..planning import Input


@dataclass(frozen=True)
class Measure:
    name: str
    unit: str
    source: str
    sport: str = ""
    earlier: bool = False
    binary: bool = False


PERFORMANCE = {
    "swim": Measure(
        "Swim pace",
        "s/100 m",
        "Matched FIT sets by distance, stroke, pool and prior rest",
        "swimming",
    ),
    "swimEff": Measure(
        "Swim pace at similar stroke counts",
        "s/100 m",
        "Matched FIT sets including strokes per length",
        "swimming",
    ),
    "ride": Measure(
        "Best cycling power",
        "W",
        "Continuous FIT power at a fixed duration and ride type",
        "cycling",
    ),
    "rideEff": Measure(
        "Steady cycling power",
        "W",
        "Five-minute FIT blocks within a 5 bpm band and ride type",
        "cycling",
    ),
    "run": Measure(
        "Best running time",
        "s",
        "Continuous FIT efforts at a fixed distance, run type and climb band",
        "running",
    ),
    "runEff": Measure(
        "Steady running pace",
        "s/km",
        "Five-minute FIT blocks within a 5 bpm band, near level outdoors",
        "running",
    ),
    "lift": Measure(
        "Heaviest working set",
        "kg",
        "Same exercise and rep count, manual or Garmin",
        "strength",
    ),
    "max": Measure(
        "Estimated 1RM",
        "kg",
        "Same exercise, eligible high-effort sets only",
        "strength",
    ),
}
DAILY = {
    "hrv": Measure("Overnight HRV", "ms", "Garmin overnight average"),
    "sleep": Measure("Sleep duration", "h", "Garmin sleep"),
    "resting": Measure(
        "Resting heart rate", "bpm", "Garmin daily resting heart rate", earlier=True
    ),
    "score": Measure("Sleep quality", "points", "Garmin sleep score"),
    "fatigue": Measure("Fatigue", "points", "Daily check-in, 1–5", earlier=True),
    "wellbeing": Measure("Wellbeing", "points", "Daily check-in, 1–5", earlier=True),
    "weight": Measure(
        "Bodyweight", "kg", "Garmin weight, no body composition inference", earlier=True
    ),
}
TRAINING = {
    "minutes": Measure(
        "Training time", "min", "Total duration on recorded training days", earlier=True
    ),
    "longest": Measure(
        "Longest session",
        "min",
        "Longest timed session of the selected sport",
        earlier=True,
    ),
    "distance": Measure(
        "Training distance", "km", "Total recorded distance for one sport", earlier=True
    ),
    "load": Measure(
        "HR zone load",
        "AU",
        "Zone minutes weighted 1–5, at least 80% HR coverage per session",
        earlier=True,
    ),
    "garminLoad": Measure(
        "Garmin load",
        "AU",
        "Sum of available Garmin load on fully measured training days",
        earlier=True,
    ),
    "rpe": Measure(
        "Session RPE",
        "points",
        "Median of rated journals on that day, 1–10",
        earlier=True,
    ),
    "sets": Measure(
        "Strength sets",
        "sets",
        "Working sets from manual or Garmin sessions",
        "strength",
        True,
    ),
    "volume": Measure(
        "External volume",
        "kg·reps",
        "Fully measured external volume excluding warm-ups and bodyweight",
        "strength",
        True,
    ),
    "mix": Measure(
        "Two sports on one day",
        "",
        "Specified pair compared with the first sport alone",
        earlier=True,
        binary=True,
    ),
}
WINDOWS = {
    "priorStrength": Measure(
        "Strength workout",
        "",
        "A logged strength session in the preceding time window",
        binary=True,
    ),
    "priorLower": Measure(
        "Lower-body strength",
        "",
        "Recorded working sets matching the defined lower-body exercise list",
        binary=True,
    ),
}
EXTRA = {
    "hrvDelta": Measure(
        "HRV above personal baseline",
        "ms",
        "Overnight HRV minus the preceding 14-day mean, minimum seven readings",
    ),
    "load7": Measure(
        "Prior 7-day HR zone load",
        "AU",
        "Seven monitored days ending before the predictor date, all sessions measured",
    ),
    "garmin7": Measure(
        "Prior 7-day Garmin load",
        "AU",
        "Seven monitored days ending before the predictor date, all sessions measured",
    ),
    "streak": Measure(
        "Consecutive training days",
        "days",
        "Recorded training dates through the predictor date, capped at seven",
        earlier=True,
    ),
    "rehab": Measure(
        "Rehab time",
        "min",
        "Total minutes on days with timed interventions",
        earlier=True,
    ),
}
SCOPE = {
    "minutes",
    "distance",
    "longest",
    "load",
    "garminLoad",
    "rpe",
    "mix",
    "load7",
    "garmin7",
}


class Settings(Input):
    minimum: int = Field(default=24, strict=True, ge=16, le=120)
    coverage: int = Field(default=60, strict=True, ge=50, le=100)
    focus: dict[str, str] = Field(default_factory=dict, max_length=31)


class Query(Input):
    x: str = Field(max_length=150)
    y: str = Field(max_length=150)
    sport: str = Field(default="", max_length=100)
    partner: str = Field(default="", max_length=100)
    lag: int = Field(default=0, strict=True, ge=0, le=7)
    window: Literal["", "0-24", "24-48"] = ""
    condition: str = Field(default="", max_length=300)
    tag: str = Field(default="", max_length=40)
    temperature: bool = False


def measures(snap):
    reported = {
        k: Measure(
            v,
            "points",
            "Peak reported level from all observations of this symptom, 0–10",
            earlier=True,
        )
        for k, v in snap.symptoms.items()
    }
    changes = {
        k.replace("symptom:", "change:"): Measure(
            "Change in " + v,
            "points",
            "Peak level minus previous calendar day's peak, both explicitly rated",
        )
        for k, v in snap.symptoms.items()
    }
    exercises = {
        "exercise:" + k: Measure(
            k.capitalize(),
            "",
            "Strength days with this exercise vs other fully identified strength days",
            "strength",
            True,
            True,
        )
        for k in sorted(snap.exercises)
    }
    return {**DAILY, **reported, **TRAINING, **EXTRA, **WINDOWS, **exercises}, {
        **DAILY,
        **reported,
        **changes,
        **PERFORMANCE,
        "rpe": TRAINING["rpe"],
    }


def describe(snap):
    x, y = measures(snap)
    return {
        "predictors": {
            k: {**asdict(v), "scope": k in SCOPE, "window": k in WINDOWS}
            for k, v in x.items()
        },
        "outcomes": {k: asdict(v) for k, v in y.items()},
        "matches": {
            k: sorted(groups, key=lambda g: (-groups[g], g))
            for k, groups in snap.conditions.items()
        },
        "sports": sorted(snap.sports),
        "tags": sorted(snap.tags),
    }


def discovery(snap):
    """Pick repeated conditions by availability only. Never search for the largest effect."""
    candidates = []

    def add(topic, x, y, decision, lag=0, **kwargs):
        candidates.append((topic, Query(x=x, y=y, lag=lag, **kwargs), decision))

    add(
        "swimming",
        "hrv",
        "swim",
        "Whether to move hard swim sets after low overnight HRV",
    )
    add(
        "swimming",
        "load7",
        "swimEff",
        "Whether to match prior training load when comparing swim pace",
    )
    add(
        "strength",
        "sleep",
        "lift",
        "Whether to reschedule heavy sets after a short night",
    )
    add(
        "strength",
        "fatigue",
        "lift",
        "Whether to plan heavy sets around the previous day’s fatigue",
        1,
    )
    add(
        "running",
        "resting",
        "runEff",
        "Whether to match steady runs by the previous day’s resting heart rate",
        1,
    )
    add(
        "cycling",
        "resting",
        "rideEff",
        "Whether to match steady rides by the previous day’s resting heart rate",
        1,
    )
    add(
        "running",
        "fatigue",
        "run",
        "Whether to move a timed run after a high-fatigue day",
        1,
    )
    add(
        "cycling",
        "load7",
        "ride",
        "Whether to schedule power tests after weeks with similar training load",
    )
    add(
        "running",
        "priorLower",
        "runEff",
        "Whether to schedule steady runs 24–48 hours after leg work",
        window="24-48",
    )
    add(
        "cycling",
        "priorStrength",
        "ride",
        "Whether to schedule cycling power tests within a day of strength work",
        window="0-24",
    )
    add(
        "recovery",
        "minutes",
        "hrv",
        "Whether to split long training days across the week",
        1,
    )
    add(
        "recovery",
        "rpe",
        "fatigue",
        "Whether to leave the day after a high-effort session flexible",
        1,
    )
    add(
        "recovery",
        "garmin7",
        "resting",
        "Whether to review weekly Garmin load when resting heart rate changes",
    )
    add(
        "recovery",
        "mix",
        "hrv",
        "Whether to schedule cycling and strength on separate days",
        1,
        sport="cycling",
        partner="strength",
    )
    add(
        "recovery",
        "mix",
        "fatigue",
        "Whether to schedule running and swimming on separate days",
        1,
        sport="running",
        partner="swimming",
    )
    for sport in sorted(snap.sports):
        if "soccer" in sport or "football" in sport:
            add(
                "football",
                "minutes",
                "fatigue",
                "Whether to account for time played when planning the day after football",
                1,
                sport=sport,
            )
            break
    counts = Counter(
        k
        for d, row in snap.daily.items()
        if d >= snap.start
        for k in row
        if k in snap.symptoms
    )
    common = sorted(counts, key=lambda k: (-counts[k], k))
    calf = next((k for k in common if "calf" in snap.symptoms[k].casefold()), None)
    for key in list(dict.fromkeys(([calf] if calf else []) + common))[:3]:
        change = key.replace("symptom:", "change:")
        add(
            "symptoms",
            "longest",
            key,
            "Whether to discuss ride duration with a physio",
            1,
            sport="cycling",
        )
        add(
            "symptoms",
            "distance",
            change,
            "Whether to discuss running distance with a physio",
            1,
            sport="running",
        )
        add(
            "symptoms",
            "streak",
            key,
            "Whether to discuss consecutive training days with a physio",
            1,
        )
        add(
            "symptoms",
            "sleep",
            key,
            "Whether to mention sleep duration to a physio",
        )
        add(
            "symptoms",
            "rehab",
            key,
            "Whether to review time spent on rehab with a physio",
            1,
        )
        if snap.exercises:
            exercise = min(snap.exercises, key=lambda k: (-snap.exercises[k], k))
            add(
                "symptoms",
                "exercise:" + exercise,
                change,
                "Whether to discuss this exercise with a physio",
                1,
            )
    return candidates
