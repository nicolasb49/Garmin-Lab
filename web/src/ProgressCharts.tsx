import { Explain } from "./Explain";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  type Activity,
  color,
  dateText,
  label,
  sports,
  duration,
  num,
  axisTime,
  timeTicks,
} from "./model";
import { axis, grid, tooltip, Blank } from "./components";
import {
  type Benchmark,
  type BenchmarkRecord,
  bestDay,
  timelineLink,
  type Progress,
  type VolumeKey,
  type VolumeData,
  orderedSports,
  paceUnit,
  volumeSeries,
  volumeName,
} from "./progress";
import { formatValue, volumeValue } from "./ProgressUI";

const stamp = (day: string) => Date.parse(day + "T00:00:00Z");

export function Spark({
  values,
  dates,
  ink,
  reverse = false,
}: {
  values: (number | null)[];
  dates?: number[];
  ink: string;
  reverse?: boolean;
}) {
  const valid = values.filter((v): v is number => v != null);
  if (!valid.length) return null;
  const lo = Math.min(...valid),
    hi = Math.max(...valid);
  const span = Math.max(hi - lo, Math.abs(hi) * 0.03);
  const points = values.map((v, i) => {
    if (v == null) return null;
    const x =
      4 +
      112 *
        (dates?.[i] ?? (values.length === 1 ? 0.5 : i / (values.length - 1)));
    const y = span
      ? 18 + (26 * (reverse ? 1 : -1) * (v - (hi + lo) / 2)) / span
      : 18;
    return { x, y };
  });
  const last = points.filter((p) => p != null).at(-1)!;
  return (
    <svg
      className="progress-spark"
      viewBox="0 0 120 36"
      aria-hidden="true"
      style={{ color: ink }}
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        d={points
          .map((p, i) =>
            p ? (points[i - 1] ? "L" : "M") + p.x + "," + p.y : "",
          )
          .join(" ")}
      />
      {points.map(
        (p, i) =>
          p &&
          !points[i - 1] &&
          !points[i + 1] && (
            <circle key={i} cx={p.x} cy={p.y} r="2" fill="currentColor" />
          ),
      )}
      <circle cx={last.x} cy={last.y} r="3" fill="currentColor" />
    </svg>
  );
}

