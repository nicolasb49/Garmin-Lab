import { test } from "node:test";
import assert from "node:assert/strict";
import {
  awaitingSets,
  exerciseNames,
  isBlank,
  isComplete,
  repeatable,
  setsSummary,
  workingSets,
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

const lift = (name, ...sets) => ({ name, sets });
const workout = (id, start, ...names) => ({
  id,
  start,
  name: "Krafttraining",
  exercises: names.map((n) => lift(n, { reps: 8, weight: 40 })),
});

test("repeat offers the latest earlier workout of each kind and names it by template", () => {
  const library = {
    templates: [
      { name: "Upper", exercises: ["Bench", "Row", "Dip", "Curl"].map(lift) },
      { name: "Legs", exercises: ["Squat", "Lunge"].map(lift) },
    ],
    workouts: [
      workout("future", "2026-12-31T10:00", "Bench", "Row"),
      workout("target", "2026-12-30T10:00", "Bench", "Row"),
      workout("upper", "2026-12-28T10:00", "bench", "Row", "Dip"),
      workout("legs", "2026-12-27T10:00", "Squat", "Lunge", "Calf raise"),
      // Shares exactly half of its exercises with the newer upper workout.
      workout("older", "2026-12-22T10:00", "Bench", "Row", "Press"),
      workout("core", "2026-12-20T10:00", "Plank", "Crunch", "Hollow hold"),
      workout("fourth", "2026-12-19T10:00", "Deadlift"),
      workout("fifth", "2026-12-18T10:00", "Clean"),
    ],
  };
  const kinds = repeatable(library, "2026-12-30T10:00:30", "target");
  assert.deepEqual(
    kinds.map((k) => [k.workout.id, k.name]),
    [
      ["upper", "Upper"],
      ["legs", "Legs"],
      ["core", "Plank, Crunch"],
    ],
  );
  // Two equally good templates cannot name a workout.
  library.templates.push({ ...library.templates[1], name: "Copy" });
  assert.equal(
    repeatable(library, "2026-12-30T10:00", "target")[1].name,
    "Squat, Lunge",
  );
  assert.deepEqual(repeatable(library, "2026-12-18T10:00"), []);
});

test("summaries show every set and incomplete exercises never collapse", () => {
  const top = { reps: 8, weight: 60 };
  const sets = [{ reps: 12, weight: 20, warmup: true }, top, top, { reps: 8 }];
  assert.equal(
    setsSummary(sets),
    "Warm-up · 20 kg × 12 / 60 kg × 8 (2 sets) / 8 reps",
  );
  assert.equal(workingSets([lift("Bench", ...sets)]), 3);
  assert.ok(isComplete(lift("Bench", ...sets)));
  assert.ok(isComplete(lift("Pull up", { reps: 5, bodyweight: true })));
  for (const bad of [
    lift(" ", top),
    lift("Bench"),
    lift("Bench", top, { reps: null, weight: 60 }),
    lift("Bench", { reps: 8, weight: 0 }),
    lift("Bench", { reps: 8, weight: 3001 }),
    lift("Bench", { reps: -8 }),
    lift("Bench", { reps: 8.5 }),
    lift("Bench", { reps: 8, rpe: 11 }),
    lift("Bench", { reps: 8, rir: 1.5 }),
  ])
    assert.ok(!isComplete(bad));
  assert.ok(isBlank([lift("", { reps: null })]));
  for (const entered of [
    { reps: 8 },
    { reps: null, weight: 60 },
    { reps: null, bodyweight: true },
    { reps: null, warmup: true },
    { reps: null, rir: 0 },
  ])
    assert.ok(!isBlank([lift("", entered)]));
  assert.ok(!isBlank([{ ...lift("", { reps: null }), notes: "Slow" }]));
});

test("only a recent Garmin recording without sets asks for them", () => {
  const session = (start, extra) => ({
    id: start,
    start: start + "T10:00:00",
    origin: "garmin",
    needsSets: true,
    ...extra,
  });
  const log = [
    session("2026-12-27"),
    session("2026-12-28"),
    session("2026-12-29", { origin: "manual" }),
    session("2026-12-30", { needsSets: false, unnamedSets: 12 }),
  ];
  assert.equal(awaitingSets(log, "2026-12-30").id, "2026-12-28");
  assert.equal(awaitingSets(log, "2026-12-31"), undefined);
});
