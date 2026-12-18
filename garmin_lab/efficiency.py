"""Descriptive comparisons under similar recorded effort, with no fitness prediction."""

import numpy as np


def minute_means(t, values, edges):
    """Integrate sample values to minute boundaries. A missing interval spoils its minute."""
    dt = np.diff(t)

    def integrate(signal):
        cumulative = np.r_[0, np.cumsum(signal * dt)]
        return np.diff(np.interp(edges, t, cumulative))

    invalid = ~np.isfinite(values)
    result = integrate(np.where(invalid, 0, values)) / 60
    result[integrate(invalid) > 1e-6] = np.nan
    return result


def steady_blocks(fragment, running, indoor):
    """Disjoint five-minute blocks, after the first ten elapsed minutes."""
    t = fragment["t"]
    start = max(600, t[0])
    count = int((t[-1] - start) // 300)
    if count <= 0:
        return
    edges = start + np.arange(count * 5 + 1) * 60
    hr = minute_means(t, fragment["hr"][:-1], edges)
    if running:
        speed = np.diff(fragment["distance"]) / np.diff(t)
        speed[(speed < 0) | (speed > 12)] = np.nan
        output = minute_means(t, speed, edges)
        height = np.interp(edges, t, fragment["elevation"])
    else:
        output = minute_means(t, fragment["power"][:-1], edges)
    for i in range(0, len(output), 5):
        mins = output[i : i + 5]
        pulse = hr[i : i + 5]
        avg = float(mins.mean())
        if not np.isfinite(avg) or avg <= 0 or not np.isfinite(pulse).all():
            continue
        if np.max(np.abs(mins / avg - 1)) > 0.15:
            continue
        if running and not indoor:
            elev = height[i : i + 6]
            # Limit net slope and individual uphill/downhill minutes.
            if (
                not np.isfinite(elev).all()
                or abs(elev[-1] - elev[0]) > 0.01 * avg * 300
                or np.any(abs(np.diff(elev)) > 0.03 * mins * 60)
            ):
                continue
        yield {"offset": float(edges[i]), "output": avg, "hr": float(pulse.mean())}


def half_comparison(blocks, running):
    """Longest steady stretch with two equal halves, earliest in case of a tie."""
    best = []
    for i in range(len(blocks)):
        first = blocks[i]
        for j in range(i + 1, len(blocks)):
            last = blocks[j]
            if last["offset"] != first["offset"] + (j - i) * 300:
                break
            if abs(last["output"] / first["output"] - 1) > 0.1:
                break
            if (j - i + 1) % 2 == 0 and j - i + 1 >= 4 and j - i + 1 > len(best):
                best = blocks[i : j + 1]
    if not best:
        return None

    def half(part):
        output = sum(b["output"] for b in part) / len(part)
        return {
            "value": 1000 / output if running else output,
            "hr": sum(b["hr"] for b in part) / len(part),
        }

    a, b = half(best[: len(best) // 2]), half(best[len(best) // 2 :])
    # Keep the direction identical for both sports. Positive output means faster or more watts.
    ratio = a["value"] / b["value"] if running else b["value"] / a["value"]
    return {
        "first": a,
        "second": b,
        "outputChange": 100 * (ratio - 1),
        "hrChange": b["hr"] - a["hr"],
        "start": best[0]["offset"],
        "minutes": len(best) * 5,
    }
