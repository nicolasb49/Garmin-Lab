import { test } from "node:test";
import assert from "node:assert/strict";
import {
  average,
  fatigue,
  wellbeing,
  intensity,
  levelLabel,
  phaseLabel,
  recoveryDays,
  recoveryTrend,
  pair,
  source,
} from "../src/monitoring.ts";
import { plus } from "../src/model.ts";

const dates = Array.from({ length: 23 }, (_, i) => plus("2026-03-16", i));
const first = dates[14];
const pain = { region: 1, symptom: 4, observed_day: first, level: 0 };
const key = pair(pain);

test("each 0–10 intensity has a distinct description, including an explicit zero", () => {
  assert.equal(new Set(intensity).size, 11);
  assert.equal(levelLabel(0), "0 · None");
  assert.equal(levelLabel(10), "10 · Worst imaginable");
  assert.equal(wellbeing.length, 5);
  assert.equal(fatigue.length, 5);
});
test("baseline excludes the current day, needs seven readings and retains zeros", () => {
  const rows = new Map(
    dates.map((day, i) => [day, { [key]: i < 6 ? 0 : i === 14 ? 7 : null }]),
  );
  const series = () => recoveryTrend(rows, dates, key, false);
  assert.equal(series()[0].baseline, null);
  rows.set(dates[6], { [key]: 0 });
  assert.equal(series()[0].baseline, 0);
  assert.equal(series()[0][key], 7);
  assert.equal(series()[1][key], null);
  assert.equal(series()[1].baseline, 1);
  assert.equal(average([0, null, undefined, 2]), 1);
});
test("symptom peaks stay separate by region, category and observation day", () => {
  const history = {
    days: [{ day: first, wellbeing: 5, fatigue: null }],
    observations: [
      pain,
      { ...pain, region: 2, level: 8 },
      { ...pain, symptom: 5, level: 7 },
      { ...pain, phase: "delayed", observed_day: dates[15], level: 2 },
      { ...pain, observed_day: dates[15], level: 4 },
    ],
  };
  const rows = recoveryDays([{ day: first, hrv: 53 }], history, [], "");
  assert.equal(rows.get(first).hrv, 53);
  assert.equal(rows.get(first).wellbeing, 5);
  assert.equal(rows.get(first)[key], 0);
  assert.equal(rows.get(first)["symptom-2-4"], 8);
  assert.equal(rows.get(first)["symptom-1-5"], 7);
  const weekly = recoveryTrend(rows, dates, key, true);
  assert.equal(weekly[0][key], 2);
  assert.equal(weekly[1][key], null);
});
test("exposure uses existing load, includes manual time once and leaves unsampled days blank", () => {
  const history = { days: [], observations: [pain] };
  const activities = [
    {
      start: first + "T10:00",
      duration: 1200,
      sport: "strength",
      origin: "manual",
    },
    {
      start: first + "T09:00",
      duration: 1800,
      sport: "running",
      load: 35,
      garminLoad: 81,
    },
    { start: dates[16] + "T12:00", duration: 900, sport: "running", load: 0 },
  ];
  const all = recoveryDays([], history, activities, "");
  const strength = recoveryDays([], history, activities, "strength");
  assert.equal(all.get(first).duration, 3000);
  assert.equal(strength.get(first).duration, 1200);
  assert.equal(strength.get(first)[key], 0);
  assert.equal(all.get(first).garminLoad, 81);
  assert.equal(source("load"), "Calculated from HR zones");
  assert.equal(recoveryTrend(strength, dates, "load", false)[0].load, null);
  assert.equal(recoveryTrend(all, dates, "load", false)[2].load, 0);
  assert.deepEqual(
    recoveryTrend(all, dates, "duration", true).map((p) => p.duration),
    [3900, null],
  );
});
test("delayed follow-ups use local clock time and non-overlapping 24 and 48 hour windows", () => {
  const start = "2026-03-28T13:00:00";
  const label = (observed_at) =>
    phaseLabel({ phase: "delayed", observed_at }, start);
  assert.equal(phaseLabel({ phase: "before" }, start), "Before");
  assert.equal(label("2026-03-29T13:00"), "0–24 h");
  assert.equal(label("2026-03-29T13:01"), "24–48 h");
  assert.equal(label("2026-03-30T13:00:00"), "24–48 h");
  assert.equal(label("2026-03-30T13:01"), ">48 h");
  assert.equal(label("2026-03-26T14:00"), "Delayed");
});
