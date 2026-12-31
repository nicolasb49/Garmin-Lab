"""Two A5 landscape pages, drawn in memory with selectable text and vector charts.

The front answers the first questions within seconds. The back is for looking things up."""

from datetime import date
from io import BytesIO

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A5, landscape
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

from .complaints import MOMENTS

WIDTH, HEIGHT = landscape(A5)
LEFT, RIGHT = 24, WIDTH - 24
INK, MUTED = "#17202e", "#55637a"
LINE, PALE, USUAL = "#dbe0e7", "#eef1f5", "#c3ccd8"
WARN, GOOD, SAME = "#87500a", "#0b6b51", "#69788d"
# The app's light colours: fill and text for ratings 1–2, 3–4, 5–6 and 7–10.
PAIN = (
    ("#e8a0ad", "#3d0f1a"),
    ("#dc7788", "#2b0710"),
    ("#c24a63", "#ffffff"),
    ("#8f2543", "#ffffff"),
)
# Pale versions of the sport colours, so the ratings stay the strongest marks.
TINTS = {
    "running": "#fbdfd2",
    "cycling": "#cfece8",
    "swimming": "#d8e7f8",
    "strength": "#e0d7ee",
    None: "#e2e6eb",
}
WEEKDAYS = ("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")
TRENDS = {
    "better": ("Besser", GOOD),
    "same": ("Etwa gleich", INK),
    "worse": ("Schlechter", PAIN[2][0]),
    None: ("Offen", MUTED),
}
LOADS = {
    "above": ("mehr als üblich", WARN),
    "within": ("wie üblich", MUTED),
    "below": ("weniger als üblich", MUTED),
    None: ("noch kein Vergleich", MUTED),
}
# ReportLab ships these fonts on all platforms, including offline installations.
pdfmetrics.registerFont(TTFont("Vera", "Vera.ttf"))
pdfmetrics.registerFont(TTFont("VeraBold", "VeraBd.ttf"))


def rating(level):
    return "Nicht bewertet" if level is None else f"{level}/10"


def around(ratings):
    return " · ".join(f"{MOMENTS[r['phase']]} {r['level']}" for r in ratings)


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


class Sheet:
    """A canvas measured from the top edge."""

    def __init__(self, buffer):
        self.pdf = Canvas(buffer, pagesize=(WIDTH, HEIGHT), lang="de")
        self.pdf.setTitle("Physio-Bericht")
        self.pdf.setAuthor("Garmin Lab")

    def width(self, value, size, bold=False):
        return self.pdf.stringWidth(str(value), "VeraBold" if bold else "Vera", size)

    def text(
        self, x, top, value, size=9, ink=INK, bold=False, align="left", width=None
    ):
        value = " ".join(str(value).split())
        if width and self.width(value, size, bold) > width:
            low, high = 0, len(value)
            while low < high:
                mid = (low + high + 1) // 2
                if self.width(value[:mid] + "…", size, bold) <= width:
                    low = mid
                else:
                    high = mid - 1
            value = value[:low].rstrip() + "…"
        self.pdf.setFillColor(HexColor(ink))
        self.pdf.setFont("VeraBold" if bold else "Vera", size)
        draw = {
            "left": self.pdf.drawString,
            "right": self.pdf.drawRightString,
            "center": self.pdf.drawCentredString,
        }
        draw[align](x, HEIGHT - top, value)

    def bar(self, x, y, w, h, color, radius=0):
        self.pdf.setFillColor(HexColor(color))
        self.pdf.roundRect(x, HEIGHT - y - h, w, h, radius, stroke=0, fill=1)

    def rule(self, y, left=LEFT, right=RIGHT):
        self.bar(left, y, right - left, 0.7, LINE)

    def arrow(self, x, y, size, direction, color):
        """A triangle for higher or lower, two bars for the same. Readable in grey."""
        self.pdf.setFillColor(HexColor(color))
        if not direction:
            for offset in (0.2, 0.58):
                self.bar(x, y + size * offset, size, size * 0.2, color)
            return
        base, tip = (y + size, y) if direction > 0 else (y, y + size)
        path = self.pdf.beginPath()
        path.moveTo(x, HEIGHT - base)
        path.lineTo(x + size, HEIGHT - base)
        path.lineTo(x + size / 2, HEIGHT - tip)
        path.close()
        self.pdf.drawPath(path, stroke=0, fill=1)

    def header(self, title, report):
        start, end = report["start"], report["end"]
        period = f"{start:%d.%m.%Y} bis {end:%d.%m.%Y}"
        if report["days"] == 1:
            period = f"{end:%d.%m.%Y}"
        self.text(LEFT, 32, title, 12, bold=True)
        self.text(RIGHT, 32, period, 9, MUTED, align="right")
        self.rule(40)


