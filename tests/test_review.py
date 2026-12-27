from datetime import date, timedelta

from garmin_lab.review import review

END = date(2026, 3, 14)


def days(n=56):
    return [
        {"day": str(END - timedelta(days=i)), "hrv": 40 if i >= 28 else 45}
        for i in range(n)
    ]


def session(i, k="running", duration=1800):
    return {
        "start": str(END - timedelta(days=i)) + "T14:00",
        "id": str(i) + k,
        "sport": k,
        "duration": duration,
    }


def test_adjacent_windows_and_unique_training_days():
    result = review(
        [session(i) for i in (-1, 0, 27, 28, 55, 56)] + [session(0, "swimming")],
        days(),
        END,
    )
    assert result["changes"]["sessions"] == {
        "current": 3,
        "previous": 2,
        "delta": 1,
        "percent": 50,
    }
    assert result["changes"]["trainingDays"]["current"] == 2
    assert result["changes"]["longest"]["current"] == 26
    assert result["changes"]["time"]["delta"] == 1800
    assert result["changes"]["swimming"]["percent"] is None
    assert result["weeks"][0]["time"] == 1800
    assert result["weeks"][-1]["time"] == 3600
    assert result["recovery"]["hrv"]["delta"] == 5
    assert len(result["heat"]) == 56 and len(result["heat"][-1]["ids"]) == 2


def test_missing_day_and_duration_suppress_changes():
    r = review([session(0)], days(44), END)
    assert r["heat"][0]["seconds"] is None
    assert r["heat"][-2]["seconds"] == 0
    assert r["changes"]["time"]["percent"] is None
    assert r["recovery"]["hrv"]["pairs"] == 16
    assert r["recovery"]["hrv"]["delta"] is None
    r = review([session(0, duration=None), session(30)], days(), END)
    assert r["changes"]["sessions"]["delta"] == 0
    assert r["changes"]["time"]["delta"] is None
    assert r["heat"][-1]["seconds"] is None
    assert review([], [], END)["changes"]["sessions"]["current"] is None


def test_unknown_duration_does_not_make_another_sport_incomparable():
    r = review([session(1), session(3, "cycling", None), session(30)], days(), END)
    assert r["changes"]["cycling"]["current"] is None
    assert r["changes"]["cycling"]["delta"] is None
    assert r["changes"]["running"]["delta"] == 0
    assert r["changes"]["time"]["delta"] is None
    partial = review([session(1)], days(5), END)
    assert partial["changes"]["cycling"]["current"] is None
