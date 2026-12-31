import { plus, type Activity, type Day } from "./model.ts";

export type Category = {
  id: number;
  kind: "region" | "symptom";
  name: string;
  active: boolean;
};
export type Preferences = { goals: string[]; labels: Category[] };
// "daily" rates the day as a whole. The others are optional detail around training.
// Only older entries use morning, during and delayed.
export const moments = {
  daily: "Day",
  morning: "Morning",
  before: "Before training",
  during: "During training",
  after: "After training",
  delayed: "Later",
};
export type Moment = keyof typeof moments;
export type Observation = {
  id?: number;
  region: number;
  symptom: number;
  level: number | null;
  notes: string;
  phase: Moment;
};
export type Reading = Omit<Observation, "notes" | "level" | "id"> & {
  id: number;
  level: number;
  observed_day: string;
};
export type Ratings = { wellbeing: number | null; fatigue: number | null };
export type CheckIn = Ratings & { notes: string; observations: Observation[] };
export type Complaint = Pick<Observation, "region" | "symptom">;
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
// Ratings 1–2, 3–4, 5–6 and 7–10 each get one shade. Zero stays neutral.
export const painStep = (level: number) => Math.min(4, Math.ceil(level / 2));
export const pair = (o: Complaint) => "symptom-" + o.region + "-" + o.symptom;

export function selectedComplaint(
  defaults?: { complaints: Record<string, string>; complaint: string | null },
  requested?: string,
) {
  return requested && defaults && Object.hasOwn(defaults.complaints, requested)
    ? requested
    : defaults?.complaint;
}

// The complaint that stands highest now, by its latest day rating within two weeks.
// Equal ratings go to the more recent one. Older ratings only count without any.
export function leadingComplaint(readings: Reading[], end: string) {
  const latest = new Map<string, { day: string; level: number }>();
  const groups = dayRatings(readings)
    .filter((group) => group[0].observed_day <= end)
    .sort((a, b) => b[0].observed_day.localeCompare(a[0].observed_day));
  for (const group of groups) {
    const key = pair(group[0]);
    if (!latest.has(key))
      latest.set(key, { day: group[0].observed_day, level: dayLevel(group)! });
  }
  const since = plus(end, -13);
  const rated = [...latest].sort(
    ([, a], [, b]) =>
      Number(b.day >= since) - Number(a.day >= since) ||
      b.level - a.level ||
      b.day.localeCompare(a.day),
  );
  return rated[0]?.[0];
}

export type Rating = { phase: Moment; level: number | null };
const highest = (items: Rating[]) =>
  items.reduce<number | null>(
    (peak, o) => (o.level === null ? peak : Math.max(peak ?? o.level, o.level)),
    null,
  );
// Ratings around training only stand in when the day itself was not rated.
// The database view symptom_days follows the same rule.
export const dayLevel = (items: Rating[]) =>
  highest(items.filter((o) => o.phase === "daily")) ?? highest(items);

const order = Object.keys(moments);
// "before 2 → after 6". The arrow needs exactly one rating before and one after.
export function aroundTraining(
  items: Rating[],
  names: Partial<Record<Moment, string>> = {},
) {
  const rated = items
    .filter((o) => o.phase !== "daily" && o.level !== null)
    .sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase));
  const name = (phase: Moment) =>
    names[phase] ?? moments[phase].toLowerCase().replace(" training", "");
  return rated
    .map((o) => name(o.phase) + " " + o.level)
    .join(rated.map((o) => o.phase).join() === "before,after" ? " → " : " · ");
}
// One group per day and complaint, in the order given.
export function dayRatings(readings: Reading[]) {
  const groups = new Map<string, Reading[]>();
  for (const o of readings) {
    const key = o.observed_day + pair(o);
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return [...groups.values()];
}
export function byComplaint<T extends Complaint>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const o of items) {
    const key = pair(o);
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  return [...groups.values()];
}

// "5 · Hard to ignore (before 2 → after 6)"
export function ratingText(items: Rating[]) {
  const level = dayLevel(items),
    around = aroundTraining(items);
  return (
    (level === null ? "Not rated" : levelLabel(level)) +
    (around && " (" + around + ")")
  );
}

// Give every usual or already rated complaint a blank row for the day. Usual ones
// come first in a fixed order, and no earlier score is filled in.
export function withDayRows(
  items: Observation[],
  usual: Complaint[],
): Observation[] {
  const groups = new Map(
    [...usual, ...items].map((o) => [pair(o), [] as Observation[]]),
  );
  for (const o of items) groups.get(pair(o))!.push(o);
  return [...groups].flatMap(([key, rows]) => {
    if (rows.some((o) => o.phase === "daily")) return rows;
    const { region, symptom } = [...usual, ...items].find(
      (o) => pair(o) === key,
    )!;
    return [
      ...rows,
      { region, symptom, level: null, notes: "", phase: "daily" as const },
    ];
  });
}
// Unrated rows are not saved. A saved rating is only deleted when it was cleared
// or taken out here, so list those by ID.
export function symptomChanges(items: Observation[], saved: Observation[]) {
  const observations = items.filter((o) => o.level !== null);
  const kept = new Set(observations.map((o) => o.id));
  return {
    observations,
    removed: saved.flatMap((o) => (o.id && !kept.has(o.id) ? [o.id] : [])),
  };
}
export function pairName(o: Reading, labels: Category[]) {
  const name = (id: number) => labels.find((l) => l.id === id)?.name;
  return name(o.region) + " · " + name(o.symptom);
}

export const trainingKeys = ["duration", "load", "garminLoad"];
export const recoveryNames: Record<string, string> = {
  sleep: "Sleep duration",
  score: "Sleep quality · Garmin score",
  hrv: "Overnight HRV · ms",
  resting: "Resting HR · bpm",
  battery: "Body Battery · Garmin estimate",
  weight: "Bodyweight · kg",
  wellbeing: "Physical wellbeing · 1–5",
  fatigue: "Fatigue · 1–5",
  duration: "Training time",
  load: "HR zone load · calculated · AU",
  garminLoad: "Garmin load · estimated",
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
  for (const group of dayRatings(history.observations))
    row(group[0].observed_day)[pair(group[0])] = dayLevel(group);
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
