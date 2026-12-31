import type { EditorRequest, Lift } from "./strength";
export type SwimChoice = {
  id: string;
  day: string;
  set: number;
  offset: number;
  distance: 200 | 400;
  seconds: number;
  pool: number;
};
export type CSSReference = {
  source: "tested" | "estimated" | "manual" | "insufficient";
  pace: number | null;
  quality: string;
  day: string;
  calculatedAt: string;
  efforts: SwimChoice[];
  expires?: string;
};
export type Profile = {
  ftp: number | null;
  ftpHistory: Record<string, number>;
  cyclingFtp: {
    windowDays: number;
    ftpEstimate?: number;
    ftpSourceId?: string;
  };
  css: number | null;
  cssReference: CSSReference;
  cssHistory: CSSReference[];
  zones: number[];
};
export type Step = {
  label: string;
  minutes: number;
  repeat: number;
  target: string;
};
export type Kind = "race" | "workout" | "block";
export type Plan = {
  id?: number;
  day: string;
  kind: Kind;
  title: string;
  sport: string;
  notes: string;
  goal: string;
  priority: string;
  steps: Step[];
  end: string | null;
  duration?: number;
};
export type Activity = {
  id: string;
  start: string;
  sport: string;
  name: string;
  fit_status: string;
  hasJournal?: boolean;
  brickPartner?: string;
  origin: "garmin" | "enriched" | "manual";
  volume?: number | null;
  duration?: number;
  distance?: number;
  hr?: number;
  power?: number;
  cadence?: number;
  pace?: number;
  elapsedPace?: number;
  elapsedSpeed?: number;
  activeTime?: number;
  restTime?: number;
  elapsedTime?: number;
  swimSpeed?: number;
  activeLengths?: number;
  poolLength?: number;
  swimSource?: "lengths" | "moving" | "unavailable";
  lengthMismatch?: boolean;
  kph?: number;
  sets?: number;
  reps?: number;
  load?: number;
  garminLoad?: number;
  zones?: number[];
  hrSeconds?: number;
  gaps?: number;
  swolf?: number;
  ascent?: number;
  maxHr?: number;
  strokes?: number;
  cssPct?: number;
  cssReference?: number;
  ftpPct?: number;
  ftpReference?: number;
  ftpManual?: boolean;
  ftpEstimate?: number;
  ftpSourceId?: string;
  power20?: number;
  power20Offset?: number;
  noPower?: boolean;
  needsSets?: boolean;
  unnamedSets?: number;
  np?: number;
  calories?: number;
  trainingEffect?: number;
  vo2?: number;
};
export type Day = {
  day: string;
  sleep?: number;
  resting?: number;
  hrv?: number;
  battery?: number;
  stress?: number;
  steps?: number;
  score?: number;
  spo2?: number;
  weight?: number;
  hydration?: number;
  bikeVo2?: number;
  vo2?: number;
};
export type Log = {
  profile: Profile;
  plans: Plan[];
  activities: Activity[];
  days: Day[];
};
export type Status = {
  configured: boolean;
  running: boolean;
  phase: string;
  started?: string;
  finished?: string;
  success?: string;
  updated?: number;
  activities: number;
  fit: number;
  sessions: number;
  days: number;
  first?: string;
  last?: string;
  healthFirst?: string;
  healthLast?: string;
  missingDates: number;
  gaps: { from: string; to: string; missing: string[] }[];
  noHR: number;
  noSeries: number;
  coverage: {
    steps: number;
    stress: number;
    spo2: number;
    hydration: number;
    sleep: number;
    hrv: number;
    resting: number;
    battery: number;
  };
  issues: { item: string; message: string; at: string }[];
  feeds: { kind: string; windows: number; checked: string }[];
};
export type Actions = {
  logStrength: (request: EditorRequest) => void;
  edit: (plan: Plan) => void;
  open: (activities: Activity[], journal?: boolean) => void;
  go: (page: string) => void;
};
export type View = Log & Actions;
export const sports = ["swimming", "cycling", "running", "strength"];
export const sportName = (sport: string) =>
  sport === "strength" ? "Strength Training" : label(sport);
