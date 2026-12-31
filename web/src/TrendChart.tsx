import { useState } from "react";
import {
  axisTime,
  num,
  clock,
  duration,
  dist,
  dateText,
  timeTicks,
} from "./model";
import { axis, grid, tooltip, Blank } from "./components";
import {
  CartesianGrid,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
export type Point = { day: string; [key: string]: string | number | null };
const names: Record<string, string> = {
  duration: "Training time",
  distance: "Distance",
  hr: "Heart rate · bpm",
  pace: "Pace · min/km",
  swimPace: "Active pace · min/100 m",
  swimSpeed: "Active speed · m/s",
  activeTime: "Active swim",
  restTime: "Rest & pauses",
  elapsedTime: "Elapsed time",
  kph: "Speed · km/h",
  power: "Power · W",
  count: "Sessions",
  sets: "Working sets",
  volume: "External volume · kg·reps",
  reps: "Reps",
  load: "HR zone load · calculated · AU",
  garminLoad: "Garmin load · estimated",
  sleep: "Sleep",
  battery: "Body Battery · Garmin estimate",
  hrv: "Overnight HRV · ms",
  resting: "Resting HR · bpm",
  vo2: "VO₂ max · estimated",
};
const fmt = (key: string, n: number) =>
  ["duration", "sleep", "activeTime", "elapsedTime", "restTime"].includes(key)
    ? duration(n)
    : key === "distance"
      ? dist(n)
      : key === "pace" || key === "swimPace"
        ? clock(n)
        : num(n, "", key === "swimSpeed" ? 2 : 1);
export default function TrendChart({
  data,
  title,
  keys,
  lineColor,
  daily = false,
  measure,
}: {
  daily?: boolean;
  data: Point[];
  title: string;
  keys: string[];
  lineColor: string;
  measure?: {
    key: string;
    name: string;
    compare: boolean;
    inspect: (day: string) => void;
  };
}) {
  const [chosen, setChosen] = useState("");
  const present = keys.filter((k) => data.some((d) => d[k] != null));
  const key = measure?.key ?? (present.includes(chosen) ? chosen : present[0]);
  const baseline = measure && data.some((row) => row.baseline != null);
  const scale = key?.startsWith("symptom-")
    ? [0, 2, 4, 6, 8, 10]
    : ["fatigue", "wellbeing"].includes(key)
      ? [1, 2, 3, 4, 5]
      : undefined;
  const bars = [
    "duration",
    "activeTime",
    "elapsedTime",
    "restTime",
    "distance",
    "load",
    "garminLoad",
    "sets",
    "volume",
    "count",
    "reps",
  ].includes(key);
  const hours =
    bars && ["duration", "activeTime", "elapsedTime", "restTime"].includes(key)
      ? timeTicks(data.map((d) => d[key] as number | null))
      : undefined;
  return (
    <section className="trend">
      {!measure && (
        <div className="section-title flex-wrap">
          <h2>{title}</h2>
          {key && (
            <select
              aria-label={title}
              value={key}
              onChange={(e) => setChosen(e.target.value)}
            >
              {present.map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {!key || !present.length ? (
        <Blank>No measurements in this period.</Blank>
      ) : (
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
              throttledEvents={measure ? [] : undefined}
              onClick={
                measure
                  ? (state) => {
                      if (typeof state.activeLabel === "string")
                        measure.inspect(state.activeLabel);
                    }
                  : undefined
              }
              syncId={measure?.compare ? "recovery" : undefined}
              margin={{ top: 8, right: 18, bottom: 3, left: 3 }}
            >
              <XAxis
                {...axis}
                dataKey="day"
                scale={measure ? "band" : "auto"}
                tickFormatter={(v) =>
                  dateText(
                    v,
                    data.length > 52
                      ? { month: "short", year: "2-digit" }
                      : undefined,
                  )
                }
                minTickGap={18}
              />
              <YAxis
                {...axis}
                domain={
                  scale
                    ? [scale[0], scale[scale.length - 1]]
                    : hours
                      ? [0, hours[hours.length - 1]]
                      : bars
                        ? [0, "auto"]
                        : ["auto", "auto"]
                }
                ticks={scale ?? hours}
                reversed={key === "pace" || key === "swimPace"}
                allowDecimals={!["count", "reps", "sets"].includes(key)}
                width={70}
                tickFormatter={(v) => (hours ? axisTime(v) : fmt(key, v))}
              />
              <CartesianGrid {...grid} />
              <Tooltip
                {...tooltip}
                labelFormatter={(v) =>
                  (daily ? "" : "Week of ") +
                  dateText(String(v), {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                }
                formatter={(v, k) => [
                  fmt(key, Number(v)),
                  k === "baseline"
                    ? "14-day average"
                    : (measure?.name ?? names[key]),
                ]}
              />
              {baseline && (
                <Line
                  dataKey="baseline"
                  stroke="var(--faint)"
                  strokeDasharray="5 4"
                  strokeWidth={1.6}
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              {bars ? (
                <Bar
                  dataKey={key}
                  fill={lineColor}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={38}
                  isAnimationActive={false}
                />
              ) : (
                <Line
                  dataKey={key}
                  stroke={lineColor}
                  strokeWidth={2}
                  dot={{ r: 2 }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
