"""Render only statements licensed by a server-computed measurement.

Model output can select placeholders, never supply a value, direction or sentence.
The primary comparison and any limitations always stay with their source.
"""

import re
from datetime import date

from ..moments import value
from .language import EN_DAYS, WEEKDAYS

SPORTS = {
    "running": ("Laufen", "running"),
    "cycling": ("Radfahren", "cycling"),
    "swimming": ("Schwimmen", "swimming"),
    "strength": ("Krafttraining", "strength training"),
    "time": ("Training", "training"),
}
LABELS = {
    "sleep": ("Schlafdauer", "sleep duration"),
    "hrv": ("nächtliche HRV", "overnight HRV"),
    "resting": ("Ruhepuls", "resting heart rate"),
    "score": ("Schlafscore", "sleep score"),
    "fatigue": ("Müdigkeit", "fatigue"),
    "wellbeing": ("Wohlbefinden", "wellbeing"),
    "battery": ("Body Battery", "Body Battery"),
    "weight": ("Gewicht", "body weight"),
    "load": ("Belastung nach Pulszonen", "heart rate zone load"),
    "garminLoad": ("Garmin-Belastung", "Garmin load"),
    "duration": ("Trainingszeit", "training time"),
    "activeTime": ("aktive Schwimmzeit", "active swim time"),
    "trainingDays": ("Trainingstage", "training days"),
    "high": ("Zeit in den Pulszonen 4 und 5", "time in heart rate zones 4 and 5"),
    "sets": ("Arbeitssätze", "working sets"),
    "volume": ("Trainingsvolumen", "training volume"),
    "distance": ("Distanz", "distance"),
    "pace": ("Lauftempo", "running pace"),
    "swim": ("Schwimmtempo", "swimming pace"),
    "runEff": ("Lauftempo bei ähnlichem Puls", "running pace at a similar heart rate"),
    "rideEff": (
        "Radleistung bei ähnlichem Puls",
        "cycling power at a similar heart rate",
    ),
    "ride": ("Radleistung", "cycling power"),
    "lift": ("Gewicht im schwersten Arbeitssatz", "heaviest working set"),
    "priorLower": ("Beinkrafttraining", "lower-body strength training"),
    "priorStrength": ("Krafttraining", "strength training"),
    "minutes": ("Trainingszeit", "training time"),
    "load7": ("Belastung der Vorwoche", "prior week’s training load"),
}
QUESTIONS = {
    "training": (
        "Wie hat sich meine Trainingszeit verändert?",
        "How did my training time change?",
    ),
    "recovery": (
        "Wie haben sich Schlaf und HRV verändert?",
        "How did my sleep and HRV change?",
    ),
    "sessions": (
        "Welche Einheiten habe ich in diesem Zeitraum aufgezeichnet?",
        "Which sessions did I record in this period?",
    ),
    "performance": (
        "Wie hat sich meine Leistung verändert?",
        "How has my performance changed?",
    ),
}


def number(x, de, digits=1):
    text = f"{x:.{digits}f}".rstrip("0").rstrip(".") if digits else str(round(x))
    return text.replace(".", ",") if de else text


def formatted(v, unit, de):
    if unit == "seconds":
        hours, minutes = divmod(round(v / 60), 60)
        if hours:
            return f"{hours} h" + (f" {minutes} min" if minutes else "")
    text = value(v, unit)
    if de:
        text = (
            text.replace(".", ",")
            .replace(" points", " Punkte")
            .replace(" days", " Tage")
            .replace(" sets", " Sätze")
        )
    return text


def sport_name(sport, de):
    return SPORTS.get(sport, ("Training", "training"))[0 if de else 1]


def direction(delta, de, pace=False):
    if not delta:
        return "gleich" if de else "unchanged"
    if pace:
        return (
            ("langsamer" if delta > 0 else "schneller")
            if de
            else ("slower" if delta > 0 else "faster")
        )
    return (
        ("höher" if delta > 0 else "niedriger")
        if de
        else ("higher" if delta > 0 else "lower")
    )


