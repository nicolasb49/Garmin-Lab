import json

import pytest

from garmin_lab import db
from garmin_lab.analyst import runtime as rt


@pytest.mark.parametrize(
    "reply",
    [
        {"sources": ["F3"], "followup": "recovery"},
        {"sources": ["F1", "F1"], "followup": "training"},
        {"sources": ["F2"], "followup": "training"},
        {"sources": ["F1"], "followup": "You should run harder"},
        {
            "sources": ["F1"],
            "followup": "training",
            "claim": "You ran slower by sixteen seconds",
        },
        {"sources": ["F1"], "followup": "training", "delta": 300},
        {"comments": [{"source": "F1", "interpretation": "This proves a diagnosis."}]},
        {"sources": ["F1"], "followup": "https://test"},
        None,
    ],
)
def test_untrusted_output_never_supplies_a_statement_or_changes_the_measurement(
    monkeypatch, reply
):
    monkeypatch.setattr(rt, "generate", lambda *a: reply)
    result = rt.interpret(rt.synthetic(), "How is my pace?")
    assert result["model"] is None and "validation" in result["notice"]
    assert (
        result["answer"]
        == rt.interpret(
            rt.synthetic(), "How is my pace?", rt.Preferences(enabled=False)
        )["answer"]
    )
    assert "15 s/km faster" in result["answer"]["paragraphs"][0]["text"]


def test_valid_selection_must_retain_lead_and_can_choose_context_and_followup(
    monkeypatch,
):
    monkeypatch.setattr(
        rt, "generate", lambda *a: {"sources": ["F1", "F2"], "followup": "recovery"}
    )
    result = rt.interpret(rt.synthetic(), "Wie ist meine Laufpace?")
    assert result["model"] == rt.MODEL
    answer = result["answer"]
    assert answer["language"] == "de" and "Schlaf" in answer["followup"]
    assert [r["source"] for r in answer["paragraphs"]] == ["F1", "F2"]
    assert "15 s/km schneller" in answer["paragraphs"][0]["text"]
    assert "75 %" in answer["paragraphs"][1]["text"]


def test_settings_and_unsupported_replies_fall_back(monkeypatch):
    def offline(*args):
        raise rt.Unavailable("Offline")

    monkeypatch.setattr(rt, "request", offline)
    assert not rt.status()["available"]
    assert rt.interpret(rt.synthetic(), lang="en")["notice"] == "Offline"
    rt.save(rt.Preferences(enabled=False))
    assert "off" in rt.interpret(rt.synthetic(), lang="en")["notice"]
    assert not rt.preferences().journal


def test_request_rejects_remote_model_before_prompt(monkeypatch):
    def fake(path, payload):
        assert path == "show" and payload == {"model": rt.MODEL}
        return {"remote_host": "https://example.org"}

    monkeypatch.setattr(rt, "request", fake)
    assert "remote" in rt.interpret(rt.synthetic(), lang="en")["notice"]


def test_journal_requires_opt_in_and_model_gets_no_links_or_ids(monkeypatch):
    calls = []

    def fake(path, payload):
        if path == "show":
            return {"model_info": {"local": True}}
        calls.append(payload)
        return {
            "message": {
                "content": json.dumps({"sources": ["F1"], "followup": "training"})
            }
        }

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
        assert (
            answer["model"] == rt.MODEL
            and answer["answer"]["paragraphs"][0]["source"] == "F1"
        )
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
