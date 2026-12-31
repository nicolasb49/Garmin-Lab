import {
  BarChart,
  Bar,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { axis, grid, tooltip } from "./components";
import { axisTime, color, dateText, duration, label, timeTicks } from "./model";

export default function VolumeChart({
  chart,
  groups,
  start,
}: {
  chart: { day: string; [key: string]: string | number }[];
  groups: string[];
  start?: string;
}) {
  const ticks = timeTicks(
    chart.map((row) => groups.reduce((s, k) => s + Number(row[k] ?? 0), 0)),
  );
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={chart}
          margin={{ top: 22, right: 14, left: 0, bottom: 3 }}
        >
          <CartesianGrid {...grid} />
          <XAxis
            {...axis}
            dataKey="day"
            tickFormatter={(d) =>
              dateText(d, start ? undefined : { weekday: "short" })
            }
            minTickGap={12}
          />
          <YAxis
            {...axis}
            width={48}
            ticks={ticks}
            domain={[0, ticks[ticks.length - 1]]}
            tickFormatter={axisTime}
          />
          <Tooltip
            {...tooltip}
            formatter={(v, k) => [duration(Number(v)), label(String(k))]}
            labelFormatter={(v) =>
              (start ? "7 days from " : "") + dateText(String(v))
            }
          />
          {start && (
            <ReferenceLine
              x={start}
              position="start"
              stroke="var(--faint)"
              strokeDasharray="3 4"
              label={{
                value: "Recent window →",
                position: "top",
                fontSize: 12,
                fill: "var(--muted)",
              }}
            />
          )}
          {groups.map((k) => (
            <Bar
              key={k}
              dataKey={k}
              stackId="time"
              fill={color(k)}
              stroke="var(--surface)"
              isAnimationActive={false}
              maxBarSize={38}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