def effort_text(d, de, insufficient, lead):
    sport = sport_name(d["sport"], de)
    a, b = d["before"], d["after"]
    lift = d["event"] if d["unit"] == "kg" else ""
    if insufficient:
        minimum = d["window"]
        if lift:
            reps = d["condition"].replace("reps", "Wdh." if de else "reps")
            return (
                f"Für {lift} mit {reps} fehlen passende Trainingstage. Im früheren Zeitraum gibt es {a}, im späteren {b}. Pro Zeitraum brauche ich mindestens {minimum}."
                if de
                else f"There are too few matched days to compare {lift} at {reps}. I found {a} earlier and {b} recent days. Each period needs at least {minimum}."
            )
        return (
            f"Für einen Leistungsvergleich beim {sport} fehlen passende Einheiten. Im früheren Zeitraum gibt es {a} vergleichbare Trainingstage, im späteren {b}. Pro Zeitraum brauche ich mindestens {minimum}."
            if de
            else f"There are too few matched days to compare your {sport} performance. I found {a} earlier and {b} recent days. Each period needs at least {minimum}."
        )
    unit = d["unit"]
    pace = unit in ("pace", "swim")
    early, recent = d["previous"], d["current"]
    old, new = formatted(early, unit, de), formatted(recent, unit, de)
    delta = recent - early
    comparison = f"{old} → {new}"
    if delta and old == new:
        comparison = f"beide gerundet {new}" if de else f"both round to {new}"
    if not delta:
        change = "gleich" if de else "unchanged"
    else:
        suffix = {
            "pace": "s/km",
            "swim": "s/100 m",
            "watts": "W",
            "estimated": "kg",
            "volume": "kg·reps",
        }.get(unit, unit)
        amount = number(abs(delta), de)
        if amount == "0":
            amount = "<0,1" if de else "<0.1"
        change = f"{amount} {suffix} {direction(delta, de, pace)}"
    context = ""
    if d["metric"] == "efficiency" and d["sport"] in ("running", "cycling"):
        context = " bei ähnlichem Puls" if de else " at a similar heart rate"
    if pace:
        label = "Dein Lauftempo" if unit == "pace" else "Dein Schwimmtempo"
        sentence = (
            f"Beim {sport} warst du{context} {change}"
            if de
            else f"Your {sport} pace{context} was {change}"
        )
        if not delta and de:
            sentence = f"{label}{context} war im Median gleich"
    else:
        label = {
            "watts": "Deine Radleistung",
            "kg": "Dein Trainingsgewicht bei " + lift,
            "estimated": "Dein geschätztes Maximalgewicht",
            "reps": "Deine Wiederholungszahl",
            "sets": "Deine Satzzahl",
            "volume": "Dein Trainingsvolumen",
            "distance": "Deine längste Distanz",
        }.get(unit, "Dein Vergleichswert")
        english = {
            "watts": "cycling power",
            "kg": "working weight for " + lift,
            "estimated": "estimated max",
            "reps": "rep count",
            "sets": "set count",
            "volume": "training volume",
            "distance": "longest distance",
        }.get(unit, "result")
        sentence = (
            f"{label}{context} war im Median {change}"
            if de
            else f"Your median {english}{context} was {change}"
        )
    phase = d["phase"]
    if phase in ("early", "recent"):
        when = (
            (
                "Direkt nach dem Wiedereinstieg"
                if phase == "early"
                else "Im jüngsten Vergleichszeitraum"
            )
            if de
            else (
                "In the first period back"
                if phase == "early"
                else "In the latest period"
            )
        )
        if de:
            if pace and delta:
                text = f"{when} warst du{context} im Median {change} als vor der Pause ({comparison})."
            else:
                text = f"{when} war {label[0].lower() + label[1:]}{context} im Median {change} gegenüber der Zeit vor der Pause ({comparison})."
        else:
            text = f"{when}, {sentence[0].lower() + sentence[1:]} compared with before the break ({comparison})."
        if "first" in d:
            start = d["first"] - early
            if abs(delta) < abs(start) and delta * start >= 0:
                text += (
                    " Damit bist du deinem früheren Wert wieder näher gekommen."
                    if de
                    else " That brings you closer to your pre-break result."
                )
        return text
    if phase == "six_weeks":
        if not delta:
            return (
                f"{label}{context} lag in den letzten sechs Wochen und den sechs Wochen davor im Median bei {new}."
                if de
                else f"Your median {english if not pace else sport + ' pace'}{context} was {new} in both six-week periods."
            )
        return (
            f"{sentence} im Vergleich der letzten sechs mit den sechs Wochen davor ({comparison})."
            if de
            else f"{sentence} over the last six weeks versus the preceding six ({comparison})."
        )
    if not lead:
        return f"{sentence} ({comparison})."
    if delta and old == new:
        sentence += f" ({comparison})"
    else:
        sentence += (
            f". Der Median lag vorher bei {old} und zuletzt bei {new}"
            if de
            else f". The median went from {old} to {new}"
        )
    return (
        f"{sentence}. Für den Vergleich passen {a} Trainingstage aus dem früheren und {b} aus dem aktuellen Zeitraum."
        if de
        else f"{sentence}. This compares {a} earlier and {b} recent training days under similar conditions."
    )


