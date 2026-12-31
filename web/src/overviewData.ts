import { type Day, dateText, label, plus, today } from "./model.ts";
import { fatigue, wellbeing } from "./monitoring.ts";
import type { Highlight } from "./progress";
import type { Effort } from "./effortData";

// The response of GET /api/overview. The server applies every rule behind a verdict.
export type NightlyKey = "sleep" | "hrv" | "resting";
export type Nightly = {
  // Latest reading, then the means of seven nights and the 28 before them.
  day: string | null;
  value: number | null;
  recent: number | null;
  usual: number | null;
  status: "usual" | "outside" | "open";
};
// The latest self-rating from today or yesterday. Poor names what the server flagged.
export type Feeling = {
  day: string;
  wellbeing: number | null;
  fatigue: number | null;
  poor: ("wellbeing" | "fatigue")[];
};
export type NightSign = {
  key: "respiration" | "awake" | "sleepStress" | "hrv" | "resting";
  value: number;
  usual: number;
};
export type RecoveryRow = {
  kind: "recovery";
  // Mixed means a usual week next to an unusual last night or a poor self-rating.
  status: "usual" | "mixed" | "changed" | "watch" | "open";
  readings: Record<NightlyKey, Nightly>;
  // Set only when at least two measures of last night stood out.
  night: NightSign[] | null;
  feeling: Feeling | null;
};
export type SymptomRow = {
  kind: "symptom";
  status: "watch" | "better" | "low" | "clear" | "open";
  // Region and symptom ID, as in /api/complaints.
  key: string;
  name: string;
  day: string;
  level: number;
  // Median of three days against the seven before. Null with too few ratings.
  change: number | null;
  // The 14 dates through today, oldest first. An unrated date is null, never zero.
  history: { day: string; level: number | null }[];
};
// Stands in when no complaint has a rating in the last seven days.
export type UnratedRow = { kind: "symptoms"; status: "none" };
export type SportRow = {
  kind: "sport";
  sport: string;
  status:
    | "improving"
    | "steady"
    | "lower"
    | "returning"
    // Still below the level from before a break, at the same heart rate.
    | "rebuilding"
    | "open"
    | "paused"
    | "none"
    // Football only, which has no recorded measure of performance.
    | "active";
  // Sessions in the 12 completed weeks. The last recorded date has no such limit.
  sessions: number;
  last: string | null;
  highlight?: Highlight | null;
  return?: SportReturn | null;
  // Running and cycling, in place of the return. Missing without a steady session.
  level?: Omit<Effort, "status" | "highlight">;
  // Swimming only, once it has a verdict. It then decides the status.
  effort?: Effort;
  // Strength only: the exercise chosen in Settings, or null for the best covered one.
  exercise?: string | null;
  // Swimming only. The all-time longest continuous freestyle set and the optional target.
  longest?: { value: number; day: string; id: string } | null;
  target?: number | null;
};
export type StatusRow = RecoveryRow | SymptomRow | UnratedRow | SportRow;
// How a complaint moved from the day before to the day after one kind of training.
export type Reaction = {
  days: number;
  worse: number;
  same: number;
  better: number;
  // Days that had another kind of training as well.
  shared: number;
};
export type TrainingBoard = {
  // The 14 dates through today, oldest first.
  days: string[];
  // First training day that counts below. All rows are about this one complaint.
  since: string;
  complaint: { key: string; name: string } | null;
  rows: {
    // A sport, a part of the body for strength, or "rest".
    kind: string;
    // Per date. Null means none, zero a session without a recorded time.
    seconds: (number | null)[];
    after: Reaction | null;
  }[];
};
export type OverviewData = {
  // Last completed local day.
  asOf: string;
  focus: string | null;
  checkedIn: boolean;
  training: TrainingBoard;
  // In priority order. Recorded areas without a goal come last.
  rows: StatusRow[];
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

// Optional settings stored with the priorities.
export type GoalMeasures = {
  // Continuous freestyle target in metres. Null for none.
  swimDistance: number | null;
  // Exercise name to follow in Strength. Null picks the best covered one.
  strengthExercise: string | null;
};

const names = {
  usual: "Usual range",
  mixed: "Mixed signals",
  changed: "One change",
  watch: "Keep an eye on",
  open: "Too early",
  better: "Better",
  low: "Low",
  clear: "Clear",
  improving: "Improving",
  steady: "Steady",
  lower: "Lower",
  returning: "Back in training",
  rebuilding: "Rebuilding",
  paused: "Paused",
  active: "Active",
};
export function verdict(row: StatusRow) {
  if (row.status === "none")
    return row.kind === "symptoms" ? "Not rated" : "No sessions";
  if (row.status === "lower" && slower(row)) return "Slower";
  return names[row.status];
}
const slower = (row: SportRow) =>
  ["pace", "swim"].includes(row.highlight?.unit ?? "");

// Adverse direction only. A better night never needs a mention.
export const shifts: Record<NightlyKey, string> = {
  sleep: "shorter sleep",
  hrv: "lower HRV",
  resting: "a higher resting HR",
};

// "high fatigue" or "poor wellbeing", in the words of the check-in.
export const felt = (f: Feeling, key: "wellbeing" | "fatigue") =>
  f[key] == null
    ? ""
    : (key === "fatigue" ? fatigue : wellbeing)[f[key] - 1].toLowerCase() +
      " " +
      key;

// "Lower back · Pain" reads as "lower back pain". An abbreviation keeps its case.
export const complaint = (name: string) =>
  name
    .split(" · ")
    .map((part) => part.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase()))
    .join(" ");

