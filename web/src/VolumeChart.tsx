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
import { color, dateText, duration, label } from "./model";

export default function VolumeChart({
  chart,
  groups,
  start,
}: {
  chart: { day: string; [key: string]: string | number }[];
  groups: string[];
  start?: string;
}) {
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
          <YAxis {...axis} width={57} tickFormatter={(v) => duration(v)} />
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
              stroke="#818b8f"
              strokeDasharray="3 4"
              label={{
                value: "Recent window →",
                position: "top",
                fontSize: 10,
                fill: "#576987",
              }}
            />
          )}
          {groups.map((k) => (
            <Bar
              key={k}
              dataKey={k}
              stackId="time"
              fill={color(k)}
              isAnimationActive={false}
              maxBarSize={38}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
