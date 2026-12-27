import { test } from "node:test";
import assert from "node:assert/strict";
import { plus } from "../src/model.ts";
import {
  change,
  weeklyRequest,
  weekSummary,
  weekZones,
} from "../src/weekData.ts";

const days = (from, length) =>
  Array.from({ length }, (_, i) => ({ day: plus(from, i) }));

test("archived Sundays extend the picker without adding observed days", () => {
  const archive = ["2026-12-27", "2026-12-13", "2026-12-20"];
  const summary = weekSummary([], [], "", "2027-01-05", archive);
  assert.deepEqual(summary.choices, [
    "2027-01-04",
    "2026-12-28",
    "2026-12-21",
    "2026-12-14",
    "2026-12-07",
  ]);
  const oldest = summary.choices.at(-1);
  const saved = weekSummary([], [], oldest, "2027-01-05", archive);
  assert.equal(saved.current.to, "2026-12-13");
  assert.equal(saved.current.covered, 0);
  assert.equal(saved.current.time.value, null);
  assert.equal(saved.isCurrent, false);
});

test("Sunday is still current until Monday starts a new comparison", () => {
  const observed = days("2026-12-21", 15);
  const selected = "2026-12-28";
  const sunday = weekSummary([], observed, selected, "2027-01-03");
  assert.equal(sunday.isCurrent, true);
  assert.equal(sunday.current.days, 7);
  assert.equal(weeklyRequest(sunday).path, "analyst/explain");
  const completed = weekSummary([], observed, selected, "2027-01-04");
  assert.equal(completed.isCurrent, false);
  assert.equal(completed.current.to, "2027-01-03");
  assert.deepEqual(weeklyRequest(completed), {
    path: "analyst/weeks",
    body: { end: "2027-01-03" },
  });
  assert.equal(completed.previous.from, "2026-12-21");
  assert.equal(completed.previous.to, "2026-12-27");
  const latest = weekSummary([], observed, "", "2027-01-04");
  assert.equal(latest.isCurrent, true);
  assert.equal(latest.current.from, "2027-01-04");
  assert.equal(latest.previous.from, selected);
  assert.equal(latest.previous.to, selected);
});

test("live interpretations compare the same weekdays across the year boundary", () => {
  const live = weekSummary([], [], "", "2027-01-06", ["2027-01-03"]);
  assert.deepEqual(weeklyRequest(live), {
    path: "analyst/explain",
    body: {
      topic: "weekly",
      start: "2027-01-04",
      end: "2027-01-06",
      previous: "2026-12-28",
    },
  });
});

test("a Monday without activity distinguishes an observed rest day from a gap", () => {
  const monday = "2026-03-30";
  const empty = weekSummary([], [], "", monday);
  assert.equal(empty.current.time.value, null);
  assert.equal(empty.current.complete, false);
  const { current, previous, weeks } = weekSummary(
    [],
    days("2026-03-23", 8),
    "",
    monday,
  );
  assert.equal(current.time.value, 0);
  assert.equal(current.complete, true);
  assert.equal(current.days, 1);
  assert.equal(previous.from, "2026-03-23");
  assert.equal(previous.to, previous.from);
  assert.equal(weeks.at(-2).to, "2026-03-29");
  assert.equal(change(current.time, previous.time), 0);
});

test("the current week compares matching weekdays while the chart keeps full weeks", () => {
  const rows = [
    {
      start: "2026-12-21T07:00",
      sport: "running",
      duration: 600,
      distance: 2000,
    },
    {
      start: "2026-12-27T23:50",
      sport: "running",
      duration: 900,
      distance: 3000,
    },
    {
      start: "2026-12-28T07:00",
      sport: "running",
      duration: 1200,
      distance: 4000,
    },
    {
      start: "2026-12-30T16:00",
      sport: "cycling",
      duration: 3600,
      distance: 28000,
    },
    {
      start: "2026-12-30T18:00",
      sport: "strength",
      duration: 900,
      origin: "manual",
    },
    {
      start: "2026-12-31T12:00",
      sport: "swimming",
      duration: 900,
      distance: 550,
    },
  ];
  const { current, previous, weeks, choices } = weekSummary(
    rows,
    days("2026-12-21", 10),
    "",
    "2026-12-30",
  );
  assert.deepEqual(choices, ["2026-12-28", "2026-12-21"]);
  assert.equal(weeks.length, 12);
  assert.equal(weeks[0].from, "2026-10-12");
  assert.equal(weeks.at(-2).to, "2026-12-27");
  assert.equal(weeks.at(-2).bySport.running.distance.value, 5000);
  assert.equal(previous.to, "2026-12-23");
  assert.equal(current.to, "2026-12-30");
  assert.equal(current.rows.length, 3);
  assert.equal(current.activeDays, 2);
  assert.equal(current.time.value, 5700);
  assert.equal(change(current.time, previous.time), 5100);
  assert.equal(
    change(current.bySport.running.distance, previous.bySport.running.distance),
    2000,
  );
  assert.equal(current.bySport.cycling.distance.value, 28000);
  assert.equal(current.bySport.strength.time.value, 900);
  assert.equal(current.bySport.swimming.distance.value, 0);
});

