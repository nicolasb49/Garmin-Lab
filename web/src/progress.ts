import type { Activity, Day } from "./model";

export type Change = {
  current: number | null;
  previous: number | null;
  delta: number | null;
  percent: number | null;
};
export type Period = {
  from: string;
  to: string;
  observed: number;
  untimed: number;
  time: number | null;
  trainingDays: number;
  sessions: number;
  sports: Record<string, number>;
};
export type Observation = {
  day: string;
  value: number;
  rolling: number | null;
  ids: string[];
};
export type Highlight = Change & {
  category: "performance" | "efficiency" | "endurance" | "volume";
  status: "insufficient" | "unchanged" | "increased" | "decreased";
  direction: "better" | "worse" | "steady" | "neutral" | "unknown";
  metric: string;
  event: string;
  condition: string;
  unit: string;
  before: number;
  after: number;
  window: number;
};
export type Benchmark = Highlight & {
  paceRange?: [number, number];
  earlierRange?: [number, number];
  recentRange?: [number, number];
  series: Observation[];
};
export type Priority = { goal: string; area: string };
export type Progress = {
  breaks: { from: string; to: string }[];
  priorities: Priority[];
  tracking?: {
    ratedDays: number;
    zeroDays: number;
    rehab: number;
    checkIns: number;
  };
  previous: Period;
  current: Period;
  changes: Record<string, Change>;
  weeks: Period[];
  recovery: Record<string, Change & { pairs: number }>;
  sports: Record<string, Benchmark[]>;
  highlights: Record<string, Highlight | null>;
  records: Record<
    string,
    Record<string, { day: string; id: string; value: number; reps: number }>
  >;
};
export type PeriodComparison = Pick<
  Progress,
  "previous" | "current" | "recovery" | "changes" | "sports"
>;

export type BenchmarkRecord = Pick<
  Benchmark,
  "metric" | "event" | "condition" | "unit"
> & { day: string; value: number; id: string };
export function benchmarkKey(b: Highlight | BenchmarkRecord) {
  return JSON.stringify([b.metric, b.event, b.condition, b.unit]);
}

export function timelineLink(sport = "", item?: Benchmark) {
  return (
    "#timeline" +
    (sport ? "/" + sport : "") +
    (item ? "?group=" + encodeURIComponent(benchmarkKey(item)) : "")
  );
}

// Each plotted point is a daily median. A record is an individual effort,
// which can differ even on the same day.
export function bestDay(b: Benchmark) {
  if (b.series.length < 2 || b.unit === "swim" || workload(b.metric)) return;
  const best = b.series.reduce((a, p) =>
    (paceUnit(b.unit) ? p.value < a.value : p.value > a.value) ? p : a,
  );
  return b.series.some((p) => p.value !== best.value) ? best : undefined;
}

// Compare the recent median with the earlier middle half, never with a
// baseline which already includes those same sessions.
export function relativeToEarlier(b: Benchmark) {
  if (!b.earlierRange || b.delta == null || b.current == null) return;
  const [low, high] = b.earlierRange;
  if (b.current >= low && b.current <= high) return "inside";
  if (paceUnit(b.unit)) return b.current < low ? "faster" : "slower";
  return b.current < low ? "below" : "above";
}

export const defaultWeeks = 12;
export const ranges = [
  ["4", "4 weeks"],
  ["12", "12 weeks"],
  ["26", "6 months"],
  ["52", "1 year"],
  ["104", "2 years"],
] as const;
export type RangeProps = { weeks: string; change: (weeks: string) => void };

export const paceUnit = (unit: string) => unit === "pace" || unit === "swim";
export const workload = (metric: string) =>
  ["endurance", "sets", "reps", "volume"].includes(metric);
export function direction(b: Benchmark) {
  if (b.percent == null) return "unknown";
  if (b.unit === "swim" || workload(b.metric)) return "neutral";
  return b.direction;
}

export function metricName(sport: string, metric: string) {
  if (metric === "efficiency")
    return sport === "swimming"
      ? "Pace at similar stroke counts"
      : sport === "cycling"
        ? "Power at similar HR"
        : "Pace at similar HR";
  if (metric === "pace")
    return sport === "running" ? "Best continuous pace" : "Pool pace";
  if (metric === "endurance")
    return sport === "swimming"
      ? "Longest freestyle set"
      : sport === "cycling"
        ? "Longest ride"
        : "Longest run";
  return (
    {
      power: "Sustained power",
      load: "Weight at fixed reps",
      estimated: "Estimated 1RM",
      bodyweight: "Bodyweight reps per set",
      reps: "Total reps",
      sets: "Working sets",
      volume: "External volume",
    } as Record<string, string>
  )[metric];
}