def insight_text(d, level, de):
    x, y = d["query"]["x"], d["query"]["y"]
    exposure = LABELS.get(x, (d["xName"],) * 2)[0 if de else 1]
    result = LABELS.get(y, (d["yName"],) * 2)[0 if de else 1]
    n = d["n"]
    if level == "insufficient":
        minimum = d["minimum"]
        intro = (
            f"Für {exposure} und {result} lässt sich kein verlässlicher Zusammenhang ablesen."
            if de
            else f"I can’t establish a reliable pattern between {exposure} and {result}."
        )
        if n < minimum:
            return intro + (
                f" Es gibt {n} Tage mit passenden Messwerten. Mindestens {minimum} sind erforderlich."
                if de
                else f" I found {n} days with paired readings. At least {minimum} are required."
            )
        return intro + (
            f" Die {n} Messpaare erfüllen die Vergleichskriterien nicht. Den genauen Grund findest du in den Messwerten."
            if de
            else f" The {n} pairs failed the comparison checks. Open the evidence for the specific reason."
        )
    delta = d["effect"]
    diff = f"{number(abs(delta), de, 2)} {d['yUnit']} {direction(delta, de, y in ('run', 'runEff', 'swim', 'swimEff'))}"
    timing = d["query"]["window"]
    if timing:
        hours = timing.replace("-", "–")
        comparison = (
            f"{hours} Stunden nach {exposure} gegenüber Tagen ohne Krafttraining im selben Zeitfenster"
            if de
            else f"{hours} hours after {exposure} versus no strength training in that window"
        )
    else:
        lag = d["query"]["lag"]
        when = (
            (f"{lag} Tage später" if de else f"{lag} days later")
            if lag > 1
            else (
                ("am Folgetag" if de else "the next day")
                if lag
                else ("am selben Tag" if de else "on the same day")
            )
        )
        comparison = (
            f"bei höheren Werten für {exposure} ({when})"
            if de
            else f"with higher {exposure} ({when})"
        )
    if x in ("mix", "rehab") or x.startswith("exercise:"):
        comparison = (
            f"im Vergleich „{d['xName']}“" if de else f"for the contrast “{d['xName']}”"
        )
    note = (
        (
            "Das ist ein erster Hinweis"
            if level == "exploratory"
            else "Das ist ein Zusammenhang"
        )
        if de
        else (
            "This is an exploratory finding"
            if level == "exploratory"
            else "This is an association"
        )
    )
    return (
        f"Der Wert für {result} lag {comparison} um {diff}. Der bereinigte Vergleich umfasst {n} Tage. {note} und belegt keine Ursache."
        if de
        else f"Your {result} was {diff} {comparison}. This adjusted comparison covers {n} days. {note} and cannot establish a cause."
    )


