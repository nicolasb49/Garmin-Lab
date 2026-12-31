import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { clock, color, dateText, num, type View } from "./model";
import { axis, grid, tooltip } from "./components";
import {
  type LevelRun,
  type RunningLevel,
  levelNote,
  levelTitle,
} from "./runData";
import { useLocalData } from "./useRecovery";
import "./runningLevel.css";

const DAY = 86400000;
const stamp = (day: string) => Date.parse(day + "T00:00:00Z");
const dayText = (x: number) => dateText(new Date(x).toISOString());

// Whole steps of 10, 15, 20 or 30 seconds that enclose every run.
function paceTicks(values: number[]) {
  const low = Math.min(...values),
    high = Math.max(...values);
  const step = [10, 15, 20, 30, 60].find((s) => (high - low) / s <= 4) ?? 120;
  const first = Math.floor(low / step) * step;
  const count = Math.max(1, Math.ceil((high - first) / step));
  return Array.from({ length: count + 1 }, (_, i) => first + i * step);
}

function LevelChart({ data, view }: { data: RunningLevel; view: View }) {
  const { runs, windows, back, pause, highlight: h } = data;
  const ink = color("running");
  // With the time of day, two runs on one date stay two dots.
  const points = runs.map((r) => ({ ...r, x: Date.parse(r.start + "Z") }));
  const end = stamp(windows[1].to);
  const start = Math.min(points[0].x, end - 41 * DAY) - 2 * DAY;
  const ticks = paceTicks(runs.map((r) => r.value));
  const levels = [
    { ...windows[0], value: h.previous },
    { ...windows[1], value: h.current },
  ];
  const open = (id?: string) => {
    const run = view.activities.find((a) => a.id === id);
    if (run) view.open([run]);
  };
  return (
    <div className="performance-chart level-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={points}
          margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
          onClick={(state) =>
            open(points.find((p) => p.x === Number(state.activeLabel))?.id)
          }
        >
          <CartesianGrid {...grid} />
          <XAxis
            {...axis}
            dataKey="x"
            type="number"
            domain={[start, end + 2 * DAY]}
            ticks={Array.from(
              { length: 5 },
              (_, i) => start + ((i + 0.5) * (end - start)) / 5,
            )}
            tickFormatter={dayText}
            minTickGap={10}
          />
          <YAxis
            {...axis}
            width={50}
            reversed
            domain={[ticks[0], ticks[ticks.length - 1]]}
            ticks={ticks}
            tickFormatter={(v) => clock(v)}
          />
          {pause && (
            <ReferenceArea
              x1={stamp(pause.last) + DAY}
              x2={stamp(pause.day)}
              fill="var(--soft)"
              stroke="none"
              label={{
                value: pause.gap + " days without a run",
                fill: "var(--muted)",
                fontSize: 12,
              }}
            />
          )}
          {levels.map(({ from, to, range, value }) => {
            if (!range) return null;
            // From the first to the last run behind it, never into a break.
            const inside = runs.filter((r) => r.day >= from && r.day <= to);
            const x1 = stamp(inside[0].day),
              x2 = stamp(inside[inside.length - 1].day) + DAY;
            return [
              <ReferenceArea
                key={from + "range"}
                x1={x1}
                x2={x2}
                y1={range[0]}
                y2={range[1]}
                fill={ink}
                fillOpacity={0.14}
                stroke="none"
              />,
              <ReferenceLine
                key={from}
                segment={[
                  { x: x1, y: value! },
                  { x: x2, y: value! },
                ]}
                stroke="var(--dim)"
                strokeWidth={1.6}
                strokeDasharray="6 4"
              />,
            ];
          })}
          <Tooltip
            {...tooltip}
            content={({ active, payload }) => {
              const run = payload?.[0]?.payload as LevelRun | undefined;
              return active && run ? (
                <div className="effort-tooltip">
                  <small>{dateText(run.day, { dateStyle: "medium" })}</small>
                  <b>
                    {clock(run.value)} /km at {data.bpm} bpm
                  </b>
                  <small>
                    Ran {clock(run.pace)} /km at {num(run.hr, " bpm")} for{" "}
                    {run.minutes} steady minutes
                  </small>
                </div>
              ) : null;
            }}
          />
          <Line
            dataKey="value"
            strokeOpacity={0}
            dot={{
              fill: ink,
              stroke: "var(--surface)",
              strokeOpacity: 1,
              strokeWidth: 1.5,
              r: 5,
            }}
            activeDot={{ r: 6, fill: ink }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
      {back && <span className="sr-only">{levelTitle(data)}</span>}
    </div>
  );
}

// Whether runs got faster at the same effort. Recorded pace alone also rises with effort.
export function RunningLevelPanel({ view }: { view: View }) {
  const { data } = useLocalData<RunningLevel | null>(
    "progress/running",
    view.activities,
  );
  if (!data) return null;
  const { bpm, highlight: h } = data;
  return (
    <section className="panel running-level">
      <h2>Pace at the same heart rate</h2>
      <strong>{levelTitle(data)}</strong>
      <p>
        {h.delta != null && (
          <>
            <b>
              {clock(h.previous)} → {clock(h.current)} /km
            </b>{" "}
            at {bpm} bpm.{" "}
          </>
        )}
        {levelNote(data)}
      </p>
      <LevelChart data={data} view={view} />
      <small>
        Each dot is one run converted to {bpm} bpm, higher is faster.
        {data.windows.some((w) => w.range) &&
          " Dashed lines are medians, bands the middle half."}
      </small>
      <details>
        <summary>How runs compare</summary>
        <p>
          A faster run can simply be a harder one. So every run is converted to
          an estimated pace at {bpm} bpm, using your heart rate above resting.
          Only steady, near-level stretches of five minutes count, after the
          first ten minutes. Treadmill runs are left out.
        </p>
        <p>
          A verdict needs three days on both sides at similar heart rates, a
          change of 3% and a median outside the middle half of the earlier runs.
          Heat, tiredness or a wrong wrist reading can still move a single run.
        </p>
      </details>
    </section>
  );
}
