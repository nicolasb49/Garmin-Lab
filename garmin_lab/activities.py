"""Translate Garmin activity summaries and original FIT sessions to local records."""

import json
import zlib
from datetime import UTC, datetime, timedelta
from math import isfinite

from .db import encode, now
from .fit import clean, number, parse_fit, sport_name, unpack
from .garmin import DETAIL, DOWNLOAD, GarminError
from .swimming import summarize_swim

ANALYSIS_VERSION = 4


def normalize(summary, detail, parsed):
    dto = (detail or {}).get("summaryDTO") or {}
    start = datetime.fromisoformat(summary["startTimeLocal"]).replace(tzinfo=None)
    sport = sport_name((summary.get("activityType") or {}).get("typeKey"))
    stats = clean(
        {
            "hr": number(summary.get("averageHR")),
            "maxHr": number(summary.get("maxHR")),
            "ascent": number(summary.get("elevationGain")),
            "calories": number(summary.get("calories")),
            "power": number(summary.get("avgPower"), dto.get("averagePower")),
            "np": number(summary.get("normPower"), dto.get("normalizedPower")),
            "cadence": number(
                summary.get("averageRunningCadenceInStepsPerMinute"),
                summary.get("averageBikingCadenceInRevPerMinute"),
                summary.get("averageSwimCadenceInStrokesPerMinute"),
            ),
            "swolf": number(summary.get("averageSwolf"), dto.get("averageSWOLF")),
            "strokes": number(summary.get("strokes"), dto.get("totalNumberOfStrokes")),
            "sets": number(summary.get("activeSets"), dto.get("activeSets")),
            "reps": number(summary.get("totalReps"), dto.get("totalReps")),
            "trainingEffect": number(
                summary.get("aerobicTrainingEffect"), dto.get("trainingEffect")
            ),
            "garminLoad": number(
                summary.get("activityTrainingLoad"), dto.get("activityTrainingLoad")
            ),
            "vo2": number(summary.get("vO2MaxValue")),
        }
    )
    base = {
        "start": start,
        "sport": sport,
        "duration": number(summary.get("duration")),
        "distance": number(summary.get("distance")),
        "stats": stats,
        "histogram": {},
        "series": [],
        "laps": [],
    }
    if not parsed:
        parsed = [base]
    if len(parsed) == 1:
        record = parsed[0]
        if sport in ("running", "cycling", "swimming", "strength"):
            record["sport"] = sport
        record["stats"].update(stats)
        for key in ("distance", "duration"):
            if base[key] is not None:
                record[key] = base[key]
        record["start"] = start
    else:
        first = parsed[0]["start"]
        for leg in parsed:
            leg["start"] = start + (leg["start"] - first)
    for leg in parsed:
        leg["stats"]["analysisVersion"] = ANALYSIS_VERSION
        if len(parsed) == 1 and leg["sport"] in ("running", "cycling"):
            span = number(
                leg["stats"].get("elapsedTime"),
                summary.get("elapsedDuration"),
                dto.get("elapsedDuration"),
            )
            if span:
                leg["stats"]["elapsedTime"] = span
            variant = (summary.get("activityType") or {}).get("typeKey")
            if variant and variant != leg["sport"]:
                leg["stats"]["variant"] = variant
            temp = dto.get("averageTemperature")
            if isinstance(temp, (int, float)) and isfinite(temp):
                leg["stats"]["temperature"] = temp
        if leg["sport"] != "swimming":
            continue
        values = leg["stats"]
        moving = values.pop("movingTime", None)
        if len(parsed) == 1:
            moving = number(
                summary.get("movingDuration"), dto.get("movingDuration"), moving
            )
            values.update(
                clean(
                    {
                        "elapsedTime": number(
                            summary.get("elapsedDuration"), dto.get("elapsedDuration")
                        ),
                        "activeLengths": number(
                            summary.get("activeLengths"),
                            dto.get("numberOfActiveLengths"),
                        ),
                    }
                )
            )
        summarize_swim(leg, moving)
    return parsed


def issue(db, item, message):
    db.execute("INSERT OR REPLACE INTO issues VALUES (?,?,?)", (item, message, now()))