def pain_step(level):
    return 0 if level < 3 else 1 if level < 5 else 2 if level < 7 else 3


def short_date(day, end):
    if isinstance(day, str):
        day = date.fromisoformat(day)
    return f"{day:%d.%m.}" if day.year == end.year else f"{day:%d.%m.%y}"


def facts(sheet, g, end):
    """The main complaint in four answers: how much, since when, at worst, which way."""

    def day(value):
        return short_date(value, end)

    now, peak, course = g["now"], g["peak"], g["course"]
    before = course["before"]
    known = "seit" if before else "mindestens seit"
    length = "1 Tag" if course["days"] == 1 else f"{course['days']} Tage"
    earlier = (
        f"davor {before['level']}/10 am {day(before['day'])}"
        if before
        else "keine früheren Werte"
    )
    trend, ink = TRENDS[g["trend"]]
    level = now["level"]
    items = [
        (
            f"Zuletzt am {day(now['day'])}",
            f"{level}/10",
            "Tageswert",
            PAIN[max(2, pain_step(level))][0] if level else GOOD,
        ),
        (
            f"{'Spürbar' if course['present'] else 'Beschwerdefrei'} {known}",
            day(course["since"]),
            f"{length} · {earlier}",
            INK,
        ),
        ("Höchster Wert", f"{peak['level']}/10", f"am {day(peak['day'])}", INK),
        (
            "Verlauf",
            trend,
            "letzte 3 gegen 7 Tage davor" if g["trend"] else "zu wenige Werte",
            ink,
        ),
    ]
    sheet.text(LEFT, 60, g["label"], 15, bold=True, width=RIGHT - LEFT)
    for x, (caption, value, note, ink) in zip((LEFT, 146, 326, 436), items):
        sheet.text(x, 77, caption, 8, MUTED)
        sheet.text(x, 97, value, 18 if x == LEFT else 15, ink, True)
        sheet.text(x, 109, note, 7.5, MUTED)


def day_grid(sheet, grid, end, top):
    """Ratings above training minutes, one column per date."""
    days = grid["days"]
    left = 172
    step = min((RIGHT - left) / len(days), 34)
    dense = len(days) > 20
    row, gap = 14, 1.2 if dense else 2

    def cells(y, values, paint):
        for i, value in enumerate(values):
            x = left + i * step
            fill, ink, label = paint(value)
            if fill:
                sheet.bar(x, y, step - gap, row - 2, fill, 2)
            if label is not None:
                size = 6 if dense else 8
                center = x + (step - gap) / 2
                bold = fill not in (None, PALE)
                sheet.text(center, y + 8.6, label, size, ink, bold, "center")

    def rating_cell(level):
        if level is None:
            return None, USUAL, "–"
        if not level:
            return PALE, MUTED, 0
        return (*PAIN[pain_step(level)], level)

    for i, day in enumerate(days):
        x = left + i * step + (step - gap) / 2
        latest = day == end
        size = 5.5 if dense else 7
        sheet.text(x, top + 7, WEEKDAYS[day.weekday()], size, MUTED, align="center")
        ink = INK if latest else MUTED
        sheet.text(x, top + 16, f"{day:%d}", size + 0.5, ink, latest, "center")
    y = top + 20
    if grid["complaints"]:
        sheet.text(LEFT, top + 16, "Beschwerden, 0 bis 10", 7.5, MUTED)
        for i, item in enumerate(grid["complaints"]):
            sheet.text(LEFT, y + 9, item["label"], 8, bold=not i, width=left - LEFT - 6)
            cells(y, item["levels"], rating_cell)
            y += row
        if grid["moreComplaints"]:
            note = f"+ {grid['moreComplaints']} weitere Beschwerden"
            sheet.text(LEFT, y + 8, note, 7.5, MUTED)
            y += 11
        y += 12
    sheet.text(LEFT, y - 3, "Training, Minuten", 7.5, MUTED)
    if not grid["training"]:
        sheet.text(LEFT, y + 9, "Kein Training eingetragen.", 8)
        return y + row
    for item in grid["training"]:
        tint = TINTS[item["sport"]]
        sheet.text(LEFT, y + 9, item["name"], 8, width=left - LEFT - 6)
        cells(
            y,
            item["minutes"],
            lambda m, tint=tint: (
                (None, INK, None) if m is None else (tint, INK, m or "•")
            ),
        )
        y += row
    return y


