"""Personal API wellness feeds, checkpointed by calendar window."""

import json
import zlib
from datetime import UTC, date, datetime, timedelta

from .activities import issue
from .db import encode, now
from .garmin import GarminError

DAY = timedelta(days=1)
EPOCH = date(1989, 12, 31)
RANGES = {
    "Daily summaries": ("/usersummary-service/v2/dailysummaries", 360),
    "Weight": ("/weight-service/weight/all/{a}/{b}", 360),
    "Weight goals": ("/goal-service/goal/user/effective/weightgoal/{a}/{b}", 28),
    "Weight summaries": ("/weight-service/weight/range/{a}/{b}", 28),
    "VO₂ max": ("/metrics-service/metrics/maxmet/daily/{a}/{b}", 28),
    "Sleep": ("/sleep-service/sleep/dailySleepSummariesByDate", 28),
    "HRV": ("/hrv-service/hrv/daily/{a}/{b}", 28),
    "Body Battery": ("/wellness-service/wellness/bodyBattery/reports/daily", 28),
    "Hydration": ("/usersummary-service/stats/hydration/daily/{a}/{b}", 28),
    "Steps": ("/usersummary-service/stats/steps/daily/{a}/{b}", 28),
    "Stress": ("/usersummary-service/stats/stress/daily/{a}/{b}", 28),
    "Wellness activities": (
        "/wellnessactivity-service/activity/summary/range/{a}/{b}",
        28,
    ),
}
# Measures where Garmin reports a real zero.
ZERO = {"steps", "stress", "charged", "drained", "hydration", "awake", "sleepStress"}
SINGLE = {
    "Profile": ("/userprofile-service/userprofile/settings", {}),
    "Heart rate zones": (
        "/biometric-service/heartRateZones/v2",
        {"generateDefaults": "false"},
    ),
    "Activity types": ("/activity-service/activity/activityTypes/simple", {}),
}


def windows(first, last, size):
    """Fixed boundaries let us reuse completed history when today advances."""
    while last >= first:
        a = max(first, last - timedelta(days=(last - EPOCH).days % size))
        yield a, last
        last = a - DAY


def fields(kind, data):
    if not data or kind in (
        "Weight goals",
        "Weight summaries",
        "Stress",
        "Wellness activities",
    ):
        return
    if kind == "Daily summaries":
        data = data["data"]
    elif kind == "HRV":
        data = data.get("hrvSummaries") or []
    if not isinstance(data, list):
        raise TypeError("Unexpected wellness response")
    for row in data:
        if kind == "VO₂ max":
            for key, metric in [
                ("generic", "vo2"),
                ("cycling", "bikeVo2"),
                ("rowing", "rowVo2"),
            ]:
                item = row.get(key)
                if item:
                    yield (
                        item["calendarDate"],
                        {
                            metric: item.get("vo2MaxPreciseValue")
                            or item.get("vo2MaxValue")
                        },
                    )
            continue
        d = row.get("calendarDate") or row.get("date")
        if not d:
            # Garmin can append undated nextSleepNeed metadata to a range.
            if kind == "Sleep" and not any(
                row.get(k) is not None
                for k in ("sleepTimeSeconds", "sleepStartTimestampGMT", "sleepScores")
            ):
                continue
            raise ValueError("Missing calendar date")
        if kind == "Daily summaries":
            hr = row.get("heartRate") or {}
            bb = row.get("bodyBattery") or {}
            yield (
                d,
                {
                    "resting": hr.get("restingValue"),
                    "heartMax": hr.get("maxValue"),
                    "battery": bb.get("latestValue"),
                    "batteryHigh": bb.get("maxValue"),
                    "stress": (row.get("stress") or {}).get("avgLevel"),
                    "spo2": (row.get("pulseOx") or {}).get("avgValue"),
                    "steps": ((row.get("movement") or {}).get("steps") or {}).get(
                        "value"
                    ),
                    "hydration": (row.get("hydration") or {}).get(
                        "consumedInFractionalMl"
                    ),
                },
            )
        elif kind == "Sleep":
            yield (
                d,
                {
                    "sleep": row.get("sleepTimeSeconds"),
                    "score": ((row.get("sleepScores") or {}).get("overall") or {}).get(
                        "value"
                    ),
                    "respiration": row.get("averageRespirationValue"),
                    "awake": row.get("awakeSleepSeconds"),
                    "sleepStress": row.get("avgSleepStress"),
                },
            )
        elif kind == "HRV":
            yield d, {"hrv": row.get("lastNightAvg"), "hrvWeek": row.get("weeklyAvg")}
        elif kind == "Weight":
            yield d, {"weight": row.get("weight")}
        elif kind == "Steps":
            yield d, {"steps": row.get("totalSteps")}
        elif kind == "Hydration":
            yield d, {"hydration": row.get("valueInML")}
        elif kind == "Body Battery":
            yield d, {"charged": row.get("charged"), "drained": row.get("drained")}


def save(db, kind, a, b, data):
    records = list(fields(kind, data)) if kind in RANGES else []
    with db:
        db.execute("DELETE FROM wellness WHERE kind=? AND start=?", (kind, str(a)))
        db.execute(
            "INSERT INTO wellness VALUES (?,?,?,?,?)",
            (kind, str(a), str(b), zlib.compress(encode(data).encode()), now()),
        )
        merge_days(db, records)


def merge_days(db, records):
    for day, metrics in records:
        day = date.fromisoformat(day[:10]).isoformat()
        values = {
            k: v
            for k, v in metrics.items()
            if isinstance(v, (float, int)) and v >= 0 and (v > 0 or k in ZERO)
        }
        if not values:
            continue
        db.execute(
            """INSERT INTO days VALUES (?,?) ON CONFLICT(day) DO UPDATE SET
                metrics=json_patch(metrics,excluded.metrics)""",
            (day, encode(values)),
        )


