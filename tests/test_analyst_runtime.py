import json

import pytest

from garmin_lab import db
from garmin_lab.analyst import runtime as rt


def comment(text="Pace improved under matching conditions.", source="F1"):
    return {
        "source": source,
        "interpretation": text,
        "followup": "Was the route similar?",
    }


def test_only_valid_references_and_no_generated_numbers_or_advice():
    facts = rt.synthetic()["facts"]
    for text in [
        "Faster by 300 percent",
        "You ran slower by about sixteen seconds per kilometer.",
        "Your overnight recovery time was stable.",
        "This proves a diagnosis.",
        "You should run harder.",
        "Double your mileage",
        "Visit https://test",
    ]:
        assert not rt.verified({"comments": [comment(text)]}, facts)
    assert not rt.verified({"comments": [comment(source="X")]}, facts)
    v = rt.verified(
        {"comments": [comment(), comment(), comment("Sleep improved.", "F2")]}, facts
    )
    assert (
        "significant"
        not in rt.verified(
            {"comments": [comment("Pace improved significantly.")]}, facts
        )[0]["interpretation"]
    )
    assert len(v) == 2
    assert "needs more" in v[1]["interpretation"]


def test_settings_and_unsupported_replies_fall_back(monkeypatch):
    def offline(*args):
        raise rt.Unavailable("Offline")

    monkeypatch.setattr(rt, "request", offline)
    assert not rt.status()["available"]
    assert rt.interpret(rt.synthetic())["notice"] == "Offline"
    rt.save(rt.Preferences(enabled=False))
    assert "off" in rt.interpret(rt.synthetic())["notice"]
    assert not rt.preferences().journal


def test_request_rejects_remote_model_before_prompt(monkeypatch):
    def fake(path, payload):
        assert path == "show" and payload == {"model": rt.MODEL}
        return {"remote_host": "https://example.org"}

    monkeypatch.setattr(rt, "request", fake)
    assert "remote" in rt.interpret(rt.synthetic())["notice"]


def test_journal_requires_opt_in_and_model_gets_no_links_or_ids(monkeypatch):
    calls = []

    def fake(path, payload):
        if path == "show":
            return {"model_info": {"local": True}}
        calls.append(payload)
        return {"message": {"content": json.dumps({"comments": [comment()]})}}

    monkeypatch.setattr(rt, "request", fake)
    r = rt.synthetic()
    r["facts"][0]["ids"] = ["example-id"]
    with db.connect() as c:
        c.execute(
            "INSERT INTO sources(id,summary,fit_status) VALUES(1,'{}','Imported')"
        )
        c.execute(
            """INSERT INTO sessions VALUES('example-id',1,'2025-01-08','running','PRIVATE',1200,4000,'{}','{}',NULL,'[]')"""
        )
        c.execute(
            "INSERT INTO journals VALUES('example-id',?)",
            (db.encode({"notes": "Hilly route", "feedback": "PRIVATE"}),),
        )
    for enabled in (False, True):
        answer = rt.interpret(r, prefs=rt.Preferences(journal=enabled))
        assert answer["comments"] == [comment()]
        payload = calls[-1]
        assert payload["options"]["num_ctx"] == 4096 and payload["think"] is False
        assert ("Hilly route" in str(payload)) == enabled
        assert "PRIVATE" not in str(payload) and "example-id" not in str(payload)


def test_no_external_http_or_proxy(monkeypatch):
    class Stub:
        def __init__(self, **kw):
            assert kw["base_url"] == "http://127.0.0.1:11434/api/"
            assert not kw["trust_env"] and not kw["follow_redirects"]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            pass

        def post(self, path, json):
            raise rt.httpx.ReadTimeout("timeout")

    monkeypatch.setattr(rt.httpx, "Client", Stub)
    with pytest.raises(rt.Unavailable):
        rt.local()
