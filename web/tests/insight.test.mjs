import test from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  baseQuery,
  outcomes,
  initialQuery,
  groupedQuestions,
  observationChange,
  observationValue,
} from "../src/insight.ts";
const data = {
  predictors: {
    hrv: {},
    fatigue: { earlier: true },
    priorLower: { window: true },
    mix: { scope: true, earlier: true },
    hrvDelta: {},
    "symptom:1:4": {},
  },
  outcomes: {
    hrv: {},
    fatigue: {},
    run: { sport: "running" },
    swim: { sport: "swimming" },
    "change:1:4": {},
  },
  sports: ["cycling", "strength"],
  matches: { run: ["road"] },
  tags: ["sprint"],
};
test("Explore starts with a well-covered question in the highest available priority", () => {
  const swim = { ...baseQuery, y: "swimEff" };
  const run = { ...baseQuery, y: "run" };
  const inputs = {
    goals: ["Run", "Swim"],
    order: ["running", "swimming"],
    questions: [
      { topic: "swimming", n: 50, query: swim },
      { topic: "running", n: 4, query: baseQuery },
      { topic: "running", n: 12, query: run },
    ],
  };
  assert.equal(initialQuery(inputs), run);
  assert.equal(
    initialQuery({ ...inputs, order: ["strength", "swimming", "running"] }),
    swim,
  );
  assert.equal(initialQuery({ ...inputs, goals: [] }), baseQuery);
});
test("changing questions keeps the lag chronological and clears hidden filters", () => {
  const q = normalize(data, {
    ...baseQuery,
    x: "priorLower",
    y: "fatigue",
    lag: 4,
    temperature: true,
    tag: "sprint",
    condition: "road",
  });
  assert.equal(q.window, "0-24");
  assert.equal(q.lag, 0);
  assert.equal(q.y, "run");
  const next = normalize(data, { ...q, x: "fatigue", y: "hrv" });
  assert.deepEqual(next, { ...baseQuery, x: "fatigue", y: "hrv", lag: 1 });
  assert.equal(
    normalize(data, { ...baseQuery, x: "hrvDelta", y: "hrv" }).lag,
    1,
  );
});
test("no same measure, shared symptom term or identical sport combination", () => {
  assert.ok(!outcomes(data, "hrv").some(([id]) => id === "hrv"));
  assert.ok(!outcomes(data, "symptom:1:4").some(([id]) => id === "change:1:4"));
  const q = normalize(data, { ...baseQuery, x: "mix", partner: "cycling" });
  assert.equal(q.sport, "cycling");
  assert.equal(q.partner, "strength");
});

test("evidence tiers are disjoint and respect server ranking", () => {
  const questions = [
    "exploratory",
    "consistent",
    "insufficient",
    "consistent",
    "insufficient",
  ].map((status, index) => ({ index, status, n: index }));
  const groups = groupedQuestions({
    questions,
    supported: [3, 1],
    emerging: [0],
    order: [],
  });
  assert.deepEqual(groups.emerging, [questions[0]]);
  assert.deepEqual(groups.supported, [questions[3], questions[1]]);
  assert.deepEqual(Object.keys(groups), ["emerging", "supported"]);
});

test("observation changes describe pace and volume in native units", () => {
  assert.equal(
    observationChange({ key: "swim", delta: -2, unit: "s/100 m" }),
    "2 s/100 m faster",
  );
  assert.equal(
    observationChange({ key: "run", delta: 3, unit: "s" }),
    "3 s slower",
  );
  assert.equal(
    observationChange({ key: "minutes", delta: 20, unit: "min" }),
    "+20 min",
  );
  assert.equal(
    observationChange({ key: "sleep", delta: 0, unit: "h" }),
    "Unchanged",
  );
  assert.equal(
    observationChange({ key: "weight", delta: -0.001, unit: "kg" }),
    "<0.01 kg lower",
  );
});

test("descriptive values use clock pace and measured sleep time", () => {
  assert.equal(
    observationValue({ key: "swim", unit: "s/100 m" }, 106),
    "1:46/100 m",
  );
  assert.equal(observationValue({ key: "sleep" }, 7.5), "7h 30m");
  assert.equal(observationChange({ key: "sleep", delta: -0.25 }), "−15m");
});