export function TrainingVolume({
  data,
  sport,
  rows,
}: {
  data: VolumeData & Partial<Pick<Progress, "priorities">>;
  sport?: string;
  rows?: Activity[];
}) {
  const choices: VolumeKey[] = !sport
    ? ["time", "trainingDays"]
    : sport === "strength"
      ? ["sets", "volume", "time", "trainingDays"]
      : [
          "distance",
          "time",
          ...(sport === "swimming" ? ["activeTime" as const] : []),
          "trainingDays",
        ];
  const missingSets = sport === "strength" && rows?.some((a) => a.needsSets);
  const [chosen, setChosen] = useState<VolumeKey>(
    missingSets ? "time" : choices[0],
  );
  const result = volumeSeries(data, chosen, rows);
  const stacked = !sport && chosen === "time";
  const series = stacked
    ? [...orderedSports(sports, data.priorities ?? []), "other"].filter((k) =>
        data.weeks.some((w) => w.sports[k] != null),
      )
    : ["value"];
  const fmt = (v: number | null) => volumeValue(v, chosen);
  const { delta, previous, current, partial } = result;
  const summary =
    delta == null
      ? "Changes hidden for incomplete data"
      : delta === 0
        ? "Unchanged"
        : (delta > 0 ? "+" : "−") + fmt(Math.abs(delta));
  const [from, to] = [data.previous.from, data.current.to];
  const days = data.changes.trainingDays;
  const consistency =
    days.delta == null
      ? data.previous.trainingDays + data.current.trainingDays + " active days"
      : days.previous + " → " + days.current + " active days";
  const count = rows
    ? rows.length
    : data.previous.sessions + data.current.sessions;
  const completeWeeks = result.weeks.filter(
    (w) => !w.partial && w.value != null,
  );
  const peak = completeWeeks.reduce<(typeof completeWeeks)[number] | undefined>(
    (best, w) => (!best || w.value! > best.value! ? w : best),
    undefined,
  );
  const totalWeeks = result.weeks.length;
  const ticks =
    chosen === "time" || chosen === "activeTime"
      ? timeTicks(result.weeks.map((w) => w.value))
      : undefined;
  return (
    <section className="panel training-volume">
      <div className="section-title">
        <h2>Training volume</h2>
        <Explain
          focus={{
            topic: "volume",
            metric: chosen === "time" ? "duration" : chosen,
            sport: sport || "",
            start: data.current.from,
            end: data.current.to,
            previous: data.previous.from,
          }}
        />
        <select
          aria-label="Training volume"
          value={chosen}
          onChange={(e) => setChosen(e.target.value as VolumeKey)}
        >
          {choices.map((k) => (
            <option key={k} value={k}>
              {volumeName[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="volume-summary">
        <strong>{fmt(result.total)}</strong>
        {count > 0 && (
          <span>
            {num(count)} {count === 1 ? "session" : "sessions"}
            {!sport && chosen === "time" && " · " + consistency}
          </span>
        )}
      </div>
      <div className="volume-delta">
        {partial ? (
          "Recorded totals only · some days or measurements are missing"
        ) : (
          <>
            <b>{summary}</b> in the last {data.weeks.length / 2} weeks{" "}
            <span>
              ({fmt(previous)} → {fmt(current)})
            </span>
          </>
        )}
      </div>
      {result.weeks.some((w) => w.value != null && w.value > 0) ? (
        <>
          <div className="progress-bars">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={result.weeks}
                margin={{ top: 8, right: 6, left: 0, bottom: 0 }}
                barCategoryGap="18%"
              >
                <CartesianGrid {...grid} />
                <XAxis
                  {...axis}
                  dataKey="day"
                  tickFormatter={(v) =>
                    dateText(
                      v,
                      data.weeks.length > 26
                        ? { month: "short", year: "2-digit" }
                        : undefined,
                    )
                  }
                  minTickGap={18}
                />
                <YAxis
                  {...axis}
                  width={chosen === "distance" ? 62 : 48}
                  allowDecimals={false}
                  domain={
                    ticks
                      ? [0, ticks[ticks.length - 1]]
                      : chosen === "trainingDays"
                        ? [0, 7]
                        : [0, "auto"]
                  }
                  ticks={ticks}
                  tickFormatter={(v) =>
                    ticks ? axisTime(v) : volumeValue(v, chosen, true)
                  }
                />
                <ReferenceLine
                  x={data.current.from}
                  position="start"
                  stroke="var(--faint)"
                  strokeDasharray="4 4"
                />
                <Tooltip
                  {...tooltip}
                  content={({ active, label: day }) => {
                    const w = result.weeks.find((r) => r.day === day);
                    if (!active || !w) return null;
                    return (
                      <div className="effort-tooltip">
                        <b>
                          {dateText(w.day)} – {dateText(w.end)}
                        </b>
                        <small>
                          {volumeName[chosen]} · {fmt(w.value)}
                        </small>
                        {stacked &&
                          series.map((k) => {
                            const seconds = w[k as keyof typeof w];
                            return (
                              typeof seconds === "number" && (
                                <small key={k}>
                                  {label(k)} · {duration(seconds)}
                                </small>
                              )
                            );
                          })}
                        {w.partial && <small>Incomplete week</small>}
                      </div>
                    );
                  }}
                />
                {series.map((k, i) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    stackId="volume"
                    maxBarSize={44}
                    fill={sport || stacked ? color(sport ?? k) : "var(--total)"}
                    stroke="var(--surface)"
                    strokeWidth={stacked ? 1 : 0}
                    radius={i === series.length - 1 ? [3, 3, 0, 0] : 0}
                    isAnimationActive={false}
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          {stacked && (
            <div className="volume-legend">
              {series.map((k) => (
                <a key={k} href={k === "other" ? "#activities" : "#" + k}>
                  <i style={{ background: color(k) }} />
                  {label(k)}
                </a>
              ))}
            </div>
          )}
        </>
      ) : (
        <Blank>
          {count
            ? "No usable " +
              volumeName[chosen].toLowerCase() +
              " in this range."
            : "No sessions recorded from " +
              dateText(from) +
              " to " +
              dateText(to) +
              "."}
        </Blank>
      )}
      {sport && count > 0 && (
        <div className="reading volume-reading">
          <strong>
            {peak && peak.value! > 0
              ? "Highest complete week · " +
                fmt(peak.value) +
                " · " +
                dateText(peak.day) +
                " – " +
                dateText(peak.end)
              : "No complete week with this measurement"}
          </strong>
          <p>
            {completeWeeks.length} of {totalWeeks} weeks have full coverage.
            {delta != null &&
              previous != null &&
              current != null &&
              " Weekly average went from " +
                fmt((previous * 2) / totalWeeks) +
                " to " +
                fmt((current * 2) / totalWeeks) +
                "."}
          </p>
          <details>
            <summary>View weekly totals</summary>
            <div className="evidence-sessions">
              {[...result.weeks].reverse().map((w) => (
                <div key={w.day}>
                  <span>
                    {dateText(w.day, { dateStyle: "medium" })} –{" "}
                    {dateText(w.end)}
                  </span>
                  <b>
                    {fmt(w.value)}
                    {w.partial && " · Partial"}
                  </b>
                </div>
              ))}
            </div>
          </details>
        </div>
      )}
      <div className="chart-actions">
        <a href={timelineLink(sport)} className="link">
          Open timeline <ArrowUpRight />
        </a>
        {sport && (
          <a href={"#activities/" + sport} className="link volume-link">
            All activities <ArrowUpRight />
          </a>
        )}
      </div>
    </section>
  );
}

export function PerformanceChart({
  item: b,
  data,
  sport,
  select,
  record,
}: {
  item: Benchmark;
  data: Progress;
  sport: string;
  select: (day: string) => void;
  record?: BenchmarkRecord;
}) {
  const chart = b.series.map((p) => ({ ...p, x: stamp(p.day) }));
  const c = color(sport),
    lo = stamp(data.previous.from),
    hi = stamp(data.current.to);
  const dayText = (v: number) =>
    dateText(
      new Date(v).toISOString(),
      data.weeks.length > 52 ? { month: "short", year: "2-digit" } : undefined,
    );
  const ticks = Array.from({ length: 5 }, (_, i) => lo + (i * (hi - lo)) / 4);
  const split = stamp(data.current.from) - 43200000;
  const best = bestDay(b);
  const halves = [
    {
      start: lo,
      end: split,
      band: b.earlierRange,
      value: b.previous,
      name: "Earlier",
    },
    {
      start: split,
      end: hi,
      band: b.recentRange,
      value: b.current,
      name: "Recent",
    },
  ];
  return (
    <>
      {halves.some((h) => h.band) && (
        <div className="median-labels">
          {halves.map((h) => (
            <span key={h.name}>
              {h.name} ·{" "}
              {h.band ? formatValue(h.value, b.unit, true) : "Few days"}
            </span>
          ))}
        </div>
      )}
      <div className="performance-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chart}
            margin={{ top: 10, right: 24, left: 0, bottom: 0 }}
            onClick={(state) => {
              const day = chart.find(
                (p) => p.x === Number(state.activeLabel),
              )?.day;
              if (day) select(day);
            }}
          >
            <CartesianGrid {...grid} />
            <XAxis
              {...axis}
              dataKey="x"
              type="number"
              domain={[lo, hi]}
              ticks={ticks}
              tickFormatter={dayText}
              minTickGap={10}
            />
            <YAxis
              {...axis}
              width={59}
              reversed={paceUnit(b.unit)}
              domain={["auto", "auto"]}
              tickFormatter={(v) => formatValue(v, b.unit, true)}
            />
            {halves.map(
              (h) =>
                h.band && (
                  <ReferenceArea
                    key={h.name}
                    x1={h.start}
                    x2={h.end}
                    y1={h.band[0]}
                    y2={h.band[1]}
                    fill={c}
                    fillOpacity={0.14}
                    stroke="none"
                  />
                ),
            )}
            {halves.map(
              (h) =>
                h.band &&
                h.value != null && (
                  <ReferenceLine
                    key={h.name}
                    segment={[
                      { x: h.start, y: h.value },
                      { x: h.end, y: h.value },
                    ]}
                    stroke="var(--dim)"
                    strokeWidth={1.6}
                    strokeDasharray="6 4"
                  />
                ),
            )}
            <ReferenceLine
              x={split}
              stroke="var(--faint)"
              strokeDasharray="4 4"
            />
            <Tooltip
              {...tooltip}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as
                  (typeof chart)[number] | undefined;
                return active && p ? (
                  <div className="effort-tooltip">
                    <small>{dateText(p.day, { dateStyle: "medium" })}</small>
                    <b>{formatValue(p.value, b.unit)}</b>
                    {best?.day === p.day && (
                      <small>Best daily median in range</small>
                    )}
                    {p.rolling != null && (
                      <small>
                        {b.window} matching days · median ·{" "}
                        {formatValue(p.rolling, b.unit)}
                      </small>
                    )}
                  </div>
                ) : null;
              }}
            />
            <Line
              dataKey="value"
              stroke={c}
              strokeOpacity={0}
              strokeWidth={1.5}
              dot={{
                fill: c,
                stroke: "var(--surface)",
                strokeOpacity: 1,
                r: 4,
              }}
              activeDot={{ r: 5 }}
              isAnimationActive={false}
            />
            {chart.length >= b.window && (
              <Line
                dataKey="rolling"
                stroke={c}
                strokeWidth={2.6}
                dot={{ r: 1.6 }}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
            {best && (
              <ReferenceDot
                x={stamp(best.day)}
                y={best.value}
                r={6}
                stroke={c}
                strokeWidth={2}
                fill="var(--surface)"
              />
            )}
            {record &&
              record.day >= data.previous.from &&
              record.day <= data.current.to && (
                <ReferenceDot
                  x={stamp(record.day)}
                  y={record.value}
                  fill="none"
                  stroke="var(--record)"
                  strokeWidth={2}
                  r={8}
                  ifOverflow="extendDomain"
                />
              )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="benchmark-key">
        {halves.some((h) => h.band) && (
          <>
            <span>┄ Median</span>
            <span>
              <i style={{ background: c, opacity: 0.25 }} /> Middle 50%
            </span>
          </>
        )}
        {best && (
          <button className="link" onClick={() => select(best.day)}>
            ◎ Best day · {dateText(best.day)}
          </button>
        )}
      </div>
    </>
  );
}