def missing_text(topic, sport, de):
    if topic == "return":
        return (
            "Im gewählten Zeitraum finde ich keinen belegten Wiedereinstieg. Dafür brauche ich mindestens 14 durchgehend erfasste Tage ohne diese Sportart zwischen zwei Einheiten. Ein längerer Zeitraum kann helfen."
            if de
            else "I couldn’t identify a return in this period. I need at least 14 monitored days without this sport between sessions. Try a longer date range."
        )
    scope = (
        (" beim " + sport_name(sport, de) if de else " for " + sport_name(sport, de))
        if sport
        else ""
    )
    if topic in ("performance", "before"):
        return (
            f"Für den Leistungsvergleich{scope} fehlen passende Trainingstage. Ich kann deshalb keine Veränderung beziffern. Probiere einen längeren Zeitraum oder andere Vergleichsbedingungen."
            if de
            else f"I found no comparable efforts{scope}. I can’t quantify a performance change. Try a longer period or different matching conditions."
        )
    return (
        f"Zu dieser Auswahl finde ich{scope} keine passenden Aufzeichnungen. Daraus lässt sich keine Veränderung ableiten. Prüfe den Zeitraum und die Filter."
        if de
        else f"I found no matching records{scope}. I can’t infer a change from that. Check the dates and filters."
    )


