"""One status row per priority. Each verdict follows a fixed rule on recorded values."""

from datetime import date
from statistics import mean, median, stdev

from . import moments, priorities
from .comparison import selected_sessions
from .moments import DAY
from .progress import highlight, period_progress
from .reaction import training_board
from .review import DEFAULT_WEEKS, SPORTS, last_completed_day, periods
from .same_effort import UNITS, same_effort
from .swimming import freestyle_sets
from .trends import paused, performance, representative

# Display rules without clinical calibration.
NOTABLE = 3  # symptom rating out of 10
# The direction that deserves a look, per nightly measure.
ADVERSE = {"sleep": -1, "hrv": -1, "resting": 1}
# A single night stands out when two of these leave its usual range together.
NIGHT = {"respiration": 1, "awake": 1, "sleepStress": 1, "hrv": -1, "resting": 1}
NIGHT_SHIFT = 1.5  # standard deviations
# Garmin rounds breathing to whole breaths, so its spread is often near zero.
NIGHT_SPREAD = {"respiration": 1}


def window(values, today, n, before):
    """The last n dates and the ones before them. Today counts once it is recorded."""
    end = today if values.get(str(today)) is not None else last_completed_day(today)
    dates = [str(end - i * DAY) for i in range(n + before)]
    return [
        [values[d] for d in part if values.get(d) is not None]
        for part in (dates[:n], dates[n:])
    ]


def nightly(days, key, today):
    """Seven nights against the 28 before, scaled by this athlete's own spread."""
    values = {
        d["day"]: d[key]
        for d in days
        if d["day"] <= str(today) and d.get(key) is not None
    }
    recent, usual = window(values, today, 7, 28)
    day = max(values, default=None)
    result = {
        "day": day,
        "value": values.get(day),
        "recent": mean(recent) if recent else None,
        "usual": None,
        "status": "open",
    }
    if len(recent) >= 5 and len(usual) >= 21:
        shift = (mean(recent) - mean(usual)) * ADVERSE[key]
        spread = stdev(usual)
        result.update(
            usual=mean(usual),
            status="outside" if spread and shift >= spread else "usual",
        )
    return result


def last_night(days, today):
    """Last night against the 28 dates before. None unless two signs agree."""
    by_day = {d["day"]: d for d in days}
    night = by_day.get(str(today), {})
    signs = []
    for key, adverse in NIGHT.items():
        usual = [
            by_day[day][key]
            for day in (str(today - i * DAY) for i in range(1, 29))
            if by_day.get(day, {}).get(key) is not None
        ]
        if night.get(key) is None or len(usual) < 21:
            continue
        spread = max(stdev(usual), NIGHT_SPREAD.get(key, 0))
        shift = (night[key] - mean(usual)) * adverse
        if spread and shift >= NIGHT_SHIFT * spread:
            signs.append({"key": key, "value": night[key], "usual": mean(usual)})
    return signs if len(signs) > 1 else None


def feeling(conn, today):
    """The latest self-rating from today or yesterday, and which part of it is poor."""
    row = conn.execute(
        """SELECT day,wellbeing,fatigue FROM check_ins
           WHERE day BETWEEN ? AND ? AND coalesce(wellbeing,fatigue) IS NOT NULL
           ORDER BY day DESC LIMIT 1""",
        (str(today - DAY), str(today)),
    ).fetchone()
    if not row:
        return None
    poor = {
        "wellbeing": (row["wellbeing"] or 5) <= 2,
        "fatigue": (row["fatigue"] or 1) >= 4,
    }
    return {**row, "poor": [key for key, flag in poor.items() if flag]}


def recovery(days, today, felt):
    readings = {key: nightly(days, key, today) for key in ADVERSE}
    states = [r["status"] for r in readings.values()]
    outside = states.count("outside")
    night = last_night(days, today)
    # A usual week never overrules a bad night or how the athlete feels.
    today_signs = bool(night) + bool(felt and felt["poor"])
    if outside + today_signs > 1:
        status = "watch"
    elif outside:
        status = "changed"
    elif "open" in states:
        status = "open"
    else:
        status = "mixed" if today_signs else "usual"
    return {
        "kind": "recovery",
        "status": status,
        "readings": readings,
        "night": night,
        "feeling": felt,
    }


