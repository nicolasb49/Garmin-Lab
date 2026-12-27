import { type Activity, type Day, monday, plus, sports, sum } from "./model.ts";

import { defaultWeeks } from "./progress.ts";

export const endurance = sports.filter((sport) => sport !== "strength");

export type Measure = { value: number | null; complete: boolean };

export function change(current: Measure, previous: Measure) {
  return current.complete &&
    previous.complete &&
    current.value != null &&
    previous.value != null
    ? current.value - previous.value
    : null;
}

// Use the local date stored on the activity, even for an overnight session.
export function weekSummary(
  activities: Activity[],
  days: Day[],
  selected: string,
  today: string,
  archivedSundays: readonly string[] = [],
) {
  const latest = monday(today);
  const start = selected && selected < latest ? monday(selected) : latest;
  const observed = new Set(days.map((d) => d.day));
  for (const a of activities) observed.add(a.start.slice(0, 10));
  let first = start === latest ? plus(latest, -7) : start;
  for (const day of observed) if (day < first) first = day;
  // Saved reviews extend the picker without establishing daily coverage.
  for (const day of archivedSundays) if (day < first) first = day;
  const choices: string[] = [];
  const earliest = monday(first);
  for (let day = latest; day >= earliest; day = plus(day, -7))
    choices.push(day);

  function period(from: string, to: string) {
    const rows = activities.filter((a) => {
      const day = a.start.slice(0, 10);
      return day >= from && day <= to;
    });
    const dates = Array.from({ length: 7 }, (_, i) => plus(from, i)).filter(
      (day) => day <= to,
    );
    const covered = dates.filter((day) => observed.has(day)).length;
    const complete = covered === dates.length;

    function measure(group: Activity[], key: "duration" | "distance"): Measure {
      const values = group
        .map((a) => a[key])
        .filter((v) => v != null && (key === "distance" ? v >= 0 : v > 0));
      // Only a fully observed period can establish a zero for an absent sport.
      return {
        value: sum(values) ?? (complete && !group.length ? 0 : null),
        complete: complete && values.length === group.length,
      };
    }

    const bySport = Object.fromEntries(
      [...sports, "other"].map((sport) => {
        const group = rows.filter((a) =>
          sport === "other" ? !sports.includes(a.sport) : a.sport === sport,
        );
        return [
          sport,
          {
            sessions: group.length,
            time: measure(group, "duration"),
            distance: measure(group, "distance"),
          },
        ];
      }),
    );
    const time = measure(rows, "duration");
    return {
      from,
      to,
      rows,
      bySport,
      covered,
      days: dates.length,
      activeDays: new Set(rows.map((a) => a.start.slice(0, 10))).size,
      time,
      complete:
        time.complete && endurance.every((s) => bySport[s].distance.complete),
    };
  }

  const weeks = Array.from({ length: defaultWeeks }, (_, i) => {
    const from = plus(start, (i + 1 - defaultWeeks) * 7);
    return period(from, from === latest ? today : plus(from, 6));
  });
  const current = weeks.at(-1)!;
  const prior = weeks.at(-2)!;
  // The trend keeps full prior weeks. Only the comparison ends on the same weekday.
  const previous =
    current.days === 7 ? prior : period(prior.from, plus(current.to, -7));
  return { choices, current, previous, weeks, isCurrent: start === latest };
}

export type WeekSummary = ReturnType<typeof weekSummary>;
export type Week = WeekSummary["current"];

// A live explanation must compare the same weekdays and never write an archive.
export function weeklyRequest({ isCurrent, current, previous }: WeekSummary) {
  const end = current.to;
  return isCurrent
    ? {
        path: "analyst/explain",
        body: {
          topic: "weekly",
          start: current.from,
          end,
          previous: previous.from,
        },
      }
    : { path: "analyst/weeks", body: { end } };
}

export function weekZones(rows: Activity[], scope: string) {
  const selected = rows.filter(
    (a) =>
      scope === "all" ||
      (scope === "endurance" ? endurance.includes(a.sport) : a.sport === scope),
  );
  const zones = Array.from(
    { length: 6 },
    (_, index) => sum(selected.map((a) => a.zones?.[index])) ?? 0,
  );
  const measured = zones.reduce((total, seconds) => total + seconds, 0);
  const time = selected.every((a) => a.duration && a.duration > 0)
    ? sum(selected.map((a) => a.duration))
    : undefined;
  return { zones, measured, time, sessions: selected.length };
}