export const colors: Record<string, string> = {
  swimming: "var(--swimming)",
  cycling: "var(--cycling)",
  running: "var(--running)",
  strength: "var(--strength)",
  other: "var(--other)",
  triathlon: "var(--triathlon)",
};
export const originLabel = (activity: Pick<Activity, "origin">) =>
  activity.origin === "manual"
    ? "Manual"
    : activity.origin === "enriched"
      ? "Garmin + local sets"
      : "Garmin";
export const color = (key: string) => colors[key] ?? colors.other;
// A light wash of the same colour, for surfaces behind it.
export const tint = (key: string) =>
  `color-mix(in srgb, ${color(key)} 12%, transparent)`;

// Recorded time per sport for each date. Sessions without a duration add nothing.
export function dailyTraining(
  activities: Pick<Activity, "start" | "sport" | "duration">[],
  days: string[],
) {
  const rows = new Map(
    days.map((day) => [
      day,
      { day, total: 0, sports: {} as Record<string, number> },
    ]),
  );
  for (const a of activities) {
    const row = rows.get(a.start.slice(0, 10));
    if (!row || !a.duration) continue;
    const key = sports.includes(a.sport) ? a.sport : "other";
    row.sports[key] = (row.sports[key] ?? 0) + a.duration;
    row.total += a.duration;
  }
  return [...rows.values()];
}

const minute = 60,
  hour = 3600;
const timeSteps = [
  ...[1, 2, 5, 10, 15, 30].map((n) => n * minute),
  ...[1, 2, 4, 6, 12, 24].map((n) => n * hour),
];
// Axis marks at whole minutes or hours, from zero to just past the largest value.
export function timeTicks(values: (number | null | undefined)[]) {
  const max = Math.max(0, ...values.map((v) => v ?? 0));
  const last = timeSteps[timeSteps.length - 1];
  const step =
    timeSteps.find((s) => max <= s * 5) ?? Math.ceil(max / 5 / last) * last;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}
export const axisTime = (seconds: number) =>
  !seconds
    ? "0"
    : seconds % hour
      ? duration(seconds)
      : num(seconds / hour, "h");
