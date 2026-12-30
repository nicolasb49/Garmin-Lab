"""Single A5 landscape sheet, drawn in memory with selectable text and vector charts."""

from datetime import date
from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A5, landscape
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

WIDTH, HEIGHT = landscape(A5)
LEFT, RIGHT = 24, WIDTH - 24
SYMPTOM_RIGHT = 281
INK, MUTED, BLUE = "#172c45", "#495e74", "#215cb9"
LINE, PALE = "#dbe4ed", "#f0f5fa"
# ReportLab ships these fonts on all platforms, including offline installations.
pdfmetrics.registerFont(TTFont("Vera", "Vera.ttf"))
pdfmetrics.registerFont(TTFont("VeraBold", "VeraBd.ttf"))


PHASES = {
    "daily": "ohne feste Zeit",
    "morning": "morgens",
    "before": "vorher",
    "during": "während",
    "after": "nachher",
    "delayed": "später",
}


def rating_lines(values, width):
    if values is None:
        return ["Noch nicht"]
    if not values:
        return ["Nicht bewertet"]
    timed = any(value["phase"] != "daily" for value in values)
    lines = []
    for value in values:
        label = f"{value['level']}/10"
        if timed:
            label = f"{PHASES[value['phase']]} {label}"
        if (
            lines
            and pdfmetrics.stringWidth(lines[-1] + " · " + label, "Vera", 7.5) <= width
        ):
            lines[-1] += " · " + label
        else:
            lines.append(label)
    return lines


def training_lines(day, sports):
    if not day["sessions"]:
        return ["Kein Training erfasst"]
    lines = []
    for session in day["sessions"]:
        line = sports[session["sport"]]
        seconds = session["duration"]
        if seconds and seconds > 0:
            line += f" {round(seconds / 60)} min" if seconds >= 60 else " < 1 min"
        if session["distance"]:
            line += f" · {round(session['distance'] / 1000, 2):g} km".replace(".", ",")
        lines.append(line)
        for e in session["exercises"]:
            count = e["sets"]
            desc = f"{count} " + ("Satz" if count == 1 else "Sätze")
            if e["bodyweight"]:
                desc += f" · {e['bodyweight']}× Körpergewicht"
            if e["topKg"] is not None:
                weight = f"{e['topKg']:g} kg"
                if e["changeKg"] is not None:
                    change = e["changeKg"]
                    weight += f" ({change:+g} kg)" if change else " (unverändert)"
                desc += " · max. " + weight.replace(".", ",")
            elif count > e["bodyweight"]:
                desc += " · Gewicht unvollständig"
            lines.append((e["name"] or "Ohne Namen") + " · " + desc)
    return lines