def responses(sheet, g, top, end):
    """How the main complaint changed across each kind of training."""
    rows = g["response"]["rows"][:4]
    sheet.text(LEFT, top, "Reaktion auf Training", 10, bold=True)
    note = f"Wert am Tag danach gegen den Tag davor, seit {short_date(g['response']['start'], end)}"
    sheet.text(LEFT, top + 11, note, 7.5, MUTED)
    if not rows:
        sheet.text(LEFT, top + 27, "Noch zu wenige Werte an Folgetagen.", 8, MUTED)
    y = top + 27
    for r in rows:
        # One day alone never stands out.
        often = r["days"] > 1 and r["higher"] * 2 > r["days"]
        sheet.text(LEFT, y, r["name"], 8, bold=often, width=104)
        x = 134
        outcomes = (
            ("higher", 1, PAIN[2][0]),
            ("same", 0, SAME),
            ("lower", -1, GOOD),
        )
        if r["days"] <= 8:
            for key, direction, color in outcomes:
                for _ in range(r[key]):
                    sheet.arrow(x, y - 6.5, 7, direction, color)
                    x += 10
        else:
            for key, _, color in outcomes:
                width = 78 * r[key] / r["days"]
                if width:
                    sheet.bar(x, y - 6.5, width, 7, color)
                x += width
        share = f"{r['higher']} von {r['days']} höher"
        sheet.text(290, y, share, 8, bold=often, align="right")
        y += 13
    if g["around"]:
        parts = around(g["around"]["ratings"])
        day = short_date(g["around"]["day"], end)
        line = f"Rund ums Training am {day}: {parts}"
        sheet.text(LEFT, y + 1, line, 7.5, MUTED, width=266)


def weekly_load(sheet, load, top, end):
    left = 315
    sheet.text(left, top, "Belastung der letzten 7 Tage", 10, bold=True)
    bounds = " bis ".join(short_date(load[k], end) for k in ("start", "end"))
    note = f"{bounds} gegen die übliche Woche"
    sheet.text(left, top + 11, note, 7.5, MUTED)
    y = top + 27
    if not load["rows"]:
        sheet.text(left, y, "Kein Training eingetragen.", 8, MUTED)
    for r in load["rows"][:5]:
        more = r["state"] == "above"
        state, ink = LOADS[r["state"]]
        sheet.text(left, y, r["name"], 8, width=96)
        sheet.text(462, y, r["value"], 8, bold=True, align="right")
        if r["usual"]:
            state = f"üblich {r['usual']}"
        if more:
            sheet.arrow(470, y - 6.5, 7, 1, WARN)
        sheet.text(RIGHT, y, state, 8, ink, more, "right")
        y += 13


