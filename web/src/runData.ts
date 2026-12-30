import { today, type Activity } from "./model.ts";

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
