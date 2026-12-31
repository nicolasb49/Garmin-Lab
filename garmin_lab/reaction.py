"""How one complaint moved the day after each kind of training. One rule for every view."""

from collections import defaultdict
from datetime import date, timedelta

from .strength_focus import strength_focus

DAY = timedelta(days=1)
REST = "rest"
GRID_DAYS = 14
HISTORY_DAYS = 84
# Strength comes first, split by what was trained. Unlisted sports follow by name.
KINDS = (
    "lower",
    "upper",
    "mixed",
    "strength",
    "swimming",
    "cycling",
    "running",
    "football",
)


def kind(sport, exercises):
    """A strength workout without recognisable exercises stays plain strength."""
    if sport == "strength":
        focus = strength_focus(exercises)
        return sport if focus == "unknown" else focus
    return "football" if "soccer" in sport or "football" in sport else sport


def ordered(kinds):
    """The same order in every view, so rows keep their place. Rest days come last."""
    rank = {name: i for i, name in enumerate(KINDS)}
    return sorted(kinds, key=lambda k: (k == REST, rank.get(k, len(KINDS)), k))


def all_levels(conn, end):
    """One value per complaint and day, including days before a view starts."""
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


def synced_days(conn, start, end):
    return {
        date.fromisoformat(r[0])
        for r in conn.execute(
            "SELECT day FROM days WHERE day BETWEEN ? AND ?", (str(start), str(end))
        )
    }


def reactions(levels, trained, synced, start, last):
    """Compare the rating after each training day with the one before it.

    levels holds one complaint's rating per date, trained the kinds per date. A date
    with several kinds counts for each of them. No rating after last is used.
    """
    groups = {}
    for before, level in levels.items():
        day, after = before + DAY, before + 2 * DAY
        if day < start or after > last or after not in levels:
            continue
        # Only a synced date without a session is a rest day.
        kinds = trained.get(day) or ({REST} if day in synced else ())
        change = levels[after] - level
        outcome = "worse" if change > 0 else "better" if change < 0 else "same"
        for name in kinds:
            group = groups.setdefault(
                name, {"days": 0, "worse": 0, "same": 0, "better": 0, "shared": 0}
            )
            group["days"] += 1
            group[outcome] += 1
            group["shared"] += len(kinds) > 1
    return groups


def training_board(conn, today, complaints):
    """Each kind of training on the last 14 days, and the main complaint the day after.

    complaints maps the keys that Overview lists to their names.
    """
    since = today - (HISTORY_DAYS - 1) * DAY
    dates = [today - i * DAY for i in range(GRID_DAYS - 1, -1, -1)]
    trained = defaultdict(set)
    # Zero marks a session without a recorded time, None a date without a session.
    seconds = defaultdict(lambda: dict.fromkeys(dates))
    for r in conn.execute(
        """SELECT substr(start,1,10) AS day,sport,duration,exercises
           FROM training_sessions WHERE start>=? AND start<? ORDER BY start,id""",
        (str(since), str(today + DAY)),
    ):
        day, name = date.fromisoformat(r["day"]), kind(r["sport"], r["exercises"])
        trained[day].add(name)
        if day >= dates[0]:
            row = seconds[name]
            row[day] = (row[day] or 0) + max(r["duration"] or 0, 0)
    synced = synced_days(conn, since, today)
    # Today can still bring a session, so it is not a rest day yet.
    for day in dates[:-1]:
        if day in synced and day not in trained:
            seconds[REST][day] = 0
    levels = {k: v for k, v in all_levels(conn, today).items() if k in complaints}
    main = main_complaint(levels, dates[0], today)
    after = reactions(levels[main], trained, synced, since, today) if main else {}
    return {
        "days": dates,
        "since": since,
        "complaint": {"key": main, "name": complaints[main]} if main else None,
        "rows": [
            {
                "kind": name,
                "seconds": list(seconds[name].values()),
                "after": after.get(name),
            }
            for name in ordered(seconds)
        ],
    }