def render(row, focus, de, lead):
    d = row["reading"]
    kind = d["kind"]
    missing = row["level"] == "insufficient"
    metric = d.get("metric", "")
    label = LABELS.get(metric, (row["title"],) * 2)[0 if de else 1]
    sport = sport_name(d.get("sport", ""), de)
    n = d.get("count", 0)
    if kind == "missing":
        return missing_text(focus.get("topic"), d.get("sport"), de)
    if kind == "effort":
        return effort_text(d, de, missing, lead)
    if kind == "return":
        day, gap, length = d["day"], d["gap"], d["length"]
        stamp = date.fromisoformat(day).strftime("%d.%m.%Y")
        return (
            f"Beim {sport} hast du am {stamp} nach {gap} Tagen erstmals wieder eine Einheit aufgezeichnet. Als Vergleich dienen die {length} Tage direkt vor der Pause."
            if de
            else f"You returned to {sport} on {day} after {gap} days without a recorded session in that sport. I’m comparing {length}-day periods against the period just before the break."
        )
    if kind == "returnMissing":
        when = (
            (
                "direkt nach dem Wiedereinstieg"
                if d["phase"] == "early"
                else "im letzten Zeitraum"
            )
            if de
            else (
                "just after your return"
                if d["phase"] == "early"
                else "in the latest period"
            )
        )
        return (
            f"Für einen Leistungsvergleich {when} fehlen vergleichbare Einheiten."
            if de
            else f"There are too few matching efforts to compare performance {when}."
        )
    if kind == "distance":
        a, b = number(d["previous"], de), number(d["current"], de)
        return (
            f"Der wöchentliche Umfang lag anfangs bei {a} km und zuletzt bei {b} km."
            if de
            else f"Weekly distance averaged {a} km at first and {b} km in the latest period."
        )
    if kind == "share":
        a, b = number(d["previous"] * 100, de), number(d["current"] * 100, de)
        return (
            f"Auf {sport} entfielen zuletzt {b} % deiner Trainingszeit. Im vorherigen Zeitraum waren es {a} %."
            if de
            else f"You spent {b}% of your training time on {sport}. The previous share was {a}%."
        )
    if kind == "bricks":
        scope = d["filters"]
        if de:
            for a, b in (
                ("Ride", "Rad"),
                ("Intensity", "Intensität"),
                ("Matched temperature", "ähnliche Temperatur"),
                ("Run", "Lauf"),
                ("Transition", "Wechsel"),
            ):
                scope = scope.replace(a, b)
        conditions = f" ({scope})" if scope else ""
        if missing:
            return (
                f"Ich finde keine passenden Koppeltrainings{conditions}. Damit kann ich dein Lauftempo nach dem Radfahren noch nicht vergleichen. Dafür brauche ich mindestens drei Tage mit passenden Vergleichsläufen."
                if de
                else f"I found no matching bricks{conditions}. I can’t compare your pace off the bike yet. I need at least three days with suitable standalone runs."
            )
        return (
            f"Deine Auswahl umfasst {n} Koppeltrainings{conditions}."
            if de
            else f"Your selection includes {n} bike-to-run sessions{conditions}."
        )
    if kind == "brick":
        name = {
            "Steady pace": (
                "das Lauftempo bei ähnlichem Puls",
                "steady pace at a similar heart rate",
            ),
            "Opening kilometre": ("den ersten Kilometer", "the opening kilometre"),
            "HR at similar pace": (
                "den Puls bei ähnlichem Tempo",
                "heart rate at a similar pace",
            ),
        }[metric][0 if de else 1]
        if missing:
            return (
                f"Für {name} gibt es erst {n} Tage mit passenden Einzelläufen. Für einen typischen Unterschied brauche ich mindestens drei solcher Tage."
                if de
                else f"For {name}, I found only {n} days with matching standalone runs. At least three are needed for a typical difference."
            )
        delta = round(d["delta"], 1)
        pace = d["unit"] == "s/km"
        change = f"{number(abs(delta), de)} {d['unit']} " if delta else ""
        change += direction(delta, de, pace)
        if pace:
            where = (
                (
                    "bei ähnlichem Puls"
                    if metric == "Steady pace"
                    else "auf dem ersten Kilometer"
                )
                if de
                else (
                    "at a similar heart rate"
                    if metric == "Steady pace"
                    else "over the opening kilometre"
                )
            )
            if not delta:
                return (
                    f"Dein Tempo {where} unterschied sich im Median an {n} Vergleichstagen nicht von dem bei Einzelläufen."
                    if de
                    else f"Your median pace {where} matched standalone runs across {n} days."
                )
            if metric == "Steady pace":
                return (
                    f"Nach dem Radfahren warst du {where} im Median {change} als bei Einzelläufen. Dafür gab es {n} Tage mit vergleichbaren Läufen."
                    if de
                    else f"After cycling you ran {change} {where} compared with standalone runs. That’s the median across {n} matching days."
                )
            return (
                f"Auf dem ersten Kilometer warst du im Median {change} als bei Einzelläufen ({n} Vergleichstage)."
                if de
                else f"Over the opening kilometre you ran {change} compared with standalone runs (median across {n} days)."
            )
        if not delta:
            return (
                f"Bei ähnlichem Tempo war dein Puls im Median gleich wie bei Einzelläufen ({n} Vergleichstage)."
                if de
                else f"Your median heart rate matched standalone runs at a similar pace ({n} days)."
            )
        return (
            f"Bei ähnlichem Lauftempo lag dein Puls im Median {change} als bei Einzelläufen ({n} Vergleichstage)."
            if de
            else f"At a similar pace your heart rate was {change} compared with standalone runs (median across {n} days)."
        )
    if kind == "training":
        scope = (
            ""
            if d["sport"] == "time"
            else (f" beim {sport}" if de else f" for {sport}")
        )
        if missing:
            return (
                f"Ich finde {n} aktuelle Einheiten{scope}. Für einen Zeitvergleich fehlen vollständige Tagesdaten oder Trainingszeiten."
                if de
                else f"I found {n} recent sessions{scope}. Some days or durations are missing, so I can’t compare training time."
            )
        a, b = (formatted(d[k], "seconds", de) for k in ("previous", "current"))
        if a == b:
            text = (
                f"Deine Trainingszeit{scope} lag in beiden Zeiträumen bei {b}."
                if de
                else f"Your training time{scope} totaled {b} in both periods."
            )
        else:
            text = (
                f"Deine Trainingszeit{scope} lag zuletzt bei {b} gegenüber {a} im Vergleichszeitraum."
                if de
                else f"Your training time{scope} totaled {b}, compared with {a} in the earlier period."
            )
        if lead and n:
            text += (
                f" Im aktuellen Zeitraum waren es {n} Einheiten."
                if de
                else f" You logged {n} sessions in the latest period."
            )
        return text
    if kind in ("chart", "volume", "recovery"):
        if missing:
            if kind == "recovery":
                return (
                    f"Für {label} gibt es nur {d['pairs']} vergleichbare Wochentagspaare. Mindestens 75 % der Tage müssen in beiden Zeiträumen abgedeckt sein."
                    if de
                    else f"For {label} only {d['pairs']} pairs of weekdays match. At least 75% of days need measurements in both periods."
                )
            return (
                f"Für {label} fehlen Messwerte im gewählten Zeitraum. Eine Veränderung lässt sich damit nicht beziffern."
                if de
                else f"Some {label} measurements are missing in this period. I can’t quantify a change."
            )
        b = formatted(d["current"], d["unit"], de)
        if kind == "chart":
            when = (
                ("in der Woche ab " if d["weekly"] else "am ")
                if de
                else ("in the week starting " if d["weekly"] else "on ")
            )
            text = (
                f"Der letzte Wert für {label} lag {when}{d['day']} bei {b}."
                if de
                else f"Your latest {label} was {b} {when}{d['day']}."
            )
            if d["prior"] is not None:
                a = formatted(d["prior"], d["unit"], de)
                text += (
                    f" In den 14 Tagen davor lag der Mittelwert bei {a}."
                    if de
                    else f" The preceding 14 days averaged {a}."
                )
            return text + (
                f" Insgesamt liegen Messungen für {n} Tage vor."
                if de
                else f" There are readings for {n} days overall."
            )
        a = formatted(d["previous"], d["unit"], de)
        if kind == "recovery":
            pairs = d["pairs"]
            if de:
                subject = {
                    "sleep": "Deine durchschnittliche Schlafdauer",
                    "hrv": "Deine mittlere nächtliche HRV",
                    "resting": "Dein durchschnittlicher Ruhepuls",
                }[metric]
                text = (
                    f"{subject} lag in beiden Zeiträumen bei {b}."
                    if a == b
                    else f"{subject} lag zuletzt bei {b}, vorher bei {a}."
                )
                if lead:
                    return (
                        text
                        + f" Dafür konnte ich {pairs} Tage mit dem jeweiligen Wochentag im früheren Zeitraum vergleichen."
                    )
                return text
            return f"Your average {label} was {b}, compared with {a} across {pairs} matched weekdays."
        return (
            f"Für {label} komme ich im aktuellen Zeitraum auf {b}. Im Vergleichszeitraum waren es {a}."
            if de
            else f"Your total for {label} was {b}. The previous total was {a}."
        )
    if kind == "insight":
        return insight_text(d, row["level"], de)
    if kind == "symptom":
        return (
            f"Für „{row['title']}“ hast du an {n} Tagen Werte eingetragen. Der höchste Wert lag bei {d['peak']}/10. Tage ohne Eintrag bleiben offen."
            if de
            else f"You logged “{row['title']}” on {n} days. The highest rating was {d['peak']}/10. Unrated days are unknown."
        )
    if kind == "rehab":
        return (
            f"Du hast {n} Reha-Einheiten an {d['days']} Tagen erfasst. Tage ohne Eintrag bleiben offen."
            if de
            else f"You logged {n} rehab sessions across {d['days']} days. Unlogged dates are unknown."
        )
    if kind == "priority":
        if d["area"] in ("health", "symptoms", "recovery"):
            if not n:
                return (
                    "Du hast in dieser Zeit keine Beschwerden bewertet. Ob du beschwerdefrei warst, bleibt offen."
                    if de
                    else "You didn’t rate symptoms in this period. I can’t tell whether you were symptom-free."
                )
            return (
                f"Zu deinem Gesundheitsziel liegen für {n} Tage Angaben zu Beschwerden vor. Fehlende Einträge sagen nichts über Beschwerdefreiheit aus."
                if de
                else f"For your health goal you logged symptom ratings on {n} days. Missing entries don’t establish symptom-free days."
            )
        if d["area"] == "general":
            return (
                "Für dein allgemeines Ziel fehlt eine eindeutige Sportzuordnung."
                if de
                else "Your general goal isn’t linked to a specific sport."
            )
        return (
            f"Zu deinem Ziel „{d['goal']}“ passen {n} aufgezeichnete Einheiten."
            if de
            else f"You recorded {n} sessions related to your goal “{d['goal']}”."
        )
    if kind == "race":
        return (
            f"Am {d['day']} steht ein Wettkampf im Kalender."
            if de
            else f"A race is scheduled for {d['day']}."
        )
    if kind == "ftp":
        if missing:
            return (
                "Für die FTP-Schätzung fehlt eine geeignete Leistungsmessung. Ich suche eine durchgehende Belastung über 20 Minuten. Das Zeitfenster umfasst die letzten 90 Tage."
                if de
                else "I can’t estimate FTP yet. I need a continuous 20-minute effort with power data. The search covers the preceding 90 days."
            )
        return (
            f"Deine geschätzte FTP lag am Ende des Zeitraums bei {number(d['current'], de)} W. Grundlage sind 95 % deiner besten 20-Minuten-Leistung der letzten 90 Tage."
            if de
            else f"Your estimated FTP at period end was {number(d['current'], de)} W. It uses 95% of your best continuous 20-minute power from the preceding 90 days."
        )
    if kind == "ftpHistory":
        return (
            f"An den {n} geeigneten Fahrtagen lag die Schätzung zuerst bei {number(d['previous'], de)} W und zuletzt bei {number(d['current'], de)} W."
            if de
            else f"Across {n} eligible ride days the estimate went from {number(d['previous'], de)} W to {number(d['current'], de)} W."
        )
    if kind == "before":
        text = (
            f"Ich habe die {n} stärksten von {d['total']} vergleichbaren Tagen beim {sport} betrachtet."
            if de
            else f"I checked your strongest {n} of {d['total']} matched {sport} days."
        )
        if d["training"]:
            counts = ", ".join(
                f"{sport_name(k, de)} ({v}/{n})" for k, v in d["training"].items()
            )
            text += (
                f" An den Vortagen hast du {counts} aufgezeichnet."
                if de
                else f" Previous-day records include {counts}."
            )
        elif d["empty"]:
            text += (
                f" Für {d['empty']} von {n} Vortagen ist keine Einheit erfasst."
                if de
                else f" There were no sessions recorded on {d['empty']} of the {n} preceding days."
            )
        if d["sleep"] is not None:
            duration = formatted(d["sleep"], "seconds", de)
            text += (
                f" Die Schlafdauer lag im Median bei {duration} ({d['nights']} Nächte)."
                if de
                else f" Median sleep was {duration} across {d['nights']} nights."
            )
        return text
    if kind == "session":
        duration = value(d["duration"], "seconds")
        return (
            f"Am {d['day']} hast du {sport} aufgezeichnet ({duration})."
            if de
            else f"You logged {sport} on {d['day']} ({duration})."
        )
    raise ValueError(f"Unknown reading kind {kind}")


