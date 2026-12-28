import type { Activity } from "./model";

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
