import { test } from "node:test";
import assert from "node:assert/strict";
import {
  exerciseNames,
  incompleteReason,
  incompleteWorkouts,
  previousSets,
  matchingRecordings,
} from "../src/strength.ts";
import { originLabel, setText } from "../src/model.ts";

const squat = { name: "Pause squat", sets: [{ reps: 4, weight: 65 }] };
const current = {
  id: "2-0",
  sport: "strength",
  origin: "garmin",
  start: "2026-04-04T10:00:00",
  exercises: [squat],
};

test("the library keeps custom names and merges equivalent spellings", () => {
  const names = exerciseNames({
    workouts: [current],
    templates: [
      { exercises: [{ name: "pause_SQUAT" }, { name: "Pause front squat" }] },
    ],
  });
  assert.deepEqual(names.slice(0, 2), ["Pause squat", "Pause front squat"]);
  assert.ok(names.includes("Deadlift"));
  assert.ok(!names.includes("pause_SQUAT"));
});

test("last time uses the most recent prior workout, including repeated exercise blocks", () => {
  const last = {
    ...current,
    id: "prior",
    start: "2026-04-02T10:00:00",
    exercises: [
      squat,
      { name: "Pause  Squat", sets: [{ reps: 5, weight: 55 }] },
    ],
  };
  const workouts = [
    { ...current, id: "later", start: "2026-04-04T12:00:00" },
    current,
    last,
    { ...current, id: "oldest", start: "2026-03-30T10:00:00" },
  ];
  const history = previousSets(workouts, current.start, current.id);
  assert.deepEqual(history.get("pause squat").sets.map(setText), [
    "65 kg × 4",
    "55 kg × 5",
  ]);
  assert.equal(squat.sets.length, 1);
});

test("only unedited Garmin strength recordings on the same day are link targets", () => {
  const candidates = [
    current,
    { ...current, origin: "manual" },
    { ...current, origin: "enriched" },
    { ...current, sport: "running" },
    { ...current, start: "2026-04-03T10:00:00" },
  ];
  assert.deepEqual(matchingRecordings(candidates, "2026-04-04"), [current]);
  assert.deepEqual(candidates.slice(0, 3).map(originLabel), [
    "Garmin",
    "Manual",
    "Garmin + local sets",
  ]);
});

test("set labels distinguish unknown weight, bodyweight, zero RIR and warm-ups", () => {
  assert.equal(setText({ reps: 6 }), "6 reps");
  assert.equal(
    setText({ reps: 8, bodyweight: true, rir: 0 }),
    "BW × 8 · 0 RIR",
  );
  assert.equal(
    setText({ reps: 5, warmup: true, weight: 32.5 }),
    "Warm-up · 32.5 kg × 5",
  );
});

test("incomplete workouts combine missing sets and unnamed sets newest first", () => {
  const activities = [
    {
      id: "old-unnamed",
      start: "2026-04-01T10:00:00",
      sets: 12,
      unnamedSets: 4,
    },
    { id: "complete", start: "2026-04-05T10:00:00", sets: 8 },
    { id: "mid-needs", start: "2026-04-03T10:00:00", needsSets: true },
    {
      id: "new-unnamed",
      start: "2026-04-04T10:00:00",
      sets: 6,
      unnamedSets: 6,
    },
    {
      id: "zero-unnamed",
      start: "2026-04-06T10:00:00",
      sets: 6,
      unnamedSets: 0,
    },
  ];
  const pending = incompleteWorkouts(activities);
  assert.deepEqual(
    pending.map((a) => a.id),
    ["new-unnamed", "mid-needs", "old-unnamed"],
  );
  assert.equal(
    incompleteReason(pending[0]),
    "6 of 6 sets without an exercise name",
  );
  assert.equal(incompleteReason(pending[1]), "Sets not logged");
  assert.equal(
    incompleteReason(pending[2]),
    "4 of 12 sets without an exercise name",
  );
  assert.equal(
    incompleteReason({ unnamedSets: 1 }),
    "1 set without an exercise name",
  );
});