def front(sheet, report):
    g, end = report["glance"], report["end"]
    sheet.header("Physio-Bericht", report)
    if g["complaint"]:
        facts(sheet, g, end)
        sheet.rule(117)
        top = 121
    else:
        sheet.text(LEFT, 60, "Keine Symptomwerte im Zeitraum.", 11, MUTED)
        top = 72
    bottom = day_grid(sheet, g["grid"], end, top) + 5
    sheet.rule(bottom)
    if g["complaint"]:
        responses(sheet, g, bottom + 16, end)
    weekly_load(sheet, g["load"], bottom + 16, end)
    sheet.rule(396)
    note = "– nicht bewertet. Die zeitliche Abfolge belegt keine Ursache."
    if len(g["grid"]["days"]) < report["days"]:
        note = f"Tabelle: letzte {len(g['grid']['days'])} Tage. " + note
    sheet.text(LEFT, 408, note, 7.5, MUTED)


def totals(sheet, t):
    sheet.text(LEFT, 57, "Training im Zeitraum", 10, bold=True)
    count = "1 Einheit" if t["sessions"] == 1 else f"{t['sessions']} Einheiten"
    if t["sessions"]:
        days = "1 Tag" if t["activeDays"] == 1 else f"{t['activeDays']} Tagen"
        count += f" · {t['time']} an {days}"
    if t["rehab"]:
        count += f" · {t['rehab']}× Reha separat"
    sheet.text(RIGHT, 57, count, 8.5, MUTED, align="right")
    parts = []
    for sport in t["sports"]:
        part = f"{sport['name']} {sport['sessions']}×, {sport['time']}"
        if sport.get("breakdown"):
            part += f" ({', '.join(sport['breakdown'])})"
        parts.append(part)
    line = " · ".join(parts) or "Kein Training eingetragen."
    lines = simpleSplit(line, "Vera", 8, RIGHT - LEFT)
    for i, value in enumerate(lines[:3]):
        sheet.text(LEFT, 70 + 11 * i, value, 8)
    return 70 + 11 * min(len(lines), 3)


def stronger_days(sheet, prior, top):
    count = len(prior["events"])
    sheet.text(LEFT, top + 14, "Training vor stärkeren Beschwerden", 10, bold=True)
    section = "1 Tag" if count == 1 else f"{count} Tage"
    section += f" ab {prior['threshold']}/10"
    if count > 3:
        section += " · 3 höchste Werte"
    sheet.text(RIGHT, top + 14, section, 8.5, MUTED, align="right")
    if not count:
        sheet.text(LEFT, top + 28, prior["insight"], 8.5, MUTED)
        return top + 36
    sheet.bar(LEFT, top + 19, RIGHT - LEFT, 13, PALE)
    for x, label in [
        (30, "Datum"),
        (89, "Beschwerden"),
        (282, "Vortag"),
        (428, "Zwei Tage vorher"),
    ]:
        sheet.text(x, top + 28, label, 8, MUTED, True)
    for i, event in enumerate(prior["events"][:3]):
        y = top + 45 + i * 20
        if i:
            sheet.rule(y - 13)
        sheet.text(30, y, f"{event['day']:%d.%m.%Y}", 8)
        sheet.text(89, y, f"{event['level']}/10", 8, bold=True)
        sheet.text(122, y, event["label"], 8, width=153)
        for x, entries in zip((282, 428), event["before"]):
            if not entries:
                sheet.text(x, y, "Kein Eintrag", 8, MUTED)
            elif len(entries) == 1:
                sheet.text(x, y, entries[0], 8, width=139)
            else:
                # Keep an identified strength workout visible on busy days.
                if len(entries) > 2:
                    first = next(
                        (e for e in entries if e.startswith("Kraft · ")), entries[0]
                    )
                    second = f"+ {len(entries) - 1} weitere Einheiten"
                else:
                    first, second = entries
                sheet.text(x, y - 5, first, 7.5, width=139)
                sheet.text(x, y + 4, second, 7.5, width=139)
    return top + 52 + (min(count, 3) - 1) * 20


