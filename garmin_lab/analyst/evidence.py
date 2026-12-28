"""Recompute evidence from a consistent SQLite snapshot, never from browser-supplied values."""

import json
from collections import Counter, defaultdict
from datetime import date
from statistics import median
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import Field, model_validator

from .. import bricks, db, priorities
from ..brick_metrics import analyse
from ..insights import engine
from ..insights.catalog import Query, Settings, measures
from ..insights.data import prepare
from ..metrics import rows_for
from ..moments import (
    DAY,
    SPORTS,
    discover,
    key,
    link,
    performance,
    value,
)
from ..planning import Input
from ..progress import period_progress
from ..review import DEFAULT_WEEKS, compare_periods, last_completed_day
from ..trends import representative

router = APIRouter(prefix="/api/analyst")
Sport = Literal["", "running", "cycling", "strength", "swimming"]
Topic = Literal[
    "overview",
    "chart",
    "volume",
    "ftp",
    "performance",
    "training",
    "return",
    "before",
    "recovery",
    "bricks",
    "goals",
    "symptoms",
    "insight",
    "weekly",
    "sessions",
]
Range = tuple[float | None, float | None]


class Filters(Input):
    duration: Range = (None, None)
    intensity: Range = (None, None)
    transition: Range = (None, None)
    distance: Range = (None, None)
    temperature: bool = False
    run: str = Field(default="", max_length=100)


def default_days(topic):
    # Comparisons automatically add a preceding window of the same length.
    days = DEFAULT_WEEKS * 7
    if topic == "weekly":
        return 7
    if topic in (
        "insight",
        "symptoms",
        "bricks",
        "return",
        "before",
        "ftp",
        "sessions",
    ):
        return days
    return days // 2


class Focus(Input):
    topic: Topic = "overview"
    sport: Sport = ""
    end: date = Field(default_factory=last_completed_day)
    start: date | None = None
    previous: date | None = None
    benchmark: tuple[str, str, str, str] | None = None
    filters: Filters = Field(default_factory=Filters)
    query: Query | None = None
    automatic: bool = False
    weekday: int | None = Field(default=None, ge=0, le=6)
    event: str = Field(default="", max_length=120)
    metric: str = Field(default="", max_length=120)
    all_sports: bool = False
    exposure: str = Field(default="", max_length=100)
    weekly: bool = False
    lanes: list[str] = Field(default_factory=list, max_length=24)

    @model_validator(mode="after")
    def limits(self):
        if self.end > date.today() or self.end.year < 1990:
            raise ValueError("Choose a date through today.")
        if self.start is None:
            self.start = self.end - (default_days(self.topic) - 1) * DAY
        n = (self.end - self.start).days + 1
        if n < 1 or n > 1820 or self.start.year < 1990:
            raise ValueError("Choose between one day and five years.")
        if self.previous is None:
            self.previous = self.start - n * DAY
        if self.previous.year < 1980 or self.previous + n * DAY > self.start:
            raise ValueError("Use non-overlapping comparison periods.")
        return self


def fact(title, text, href, ids=(), level="observed", *, kind="missing", **data):
    return {
        "title": title,
        "text": text,
        "link": href,
        "ids": list(dict.fromkeys(ids))[:40],
        "level": level,
        "reading": {"kind": kind, **data},
    }


def effort(g, sport, phase="comparison"):
    """Keep the original numeric inputs separate from labels and formatted evidence."""
    return dict(
        kind="effort",
        sport=sport,
        phase=phase,
        **{
            k: g[k]
            for k in (
                "metric",
                "event",
                "condition",
                "unit",
                "before",
                "after",
                "window",
                "previous",
                "current",
            )
        },
    )


def matches_filters(p, by_id, f):
    def inside(pair, x):
        lo, hi = pair
        return (lo is None or x is not None and x >= lo) and (
            hi is None or x is not None and x <= hi
        )

    r = by_id[p["ride"]]
    return (
        (not f.run or p["run"] == f.run)
        and inside(f.duration, r.timer / 60 if r.timer else None)
        and inside(f.intensity, p["intensity"])
        and inside(
            f.transition, p["transition"] / 60 if p["transition"] is not None else None
        )
        and inside(
            f.distance,
            by_id[p["run"]].distance / 1000 if by_id[p["run"]].distance else None,
        )
    )


