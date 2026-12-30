import { clock, num, type Activity, type CSSReference } from "./model.ts";
import { volumeSeries, type Benchmark, type VolumeData } from "./progress.ts";

export const standards = [
  50, 100, 200, 400, 750, 800, 1000, 1500, 1900, 2000, 3000, 3800,
];
export type SetPoint = {
  day: string;
  id: string;
  set: number;
  distance: number;
  stroke: string;
  duration: number;
  value: number;
  strokes?: number;
  swolf?: number;
  distancePerStroke?: number;
  strokeRate?: number;
  band?: string;
  fade: number | null;
};
export type Supporting = Omit<Benchmark, "event" | "condition">;
export type Interval = Benchmark & {
  distance: number;
  stroke: string;
  points: SetPoint[];
  efficiency: (Benchmark & { band: string })[];
  fade: Supporting | null;
  technique: Partial<
    Record<"swolf" | "distancePerStroke" | "strokeRate", number>
  >;
};
export type Continuous = {
  day: string;
  id: string;
  set: number;
  value: number;
  duration: number;
  pool: number;
};
export type SwimSet = {
  distance: number | null;
  stroke: string | null;
  // Verified as uninterrupted freestyle, by the rule for the longest swim.
  freestyle: boolean;
  pace: number | null;
  // A length was far quicker than usual, so the watch probably missed a turn.
  doubtful: boolean;
  rest: number | null;
};
export type Swim = {
  id: string;
  day: string;
  pool: number | null;
  distance: number | null;
  longest: number | null;
  sets: SwimSet[];
};
export type SwimData = VolumeData & {
  swims: Swim[];
  intervals: Interval[];
  records: (SetPoint & { condition: string })[];
  longest: Continuous | null;
  // Personal continuous freestyle target in metres. Null for none.
  target: number | null;
  endurance: (Benchmark & {
    pool: number;
    longest: Continuous;
    time: Supporting;
  })[];
  sessionDistance: Supporting | null;
  restRatio: Supporting | null;
};

export function weeklyDistance(data: VolumeData, rows: Activity[]) {
  const result = volumeSeries(data, "distance", rows);
  const values = result.weeks.map((w) => (w.partial ? null : w.value));
  const complete = values.filter((v): v is number => v != null);
  return {
    values,
    average: complete.length
      ? complete.reduce((a, b) => a + b, 0) / complete.length
      : null,
    count: complete.length,
    delta: result.delta == null ? null : result.delta / (values.length / 2),
  };
}

// A source change, an expired estimate or an unavailable reading breaks the line.
// Same-day edits have one effective value, as for historical swim ratios.
export function cssSeries(history: CSSReference[], data: VolumeData) {
  const days = new Map(
    history
      .filter((h) => h.day >= data.previous.from && h.day <= data.current.to)
      .map((h) => [h.day, h]),
  );
  let previous: CSSReference | undefined;
  let recent: number[] = [];
  return Array.from(days.values()).map((h) => {
    const comparable =
      previous &&
      previous.pace != null &&
      h.pace != null &&
      h.source === previous.source &&
      h.efforts[0]?.pool === previous.efforts[0]?.pool &&
      (!previous.expires || previous.expires > h.day);
    if (!comparable) recent = [];
    const delta = comparable ? h.pace! - previous!.pace! : null;
    if (h.pace != null) recent.push(h.pace);
    const rolling =
      recent.length >= 3 ? recent.slice(-3).sort((a, b) => a - b)[1] : null;
    previous = h;
    return { day: h.day, value: h.pace, rolling, source: h.source, delta };
  });
}

// Colour shows how long a freestyle set was. Pace varies with the plan for the day.
export const setTones = [
  { key: "short", name: "Freestyle under 100 m" },
  { key: "middle", name: "100–199 m" },
  { key: "long", name: "200 m or more" },
  { key: "other", name: "Other strokes, drills or gaps" },
] as const;
export function setTone(set: SwimSet) {
  if (!set.freestyle) return "other";
  const metres = set.distance ?? 0;
  return metres >= 200 ? "long" : metres >= 100 ? "middle" : "short";
}

// Repeats in a row read as one line, like a written workout.
export function setGroups(sets: SwimSet[]) {
  const groups: SwimSet[][] = [];
  for (const set of sets) {
    const last = groups.at(-1)?.[0];
    if (last?.distance === set.distance && last?.stroke === set.stroke)
      groups.at(-1)!.push(set);
    else groups.push([set]);
  }
  return groups;
}
export function clockRange(values: (number | null)[]) {
  const known = values.filter((v) => v != null);
  if (!known.length) return null;
  const low = clock(Math.min(...known)),
    high = clock(Math.max(...known));
  return low === high ? low : low + "–" + high;
}

export const metres = (value?: number | null) => num(value, " m", 1);
export const swimPace = (v?: number | null) =>
  v == null ? "—" : clock(v) + " /100 m";
export const typical = (group?: Interval) =>
  group && group.after >= group.window ? group.current : null;
export function paceChange(delta?: number | null) {
  if (delta == null) return "—";
  if (!delta) return "Unchanged";
  return (
    (Math.abs(delta) < 0.05 ? "<0.1" : num(Math.abs(delta), "", 1)) +
    " s " +
    (delta < 0 ? "faster" : "slower")
  );
}

export function distanceRows(
  data: SwimData,
  stroke: string,
  selected?: Interval,
) {
  const groups = data.intervals.filter((g) => g.stroke === stroke);
  const records = data.records.filter((r) => r.stroke === stroke);
  const target = stroke === "freestyle" ? data.target : null;
  const distances =
    target == null || standards.includes(target)
      ? standards
      : [...standards, target].sort((a, b) => a - b);
  return distances
    .filter(
      (d) =>
        d === target ||
        records.some((r) => r.distance === d) ||
        groups.some((g) => g.distance === d),
    )
    .map((distance) => {
      const group =
        selected?.distance === distance && selected.stroke === stroke
          ? selected
          : groups.find((g) => g.distance === distance);
      return {
        distance,
        group,
        record: records.find((p) => p.distance === distance),
      };
    });
}

export type IntervalChoice = {
  stroke?: string;
  distance?: number;
  condition?: string;
  band?: string;
};

// Keep an explicit selection when changing periods. Fall back only if unavailable.
export function intervalSelection(data: SwimData, choice: IntervalChoice) {
  const { intervals } = data;
  const strokes = [
    ...new Set([...intervals, ...data.records].map((g) => g.stroke)),
  ];
  const available = intervals.length ? intervals : data.records;
  const stroke =
    choice.stroke && strokes.includes(choice.stroke)
      ? choice.stroke
      : (available.find((g) => g.stroke === "freestyle")?.stroke ??
        available[0]?.stroke ??
        "freestyle");
  const groups = intervals.filter((g) => g.stroke === stroke);
  const distances = [...new Set(groups.map((g) => g.distance))].sort(
    (a, b) => a - b,
  );
  const distance =
    choice.distance && distances.includes(choice.distance)
      ? choice.distance
      : (groups.find((g) => g.distance === data.target && g.delta != null)
          ?.distance ?? groups[0]?.distance);
  const options = groups.filter((g) => g.distance === distance);
  const group =
    options.find((g) => g.condition === choice.condition) ?? options[0];
  const efficiency =
    group?.efficiency.find((b) => b.band === choice.band) ??
    group?.efficiency[0];
  return { strokes, stroke, distances, distance, options, group, efficiency };
}