def candidates(report, question, lang):
    de = lang == "de"
    focus = report["focus"]
    topic = focus.get("topic")
    rows = [r for r in report["facts"] if r.get("reading", {}).get("kind") != "detail"]
    if topic == "recovery":
        patterns = {
            "sleep": "schlaf|sleep",
            "hrv": "hrv|herzfrequenzvariabilität",
            "resting": "ruhepuls|ruheherzfrequenz|resting",
        }
        wanted = [
            m for m, p in patterns.items() if re.search(p, question, re.IGNORECASE)
        ]
        if wanted:
            rows = [r for r in rows if r["reading"].get("metric") in wanted] or rows
    if topic == "ftp":
        rows.sort(key=lambda r: r["reading"]["kind"] != "ftp")
    if topic in ("weekly", "overview"):
        priority = {"training": 1, "priority": 2, "effort": 3, "race": 4, "recovery": 5}
        rows.sort(
            key=lambda r: (
                priority.get(r["reading"]["kind"], 9)
                if r["reading"].get("sport", "time") == "time"
                or r["reading"]["kind"] != "training"
                else 6
            )
        )
    if (
        topic == "performance"
        and (focus.get("sport") or focus.get("benchmark"))
        and rows[0]["level"] == "insufficient"
    ):
        rows = rows[:1]
    if topic == "bricks" and len(rows) > 1 and rows[1]["level"] == "insufficient":
        rows = rows[:2]
    choices = {}
    for i, r in enumerate(rows):
        d = r["reading"]
        text = render(r, focus, de, i == 0)
        # Goals sharing an area can produce the same sentence.
        if d.get("kind") == "priority" and text in choices.values():
            continue
        if d.get("weekday") is not None:
            name = (WEEKDAYS if de else EN_DAYS)[d["weekday"]].title()
            text = f"{name} · {text}"
        choices[r["id"]] = text
    return choices
