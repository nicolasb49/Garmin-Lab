"""Compare one matched benchmark across disjoint dates around a recorded break."""

from datetime import date

from ..moments import DAY, key, link, performance, returns
from ..progress import period_progress
from ..trends import representative
from .evidence import effort, fact


def comeback(conn, days, q):
    end = min(q.end, date.today() - DAY)
    rows = list(
        conn.execute(
            "SELECT id,sport,start,distance FROM training_sessions WHERE start>=? AND start<? ORDER BY start,id",
            (str(q.start - 366 * DAY), str(end + DAY)),
        )
    )
    matches = [
        r
        for r in returns(rows, days, q.start, end)
        if (not q.sport or r[0] == q.sport) and (not q.event or r[2] == q.start)
    ]
    if not matches:
        return
    sport, past, day, gap, _ = matches[-1]
    length = min(21, (end - day).days + 1)
    baseline = past - (length - 1) * DAY
    first_end = day + (length - 1) * DAY
    latest = end - (length - 1) * DAY
    lanes = ["performance", "time", "high", "sleep"]

    def groups(start, stop):
        return period_progress(conn, days, baseline, start, stop, (sport,))["sports"][
            sport
        ]

    early = groups(day, first_end)
    recent = groups(latest, end) if latest > first_end else []
    by_key = {tuple(key(g)): g for g in recent}
    eligible = [g for g in early if not q.benchmark or tuple(key(g)) == q.benchmark]
    common = [
        g for g in eligible if by_key.get(tuple(key(g)), {}).get("delta") is not None
    ]
    initial = representative(common) or representative(eligible)
    current = (
        by_key.get(tuple(key(initial)))
        if initial
        else representative(
            [g for g in recent if not q.benchmark or tuple(key(g)) == q.benchmark]
        )
    )
    href = link(sport, baseline, day, first_end, lanes, initial, "sport")
    title = "Return to " + sport
    yield fact(
        title,
        f"{gap} days without a recorded {sport} session. Return on {day}. "
        f"Baseline {baseline} – {past}. First period {day} – {first_end}.",
        href,
        [
            r["id"]
            for r in rows
            if r["sport"] == sport and r["start"][:10] in (str(past), str(day))
        ],
        kind="return",
        sport=sport,
        gap=gap,
        day=str(day),
        length=length,
    )
    for phase, g, start, stop in [
        ("early", initial, day, first_end),
        ("recent", current, latest, end),
    ]:
        if phase == "recent" and not recent:
            continue
        dest = link(sport, baseline, start, stop, lanes, g, "sport")
        label = f"{start} – {stop} vs {baseline} – {past}"
        if not g or g["delta"] is None:
            yield fact(
                label,
                "Too few comparable efforts under the same conditions.",
                dest,
                level="insufficient",
                kind="returnMissing",
                phase=phase,
            )
            continue
        reading = effort(g, sport, phase)
        text = performance(g)
        ids = [i for p in g["series"] for i in p["ids"]]
        if phase == "recent" and initial:
            reading["first"] = initial["current"]
            ids.extend(
                i for p in initial["series"] if p["day"] >= str(day) for i in p["ids"]
            )
            text += f" First period {day} – {first_end} · " + performance(initial)
        yield fact(label, text, dest, ids, **reading)

    if sport not in ("running", "cycling", "swimming") or not recent:
        return
    covered = {d["day"] for d in days} | {r["start"][:10] for r in rows}
    samples = []
    ids = []
    for start, stop in [(day, first_end), (latest, end)]:
        if not all(str(start + i * DAY) in covered for i in range(length)):
            return
        selected = [
            r
            for r in rows
            if r["sport"] == sport and str(start) <= r["start"][:10] <= str(stop)
        ]
        if not selected or any(
            not r["distance"] or r["distance"] < 0 for r in selected
        ):
            return
        samples.append(sum(r["distance"] for r in selected) / 1000 * 7 / length)
        ids.extend(r["id"] for r in selected)
    yield fact(
        "Weekly distance",
        f"{day} – {first_end} vs {latest} – {end} · {samples[0]:.1f} → {samples[1]:.1f} km/week.",
        link(sport, day, latest, end, ["time"], scope="sport"),
        ids,
        kind="distance",
        sport=sport,
        previous=samples[0],
        current=samples[1],
    )
