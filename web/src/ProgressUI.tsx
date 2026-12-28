import { type ReactNode, useMemo, useState } from "react";
import { Info } from "lucide-react";
import {
  clock,
  dateText,
  dist,
  duration,
  num,
  plus,
  today,
  type Activity,
} from "./model";
import {
  type Benchmark,
  type Highlight,
  type Progress,
  type RangeProps,
  type VolumeKey,
  missingReason,
  paceUnit,
  ranges,
  workload,
} from "./progress";
import { useLocalData } from "./useRecovery";

export function ProgressRange({ weeks, change }: RangeProps) {
  return (
    <div className="progress-range" role="group" aria-label="Period">
      {ranges.map(([key, name]) => (
        <button
          key={key}
          aria-pressed={key === weeks}
          onClick={() => change(key)}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
// Periods end with the last completed day, as in the API.
export function completedDay() {
  return plus(today(), -1);
}
export function rangeLabel(weeks: string) {
  const last = completedDay();
  const first = plus(last, 1 - Number(weeks) * 7);
  return (
    dateText(first, {
      day: "numeric",
      month: "short",
      year: first.slice(0, 4) !== last.slice(0, 4) ? "numeric" : undefined,
    }) +
    " – " +
    dateText(last, { day: "numeric", month: "short", year: "numeric" })
  );
}

export function ProgressData({
  weeks,
  activities,
  revision,
  children,
}: {
  weeks: string;
  activities: Activity[];
  revision?: number;
  children: (data: Progress) => ReactNode;
}) {
  const [retry, setRetry] = useState(0);
  const version = useMemo(
    () => ({ activities, retry, revision }),
    [activities, retry, revision],
  );
  const { data, error } = useLocalData<Progress>(
    "progress?weeks=" + weeks,
    version,
  );
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <button className="link" onClick={() => setRetry(retry + 1)}>
          Retry
        </button>
      </p>
    );
  return data ? (
    children(data)
  ) : (
    <p role="status" className="py-8">
      Matching training days…
    </p>
  );
}

export function formatValue(v: number | null, unit: string, short = false) {
  if (v == null) return "—";
  if (paceUnit(unit))
    return clock(v) + (short ? "" : unit === "swim" ? " /100 m" : " /km");
  if (unit === "distance") return dist(v);
  const suffix: Record<string, string> = {
    watts: " W",
    kg: " kg",
    estimated: " kg",
    reps: " reps",
    sets: " sets",
    volume: " kg·reps",
  };
  return num(v, short ? "" : (suffix[unit] ?? ""), 1);
}
export function volumeValue(v: number | null, k: VolumeKey, short = false) {
  if (k === "time" || k === "activeTime") return duration(v);
  if (k === "trainingDays")
    return num(v, short ? "" : v === 1 ? " day" : " days");
  return formatValue(v, k, short);
}

export function matchingDays(b: Pick<Highlight, "before" | "after">) {
  return b.before + " earlier · " + b.after + " recent matching days";
}

// A small difference must not round to zero and read as unchanged.
export function difference(size: number, unit: string) {
  return formatValue(size, unit).replace(/^0(?= |$)/, "<0.1");
}

export function changeLabel(b: Highlight) {
  if (b.delta == null) return missingReason(b);
  if (b.unit === "swim")
    return clock(b.previous) + " → " + formatValue(b.current, b.unit);
  if (b.delta === 0) return "Unchanged";
  const size = Math.abs(b.delta);
  if (paceUnit(b.unit))
    return (
      (size < 0.1 ? "<0.1" : num(size, "", 1)) +
      " s " +
      (b.delta < 0 ? "faster" : "slower")
    );
  return (b.delta > 0 ? "+" : "−") + difference(size, b.unit);
}
export function ChangeLabel({ item }: { item: Highlight }) {
  return (
    <span
      className={"progress-change" + (item.delta == null ? " unknown" : "")}
    >
      {changeLabel(item)}
    </span>
  );
}

export function description(
  b: Pick<Highlight, "metric" | "event" | "condition">,
  sport: string,
) {
  if (sport === "strength") return b.event + " · " + b.condition;
  if (b.metric === "efficiency" && sport !== "swimming")
    return (sport === "running" ? "Pace" : "Power") + " at " + b.event;
  if (b.metric === "power") return b.event + " power";
  if (b.metric === "pace" && sport === "running") return b.event + " pace";
  return b.event;
}

export function ComparisonNote({ data }: { data: Progress }) {
  return (
    <details className="comparison-note">
      <summary>
        <Info size={14} /> How comparisons work
      </summary>
      <p>
        {dateText(data.previous.from)} – {dateText(data.previous.to)} compared
        with {dateText(data.current.from)} – {dateText(data.current.to)}.
        Periods end with the last completed day, so today’s session appears in
        them tomorrow. Each covers {data.weeks.length / 2} weeks. Changes in
        training totals require data on every day and complete measurements.
      </p>
      <p>
        Performance compares timed segments, power or strength. Efficiency
        compares output at similar heart rates or stroke counts. Endurance shows
        the longest distance recorded each day. More distance, sets or training
        time alone cannot establish improved fitness.
      </p>
      <p>
        Each matching day counts once. We compare the two medians after at least
        three matching days per period, or five for swim pace. Differences are
        not rated as better or worse. Unchanged means exactly equal.
      </p>
      <p>
        The middle-half range covers the middle 50% of daily values in a period.
        It is descriptive, not a confidence interval. Even at similar stroke
        counts, swim training goals and equipment can vary.
      </p>
      <p>
        Training priorities set the order of sports. Among eligible comparisons
        the highest priority comes first, with coverage breaking ties. Recovery
        compares the same weekdays and requires at least 75% paired readings for
        changes. Its weekly lines need four readings per week. Missing
        observations remain blank.
      </p>
    </details>
  );
}

export function Guidance({ item, sport }: { item: Benchmark; sport: string }) {
  const b = item;
  let text: string;
  if (b.unit === "swim") {
    text =
      (b.delta == null
        ? "Comparing medians takes five matching days per half. "
        : "Pace varies with training goals and equipment. ") +
      "Open a swim’s training journal to leave easy sessions or sets with fins out of pace trends.";
  } else if (b.delta == null) {
    text =
      b.before < 3
        ? "Try a different range to include at least three matching days in each half."
        : "The recent half needs " +
          (3 - b.after) +
          " more matching " +
          (b.after === 2 ? "day" : "days") +
          " for a comparison.";
  } else if (workload(b.metric)) {
    text =
      b.metric === "endurance"
        ? "This tracks the longest distance logged each day. Compare similar efforts to assess performance."
        : "Reps, sets and volume describe work done. Use weight at fixed reps to compare strength.";
  } else if (sport === "strength") {
    text =
      (b.metric === "estimated"
        ? "Estimates use hard sets of 2–10 reps. "
        : "") +
      "Reps in reserve, range of motion, warm-up sets and fatigue can explain a difference.";
  } else if (b.metric === "efficiency") {
    text =
      "These steady five-minute blocks share a heart rate band. Temperature, fatigue, terrain and drift in longer efforts can explain a difference.";
  } else {
    text =
      "These compare best recorded segments. Check the heart rate behind them: intent, temperature, fatigue or terrain can explain a difference.";
  }
  return <p className="guidance">{text}</p>;
}
