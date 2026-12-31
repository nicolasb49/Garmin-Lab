"""The five facts a physiotherapist needs first, all about one main complaint."""

from collections import defaultdict
from datetime import date, timedelta
from statistics import median

from .complaints import MOMENTS, SPORTS, choices
from .overview import window
from .recent_training import recent_training

DAY = timedelta(days=1)
GRID_DAYS = 30
COMPLAINT_ROWS = 4
TRAINING_ROWS = 5
# Without a zero, a run of ratings ends where nothing was logged for two weeks.
GAP = 14
RESPONSE_DAYS = 28
REST = "Ohne Training"
MEASURES = {
    "running": "Laufen",
    "cycling": "Radfahren",
    "swimming": "Schwimmen",
    "lower": "Kraft · Unterkörper",
    "upper": "Kraft · Oberkörper",
}
STATES = ("above", "below", "within", None)
# The sports with a colour of their own.
KEYS = {SPORTS[k]: k for k in ("running", "cycling", "swimming", "strength")}


def all_levels(conn, end):
    """One value per complaint and day, including days before the report starts."""
    levels = defaultdict(dict)
    for r in conn.execute(
        "SELECT day,region,symptom,level FROM symptom_days WHERE day<=? ORDER BY day",
        (str(end),),
    ):
        key = f"{r['region']}-{r['symptom']}"
        levels[key][date.fromisoformat(r["day"])] = r["level"]
    return levels


def main_complaint(levels, start, end):
    """What hurts now comes first, then what hurt most, then what was rated last."""
    ranks = {}
    for key, days in levels.items():
        rated = {d: level for d, level in days.items() if d >= start}
        if rated:
            last = max(rated)
            current = rated[last] if last > end - 7 * DAY else -1
            ranks[key] = (current, max(rated.values()), last)
    return max(ranks, key=ranks.get, default=None)


def course(levels):
    """How long the latest state has lasted: symptoms present, or none."""
    days = sorted(levels, reverse=True)
    present = levels[days[0]] > 0
    first, rated, before = days[0], 1, None
    for day in days[1:]:
        if (first - day).days > GAP:
            break
        if (levels[day] > 0) != present:
            before = {"day": day, "level": levels[day]}
            break
        first = day
        rated += 1
    return {
        "present": present,
        "since": first,
        "days": (days[0] - first).days + 1,
        "rated": rated,
        "before": before,
    }


def trend(levels, end):
    """The same rule as Overview: three days against the seven before."""
    recent, before = window({str(d): v for d, v in levels.items()}, end, 3, 7)
    if len(recent) < 2 or len(before) < 5:
        return None
    change = median(recent) - median(before)
    return "worse" if change >= 1 else "better" if change <= -1 else "same"


def response(levels, by_day, synced, start, end):
    """The day after each kind of training against the day before it."""
    groups = {}
    for day, before in levels.items():
        exposure, after = day + DAY, day + 2 * DAY
        if exposure < start or after > end or after not in levels:
            continue
        activities = {s.activity for s in by_day.get(exposure, [])}
        # Only a synced day without a session is a day without training.
        if not activities and exposure in synced:
            activities = {REST}
        change = levels[after] - before
        for name in activities:
            group = groups.setdefault(
                name, {"name": name, "days": 0, "higher": 0, "same": 0, "lower": 0}
            )
            group["days"] += 1
            group["higher" if change > 0 else "lower" if change < 0 else "same"] += 1
    return sorted(
        groups.values(),
        key=lambda g: (g["name"] == REST, -g["higher"], g["lower"], g["name"]),
    )


def around(conn, complaint, start, end):
    """Ratings around training on the latest day that has any."""
    rows = conn.execute(
        """SELECT day,phase,level FROM observations
           WHERE region=? AND symptom=? AND phase!='daily' AND day=(
               SELECT max(day) FROM observations
               WHERE region=? AND symptom=? AND phase!='daily' AND day BETWEEN ? AND ?)
           ORDER BY id""",
        (*complaint.split("-"), *complaint.split("-"), str(start), str(end)),
    ).fetchall()
    if not rows:
        return None
    order = list(MOMENTS)
    rows.sort(key=lambda r: order.index(r["phase"]))
    return {
        "day": rows[0]["day"],
        "ratings": [{"phase": r["phase"], "level": r["level"]} for r in rows],
    }


