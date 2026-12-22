import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calendar,
  countDays,
  dayIndex,
  selection,
  trainingByDate,
  plot,
} from "../src/timelineData.ts";
import {
  bestDay,
  benchmarkKey,
  timelineLink,
  relativeToEarlier,
} from "../src/progress.ts";

test("the earlier range respects pace direction, ties and evidence requirements", () => {
  const effort = {
    earlierRange: [300, 320],
    unit: "pace",
    current: 290,
    delta: -20,
  };
  assert.equal(relativeToEarlier(effort), "faster");
  assert.equal(relativeToEarlier({ ...effort, current: 320 }), "inside");
  assert.equal(relativeToEarlier({ ...effort, unit: "watts" }), "below");
  assert.equal(relativeToEarlier({ ...effort, delta: null }), undefined);
  assert.equal(
    relativeToEarlier({ ...effort, earlierRange: undefined }),
    undefined,
  );
});

test("reverse drag and DST boundaries preserve whole local dates", () => {
  const selected = selection("2026-03-30", "2026-03-28");
  assert.deepEqual(selected, {
    from: "2026-03-28",
    to: "2026-03-30",
    previous: "2026-03-25",
  });
  assert.deepEqual(calendar(selected), [
    "2026-03-28",
    "2026-03-29",
    "2026-03-30",
  ]);
  assert.equal(countDays(selection("2024-02-28", "2024-03-01")), 3);
  assert.deepEqual(
    [-0.5, 0, 0.33, 0.5, 0.99, 1, 1.1].map((f) => dayIndex(f, 3)),
    [0, 0, 0, 1, 2, 2, 2],
  );
});

test("training scope preserves unobserved, incomplete and measured-zero days", () => {
  const rows = [
    {
      sport: "running",
      start: "2025-01-01T10:00",
      duration: 1400,
      zones: [0, 0, 400, 0, 130, 0],
      hrSeconds: 530,
    },
    { sport: "cycling", start: "2025-01-01T17:00", duration: 2000 },
    { sport: "running", start: "2025-01-02T09:00" },
    { sport: "running", start: "2025-01-02T18:00", duration: 300 },
    { sport: "cycling", start: "2025-01-04T10:00", duration: 500 },
  ];
  const coverage = new Set(["2025-01-03"]);
  const all = trainingByDate(rows, "", coverage);
  const runs = trainingByDate(rows, "running", coverage);
  assert.equal(all("2025-01-01").duration, 3400);
  assert.equal(all("2025-01-01").high, null);
  assert.equal(runs("2025-01-01").high, 130);
  assert.equal(runs("2025-01-01").rows.length, 2);
  assert.equal(runs("2025-01-02").duration, null);
  assert.equal(all("2025-01-03").duration, 0);
  assert.equal(runs("2025-01-04").duration, 0);
  assert.equal(all("2025-01-05").duration, null);
});

test("a missing day breaks the line and isolated readings remain visible", () => {
  const graph = plot({ kind: "line", values: [0, 5, null, 2, null, 4, 6] });
  assert.equal(graph.path.match(/M/g).length, 2);
  assert.equal(graph.dots.match(/M/g).length, 1);
  assert.equal(plot({ kind: "line", values: [null, null] }), null);
  const pace = plot({
    kind: "points",
    values: [310, null, 350],
    reverse: true,
  });
  assert.ok(pace.y(310) < pace.y(350));
  assert.equal(plot({ kind: "line", values: [2, 2, 2] }).y(2), 50);
});

test("links keep the exact matched effort including case and separators", () => {
  const b = {
    metric: "pace",
    unit: "pace",
    event: "5 km",
    condition: "Road / <5 m/km climb",
    series: [{ value: 340 }, { value: 310 }],
  };
  const link = timelineLink("running", b);
  assert.equal(
    new URLSearchParams(link.split("?")[1]).get("group"),
    benchmarkKey(b),
  );
  assert.equal(bestDay(b).value, 310);
  assert.equal(bestDay({ ...b, unit: "watts" }).value, 340);
  assert.equal(bestDay({ ...b, unit: "swim" }), undefined);
  assert.equal(bestDay({ ...b, metric: "endurance" }), undefined);
});

import { preset } from "../src/timelineData.ts";
test("event links highlight separated periods and reject invalid dates", () => {
  const query =
    "from=2026-11-29&previous=2026-09-07&lanes=time,high&scope=sport";
  const p = preset(query, "2026-12-19");
  assert.equal(p.weeks, "26");
  assert.deepEqual(p.lanes, ["time", "high"]);
  assert.equal(p.all, false);
  assert.equal(
    preset(query.replace("09-07", "11-28"), "2026-12-19"),
    undefined,
  );
  assert.equal(
    preset(query.replace("09-07", "09-31"), "2026-12-19"),
    undefined,
  );
});
