"""Descriptive comparisons use the existing snapshot, independently of model fits."""

from math import isfinite

from ..review import RECOVERY, paired_recovery
from ..trends import daily_trend
from .catalog import DAILY, PERFORMANCE, TRAINING, measures
from .features import match, recorded, timed_minutes


def observations(snap, order):
    dates = list(snap.dates())
    split = str(snap.split)
    items = []
    _, outcomes = measures(snap)

    def compare(key, measure, topic, readings, condition=""):
        rows = [
            {"day": str(day), "id": str(day), "value": value}
            for day, value in readings
            if value is not None and isfinite(value)
        ]
        # These are observed daily values, never estimates of unrecorded dates.
        trend = daily_trend(
            rows,
            "observation",
            "swim" if key.startswith("swim") else measure.unit,
            split,
        )
        append(key, measure, topic, trend, condition)

    def append(key, measure, topic, trend, condition=""):
        if trend["delta"] is None:
            return
        if key == "sleep":
            for k in ("previous", "current", "delta"):
                trend[k] /= 3600
            for k in ("earlierRange", "recentRange"):
                trend[k] = [v / 3600 for v in trend[k]]
        items.append(
            {
                "key": key,
                "name": measure.name,
                "topic": topic,
                "unit": measure.unit,
                "source": measure.source,
                "match": condition,
                **{
                    k: trend[k]
                    for k in (
                        "before",
                        "after",
                        "previous",
                        "current",
                        "delta",
                        "window",
                        "earlierRange",
                        "recentRange",
                    )
                },
            }
        )

    stamps = [str(d) for d in dates]
    half = (snap.split - snap.start).days
    recovery = paired_recovery(
        stamps[:half],
        stamps[half:],
        {str(d): snap.daily.get(d, {}) for d in dates},
        ranges=True,
    )
    for key in (*DAILY, *sorted(snap.symptoms)):
        if key in RECOVERY:
            trend = recovery[key]
            trend["before"] = trend["after"] = trend["pairs"]
            append(key, outcomes[key], "recovery", trend)
            continue
        compare(
            key,
            outcomes[key],
            "symptoms" if key in snap.symptoms else "recovery",
            ((d, recorded(snap, d, key)) for d in dates),
        )
    for key, measure in PERFORMANCE.items():
        condition, targets = match(snap, key)
        if condition:
            compare(
                key,
                measure,
                measure.sport,
                ((day, v) for day, (_, v) in targets.items()),
                condition,
            )
    compare(
        "minutes",
        TRAINING["minutes"],
        "volume",
        ((d, timed_minutes(snap.sessions.get(d, []))) for d in dates),
    )

    def rank(row):
        return (
            row["delta"] == 0,
            (*order, "volume").index(row["topic"]),
            -min(row["before"], row["after"]),
            row["key"],
        )

    return sorted(items, key=rank)
