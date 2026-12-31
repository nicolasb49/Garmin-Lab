import { test } from "node:test";
import assert from "node:assert/strict";
import {
  average,
  fatigue,
  wellbeing,
  intensity,
  leadingComplaint,
  levelLabel,
  painStep,
  recoveryDays,
  recoveryTrend,
  pair,
  recoveryNames,
  source,
  aroundTraining,
  dayLevel,
  ratingText,
  symptomChanges,
  selectedComplaint,
  withDayRows,
} from "../src/monitoring.ts";
import { plus } from "../src/model.ts";

const dates = Array.from({ length: 23 }, (_, i) => plus("2026-03-16", i));
const first = dates[14];
const pain = {
  region: 1,
  symptom: 4,
  observed_day: first,
  level: 0,
  phase: "daily",
};
const key = pair(pain);

test("complaint links select only known region and symptom pairs", () => {
  const data = {
    complaints: { "1-4": "Back", "2-5": "Calf" },
    complaint: "1-4",
  };
  assert.equal(selectedComplaint(data, "2-5"), "2-5");
  for (const id of [undefined, "9-9", "constructor", "__proto__"])
    assert.equal(selectedComplaint(data, id), "1-4");
  assert.equal(selectedComplaint(undefined, "2-5"), undefined);
});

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
test("every usual or rated complaint gets one blank day row in a stable order", () => {
  const calf = { ...saved, id: 8, region: 2, phase: "daily" };
  const other = { ...saved, id: 9, region: 3 };
  const rows = withDayRows([other, saved, calf], usual);
  assert.deepEqual(
    rows.map((o) => [o.region, o.phase, o.level]),
    [
      [1, "after", 3],
      [1, "daily", null],
      [2, "daily", 3],
      [3, "after", 3],
      [3, "daily", null],
    ],
  );
  assert.equal(rows[0], saved);
  assert.deepEqual(withDayRows(rows, usual), rows);
  // Repeated older ratings keep their IDs instead of being merged.
  const repeated = [saved, { ...saved, id: 10, level: 5 }];
  assert.deepEqual(symptomChanges(withDayRows(repeated, usual), repeated), {
    observations: repeated,
    removed: [],
  });
});
test("ratings around training only stand in for a missing day rating", () => {
  const rate = (phase, level) => ({ phase, level });
  const around = [rate("after", 6), rate("before", 2)];
  assert.equal(dayLevel([...around, rate("daily", 0)]), 0);
  assert.equal(dayLevel([...around, rate("daily", null)]), 6);
  assert.equal(dayLevel([]), null);
  assert.equal(aroundTraining(around), "before 2 → after 6");
  assert.equal(aroundTraining([rate("daily", 3)]), "");
  assert.equal(
    aroundTraining([...around, rate("after", 4)]),
    "before 2 · after 6 · after 4",
  );
  assert.equal(
    ratingText([rate("daily", 0), rate("after", 4)]),
    "0 · None (after 4)",
  );
});
test("only rated rows are saved and only cleared or removed ratings are deleted", () => {
  const rows = withDayRows([saved], usual);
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

test("the highest current complaint leads, whatever it was before", () => {
  const rate = (region, day, level, phase = "daily") => ({
    ...pain,
    region,
    observed_day: day,
    level,
    phase,
  });
  const end = "2026-03-20";
  assert.equal(leadingComplaint([], end), undefined);
  // A past peak, a higher rating long ago and one after the period all lose.
  const readings = [
    rate(1, "2026-03-19", 8),
    rate(1, "2026-03-20", 1),
    rate(2, "2026-03-18", 4),
    rate(3, "2026-02-20", 9),
    rate(4, "2026-03-21", 10),
  ];
  assert.equal(leadingComplaint(readings, end), "symptom-2-4");
  // The day rating counts, with ratings around training only as a stand-in.
  assert.equal(
    leadingComplaint([...readings, rate(1, "2026-03-20", 9, "after")], end),
    "symptom-2-4",
  );
  // Equal ratings go to the more recent one.
  assert.equal(
    leadingComplaint([...readings, rate(5, "2026-03-20", 4)], end),
    "symptom-5-4",
  );
  assert.equal(leadingComplaint([readings[3]], end), "symptom-3-4");
});

test("rating shades keep zero apart and never run out", () => {
  assert.deepEqual(
    Array.from({ length: 11 }, (_, n) => painStep(n)),
    [0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 4],
  );
});