export const label = (key: string) =>
  key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export function iso(d: Date) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function plus(day: string, n: number) {
  const d = new Date(day + "T12:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}
export function monday(day: string) {
  return plus(day, -((new Date(day + "T12:00").getDay() + 6) % 7));
}
export const today = () => iso(new Date());
export const dateText = (
  day: string,
  opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" },
) => new Date(day.slice(0, 10) + "T12:00").toLocaleDateString("en-GB", opts);
export const stamp = (str?: string) =>
  str
    ? new Date(str).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export const step = (): Step => ({
  label: "",
  minutes: 0,
  repeat: 1,
  target: "",
});
export const create = (kind: Kind, day = today()): Plan => ({
  kind,
  day,
  sport: kind === "workout" ? "running" : "triathlon",
  title: "",
  notes: "",
  goal: "",
  end: null,
  priority: "A",
  steps: kind === "workout" ? [step()] : [],
});
export const sum = (values: (number | undefined | null)[]) =>
  values.some((v) => v != null)
    ? values.reduce<number>((s, n) => s + (n ?? 0), 0)
    : undefined;
export const num = (v?: number | null, unit = "", digits = 0) =>
  v == null
    ? "—"
    : v.toLocaleString("en-GB", { maximumFractionDigits: digits }) + unit;
export function setText(s: Lift) {
  const load = s.bodyweight ? "BW" : s.weight ? num(s.weight, " kg", 3) : "";
  const effort =
    s.rpe != null ? "RPE " + s.rpe : s.rir != null ? s.rir + " RIR" : "";
  return [
    s.warmup ? "Warm-up" : "",
    load ? load + " × " + num(s.reps) : num(s.reps, " reps"),
    effort,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function duration(sec?: number | null) {
  if (sec == null) return "—";
  let min = Math.round(sec / 60);
  return min >= 60
    ? Math.floor(min / 60) + "h " + String(min % 60).padStart(2, "0") + "m"
    : sec < 60
      ? Math.round(sec) + "s"
      : min + "m";
}
export function clock(sec?: number | null) {
  if (sec == null) return "—";
  const t = Math.round(sec);
  return (
    (t >= 3600 ? Math.floor(t / 3600) + ":" : "") +
    String(Math.floor(t / 60) % 60).padStart(t >= 3600 ? 2 : 1, "0") +
    ":" +
    String(t % 60).padStart(2, "0")
  );
}
export const dist = (v?: number | null) =>
  v == null ? "—" : v < 1000 ? num(v, " m") : num(v / 1000, " km", 2);
export const pace = (a: Activity) =>
  a.pace
    ? clock(a.pace) + (a.sport === "swimming" ? " /100 m" : " /km")
    : a.kph
      ? num(a.kph, " km/h", 1)
      : num(a.reps, " reps");

// Match metrics.weekly across the entire range. Missing measurements are
// excluded per metric, so a session without distance can still add time.
export function sportMetrics(sport: string, rows: Activity[]) {
  const swimming = sport === "swimming";
  const time = swimming ? "activeTime" : "duration";
  function metric(name: string, value: string, count: number) {
    return {
      name,
      value,
      hint:
        count < rows.length
          ? count + " of " + rows.length + " sessions"
          : undefined,
    };
  }
  function total(
    name: string,
    field: "activeTime" | "duration" | "sets" | "reps" | "distance",
    format: (v?: number) => string,
  ) {
    const values = rows.map((a) => a[field]).filter((v) => v != null);
    return metric(name, format(sum(values)), values.length);
  }
  const elapsed = total(
    swimming ? "Active swim" : "Training time",
    time,
    duration,
  );
  const sessions = metric("Sessions", num(rows.length), rows.length);
  if (sport === "strength")
    return [
      elapsed,
      total("Active sets", "sets", num),
      total("Repetitions", "reps", num),
      sessions,
    ];

  let seconds = 0,
    metres = 0,
    pairs = 0,
    wattSeconds = 0,
    poweredSeconds = 0,
    powered = 0;
  for (const a of rows) {
    const t = a[time];
    if (a.distance != null && a.distance > 0 && t != null && t > 0) {
      metres += a.distance;
      seconds += t;
      pairs++;
    }
    if (
      sport === "cycling" &&
      a.power != null &&
      a.duration &&
      a.duration > 0
    ) {
      wattSeconds += a.power * a.duration;
      poweredSeconds += a.duration;
      powered++;
    }
  }
  const speed =
    sport === "cycling"
      ? metric(
          "Avg speed",
          seconds ? num((3.6 * metres) / seconds, " km/h", 1) : "—",
          pairs,
        )
      : metric(
          swimming ? "Active pace" : "Avg pace",
          metres
            ? clock((seconds * (swimming ? 100 : 1000)) / metres) +
                (swimming ? " /100 m" : " /km")
            : "—",
          pairs,
        );
  const output = poweredSeconds
    ? metric("Avg power", num(wattSeconds / poweredSeconds, " W"), powered)
    : sessions;
  return [elapsed, total("Distance", "distance", dist), speed, output];
}

export async function api<T>(
  url: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const res = await fetch("/api/" + url, {
    method,
    headers: { "X-Lab": "1", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(
      Array.isArray(err.detail)
        ? err.detail.map((v: { msg: string }) => v.msg).join(" · ")
        : (err.detail ?? "Request failed"),
    );
  }
  return res.json();
}