def brick_facts(conn, q):
    legs, pairs, options, alone = bricks.pairings(conn)
    by_id = {s.id: s for s in legs}
    pairs = [p for p in pairs if q.start <= by_id[p["run"]].start.date() <= q.end]
    result = analyse(conn, legs, pairs, options, alone, q.filters.temperature)
    active = [
        p
        for p in result["pairs"]
        if "splits" in p and matches_filters(p, by_id, q.filters)
    ]
    conditions = []
    for label, bounds, unit in (
        ("Ride", q.filters.duration, "min"),
        ("Intensity", q.filters.intensity, "% FTP"),
        ("Transition", q.filters.transition, "min"),
        ("Run", q.filters.distance, "km"),
    ):
        lo, hi = bounds
        if lo is not None or hi is not None:
            span = (
                f"{lo:g}–{hi:g}"
                if lo is not None and hi is not None
                else (f"≥{lo:g}" if lo is not None else f"≤{hi:g}")
            )
            suffix = unit if unit.startswith("%") else " " + unit
            conditions.append(f"{label} {span}{suffix}")
    if q.filters.temperature:
        conditions.append("Matched temperature")
    selection = " · ".join(conditions)
    yield fact(
        "Bike to run",
        (selection + ". " if selection else "")
        + f"{len(active)} linked brick{'s' if len(active) != 1 else ''} in this selection. Only matched runs contribute pace differences.",
        "#bricks",
        [s for p in active for s in (p["ride"], p["run"])],
        "observed" if active else "insufficient",
        kind="bricks",
        count=len(active),
        filters=selection,
    )
    for name, pick, unit in (
        ("Steady pace", lambda p: p["pace"], "s/km"),
        ("Opening kilometre", lambda p: next(iter(p["splits"]), None), "s/km"),
        ("HR at similar pace", lambda p: p["pulse"], "bpm"),
    ):
        daily = defaultdict(list)
        ids = []
        for p in active:
            m = pick(p)
            if not m or m["difference"] is None:
                continue
            daily[by_id[p["run"]].start.date()].append(m["difference"])
            ids.extend([p["ride"], p["run"], *m["ids"]])
        n = len(daily)
        if n >= 3:
            delta = median(median(v) for v in daily.values())
            higher, lower = (
                ("slower", "faster") if unit == "s/km" else ("higher", "lower")
            )
            comparison = (
                f"{abs(delta):.1f} {unit} {higher if delta > 0 else lower}"
                if round(delta, 1)
                else "unchanged"
            )
            yield fact(
                name,
                f"After cycling vs standalone runs · {comparison} (median across {n} matched days).",
                "#bricks",
                ids,
                kind="brick",
                metric=name,
                unit=unit,
                count=n,
                delta=delta,
            )
        elif active:
            yield fact(
                name,
                f"{n} matching days. A typical difference requires three.",
                "#bricks",
                ids,
                "insufficient",
                kind="brick",
                metric=name,
                unit=unit,
                count=n,
            )
    if active:
        p = active[0]
        m = p["pace"]
        intensity = (
            f"{p['intensity']:.1f}% FTP"
            if p["intensity"] is not None
            else "Intensity unavailable"
        )
        delta = (
            f"{m['difference']:+.1f} s/km vs {m['days']} standalone dates."
            if m and m["difference"] is not None
            else p["reason"]
        )
        yield fact(
            "Latest selected brick",
            f"{by_id[p['run']].start.date()} · {intensity}. {delta}",
            "#bricks",
            [p["ride"], p["run"]],
            kind="detail",
        )


def insight_facts(conn, q):
    if q.end >= date.today():
        raise ValueError("Insights require completed dates.")
    data = prepare(conn, q.start, q.end)
    settings = Settings.model_validate(db.get(conn, "insight_settings", {}))
    if q.query:
        x, y = measures(data)
        if q.query.x not in x or q.query.y not in y:
            raise ValueError("Unknown or unavailable measurements.")
    if q.query and not q.automatic:
        results = [engine.evaluate(data, q.query, settings)]
    else:
        results = engine.screen(data, settings)
        if q.query:
            results = [r for r in results if r["query"] == q.query.model_dump()]
        elif q.topic == "symptoms":
            results = [r for r in results if r["topic"] == "symptoms"]
        results.sort(key=lambda r: (r["status"] == "insufficient", -r["n"]))
    if not results:
        yield fact(
            "No paired observations",
            "No matching question for these dates.",
            "#insights",
            level="insufficient",
        )
    for r in results[:3]:
        text = f"{r['n']} paired dates · {r['timing']}. "
        if r["status"] == "insufficient":
            text += r["reason"]
        else:
            lo, hi = r["interval"]
            text += f"Adjusted difference {r['effect']:+.2f} {r['yUnit']} (interval {lo:.2f} to {hi:.2f}). Association only."
        yield fact(
            r["title"],
            text,
            "#insights",
            [i for row in r["rows"] for i in row["ids"]],
            r["status"],
            kind="insight",
            minimum=settings.minimum,
            **{
                k: r.get(k)
                for k in ("xName", "yName", "yUnit", "n", "interval", "effect", "query")
            },
        )


