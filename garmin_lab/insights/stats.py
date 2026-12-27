"""One contrast per question, using the observation date as the sampling unit."""

from datetime import date
from statistics import NormalDist

import numpy as np

LAGS = 14


def fit(x, y, controls, day):
    """OLS with a common adjustment model. Return slope, uncertainty and influence."""
    columns = [x, *controls]
    if any(np.ptp(c) < 1e-10 for c in columns) or np.ptp(y) < 1e-10:
        return None
    design = np.column_stack(
        [np.ones(len(x)), *[(c - c.mean()) / c.std() for c in columns]]
    )
    if len(x) < design.shape[1] + 3 or np.linalg.cond(design) > 100:
        return None
    inv = np.linalg.pinv(design)
    # With little overlap, a contrast would mostly extrapolate across time/controls.
    if len(x) * (inv[1] @ inv[1]) > 10:
        return None
    beta = inv @ y
    residual = y - design @ beta
    leverage = np.sum(design * inv.T, axis=1)
    if max(leverage) >= 0.65:
        return None
    # Change in the exposure coefficient on deletion of each single date.
    influence = inv[1] * residual / (1 - leverage) / x.std()
    independent = influence @ influence
    # A missing date contributes no score. Calendar lags don't shrink across gaps.
    scores = np.zeros(day[-1] - day[0] + 1)
    scores[day - day[0]] = influence
    variance = independent
    for lag in range(1, min(LAGS + 1, len(scores))):
        variance += 2 * (1 - lag / (LAGS + 1)) * (scores[lag:] @ scores[:-lag])
    return (
        float(beta[1] / x.std()),
        float(np.sqrt(max(independent, variance))),
        float(max(abs(influence))),
    )


def analyze(pairs, binary, settings, family=1, manual=False, *, split=None):
    """Use one high vs low contrast in native units. No direction claim on failed gates."""
    report = {
        "status": "insufficient",
        "eligible": pairs.eligible,
        "removed": dict(pairs.exclusions),
        "controls": [],
        "omitted": [],
        "family": family,
        "manual": manual,
        "weeks": 0,
        "minimum": settings.minimum,
        "requiredCoverage": settings.coverage,
    }
    rows = pairs.rows

    def describe():
        report.update(
            n=len(rows),
            coverage=len(rows) / pairs.eligible if pairs.eligible else 0,
            weeks=len({date.fromisoformat(r["day"]).isocalendar()[:2] for r in rows}),
        )

    def stop(reason):
        report["reason"] = reason
        return report, rows

    describe()
    if len(rows) < settings.minimum:
        return stop(f"Need {settings.minimum} complete dates. Found {len(rows)}.")
    if report["coverage"] < settings.coverage / 100:
        return stop("Too many eligible dates are missing a paired measurement.")
    if report["weeks"] < 8:
        return stop("Need observations across at least eight different weeks.")
    controls = []
    for name in pairs.controls:
        complete = [r for r in rows if r["cov"].get(name) is not None]
        if (
            len(complete)
            < max(
                settings.minimum,
                0.9 * len(rows),
                pairs.eligible * settings.coverage / 100,
            )
            or len({r["cov"][name] for r in complete}) < 2
        ):
            report["omitted"].append(name)
            continue
        if len(complete) != len(rows):
            report["removed"]["Missing " + name.lower()] = len(rows) - len(complete)
        rows = complete
        controls.append(name)
    describe()
    if report["weeks"] < 8:
        return stop("Fewer than eight observed weeks after adjustment.")
    x, y = [np.array([r[k] for r in rows], dtype=float) for k in ("x", "y")]
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        return stop("Invalid measurement.")
    if binary:
        count = int(sum(x))
        report["groups"] = [len(rows) - count, count]
        if min(report["groups"]) < max(6, len(rows) * 0.15):
            return stop("Need at least six dates and 15% of the sample in each group.")
        low, high = 0.0, 1.0
    else:
        low, high = map(float, np.quantile(x, [0.25, 0.75]))
        if high - low < 1e-8:
            return stop("Too little variation in the middle half of the predictor.")
    if np.ptp(y) < 1e-8:
        return stop("No outcome variation in the paired observations.")
    day = np.array([date.fromisoformat(r["day"]).toordinal() for r in rows])
    adjustment = [np.array([r["cov"][c] for r in rows], dtype=float) for c in controls]
    if len(rows) >= 40:
        controls.append("Curved calendar trend")
        adjustment.append((day - day.mean()) ** 2)
    report["controls"] = controls
    result = fit(x, y, adjustment, day)
    if result is None:
        return stop(
            "Too little independent variation after adjustment, or excessive leverage on one day."
        )
    slope, error, impact = result
    shift = high - low
    effect = slope * shift
    # One two-sided interval per planned question, including unavailable tests.
    critical = NormalDist().inv_cdf(1 - 0.025 / family)
    radius = critical * error * shift
    if radius < 1e-9:
        return stop("Residual variation is too small to estimate uncertainty reliably.")
    boundary = split.toordinal() if split else (day[0] + day[-1] + 1) // 2
    earlier = int(np.searchsorted(day, boundary))
    report["halfCounts"] = [earlier, len(rows) - earlier]
    halves = []
    for part in (slice(None, earlier), slice(earlier, None)):
        if len(x[part]) < 6:
            halves.append(None)
            continue
        if binary and min(np.count_nonzero(x[part] == g) for g in (0, 1)) < 3:
            halves.append(None)
            continue
        smaller = fit(x[part], y[part], [c[part] for c in adjustment], day[part])
        halves.append(smaller[0] * shift if smaller else None)
    consistent = all(v is not None and v * effect > 0 for v in halves)
    standardized = float(abs(effect) / np.std(y))
    report.update(
        low=low,
        high=high,
        effect=effect,
        interval=[effect - radius, effect + radius],
        halves=halves,
        consistent=consistent,
        impact=impact * shift,
        medians=[float(np.median(x)), float(np.median(y))],
        standardized=standardized,
    )
    if abs(effect) <= radius:
        return stop("The interval includes zero. The direction is uncertain.")
    if impact * shift > 0.5 * abs(effect):
        return stop("One date changes the estimate by more than half.")
    if standardized < 0.2:
        return stop("The estimated difference is small relative to usual variation.")
    if not consistent:
        return stop(
            "Both calendar windows need a usable estimate in the same direction."
        )
    cautions = []
    if manual:
        cautions.append("Repeated custom searches can reveal chance patterns.")
    if len(rows) < 40 or report["weeks"] < 12:
        cautions.append("Fewer than 40 paired dates or 12 observed weeks.")
    if min(report["halfCounts"]) < 0.25 * len(rows):
        cautions.append("One window contains less than a quarter of the paired dates.")
    if report["coverage"] < 0.75:
        cautions.append("Less than 75% of eligible dates have paired measurements.")
    if impact * shift > 0.25 * abs(effect):
        cautions.append("One date changes the estimate by more than a quarter.")
    if report["omitted"]:
        cautions.append("Some planned adjustments were unavailable or constant.")
    report.update(
        status="exploratory" if cautions else "consistent",
        cautions=cautions,
        reason="Both calendar windows point in the same direction.",
    )
    return report, rows