// Similar stroke counts do not establish equal effort or equipment in the pool.
// Never select a series because it has the biggest improvement.
export function primary(groups: Benchmark[], highlight?: Highlight | null) {
  if (highlight !== undefined)
    return highlight
      ? groups.find((g) => benchmarkKey(g) === benchmarkKey(highlight))
      : undefined;
  const performance = groups.filter((g) => !workload(g.metric));
  const pick = (items: Benchmark[]) =>
    items.find((g) =>
      g.unit === "swim"
        ? g.metric === "pace"
        : g.metric === "efficiency" || g.metric === "load",
    ) ?? items[0];
  return (
    pick(performance.filter((g) => g.delta != null)) ??
    pick(performance.filter((g) => g.after > 0)) ??
    performance[0]
  );
}

function sportRank(sport: string, priorities: Priority[]) {
  const rank = priorities.findIndex(
    ({ area }) =>
      area === sport ||
      (area === "endurance" && (sport === "cycling" || sport === "running")),
  );
  return rank < 0 ? priorities.length : rank;
}

export function orderedSports(sports: string[], priorities: Priority[]) {
  return [...sports].sort(
    (a, b) => sportRank(a, priorities) - sportRank(b, priorities),
  );
}

export function featuredSport(sports: string[], data: Progress) {
  const candidates = sports.flatMap((sport) => {
    const item = primary(data.sports[sport], data.highlights?.[sport]);
    return item?.delta != null ? [{ sport, item }] : [];
  });
  return candidates.sort(
    (a, b) =>
      sportRank(a.sport, data.priorities) -
        sportRank(b.sport, data.priorities) ||
      Math.min(b.item.before, b.item.after) -
        Math.min(a.item.before, a.item.after),
  )[0];
}

export function missingReason(b: Benchmark) {
  if (!b.after) return "No recent match";
  if (!b.before) return "No earlier match";
  if (b.before < b.window && b.after < b.window) return "Too few matching days";
  return b.before < b.window ? "Too few earlier days" : "Too few recent days";
}
export function weeklyReadings(
  days: Day[],
  weeks: Period[],
  key: "hrv" | "resting" | "sleep",
) {
  return weeks.map((w) => {
    const values = days
      .filter((d) => d.day >= w.from && d.day <= w.to)
      .map((d) => d[key])
      .filter((v): v is number => v != null);
    return values.length >= 4
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
  });
}

export type VolumeKey =
  "time" | "trainingDays" | "distance" | "sets" | "volume" | "activeTime";
export const volumeName: Record<VolumeKey, string> = {
  time: "Training time",
  trainingDays: "Training days",
  distance: "Distance",
  sets: "Working sets",
  volume: "External volume",
  activeTime: "Active swim",
};

export type VolumeData = Pick<
  Progress,
  "previous" | "current" | "weeks" | "changes"
>;

export function volumeSeries(
  data: VolumeData,
  key: VolumeKey,
  rows?: Activity[],
) {
  const weeks = data.weeks.map((w) => {
    const selected = rows?.filter(
      (a) => a.start.slice(0, 10) >= w.from && a.start.slice(0, 10) <= w.to,
    );
    let value = key === "trainingDays" ? w.trainingDays : w.time;
    let missing = key === "time" && w.untimed > 0;
    let hasMeasurement = value != null && w.sessions > 0;
    if (selected) {
      hasMeasurement = selected.length > 0;
      if (key === "trainingDays") {
        value = new Set(selected.map((a) => a.start.slice(0, 10))).size;
      } else {
        const field = key === "time" ? "duration" : key;
        const values = selected
          .map((a) => a[field])
          .filter((n): n is number => n != null);
        missing = values.length < selected.length;
        hasMeasurement = values.length > 0;
        value =
          values.length || !selected.length
            ? values.reduce((a, b) => a + b, 0)
            : null;
      }
    }
    const partial = w.observed < 7 || missing;
    // A blank week or missing measurements must not look like a recorded rest week.
    if (!value && partial && !hasMeasurement) value = null;
    return {
      day: w.from,
      end: w.to,
      value,
      partial,
      missing,
      hasMeasurement,
      ...w.sports,
    };
  });
  const n = weeks.length / 2;
  function total(start: number, end: number) {
    const slice = weeks.slice(start, end);
    if (slice.some((w) => w.missing) && !slice.some((w) => w.hasMeasurement))
      return null;
    return slice.some((w) => w.value != null)
      ? slice.reduce((sum, w) => sum + (w.value ?? 0), 0)
      : null;
  }
  const current = total(n, weeks.length),
    previous = total(0, n);
  const partial = weeks.some((w) => w.partial);
  const delta =
    !partial && current != null && previous != null ? current - previous : null;
  return {
    weeks,
    current,
    previous,
    partial,
    delta,
    total: total(0, weeks.length),
  };
}
