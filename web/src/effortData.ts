import { clock, dateText, num } from "./model.ts";
import type { Highlight } from "./progress";

// GET /api/progress/effort. Pace or power at the same heart rate.
// The server decides the status, this file only words it.
export type EffortSport = "running" | "cycling" | "swimming";
export type Effort = {
  sport: EffortSport;
  bpm: number;
  // Swims only, which are compared as recorded: beats either side of the usual one.
  reach: number | null;
  // The one kind of session that counts.
  match: { indoor?: boolean; distance?: number; pool?: number };
  status: "improving" | "steady" | "lower" | "rebuilding" | "open";
  // Within the weeks since a break. Null without one.
  since: "improving" | "steady" | "lower" | "open" | null;
  // The comparison is with the weeks before the break in `pause`.
  back: boolean;
  // Without a day, the break still lasts.
  pause: { last: string; day: string | null; gap: number } | null;
  // Later on, the level to return to. Null right after a break or without one.
  beforeBreak: { value: number; days: number } | null;
  // Usual heart rates before and after, only when they differ too much for a verdict.
  apart: [number, number] | null;
  highlight: Highlight;
};
export type EffortSession = {
  id: string;
  start: string;
  day: string;
  // At the common heart rate, then what was recorded and the heart rate behind it.
  value: number;
  recorded: number;
  hr: number;
  // Steady blocks of five minutes, or sets of a swim.
  count: number;
};
export type EffortHistory = Effort & {
  // The earlier and the recent weeks. No range with too few days.
  windows: { from: string; to: string; range: [number, number] | null }[];
  sessions: EffortSession[];
};

const words = {
  running: { one: "run", many: "runs", day: "running day", unit: " s/km" },
  cycling: { one: "ride", many: "rides", day: "riding day", unit: " W" },
  swimming: {
    one: "swim",
    many: "swims",
    day: "swimming day",
    unit: " s/100 m",
  },
};
export const sessionWords = (sport: EffortSport) => words[sport];
export const measured = (sport: EffortSport) =>
  sport === "cycling" ? "Power" : "Pace";

export const effortValue = (v: number, sport: EffortSport, bare = false) =>
  sport === "cycling"
    ? num(v, bare ? "" : " W")
    : clock(v) + (bare ? "" : sport === "running" ? " /km" : " /100 m");

// One heart rate after a conversion, a range for sets compared as recorded.
export const heartRate = ({ bpm, reach }: Pick<Effort, "bpm" | "reach">) =>
  (reach ? `${bpm - reach}–${bpm + reach}` : bpm) + " bpm";

export function effortTitle({
  sport,
  status,
  back,
  pause,
  highlight: h,
}: Pick<Effort, "sport" | "back" | "pause" | "highlight"> & {
  status: string;
}) {
  const { many, unit } = words[sport];
  if (pause && !pause.day) return `No ${many} since ${dateText(pause.last)}`;
  if (h.delta == null) return `Too few comparable ${many} for a verdict yet`;
  if (status === "steady") {
    if (!back) return "No clear change in the last twelve weeks";
    // Uneven earlier days can hide a larger gap, which is not the same as being back.
    return Math.abs(h.percent ?? 0) < 3
      ? "Back at about the level from before the break"
      : "No clear difference from before the break";
  }
  const [less, more] =
    sport === "cycling" ? ["less", "more"] : ["faster", "slower"];
  return (
    // Swims are compared as recorded, the others are converted.
    (sport === "swimming" ? "" : "About ") +
    Math.round(Math.abs(h.delta)) +
    `${unit} ${h.delta < 0 ? less : more} than ` +
    (back ? "before the break" : "in the six weeks before")
  );
}

const counted = (n: number, day: string) => `${n} ${day}${n === 1 ? "" : "s"}`;
// What the days since a break say on their own, or how far the old level still is.
export function effortNote(level: Omit<Effort, "status">) {
  const { sport, back, since, pause, beforeBreak, apart, reach } = level;
  const h = level.highlight;
  const { many, day } = words[sport];
  if (apart)
    return `Earlier ${many} were at about ${apart[0]} bpm, recent ones at ${apart[1]} bpm. That is too far apart to compare.`;
  if (pause && !pause.day)
    return `New ${many} will be compared with the weeks before.`;
  if (!back) {
    if (h.delta == null)
      return `${h.before} earlier and ${counted(h.after, "recent " + day)} to compare${reach ? " at " + heartRate(level) : ""}, a verdict needs ${h.window} each.`;
    return pause && beforeBreak
      ? `Before the break in ${dateText(pause.last, { month: "long" })} it was ${effortValue(beforeBreak.value, sport)}.`
      : "";
  }
  const from = dateText(pause!.day!);
  if (h.delta == null)
    return `${counted(h.before, day)} before the break and ${h.after} since ${from} to compare${reach ? " at " + heartRate(level) : ""}, a verdict needs ${h.window} each.`;
  if (since === "improving")
    return `Getting ${sport === "cycling" ? "stronger" : "faster"} since ${from}.`;
  if (since === "lower")
    return `The latest ${many} were ${sport === "cycling" ? "lower" : "slower"} again.`;
  return since === "steady"
    ? `No clear change over ${counted(h.after, day)} since ${from}.`
    : `${counted(h.after, day)} since ${from}.`;
}

// Below the swimming benchmark on Overview: was the faster swim simply a harder one?
export function sameEffortLine({ status, sport, highlight: h }: Effort) {
  if (h.delta == null) return "";
  if (status === "steady") return "No clear change at the same heart rate";
  return `At the same heart rate ${effortValue(h.previous!, sport, true)} → ${effortValue(h.current!, sport)}`;
}
