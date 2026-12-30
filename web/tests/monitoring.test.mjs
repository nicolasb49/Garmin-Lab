import { test } from "node:test";
import assert from "node:assert/strict";
import {
  average,
  fatigue,
  wellbeing,
  intensity,
  levelLabel,
  recoveryDays,
  recoveryTrend,
  pair,
  recoveryNames,
  source,
  momentsFor,
  symptomChanges,
  withUsual,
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
      { ...pain, observed_day: dates[15], level: 2 },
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
  assert.equal(source("battery"), "Garmin estimate");
  assert.equal(source("garminLoad"), "Garmin estimate");
  assert.equal(source("hrv"), "Garmin recording");
  assert.equal(source("resting"), "Garmin recording");
  assert.equal(source("sleep"), "Garmin recording");
  assert.equal(recoveryNames.load, "HR zone load · calculated · AU");
  assert.equal(recoveryNames.garminLoad, "Garmin load · estimated");
  assert.equal(recoveryNames.battery, "Body Battery · Garmin estimate");
  assert.equal(recoveryTrend(strength, dates, "load", false)[0].load, null);
  assert.equal(recoveryTrend(all, dates, "load", false)[2].load, 0);
  assert.deepEqual(
    recoveryTrend(all, dates, "duration", true).map((p) => p.duration),
    [3900, null],
  );
});

const saved = {
  id: 7,
  region: 1,
  symptom: 4,
  level: 3,
  notes: "",
  phase: "after",
};
const usual = [
  { region: 1, symptom: 4 },
  { region: 2, symptom: 4 },
];
test("usual complaints start blank for each moment and never move existing rows", () => {
  const morning = withUsual([saved], usual, "morning");
  assert.equal(morning[0], saved);
  assert.deepEqual(
    morning.slice(1).map((o) => [o.region, o.level, o.phase]),
    [
      [1, null, "morning"],
      [2, null, "morning"],
    ],
  );
  const after = withUsual(morning, usual, "after");
  assert.deepEqual(after.slice(0, 3), morning);
  assert.deepEqual(
    after.slice(3).map((o) => o.region),
    [2],
  );
  assert.deepEqual(withUsual(after, usual, "after"), after);
});
test("only rated rows are saved and only cleared or removed ratings are deleted", () => {
  const rows = withUsual([saved], usual, "after");
  assert.deepEqual(symptomChanges(rows, [saved]), {
    observations: [saved],
    removed: [],
  });
  rows[1] = { ...rows[1], level: 0 };
  assert.deepEqual(symptomChanges(rows, [saved]).observations, [
    saved,
    rows[1],
  ]);
  const cleared = [{ ...saved, level: null }];
  for (const items of [cleared, []])
    assert.deepEqual(symptomChanges(items, [saved]), {
      observations: [],
      removed: [7],
    });
});
test("older moments stay selectable only on days that have them", () => {
  assert.deepEqual(momentsFor([saved]), [
    "daily",
    "morning",
    "before",
    "after",
  ]);
  assert.ok(momentsFor([{ ...saved, phase: "delayed" }]).includes("delayed"));
});
