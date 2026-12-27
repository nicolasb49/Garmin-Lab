import { test } from "node:test";
import assert from "node:assert/strict";
import {
  direction,
  missingReason,
  primary,
  orderedSports,
  featuredSport,
  volumeSeries,
  weeklyReadings,
} from "../src/progress.ts";

const swim = {
  metric: "pace",
  unit: "swim",
  percent: -3,
  delta: -3,
  before: 5,
  after: 5,
  window: 5,
};
const effort = { ...swim, metric: "efficiency", percent: 2, delta: 2 };
const longer = { ...swim, metric: "endurance", unit: "distance", percent: 25 };
const missing = { ...effort, delta: null, percent: null, after: 0 };

test("goals prioritise eligible sports without manufacturing a trend", () => {
  const sports = ["swimming", "running", "cycling", "strength"];
  const data = {
    sports: {
      swimming: [swim],
      running: [{ ...swim, unit: "pace", before: 12, after: 11 }],
      cycling: [
        { ...swim, metric: "power", unit: "watts", before: 6, after: 6 },
      ],
      strength: [{ ...missing, metric: "load", unit: "kg" }],
    },
    priorities: [{ area: "strength" }, { area: "swimming" }],
  };
  assert.deepEqual(orderedSports(sports, data.priorities), [
    "strength",
    "swimming",
    "running",
    "cycling",
  ]);
  assert.equal(featuredSport(sports, data).sport, "swimming");
  data.priorities = [{ area: "cycling" }];
  assert.equal(featuredSport(sports, data).sport, "cycling");
  data.priorities = [{ area: "endurance" }];
  assert.equal(featuredSport(sports, data).sport, "running");
  assert.deepEqual(orderedSports(sports, []), sports);
  assert.equal(
    featuredSport(sports, { ...data, priorities: [] }).sport,
    "running",
  );
  assert.equal(featuredSport(["strength"], data), undefined);
});

test("swim pace stays descriptive even at similar stroke counts", () => {
  assert.equal(direction(swim), "neutral");
  assert.equal(direction(effort), "neutral");
  assert.equal(direction({ ...effort, percent: 0.6 }), "neutral");
  assert.equal(direction(missing), "unknown");
  assert.equal(missingReason(missing), "No recent match");
  assert.equal(
    missingReason({ ...missing, before: 4, after: 9 }),
    "Too few earlier days",
  );
});

test("use the server direction and never rate missing data, endurance or volume", () => {
  const better = { ...swim, unit: "pace", direction: "better" };
  assert.equal(direction(better), "better");
  assert.equal(direction({ ...better, percent: null, delta: null }), "unknown");
  assert.equal(direction({ ...better, direction: "steady" }), "steady");
  for (const metric of ["endurance", "sets", "reps", "volume"]) {
    const work = { ...better, metric, percent: 80 };
    assert.equal(direction(work), "neutral");
    assert.equal(primary([work]), undefined);
  }
  assert.equal(primary([better], null), undefined);
  assert.equal(primary([longer, better], { ...better }), better);
});

test("swimming defaults to pool pace regardless of the direction of change", () => {
  assert.equal(primary([longer, effort, swim]), swim);
  const slower = { ...swim, delta: 5.1, percent: 4.4 };
  assert.equal(primary([{ ...effort, delta: -5 }, slower]), slower);
  assert.equal(primary([longer, swim, missing]), swim);
  assert.equal(primary([longer]), undefined);
  assert.equal(primary([missing]), missing);
  const run = { ...swim, unit: "pace" };
  const steady = { ...effort, unit: "pace" };
  assert.equal(primary([run, steady]), steady);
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

test("a measured zero in a partial week stays visible without a trend", () => {
  const sparse = { weeks: [{ ...weeks[0], observed: 1 }, ...weeks.slice(1)] };
  const result = volumeSeries(sparse, "sets", [
    { start: "2026-02-01", sets: 0 },
  ]);
  assert.equal(result.weeks[0].value, 0);
  assert.equal(result.delta, null);
});
