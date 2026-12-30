import { type Activity, plus, setText } from "./model.ts";

export type Lift = {
  reps: number | null;
  weight?: number | null;
  bodyweight?: boolean;
  warmup?: boolean;
  rpe?: number | null;
  rir?: number | null;
};
export type Exercise = { name: string; notes?: string; sets: Lift[] };
export type Template = { id: number; name: string; exercises: Exercise[] };
export type Previous = Pick<Activity, "id" | "start" | "name" | "origin"> & {
  exercises: Exercise[];
};
export type Library = { templates: Template[]; workouts: Previous[] };
export type EditorRequest = {
  target?: Activity;
  copy?: Activity;
  day?: string;
};

const defaults = [
  "Barbell bench press",
  "Barbell back squat",
  "Deadlift",
  "Overhead press",
  "Pull-up",
  "Push-up",
  "Dumbbell row",
  "Lat pulldown",
  "Romanian deadlift",
  "Leg press",
  "Lunge",
  "Biceps curl",
  "Triceps extension",
  "Calf raise",
  "Dip",
];
export const emptyExercise = (): Exercise => ({
  name: "",
  sets: [{ reps: null }],
});
export const exerciseKey = (name: string) =>
  name.replaceAll("_", " ").trim().replace(/\s+/g, " ").toLowerCase();
export const matchingRecordings = (activities: Activity[], day: string) =>
  activities.filter(
    (a) =>
      a.sport === "strength" &&
      a.origin === "garmin" &&
      a.start.startsWith(day),
  );

const within = (value: number | null | undefined, min: number, max: number) =>
  value == null || (value >= min && value <= max);
// A one-line summary has no inputs for the browser to check, so nothing missing
// or outside the limits of the inputs may hide behind it.
export const isComplete = ({ name, sets }: Exercise) =>
  !!name.trim() &&
  sets.length > 0 &&
  sets.every(
    (s) =>
      Number.isInteger(s.reps) &&
      within(s.reps, 1, 10000) &&
      within(s.weight, 0.001, 3000) &&
      within(s.rpe, 1, 10) &&
      within(s.rir, 0, 10) &&
      Number.isInteger(s.rir ?? 0),
  );
export const isBlank = (exercises: Exercise[]) =>
  exercises.every(
    (e) =>
      !e.name &&
      !e.notes &&
      e.sets.every(
        (s) =>
          !s.bodyweight &&
          !s.warmup &&
          [s.reps, s.weight, s.rpe, s.rir].every((value) => value == null),
      ),
  );
export const workingSets = (exercises: Exercise[]) =>
  exercises.flatMap((e) => e.sets).filter((s) => !s.warmup).length;

// Every set stays visible. Only identical ones in a row are counted together.
export function setsSummary(sets: Lift[]) {
  const runs: { text: string; count: number }[] = [];
  for (const text of sets.map(setText)) {
    const last = runs.at(-1);
    if (last?.text === text) last.count++;
    else runs.push({ text, count: 1 });
  }
  return runs
    .map((r) => r.text + (r.count > 1 ? ` (${r.count} sets)` : ""))
    .join(" / ");
}

function similarity(a: Exercise[], b: Exercise[]) {
  const names = (list: Exercise[]) =>
    new Set(list.map((e) => exerciseKey(e.name)).filter(Boolean));
  const first = names(a),
    second = names(b);
  const shared = [...first].filter((name) => second.has(name)).length;
  return shared / (first.size + second.size - shared || 1);
}

// The latest workout of each kind before this one. Workouts sharing at least half
// of their exercises are the same kind.
export function repeatable(library: Library, start: string, exclude?: string) {
  const kinds: { workout: Previous; name: string }[] = [];
  for (const workout of library.workouts) {
    if (
      workout.id === exclude ||
      workout.start.slice(0, 16) >= start.slice(0, 16) ||
      !workout.exercises.every((e) => e.name.trim()) ||
      kinds.some(
        (k) => similarity(k.workout.exercises, workout.exercises) >= 0.5,
      )
    )
      continue;
    const [best, next] = library.templates
      .map((t) => ({
        name: t.name,
        match: similarity(t.exercises, workout.exercises),
      }))
      .sort((a, b) => b.match - a.match);
    const named = best?.match >= 0.5 && best.match !== next?.match;
    kinds.push({
      workout,
      name: named
        ? best.name
        : workout.exercises
            .slice(0, 2)
            .map((e) => e.name)
            .join(", "),
    });
    if (kinds.length === 3) break;
  }
  return kinds;
}

// The newest recording of the last three days without any sets. Recorded sets that
// only lack a name stay under Workouts to complete.
export const awaitingSets = (activities: Activity[], day: string) =>
  incompleteWorkouts(activities).find(
    (a) =>
      a.needsSets &&
      a.origin === "garmin" &&
      a.start.slice(0, 10) >= plus(day, -2) &&
      a.start.slice(0, 10) <= day,
  );

export function incompleteWorkouts(activities: Activity[]) {
  return activities
    .filter((a) => a.needsSets || (a.unnamedSets ?? 0) > 0)
    .sort((a, b) => b.start.localeCompare(a.start) || b.id.localeCompare(a.id));
}

export function incompleteReason(
  activity: Pick<Activity, "needsSets" | "unnamedSets" | "sets">,
) {
  if (activity.needsSets) return "Sets not logged";
  const unnamed = activity.unnamedSets ?? 0;
  if (!unnamed) return "";
  if (activity.sets != null && activity.sets >= unnamed)
    return `${unnamed} of ${activity.sets} sets without an exercise name`;
  return `${unnamed} ${unnamed === 1 ? "set" : "sets"} without an exercise name`;
}

export function exerciseNames(library?: Library) {
  const names = new Map<string, string>();
  for (const workout of [
    ...(library?.workouts ?? []),
    ...(library?.templates ?? []),
  ]) {
    for (const { name } of workout.exercises) {
      const key = exerciseKey(name);
      if (key && !names.has(key)) names.set(key, name);
    }
  }
  for (const name of defaults) {
    if (!names.has(exerciseKey(name))) names.set(exerciseKey(name), name);
  }
  return [...names.values()];
}

export type PastSets = Pick<Previous, "id" | "start"> & { sets: Lift[] };
export function previousSets(
  workouts: Previous[],
  start: string,
  exclude?: string,
) {
  // The library is newest first. Collect repeated blocks in the same session.
  const history = new Map<string, PastSets>();
  for (const workout of workouts) {
    if (
      workout.id === exclude ||
      workout.start.slice(0, 16) > start.slice(0, 16)
    )
      continue;
    for (const { name, sets } of workout.exercises) {
      const key = exerciseKey(name);
      if (!key) continue;
      const last = history.get(key);
      if (!last)
        history.set(key, {
          id: workout.id,
          start: workout.start,
          sets: [...sets],
        });
      else if (last.id === workout.id) last.sets.push(...sets);
    }
  }
  return history;
}
