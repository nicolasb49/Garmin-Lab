"""Evaluate and rank a fixed family separately from athlete-requested investigations."""

import json

from ..priorities import TOPICS
from .catalog import PERFORMANCE, discovery, measures
from .features import LOWER, pair
from .stats import analyze


def label(q, x):
    if q.x == "mix":
        return f"{q.sport.capitalize()} + {q.partner} vs {q.sport} alone"
    if q.x.startswith("exercise:"):
        return x.name + " vs other strength days"
    if q.x == "priorLower":
        return "Lower-body strength vs no strength"
    if q.x == "priorStrength":
        return "Strength vs no strength"
    if q.sport:
        if q.x == "longest":
            return "Longest " + q.sport.replace("_", " ") + " session"
        return x.name + " · " + q.sport.replace("_", " ")
    return x.name


def timing(q):
    if q.window:
        return q.window.replace("-", "–") + " h earlier"
    return (
        "Same day" if not q.lag else "Next day" if q.lag == 1 else f"{q.lag} days later"
    )


def headline(q, x, y, effect):
    """Describe only the supported contrast. Retain the native direction of time and pace."""
    direction = "higher" if effect > 0 else "lower"
    if q.y in ("swim", "swimEff", "run", "runEff"):
        direction = "slower" if effect > 0 else "faster"
    outcome = y.name
    if q.y.startswith("symptom:"):
        region, symptom = outcome.split(" · ", 1)
        outcome = region + " " + symptom.lower() + " ratings"
    elif q.y.startswith("change:"):
        outcome = "Daily " + outcome.lower().replace(" · ", " ")
    result = f"{outcome} tended to be {direction}"
    if q.window:
        window = "within 24 hours of" if q.window == "0-24" else "24–48 hours after"
        return f"{result} {window} {x.name.lower()}"
    sport = q.sport.replace("_", " ")
    if q.x == "mix":
        exposure = (
            sport
            + " plus "
            + q.partner.replace("_", " ")
            + " compared with "
            + sport
            + " alone"
        )
    elif q.x.startswith("exercise:"):
        exposure = (
            f"strength sessions with {x.name} compared with other strength sessions"
        )
    else:
        scope = sport + " " if sport else ""
        exposure = {
            "minutes": f"more {scope}training time",
            "longest": f"longer {scope}sessions",
            "distance": f"greater {scope}distance",
            "streak": "more consecutive training days",
            "sets": "more working sets",
            "rehab": "more recorded rehab time",
            "sleep": "longer sleep",
            "hrvDelta": "higher HRV relative to baseline",
            "load7": f"higher {scope}HR zone load over the prior week",
            "garmin7": f"higher {scope}Garmin load over the prior week",
        }.get(q.x, "higher " + scope + x.name[0].lower() + x.name[1:])
        if q.x.startswith("symptom:"):
            exposure = "higher " + x.name.lower().replace(" · ", " ") + " ratings"
    if q.lag:
        when = "the day after" if q.lag == 1 else f"{q.lag} days after"
        return f"{result} {when} {exposure}"
    return f"{result} on days with {exposure}"


