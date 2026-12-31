import test from "node:test";
import assert from "node:assert/strict";
import { levelNote, levelTitle } from "../src/runData.ts";

const pause = { last: "2026-09-27", day: "2026-11-29", gap: 62 };
const compared = (delta, more = {}) => ({
  bpm: 140,
  back: false,
  pause: null,
  since: null,
  beforeBreak: null,
  highlight: { delta, before: 11, after: 8, window: 3 },
  ...more,
});

test("a level names the weeks it compares with", () => {
  const title = (status, delta, back) =>
    levelTitle({ status, ...compared(delta, { back }) });
  assert.equal(
    title("rebuilding", 26.7, true),
    "27 s/km slower than before the break",
  );
  assert.equal(
    title("improving", -12, true),
    "12 s/km faster than before the break",
  );
  assert.equal(
    title("lower", 12, false),
    "12 s/km slower than in the six weeks before",
  );
  assert.equal(
    title("steady", 4, true),
    "Back at about the level from before the break",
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
    levelNote(compared(delta, { back: true, pause, since }));
  assert.equal(note("steady"), "No clear change over the 8 runs since 29 Nov.");
  assert.equal(note("improving"), "Getting faster since 29 Nov.");
  assert.equal(note("lower"), "The latest runs were slower again.");
  assert.equal(note("open"), "8 runs since 29 Nov.");
  const first = compared(null, { back: true, pause, since: "open" });
  first.highlight.after = 1;
  assert.equal(
    levelNote(first),
    "1 run to compare since 29 Nov, a verdict needs 3.",
  );
});

test("the old level is only mentioned once the comparison has moved on", () => {
  assert.equal(levelNote(compared(-9)), "");
  assert.equal(levelNote(compared(-9, { pause })), "");
  assert.equal(
    levelNote(compared(-9, { pause, beforeBreak: { value: 324, days: 11 } })),
    "Before the break in September it was 5:24 /km.",
  );
});