def symptoms(conn, today):
    """Complaints rated in the last seven days. Level and direction both count."""
    dates = [str(today - i * DAY) for i in range(13, -1, -1)]
    ratings = {}
    for r in conn.execute(
        """SELECT o.day,o.region,o.symptom,o.level,
                  region.name || ' · ' || symptom.name AS name
           FROM symptom_days o JOIN recovery_labels region ON region.id=o.region
           JOIN recovery_labels symptom ON symptom.id=o.symptom
           WHERE o.day BETWEEN ? AND ?
           ORDER BY o.day DESC,o.level DESC,o.region,o.symptom""",
        (dates[0], dates[-1]),
    ):
        key = f"{r['region']}-{r['symptom']}"
        ratings.setdefault((key, r["name"]), {})[r["day"]] = r["level"]
    result = []
    for (key, name), levels in ratings.items():
        latest = next(iter(levels))
        if latest < dates[-7]:
            continue
        recent, before = window(levels, today, 3, 7)
        level = median(recent) if len(recent) >= 2 else None
        change = (
            level - median(before) if level is not None and len(before) >= 5 else None
        )
        if levels[latest] >= NOTABLE or (level or 0) >= NOTABLE or (change or 0) >= 1:
            status = "watch"
        elif level is None:
            status = "open"
        elif change is not None and change <= -1:
            status = "better"
        else:
            status = "low" if any(recent) else "clear"
        result.append(
            {
                "kind": "symptom",
                "status": status,
                "key": key,
                "name": name,
                "day": latest,
                "level": levels[latest],
                "change": change,
                "history": [{"day": day, "level": levels.get(day)} for day in dates],
            }
        )
    return result


def sport_rows(conn, days, today):
    end = last_completed_day(today)
    first, split = periods(end, DEFAULT_WEEKS)
    summary = period_progress(conn, days, first, split, end, SPORTS)
    counts = {
        sport: (sessions, last)
        for sport, sessions, last in conn.execute(
            """SELECT CASE WHEN sport LIKE '%football%' OR sport LIKE '%soccer%'
                           THEN 'football' ELSE sport END AS area,
                      count(*) FILTER (WHERE start>=? AND start<?), substr(max(start),1,10)
               FROM training_sessions WHERE start<? GROUP BY area""",
            (str(first), str(today), str(today + DAY)),
        )
    }
    measures = priorities.measures(conn)
    rows = {}
    for sport in (*SPORTS, "football"):
        sessions, last = counts.get(sport, (0, None))
        item = {"kind": "sport", "sport": sport, "sessions": sessions, "last": last}
        rows[sport] = item
        if sport == "football":
            # Participation only. No recorded measure describes football performance.
            item["status"] = "active"
        else:
            groups = summary["sports"][sport]
            if sport == "strength":
                item["exercise"] = exercise = measures["strengthExercise"]
                if exercise:
                    groups = [
                        g
                        for g in groups
                        if g["metric"] == "load" and g["event"] == exercise
                    ]
            if sport == "swimming":
                item["target"] = measures["swimDistance"]
                item["longest"] = max(
                    (
                        {
                            "id": s["id"],
                            "day": s["start"][:10],
                            "value": lap["distance"],
                        }
                        for s in selected_sessions(conn, sport, date.min, today)
                        for _, lap in freestyle_sets(s)
                    ),
                    key=lambda p: p["value"],
                    default=None,
                )
            level = None
            if sport in UNITS and last and not paused(last, today):
                level = same_effort(conn, days, sport, end)
            if level:
                del level["sessions"], level["windows"]
            if level and sport != "swimming":
                # Every steady run or ride counts, at one common heart rate.
                item.update(
                    highlight=level.pop("highlight"),
                    status=level.pop("status"),
                    level=level,
                )
                back = level["back"]
            else:
                returned = moments.sport_return(conn, days, sport, end)
                item.update(
                    highlight=highlight(groups),
                    status=performance(representative(groups, include_sparse=True)),
                    **{"return": returned},
                )
                back = returned and returned["day"] >= str(split)
                if level and level["status"] != "open":
                    # A faster swim can be a harder one, so equal effort decides.
                    item.update(status=level["status"], effort=level)
            if item["status"] == "open" and back:
                item["status"] = "returning"
        if not last:
            item["status"] = "none"
        elif paused(last, today):
            item["status"] = "paused"
    return rows


def overview(conn, days, today):
    goals = priorities.current(conn)
    rated = symptoms(conn, today)
    # An unrated priority stays visible as a gap, never as symptom-free.
    remaining = {
        "symptoms": rated or [{"kind": "symptoms", "status": "none"}],
        "recovery": [recovery(days, today, feeling(conn, today))],
        **{k: [row] for k, row in sport_rows(conn, days, today).items()},
    }
    rows = []
    for goal in goals:
        for topic in priorities.COMBINED.get(goal["area"], (goal["area"],)):
            rows += remaining.pop(topic, [])
    # Without a goal, only what has been recorded appears.
    rows += [r for group in remaining.values() for r in group if r["status"] != "none"]
    return {
        "asOf": str(last_completed_day(today)),
        "focus": goals[0]["goal"] if goals else None,
        "checkedIn": bool(
            conn.execute(
                # Ratings around a workout alone leave the day open.
                """SELECT 1 FROM check_ins WHERE day=:day
                     AND (coalesce(wellbeing,fatigue) IS NOT NULL OR notes!='')
                   UNION SELECT 1 FROM observations WHERE day=:day AND phase='daily'""",
                {"day": str(today)},
            ).fetchone()
        ),
        "training": training_board(conn, today, {r["key"]: r["name"] for r in rated}),
        "rows": rows,
    }