test("historical weeks cross years, include swim rests and count all completed sports", () => {
  const rows = [
    {
      start: "2026-12-28",
      sport: "swimming",
      activeTime: 1200,
      duration: 1500,
      distance: 750,
    },
    { start: "2027-01-03", sport: "swimming", duration: 600, distance: 350 },
    { start: "2027-01-03", sport: "soccer", duration: 3600 },
    { start: "2027-01-04", sport: "running", duration: 400 },
  ];
  const { current, weeks, previous, choices } = weekSummary(
    rows,
    days("2026-12-29", 5),
    "2027-01-01",
    "2027-01-11",
  );
  assert.equal(choices.at(-1), "2026-12-28");
  assert.equal(current.from, "2026-12-28");
  assert.equal(current.to, "2027-01-03");
  assert.equal(current.covered, 7);
  assert.equal(current.time.value, 5700);
  assert.equal(current.bySport.other.time.value, 3600);
  assert.equal(current.bySport.swimming.time.value, 2100);
  assert.equal(current.bySport.swimming.distance.value, 1100);
  assert.equal(weeks.at(-1), current);
  assert.equal(previous.to, "2026-12-27");
  assert.equal(previous.time.value, null);
  assert.equal(change(current.time, previous.time), null);
});

test("missing measurements suppress only affected changes and preserve measured zeroes", () => {
  const rows = [
    { start: "2026-12-21", sport: "cycling", duration: 1200, distance: 4000 },
    { start: "2026-12-22", sport: "cycling", duration: 1200, distance: null },
    { start: "2026-12-22", sport: "running", duration: null, distance: 0 },
    { start: "2026-12-22", sport: "swimming", duration: 600 },
  ];
  const { current, previous } = weekSummary(
    rows,
    days("2026-12-14", 9),
    "",
    "2026-12-22",
  );
  const { cycling, running, swimming } = current.bySport;
  assert.equal(previous.time.value, 0);
  assert.equal(current.time.value, 3000);
  assert.equal(change(current.time, previous.time), null);
  assert.equal(cycling.distance.value, 4000);
  assert.equal(
    change(cycling.distance, previous.bySport.cycling.distance),
    null,
  );
  assert.equal(change(cycling.time, previous.bySport.cycling.time), 2400);
  assert.equal(swimming.distance.value, null);
  assert.equal(change(running.distance, previous.bySport.running.distance), 0);
  const sparse = weekSummary(rows, [], "", "2026-12-23").current;
  assert.equal(sparse.covered, 2);
  assert.equal(sparse.bySport.strength.time.value, null);
  assert.equal(sparse.bySport.cycling.time.complete, false);
});

test("HR coverage includes unmeasured sessions, with below-Z1 time kept separate", () => {
  const rows = [
    { sport: "swimming", duration: 120, zones: [10, 10, 15, 20, 25, 30] },
    { sport: "running", duration: 90, zones: [0, 0, 45, 45, 0, 0] },
    { sport: "cycling", duration: 40 },
    { sport: "strength", duration: 60, zones: [10, 50, 0, 0, 0, 0] },
    { sport: "soccer", duration: 20 },
  ];
  assert.deepEqual(weekZones(rows, "endurance"), {
    zones: [10, 10, 60, 65, 25, 30],
    measured: 200,
    time: 250,
    sessions: 3,
  });
  assert.equal(weekZones(rows, "all").time, 330);
  assert.equal(weekZones(rows, "all").measured, 260);
  assert.equal(weekZones(rows, "cycling").measured, 0);
  assert.equal(weekZones(rows, "swimming").measured, 110);
  assert.equal(weekZones(rows, "running").time, 90);
  assert.equal(
    weekZones([{ sport: "running", zones: [45, 0, 0, 0, 0, 0] }], "all").time,
    undefined,
  );
  assert.equal(weekZones([], "all").sessions, 0);
});