def render_pdf(report):
    buffer = BytesIO()
    pdf = Canvas(buffer, pagesize=(WIDTH, HEIGHT), lang="de")
    pdf.setTitle("Physio-Bericht")
    pdf.setAuthor("Garmin Lab")

    def text(x, top, value, size=9, ink=INK, bold=False, align="left", width=None):
        font = "VeraBold" if bold else "Vera"
        value = " ".join(str(value).split())
        if width and pdf.stringWidth(value, font, size) > width:
            low, high = 0, len(value)
            while low < high:
                mid = (low + high + 1) // 2
                if pdf.stringWidth(value[:mid] + "…", font, size) <= width:
                    low = mid
                else:
                    high = mid - 1
            value = value[:low].rstrip() + "…"
        pdf.setFillColor(HexColor(ink))
        pdf.setFont(font, size)
        draw = {
            "left": pdf.drawString,
            "right": pdf.drawRightString,
            "center": pdf.drawCentredString,
        }
        draw[align](x, HEIGHT - top, value)

    def bar(x, y, w, h, color):
        pdf.setFillColor(HexColor(color))
        pdf.rect(x, HEIGHT - y - h, w, h, stroke=0, fill=1)

    def rule(y):
        bar(LEFT, y, RIGHT - LEFT, 0.7, LINE)

    def daily_peaks(symptoms, days):
        course = symptoms["course"]
        abbreviated = len(course) < days
        stats = f"Ø {symptoms['average']} · Max. {symptoms['maximum']}"
        if abbreviated:
            stats = "Gesamt · " + stats
        text(LEFT, 113, "Tageshöchstwerte", 8, MUTED)
        text(SYMPTOM_RIGHT, 113, stats, 8, MUTED, align="right")
        step = (SYMPTOM_RIGHT - LEFT) / len(course)
        width = min(step * 0.72, 15)
        bar(LEFT, 137, SYMPTOM_RIGHT - LEFT, 0.5, LINE)
        for i, point in enumerate(course):
            x = LEFT + step * (i + 0.5)
            level = point["level"]
            if level is None:
                text(x, 135, "-", 8, MUTED, align="center")
                continue
            latest = point["day"] == symptoms["lastDay"]
            height = level * 1.45
            if level:
                color = BLUE if latest else "#6894d4"
                bar(x - width / 2, 137 - height, width, height, color)
            size = 6 if len(course) > 24 and level == 10 else 7
            text(
                x,
                135 - height,
                level,
                size,
                BLUE if latest else MUTED,
                latest,
                "center",
            )
        fmt = "%d.%m.%Y" if abbreviated else "%d.%m."
        text(LEFT, 146, course[0]["day"].strftime(fmt), 7.5, MUTED)
        text(
            SYMPTOM_RIGHT,
            146,
            course[-1]["day"].strftime(fmt),
            7.5,
            MUTED,
            align="right",
        )
        if any(p["level"] is None for p in course):
            text(
                (LEFT + SYMPTOM_RIGHT) / 2,
                146,
                "- kein Eintrag",
                7.5,
                MUTED,
                align="center",
            )

    start, end = report["start"], report["end"]
    days = report["days"]
    period = f"{start:%d.%m.%Y} bis {end:%d.%m.%Y}" if days > 1 else f"{end:%d.%m.%Y}"
    history = report["history"]
    compact = bool(history["complaint"])
    pdf.saveState()
    if compact:
        pdf.translate(0, 15)
    text(LEFT, 34, "Physio-Bericht", 17, bold=True)
    text(RIGHT, 33, period, 10, MUTED, align="right")
    rule(43 if compact else 48)

    if compact:
        pdf.translate(0, 7)
    # Keep the latest rating and the period volume as the two focal points.
    s = report["symptoms"]
    text(LEFT, 69, "Beschwerden", 11.5, bold=True)
    if s["rated"]:
        coverage = (
            "1 Tag erfasst" if days == 1 else f"{s['rated']} von {days} Tagen erfasst"
        )
        text(SYMPTOM_RIGHT, 69, coverage, 8.5, MUTED, align="right")
        score = f"{s['lastLevel']}/10"
        text(LEFT, 95, score, 19, BLUE, True)
        x = LEFT + pdf.stringWidth(score, "VeraBold", 19) + 10
        labels = s["lastLabels"] or ["Keine Beschwerden angegeben"]
        lines = labels[:2]
        stamp = f"Zuletzt am {s['lastDay']:%d.%m.%Y}"
        if len(labels) == 1:
            wrapped = simpleSplit(labels[0], "VeraBold", 9, SYMPTOM_RIGHT - x)
            if len(wrapped) > 1:
                lines = [wrapped[0], " ".join(wrapped[1:])]
        elif len(labels) > 2:
            stamp += f" · + {len(labels) - 2} weitere"
        y = 81 if len(lines) > 1 else 86
        for line in lines:
            text(x, y, line, 9, bold=True, width=SYMPTOM_RIGHT - x)
            y += 10
        text(x, y + 1, stamp, 8.5, MUTED)

        if s["rated"] > 1:
            daily_peaks(s, days)

        if s["frequent"] and (s["rated"] > 1 or len(s["frequent"]) > 1):
            y = 159 if s["rated"] > 1 else 122
            title = "Häufigste Beschwerden" if s["rated"] > 1 else "Beschwerden"
            text(LEFT, y, title, 8, MUTED)
            text(236, y, "Tage", 8, MUTED, align="right")
            text(SYMPTOM_RIGHT, y, "Max.", 8, MUTED, align="right")
            for item in s["frequent"]:
                y += 12
                text(LEFT, y, item["label"], 8.5, width=180)
                text(236, y, item["days"], 8.5, align="right")
                text(
                    SYMPTOM_RIGHT,
                    y,
                    f"{item['maximum']}/10",
                    8.5,
                    bold=True,
                    align="right",
                )
    else:
        text(LEFT, 99, "Keine Symptomwerte im Zeitraum.", 9, MUTED)

    bar(298, 60, 0.7, 118, LINE)
    t = report["training"]
    text(315, 69, "Training", 11.5, bold=True)
    n, d = t["sessions"], t["activeDays"]
    sessions = "1 Einheit" if n == 1 else f"{n} Einheiten"
    if t["rehab"]:
        sessions += f" · {t['rehab']}× Reha separat"
    text(RIGHT, 69, sessions, 8.5, MUTED, align="right")
    if n:
        text(315, 97, t["time"], 17, BLUE, True)
        text(
            RIGHT,
            95,
            "an 1 Tag" if d == 1 else f"an {d} Tagen",
            9,
            MUTED,
            align="right",
        )
        y = 116
        rows = len(t["sports"]) + bool(t["strengthLog"])
        step = min(17, 61 / max(1, rows - 1))
        for sport in t["sports"]:
            text(315, y, sport["name"], 9, width=130)
            text(475, y, f"{sport['sessions']}×", 9, MUTED, align="right")
            text(RIGHT, y, sport["time"], 9, bold=True, align="right")
            y += step
            if sport.get("breakdown"):
                focus = " · ".join(sport["breakdown"])
                text(315, y, focus, 8, BLUE, width=RIGHT - 315)
                y += step
    else:
        text(315, 99, "Kein Training eingetragen.", 9, MUTED)
    rule(192)
    pdf.restoreState()

    prior = report["prior"]
    count = len(prior["events"])
    title = 185 if compact else 214
    text(LEFT, title, "Training vor stärkeren Beschwerden", 11.5, bold=True)
    section = "1 Tag" if count == 1 else f"{count} Tage"
    section += f" ab {prior['threshold']}/10"
    if count > 3:
        section += " · 3 höchste Werte"
    text(RIGHT, title, section, 8.5, MUTED, align="right")
    if count:
        bar(LEFT, title + 5, RIGHT - LEFT, 14, PALE)
        for x, label in [
            (30, "Datum"),
            (89, "Beschwerden"),
            (282, "Vortag"),
            (428, "Zwei Tage vorher"),
        ]:
            text(x, title + 15, label, 8.5, MUTED, True)
        for i, event in enumerate(prior["events"][:3]):
            y = 218 + i * 21
            if i:
                rule(y - 13)
            text(30, y, f"{event['day']:%d.%m.%Y}", 8.5)
            text(89, y, f"{event['level']}/10", 8.5, bold=True)
            text(122, y, event["label"], 8.5, width=153)
            for x, entries in zip((282, 428), event["before"]):
                if not entries:
                    text(x, y, "Kein Eintrag", 8.5, MUTED)
                elif len(entries) == 1:
                    text(x, y, entries[0], 8.5, width=139)
                else:
                    # Keep an identified strength workout visible on busy days.
                    if len(entries) > 2:
                        first = next(
                            (e for e in entries if e.startswith("Kraft · ")), entries[0]
                        )
                        second = f"+ {len(entries) - 1} weitere Einheiten"
                    else:
                        first, second = entries
                    text(x, y - 5, first, 8, width=139)
                    text(x, y + 5, second, 8, width=139)
    else:
        text(LEFT, title + 20, prior["insight"], 9, MUTED)

    # Omit empty columns and comparisons that lack readings in either half.
    readings = [m for m in report["metrics"][1:] if m["count"]]
    top = 211 + min(count, 3) * 21 if compact else 267
    if readings:
        rule(top)
        heading, label_y, value_y = (14, 27, 41) if compact else (20, 37, 54)
        text(LEFT, top + heading, "Erholung", 11.5, bold=True)
        caption = "Mittelwerte"
        if any(m["delta"] for m in readings):
            caption += " · Änderung von der 1. zur 2. Hälfte"
        text(RIGHT, top + heading, caption, 8.5, MUTED, align="right")
        for i, m in enumerate(readings):
            x = LEFT + i * (RIGHT - LEFT) / len(readings)
            text(x, top + label_y, m["label"], 8.5, MUTED)
            text(x, top + value_y, m["average"], 11, bold=True)
            if m["delta"]:
                width = pdf.stringWidth(m["average"], "VeraBold", 11)
                text(x + width + 7, top + value_y, m["delta"], 8.5, MUTED)
        top += 49
    if compact:
        rule(top)
        name = history["complaints"][history["complaint"]]
        text(LEFT, top + 14, name, 10, bold=True, width=290)
        columns = [
            (30, "Datum"),
            (84, "Training"),
            (289, "Vortag"),
            (384, "Gleicher Tag"),
            (479, "Folgetag"),
        ]
        bar(LEFT, top + 19, RIGHT - LEFT, 13, PALE)
        for x, label in columns:
            text(x, top + 28, label, 8, MUTED, True)
        y = top + 43
        shows_sets = False
        if not history["days"]:
            text(30, y, "Keine passenden Tage.", 8, MUTED)
        for day in history["days"]:
            # Always keep each date with its ratings. Shorten long lists explicitly.
            cells = [
                [date.fromisoformat(day["day"]).strftime("%d.%m.%Y")],
                training_lines(day, history["sports"]),
                *(rating_lines(day[k], 87) for k in ("previous", "same", "next")),
            ]
            space = int((394 - y) // 9) + 1
            if space < 1 or (space == 1 and max(map(len, cells[2:])) > 1):
                break
            shows_sets |= space > 1 and any(s["exercises"] for s in day["sessions"])
            # A rating is shown in full or counted, never cut off.
            for i, lines in enumerate(cells[2:], 2):
                if len(lines) > space:
                    hidden = len(lines) - space + 1
                    cells[i] = [*lines[: space - 1], f"+ {hidden} weitere"]
            for (x, _), lines, width in zip(columns, cells, (50, 198, 87, 87, 87)):
                for i, line in enumerate(lines[:space]):
                    if i == space - 1 and len(lines) > space:
                        text(
                            x + width,
                            y + 9 * i,
                            f"+ {len(lines) - space} weitere",
                            7.5,
                            MUTED,
                            align="right",
                        )
                        width -= 50
                    text(x, y + 9 * i, line, 7.5, width=width)
            y += 9 * max(map(len, cells)) + 4
            if y <= 394:
                rule(y - 9)
        selection = history["sports"].get(history["sport"])
        caption = "Auszug" + (" · " + selection if selection else "")
        if shows_sets:
            caption += " · Änderung zum letzten Mal"
        text(RIGHT, top + 14, caption, 8, MUTED, align="right", width=250)
    rule(399 if compact else 388)
    text(
        LEFT,
        411 if compact else 403,
        "Für die Übersicht zählt der Tageshöchstwert. Die zeitliche Abfolge belegt keine Ursache.",
        8,
        MUTED,
    )
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
