import json

import pytest

from garmin_lab.insights.features import LOWER
from garmin_lab.strength_focus import strength_focus


def workout(*names):
    return json.dumps([{"name": name, "sets": [{"reps": 8}]} for name in names])


@pytest.mark.parametrize(
    "exercise",
    [
        "Barbell bench press",
        "OVERHEAD_PRESS",
        "Pull-up",
        "Push ups",
        "Dumbbell row",
        "Wide grip lat pulldown",
        "Biceps curl",
        "Triceps extension",
        "Dips",
        "Bankdrücken",
        "Klimmzüge",
        "Kurzhantelrudern",
        "Oberkörper",
    ],
)
def test_upper_exercises(exercise):
    assert strength_focus(workout(exercise)) == "upper"


def test_lower_movements_and_variants():
    for name in LOWER | {
        "Air Squats",
        "Clamshells",
        "Hip raises",
        "Seated hamstring curls",
        "Wadenheben",
        "Unterkörper",
        "Beinpresse",
    }:
        assert strength_focus(workout(name)) == "lower", name


def test_only_working_sets_with_recognized_movements_contribute():
    exercises = [
        {"name": "Kniebeuge", "sets": [{"reps": 5, "warmup": True}]},
        {"name": "Plank", "notes": "Squat", "sets": [{"reps": 1}]},
        {"name": "Hyperextension", "sets": [{"reps": 12}]},
    ]
    assert strength_focus(json.dumps(exercises)) == "unknown"
    exercises.append({"name": "Cable row", "sets": [{"reps": 8}]})
    assert strength_focus(json.dumps(exercises)) == "upper"
    exercises[0]["sets"].append({"reps": 10})
    assert strength_focus(json.dumps(exercises)) == "mixed"


def test_full_body_and_unclear_workouts():
    assert strength_focus(workout("Ganzkörpertraining")) == "mixed"
    assert strength_focus(workout("Full-body")) == "mixed"
    assert strength_focus(workout("Leg raises", "Lower back")) == "unknown"
    assert strength_focus(None) == strength_focus("[]") == "unknown"
