"""Reconstruct selected chart data server-side from the local measurements."""

from collections import defaultdict
from datetime import date
from statistics import mean

from ..cycling import ftp_estimates
from ..moments import DAY, link, value
from ..planning import analysis_profile
from .evidence import fact, symptom_facts

UNITS = {
    "weight": "kg",
    "wellbeing": "/5",
    "fatigue": "/5",
    "score": "points",
    "battery": "points",
    "hrv": "ms",
    "resting": "bpm",
    "sleep": "seconds",
    "duration": "seconds",
    "garminLoad": "AU",
    "load": "AU",
    "distance": "distance",
    "activeTime": "seconds",
    "sets": "sets",
    "volume": "kg·reps",
    "trainingDays": "days",
}
LABELS = {
    "duration": "Training time",
    "activeTime": "Active swim time",
    "load": "HR zone load",
    "garminLoad": "Garmin load",
    "hrv": "Overnight HRV",
    "resting": "Resting HR",
    "battery": "Body Battery",
    "score": "Sleep score",
    "volume": "External volume",
    "trainingDays": "Training days",
}


def ftp(conn, q):
    current, rides = ftp_estimates(conn, q.end)
    points = {}
    for r in conn.execute(
        "SELECT id,start FROM sessions WHERE sport='cycling' AND start>=? AND start<? ORDER BY start,id",
        (str(q.start), str(q.end + DAY)),
    ):
        item = rides.get(r["id"], {})
        if item.get("power20"):
            points[r["start"][:10]] = item
    if points:
        first, last = next(iter(points)), next(reversed(points))
        yield fact(
            "Ride-day estimates",
            f"{first} · {points[first]['ftpEstimate']:.1f} W → {last} · {points[last]['ftpEstimate']:.1f} W across {len(points)} eligible days. A peak can expire without a drop in measured power.",
            "#cycling",
            [r["ftpSourceId"] for r in points.values()],
            kind="ftpHistory",
            previous=points[first]["ftpEstimate"],
            current=points[last]["ftpEstimate"],
            count=len(points),
        )
    if current.get("ftpSourceId"):
        yield fact(
            "Estimated FTP",
            f"{current['ftpEstimate']:.1f} W at period end, using 95% of the best continuous 20-minute effort in the preceding 90 days including the end date.",
            "#cycling",
            [current["ftpSourceId"]],
            kind="ftp",
            current=current["ftpEstimate"],
        )
    else:
        yield fact(
            "Estimated FTP",
            "No eligible effort in the last 90 days.",
            "#cycling",
            level="insufficient",
            kind="ftp",
        )