def recovery(sheet, readings, top):
    sheet.text(LEFT, top + 14, "Erholung", 10, bold=True)
    caption = "Mittelwerte"
    if any(m["delta"] for m in readings):
        caption += " · Änderung von der 1. zur 2. Hälfte"
    sheet.text(RIGHT, top + 14, caption, 8, MUTED, align="right")
    for i, m in enumerate(readings):
        x = LEFT + i * (RIGHT - LEFT) / len(readings)
        sheet.text(x, top + 27, m["label"], 8, MUTED)
        sheet.text(x, top + 40, m["average"], 10, bold=True)
        if m["delta"]:
            offset = sheet.width(m["average"], 10, True) + 7
            sheet.text(x + offset, top + 40, m["delta"], 8, MUTED)
    return top + 48


def excerpt(sheet, history, top):
    """Training days next to the main complaint. Uses whatever room is left."""
    name = history["complaints"][history["complaint"]]
    sheet.text(LEFT, top + 14, name, 10, bold=True, width=290)
    columns = [
        (30, "Datum", 50),
        (84, "Training", 198),
        (289, "Vortag", 70),
        (365, "Gleicher Tag", 128),
        (499, "Folgetag", 67),
    ]
    sheet.bar(LEFT, top + 19, RIGHT - LEFT, 13, PALE)
    for x, label, _ in columns:
        sheet.text(x, top + 28, label, 8, MUTED, True)
    y = top + 43
    shows_sets = False
    if not history["days"]:
        sheet.text(30, y, "Keine passenden Tage.", 8, MUTED)
    for day in history["days"]:
        # Always keep each date with its ratings. Shorten long lists explicitly.
        same = day["same"]
        detail = around(same["around"])
        cells = [
            [date.fromisoformat(day["day"]).strftime("%d.%m.%Y")],
            training_lines(day, history["sports"]),
            [rating(day["previous"])],
            [rating(same["level"])],
            ["Noch nicht" if day["nextPending"] else rating(day["next"])],
        ]
        space = int((391 - y) // 9) + 1
        if space < 1:
            break
        shows_sets |= space > 1 and any(s["exercises"] for s in day["sessions"])
        if detail:
            offset = sheet.width(cells[3][0], 7.5) + 6
            sheet.text(365 + offset, y, detail, 7, MUTED, width=128 - offset)
        for (x, _, width), lines in zip(columns, cells):
            for i, line in enumerate(lines[:space]):
                if i == space - 1 and len(lines) > space:
                    more = f"+ {len(lines) - space} weitere"
                    sheet.text(x + width, y + 9 * i, more, 7.5, MUTED, align="right")
                    width -= 50
                sheet.text(x, y + 9 * i, line, 7.5, width=width)
        y += 9 * max(map(len, cells)) + 4
        if y <= 391:
            sheet.rule(y - 9)
    selection = history["sports"].get(history["sport"])
    caption = "Auszug" + (" · " + selection if selection else "")
    if shows_sets:
        caption += " · Änderung zum letzten Mal"
    sheet.text(RIGHT, top + 14, caption, 8, MUTED, align="right", width=250)


def back(sheet, report):
    sheet.header("Zum Nachschlagen", report)
    top = totals(sheet, report["training"])
    if report["symptoms"]["rated"]:
        sheet.rule(top)
        top = stronger_days(sheet, report["prior"], top)
    readings = [m for m in report["metrics"][1:] if m["count"]]
    if readings:
        sheet.rule(top)
        top = recovery(sheet, readings, top)
    if report["history"]["complaint"]:
        sheet.rule(top)
        excerpt(sheet, report["history"], top)
    sheet.rule(396)
    note = "Es zählt der Tageswert. Werte vor/nach dem Training stehen daneben. Die zeitliche Abfolge belegt keine Ursache."
    sheet.text(LEFT, 408, note, 7.5, MUTED)


def render_pdf(report):
    buffer = BytesIO()
    sheet = Sheet(buffer)
    for page in (front, back):
        page(sheet, report)
        sheet.pdf.showPage()
    sheet.pdf.save()
    return buffer.getvalue()
