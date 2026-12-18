import httpx
import pytest

from garmin_lab.garmin import HOST, SEARCH, TOKEN, Garmin, GarminError, read_key


def test_rotate_key(tmp_path):
    assert not read_key()
    for key in ["test-a", "test-b"]:
        (tmp_path / ".env").write_text("GARMIN_API_KEY=" + key + "\n")
        assert read_key() == key


def test_auth_refresh_and_pagination():
    tokens = []
    offsets = []

    def handler(req):
        assert str(req.url).startswith(HOST + "/")
        if req.url.path == TOKEN:
            assert (
                req.method == "POST" and req.headers["authorization"] == "ApiKey test"
            )
            tokens.append("token-" + str(len(tokens)))
            return httpx.Response(200, text=tokens[-1])
        assert req.headers["authorization"] == "Bearer " + tokens[-1]
        assert req.url.path == SEARCH
        if len(tokens) == 1:
            return httpx.Response(401)
        start = int(req.url.params["start"])
        offsets.append(start)
        return httpx.Response(200, json=[{"activityId": start}] if start < 2 else [])

    g = Garmin("test", transport=httpx.MockTransport(handler))
    assert len(list(g.pages())) == 2
    assert len(tokens) == 2 and offsets == [0, 1, 2]
    g.close()


def test_rate_limit_and_retry():
    waits = []
    responses = iter(
        [
            httpx.Response(200, text="bearer"),
            httpx.Response(429, headers={"Retry-After": "12"}),
            httpx.Response(503),
            httpx.Response(200, json=[]),
        ]
    )
    g = Garmin(
        "test",
        transport=httpx.MockTransport(lambda req: next(responses)),
        sleep=waits.append,
    )
    assert list(g.pages()) == []
    assert waits == [12, 4]
    g.close()


def test_repeated_page_stops():
    def handler(r):
        return (
            httpx.Response(200, text="ok")
            if r.url.path == TOKEN
            else httpx.Response(200, json=[{"activityId": 3}])
        )

    with pytest.raises(GarminError, match="repeated"):
        list(Garmin("test", transport=httpx.MockTransport(handler)).pages())


def test_errors_are_sanitized():
    g = Garmin(
        "test-secret",
        transport=httpx.MockTransport(
            lambda r: httpx.Response(403, text="test-secret")
        ),
    )
    with pytest.raises(GarminError) as err:
        g.obtain()
    assert str(err.value) == "Garmin HTTP 403"


def test_no_redirect_to_other_host():
    g = Garmin(
        "test",
        transport=httpx.MockTransport(
            lambda r: httpx.Response(
                302, headers={"location": "https://example.invalid/"}
            )
        ),
    )
    with pytest.raises(GarminError, match="302"):
        g.obtain()
