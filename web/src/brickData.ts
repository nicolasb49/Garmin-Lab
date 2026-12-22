import type { Activity } from "./model";

export type Measure = {
  value: number;
  baseline: number | null;
  difference: number | null;
  days: number;
  ids: string[];
};
export type Matched = Measure & { band: number };
export type Pair = {
  ride: string;
  run: string;
  status: "multisport" | "automatic" | "confirmed" | "review" | "excluded";
  transition: number | null;
  intensity: number | null;
  power: number | null;
  ftp: number | null;
  source: string | null;
};
export type Brick = Pair & {
  condition: string;
  temp: number | null;
  reason: string | null;
  pace: Matched | null;
  pulse: Matched | null;
  splits: Measure[];
};
export type Report = {
  coverage: {
    rides: number;
    runs: number;
    power: number;
    intensity: number;
    standalone: number;
    steady: number;
  };
  pairs: (Pair | Brick)[];
  options: {
    run: string;
    rides: { id: string; transition: number | null }[];
  }[];
  standalone: {
    id: string;
    first: number | null;
    bands: number[];
    condition: string;
  }[];
};
export type Row = Brick & {
  day: string;
  rideSeconds?: number;
  distance?: number;
};
export type Range = [string, string];
export type Filters = {
  from: string;
  to: string;
  duration: Range;
  intensity: Range;
  transition: Range;
  distance: Range;
};
export const defaults: Filters = {
  from: "",
  to: "",
  duration: ["", ""],
  intensity: ["", ""],
  transition: ["", ""],
  distance: ["", ""],
};

export function rowsFor(data: Report, activities: Map<string, Activity>) {
  return data.pairs
    .filter((p): p is Brick => "splits" in p)
    .flatMap((p) => {
      const ride = activities.get(p.ride),
        run = activities.get(p.run);
      return ride && run
        ? [
            {
              ...p,
              day: run.start.slice(0, 10),
              rideSeconds: ride.duration,
              distance: run.distance,
            },
          ]
        : [];
    });
}
function within(
  value: number | null | undefined,
  [low, high]: Range,
  scale = 1,
) {
  if (!low && !high) return true;
  return (
    value != null &&
    (!low || value >= Number(low) * scale) &&
    (!high || value <= Number(high) * scale)
  );
}
export function matches(row: Row, filter: Filters) {
  return (
    (!filter.from || row.day >= filter.from) &&
    (!filter.to || row.day <= filter.to) &&
    within(row.rideSeconds, filter.duration, 60) &&
    within(row.intensity, filter.intensity) &&
    within(row.transition, filter.transition, 60) &&
    within(row.distance, filter.distance, 1000)
  );
}
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid] + sorted[mid - 1]) / 2;
}

// A day with several legs still gets one vote. Use exactly the paired dates
// for both sides, and summarise the within-brick differences separately.
export function typical(
  rows: Row[],
  pick: (row: Row) => Measure | null | undefined,
) {
  const groups = new Map<string, Measure[]>();
  for (const row of rows) {
    const value = pick(row);
    if (value?.difference == null || value.baseline == null) continue;
    if (!groups.has(row.day)) groups.set(row.day, []);
    groups.get(row.day)!.push(value);
  }
  const days = Array.from(groups, ([day, g]) => ({
    day,
    value: median(g.map((m) => m.value)),
    baseline: median(g.map((m) => m.baseline!)),
    difference: median(g.map((m) => m.difference!)),
  })).sort((a, b) => a.day.localeCompare(b.day));
  const result =
    days.length >= 3
      ? {
          value: median(days.map((d) => d.value)),
          baseline: median(days.map((d) => d.baseline)),
          difference: median(days.map((d) => d.difference)),
        }
      : null;
  return { days, result };
}

export function season(
  days: { day: string; difference: number }[],
  filters: Filters,
) {
  if (days.length < 6) return null;
  const start = Date.parse(filters.from || days[0].day);
  const end = Date.parse(filters.to || days[days.length - 1].day);
  const mid = (start + end) / 2;
  const earlier = days.filter((d) => Date.parse(d.day) <= mid);
  const recent = days.filter((d) => Date.parse(d.day) > mid);
  if (earlier.length < 3 || recent.length < 3) return null;
  return {
    earlier: median(earlier.map((d) => d.difference)),
    recent: median(recent.map((d) => d.difference)),
    split: new Date(mid).toISOString().slice(0, 10),
    before: earlier.length,
    after: recent.length,
  };
}
