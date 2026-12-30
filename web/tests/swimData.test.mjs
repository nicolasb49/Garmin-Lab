import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clockRange,
  cssSeries,
  setGroups,
  setTone,
  intervalSelection,
  distanceRows,
  paceChange,
  swimPace,
  typical,
  weeklyDistance,
} from "../src/swimData.ts";
import { runHistory, spacing } from "../src/runData.ts";

const day = (n) => "2026-03-" + String(n).padStart(2, "0");
const period = {
  previous: { from: day(1) },
  current: { to: day(28) },
  weeks: [1, 8, 15, 22].map((d) => ({
    from: day(d),
    to: day(d + 6),
    observed: 7,
    sports: {},
  })),
};
test("weekly average includes observed rest and compares equal complete halves", () => {
  const rows = [
    { start: day(1), distance: 1200 },
    { start: day(15), distance: 1000 },
    { start: day(15), distance: 600 },
    { start: day(28), distance: 800 },
    { start: day(29), distance: 2000 },
  ];
  assert.deepEqual(weeklyDistance(period, rows), {
    average: 900,
    count: 4,
    values: [1200, 0, 1600, 800],
    delta: 600,
  });
  assert.equal(weeklyDistance(period, []).delta, 0);
});
test("missing measurements and incomplete weeks break the sparkline and suppress changes", () => {
  const data = {
    ...period,
    weeks: period.weeks.map((w, i) => ({ ...w, observed: i < 1 ? 6 : 7 })),
  };
  const rows = [
    { start: day(1), distance: 2000 },
    { start: day(9), distance: null },
    { start: day(28), distance: 1400 },
  ];
  assert.deepEqual(weeklyDistance(data, rows), {
    average: 700,
    count: 2,
    values: [null, null, 0, 1400],
    delta: null,
  });
  assert.equal(
    weeklyDistance(
      { ...data, weeks: data.weeks.map((w) => ({ ...w, observed: 0 })) },
      rows,
    ).average,
    null,
  );
});
const entry = (n, pace, source = "manual", pool) => ({
  day: day(n),
  pace,
  source,
  efforts: pool ? [{ pool }] : [],
});
test("CSS keeps the effective update per date without backfilling the visible range", () => {
  const points = cssSeries(
    [
      entry(0, 120),
      entry(1, 100),
      entry(1, 105),
      entry(7, 150),
      entry(11, 104),
      entry(29, 109),
    ],
    period,
  );
  assert.deepEqual(
    points.map((p) => [p.value, p.rolling, p.delta]),
    [
      [105, null, null],
      [150, null, 45],
      [104, 105, -46],
    ],
  );
  assert.deepEqual(cssSeries([], period), []);
});
test("CSS trend resets on source, pool, loss of eligibility and expiry", () => {
  const updates = [
    entry(1, 105),
    entry(2, 104, "tested", 25),
    entry(3, 104, "tested", 50),
    entry(4, null, "insufficient"),
    entry(5, 102, "tested", 50),
    { ...entry(6, 105, "estimated", 25), expires: day(10) },
    entry(10, 106, "estimated", 25),
    entry(11, 106, "estimated", 25),
  ];
  const points = cssSeries(updates, period);
  assert.ok(points.every((p) => p.rolling === null));
  assert.deepEqual(
    points.map((p) => p.delta),
    [null, null, null, null, null, null, null, 0],
  );
});
test("table uses selected conditions, same stroke and exact records through 3800 m", () => {
  const free = {
    stroke: "freestyle",
    distance: 100,
    window: 5,
    current: 110,
    after: 5,
  };
  const selected = { ...free, condition: "25 m pool · Opening set", after: 4 };
  const data = {
    target: 1000,
    intervals: [free, selected],
    records: [
      { ...free, distance: 3800 },
      { ...free, stroke: "butterfly", distance: 50 },
      { ...free, distance: 325 },
    ],
  };
  const rows = distanceRows(data, "freestyle", selected);
  assert.deepEqual(
    rows.map((r) => r.distance),
    [100, 1000, 3800],
  );
  assert.equal(rows[0].group, selected);
  assert.equal(rows[1].record, undefined);
  assert.equal(rows[2].group, undefined);
  assert.equal(typical(rows[0].group), null);
  assert.equal(typical(distanceRows(data, "freestyle")[0].group), 110);
  assert.deepEqual(
    distanceRows(data, "butterfly").map((r) => r.distance),
    [50],
  );
  const distances = (target) =>
    distanceRows({ ...data, target }, "freestyle").map((r) => r.distance);
  assert.deepEqual(distances(null), [100, 3800]);
  assert.deepEqual(distances(1200), [100, 1200, 3800]);
  assert.deepEqual(distances(5000), [100, 3800, 5000]);
  assert.deepEqual(distances(3800), [100, 3800]);
});
test("pace is in seconds per 100 m and missing is distinct from unchanged", () => {
  assert.equal(swimPace(119.9), "2:00 /100 m");
  assert.equal(swimPace(null), "—");
  assert.equal(paceChange(null), "—");
  assert.equal(paceChange(0), "Unchanged");
  assert.equal(paceChange(-1.5), "1.5 s faster");
  assert.equal(paceChange(0.01), "<0.1 s slower");
  assert.equal(paceChange(-0.001), "<0.1 s faster");
});

