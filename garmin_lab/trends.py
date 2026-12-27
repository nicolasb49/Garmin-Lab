"""One definition of a comparable day, period change and display direction."""

from collections import defaultdict
from statistics import median, quantiles

from .review import median_change


def category(metric):
    if metric in ("pace", "power", "load", "bodyweight", "estimated"):
        return "performance"
    if metric in ("restRatio", "fade"):
        return "endurance"
    if metric in ("endurance", "efficiency"):
        return metric
    return "volume"


def interpretation(metric, unit, change):
    """A stable display band is distinct from equality and from missing data."""
    delta, pct = change["delta"], change["percent"]
    kind = category(metric)
    if delta is None:
        status = "insufficient"
    elif delta == 0:
        status = "unchanged"
    else:
        status = "increased" if delta > 0 else "decreased"
    if delta is None:
        direction = "unknown"
    elif kind in ("endurance", "volume") or unit == "swim":
        direction = "neutral"
    elif pct is not None and abs(pct) < 1:
        direction = "steady"
    elif pct is None:
        direction = "unknown"
    else:
        better = delta < 0 if unit in ("time", "pace") else delta > 0
        direction = "better" if better else "worse"
    return {"category": kind, "status": status, "direction": direction}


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