def symptom_facts(conn, q):
    rows = conn.execute(
        """SELECT region,symptom,r.name AS area,s.name AS label,
        COUNT(*) AS n,MAX(peak) AS peak,SUM(peak=0) AS zeros FROM
        (SELECT region,symptom,day,MAX(level) AS peak FROM observations
        WHERE day BETWEEN ? AND ? GROUP BY region,symptom,day) o
        JOIN recovery_labels r ON r.id=region JOIN recovery_labels s ON s.id=symptom
        GROUP BY region,symptom ORDER BY n DESC,region,symptom""",
        (str(q.start), str(q.end)),
    )
    for r in rows:
        k = f"symptom-{r['region']}-{r['symptom']}"
        if q.metric.startswith("symptom-") and q.metric != k:
            continue
        yield fact(
            r["area"] + " · " + r["label"],
            f"{r['n']} rated days, {r['zeros']} with a daily peak of zero. Highest recorded rating {r['peak']}/10. Missing days are unknown.",
            link("", q.previous, q.start, q.end, [k, "time", "sleep"]),
            kind="symptom",
            count=r["n"],
            zeros=r["zeros"],
            peak=r["peak"],
        )


def previous_days(group, points, rows, days, sport, dest):
    """Rank daily medians within a single benchmark and describe the selected dates."""
    data = {r["day"]: r for r in days}
    activities = defaultdict(list)
    for r in rows:
        activities[r["start"][:10]].append(r)
    sleep = []
    recorded = Counter()
    empty = 0
    details = []
    for p in points[:5]:
        d = str(date.fromisoformat(p["day"]) - DAY)
        prior = activities[d]
        recorded.update({r["sport"] for r in prior})
        if not prior and d in data:
            empty += 1
        context = ", ".join(
            f"{r['sport']} {value(r['duration'], 'seconds')}" for r in prior
        ) or ("No recorded sessions" if d in data else "Coverage unknown")
        night = data.get(p["day"], {}).get("sleep")
        if night is not None:
            sleep.append(night)
        details.append(
            fact(
                f"{p['day']} · {group['event']}",
                f"{value(p['value'], group['unit'])} · {group['condition']}. Previous day · {context}. Sleep · {value(night, 'seconds')}.",
                dest,
                [*p["ids"], *[r["id"] for r in prior]],
                kind="detail",
            )
        )
    n = len(details)
    if not n:
        return
    summary = [
        f"Strongest {n} of {len(points)} matching dates · {group['event']} · {group['condition']}."
    ]
    if recorded:
        summary.append(
            "Previous days with training · "
            + ", ".join(f"{k} {v}/{n}" for k, v in recorded.most_common())
            + "."
        )
    if empty:
        summary.append(f"No session recorded on {empty}/{n} previous days.")
    if sleep:
        summary.append(
            f"Median sleep {value(median(sleep), 'seconds')} across {len(sleep)}/{n} nights."
        )
        if len(sleep) > 1 and len(set(sleep)) == 1:
            summary.append("Recorded sleep was identical on these nights.")
    yield fact(
        f"{sport.title()} · preceding days",
        " ".join(summary),
        dest,
        [i for f in details for i in f["ids"]],
        kind="before",
        count=n,
        total=len(points),
        sport=sport,
        training=dict(recorded),
        empty=empty,
        nights=len(sleep),
        sleep=median(sleep) if sleep else None,
    )
    yield from details


