"""One local, note-free view of the selected calendar days for the screen and PDF."""

from collections import Counter, defaultdict
from datetime import date, timedelta
from statistics import mean
from typing import NamedTuple

from .complaints import LABELS, MOMENTS, SPORTS, history
from .strength_focus import strength_focus

DAY = timedelta(days=1)
BANDS = (
    (0, 0, "#138678"),
    (1, 3, "#5489d8"),
    (4, 6, "#e29c31"),
    (7, 10, "#c84f63"),
)
FOCUS = {
    "upper": "Oberkörper",
    "lower": "Unterkörper",
    "mixed": "Gemischt",
    "unknown": "Unklar",
}


class Session(NamedTuple):
    sport: str
    seconds: float | None
    focus: str | None

    @property
    def activity(self):
        if self.focus in (None, "unknown"):
            return self.sport
        return "Kraft · " + FOCUS[self.focus]

    def short_description(self):
        if self.seconds and self.seconds >= 60:
            return f"{self.activity} {round(self.seconds / 60)} min"
        return f"{self.activity} {duration(self.seconds)}"


def decimal(value):
    return f"{value:.1f}".replace(".", ",")


def duration(seconds):
    if not seconds or seconds <= 0:
        return "ohne Zeit"
    if seconds < 60:
        return "< 1 min"
    hours, minutes = divmod(round(seconds / 60), 60)
    if not hours:
        return f"{minutes} min"
    return f"{hours} h {minutes:02} min"


def metric(label, samples, split, display, unit=""):
    def average(values):
        return display(mean(values)) if values else None

    first = [v for d, v in samples.items() if d < split]
    second = [v for d, v in samples.items() if d >= split]
    delta = None
    if len(first) >= 2 and len(second) >= 2:
        # Compare the same rounded values as the detailed view.
        if unit:
            divisor = 60 if unit == "min" else 1
            diff = round(mean(second) / divisor) - round(mean(first) / divisor)
            delta = f"{diff:+d} {unit}" if diff else None
        else:
            diff = round(mean(second), 1) - round(mean(first), 1)
            delta = f"{diff:+.1f}".replace(".", ",") if diff else None
    return {
        "label": label,
        "count": len(samples),
        "average": average(list(samples.values())),
        "first": average(first),
        "second": average(second),
        "delta": delta,
    }


def higher_around(conn, day, peak):
    """The day's highest rating around training, if it exceeds the day's own value."""
    row = conn.execute(
        """SELECT o.phase, o.level, r.name AS region, s.name AS symptom
           FROM observations o
           JOIN recovery_labels r ON r.id=o.region
           JOIN recovery_labels s ON s.id=o.symptom
           WHERE o.day=? AND o.phase!='daily' AND o.level>?
           ORDER BY o.level DESC, o.id DESC LIMIT 1""",
        (str(day), peak["level"]),
    ).fetchone()
    if not row:
        return None
    moment = MOMENTS[row["phase"]]
    if row["phase"] in ("before", "during", "after"):
        moment += " dem Training"
    pair = " · ".join(LABELS.get(row[k], row[k]) for k in ("region", "symptom"))
    prefix = "" if peak["labels"] == [pair] else pair + " "
    return f"{prefix}{moment} {row['level']}/10"


