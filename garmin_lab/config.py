from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB = ROOT / "processed" / "garmin.sqlite"
REPORTS = ROOT / "reports"
TIMEZONE = "Europe/Berlin"
SPORTS = {"running": "Laufen", "cycling": "Radfahren", "soccer": "Fußball", "strength": "Krafttraining"}
COLORS = {"Laufen": "#168B75", "Radfahren": "#386BC0", "Fußball": "#D89532", "Krafttraining": "#9264B3"}


def data_dir():
    # Preserve the user's existing spelling; also works on case-sensitive filesystems.
    for name in ("Data", "data"):
        if (ROOT / name).is_dir():
            return ROOT / name
    return ROOT / "Data"
