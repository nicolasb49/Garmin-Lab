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
import { color, dateText, num, type View } from "./model";
import { axis, grid, tooltip } from "./components";
import {
  type EffortHistory,
  type EffortSession,
  type EffortSport,
  effortNote,
  effortTitle,
  effortValue,
  heartRate,
  measured,
  sessionWords,
} from "./effortData";
import { useLocalData } from "./useRecovery";
import "./sameEffort.css";

const DAY = 86400000;
const stamp = (day: string) => Date.parse(day + "T00:00:00Z");
const dayText = (x: number) => dateText(new Date(x).toISOString());

// Whole steps that enclose every session.
function valueTicks(values: number[], steps: number[]) {
  const low = Math.min(...values),
    high = Math.max(...values);
  const step = steps.find((s) => (high - low) / s <= 4) ?? 120;
  const first = Math.floor(low / step) * step;
  const count = Math.max(1, Math.ceil((high - first) / step));
  return Array.from({ length: count + 1 }, (_, i) => first + i * step);
}

function EffortChart({ data, view }: { data: EffortHistory; view: View }) {
  const { sport, sessions, windows, pause, highlight: h } = data;
  const { one, many } = sessionWords(sport);
  const watts = sport === "cycling";
  const ink = color(sport);
  // With the time of day, two sessions on one date stay two dots.
  const points = sessions.map((r) => ({ ...r, x: Date.parse(r.start + "Z") }));
  const end = stamp(windows[1].to);
  const start = Math.min(points[0].x, end - 41 * DAY) - 2 * DAY;
  const ticks = valueTicks(
    sessions.map((r) => r.value),
    watts ? [5, 10, 20, 25, 50, 100] : [5, 10, 15, 20, 30, 60],
  );
  const levels = [
    { ...windows[0], value: h.previous },
    { ...windows[1], value: h.current },
  ];
  const open = (id?: string) => {
    const run = view.activities.find((a) => a.id === id);
    if (run) view.open([run]);
  };
  return (
    <div className="performance-chart same-effort-chart">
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
            reversed={!watts}
            domain={[ticks[0], ticks[ticks.length - 1]]}
            ticks={ticks}
            tickFormatter={(v) => effortValue(v, sport, true)}
          />
          {pause && (
            <ReferenceArea
              x1={stamp(pause.last) + DAY}
              x2={pause.day ? stamp(pause.day) : end + 2 * DAY}
              fill="var(--soft)"
              stroke="none"
              label={{
                value: `${pause.gap} days without a ${one}`,
                fill: "var(--muted)",
                fontSize: 12,
              }}
            />
          )}
          {levels.map(({ from, to, range, value }) => {
            if (!range) return null;
            // From the first to the last run behind it, never into a break.
            const inside = sessions.filter((r) => r.day >= from && r.day <= to);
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
              const run = payload?.[0]?.payload as EffortSession | undefined;
              return active && run ? (
                <div className="effort-tooltip">
                  <small>{dateText(run.day, { dateStyle: "medium" })}</small>
                  <b>
                    {effortValue(run.value, sport)} at {heartRate(data)}
                  </b>
                  <small>
                    {sport === "swimming"
                      ? `${run.count} ${run.count === 1 ? "set" : "sets"} at ${num(run.hr, " bpm")} on average`
                      : `Recorded ${effortValue(run.recorded, sport)} at ${num(run.hr, " bpm")} for ${5 * run.count} steady minutes`}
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
      <span className="sr-only">
        {sessions.length} {sessions.length === 1 ? one : many}
      </span>
    </div>
  );
}

// Whether sessions got better at the same effort. A recorded pace also rises with effort.
export function SameEffortPanel({
  sport,
  view,
}: {
  sport: EffortSport;
  view: View;
}) {
  const { data } = useLocalData<EffortHistory | null>(
    "progress/effort?sport=" + sport,
    view.activities,
  );
  if (!data) return null;
  const { bpm, match, pause, highlight: h } = data;
  const { one, day } = sessionWords(sport);
  const at = heartRate(data);
  const idle = pause && !pause.day;
  const swim = sport === "swimming";
  const place = match.indoor ? "indoor " : "";
  return (
    <section className="panel same-effort">
      <h2>{measured(sport)} at the same heart rate</h2>
      <strong>{effortTitle(data)}</strong>
      <p>
        {h.delta != null ? (
          <>
            <b>
              {effortValue(h.previous!, sport, true)} →{" "}
              {effortValue(h.current!, sport)}
            </b>{" "}
            {swim && `in ${match.distance} m sets `}at {at}.{" "}
          </>
        ) : (
          idle &&
          h.before >= h.window && (
            <>
              Before that <b>{effortValue(h.previous!, sport)}</b> at {at}, from{" "}
              {h.before} {day}s.{" "}
            </>
          )
        )}
        {effortNote(data)}
      </p>
      <EffortChart data={data} view={view} />
      <small>
        {swim
          ? `Each dot is one swim, the median of its ${match.distance} m freestyle sets at ${at} in a ${match.pool} m pool.`
          : `Each dot is one ${place}${one} converted to ${at}.`}{" "}
        Higher is {sport === "cycling" ? "stronger" : "faster"}.
        {data.windows.some((w) => w.range) &&
          " Dashed lines are medians, bands the middle half."}
      </small>
      <details>
        <summary>How {sessionWords(sport).many} compare</summary>
        {swim ? (
          <p>
            A faster swim can simply be a harder one. Heart rate lags behind
            short sets, so paces are not converted. Only sets of the same
            distance, in the same pool and with an average within {data.reach}{" "}
            bpm of your usual {bpm} count, after rests of up to two minutes.
            Heart rate from the wrist is less reliable in water, and fins or a
            pull buoy make sets faster. You can exclude such sets in the
            training journal of a swim.
          </p>
        ) : (
          <p>
            {sport === "running"
              ? "A faster run can simply be a harder one. So every run is converted to an estimated pace "
              : "More watts can simply mean a harder ride. So every ride is converted to an estimated power "}
            at {bpm} bpm, using your heart rate above resting. Only steady
            {sport === "running" && ", near-level"} stretches of five minutes
            count, after the first ten minutes.{" "}
            {sport === "running"
              ? "Treadmill runs are left out."
              : "Indoor and outdoor rides are never mixed. The kind with more comparable days counts."}
          </p>
        )}
        <p>
          A verdict needs {h.window} days on both sides at similar heart rates,
          a change of 3% and a median outside the middle half of the earlier{" "}
          {day}s. Heat, tiredness or a wrong reading can still move a single{" "}
          {one}.
        </p>
      </details>
    </section>
  );
}
