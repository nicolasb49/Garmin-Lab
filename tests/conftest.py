"""Never open a live database, .env, or network connection during unit tests."""

import httpx
import pytest

from garmin_lab import db, garmin


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(garmin, "ROOT", tmp_path)
    monkeypatch.setattr(db, "DATABASE", tmp_path / "private" / "test.sqlite3")
    monkeypatch.delenv("GARMIN_API_KEY", raising=False)

    def block(*args, **kwargs):
        pytest.fail("Automated tests cannot call external services")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", block)
    db.init()
