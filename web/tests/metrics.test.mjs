import { test } from "node:test";
import assert from "node:assert/strict";
import { sportMetrics, monday, plus } from "../src/model.ts";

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
