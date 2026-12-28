import { dateText, duration, label } from "./model.ts";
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
type Window = { from: string; to: string; value: number; days: number };
// The latest return to a sport after at least 14 days without a recorded session.
// All values use one matched benchmark. Null windows mean too few matching days.
export type SportReturn = {
  sport: string;
  // Last session before the break and first one after it.
  last: string;
  day: string;
  gap: number;
  link: string;
  metric: string | null;
  event: string | null;
  condition: string | null;
  unit: string | null;
  before: Window | null;
  first: Window | null;
  // The latest weeks, once they no longer overlap the first ones.
  recent: Window | null;
};

// Recorded measurements that relate to a goal. None of them scores the goal.
export type SymptomEvidence = {
  kind: "symptoms";
  // Dates with a rating in the 14 days through today.
  ratedDays: number;
  // Latest runs and football sessions, newest first, at most three. Levels are the
  // highest rating on that date and the next one. Null means unrated or still to come.
  exposures: {
    id: string;
    day: string;
    sport: string;
    distance: number | null;
    duration: number | null;
    sameDay: number | null;
    nextDay: number | null;
  }[];
};
export type RecoveryEvidence = {
  kind: "recovery";
  // Recent against earlier six weeks, as in Training review.
  readings: Record<"sleep" | "hrv" | "resting", Change & { pairs: number }>;
};
export type SportEvidence = {
  kind: "sport";
  sport: string;
  // Sessions in the 12 completed weeks. The last recorded date has no such limit.
  sessions: number;
  last: string | null;
  highlight: Highlight | null;
  return: SportReturn | null;
  // Strength only: the exercise chosen in Settings, or null for the best covered one.
  exercise?: string | null;
  // Swimming only. The all-time longest continuous freestyle set and the optional target.
  longest?: { value: number; day: string; id: string } | null;
  target?: number | null;
};
export type FootballEvidence = {
  kind: "football";
  sessions: number;
  last: string | null;
};
export type Evidence =
  SymptomEvidence | RecoveryEvidence | SportEvidence | FootballEvidence;
export type GoalProgress = {
  // Goals sharing one analysis area appear together, in priority order. Empty for
  // recorded sports without a goal, which come last.
  goals: string[];
  area: string;
  // Empty for a goal without a linked measurement.
  evidence: Evidence[];
};
// Optional settings stored with the priorities.
export type GoalMeasures = {
  // Continuous freestyle target in metres. Null for none.
  swimDistance: number | null;
  // Exercise name to follow in Strength. Null picks the best covered one.
  strengthExercise: string | null;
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
  progress: GoalProgress[];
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

export function footballSummary({
  sessions,
  last,
}: Pick<FootballEvidence, "sessions" | "last">) {
  if (!last) return "No football sessions recorded.";
  return (
    (sessions
      ? sessions + " football " + (sessions === 1 ? "session" : "sessions")
      : "No football sessions") +
    " in the last 12 weeks · last on " +
    dateText(last, { dateStyle: "medium" })
  );
}

// An unrated date is not a zero, and tomorrow has not happened yet.
export function ratingLabel(level: number | null, pending = false) {
  if (level != null) return level + "/10";
  return pending ? "Still to come" : "Not rated";
}

// The first measurement linked to the top priority that has something to say.
export function leadEvidence(progress: GoalProgress[]) {
  const evidence = progress[0]?.goals.length ? progress[0].evidence : [];
  return (
    evidence.find((e) => e.kind !== "sport" || e.highlight?.delta != null) ??
    evidence[0]
  );
}