def symptoms(conn, start, end):
    # One value per complaint and day, so repeated ratings carry no extra weight.
    rows = conn.execute(
        """SELECT o.day, r.name AS region, s.name AS symptom, o.level
           FROM symptom_days o
           JOIN recovery_labels r ON r.id=o.region
           JOIN recovery_labels s ON s.id=o.symptom
           WHERE o.day BETWEEN ? AND ?
           ORDER BY o.day, o.level DESC, o.region, o.symptom""",
        (str(start), str(end)),
    )
    peaks = {}
    positive = defaultdict(dict)
    for row in rows:
        day = date.fromisoformat(row["day"])
        pair = " · ".join(LABELS.get(row[k], row[k]) for k in ("region", "symptom"))
        # Rows are ordered highest first. Keep tied complaints separate so each
        # region stays with its symptom when the report wraps onto a new line.
        if day not in peaks:
            peaks[day] = {"level": row["level"], "labels": []}
        if row["level"] > 0:
            if peaks[day]["level"] == row["level"]:
                peaks[day]["labels"].append(pair)
            positive[pair].setdefault(day, row["level"])
    levels = [p["level"] for p in peaks.values()]
    last = max(peaks, default=None)
    return peaks, {
        "rated": len(peaks),
        "lastDay": last,
        "lastLevel": peaks[last]["level"] if last else None,
        "lastLabels": peaks[last]["labels"] if last else [],
        "lastAround": higher_around(conn, last, peaks[last]) if last else None,
        "maximum": max(levels, default=None),
        "recent": levels[-5:],
        "average": decimal(mean(levels)) if levels else None,
        "bands": [
            {
                "label": str(low) if low == high else f"{low}-{high}",
                "color": color,
                "count": sum(low <= value <= high for value in levels),
            }
            for low, high, color in BANDS
        ],
        "frequent": [
            {
                "label": label,
                "days": len(positive[label]),
                "maximum": max(positive[label].values()),
            }
            for label in sorted(
                positive,
                key=lambda k: (len(positive[k]), max(positive[k])),
                reverse=True,
            )[:2]
        ],
    }


def symptom_course(peaks, start, end):
    if not peaks:
        return []
    # Keep every calendar slot, including gaps. For long histories zoom in on
    # the last 30 days up to the latest observation, even if logging has stopped.
    if (end - start).days >= 30:
        end = max(peaks)
        start = max(start, end - 29 * DAY)
    return [
        {"day": day, **peaks.get(day, {"level": None, "labels": []})}
        for day in (start + i * DAY for i in range((end - start).days + 1))
    ]


def training(conn, start, end):
    # Keep two extra days for the first exposure window, outside the period totals.
    since = start - 2 * DAY if start != date.min else start
    rows = conn.execute(
        """SELECT substr(start,1,10) AS day, sport, duration, exercises FROM training_sessions
           WHERE start >= ? AND start < ? ORDER BY start, id""",
        (str(since), str(end + DAY)),
    )
    by_day = defaultdict(list)
    for row in rows:
        key = row["sport"]
        name = SPORTS.get(key, key.replace("_", " ").capitalize())
        focus = strength_focus(row["exercises"]) if key == "strength" else None
        by_day[date.fromisoformat(row["day"])].append(
            Session(name, row["duration"], focus)
        )
    return by_day


def volume(sessions):
    times = [s.seconds for s in sessions if s.seconds and s.seconds > 0]
    seconds = sum(times)
    time = duration(seconds)
    if times and len(times) < len(sessions):
        time = "≥ " + time if seconds >= 60 else "> 0 min"
    return {
        "sessions": len(sessions),
        "seconds": seconds or None,
        "time": time,
    }


def training_summary(by_day, start, rehab):
    days = {day: rows for day, rows in by_day.items() if day >= start}
    sessions = [s for rows in days.values() for s in rows]
    sports = defaultdict(list)
    for session in sessions:
        sports[session.sport].append(session)
    totals = []
    for name, rows in sports.items():
        item = {"name": name, **volume(rows)}
        if name == SPORTS["strength"]:
            focuses = Counter(s.focus for s in rows)
            item["breakdown"] = [
                f"{focuses[k]}× {label}" for k, label in FOCUS.items() if focuses[k]
            ]
        totals.append(item)
    totals.sort(key=lambda t: (t["seconds"] or 0, t["sessions"]), reverse=True)
    # Keep the strength breakdown visible even when we group minor sports.
    if len(totals) > 5:
        for i, t in enumerate(totals[4:], 4):
            if t.get("breakdown"):
                totals.insert(3, totals.pop(i))
                break
        rest = [s for t in totals[4:] for s in sports[t["name"]]]
        totals[4:] = [{"name": "Weitere Sportarten", **volume(rest)}]
    return {
        **volume(sessions),
        "activeDays": len(days),
        "sports": totals,
        "strengthLog": [
            {"day": day, "focus": FOCUS[s.focus], "time": duration(s.seconds)}
            for day, rows in reversed(days.items())
            for s in reversed(rows)
            if s.focus
        ],
        "rehab": rehab,
    }