def chart(conn, days, q):
    # Reuse the exact fields returned to the frontend, including enriched strength sets.
    from ..api import sessions

    selected = q.exposure or q.sport
    metrics = q.lanes or [q.metric]
    rows = []
    if any(
        k
        in (
            "trainingDays",
            "duration",
            "load",
            "garminLoad",
            "sets",
            "volume",
            "distance",
            "activeTime",
            "high",
        )
        for k in metrics
    ):
        rows = [
            a
            for a in sessions(conn, analysis_profile(conn))
            if (not selected or a["sport"] == selected)
            and str(q.previous) <= a["start"][:10] <= str(q.end)
        ]
    readings = {d["day"]: d for d in days}
    for r in conn.execute(
        "SELECT day,fatigue,wellbeing FROM check_ins WHERE day BETWEEN ? AND ?",
        (str(q.start - 14 * DAY), str(q.end)),
    ):
        readings.setdefault(r["day"], {}).update(dict(r))
    for k in metrics:
        if k == "rehab":
            row = conn.execute(
                "SELECT COUNT(*),COUNT(DISTINCT day) FROM rehab WHERE day BETWEEN ? AND ?",
                (str(q.start), str(q.end)),
            ).fetchone()
            yield fact(
                "Rehab",
                f"{row[0]} logged sessions across {row[1]} dates. Unlogged days are unknown.",
                link("", q.previous, q.start, q.end, ["rehab"]),
                kind="rehab",
                count=row[0],
                days=row[1],
            )
            continue
        if k.startswith("symptom-"):
            yield from symptom_facts(conn, q.model_copy(update={"metric": k}))
            continue
        if k == "high":
            for a in rows:
                if a.get("zones") and a.get("hrSeconds", 0) >= 0.8 * (
                    a.get("duration") or 0
                ):
                    a["high"] = sum(a["zones"][4:])
        if k not in UNITS and k != "high":
            continue
        label = "HR zones 4–5" if k == "high" else LABELS.get(k, k.capitalize())
        unit = UNITS.get(k, "seconds")
        if q.topic == "volume" or k == "high":
            reference = q.previous + (q.end - q.start)
            href = link(
                q.sport,
                q.previous,
                q.start,
                q.end,
                ["time", "high"],
                scope="sport" if q.sport else "all",
            )
            measured = {r["day"] for r in days}
            measured.update(
                r[0][:10] for r in conn.execute("SELECT start FROM training_sessions")
            )
            ids = []

            def total(start, end, field, ids=ids, measured=measured):
                subset = [s for s in rows if str(start) <= s["start"][:10] <= str(end)]
                ids.extend(r["id"] for r in subset)
                if not all(
                    str(start + i * DAY) in measured
                    for i in range((end - start).days + 1)
                ):
                    return None
                if field == "trainingDays":
                    return len({a["start"][:10] for a in subset})
                if any(a.get(field) is None for a in subset):
                    return None
                return sum(a[field] for a in subset)

            earlier, current = total(q.previous, reference, k), total(q.start, q.end, k)
            if None in (earlier, current):
                yield fact(
                    label,
                    "Coverage is incomplete. No comparison for these periods.",
                    href,
                    ids,
                    "insufficient",
                    kind="volume",
                    metric=k,
                )
            else:
                yield fact(
                    label,
                    f"{value(earlier, unit)} → {value(current, unit)} across the two periods.",
                    href,
                    ids,
                    kind="volume",
                    metric=k,
                    previous=earlier,
                    current=current,
                    unit=unit,
                )
            continue
        by_day = defaultdict(list)
        if k in ("duration", "load", "garminLoad"):
            for a in rows:
                if a.get(k) is not None:
                    by_day[a["start"][:10]].append(a[k])
            values = {d: sum(vs) for d, vs in by_day.items()}
            label += f" · {selected}" if selected else " · All sports"
        else:
            values = {d: r[k] for d, r in readings.items() if r.get(k) is not None}
        points = sorted(
            (d, v) for d, v in values.items() if str(q.start) <= d <= str(q.end)
        )
        if not points:
            yield fact(
                label,
                "No recorded values for this period.",
                "#recovery",
                level="insufficient",
                kind="chart",
                metric=k,
            )
            continue
        last = points[-1][0]
        if q.weekly:
            last = str(
                q.start + 7 * ((date.fromisoformat(last) - q.start).days // 7) * DAY
            )
        part = [v for d, v in points if d >= last]
        latest = sum(part) if by_day else mean(part)
        prior = [
            v
            for d, v in values.items()
            if str(date.fromisoformat(last) - 14 * DAY) <= d < last
        ]
        text = (
            f"{len(points)} recorded days. Latest "
            + ("week from " if q.weekly else "reading on ")
            + f"{last} · {value(latest, unit)}."
        )
        if not by_day and len(prior) >= 7:
            text += f" Prior 14-day mean · {value(mean(prior), unit)}."
        yield fact(
            label,
            text,
            "#recovery",
            [r["id"] for r in rows if r["start"][:10] >= str(q.start)]
            if by_day
            else [],
            kind="chart",
            metric=k,
            current=latest,
            unit=unit,
            weekly=q.weekly,
            day=last,
            count=len(points),
            prior=mean(prior) if not by_day and len(prior) >= 7 else None,
        )
