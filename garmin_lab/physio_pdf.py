"""Single A5 landscape sheet, drawn in memory with selectable text and vector charts."""

from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A5, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

WIDTH, HEIGHT = landscape(A5)
LEFT, RIGHT = 22, WIDTH - 22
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
    bar(LEFT, 16, 3, 18, BLUE)
    text(LEFT + 10, 31, "Physio-Bericht", 17, bold=True)
    text(RIGHT, 29, period, 10.5, BLUE, True, "right")
    rule(44)

    # Daily maxima and the two most frequent non-zero region/symptom pairs.
    s = report["symptoms"]
    text(LEFT, 62, "Symptomatik", 11.5, bold=True)
    text(
        284, 62, f"Bewertete Tage · {s['rated']} von {days}", 8.5, MUTED, align="right"
    )
    if s["rated"]:
        cx, cy = 54, HEIGHT - 99
        angle = 90
        pdf.setLineWidth(8)
        for i, band in enumerate(s["bands"]):
            sweep = 360 * band["count"] / s["rated"]
            y = 81 + i * 13
            pdf.setStrokeColor(HexColor(band["color"]))
            if sweep:
                pdf.arc(cx - 24, cy - 24, cx + 24, cy + 24, angle, -sweep)
                angle -= sweep
            pdf.setFillColor(HexColor(band["color"]))
            pdf.circle(103, HEIGHT - y + 3, 3.2, fill=1, stroke=0)
            text(112, y, band["label"], 8.5, MUTED)
            text(163, y, band["count"], 8.5, bold=True, align="right")
        text(
            cx,
            99,
            s["average"],
            12,
            bold=True,
            align="center",
        )
        text(cx, 111, "Ø / 10", 8, MUTED, align="center")
        text(183, 81, f"Zuletzt am {s['lastDay']:%d.%m.%y}", 8, MUTED)
        text(183, 95, f"{s['lastLevel']} / 10", 12, BLUE, True)
        text(183, 109, "Höchstwert", 8, MUTED)
        text(183, 122, f"{s['maximum']} / 10", 10, bold=True)
        if s["frequent"]:
            text(LEFT, 137, "Häufigste Beschwerden · Tage mit Werten über 0", 8, MUTED)
        for i, item in enumerate(s["frequent"]):
            y = 150 + i * 12
            text(LEFT, y, item["label"], 8.5, width=192)
            n = item["days"]
            text(
                284, y, f"{n} Tag" if n == 1 else f"{n} Tage", 8.5, MUTED, align="right"
            )
        if not s["frequent"]:
            text(LEFT, 150, "Alle erfassten Werte lagen bei 0/10.", 9, MUTED)
    else:
        text(LEFT, 106, "Keine Symptomwerte im Zeitraum.", 9, MUTED)

    bar(298, 54, 0.7, 109, LINE)
    t = report["training"]
    text(313, 62, "Training", 11.5, bold=True)
    if t["sessions"]:
        text(RIGHT, 62, t["time"], 11, BLUE, True, "right")
        n, d = t["sessions"], t["activeDays"]
        sessions = "1 Einheit" if n == 1 else f"{n} Einheiten"
        active = "1 Tag" if d == 1 else f"{d} Tagen"
        text(313, 79, f"{sessions} an {active}", 8.5, MUTED)
        step = min(19, 76 / len(t["sports"]))
        for i, sport in enumerate(t["sports"]):
            y = 98 + i * step
            text(313, y, f"{sport['sessions']}× {sport['name']}", 8.5, width=114)
            if sport["seconds"]:
                bar(432, y - 6, 70, 5, LINE)
                bar(432, y - 6, 70 * sport["seconds"] / t["seconds"], 5, BLUE)
            text(RIGHT, y, sport["time"], 8.5, align="right")
    else:
        text(313, 106, "Kein Training eingetragen.", 9, MUTED)
    text(RIGHT, 79, f"Reha separat · {t['rehab']}×", 8.5, MUTED, align="right")
    rule(173)

    text(LEFT, 191, "Verlauf und Erholung", 11.5, bold=True)
    if days > 1:
        text(
            RIGHT,
            191,
            f"Mittelwerte · 2. Hälfte ab {report['split']:%d.%m.%Y}",
            8.5,
            MUTED,
            align="right",
        )
    bar(LEFT, 212, RIGHT - LEFT, 16, PALE)
    labels = ["Erfasste Tage", "Gesamt", "1. Hälfte", "2. Hälfte"]
    for i, label in enumerate(labels if days > 1 else labels[:2]):
        text(28, 207 + i * 17, label, 8, MUTED, i == 1)
    for i, item in enumerate(report["metrics"]):
        x = 151 + i * 93
        text(x, 207, f"{item['label']} ({item['count']})", 8, MUTED, align="center")
        text(x, 224, item["average"] or "—", 9, INK, True, "center")
        for j, key in enumerate(("first", "second") if days > 1 else ()):
            text(x, 241 + j * 17, item[key] or "—", 8.5, MUTED, align="center")
    rule(267)

    prior = report["prior"]
    count = len(prior["events"])
    text(LEFT, 285, "Training an den beiden Vortagen", 11.5, bold=True)
    section = "1 Tag" if count == 1 else f"{count} Tage"
    section += f" ab {prior['threshold']}/10"
    if count > 3:
        section += " · 3 höchste Tageswerte"
    text(RIGHT, 285, section, 8.5, BLUE, True, "right")
    text(LEFT, 300, prior["insight"], 9, MUTED, width=RIGHT - LEFT)
    if count:
        bar(LEFT, 308, RIGHT - LEFT, 17, PALE)
        for x, label in [
            (28, "Datum"),
            (89, "Wert"),
            (130, "Region · Symptom"),
            (307, "Vortag"),
            (445, "Zwei Tage vorher"),
        ]:
            text(x, 320, label, 8, MUTED, True)
        for i, event in enumerate(prior["events"][:3]):
            y = 339 + i * 22
            if i:
                rule(y - 14)
            text(28, y, f"{event['day']:%d.%m.%Y}", 8.5)
            text(89, y, f"{event['level']}/10", 8.5, bold=True)
            text(130, y, event["label"], 8.5, width=169)
            for x, entries in zip((307, 445), event["before"]):
                if not entries:
                    text(x, y, "Kein Eintrag", 8.5, MUTED)
                elif len(entries) == 1:
                    text(x, y, entries[0], 8.5, width=125)
                else:
                    text(x, y - 5, entries[0], 8, width=125)
                    rest = (
                        entries[1]
                        if len(entries) == 2
                        else f"+ {len(entries) - 1} weitere Einheiten"
                    )
                    text(x, y + 4, rest, 8, width=125)
    rule(395)
    text(
        LEFT,
        408,
        "Pro Tag zählt der höchste Symptomwert. Fehlende Angaben bleiben offen. Die zeitliche Abfolge belegt keine Ursache.",
        8,
        MUTED,
    )
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
