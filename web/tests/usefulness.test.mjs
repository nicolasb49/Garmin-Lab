import test from "node:test";
import assert from "node:assert/strict";
import {
  answerable,
  closest,
  pace,
  rarelyOpened,
} from "../src/usefulnessData.ts";

test("enough data is never described as a relationship", () => {
  const say = (ready, reported, total = 34) =>
    answerable({ history: [{ total, ready, reported }] });
  assert.equal(
    say(2, 0),
    "2 of 34 automatic questions have enough data. None of them shows a clear direction.",
  );
  assert.match(say(1, 0), /has enough data. It shows no clear direction/);
  assert.match(say(0, 0), /waiting for more paired dates/);
  assert.match(say(3, 1), /1 shows a direction/);
  assert.match(say(0, 0, 0), /No automatic questions/);
  assert.match(answerable({ history: [] }), /No automatic questions/);
});

test("closest questions have dates, are visible and still wait", () => {
  const q = (key, n, minimum = 24, more = {}) => ({
    key,
    n,
    minimum,
    stage: "waiting",
    hidden: false,
    ...more,
  });
  const rows = [
    q("a", 5),
    q("b", 20),
    q("zero", 0),
    q("gone", 23, 24, { hidden: true }),
    q("done", 57, 24, { stage: "inconclusive" }),
  ];
  assert.deepEqual(
    closest(rows).map((r) => r.key),
    ["b", "a"],
  );
  assert.match(pace({ recent: 9, needed: 8 }), /enough at this rate/);
  assert.match(pace({ recent: 3, needed: 8 }), /8 would be enough/);
});

test("no view is called unused before twelve recorded weeks", () => {
  const features = [
    { name: "Overview", days: 40 },
    { name: "Ask", days: 0 },
  ];
  const tracking = { enabled: true, days: 83, required: 84 };
  assert.equal(rarelyOpened({ tracking, features }), undefined);
  assert.equal(
    rarelyOpened({
      tracking: { enabled: false, days: 200, required: 84 },
      features,
    }),
    undefined,
  );
  assert.deepEqual(
    rarelyOpened({ tracking: { ...tracking, days: 84 }, features }).map(
      (f) => f.name,
    ),
    ["Ask"],
  );
});
