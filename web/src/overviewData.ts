import { duration, label } from "./model.ts";
import type { Change, Highlight, Period, Priority } from "./progress";

// The response of GET /api/overview. Everything the first screen needs, computed once
// on the server so its numbers match Timeline, Training review and the sport pages.
export type Reading = {
  value: number;
  day: string;
  // Mean of the 14 dates before the reading. Null below seven readings.
  usual: number | null;
  usualDays: number;
};
export type SymptomStatus = {
  key: string;
  name: string;
  day: string;
  level: number;
  // The 14 dates through today, oldest first. An unrated date is null, never zero.
  history: { day: string; level: number | null }[];
};
export type SportTime = {
  sport: string;
  previous: number | null;
  current: number | null;
  delta: number | null;
};
export type Moment = {
  title: string;
  text: string;
  day: string;
  end: string;
  link: string;
  sport: string;
};
export type SportStatus = {
  sport: string;
  // Sessions in the 12 completed weeks. The last recorded date has no such limit.
  sessions: number;
  last: string | null;
  highlight: Highlight | null;
  // All-time longest continuous freestyle set, swimming only.
  longest?: { value: number; day: string; id: string } | null;
};
export type OverviewData = {
  // Last completed local day. Every comparison below ends here.
  asOf: string;
  priorities: Priority[];
  // 14 completed days against the 14 before.
  training: {
    previous: Period;
    current: Period;
    change: Change;
    sports: SportTime[];
    // Sports behind most of a change in total time, largest first.
    drivers: string[];
  };
  recovery: {
    readings: Record<"sleep" | "hrv" | "resting", Reading | null>;
    checkIn: { today: boolean; latest: string | null; streak: number };
    symptoms: SymptomStatus[];
  };
  // At most two Timeline events. Empty when nothing qualifies.
  changes: Moment[];
  performance: SportStatus[];
};

const list = (names: string[]) =>
  new Intl.ListFormat("en-GB")
    .format(names)
    .replace(/^./, (c) => c.toUpperCase());

// One sentence on what changed. It names the sports behind a change, never a cause.
export function trainingSummary({
  previous,
  current,
  change,
  drivers,
}: OverviewData["training"]) {
  if (change.delta == null || current.time == null)
    return previous.sessions + current.sessions
      ? "Some days or durations are missing, so the last 14 days cannot be compared with the 14 before."
      : "No training recorded in the last 28 days.";
  if (!current.time && !previous.time)
    return "No training recorded in the last 28 days.";
  const total = duration(current.time) + " of training in the last 14 days";
  const size = Math.abs(change.delta);
  if (size < 60) return total + ", the same as in the 14 before.";
  return (
    total +
    ", " +
    duration(size) +
    (change.delta > 0 ? " more" : " less") +
    " than in the 14 before." +
    (drivers.length
      ? " " +
        list(drivers.map((s) => label(s).toLowerCase())) +
        (drivers.length === 1 ? " accounts" : " account") +
        " for most of the change."
      : "")
  );
}

// Count rated dates across all symptoms. An unrated date says nothing.
export function ratedDays(symptoms: SymptomStatus[]) {
  return new Set(
    symptoms.flatMap((s) =>
      s.history.filter((d) => d.level != null).map((d) => d.day),
    ),
  ).size;
}

export function symptomSummary(symptoms: SymptomStatus[]) {
  const n = ratedDays(symptoms);
  if (!n) return "No symptom ratings in the last 14 days.";
  return (
    `Symptoms rated on ${n} of the last 14 days.` +
    (n < 14 ? " That is too little history to show a trend." : "")
  );
}
