import { useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { axis, Blank, grid, Metric, tooltip } from "./components";
import { clock, color, dateText, label, num } from "./model";
import {
  metres,
  swimPace,
  type Interval,
  type SetPoint,
  type SwimData,
} from "./swimData";

const ink = color("swimming");
const stamp = (day: string) => Date.parse(day + "T00:00:00Z");
const full = (day: string) => dateText(day, { dateStyle: "medium" });
export type Mark = {
  day: string;
  value: number | null;
  rolling: number | null;
  id?: string;
  ids?: string[];
  source?: string;
  set?: number;
  strokes?: number;
  fade?: number | null;
};
type Open = (ids: string[]) => void;

export function DevelopmentChart({
  data,
  marks,
  endurance,
  open,
}: {
  data: SwimData;
  marks: Mark[];
  endurance: boolean;
  open: Open;
}) {
  const [hover, setHover] = useState<Mark>();
  const lo = stamp(data.previous.from),
    hi = stamp(data.current.to);
  const fmt = endurance ? metres : swimPace;
  const chart = marks
    .filter((p) => p.value != null)
    .map((p) => ({ ...p, x: stamp(p.day) }));
  const ticks = Array.from({ length: 6 }, (_, i) => lo + (i * (hi - lo)) / 5);
  const smooth = chart.some((p) => p.rolling != null);
  if (!chart.length)
    return (
      <Blank>
        {endurance
          ? "No continuous freestyle lengths in this period."
          : "No matching observations in this period."}
      </Blank>
    );
  return (
    <>
      <div className="chart-caption">
        <span>
          {endurance
            ? "Continuous freestyle · metres"
            : "Pace · min / 100 m · faster ↑"}
        </span>
        <span className="chart-key">
          <span>
            <i style={{ background: ink }} />
            {endurance
              ? "Daily longest"
              : marks[0]?.source
                ? "CSS update"
                : "Recorded set"}
          </span>
          {smooth && (
            <span>
              <b>―</b> Rolling median
            </span>
          )}
        </span>
      </div>
      <div className="performance-chart swim-development">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chart}
            margin={{ top: 12, right: 24, left: 0, bottom: 0 }}
          >
            <CartesianGrid {...grid} />
            <XAxis
              {...axis}
              type="number"
              domain={[lo, hi]}
              ticks={ticks}
              dataKey="x"
              minTickGap={16}
              tickFormatter={(v) =>
                dateText(
                  new Date(v).toISOString(),
                  data.weeks.length > 52
                    ? { month: "short", year: "2-digit" }
                    : undefined,
                )
              }
            />
            <YAxis
              {...axis}
              width={54}
              reversed={!endurance}
              domain={["auto", "auto"]}
              tickFormatter={(v) => (endurance ? num(v) : clock(v))}
            />
            <ReferenceLine
              x={stamp(data.current.from) - 43200000}
              stroke="var(--faint)"
              strokeDasharray="4 4"
            />
            {endurance && data.target != null && (
              <ReferenceLine
                y={data.target}
                ifOverflow="extendDomain"
                stroke={ink}
                strokeDasharray="5 5"
                label={{
                  value: metres(data.target) + " goal",
                  position: "insideTopRight",
                  fontSize: 12,
                  fill: ink,
                }}
              />
            )}
            <Tooltip
              {...tooltip}
              content={({ active, payload }) => {
                const p = hover ?? (payload?.[0]?.payload as Mark | undefined);
                if (!active || p?.value == null) return null;
                return (
                  <div className="effort-tooltip">
                    <small>
                      {full(p.day)}
                      {p.set ? " · Set " + p.set : ""}
                      {p.source ? " · " + label(p.source) : ""}
                    </small>
                    <b>{fmt(p.value)}</b>
                    {p.rolling != null && (
                      <small>Rolling median · {fmt(p.rolling)}</small>
                    )}
                    {p.strokes != null && (
                      <small>{num(p.strokes, " strokes/length", 1)}</small>
                    )}
                    {p.fade != null && (
                      <small>Pace fade · {num(p.fade, "%", 1)}</small>
                    )}
                  </div>
                );
              }}
            />
            <Scatter
              dataKey="value"
              fill={ink}
              fillOpacity={0.65}
              isAnimationActive={false}
              onMouseEnter={(_, i) => setHover(chart[i])}
              onMouseLeave={() => setHover(undefined)}
              onClick={(_, i) => {
                const p = chart[i];
                if (p.id) open([p.id]);
                else if (p.ids) open(p.ids);
              }}
            />
            {smooth && (
              <Line
                dataKey="rolling"
                pointerEvents="none"
                stroke={ink}
                strokeWidth={2.8}
                dot={{ r: 1.6 }}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

export function Efficiency({ group, open }: { group?: Interval; open: Open }) {
  const points = group?.points.filter((p) => p.strokes != null) ?? [];
  const first = points[0]?.day,
    last = points.at(-1)?.day;
  const chart = points.map((p) => {
    const f =
      first === last
        ? 1
        : (stamp(p.day) - stamp(first)) / (stamp(last!) - stamp(first));
    return {
      ...p,
      fill: `color-mix(in srgb, var(--swim-long) ${f * 100}%, var(--swim-short))`,
    };
  });
  const technique = group?.technique;
  return (
    <section className="panel swim-efficiency">
      <div className="section-title">
        <h2>Swimming efficiency</h2>
        {group && (
          <span>
            {group.event} · {group.condition}
          </span>
        )}
      </div>
      {chart.length ? (
        <>
          <div className="chart-caption">
            <span>Pace /100 m · faster ↑</span>
            <span className="swim-dates">
              {first !== last && (
                <>
                  {full(first)} <i />
                </>
              )}
              {full(last!)}
            </span>
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 20, left: 0, bottom: 4 }}>
                <CartesianGrid {...grid} />
                <XAxis
                  {...axis}
                  dataKey="strokes"
                  type="number"
                  domain={["auto", "auto"]}
                  tickFormatter={(v) => num(v, "", 1)}
                  minTickGap={15}
                />
                <YAxis
                  {...axis}
                  dataKey="value"
                  type="number"
                  width={54}
                  domain={["auto", "auto"]}
                  reversed
                  tickFormatter={clock}
                />
                <Tooltip
                  {...tooltip}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as SetPoint | undefined;
                    return active && p ? (
                      <div className="effort-tooltip">
                        <small>
                          {full(p.day)} · Set {p.set}
                        </small>
                        <b>{swimPace(p.value)}</b>
                        <small>
                          {num(p.strokes, " strokes/length", 1)} · SWOLF{" "}
                          {num(p.swolf, "", 1)}
                        </small>
                        <small>
                          {num(p.distancePerStroke, " m/stroke", 2)} ·{" "}
                          {num(p.strokeRate, " strokes/min", 1)}
                        </small>
                      </div>
                    ) : null;
                  }}
                />
                <Scatter
                  data={chart}
                  isAnimationActive={false}
                  onClick={(_, i) => open([chart[i].id])}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <small className="text-center">Average strokes per length</small>
          <div className="metrics">
            <Metric name="SWOLF" value={num(technique?.swolf, "", 1)} />
            <Metric
              name="Distance per stroke"
              value={num(technique?.distancePerStroke, " m", 2)}
            />
            <Metric
              name="Stroke rate"
              value={num(technique?.strokeRate, " /min", 1)}
            />
          </div>
          <details>
            <summary>Stroke measurements</summary>
            <p>
              Each dot is one set under the selected conditions, across all
              stroke counts. Values below the chart are medians of daily
              medians. SWOLF adds seconds and recorded strokes per length.
              Distance and rate use the watch’s stroke count.
            </p>
          </details>
        </>
      ) : (
        <Blank>
          No stroke counts for these sets. Choose another distance or rest
          group.
        </Blank>
      )}
    </section>
  );
}
