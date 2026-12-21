import { test } from "node:test";
import assert from "node:assert/strict";
import { ftpTimeline } from "../src/ftp.ts";

const ride = (id, start, power, source) => ({
  id,
  start,
  power20: power,
  sport: "cycling",
  ftpEstimate: 0.95 * (source?.power20 ?? power),
  ftpSourceId: source?.id ?? id,
});

test("FTP chart keeps the source even outside the range and includes only effort days", () => {
  const peak = ride("1", "2026-01-03", 220);
  const easy = ride("2", "2026-01-07", 180, peak);
  const outdoor = {
    id: "3",
    start: "2026-01-10",
    sport: "cycling",
    noPower: true,
  };
  const other = {
    id: "4",
    start: "2026-01-09",
    sport: "cycling",
    ftpEstimate: 209,
  };
  const result = ftpTimeline(
    [other, easy, outdoor, peak],
    90,
    "2026-01-04",
    "2026-01-10",
  );
  assert.equal(result.unpowered, 1);
  assert.equal(result.total, 3);
  assert.deepEqual(result.efforts, [easy]);
  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].watts, 209);
  assert.equal(result.points[0].source.id, "1");
});

test("multiple rides on one day have a single end-of-day value and expired peaks leave gaps", () => {
  const early = ride("a", "2026-01-01T10:00", 190);
  const late = ride("b", "2026-01-01T16:00", 225);
  const recent = ride("c", "2026-03-31", 200, late);
  const fresh = ride("d", "2026-04-02", 220);
  const result = ftpTimeline(
    [fresh, recent, late, early],
    90,
    "",
    "2026-04-02",
  );
  assert.equal(result.efforts.length, 4);
  assert.deepEqual(
    result.points.map((p) => p.watts),
    [213.75, 213.75, null, 209],
  );
});
