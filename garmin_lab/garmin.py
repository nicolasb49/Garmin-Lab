"""Only the official Garmin Connect Personal API. Never log response bodies or headers."""

import os
import time
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
HOST = "https://personal.connectapi.garmin.com"
TOKEN = "/personalapitoken-service/personal-api/personal-api-key/token"
SEARCH = "/activitylist-service/activities/search/activities"
DETAIL = "/activity-service/activity/{id}"
DOWNLOAD = "/download-service/files/activity/{id}"


def read_key():
    file = ROOT / ".env"
    if file.exists():
        for line in file.read_text().splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "GARMIN_API_KEY":
                return value.strip().strip('"').strip("'")
    return os.getenv("GARMIN_API_KEY", "").strip()


class GarminError(Exception):
    def __init__(self, message, status=None):
        self.status = status
        super().__init__(message)


def retry_delay(header, attempt):
    if header:
        try:
            return max(1, int(header))
        except ValueError:
            try:
                return max(
                    1,
                    (parsedate_to_datetime(header) - datetime.now(UTC)).total_seconds(),
                )
            except (TypeError, ValueError, OverflowError):
                pass
    return 2 ** (attempt + 1)


class Garmin:
    def __init__(
        self, key, report=lambda message: None, *, transport=None, sleep=time.sleep
    ):
        self.key = key
        self.report = report
        self.client = httpx.Client(
            base_url=HOST, transport=transport, timeout=45, trust_env=False
        )
        self.token = None
        self.expires = 0
        self.sleep = sleep
        self.resume_at = 0

    def close(self):
        self.client.close()

    def request(self, method, path, auth, params=None):
        for attempt in range(5):
            if self.resume_at > time.time():
                self.sleep(self.resume_at - time.time())
            try:
                r = self.client.request(
                    method, path, headers={"Authorization": auth}, params=params
                )
            except httpx.RequestError:
                error = GarminError("Network error contacting Garmin")
                delay = retry_delay(None, attempt)
            else:
                if r.is_success:
                    return r
                error = GarminError(f"Garmin HTTP {r.status_code}", r.status_code)
                if r.status_code not in (408, 425, 429) and r.status_code < 500:
                    raise error
                delay = retry_delay(r.headers.get("retry-after"), attempt)
                if r.status_code == 429:
                    self.resume_at = time.time() + delay
            if attempt == 4:
                raise error
            self.report(f"{error} · retry {attempt + 1}/4 in {delay:.0f}s")
            self.sleep(delay)
            self.resume_at = 0

    def obtain(self):
        if (
            not self.key
            or not self.key.isascii()
            or not self.key.isprintable()
            or any(c.isspace() for c in self.key)
        ):
            raise GarminError("Check GARMIN_API_KEY in .env", 401)
        r = self.request("POST", TOKEN, "ApiKey " + self.key)
        token = r.text.strip()
        if token.startswith("{"):
            try:
                obj = r.json()
                token = obj.get("access_token") or obj.get("accessToken")
            except ValueError:
                token = None
        if (
            not isinstance(token, str)
            or not token
            or len(token.split()) != 1
            or not token.isascii()
            or not token.isprintable()
            or "<" in token
        ):
            raise GarminError("Invalid token response", 401)
        self.token = token
        self.expires = time.monotonic() + 23 * 3600

    def get(self, path, params=None, binary=False):
        for attempt in range(2):
            if time.monotonic() >= self.expires:
                self.obtain()
            try:
                r = self.request("GET", path, "Bearer " + self.token, params)
            except GarminError as error:
                if error.status == 401 and not attempt:
                    self.expires = 0
                    continue
                raise
            if binary:
                return r.content
            if r.status_code == 204 or not r.content:
                return None
            try:
                return r.json()
            except ValueError:
                raise GarminError("Invalid Garmin JSON") from None

    def pages(self):
        # No modified-since filter. Recheck the index to catch edits and backdated uploads.
        offset = 0
        seen = set()
        while True:
            batch = self.get(
                SEARCH, {"start": offset, "limit": 99, "excludeChildren": "true"}
            )
            if not isinstance(batch, list):
                raise GarminError("Invalid activity page")
            if not batch:
                return
            ids = {a.get("activityId") for a in batch}
            if None in ids or not ids - seen:
                raise GarminError("Invalid or repeated Garmin page")
            seen.update(ids)
            yield batch
            offset += len(batch)
