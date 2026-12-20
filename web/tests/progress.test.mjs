import { test } from "node:test";
import assert from "node:assert/strict";
import {
  direction,
  missingReason,
  primary,
  volumeSeries,
  weeklyReadings,
} from "../src/progress.ts";

const swim = {
  metric: "pace",
  unit: "swim",
  percent: -3,
  delta: -3,
  before: 4,
  after: 4,
};
const effort = { ...swim, metric: "efficiency", percent: 2, delta: 2 };
const longer = { ...swim, metric: "endurance", unit: "distance", percent: 25 };
const missing = { ...effort, delta: null, percent: null, after: 0 };

test("lower time and higher output improve, workload stays descriptive", () => {
  assert.equal(direction(swim), "better");
  assert.equal(direction(effort), "worse");
  assert.equal(direction({ ...effort, unit: "watts" }), "better");
  assert.equal(direction({ ...effort, unit: "kg", percent: -2 }), "worse");
  assert.equal(direction({ ...effort, percent: 0.6 }), "steady");
  assert.equal(direction(longer), "neutral");
  assert.equal(direction(missing), "unknown");
  assert.equal(missingReason(missing), "No recent match");
});

test("benchmark selection prioritises evidence and comparable effort over favourable change", () => {
  assert.equal(primary([longer, swim, effort]), effort);
  assert.equal(primary([longer, swim, missing]), swim);
  assert.equal(primary([longer]), undefined);
  assert.equal(primary([missing]), missing);
});

const weeks = Array.from({ length: 4 }, (_, i) => ({
  from: "2026-02-" + String(i * 7 + 1).padStart(2, "0"),
  to: "2026-02-" + String(i * 7 + 7).padStart(2, "0"),
  time: i * 900,
  trainingDays: i ? 1 : 0,
  observed: 7,
  untimed: 0,
  sports: {},
}));
const data = { weeks };
const rows = [
  { start: "2026-02-14T05:30", distance: 3000 },
  { start: "2026-02-14T19:00", distance: 2000 },
  { start: "2026-02-15T10:00", distance: 7000 },
];

test("weekly training volume, distinct dates and period boundary", () => {
  assert.equal(volumeSeries(data, "time").delta, 3600);
  assert.equal(volumeSeries(data, "trainingDays").total, 3);
  const distance = volumeSeries(data, "distance", rows);
  assert.equal(distance.total, 12000);
  assert.equal(distance.previous, 5000);
  assert.equal(distance.delta, 2000);
  assert.equal(volumeSeries(data, "trainingDays", rows).total, 2);
});

test("incomplete coverage suppresses changes without hiding observed volume", () => {
  const sparse = { weeks: [{ ...weeks[0], observed: 0 }, ...weeks.slice(1)] };
  const result = volumeSeries(sparse, "time");
  assert.equal(result.weeks[0].value, null);
  assert.equal(result.delta, null);
  assert.equal(result.total, 5400);
  const incomplete = volumeSeries(data, "distance", [
    ...rows,
    { start: "2026-02-14" },
  ]);
  assert.equal(incomplete.total, 12000);
  assert.equal(incomplete.delta, null);
  assert.equal(volumeSeries(data, "sets", rows).weeks[1].value, null);
  assert.equal(volumeSeries(data, "sets", rows).total, null);
});

test("a weekly recovery line needs four readings and leaves real gaps", () => {
  const days = Array.from({ length: 10 }, (_, i) => ({
    day: "2026-02-" + String(i + 1).padStart(2, "0"),
    hrv: 40 + i,
  }));
  assert.deepEqual(weeklyReadings(days, weeks, "hrv"), [43, null, null, null]);
});
