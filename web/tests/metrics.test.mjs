import { test } from "node:test";
import assert from "node:assert/strict";
import {
  axisTime,
  dailyTraining,
  monday,
  plus,
  sportMetrics,
  timeTicks,
} from "../src/model.ts";

test("swim pace uses only matched active time and distance", () => {
  const [time, distance, pace] = sportMetrics("swimming", [
    { duration: 1050, activeTime: 900, distance: 750 },
    { duration: 400, activeTime: 300, distance: 500 },
    { duration: 800, distance: 750 },
    { activeTime: 60 },
  ]);
  assert.equal(time.value, "21m");
  assert.equal(distance.value, "2 km");
  assert.equal(pace.value, "1:36 /100 m");
  assert.equal(pace.hint, "2 of 4 sessions");
});

test("cycling uses duration-weighted power with measured zeroes", () => {
  const rows = [
    { duration: 3600, distance: 30000, power: 200 },
    { duration: 1200, distance: 6000, power: 0 },
    { duration: 1200, distance: 4000 },
  ];
  const [, , speed, power] = sportMetrics("cycling", rows);
  assert.equal(speed.value, "24 km/h");
  assert.equal(power.value, "150 W");
  assert.equal(power.hint, "2 of 3 sessions");
  assert.equal(sportMetrics("cycling", [rows[2]])[3].name, "Sessions");
});

test("running pace uses timer seconds per kilometre across valid pairs", () => {
  const rows = [
    { duration: 1500, distance: 5000 },
    { duration: 390, distance: 1000 },
    { duration: 30 },
  ];
  assert.equal(sportMetrics("running", rows)[2].value, "5:15 /km");
  assert.equal(
    sportMetrics("running", [{ distance: 0, duration: 60 }])[2].value,
    "—",
  );
});

test("strength distinguishes missing sets from measured zero reps", () => {
  const [, sets, reps, sessions] = sportMetrics("strength", [
    { sets: null, reps: 0 },
    {},
  ]);
  assert.equal(sets.value, "—");
  assert.equal(reps.value, "0");
  assert.equal(sessions.value, "2");
});

test("a Monday week can cross a year boundary", () => {
  assert.equal(monday("2027-01-03"), "2026-12-28");
  assert.equal(plus(monday("2027-01-03"), 7), "2027-01-04");
});

test("time axes use whole steps that cover the largest value", () => {
  const hours = (list) => list.map((s) => s / 3600);
  assert.deepEqual(hours(timeTicks([40020, null])), [0, 4, 8, 12]);
  assert.deepEqual(hours(timeTicks([16260])), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(timeTicks([1500]), [0, 300, 600, 900, 1200, 1500]);
  assert.deepEqual(timeTicks([]), [0, 60]);
  assert.ok(timeTicks([1e7]).at(-1) >= 1e7);
  assert.ok(timeTicks([1e7]).length < 8);
  assert.deepEqual([0, 1800, 7200].map(axisTime), ["0", "30m", "2h"]);
});

test("daily training groups sports and skips unknown durations", () => {
  const rows = dailyTraining(
    [
      { start: "2026-03-10T08:00", sport: "running", duration: 600 },
      { start: "2026-03-10T18:00", sport: "running", duration: 300 },
      { start: "2026-03-10T19:00", sport: "soccer", duration: 100 },
      { start: "2026-03-11T08:00", sport: "strength", duration: null },
      { start: "2026-03-12T08:00", sport: "running", duration: 900 },
    ],
    ["2026-03-10", "2026-03-11"],
  );
  assert.deepEqual(rows, [
    { day: "2026-03-10", total: 1000, sports: { running: 900, other: 100 } },
    { day: "2026-03-11", total: 0, sports: {} },
  ]);
});
