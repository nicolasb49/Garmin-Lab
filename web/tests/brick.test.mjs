import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  matches,
  rowsFor,
  season,
  typical,
} from "../src/brickData.ts";

const row = {
  day: "2025-03-10",
  rideSeconds: 5400,
  transition: 300,
  distance: 5000,
  intensity: 80,
};
test("include only active pairs with both source sessions", () => {
  const pair = { ride: "a", run: "b" };
  const data = {
    pairs: [
      { ...pair, status: "review" },
      { ...pair, status: "excluded" },
      { ...pair, status: "confirmed", splits: [] },
      { ...pair, run: "gone", status: "automatic", splits: [] },
    ],
  };
  const sessions = new Map([
    ["a", { duration: 5400 }],
    ["b", { start: "2025-03-10T09:30:00", distance: 5000 }],
  ]);
  assert.deepEqual(rowsFor(data, sessions), [
    {
      ...pair,
      status: "confirmed",
      splits: [],
      day: row.day,
      rideSeconds: 5400,
      distance: 5000,
    },
  ]);
});
test("filters use inclusive local dates, minutes, kilometres and known intensity", () => {
  const filter = {
    ...defaults,
    from: row.day,
    to: row.day,
    duration: ["75", "105"],
    intensity: ["75", "85"],
    transition: ["0", "5"],
    distance: ["5", ""],
  };
  assert.ok(matches(row, filter));
  assert.ok(
    matches(
      { ...row, rideSeconds: 6300, intensity: 75, transition: 0 },
      filter,
    ),
  );
  assert.ok(matches({ ...row, intensity: null, transition: null }, defaults));
  for (const change of [
    { rideSeconds: 4499 },
    { intensity: null },
    { intensity: 86 },
    { transition: null },
    { transition: 301 },
    { distance: 4999 },
    { day: "2025-03-09" },
  ]) {
    assert.equal(matches({ ...row, ...change }, filter), false);
  }
});
test("use paired differences, weighting each matched brick day once", () => {
  const metric = (day, value, baseline) => ({
    day,
    pace: { value, baseline, difference: value - baseline },
  });
  const pick = (r) => r.pace;
  const rows = [
    metric("2024-01-03", 340, 320),
    metric("2024-01-01", 290, 280),
    metric("2024-01-01", 300, 280),
    { day: "2024-01-02", pace: { difference: null } },
    { day: "2024-01-04", pace: null },
  ];
  const sparse = typical(rows, pick);
  assert.equal(sparse.result, null);
  assert.equal(sparse.days.length, 2);
  assert.equal(sparse.days[0].difference, 15);
  rows.push(metric("2024-01-02", 330, 340));
  assert.deepEqual(typical(rows, pick).result, {
    value: 330,
    baseline: 320,
    difference: 15,
  });
});
test("compare time halves only when each has three measured dates", () => {
  const days = [0, 1, 2, 3, 4, 5].map((i) => ({
    day: "2025-04-0" + (i + 1),
    difference: 10 - i,
  }));
  assert.deepEqual(season(days, defaults), {
    earlier: 9,
    recent: 6,
    split: "2025-04-03",
    before: 3,
    after: 3,
  });
  assert.equal(season(days.slice(1), defaults), null);
  assert.equal(season(days, { ...defaults, to: "2025-05-01" }), null);
});
