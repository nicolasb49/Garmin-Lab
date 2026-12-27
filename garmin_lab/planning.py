"""User-authored season, workouts and thresholds. No activity creation."""

from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from . import css, db


class Input(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False
    )


class Profile(Input):
    ftp: int | None = Field(default=None, gt=0, le=2000)
    zones: list[Annotated[int, Field(ge=30, le=240)]] = Field(
        default_factory=list, max_length=5
    )

    @model_validator(mode="after")
    def increasing(self):
        if self.zones and (
            len(self.zones) != 5 or self.zones != sorted(set(self.zones))
        ):
            raise ValueError(
                "Enter five increasing heart rate floors, or leave all empty"
            )
        return self


def analysis_profile(conn):
    """Keep local CSS history separate from Garmin refresh and general settings."""
    stored = db.get(conn, "profile", {})
    profile = {k: stored.get(k, v) for k, v in Profile().model_dump().items()}
    profile["ftpHistory"] = db.get(conn, "ftp_history", {})
    entries = css.history(conn, date.today())
    profile["css"] = entries[-1]["pace"]
    profile["cssReference"] = entries[-1]
    profile["cssHistory"] = entries if entries[-1]["pace"] or len(entries) > 1 else []
    return profile


class Step(Input):
    label: str = Field(min_length=1, max_length=80)
    minutes: float = Field(gt=0, le=1440)
    repeat: int = Field(ge=1, le=100)
    target: str = Field(default="", max_length=80)


class Plan(Input):
    kind: Literal["workout", "race", "block"]
    day: date
    end: date | None = None
    title: str = Field(min_length=1, max_length=100)
    sport: Literal["swimming", "cycling", "running", "strength", "triathlon", "other"]
    notes: str = Field(default="", max_length=1500)
    goal: str = Field(default="", max_length=100)
    priority: Literal["A", "B", "C"] = "A"
    steps: list[Step] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def validate_plan(self):
        if self.kind == "block" and (not self.end or self.end < self.day):
            raise ValueError("Choose an end date on or after the start")
        if self.kind == "workout" and not self.steps:
            raise ValueError("Add a workout step")
        return self

    def record(self):
        body = self.model_dump(mode="json")
        body["duration"] = (
            sum(s.minutes * s.repeat * 60 for s in self.steps)
            if self.kind == "workout"
            else None
        )
        return body