def rebuild_days(db):
    """Replace stale measurements that Garmin removed, preserving failed windows."""
    with db:
        db.execute("DELETE FROM days")
        for kind in RANGES:
            for row in db.execute(
                "SELECT payload FROM wellness WHERE kind=? ORDER BY start", (kind,)
            ):
                merge_days(db, fields(kind, json.loads(zlib.decompress(row[0]))))


def sync_health(db, api, report, force=False):
    today = date.today()

    def fetch(kind, a, b, path, params=None):
        label = f"{kind} · {a}" if a else kind
        row = db.execute(
            "SELECT checked,end FROM wellness WHERE kind=? AND start=?", (kind, str(a))
        ).fetchone()
        if row and row["end"] == str(b):
            recent = not b or b >= today - 7 * DAY
            ttl = timedelta(hours=0 if force else 1) if recent else timedelta(days=30)
            if datetime.now(UTC) - datetime.fromisoformat(row["checked"]) < ttl:
                return
        report(label)
        try:
            data = api.get(path, params)
            save(db, kind, a, b, data)
            with db:
                db.execute("DELETE FROM issues WHERE item=?", (label,))
        except InterruptedError:
            raise
        except Exception as error:
            with db:
                issue(
                    db,
                    label,
                    str(error)
                    if isinstance(error, GarminError)
                    else "Invalid response · " + type(error).__name__,
                )
            if isinstance(error, GarminError) and error.status in (401, 429):
                raise

    for kind, (path, params) in SINGLE.items():
        fetch(kind, "", "", path, params)
    fetch(
        "Fitness age",
        today,
        today,
        f"/fitnessage-service/fitnessage/v2/{today}",
        {"fullHistoryScan": "true"},
    )
    for kind, (path, size) in RANGES.items():
        if kind in ("Daily summaries", "Weight"):
            first = EPOCH
        else:
            earliest = db.execute(
                "SELECT min(d) FROM (SELECT min(day) d FROM days UNION ALL SELECT min(substr(start,1,10)) FROM sessions)"
            ).fetchone()[0]
            first = (
                min(today - 27 * DAY, date.fromisoformat(earliest))
                if earliest
                else today - 27 * DAY
            )
        for a, b in windows(first, today, size):
            params = None if "{a}" in path else {"startDate": a, "endDate": b}
            if kind == "Weight summaries":
                params = {"includeAll": "true"}
            fetch(kind, a, b, path.format(a=a, b=b), params)
    rebuild_days(db)

    def cached(kind, d):
        row = db.execute(
            "SELECT payload FROM wellness WHERE kind=? AND start=?", (kind, str(d))
        ).fetchone()
        return json.loads(zlib.decompress(row[0])) if row else None

    # Walk the as-of endpoint back to the previous distinct estimate.
    cursor = today
    while estimates := cached("Fitness age", cursor):
        dates = [e.get("lastUpdated", "") for e in estimates if isinstance(e, dict)]
        stamps = [
            date.fromisoformat(t[:10])
            for t in dates
            if isinstance(t, str) and len(t) >= 10 and t[4] == "-"
        ]
        if not stamps or min(stamps) > cursor or min(stamps) <= EPOCH:
            break
        cursor = min(stamps) - DAY
        fetch(
            "Fitness age",
            cursor,
            cursor,
            f"/fitnessage-service/fitnessage/v2/{cursor}",
            {"fullHistoryScan": "true"},
        )
    fetch(
        "Cycle summary",
        today,
        today,
        f"/periodichealth-service/menstrualcycle/summary/{today}",
    )
    cycle = cached("Cycle summary", today) or {}
    tracking = isinstance(cycle, dict) and any(
        cycle.get(k) for k in ("cycleType", "dayInCycle", "currentPhase", "dueDate")
    )
    # Fetch intraday streams on dates with matching Garmin measurements.
    for day, metrics in db.execute(
        "SELECT day,metrics FROM days ORDER BY day DESC"
    ).fetchall():
        m = json.loads(metrics)
        d = date.fromisoformat(day)
        if tracking:
            fetch(
                "Cycle summary",
                d,
                d,
                f"/periodichealth-service/menstrualcycle/summary/{day}",
            )
            fetch(
                "Cycle detail",
                d,
                d,
                f"/periodichealth-service/menstrualcycle/dayview/{day}",
                {"todayDate": str(today), "includeAnalysis": "true"},
            )
        fetch(
            "Daily detail",
            d,
            d,
            "/usersummary-service/usersummary/daily",
            {"calendarDate": day},
        )
        detail = cached("Daily detail", d) or {}
        if detail.get("includesCalorieConsumedData") or detail.get(
            "consumedKilocalories"
        ):
            fetch(
                "Nutrition",
                d,
                d,
                f"/nutrition-service/food/logs/{day}",
                {"includeMedia": "false"},
            )
        if "sleep" in m or detail.get("sleepingSeconds"):
            fetch(
                "Sleep detail", d, d, "/sleep-service/sleep/dailySleep", {"date": day}
            )
        if "resting" in m or "heartMax" in m or detail.get("maxHeartRate"):
            fetch(
                "Heart rate",
                d,
                d,
                "/wellness-service/wellness/dailyHeartRate",
                {"date": day},
            )
        if "spo2" in m or detail.get("averageSpo2"):
            fetch(
                "Pulse ox",
                d,
                d,
                f"/wellness-service/wellness/daily/spo2acclimation/{day}",
            )
        if "hrv" in m or "hrvWeek" in m:
            fetch("HRV readings", d, d, f"/hrv-service/hrv/{day}")
