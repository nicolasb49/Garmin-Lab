import type { Activity } from "./model";

export type Span = { from: string; to: string };
export type Selection = Span & { previous: string };
const DAY = 86400000;

// Date-only UTC arithmetic keeps timeline columns independent of DST.
export function offset(day: string, by: number) {
  return new Date(Date.parse(day) + by * DAY).toISOString().slice(0, 10);
}
export function countDays({ from, to }: Span) {
  return (Date.parse(to) - Date.parse(from)) / DAY + 1;
}
export function calendar(span: Span) {
  return Array.from({ length: countDays(span) }, (_, i) =>
    offset(span.from, i),
  );
}
export function selection(a: string, b: string): Selection {
  const [from, to] = a <= b ? [a, b] : [b, a];
  return { from, to, previous: offset(from, -countDays({ from, to })) };
}

export function dayIndex(fraction: number, length: number) {
  return Math.max(0, Math.min(length - 1, Math.floor(fraction * length)));
}

export function trainingByDate(
  activities: Activity[],
  sport: string,
  observed: Set<string>,
) {
  const groups = new Map<string, Activity[]>();
  for (const a of activities) {
    const day = a.start.slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(a);
  }
  return (day: string) => {
    const all = groups.get(day) ?? [];
    const rows = sport ? all.filter((a) => a.sport === sport) : all;
    const complete = rows.every((a) => a.duration != null && a.duration > 0);
    const covered = all.length > 0 || observed.has(day);
    return {
      rows: all,
      duration:
        covered && complete ? rows.reduce((s, a) => s + a.duration!, 0) : null,
      // Never turn unmeasured time into zero high-intensity exposure.
      high:
        rows.length && rows.every((a) => a.zones?.length === 6 && a.hrSeconds)
          ? rows.reduce((s, a) => s + a.zones![4] + a.zones![5], 0)
          : null,
    };
  };
}

export type Lane = {
  key: string;
  name: string;
  color: string;
  values: (number | null)[];
  fmt: (v: number) => string;
  kind: "bars" | "line" | "points";
  reverse?: boolean;
  domain?: [number, number];
};

export function plot(lane: Lane) {
  const { values, kind, reverse } = lane;
  const valid = values.filter((v): v is number => v != null);
  if (!valid.length) return null;
  const [min, max] = lane.domain ?? [
    kind === "bars" ? 0 : Math.min(...valid),
    Math.max(...valid),
  ];
  const y = (v: number) => {
    const f =
      max === min ? (kind === "bars" ? 0 : 0.5) : (v - min) / (max - min);
    return 92 - 84 * (reverse ? 1 - f : f);
  };
  const path: string[] = [];
  const dots: string[] = [];
  values.forEach((v, i) => {
    if (v == null) return;
    const x = ((i + 0.5) * 1000) / values.length;
    const at = x + "," + y(v);
    if (kind === "bars" && v !== 0) path.push("M" + at + "V92");
    else if (
      kind === "line" &&
      (values[i - 1] != null || values[i + 1] != null)
    ) {
      path.push((values[i - 1] == null ? "M" : "L") + at);
    } else dots.push("M" + at + "h0.001");
  });
  return { min, max, path: path.join(" "), dots: dots.join(" "), y };
}

export function preset(query: string, end: string) {
  const params = new URLSearchParams(query),
    from = params.get("from"),
    previous = params.get("previous");
  const valid = (d: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
    d >= "1990-01-01" &&
    Number.isFinite(Date.parse(d)) &&
    offset(d, 0) === d;
  if (
    !from ||
    !previous ||
    !valid(from) ||
    !valid(previous) ||
    !valid(end) ||
    from > end ||
    countDays({ from, to: end }) > 728 ||
    previous > offset(from, -countDays({ from, to: end }))
  )
    return;
  const size = countDays({ from: previous, to: end });
  const widths = [4, 12, 26, 52, 104];
  return {
    selection: { from, to: end, previous },
    lanes: params.get("lanes")?.split(","),
    all: params.get("scope") !== "sport",
    weeks: String(widths.find((w) => w * 7 >= size) ?? 104),
  };
}
