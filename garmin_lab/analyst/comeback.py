"""Compare one matched benchmark across disjoint dates around a recorded break."""

from ..moments import (
    DAY,
    RETURN_LANES,
    latest_return,
    link,
    performance,
    return_windows,
)
from .evidence import effort, fact


def comeback(conn, days, q):
    end = q.end
    rows, match = latest_return(
        conn, days, q.start, end, q.sport, at_start=bool(q.event)
    )
    if not match:
        return
    sport, past, day, gap, _ = match
    windows = return_windows(conn, days, sport, past, day, end, q.benchmark)
    baseline, first_end, latest = windows.baseline, windows.first_end, windows.latest
    initial, current = windows.initial, windows.current
    length = (first_end - day).days + 1
    href = link(sport, baseline, day, first_end, RETURN_LANES, initial, "sport")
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
        if phase == "recent" and not windows.has_recent:
            continue
        dest = link(sport, baseline, start, stop, RETURN_LANES, g, "sport")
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

    if sport not in ("running", "cycling", "swimming") or not windows.has_recent:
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
