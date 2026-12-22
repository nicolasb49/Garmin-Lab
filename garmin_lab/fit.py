"""Parse Garmin originals in memory. Keep GPS only inside the private original."""

import zipfile
from datetime import datetime, timedelta
from io import BytesIO
from math import isfinite

import fitdecode
from fitdecode import profile

from .metrics import active_integral, exposure


def number(*values):
    return next(
        (v for v in values if isinstance(v, (int, float)) and isfinite(v) and v >= 0),
        None,
    )


def clean(values):
    return {key: v for key, v in values.items() if v is not None}


def sport_name(value):
    text = str(value).lower()
    for sport, variants in {
        "strength": ("strength", "weight_training"),
        "swimming": ("swim",),
        "cycling": ("cycl", "biking", "bike", "bmx"),
        "running": ("running", "treadmill", "run_"),
    }.items():
        if any(v in text for v in variants):
            return sport
    return text if text not in ("", "none") else "other"


def unpack(blob):
    if not zipfile.is_zipfile(BytesIO(blob)):
        return [blob] if blob[8:12] == b".FIT" else []
    with zipfile.ZipFile(BytesIO(blob)) as archive:
        files = [
            f
            for f in archive.infolist()
            if f.filename.lower().endswith(".fit")
            and not f.filename.startswith("__MACOSX/")
        ]
        if sum(f.file_size for f in files) > 128 * 1024**2:
            raise ValueError("Oversized original")
        return [archive.read(f) for f in files]


def exercise_name(row):
    """Use only the first paired FIT category/subtype. Never merge by category alone."""

    def first(value):
        if isinstance(value, (tuple, list)):
            return value[0] if value else None
        return value

    category = first(row.get("category"))
    if isinstance(category, int):
        category = profile.FIELD_TYPES["exercise_category"].enum.get(category)
    subtype = first(row.get("category_subtype"))
    choices = profile.FIELD_TYPES.get(f"{category}_exercise_name")
    if choices and choices.enum and subtype in choices.enum:
        return choices.enum[subtype]
    return None


def parse_fit(blob):
    rows = {key: [] for key in ("session", "record", "event", "lap", "set", "length")}
    with fitdecode.FitReader(
        BytesIO(blob),
        check_crc=fitdecode.CrcCheck.RAISE,
        error_handling=fitdecode.ErrorHandling.RAISE,
    ) as fit:
        for frame in fit:
            if isinstance(frame, fitdecode.FitDataMessage) and frame.name in rows:
                rows[frame.name].append(
                    {f.name: f.value for f in frame.fields if f.value is not None}
                )
    if not rows["session"]:
        raise ValueError("Missing FIT session")
    return split_sessions(rows)


