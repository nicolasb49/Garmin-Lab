import type { Activity, Day } from "./model";

export type Category = {
  id: number;
  kind: "region" | "symptom";
  name: string;
  active: boolean;
};
export type Preferences = { goals: string[]; labels: Category[] };
export const phases = {
  daily: "Daily",
  before: "Before",
  during: "During",
  after: "After",
  delayed: "Delayed",
};
export type Observation = {
  id?: number;
  region: number;
  symptom: number;
  phase: keyof typeof phases;
  observed_at: string | null;
  level: number | null;
  notes: string;
};
export type Reading = Omit<Observation, "notes" | "level" | "id"> & {
  id: number;
  level: number;
  observed_day: string;
  session_id: string | null;
};
export type Ratings = { wellbeing: number | null; fatigue: number | null };
export type CheckIn = Ratings & { notes: string; observations: Observation[] };
export const interventions = {
  physio: "Physiotherapy",
  exercise: "Rehab exercises",
  mobility: "Mobility",
  recovery: "Recovery intervention",
};
export type Rehab = {
  id?: number;
  day: string;
  kind: keyof typeof interventions;
  minutes: number | null;
  notes: string;
};
export type History = {
  preferences: Preferences;
  days: (Ratings & { day: string })[];
  observations: Reading[];
  rehab: Omit<Required<Rehab>, "notes">[];
};
export const wellbeing = ["Very poor", "Poor", "Okay", "Good", "Great"];
export const fatigue = ["None", "Low", "Moderate", "High", "Extreme"];
export const intensity = [
  "None",
  "Barely noticeable",
  "Mild",
  "Noticeable",
  "Distracting",
  "Hard to ignore",
  "Hard to focus",
  "Very strong",
  "Severe",
  "Overwhelming",
  "Worst imaginable",
];
export const levelLabel = (n: number) => n + " · " + intensity[n];
export const pair = (o: Pick<Observation, "region" | "symptom">) =>
  "symptom-" + o.region + "-" + o.symptom;
export function pairName(o: Reading, labels: Category[]) {
  const name = (id: number) => labels.find((l) => l.id === id)?.name;
  return name(o.region) + " · " + name(o.symptom);
}

export const windows = [
  "Before",
  "During",
  "After",
  "0–24 h",
  "24–48 h",
  ">48 h",
] as const;
// Garmin supplies wall-clock times in the activity's local zone. Compare as
// local clock values without silently applying the viewer's time zone.
export function phaseLabel(
  o: Pick<Observation, "phase" | "observed_at">,
  start?: string,
) {
  if (o.phase !== "delayed" || !o.observed_at || !start) return phases[o.phase];
  const hours =
    (Date.parse(o.observed_at.slice(0, 19) + "Z") -
      Date.parse(start.slice(0, 19) + "Z")) /
    3600000;
  if (!Number.isFinite(hours) || hours < 0) return phases.delayed;
  return hours <= 24 ? windows[3] : hours <= 48 ? windows[4] : windows[5];
}

export const trainingKeys = ["duration", "load", "garminLoad"];
export const recoveryNames: Record<string, string> = {
  sleep: "Sleep duration",
  score: "Sleep quality · Garmin score",
  hrv: "Overnight HRV · ms",
  resting: "Resting HR · bpm",
  battery: "Body Battery",
  weight: "Bodyweight · kg",
  wellbeing: "Physical wellbeing · 1–5",
  fatigue: "Fatigue · 1–5",
  duration: "Training time",
  load: "HR zone load · AU",
  garminLoad: "Garmin load",
};
export function source(key: string) {
  if (key.startsWith("symptom-") || ["wellbeing", "fatigue"].includes(key))
    return "Self-reported";
  if (key === "duration") return "Recorded & manual time";
  if (key === "load") return "Calculated from HR zones";
  return ["score", "battery", "garminLoad"].includes(key)
    ? "Garmin estimate"
    : "Garmin recording";
}

type Values = Record<string, number | null | undefined>;
export function average(values: (number | undefined | null)[], minimum = 1) {
  const valid = values.filter((x): x is number => x != null);
  return valid.length >= minimum
    ? valid.reduce((s, n) => s + n, 0) / valid.length
    : null;
}

export function recoveryDays(
  days: Day[],
  history: History,
  activities: Activity[],
  sport: string,
) {
  const byDay = new Map<string, Values>();
  function row(day: string) {
    let r = byDay.get(day);
    if (!r) {
      r = {};
      byDay.set(day, r);
    }
    return r;
  }
  for (const { day, ...metrics } of days) Object.assign(row(day), metrics);
  for (const { day, wellbeing, fatigue } of history.days)
    Object.assign(row(day), { wellbeing, fatigue });
  for (const o of history.observations) {
    const r = row(o.observed_day),
      key = pair(o);
    r[key] = Math.max(r[key] ?? 0, o.level);
  }
  for (const a of activities) {
    if (sport && a.sport !== sport) continue;
    const r = row(a.start.slice(0, 10));
    for (const key of ["duration", "load", "garminLoad"] as const) {
      if (a[key] != null) r[key] = (r[key] ?? 0) + a[key];
    }
  }
  return byDay;
}

// dates includes the preceding 14 local days. Zero is a reading, a gap stays null.
export function recoveryTrend(
  byDay: Map<string, Values>,
  dates: string[],
  key: string,
  weekly: boolean,
) {
  const total = trainingKeys.includes(key);
  const values = dates.map((d) => byDay.get(d)?.[key] ?? null);
  const points = [];
  const span = weekly ? 7 : 1;
  for (let i = 14; i < dates.length; i += span) {
    const group = values
      .slice(i, i + span)
      .filter((v): v is number => v !== null);
    const value = total
      ? group.length
        ? group.reduce((a, b) => a + b, 0)
        : null
      : average(group);
    const baseline = total ? null : average(values.slice(i - 14, i), 7);
    points.push({ day: dates[i], [key]: value, baseline });
  }
  return points;
}
