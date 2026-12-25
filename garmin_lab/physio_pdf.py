"""Single A5 landscape sheet, drawn in memory with selectable text and vector charts."""

from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A5, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

WIDTH, HEIGHT = landscape(A5)
LEFT, RIGHT = 24, WIDTH - 24
INK, MUTED, BLUE = "#172c45", "#495e74", "#215cb9"
LINE, PALE = "#dbe4ed", "#f0f5fa"
# ReportLab ships these fonts on all platforms, including offline installations.
pdfmetrics.registerFont(TTFont("Vera", "Vera.ttf"))
pdfmetrics.registerFont(TTFont("VeraBold", "VeraBd.ttf"))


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

    start, end = report["start"], report["end"]
    days = report["days"]
    period = f"{start:%d.%m.%Y} bis {end:%d.%m.%Y}" if days > 1 else f"{end:%d.%m.%Y}"
    text(LEFT, 34, "Physio-Bericht", 17, bold=True)
    text(RIGHT, 33, period, 10, MUTED, align="right")
    rule(48)

    # Keep the latest rating and the period volume as the two focal points.
    s = report["symptoms"]
    text(LEFT, 69, "Beschwerden", 11.5, bold=True)
    if s["rated"]:
        coverage = (
            "1 Tag erfasst" if days == 1 else f"{s['rated']} von {days} Tagen erfasst"
        )
        text(281, 69, coverage, 8.5, MUTED, align="right")
        text(LEFT, 97, f"{s['lastLevel']}/10", 19, BLUE, True)
        text(281, 95, f"Zuletzt am {s['lastDay']:%d.%m.%Y}", 9, MUTED, align="right")
        text(LEFT, 118, f"Ø {s['average']}   ·   Max. {s['maximum']}", 9, MUTED)
        if len(s["recent"]) > 1:
            course = "  ›  ".join(str(v) for v in s["recent"])
            text(281, 118, "Verlauf   " + course, 9, MUTED, align="right")
        if s["frequent"]:
            text(LEFT, 139, "Häufigste Beschwerden", 8.5, MUTED)
        for i, item in enumerate(s["frequent"]):
            y = 156 + i * 16
            text(LEFT, y, item["label"], 9, width=207)
            n = item["days"]
            text(281, y, "1 Tag" if n == 1 else f"{n} Tage", 9, align="right")
        if not s["frequent"]:
            text(LEFT, 151, "Alle erfassten Werte lagen bei 0/10.", 9, MUTED)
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

    prior = report["prior"]
    count = len(prior["events"])
    text(LEFT, 214, "Training vor stärkeren Beschwerden", 11.5, bold=True)
    section = "1 Tag" if count == 1 else f"{count} Tage"
    section += f" ab {prior['threshold']}/10"
    if count > 3:
        section += " · 3 höchste Werte"
    text(RIGHT, 214, section, 8.5, MUTED, align="right")
    if count:
        bar(LEFT, 225, RIGHT - LEFT, 19, PALE)
        for x, label in [
            (30, "Datum"),
            (89, "Beschwerden"),
            (282, "Vortag"),
            (428, "Zwei Tage vorher"),
        ]:
            text(x, 238, label, 8.5, MUTED, True)
        for i, event in enumerate(prior["events"][:3]):
            y = 260 + i * 23
            if i:
                rule(y - 14)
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
        text(LEFT, 238, prior["insight"], 9, MUTED)

    # Omit empty columns and comparisons that lack readings in either half.
    readings = [m for m in report["metrics"][1:] if m["count"]]
    if readings:
        top = min(322, 267 + min(count, 3) * 19)
        rule(top)
        text(LEFT, top + 20, "Erholung", 11.5, bold=True)
        caption = "Mittelwerte"
        if any(m["delta"] for m in readings):
            caption += " · Änderung von der 1. zur 2. Hälfte"
        text(RIGHT, top + 20, caption, 8.5, MUTED, align="right")
        for i, m in enumerate(readings):
            x = LEFT + i * (RIGHT - LEFT) / len(readings)
            text(x, top + 37, m["label"], 8.5, MUTED)
            text(x, top + 54, m["average"], 11, bold=True)
            if m["delta"]:
                width = pdf.stringWidth(m["average"], "VeraBold", 11)
                text(x + width + 7, top + 54, m["delta"], 8.5, MUTED)
    rule(388)
    text(
        LEFT,
        403,
        "Pro Tag zählt der höchste erfasste Symptomwert. Die zeitliche Abfolge belegt keine Ursache.",
        8,
        MUTED,
    )
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
