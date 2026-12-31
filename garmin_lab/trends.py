"""One definition of a comparable day, period change and numeric status."""

from collections import defaultdict
from datetime import timedelta
from statistics import median, quantiles

from .review import median_change

CHANGE = 3  # percent between matched medians. A display rule, not a clinical one.
PAUSE = 28  # days since the last session


def category(metric):
    if metric in ("pace", "power", "load", "bodyweight", "estimated"):
        return "performance"
    if metric in ("restRatio", "fade"):
        return "endurance"
    if metric in ("endurance", "efficiency"):
        return metric
    return "volume"


def interpretation(metric, unit, change):
    delta = change["delta"]
    if delta is None:
        status = "insufficient"
    elif delta == 0:
        status = "unchanged"
    else:
        status = "increased" if delta > 0 else "decreased"
    return {"category": category(metric), "status": status}


def daily_trend(rows, metric, unit, split, *, separated=False):
    """Keep raw efforts in the caller, weight each matching date once here."""
    dates = defaultdict(list)
    for row in rows:
        dates[row["day"]].append(row)
    window = 5 if unit == "swim" or metric == "fade" else 3
    series, values = [], []
    n = sum(day < split for day in dates) if split else len(dates)
    for day, points in sorted(dates.items()):
        sample = [p["value"] for p in points]
        if metric == "endurance":
            value = max(sample)
            points = [p for p in points if p["value"] == value]
        elif metric in ("sets", "reps", "volume"):
            value = sum(sample)
        else:
            value = median(sample)
        values.append(value)
        # A rolling line must not borrow observations across an omitted season.
        first = n if separated and len(values) > n else 0
        series.append(
            {
                "day": day,
                "value": value,
                "rolling": median(values[-window:])
                if len(values) - first >= window
                else None,
                "ids": sorted({p["id"] for p in points}),
            }
        )
    change = median_change(values, n, window)
    result = {
        "metric": metric,
        "unit": unit,
        "series": series,
        "window": window,
        "before": n,
        "after": len(values) - n,
        **change,
        **interpretation(metric, unit, change),
    }
    for field, sample in (("earlierRange", values[:n]), ("recentRange", values[n:])):
        if len(sample) >= window:
            result[field] = quantiles(sample, method="inclusive")[::2]
    if unit == "swim" and "recentRange" in result:
        result["paceRange"] = result["recentRange"]
    return result


def paused(last, today):
    return last < str(today - timedelta(days=PAUSE - 1))


def performance(group):
    """A change must exceed 3% and leave the middle half of the earlier days."""
    if not group or group["delta"] is None:
        return "open"
    low, high = group["earlierRange"]
    if abs(group["percent"] or 0) < CHANGE or low <= group["current"] <= high:
        return "steady"
    lower_is_better = group["unit"] in ("pace", "swim")
    return "improving" if (group["delta"] < 0) == lower_is_better else "lower"


def representative(groups, *, include_sparse=False):
    """Prefer a covered benchmark. Never substitute volume or longest distance."""
    candidates = [
        g for g in groups if category(g["metric"]) in ("performance", "efficiency")
    ]

    def rank(g):
        preferred = (
            g["metric"] == "pace"
            if g["unit"] == "swim"
            else g["metric"] in ("load", "efficiency")
        )
        return g["delta"] is not None, bool(g["after"]), preferred

    return max(
        (g for g in candidates if include_sparse or g["delta"] is not None),
        key=rank,
        default=None,
    )


def coverage(group):
    """Rank evidence and recency only, never the direction or size of the change."""
    return (
        group["delta"] is not None,
        bool(group["after"]),
        min(group["before"], group["after"]),
        len(group["series"]),
        group["series"][-1]["day"],
    )