def import_activity(db, api, summary):
    aid = int(summary["activityId"])
    tag = f"Activity {aid}"
    old = db.execute(
        "SELECT summary,checked FROM sources WHERE id=?", (aid,)
    ).fetchone()
    fingerprint = encode(summary)
    changed = not old or old["summary"] != fingerprint
    if (
        not changed
        and old["checked"]
        and datetime.fromisoformat(old["checked"])
        > datetime.now(UTC) - timedelta(days=30)
    ):
        return False
    errors = []

    def fetch(path, field):
        try:
            result = api.get(path, binary=field == "original")
            if result is None and field != "workouts":
                raise GarminError("No content")
            return result
        except GarminError as error:
            if error.status in (401, 429):
                raise
            errors.append(f"{field} · {error}")
            if old:
                saved = db.execute(
                    "SELECT detail,workouts,original FROM sources WHERE id=?", (aid,)
                ).fetchone()[field]
                if saved is not None:
                    return saved if field == "original" else json.loads(saved)

    link = DETAIL.format(id=aid)
    detail = fetch(link, "detail")
    workouts = fetch(link + "/workouts", "workouts")
    blob = fetch(DOWNLOAD.format(id=aid), "original")
    parsed = []
    status = "Unavailable"
    if blob:
        try:
            files = unpack(blob)
            parsed = [leg for f in files for leg in parse_fit(f)]
            if not files:
                status = "No FIT original"
            else:
                status = "Imported"
        except Exception as error:  # noqa: BLE001 - malformed FIT must not discard the summary
            status = "Parse failed"
            errors.append("FIT decode · " + type(error).__name__)
    if status == "Parse failed" and old:
        # Keep the last complete recording available while a corrupt refresh retries.
        with db:
            issue(db, tag, " / ".join(errors))
            db.execute("UPDATE sources SET checked=NULL WHERE id=?", (aid,))
        return False
    if not blob and not errors:
        errors.append("Empty original")
    normalized = normalize(summary, detail, parsed)
    with db:
        db.execute(
            """INSERT INTO sources VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
          summary=excluded.summary,detail=excluded.detail,workouts=excluded.workouts,
          original=excluded.original,fit_status=excluded.fit_status,checked=excluded.checked""",
            (
                aid,
                fingerprint,
                encode(detail),
                encode(workouts),
                blob,
                status,
                None if errors else now(),
            ),
        )
        db.execute("DELETE FROM sessions WHERE source=?", (aid,))
        for i, s in enumerate(normalized):
            name = summary.get("activityName") or s["sport"].replace("_", " ").title()
            if len(normalized) > 1:
                name += f" · {s['sport'].title()}"
            db.execute(
                "INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    f"{aid}-{i}",
                    aid,
                    s["start"].isoformat(),
                    s["sport"],
                    name,
                    s["duration"],
                    s["distance"],
                    encode(s["stats"]),
                    encode(s["histogram"]),
                    zlib.compress(encode(s["series"]).encode()),
                    encode(s["laps"]),
                ),
            )
        db.execute("DELETE FROM issues WHERE item=?", (tag,))
        if errors:
            issue(db, tag, " / ".join(errors))
    return True


def sync_activities(db, api, report):
    catalog = {}
    for page in api.pages():
        catalog.update({a["activityId"]: a for a in page})
        report(f"Indexed {len(catalog)} activities")
    updated = 0
    for i, (aid, summary) in enumerate(catalog.items()):
        report(f"Activities · {i + 1} of {len(catalog)}")
        try:
            updated += import_activity(db, api, summary)
        except InterruptedError:
            raise
        except Exception as error:
            with db:
                issue(
                    db,
                    f"Activity {aid}",
                    str(error)
                    if isinstance(error, GarminError)
                    else "Invalid activity · " + type(error).__name__,
                )
            if isinstance(error, GarminError) and error.status in (401, 429):
                raise
    return updated


def refresh_analysis(db):
    """Upgrade derived fields once from local originals. Preserve plans and source data."""
    sources = db.execute(
        """SELECT DISTINCT source FROM sessions
        WHERE coalesce(json_extract(stats,'$.analysisVersion'),0)
              < CASE WHEN sport IN ('cycling','running') THEN ? ELSE 3 END""",
        (ANALYSIS_VERSION,),
    ).fetchall()
    for (aid,) in sources:
        tag = f"Local analysis {aid}"
        raw = db.execute(
            "SELECT summary,detail,original FROM sources WHERE id=?", (aid,)
        ).fetchone()
        try:
            files = unpack(raw["original"]) if raw["original"] else []
            parsed = [leg for f in files for leg in parse_fit(f)]
            legs = normalize(
                json.loads(raw["summary"]), json.loads(raw["detail"] or "null"), parsed
            )
            with db:
                if (
                    len(legs)
                    != db.execute(
                        "SELECT COUNT(*) FROM sessions WHERE source=?", (aid,)
                    ).fetchone()[0]
                ):
                    raise ValueError("Session count changed")
                for i, leg in enumerate(legs):
                    updated = db.execute(
                        """UPDATE sessions SET stats=?,laps=?,series=?
                        WHERE id=? AND sport=?""",
                        (
                            encode(leg["stats"]),
                            encode(leg["laps"]),
                            zlib.compress(encode(leg["series"]).encode()),
                            f"{aid}-{i}",
                            leg["sport"],
                        ),
                    )
                    if not updated.rowcount:
                        raise ValueError("Session identity changed")
                db.execute("DELETE FROM issues WHERE item=?", (tag,))
        except Exception as error:  # noqa: BLE001 - retain prior analysis, surface without exposing FIT data
            with db:
                issue(
                    db,
                    tag,
                    "Could not rebuild local analysis · " + type(error).__name__,
                )