def training_facts(conn, days, q):
    a, b, c = q.previous, q.start, q.end
    sport = q.sport
    selected = (sport,) if sport else SPORTS
    rows = list(rows_for(conn, a, c))
    with_efforts = q.topic in ("performance", "overview", "before") and (
        not q.lanes or "performance" in q.lanes
    )
    block = (
        period_progress(conn, days, a, b, c, selected)
        if with_efforts
        else compare_periods(rows, days, a, b, c)
    )
    latest = [r for r in rows if str(b) <= r["start"][:10] <= str(c)]
    href = link(
        sport,
        a,
        b,
        c,
        ["time", "performance", "high", "sleep", "hrv"],
        scope="sport" if sport and not q.all_sports else "all",
    )
    if q.topic in ("goals", "weekly", "overview"):
        targets = priorities.measures(conn)
        for goal in priorities.current(conn)[: 3 if q.topic == "goals" else 1]:
            area = goal["area"]
            relevant = priorities.COMBINED.get(area, (area,))
            if area in ("health", "symptoms", "recovery"):
                n = conn.execute(
                    "SELECT COUNT(DISTINCT day) FROM observations WHERE day BETWEEN ? AND ?",
                    (str(b), str(c)),
                ).fetchone()[0]
                body = f"{n} days with symptom ratings. Unrated days are unknown."
            else:
                count = sum(
                    r["sport"] in relevant
                    or area == "football"
                    and ("soccer" in r["sport"] or "football" in r["sport"])
                    for r in latest
                )
                body = (
                    f"{count} recorded sessions in this area."
                    if area != "general"
                    else "No sport mapping for this goal."
                )
                if area == "swimming" and targets["swimDistance"] is not None:
                    body += (
                        f" Continuous freestyle target: {targets['swimDistance']} m."
                    )
                if area == "strength" and targets["strengthExercise"]:
                    body += f" Selected exercise: {targets['strengthExercise']}."
            yield fact(
                "Priority · " + goal["goal"],
                body,
                "#settings",
                kind="priority",
                area=area,
                goal=goal["goal"],
                count=n if area in ("health", "symptoms", "recovery") else count,
            )
    if with_efforts:
        for s in selected:
            groups = [
                g
                for g in block["sports"][s]
                if g["category"] in ("performance", "efficiency")
            ]
            g = (
                next((x for x in groups if tuple(key(x)) == q.benchmark), None)
                if q.benchmark
                else representative(groups, include_sparse=True)
            )
            if not g:
                if sport:
                    yield fact(
                        "No comparable efforts",
                        "The selected conditions have no qualifying measurements.",
                        href,
                        level="insufficient",
                        kind="missing",
                        sport=s,
                    )
                continue
            dest = link(
                s,
                a,
                b,
                c,
                ["performance", "time", "high", "sleep", "hrv"],
                g,
                "all" if q.all_sports else "sport",
            )
            if q.topic != "before":
                enough = g["delta"] is not None
                summary = (
                    performance(g)
                    if enough
                    else f"{g['event']} · {g['condition']} · {g['before']} earlier and {g['after']} recent days. Need {g['window']} per period."
                )
                yield fact(
                    s.title() + " · " + g["metric"],
                    summary,
                    dest,
                    [i for p in g["series"] for i in p["ids"]],
                    "observed" if enough else "insufficient",
                    **effort(g, s),
                )
            if q.topic == "before":
                valid = [
                    p
                    for p in g["series"]
                    if p["day"] >= str(b)
                    and (
                        q.weekday is None
                        or date.fromisoformat(p["day"]).weekday() == q.weekday
                    )
                ]
                valid.sort(
                    key=lambda p: p["value"], reverse=g["unit"] not in ("pace", "swim")
                )
                yield from previous_days(g, valid, rows, days, s, dest)
    if q.topic == "sessions":
        for r in reversed(
            [
                r
                for r in latest
                if (not sport or r["sport"] == sport)
                and (
                    q.weekday is None
                    or date.fromisoformat(r["start"][:10]).weekday() == q.weekday
                )
            ][-8:]
        ):
            yield fact(
                r["sport"].title(),
                r["start"][:10] + " · " + value(r["duration"], "seconds"),
                href,
                [r["id"]],
                kind="session",
                day=r["start"][:10],
                duration=r["duration"],
                sport=r["sport"],
            )
        return
    if q.topic not in ("recovery", "before") and (not q.lanes or "time" in q.lanes):
        for k in (
            ["time"]
            if (sport and q.all_sports) or (q.lanes and not sport)
            else [sport]
            if sport
            else ["time", *SPORTS]
        ):
            change = block["changes"][k]
            subset = [r for r in latest if k == "time" or r["sport"] == k]
            if k != "time" and not subset and not change["previous"] and not sport:
                continue
            if change["delta"] is not None:
                text = f"{value(change['previous'], 'seconds')} → {value(change['current'], 'seconds')} · {len(subset)} recent sessions."
            else:
                text = f"{len(subset)} recent sessions. Time comparison unavailable due to incomplete coverage or duration."
            yield fact(
                "All training" if k == "time" else k.title() + " time",
                text,
                href,
                [r["id"] for r in subset],
                "observed" if change["delta"] is not None else "insufficient",
                kind="training",
                sport=k,
                previous=change["previous"],
                current=change["current"],
                count=len(subset),
            )
    if q.topic in ("recovery", "weekly", "overview", "training", "performance"):
        for k, label, unit in (
            ("hrv", "Overnight HRV", "ms"),
            ("sleep", "Sleep", "seconds"),
            ("resting", "Resting HR", "bpm"),
        ):
            if q.lanes and k not in q.lanes:
                continue
            m = block["recovery"][k]
            if m["delta"] is not None:
                yield fact(
                    label,
                    f"{value(m['previous'], unit)} → {value(m['current'], unit)} · {m['pairs']} weekday pairs.",
                    link(sport, a, b, c, [k, "time", "high"]),
                    kind="recovery",
                    metric=k,
                    previous=m["previous"],
                    current=m["current"],
                    pairs=m["pairs"],
                    unit=unit,
                )
            elif q.topic == "recovery" or q.lanes:
                yield fact(
                    label,
                    f"Only {m['pairs']} weekday pairs. Requires 75% coverage.",
                    href,
                    level="insufficient",
                    kind="recovery",
                    metric=k,
                    pairs=m["pairs"],
                    unit=unit,
                )
    if q.topic == "recovery":
        yield from symptom_facts(conn, q)