def evaluate(snap, q, settings, topic="custom", family=1):
    xs, ys = measures(snap)
    pairs = pair(snap, q)
    x, y = xs[q.x], ys[q.y]
    manual = topic == "custom"
    report, rows = analyze(pairs, x.binary, settings, family, manual, split=snap.split)
    if not pairs.eligible:
        if q.y in PERFORMANCE and not pairs.condition:
            report["reason"] = (
                "No recorded efforts meet the benchmark and matching conditions in this period."
            )
        elif q.x == "rehab":
            report["reason"] = "No eligible dates with a recorded rehab intervention."
        else:
            report["reason"] = "No dates match this activity selection and time lag."
    name = label(q, x)
    title = name + " and " + y.name
    if report["status"] != "insufficient":
        title = headline(q, x, y, report["effect"])
    assumptions = [
        "One pair per completed local outcome date. No missing value is imputed. Earlier records can supply the history for a baseline or time window.",
        "Availability may depend on how you felt or what you chose to record. Unmeasured changes in training or recovery can explain a pattern.",
    ]
    if len(pairs.sports) > 1 and not q.sport and not q.window:
        assumptions.append(
            "Several disciplines contributed to this exposure. Changes in sport mix can influence the difference."
        )
    if q.y == "run" and "Unmeasured climb" in pairs.condition:
        assumptions.append(
            "Climb was unmeasured, so equivalent terrain cannot be verified."
        )
        if report["status"] != "insufficient":
            report["status"] = "exploratory"
            report["cautions"].append("Climb was unmeasured.")
    if (
        "Prior sleep (h)" in report["controls"]
        or "Symptom level before exposure" in report["controls"]
    ):
        assumptions.append(
            "Sleep uses the night ending at the start of the predictor date or exposure window. A symptom adjustment uses the preceding day's rating. For streaks, both are anchored seven days back."
        )
    if q.y in PERFORMANCE:
        assumptions.append(
            "First matching session per date. "
            + (
                "Heaviest set at fixed reps."
                if q.y == "lift"
                else "Median of repeated matching efforts within that session."
            )
        )
        assumptions.append(
            "Session intent, equipment, weather and intensity can differ. A recorded effort need not be maximal."
        )
    if q.window:
        assumptions.append(
            "Local start-to-start time. The comparison group has no recorded strength in this window. A monitored day cannot guarantee a complete training log."
        )
        if q.window == "24-48":
            assumptions.append(
                "An additional strength workout in the last 24 hours excludes that date."
            )
        if q.x == "priorLower":
            assumptions.append(
                "Lower-body work requires an exact exercise match. Other strength sessions are excluded. Recognised names include "
                + ", ".join(sorted(LOWER))
                + "."
            )
    if q.x in ("streak", "load7", "garmin7"):
        assumptions.append(
            "A day with a recorded session or Garmin wellness indicator counts as monitored. Unknown days break the history. Entirely empty load windows are excluded."
        )
    if q.x == "rehab":
        assumptions.append(
            "Only days with recorded duration for all interventions qualify. Symptoms may influence the decision to do rehab."
        )
    if q.y.startswith(("symptom:", "change:")):
        assumptions.append(
            "Daily peak uses the highest rating for this region and symptom on that date. Reporting frequency can change. Zero requires an explicit rating."
        )
    if q.y.startswith("change:"):
        assumptions.append(
            "The initial rating is a daily peak and may have been recorded after training."
        )
    if q.lag == 0 and not q.window and q.x not in ("load7", "garmin7"):
        assumptions.append("Dates coincide. Exact within-day order is unknown.")
    if q.tag:
        assumptions.append(
            "Only benchmark sessions with the exact selected journal tag were eligible."
        )
    return {
        **report,
        "title": title,
        "xName": name,
        "yName": y.name,
        "xUnit": x.unit,
        "yUnit": y.unit,
        "timing": timing(q),
        "binary": x.binary,
        "query": q.model_dump(),
        "topic": topic,
        "topicLabel": TOPICS.get(topic, "Custom comparison"),
        "match": pairs.condition,
        "definitions": [x.source, y.source],
        "limitations": assumptions,
        "rows": rows,
    }


def question_key(q):
    return json.dumps(
        [q.x, q.y, q.lag, q.sport, q.partner, q.window],
        ensure_ascii=False,
        separators=(",", ":"),
    )


def stage(result):
    if result["status"] == "consistent":
        return "supported"
    if result["status"] == "exploratory":
        return "emerging"
    # analyze retains the interval even when a later check withholds the finding.
    if "interval" in result:
        return "inconclusive"
    return "waiting" if result["eligible"] else "none"


def screen(snap, settings):
    family = discovery(snap)
    results = []
    for topic, q, decision in family:
        result = evaluate(snap, q, settings, topic, len(family))
        result.update(key=question_key(q), decision=decision, stage=stage(result))
        results.append(result)
    return results


def summarize(results, order):
    summary = []
    for index, result in enumerate(results):
        summary.append(
            {
                "index": index,
                **{
                    k: v
                    for k, v in result.items()
                    if k not in ("rows", "definitions", "limitations")
                },
            }
        )

    def rank(r):
        return (
            r["status"] != "consistent",
            order.index(r["topic"]),
            -r["coverage"],
            -r["standardized"],
            -r["n"],
            r["index"],
        )

    ranked = sorted(
        (r for r in summary if r["status"] != "insufficient" and not r.get("hidden")),
        key=rank,
    )
    return {
        "questions": summary,
        "supported": [r["index"] for r in ranked if r["status"] == "consistent"],
        "emerging": [r["index"] for r in ranked if r["status"] == "exploratory"],
        "top": [r["index"] for r in ranked[:3]],
    }
