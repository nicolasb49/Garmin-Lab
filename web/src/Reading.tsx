import { Explain } from "./Explain";
import { ArrowUpRight } from "lucide-react";
import { dateText, duration, label, num, type View } from "./model";
import {
  changeLabel,
  description,
  difference,
  formatValue,
  Guidance,
  matchingDays,
} from "./ProgressUI";
import {
  metricName,
  missingReason,
  relativeToEarlier,
  workload,
  type Benchmark,
  type PeriodComparison,
} from "./progress";

export const fullDay = (day: string) => dateText(day, { dateStyle: "medium" });
export const spanLabel = (p: { from: string; to: string }) =>
  p.from === p.to
    ? fullDay(p.from)
    : dateText(p.from, {
        day: "numeric",
        month: "short",
        year: p.from.slice(0, 4) === p.to.slice(0, 4) ? undefined : "numeric",
      }) +
      " – " +
      fullDay(p.to);

export function headline(b: Benchmark, sport: string) {
  if (b.delta == null) return missingReason(b) + " for a comparison";
  const name =
    sport === "strength"
      ? b.event + " · " + metricName(sport, b.metric)
      : description(b, sport);
  if (b.unit === "swim" || workload(b.metric)) {
    return (
      name +
      " · " +
      formatValue(b.previous, b.unit) +
      " → " +
      formatValue(b.current, b.unit)
    );
  }
  if (b.delta === 0)
    return name + " was unchanged at " + formatValue(b.current, b.unit);
  if (b.unit === "pace")
    return (
      "Your median pace was " +
      changeLabel(b) +
      " per km " +
      (b.metric === "efficiency"
        ? "at a similar heart rate"
        : "over " + b.event)
    );
  return (
    name +
    (b.delta > 0 ? " rose by " : " fell by ") +
    difference(Math.abs(b.delta), b.unit)
  );
}

const readings = [
  ["resting", "Resting HR", " bpm"],
  ["hrv", "Overnight HRV", " ms"],
  ["sleep", "Sleep", ""],
] as const;

export function Reading({
  data,
  item: b,
  sport,
  view,
  allSports = false,
  visible,
}: {
  data: PeriodComparison;
  item?: Benchmark;
  sport: string;
  view: Pick<View, "activities" | "open">;
  allSports?: boolean;
  visible?: string[];
}) {
  const change = data.changes[allSports ? "time" : sport];
  const position = b && relativeToEarlier(b);
  const time = allSports ? "Total training time" : label(sport) + " time";
  const recovery = readings
    .filter(([k]) => data.recovery[k].delta != null)
    .sort(
      ([x], [y]) =>
        Number(visible?.includes(y) ?? false) -
          Number(visible?.includes(x) ?? false) ||
        data.recovery[y].pairs - data.recovery[x].pairs,
    )[0];
  const context = (key: string, name: string, unit: string) => {
    const m = data.recovery[key];
    const fmt = (n: number | null) => (unit ? num(n, unit, 1) : duration(n));
    const earlier = fmt(m.previous),
      recent = fmt(m.current);
    return (
      name +
      (earlier === recent
        ? " averaged " + recent + " in both periods"
        : " went from " + earlier + " to " + recent) +
      " across " +
      m.pairs +
      (m.pairs === 1 ? " weekday pair." : " weekday pairs.")
    );
  };
  const sessions = new Map(view.activities.map((a) => [a.id, a]));
  return (
    <div className="reading">
      <strong>
        {b
          ? headline(b, sport)
          : "No matching " + sport + " efforts in these periods"}
      </strong>
      {b && b.delta != null && <p>{matchingDays(b)}</p>}
      {b &&
        position &&
        b.earlierRange &&
        b.unit !== "swim" &&
        !workload(b.metric) && (
          <p>
            The recent median was {position}
            {position === "faster" || position === "slower" ? " than" : ""} your
            earlier middle-half range of{" "}
            {b.earlierRange.map((v) => formatValue(v, b.unit)).join(" – ")}.
          </p>
        )}
      <p>
        {change.delta == null
          ? "Some days or durations are missing, so there’s no comparison for " +
            time.toLowerCase() +
            "."
          : time +
            (change.delta === 0
              ? " stayed at " + duration(change.current)
              : " went from " +
                duration(change.previous) +
                " to " +
                duration(change.current)) +
            "."}{" "}
        {recovery
          ? context(recovery[0], recovery[1], recovery[2])
          : "Too few weekday pairs to compare recovery."}
      </p>
      <Explain
        focus={{
          topic: b && !workload(b.metric) ? "performance" : "training",
          sport,
          start: data.current.from,
          end: data.current.to,
          previous: data.previous.from,
          benchmark:
            b && !workload(b.metric)
              ? [b.metric, b.event, b.condition, b.unit]
              : null,
          all_sports: allSports,
          lanes: visible,
        }}
      />
      <details>
        <summary>
          View evidence
          {b &&
            " · " +
              b.series.length +
              (b.series.length === 1 ? " matching day" : " matching days")}
        </summary>
        {b && (
          <p>
            <b>
              {b.event} · {b.condition}
            </b>{" "}
            · Each day counts once. Comparing medians requires {b.window}{" "}
            matching days per period.
          </p>
        )}
        <div className="reading-periods">
          {[data.previous, data.current].map((p, i) => (
            <div key={p.from}>
              <b>{spanLabel(p)}</b>
              {b && (
                <small>
                  {i ? b.after : b.before} matching days ·{" "}
                  {formatValue(i ? b.current : b.previous, b.unit)} median
                </small>
              )}
              {b && (i ? b.recentRange : b.earlierRange) && (
                <small>
                  Middle 50% ·{" "}
                  {(i ? b.recentRange : b.earlierRange)!
                    .map((v) => formatValue(v, b.unit))
                    .join(" – ")}
                </small>
              )}
              <small>
                {p.observed} days with data · {p.untimed} untimed sessions
              </small>
            </div>
          ))}
        </div>
        {readings.map(([key, name, unit]) => (
          <small key={key}>
            {data.recovery[key].delta != null
              ? context(key, name, unit)
              : name +
                " · " +
                data.recovery[key].pairs +
                " weekday pairs (below 75% coverage)"}
          </small>
        ))}
        <small>
          Changes describe the same periods. They cannot establish a cause.
        </small>
        {b && (
          <>
            <Guidance item={b} sport={sport} />
            <div className="evidence-sessions">
              {[...b.series].reverse().map((point) => (
                <div key={point.day}>
                  <span>
                    {fullDay(point.day)} ·{" "}
                    <b>{formatValue(point.value, b.unit)}</b>
                  </span>
                  <div>
                    {point.ids.map((id) => {
                      const a = sessions.get(id);
                      return a ? (
                        <button
                          className="link"
                          key={id}
                          onClick={() => view.open([a])}
                        >
                          {a.name} <ArrowUpRight />
                        </button>
                      ) : (
                        <small key={id}>Session unavailable</small>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </details>
    </div>
  );
}