def collect(conn, q):
    if q.topic == "bricks":
        return brick_facts(conn, q)
    if q.topic == "insight":
        return insight_facts(conn, q)
    if q.topic == "symptoms":
        return [*symptom_facts(conn, q), *insight_facts(conn, q)]
    days = [
        {"day": r["day"], **json.loads(r["metrics"])}
        for r in conn.execute("SELECT day,metrics FROM days")
    ]
    from .charts import chart, ftp

    if q.topic == "ftp":
        return ftp(conn, q)
    if q.topic in ("chart", "volume"):
        return chart(conn, days, q)
    from .comeback import comeback

    if q.topic == "return":
        return comeback(conn, days, q)
    if q.lanes:
        primary = list(training_facts(conn, days, q))
        extra = list(
            chart(
                conn,
                days,
                q.model_copy(
                    update={
                        "sport": "" if q.all_sports else q.sport,
                        "lanes": [
                            l
                            for l in q.lanes
                            if l
                            not in ("sleep", "hrv", "resting", "time", "performance")
                        ],
                    }
                ),
            )
        )
        highlighted = []
        if q.event.startswith("Return to "):
            highlighted = list(comeback(conn, days, q))
            if highlighted:
                primary = [r for r in primary if r["reading"]["kind"] != "effort"]
        elif q.event:
            for e in discover(conn, days, q.start, q.end):
                if (
                    e["title"] == q.event
                    and e["day"] == str(q.start)
                    and e["end"] == str(q.end)
                    and e["previous"] == str(q.previous)
                    and e["sport"] == q.sport
                ):
                    if "share" in e:
                        highlighted.append(
                            fact(
                                e["title"],
                                e["text"],
                                e["link"],
                                kind="share",
                                sport=e["sport"],
                                **e["share"],
                            )
                        )
                    else:
                        # Use the recomputed values for the highlighted Timeline row.
                        metric = e["metric"]
                        selected = {"time": "training", "performance": "effort"}.get(
                            metric
                        )
                        rows = [*primary, *extra]
                        rows.sort(
                            key=lambda f: (
                                not (
                                    f["reading"]["kind"] == selected
                                    or f["reading"].get("metric") == metric
                                )
                            )
                        )
                        return rows
                    break
        return [*highlighted, *primary, *extra]
    return training_facts(conn, days, q)


def report(conn, q):
    facts = list(collect(conn, q))
    if not facts:
        facts = [
            fact(
                "No matching records",
                "Try a longer period or different conditions.",
                "#timeline",
                level="insufficient",
                kind="missing",
                sport=q.sport,
            )
        ]
    return {
        "focus": q.model_dump(mode="json"),
        "facts": [dict(f, id=f"F{i + 1}") for i, f in enumerate(facts)],
    }


@router.post("/evidence")
def evidence(q: Focus):
    with db.connect() as conn:
        conn.execute("BEGIN")
        try:
            return report(conn, q)
        except ValueError as exc:
            raise HTTPException(
                422, "Unsupported comparison for these dates or conditions."
            ) from exc