const kinds: Record<string, string> = {
  lower: "Lower body",
  upper: "Upper body",
  mixed: "Full body",
  rest: "Rest days",
};
export const kindName = (kind: string) => kinds[kind] ?? label(kind);
export const kindSport = (kind: string) =>
  ["lower", "upper", "mixed"].includes(kind) ? "strength" : kind;

// More than one day, and worse on most of them.
export const oftenWorse = (r: Reaction) => r.days > 1 && r.worse * 2 > r.days;

const list = (items: string[]) => new Intl.ListFormat("en-GB").format(items);
const sentence = (text: string) =>
  text.replace(/^./, (c) => c.toUpperCase()) + ".";

// Sports without anything to act on or judge share one line below the others.
export const quiet = (row: SportRow) =>
  row.status === "paused" || row.status === "none";

// The 28 usual nights and the seven recent ones behind a reading, oldest first.
// Today counts once it is recorded, as on the server.
export function nights(days: Day[], key: NightlyKey, now = today()) {
  const values = new Map(days.map((d) => [d.day, d[key] ?? null]));
  const end = values.get(now) != null ? now : plus(now, -1);
  return Array.from({ length: 35 }, (_, i) => {
    const day = plus(end, i - 34);
    return { day, value: values.get(day) ?? null };
  });
}

// Name what goes well, then every exception, then every gap. Never an overall verdict.
// Being slower right after a break is expected, so it joins the quieter second line.
export function headline(rows: StatusRow[]) {
  const good: string[] = [],
    watch: string[] = [],
    gaps: string[] = [];
  const sports = (status: string) =>
    rows.flatMap((r) =>
      r.kind === "sport" && r.status === status
        ? [label(r.sport).toLowerCase()]
        : [],
    );
  const back = sports("rebuilding");
  for (const status of ["improving", "steady"]) {
    const found = sports(status);
    if (found.length)
      good.push(list(found) + (found.length > 1 ? " are " : " is ") + status);
  }
  for (const row of rows) {
    if (row.kind === "symptom") {
      const name = complaint(row.name);
      if (row.status === "better") good.push(name + " is easing");
      if (row.status === "watch") watch.push(name);
      if (row.status === "open") gaps.push(name);
    } else if (row.kind === "symptoms") gaps.push("symptoms");
    else if (row.kind === "recovery") {
      const nights = Object.values(row.readings).map((r) => r.status);
      if (!nights.includes("outside")) {
        if (nights.includes("open")) gaps.push("overnight readings");
        else if (!row.night)
          good.push("overnight readings are in their usual range");
      }
      if (row.night) watch.push("an unusual last night");
      for (const key of row.feeling?.poor ?? [])
        watch.push(felt(row.feeling!, key));
      for (const key of Object.keys(shifts) as NightlyKey[])
        if (row.readings[key].status === "outside") watch.push(shifts[key]);
    } else if (row.status === "lower")
      watch.push(
        (slower(row) ? "slower " : "lower values in ") +
          label(row.sport).toLowerCase(),
      );
    else if (["open", "returning"].includes(row.status))
      gaps.push(label(row.sport).toLowerCase());
  }
  return {
    title:
      [
        good.length && sentence(list(good)),
        watch.length && sentence("keep an eye on " + list(watch)),
      ]
        .filter(Boolean)
        .join(" ") || "Not enough recent data for a verdict yet.",
    gaps: [
      back.length &&
        sentence(
          list(back) +
            (back.length > 1
              ? " are not back at their"
              : " is not back at its") +
            " level from before the break",
        ),
      gaps.length && sentence("no verdict yet for " + list(gaps)),
    ]
      .filter(Boolean)
      .join(" "),
  };
}

export function symptomTrend({ change }: Pick<SymptomRow, "change">) {
  if (change == null) return "Too few ratings for a trend";
  if (Math.abs(change) < 1) return "Similar to the week before";
  return (change > 0 ? "Higher" : "Lower") + " than the week before";
}

export function quietText(row: SportRow) {
  return (
    label(row.sport) +
    (row.last
      ? ", last on " + dateText(row.last, { dateStyle: "medium" })
      : ", no sessions recorded")
  );
}

// An unrated date is not a zero, and tomorrow has not happened yet.
export function ratingLabel(level: number | null, pending = false) {
  if (level != null) return level + "/10";
  return pending ? "Not yet" : "Not rated";
}
