import test from "node:test";
import assert from "node:assert/strict";
import {
  complaint,
  headline,
  kindName,
  kindSport,
  nights,
  oftenWorse,
  quiet,
  quietText,
  ratingLabel,
  symptomTrend,
  verdict,
} from "../src/overviewData.ts";

const sport = (sport, status, more = {}) => ({
  kind: "sport",
  sport,
  status,
  ...more,
});
const symptom = (name, status, more = {}) => ({
  kind: "symptom",
  name,
  status,
  ...more,
});
const recovery = (status, ...outside) => ({
  kind: "recovery",
  status,
  night: null,
  feeling: null,
  readings: Object.fromEntries(
    ["sleep", "hrv", "resting"].map((k) => [
      k,
      {
        status: outside.includes(k)
          ? "outside"
          : status === "open"
            ? "open"
            : "usual",
      },
    ]),
  ),
});

test("lead with progress, then name every exception and gap", () => {
  assert.deepEqual(
    headline([
      symptom("Lower back · Pain", "watch"),
      symptom("Left calf · Pain", "better"),
      symptom("Right calf · Pain", "clear"),
      recovery("usual"),
      sport("strength", "open"),
      sport("swimming", "improving"),
      sport("cycling", "paused"),
      sport("running", "returning"),
    ]),
    {
      title:
        "Swimming is improving, left calf pain is easing and overnight readings are in their usual range. Keep an eye on lower back pain.",
      gaps: "No verdict yet for strength and running.",
    },
  );
});

test("one shifted measure is an exception and rules out the usual range", () => {
  assert.equal(
    headline([recovery("changed", "sleep")]).title,
    "Keep an eye on shorter sleep.",
  );
  assert.equal(
    headline([
      recovery("watch", "hrv", "resting"),
      sport("running", "lower", { highlight: { unit: "pace" } }),
      sport("strength", "lower", { highlight: { unit: "kg" } }),
    ]).title,
    "Keep an eye on lower HRV, a higher resting HR, slower running and lower values in strength.",
  );
});

test("a poor self-rating is named next to usual nights", () => {
  const feeling = {
    day: "2026-01-02",
    wellbeing: 2,
    fatigue: 4,
    poor: ["wellbeing", "fatigue"],
  };
  const row = { ...recovery("mixed"), feeling };
  assert.equal(
    headline([row]).title,
    "Overnight readings are in their usual range. Keep an eye on poor wellbeing and high fatigue.",
  );
  assert.equal(verdict(row), "Mixed signals");
  assert.equal(
    headline([{ ...row, feeling: { ...feeling, fatigue: 3, poor: [] } }]).title,
    "Overnight readings are in their usual range.",
  );
});

test("an unusual last night replaces the claim of usual nights", () => {
  const night = [
    { key: "respiration", value: 18, usual: 14 },
    { key: "awake", value: 3600, usual: 600 },
  ];
  assert.deepEqual(headline([{ ...recovery("mixed"), night }]), {
    title: "Keep an eye on an unusual last night.",
    gaps: "",
  });
  assert.deepEqual(headline([{ ...recovery("open"), night }]), {
    title: "Keep an eye on an unusual last night.",
    gaps: "No verdict yet for overnight readings.",
  });
});

test("running below its level before a break is neither a warning nor a gap", () => {
  const rows = [
    sport("strength", "open"),
    sport("swimming", "improving"),
    sport("running", "rebuilding"),
  ];
  assert.deepEqual(headline(rows), {
    title: "Swimming is improving.",
    gaps: "Running is not back at its level from before the break. No verdict yet for strength.",
  });
  assert.equal(verdict(rows[2]), "Rebuilding");
});

test("kinds of training keep the colour of their sport", () => {
  assert.deepEqual(
    ["lower", "mixed", "strength", "rest", "rock_climbing"].map(kindName),
    ["Lower body", "Full body", "Strength", "Rest days", "Rock climbing"],
  );
  assert.deepEqual(["upper", "swimming"].map(kindSport), [
    "strength",
    "swimming",
  ]);
});

test("one worse day is not a pattern", () => {
  const often = (worse, days) => oftenWorse({ worse, days });
  assert.equal(often(1, 1), false);
  assert.equal(often(2, 2), true);
  assert.equal(often(2, 4), false);
  assert.equal(often(3, 5), true);
});

test("missing data never reads as fine", () => {
  const rows = [
    { kind: "symptoms", status: "none" },
    recovery("open"),
    sport("swimming", "none"),
  ];
  assert.deepEqual(headline(rows), {
    title: "Not enough recent data for a verdict yet.",
    gaps: "No verdict yet for symptoms and overnight readings.",
  });
  assert.equal(verdict(rows[0]), "Not rated");
  assert.equal(quiet(sport("cycling", "none")), true);
  assert.equal(quiet(sport("cycling", "paused")), true);
  assert.equal(quiet(sport("cycling", "open")), false);
  assert.equal(
    headline([sport("swimming", "steady"), sport("running", "steady")]).title,
    "Swimming and running are steady.",
  );
});

test("verdicts name the direction of the measure", () => {
  const lower = (unit) =>
    verdict(sport("running", "lower", { highlight: { unit } }));
  assert.equal(lower("pace"), "Slower");
  assert.equal(lower("watts"), "Lower");
  assert.equal(verdict(symptom("Knee · Pain", "watch")), "Keep an eye on");
});

test("complaint names read inside a sentence and keep abbreviations", () => {
  assert.equal(complaint("Lower back · Pain"), "lower back pain");
  assert.equal(complaint("ISG · Tightness"), "ISG tightness");
});

test("a trend needs ratings on both sides", () => {
  assert.equal(symptomTrend({ change: null }), "Too few ratings for a trend");
  assert.equal(symptomTrend({ change: 0.5 }), "Similar to the week before");
  assert.equal(symptomTrend({ change: 1 }), "Higher than the week before");
  assert.equal(symptomTrend({ change: -2 }), "Lower than the week before");
});

test("quiet rows keep their last recorded value", () => {
  assert.equal(
    quietText(sport("cycling", "paused", { last: "2026-01-02" })),
    "Cycling, last on 2 Jan 2026",
  );
  assert.equal(
    quietText(sport("cycling", "none", { last: null })),
    "Cycling, no sessions recorded",
  );
});

test("a missing rating is never shown as symptom-free", () => {
  assert.equal(ratingLabel(0), "0/10");
  assert.equal(ratingLabel(null), "Not rated");
  assert.equal(ratingLabel(null, true), "Not yet");
  assert.equal(ratingLabel(3, true), "3/10");
});

test("the night series ends today once today is recorded, and keeps gaps", () => {
  const days = [
    { day: "2026-03-10", hrv: 50 },
    { day: "2026-03-08", hrv: 48 },
  ];
  const series = nights(days, "hrv", "2026-03-10");
  assert.equal(series.length, 35);
  assert.deepEqual(series.slice(-3), [
    { day: "2026-03-08", value: 48 },
    { day: "2026-03-09", value: null },
    { day: "2026-03-10", value: 50 },
  ]);
  assert.equal(nights(days, "hrv", "2026-03-11").at(-1).day, "2026-03-10");
  assert.equal(nights(days, "sleep", "2026-03-11").at(-1).value, null);
});