def minutes(sessions):
    """Minutes per day. Zero marks a session without a recorded time."""
    seconds = sum(s.seconds for s in sessions if s.seconds and s.seconds > 0)
    return max(1, round(seconds / 60)) if seconds else 0


def grid(options, levels, by_day, main, days):
    complaints = [
        {"key": key, "label": label, "levels": [levels[key].get(d) for d in days]}
        for key, label in options.items()
    ]
    # Complaints that stayed at zero need no row of their own.
    complaints = [c for c in complaints if c["key"] == main or any(c["levels"])]
    complaints.sort(key=lambda c: c["key"] != main)
    activities = defaultdict(lambda: defaultdict(list))
    for day in days:
        for session in by_day.get(day, []):
            activities[session.activity][day].append(session)

    def row(name, by_date):
        cells = [minutes(by_date[d]) if by_date.get(d) else None for d in days]
        sports = {s.sport for rows in by_date.values() for s in rows}
        return {
            "name": name,
            "sport": KEYS.get(sports.pop()) if len(sports) == 1 else None,
            "minutes": cells,
        }

    rows = [row(name, by_date) for name, by_date in activities.items()]
    rows.sort(key=lambda r: -sum(m or 0 for m in r["minutes"]))
    if len(rows) > TRAINING_ROWS:
        rest = defaultdict(list)
        for r in rows[TRAINING_ROWS - 1 :]:
            for day, sessions in activities[r["name"]].items():
                rest[day] += sessions
        rows[TRAINING_ROWS - 1 :] = [row("Weitere", rest) | {"sport": None}]
    return {
        "days": days,
        "complaints": complaints[:COMPLAINT_ROWS],
        "moreComplaints": max(0, len(complaints) - COMPLAINT_ROWS),
        "training": rows,
    }


def load(conn, end):
    """The last seven days against the athlete's own usual week, as on Overview."""

    def number(key, value):
        if key in ("lower", "upper"):
            return f"{int(value + 0.5)}"
        return f"{round(value / 1000, 1):g}".replace(".", ",")

    recent = recent_training(conn, end)
    rows = []
    for r in recent["rows"]:
        key, total, usual = r["key"], r["current"]["total"], r["usual"]
        value = number(key, total)
        unit = "km"
        if key in ("lower", "upper"):
            unit = "Satz" if value == "1" else "Sätze"
        low, high = (
            (number(key, usual[k]) for k in ("low", "high")) if usual else (0, 0)
        )
        rows.append(
            {
                "name": MEASURES[key],
                "value": ("" if r["current"]["complete"] else "mind. ")
                + f"{value} {unit}",
                "usual": (low if low == high else f"{low}–{high}") if usual else None,
                "state": r["state"],
            }
        )
    rows.sort(key=lambda r: STATES.index(r["state"]))
    return {"start": recent["start"], "end": recent["end"], "rows": rows}


def glance(conn, start, end, by_day, complaint):
    """by_day must reach back RESPONSE_DAYS, even for a shorter report."""
    levels = all_levels(conn, end)
    options = choices(conn, start, end, german=True)
    days = min((end - start).days + 1, GRID_DAYS)
    last = end
    if (end - start).days >= GRID_DAYS and complaint:
        # Long histories zoom in on the last ratings, even if logging has stopped.
        last = max(day for key in options for day in levels[key])
    dates = [last - i * DAY for i in range(days - 1, -1, -1)]
    result = {
        "complaint": complaint,
        "label": options.get(complaint),
        "options": options,
        "grid": grid(options, levels, by_day, complaint, dates),
        "load": load(conn, end),
    }
    if not complaint:
        return result
    own = levels[complaint]
    rated = {d: v for d, v in own.items() if d >= start}
    now, peak = max(rated), max(rated, key=lambda d: (rated[d], d))
    since = min(start, end - (RESPONSE_DAYS - 1) * DAY)
    synced = {
        date.fromisoformat(r[0])
        for r in conn.execute("SELECT day FROM days WHERE day>=?", (str(since),))
    }
    return result | {
        "now": {"day": now, "level": rated[now]},
        "peak": {"day": peak, "level": rated[peak]},
        "course": course(own),
        "trend": trend(own, end),
        "around": around(conn, complaint, start, end),
        "response": {
            "start": since,
            "rows": response(own, by_day, synced, since, end),
        },
    }