test("filters retain matching rest and stroke bands and prefer a covered goal distance", () => {
  const base = {
    stroke: "freestyle",
    condition: "Opening",
    efficiency: [],
    delta: -1,
  };
  const shorter = { ...base, distance: 100 };
  const longer = {
    ...base,
    distance: 1000,
    condition: "Short rest",
    efficiency: [{ band: "A" }, { band: "B" }],
  };
  const data = {
    target: 1000,
    intervals: [shorter, { ...base, distance: 1000 }, longer],
    records: [],
  };
  const choice = {
    stroke: "freestyle",
    distance: 1000,
    condition: "Short rest",
    band: "B",
  };
  assert.equal(intervalSelection(data, {}).distance, 1000);
  assert.equal(intervalSelection({ ...data, target: null }, {}).distance, 100);
  const other = { ...base, distance: 1200 };
  assert.equal(
    intervalSelection(
      { ...data, target: 1200, intervals: [shorter, other] },
      {},
    ).distance,
    1200,
  );
  const selected = intervalSelection(data, choice);
  assert.deepEqual(selected.distances, [100, 1000]);
  assert.equal(selected.group, longer);
  assert.equal(selected.efficiency.band, "B");
  assert.equal(
    intervalSelection({ ...data, intervals: [shorter] }, choice).group,
    shorter,
  );
  assert.equal(
    intervalSelection({ ...data, intervals: [] }, choice).group,
    undefined,
  );
});

test("repeats in a row group like a written workout and unknown paces stay out", () => {
  const set = (distance, stroke, pace = 100) => ({
    distance,
    stroke,
    pace,
    freestyle: stroke === "freestyle",
  });
  const sets = [
    set(50, "freestyle", 96),
    set(50, "freestyle", null),
    set(50, "drill"),
    set(200, "freestyle"),
    set(50, "freestyle"),
  ];
  assert.deepEqual(
    setGroups(sets).map((g) => g.length),
    [2, 1, 1, 1],
  );
  assert.deepEqual(sets.slice(0, 4).map(setTone), [
    "short",
    "short",
    "other",
    "long",
  ]);
  assert.equal(setTone(set(100, "freestyle")), "middle");
  const gap = { ...set(1200, "freestyle"), freestyle: false };
  assert.equal(setTone(gap), "other");
  assert.equal(clockRange([102, null, 113]), "1:42–1:53");
  assert.equal(clockRange([102, 102]), "1:42");
  assert.equal(clockRange([null]), null);
});
test("runs count calendar days since the run before, across clock changes", () => {
  const run = (start, sport = "running") => ({ start, sport });
  const log = [
    run("2026-10-24T20:00:00"),
    run("2026-10-26T06:00:00"),
    run("2026-10-25T10:00:00", "swimming"),
    run("2026-10-26T18:00:00"),
    run("2026-10-28T18:00:00"),
  ];
  const gaps = (from) => runHistory(log, from, "2026-10-27").map((r) => r.gap);
  assert.deepEqual(gaps("2026-10-01"), [0, 2, null]);
  assert.deepEqual(gaps("2026-10-26"), [0, 2]);
  assert.deepEqual([null, 0, 1, 2, 63].map(spacing), [
    "First recorded run",
    "Same day again",
    "Back to back",
    "1 run-free day",
    "62 run-free days",
  ]);
});
