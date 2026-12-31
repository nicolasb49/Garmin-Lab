import test from "node:test";
import assert from "node:assert/strict";
import {
  effortNote,
  effortTitle,
  heartRate,
  sameEffortLine,
} from "../src/effortData.ts";

const pause = { last: "2026-09-27", day: "2026-11-29", gap: 62 };
const compared = (delta, more = {}) => ({
  sport: "running",
  bpm: 140,
  reach: null,
  back: false,
  pause: null,
  since: null,
  beforeBreak: null,
  apart: null,
  highlight: {
    delta,
    percent: delta && delta / 3.25,
    before: 11,
    after: 8,
    window: 3,
  },
  ...more,
});

test("a level names the weeks it compares with", () => {
  const title = (status, delta, back) =>
    effortTitle({ status, ...compared(delta, { back }) });
  assert.equal(
    title("rebuilding", 26.7, true),
    "About 27 s/km slower than before the break",
  );
  assert.equal(
    title("improving", -12, true),
    "About 12 s/km faster than before the break",
  );
  assert.equal(
    title("lower", 12, false),
    "About 12 s/km slower than in the six weeks before",
  );
  assert.equal(
    title("steady", 4, true),
    "Back at about the level from before the break",
  );
  // Uneven earlier runs rule out a verdict, but the gap is still there.
  assert.equal(
    title("steady", 40, true),
    "No clear difference from before the break",
  );
  assert.equal(
    title("steady", -4, false),
    "No clear change in the last twelve weeks",
  );
  assert.equal(
    title("open", null, false),
    "Too few comparable runs for a verdict yet",
  );
});

test("the note follows the way back from a break", () => {
  const note = (since, delta = 27) =>
    effortNote(compared(delta, { back: true, pause, since }));
  assert.equal(
    note("steady"),
    "No clear change over 8 running days since 29 Nov.",
  );
  assert.equal(note("improving"), "Getting faster since 29 Nov.");
  assert.equal(note("lower"), "The latest runs were slower again.");
  assert.equal(note("open"), "8 running days since 29 Nov.");
  const first = compared(null, { back: true, pause, since: "open" });
  first.highlight.after = 1;
  assert.equal(
    effortNote(first),
    "11 running days before the break and 1 since 29 Nov to compare, a verdict needs 3 each.",
  );
  // Too few before the break must not read as too few since.
  Object.assign(first.highlight, { before: 1, after: 6 });
  assert.equal(
    effortNote(first),
    "1 running day before the break and 6 since 29 Nov to compare, a verdict needs 3 each.",
  );
});

test("efforts that differ too much are named instead of compared", () => {
  const level = compared(null, { back: true, pause, apart: [130, 150] });
  assert.equal(
    effortNote(level),
    "Earlier runs were at about 130 bpm, recent ones at 150 bpm. That is too far apart to compare.",
  );
});

test("the old level is only mentioned once the comparison has moved on", () => {
  assert.equal(effortNote(compared(-9)), "");
  assert.equal(effortNote(compared(-9, { pause })), "");
  assert.equal(
    effortNote(compared(-9, { pause, beforeBreak: { value: 324, days: 11 } })),
    "Before the break in September it was 5:24 /km.",
  );
});

test("each sport uses its own words and units", () => {
  const title = (sport, status, delta) =>
    effortTitle({ ...compared(delta, { sport }), status });
  // Sets are compared as recorded, only conversions are estimates.
  assert.equal(
    title("swimming", "improving", -14.2),
    "14 s/100 m faster than in the six weeks before",
  );
  assert.equal(
    title("cycling", "improving", 12),
    "About 12 W more than in the six weeks before",
  );
  assert.equal(
    title("cycling", "lower", -12),
    "About 12 W less than in the six weeks before",
  );
  assert.equal(heartRate({ bpm: 130, reach: 10 }), "120–140 bpm");
  assert.equal(heartRate({ bpm: 130, reach: null }), "130 bpm");
});

test("a lasting break and too few days say what is missing", () => {
  const idle = compared(null, {
    sport: "cycling",
    pause: { last: "2026-10-29", day: null, gap: 62 },
  });
  assert.equal(effortTitle(idle), "No rides since 29 Oct");
  assert.equal(
    effortNote(idle),
    "New rides will be compared with the weeks before.",
  );
  const few = compared(null, { sport: "swimming", bpm: 130, reach: 10 });
  few.highlight.after = 1;
  few.highlight.window = 5;
  assert.equal(
    effortNote(few),
    "11 earlier and 1 recent swimming day to compare at 120–140 bpm, a verdict needs 5 each.",
  );
});

test("Overview says whether a faster swim was simply a harder one", () => {
  const swim = (status, delta = -14) => {
    const level = compared(delta, { sport: "swimming", status });
    Object.assign(level.highlight, { previous: 122, current: 108 });
    return sameEffortLine(level);
  };
  assert.equal(swim("improving"), "At the same heart rate 2:02 → 1:48 /100 m");
  assert.equal(swim("steady"), "No clear change at the same heart rate");
  assert.equal(swim("open", null), "");
});
