export type Profile = {
  name: string;
  focus: string;
  ftp: number | null;
  css: number | null;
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
  ftpPct?: number;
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
  edit: (plan: Plan) => void;
  open: (activities: Activity[]) => void;
  go: (page: string) => void;
};
export type View = Log & Actions;
export const sports = ["swimming", "cycling", "running", "strength"];
export const colors: Record<string, string> = {
  swimming: "#60c6ff",
  cycling: "#c5ef66",
  running: "#ff9166",
  strength: "#b39af8",
  other: "#8d9ba4",
  triathlon: "#f3d16b",
};
export const color = (key: string) => colors[key] ?? colors.other;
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
