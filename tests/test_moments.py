from datetime import date, timedelta
from urllib.parse import parse_qs, urlsplit

from garmin_lab import db
from garmin_lab.moments import changes, discover, link, returns


def test_sport_return_needs_coverage_and_counts_other_sports():
    d = date(2025, 2, 1)
    days = [{"day": str(d + timedelta(days=i))} for i in range(50)]
    rows = [
        {"sport": sport, "start": days[i]["day"]}
        for sport, i in [("running", 0), ("cycling", 6), ("running", 21)]
    ]
    assert not list(returns(rows, days[3:], d, d + timedelta(days=49)))
    assert next(returns(rows, days, d, d + timedelta(days=49)))[3:] == (
        20,
        {"cycling": 1},
    )
    with db.connect() as c:
        for i, r in enumerate(rows):
            c.execute(
                "INSERT INTO sources(id,summary,fit_status) VALUES(?,'{}','Imported')",
                (i,),
            )
            c.execute(
                "INSERT INTO sessions VALUES(?,?,?,?,?,3600,10000,'{}','{}',NULL,'[]')",
                (str(i), i, r["start"], r["sport"], "Session"),
            )
        events = discover(c, days, d, d + timedelta(days=49))
    assert events[0]["title"] == "Return to running"
    assert "20 days" in events[0]["text"] and "Too few" in events[0]["text"]
    assert "from=2025-02-22" in events[0]["link"]


def test_changes_need_coverage():
    old = {
        "observed": 14,
        "untimed": 0,
        "time": 7200,
        "sports": {"running": 7200},
        "zones": [0] * 6,
        "covered": True,
    }
    new = {**old, "time": 14400, "zones": [0] * 5 + [1800]}
    recovery = {k: {"delta": None} for k in ("sleep", "hrv", "resting")}
    assert len(list(changes(old, new, recovery))) == 3
    assert not list(changes(old, {**new, "observed": 13}, recovery))
    assert len(list(changes(old, {**new, "covered": False}, recovery))) == 2


def test_link_preserves_matching_band():
    g = {
        "metric": "pace",
        "event": "140–<145 bpm",
        "condition": "B & C",
        "unit": "pace",
    }
    url = link("running", "2025-01-01", "2025-02-01", "2025-02-07", ["time"], g)
    assert (
        parse_qs(urlsplit(url).fragment.split("?")[1])["group"][0]
        == '["pace","140–<145 bpm","B & C","pace"]'
    )