def prior_training(peaks, by_day, threshold):
    stronger, other = Counter(), Counter()
    events = []
    for day, peak in peaks.items():
        before = [by_day.get(day - n * DAY, []) for n in (1, 2)]
        # Count each sport once per two-day window, even if it occurred on both days.
        sports = sorted({s.activity for rows in before for s in rows})
        if peak["level"] < threshold:
            other.update(sports)
            continue
        stronger.update(sports)
        events.append(
            {
                "day": day,
                "level": peak["level"],
                "label": " / ".join(peak["labels"]),
                "before": [[s.short_description() for s in rows] for rows in before],
            }
        )
    events.sort(key=lambda e: (e["level"], e["day"]), reverse=True)
    count = len(events)
    if not peaks:
        insight = "Ohne bewertete Tage ist kein Vergleich möglich."
    elif not events:
        insight = f"Alle erfassten Tageswerte lagen unter {threshold}/10."
    elif not stronger:
        insight = "An den beiden Vortagen war jeweils kein Training eingetragen."
    else:
        sport, times = stronger.most_common(1)[0]
        insight = f"{sport} an mindestens einem Vortag · ab {threshold}/10 bei {times} von {count}"
        if count < len(peaks):
            insight += (
                f" · unter {threshold}/10 bei {other[sport]} von {len(peaks) - count}"
            )
    return {"threshold": threshold, "events": events, "insight": insight}


def summary(conn, period, end, threshold, complaint=None, sport=None):
    start = end - (int(period) - 1) * DAY if period != "all" else date.min
    bounds = (str(start), str(end))
    peaks, ratings = symptoms(conn, start, end)
    by_day = training(conn, start, end)
    rehab = conn.execute(
        "SELECT min(day), count(*) FROM rehab WHERE day BETWEEN ? AND ?", bounds
    ).fetchone()
    readings = defaultdict(dict)
    for row in conn.execute(
        """SELECT day, json_extract(metrics, '$.sleep') AS sleep,
                  json_extract(metrics, '$.hrv') AS hrv
           FROM days WHERE day BETWEEN ? AND ?""",
        bounds,
    ):
        for key in ("sleep", "hrv"):
            if row[key] and row[key] > 0:
                readings[key][date.fromisoformat(row["day"])] = row[key]
    for row in conn.execute(
        "SELECT day, wellbeing, fatigue FROM check_ins WHERE day BETWEEN ? AND ?",
        bounds,
    ):
        for key in ("wellbeing", "fatigue"):
            if row[key] is not None:
                readings[key][date.fromisoformat(row["day"])] = row[key]
    if period == "all":
        firsts = [end, *peaks, *by_day]
        if rehab[0]:
            firsts.append(date.fromisoformat(rehab[0]))
        firsts.extend(min(samples) for samples in readings.values())
        start = min(firsts)

    days = (end - start).days + 1
    split = start + (days // 2) * DAY
    levels = {day: p["level"] for day, p in peaks.items()}
    return {
        "start": start,
        "end": end,
        "days": days,
        "split": split,
        "symptoms": {**ratings, "course": symptom_course(peaks, start, end)},
        "training": training_summary(by_day, start, rehab[1]),
        "history": history(conn, start, end, complaint, sport, limit=3, german=True),
        "prior": prior_training(peaks, by_day, threshold),
        "metrics": [
            metric("Symptome", levels, split, lambda v: decimal(v) + " / 10"),
            metric("Schlafdauer", readings["sleep"], split, duration, "min"),
            metric("HRV nachts", readings["hrv"], split, lambda v: f"{v:.0f} ms", "ms"),
            metric(
                "Wohlbefinden",
                readings["wellbeing"],
                split,
                lambda v: decimal(v) + " / 5",
            ),
            metric(
                "Müdigkeit", readings["fatigue"], split, lambda v: decimal(v) + " / 5"
            ),
        ],
    }