def split_sessions(rows):
    sessions = sorted(rows["session"], key=lambda s: s["start_time"])
    output = []
    for i, session in enumerate(sessions):
        start = session["start_time"]
        elapsed = number(
            session.get("total_elapsed_time"), session.get("total_timer_time")
        )
        if not isinstance(start, datetime) or elapsed is None:
            raise ValueError("Invalid FIT time bounds")
        end = start + timedelta(seconds=elapsed)
        next_start = sessions[i + 1]["start_time"] if i + 1 < len(sessions) else None

        def inside(t, start=start, end=end, next_start=next_start):
            return (
                isinstance(t, datetime)
                and start <= t <= end
                and (not next_start or t < next_start)
            )

        sport = sport_name(session.get("sport"))
        if session.get("sub_sport") == "strength_training":
            sport = "strength"
        points = {}
        for row in rows["record"]:
            stamp = row.get("timestamp")
            if not inside(stamp):
                continue
            hr = number(row.get("heart_rate"))
            cadence = number(row.get("cadence"))
            if cadence is not None and sport == "running":
                cadence = 2 * (cadence + (number(row.get("fractional_cadence")) or 0))
            item = clean(
                {
                    "t": (stamp - start).total_seconds(),
                    "hr": hr if hr and 30 <= hr <= 240 else None,
                    "power": number(row.get("power")),
                    "cadence": cadence,
                    "speed": number(row.get("enhanced_speed"), row.get("speed")),
                    "elevation": next(
                        (
                            v
                            for v in [row.get("enhanced_altitude"), row.get("altitude")]
                            if isinstance(v, (int, float)) and isfinite(v)
                        ),
                        None,
                    ),
                    "distance": number(row.get("distance")),
                }
            )
            points.setdefault(stamp, item)
        series = [points[t] for t in sorted(points)]
        events = [e for e in rows["event"] if inside(e.get("timestamp"))]
        histogram, gaps = exposure(
            series,
            events,
            start.timestamp(),
            end.timestamp(),
            mark_pauses=sport in ("running", "cycling"),
        )
        pool = number(session.get("pool_length")) if sport == "swimming" else None
        laps = []
        for kind in ("lap", "set", "length"):
            for lap in rows.get(kind, []):
                t = lap.get("start_time", lap.get("timestamp"))
                if inside(t):
                    laps.append(
                        clean(
                            {
                                "kind": kind,
                                "t": (t - start).total_seconds(),
                                "type": str(
                                    lap.get("intensity")
                                    or lap.get("set_type")
                                    or lap.get("length_type")
                                    or lap.get("lap_trigger")
                                    or kind
                                ),
                                "duration": number(
                                    lap.get("total_timer_time"),
                                    lap.get("duration"),
                                    lap.get("total_elapsed_time"),
                                ),
                                "distance": number(lap.get("total_distance")),
                                "hr": number(lap.get("avg_heart_rate")),
                                "power": number(lap.get("avg_power")),
                                "reps": number(lap.get("repetitions")),
                                "weight": number(lap.get("weight")),
                                "strokes": number(
                                    lap.get("total_strokes"), lap.get("total_cycles")
                                )
                                if sport == "swimming"
                                else None,
                            }
                        )
                    )
                    if kind == "set" and (exercise := exercise_name(lap)):
                        laps[-1]["exercise"] = exercise
                    if sport == "swimming" and kind in ("length", "lap"):
                        part = laps[-1]
                        if kind == "length":
                            part["type"] = str(lap.get("length_type", "unknown"))
                            if part["type"] == "active" and pool:
                                part["distance"] = pool
                            elif part["type"] == "idle":
                                part.pop("distance", None)
                                part.pop("strokes", None)
                        elif lap.get("num_active_lengths") == 0:
                            part["type"] = "idle"
                        if part["type"] != "idle":
                            if lap.get("swim_stroke"):
                                part["stroke"] = str(lap["swim_stroke"])
                            if (
                                kind == "length"
                                and part["type"] == "active"
                                and part.get("duration")
                                and part.get("distance")
                            ):
                                part["pace"] = 100 * part["duration"] / part["distance"]
        stats = clean(
            {
                "hr": number(session.get("avg_heart_rate")),
                "maxHr": number(session.get("max_heart_rate")),
                "power": number(session.get("avg_power")),
                "np": number(session.get("normalized_power")),
                "ascent": number(session.get("total_ascent")),
                "calories": number(session.get("total_calories")),
                "cadence": number(session.get("avg_cadence")),
                "strokes": number(session.get("total_cycles"))
                if sport == "swimming"
                else None,
                "gaps": gaps,
            }
        )
        if sport in ("running", "cycling"):
            stats["variant"] = str(session.get("sub_sport") or sport)
            if span := number(session.get("total_elapsed_time")):
                stats["elapsedTime"] = span
            temp = session.get("avg_temperature")
            if isinstance(temp, (float, int)) and isfinite(temp):
                stats["temperature"] = temp
            timer = session.get("total_timer_time")
            if timer and elapsed - timer > 2:
                # A stop at the very end does not account for a missing mid-run pause.
                active, _ = active_integral(
                    [end.timestamp()], events, start.timestamp(), end.timestamp()
                )
                if abs(active[0] - timer) > 2:
                    stats["unlocatedPause"] = True
        if sport == "swimming":
            stats.update(
                clean(
                    {
                        "poolLength": pool,
                        "activeLengths": number(session.get("num_active_lengths")),
                        "elapsedTime": number(session.get("total_elapsed_time")),
                        "movingTime": number(session.get("total_moving_time")),
                    }
                )
            )
        if sport == "running" and "cadence" in stats:
            stats["cadence"] *= 2
        output.append(
            {
                "start": start,
                "sport": sport,
                "duration": number(session.get("total_timer_time"), elapsed),
                "distance": number(session.get("total_distance")),
                "stats": stats,
                "histogram": histogram,
                "series": series,
                "laps": laps,
            }
        )
    return output
