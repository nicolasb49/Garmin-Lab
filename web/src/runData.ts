import { clock, dateText, today, type Activity } from "./model.ts";
import type { Highlight } from "./progress";

// GET /api/progress/running. Every steady outdoor run at one common heart rate.
// The server decides the status, this file only words it.
export type LevelSummary = {
  bpm: number;
  // Within the weeks since a break. Null without one.
  since: "improving" | "steady" | "lower" | "open" | null;
  // The comparison is with the weeks before the break in `pause`.
  back: boolean;
  pause: { last: string; day: string; gap: number } | null;
  // Later on, the level to return to. Null right after a break or without one.
  beforeBreak: { value: number; days: number } | null;
  // Usual heart rates before and after, only when they differ too much for a verdict.
  apart: [number, number] | null;
};
export type LevelRun = {
  id: string;
  start: string;
  day: string;
  // Pace at the common heart rate, then the recorded pace and heart rate behind it.
  value: number;
  pace: number;
  hr: number;
  minutes: number;
};
export type RunningLevel = LevelSummary & {
  status: "improving" | "steady" | "lower" | "rebuilding" | "open";
  highlight: Highlight;
  // The earlier and the recent weeks. No range with fewer than three days.
  windows: { from: string; to: string; range: [number, number] | null }[];
  runs: LevelRun[];
};

export function levelTitle({
  status,
  highlight: h,
  back,
}: Pick<RunningLevel, "highlight" | "back"> & { status: string }) {
  if (h.delta == null) return "Too few comparable runs for a verdict yet";
  const gap = "About " + Math.round(Math.abs(h.delta)) + " s/km ";
  const before = back ? "before the break" : "in the six weeks before";
  if (status === "steady") {
    if (!back) return "No clear change in the last twelve weeks";
    // Uneven earlier runs can hide a larger gap, which is not the same as being back.
    return Math.abs(h.percent ?? 0) < 3
      ? "Back at about the level from before the break"
      : "No clear difference from before the break";
  }
  return gap + (h.delta < 0 ? "faster" : "slower") + " than " + before;
}

const counted = (n: number) => n + (n === 1 ? " running day" : " running days");
// What the runs since a break say on their own, or how far the old level still is.
export function levelNote(
  level: LevelSummary & Pick<RunningLevel, "highlight">,
) {
  const { back, since, pause, beforeBreak, apart, highlight: h } = level;
  if (apart)
    return `Earlier runs were at about ${apart[0]} bpm, recent ones at ${apart[1]} bpm. That is too far apart to compare.`;
  if (!pause) return "";
  if (!back)
    return beforeBreak
      ? `Before the break in ${dateText(pause.last, { month: "long" })} it was ${clock(beforeBreak.value)} /km.`
      : "";
  const day = dateText(pause.day);
  if (h.delta == null)
    return h.after
      ? `${counted(h.after)} to compare since ${day}, a verdict needs ${h.window}.`
      : `A verdict needs ${h.window} running days to compare.`;
  if (since === "improving") return `Getting faster since ${day}.`;
  if (since === "lower") return `The latest runs were slower again.`;
  return since === "steady"
    ? `No clear change over ${counted(h.after)} since ${day}.`
    : `${counted(h.after)} since ${day}.`;
}

const stamp = (start: string) => Date.parse(start.slice(0, 10) + "T00:00:00Z");

// Newest first through today, with the calendar days since the run before. That
// run can be earlier than the selected period.
export function runHistory(activities: Activity[], from: string, to = today()) {
  const runs = activities
    .filter((a) => a.sport === "running" && a.start.slice(0, 10) <= to)
    .sort((a, b) => b.start.localeCompare(a.start));
  return runs
    .map((run, i) => ({
      run,
      gap: runs[i + 1]
        ? (stamp(run.start) - stamp(runs[i + 1].start)) / 86400000
        : null,
    }))
    .filter(({ run }) => run.start >= from);
}

// The days in between, counted like the break in Return to running.
export function spacing(gap: number | null) {
  if (gap == null) return "First recorded run";
  if (gap === 0) return "Same day again";
  if (gap === 1) return "Back to back";
  return gap === 2 ? "1 run-free day" : gap - 1 + " run-free days";
}
