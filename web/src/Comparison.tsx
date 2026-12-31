import { useEffect, useState } from "react";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  Scatter,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowUpRight, Columns2 } from "lucide-react";
import {
  type Activity,
  type Actions,
  api,
  clock,
  color,
  dateText,
  num,
  originLabel,
} from "./model";
import { axis, grid, tooltip, Blank, Metric } from "./components";
import { matchingDays } from "./ProgressUI";

type Effort = {
  day: string;
  id: string;
  value: number;
  offset?: number;
  effort?: number;
  temperature?: number;
  rest?: number;
  set?: number;
  strokes?: number;
  swolf?: number;
  sets?: number;
  reps?: number;
  weight?: number;
};
type Group = {
  category: "performance" | "efficiency" | "volume";
  event: string;
  condition: string;
  unit: string;
  points: Effort[];
  daily: { day: string; median: number | null }[];
  window: number;
  sessions: number;
  latest: number;
  change: number | null;
  before: number;
  after: number;
  best: number;
};
type Half = {
  day: string;
  id: string;
  first: { value: number; hr: number };
  second: { value: number; hr: number };
  hrChange: number;
  outputChange: number;
  start: number;
  minutes: number;
};
type Result = {
  halves: Half[];
  total: number;
  eligible: number;
  excluded: Record<string, number>;
  groups: Group[];
  records?: Record<string, Record<string, Effort>>;
};
type Props = Pick<Actions, "open"> & {
  sport: string;
  weeks: string;
  mode: "progress" | "efficiency";
  initial?: { event: string; condition: string };
  activities: Activity[];
};
const units: Record<string, string> = {
  time: "Time",
  pace: "Pace / km",
  swim: "Pace / 100 m",
  watts: "Power",
  kg: "Weight",
  sets: "Sets",
  reps: "Reps",
  volume: "Volume",
  estimated: "Estimated 1RM",
  bodyReps: "Bodyweight reps",
};
const suffix: Record<string, string> = {
  watts: " W",
  kg: " kg",
  sets: " sets",
  reps: " reps",
  volume: " kg·reps",
  estimated: " kg",
  bodyReps: " reps",
  swim: " /100 m",
  pace: " /km",
};
const timeUnit = (unit: string) => ["swim", "pace", "time"].includes(unit);
function signed(v: number, unit: string) {
  const rounded = Math.abs(v) < 0.05 ? 0 : v;
  return (rounded > 0 ? "+" : "") + num(rounded, unit, 1);
}
function format(v: number, unit: string, short = false) {
  const text = timeUnit(unit) ? clock(v) : num(v, "", 1);
  return text + (short ? "" : (suffix[unit] ?? ""));
}
const methods: Record<string, string> = {
  running:
    "Fastest continuous 5 km and 10 km per run. Uses recorded distance and interpolates the finish between samples. Activity type and whole-run climbing per km define the groups. Route and wind can still vary.",
  cycling:
    "Highest time-weighted power over continuous 5, 20 and 60 minute windows. Zero watts count. Any missing power invalidates the window. Ride types are kept separate.",
  swimming:
    "Continuous sets of the same distance, stroke and pool length, matched by preceding idle time. Opening sets stand alone. Mixed strokes, drills, unknown breaks and rests over two minutes are excluded. SWOLF is mean seconds plus strokes per length.",
  strength:
    "Totals use working sets with recorded reps. Volume sums kg × reps when each external load is known. Bodyweight sets count toward reps and sets only. Estimated 1RM uses the Epley formula for weighted sets of 2–10 reps marked RPE 9–10 or RIR 0–1. It is an estimate, separate from a recorded lift.",
};
const groupName: Record<string, string> = {
  running: "Distance",
  cycling: "Power window",
  swimming: "Set distance & stroke",
  strength: "Exercise",
};
const unitOfEffort: Record<string, string> = {
  running: "bpm",
  cycling: "bpm",
  swimming: "strokes/length",
  strength: "reps",
};
const ts = (day: string) => Date.parse(day + "T00:00:00Z");
const dayOf = (x: number) =>
  dateText(new Date(x).toISOString(), {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
function EffortChart({
  group: g,
  sport,
  efficiency,
  peers,
  inspect,
}: {
  group: Group;
  sport: string;
  efficiency: boolean;
  peers: Group[];
  inspect: (id: string) => void;
}) {
  const [scatter, setScatter] = useState(false);
  const [hovered, setHovered] = useState<Effort>();
  const daily = new Map(g.daily.map((d) => [d.day, d.median]));
  const samples = scatter ? peers.flatMap((p) => p.points) : g.points;
  const data = samples.map((p, i) => ({
    ...p,
    x: scatter ? p.effort : ts(p.day),
    median: samples[i - 1]?.day !== p.day ? daily.get(p.day) : null,
  }));
  const x = data.map((d) => d.x as number),
    lo = Math.min(...x),
    hi = Math.max(...x);
  const pad = lo === hi ? (scatter ? 1 : 86400000) : (hi - lo) * 0.025;
  const c = color(sport),
    hasMedian = g.daily.length >= g.window && !scatter;
  return (
    <div className="effort-chart">
      <div className="section-title flex-wrap">
        <div className="chart-key">
          <span>
            <i style={{ background: c }} />{" "}
            {scatter
              ? "All matching effort bands"
              : g.unit === "estimated"
                ? "Estimated 1RM"
                : "Recorded efforts"}
          </span>
          {hasMedian && (
            <span>
              <b>―</b> {g.window} matching days · median
            </span>
          )}
        </div>
        {efficiency && (
          <div className="switch">
            <button aria-pressed={!scatter} onClick={() => setScatter(false)}>
              Over time
            </button>
            <button aria-pressed={scatter} onClick={() => setScatter(true)}>
              By {unitOfEffort[sport]}
            </button>
          </div>
        )}
      </div>
      {scatter && (
        <small>
          Horizontal axis · {unitOfEffort[sport]} across all {peers.length}{" "}
          bands with the same conditions. The summary and table use the selected
          band.
        </small>
      )}
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 28, bottom: 3, left: 0 }}
          >
            <CartesianGrid {...grid} />
            <XAxis
              {...axis}
              type="number"
              scale="linear"
              dataKey="x"
              domain={[lo - pad, hi + pad]}
              ticks={
                lo === hi
                  ? [lo]
                  : scatter
                    ? undefined
                    : [...new Set(x)].filter(
                        (_, i, a) => i % Math.ceil(a.length / 6) === 0,
                      )
              }
              tickFormatter={(v) => (scatter ? num(v, "", 1) : dayOf(v))}
              minTickGap={18}
            />
            <YAxis
              {...axis}
              reversed={timeUnit(g.unit)}
              tickFormatter={(v) => format(Number(v), g.unit, true)}
              domain={["auto", "auto"]}
              width={66}
            />
            <Tooltip
              {...tooltip}
              content={({ active, payload }) => {
                const p =
                  hovered ?? (payload?.[0]?.payload as Effort | undefined);
                return active && p ? (
                  <div className="effort-tooltip">
                    <small>
                      {dayOf(ts(p.day))}{" "}
                      {p.offset != null ? " · " + clock(p.offset) : ""}
                    </small>
                    <b>{format(p.value, g.unit)}</b>
                    {p.effort != null && (
                      <small>
                        {num(p.effort, " " + unitOfEffort[sport], 1)}
                      </small>
                    )}
                    {!scatter && daily.get(p.day) != null && (
                      <small>
                        Median · {format(daily.get(p.day)!, g.unit)}
                      </small>
                    )}
                  </div>
                ) : null;
              }}
            />
            {hasMedian && (
              <Line
                dataKey="median"
                isAnimationActive={false}
                strokeWidth={2}
                dot={{ r: 2 }}
                stroke="var(--bright)"
                connectNulls
              />
            )}
            <Scatter
              isAnimationActive={false}
              dataKey="value"
              cursor="pointer"
              onMouseEnter={(_, i) => setHovered(samples[i])}
              onMouseLeave={() => setHovered(undefined)}
              onClick={(_, i) => inspect(samples[i].id)}
              fill={c}
              fillOpacity={0.84}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
function PointTable({
  g,
  activities,
  open,
  sport,
  mode,
}: Props & { g: Group }) {
  const [ids, setIds] = useState<string[]>([]);
  const byId = new Map(activities.map((a) => [a.id, a]));
  const selected = ids
    .map((id) => byId.get(id))
    .filter((a): a is Activity => !!a);
  const fields: [keyof Effort, string, string][] = [
    ["offset", "Start", ""],
    [
      "effort",
      ["cycling", "running"].includes(sport) ? "Avg HR" : unitOfEffort[sport],
      ["cycling", "running"].includes(sport) ? " bpm" : "",
    ],
    ["rest", "Prior rest", ""],
    ["strokes", "Strokes / length", ""],
    ["swolf", "SWOLF", ""],
    ["sets", "Sets", ""],
    ["reps", "Reps", ""],
    ["weight", "Max load", " kg"],
    ["temperature", "Device", " °C"],
  ];
  const columns = fields.filter(
    ([k]) =>
      k !== g.unit &&
      !(mode === "efficiency" && k === "strokes") &&
      g.points.some((p) => p[k] != null),
  );
  return (
    <section>
      <div className="section-title flex-wrap">
        {g.sessions >= 2 && (
          <button
            className="secondary"
            disabled={selected.length !== 2}
            onClick={() => open(selected)}
          >
            <Columns2 /> Compare {ids.length}/2
          </button>
        )}
      </div>
      <div className="tablewrap matched-list">
        <table>
          <thead>
            <tr>
              {g.sessions >= 2 && <th>Pick</th>}
              <th>Session</th>
              <th>{units[g.unit]}</th>
              {columns.map(([k, label]) => (
                <th key={k}>{label}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {[...g.points].reverse().map((p, i) => {
              const a = byId.get(p.id);
              if (!a) return null;
              return (
                <tr key={i} onClick={() => open([a])}>
                  {g.sessions >= 2 && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={"Pick " + a.name}
                        checked={ids.includes(a.id)}
                        disabled={ids.length === 2 && !ids.includes(a.id)}
                        onChange={() =>
                          setIds(
                            ids.includes(a.id)
                              ? ids.filter((id) => id !== a.id)
                              : [...ids, a.id],
                          )
                        }
                      />
                    </td>
                  )}
                  <td>
                    <button className="text-left">
                      <b className="block truncate">{a.name}</b>
                      <small>
                        {dayOf(ts(p.day))}
                        {a.origin !== "garmin" && " · " + originLabel(a)}
                        {p.set ? " · Set " + p.set : ""}
                      </small>
                    </button>
                  </td>
                  <td className="font-semibold">{format(p.value, g.unit)}</td>
                  {columns.map(([k, , unit]) => (
                    <td key={k}>
                      {k === "offset" || k === "rest"
                        ? clock(p[k])
                        : num(p[k] as number, unit, 1)}
                    </td>
                  ))}
                  <td>
                    <ArrowUpRight size={14} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function Halves({
  rows,
  sport,
  activities,
  open,
}: {
  rows: Half[];
  sport: string;
  activities: Activity[];
  open: Actions["open"];
}) {
  const unit = sport === "running" ? "pace" : "watts";
  return (
    <section>
      <div className="section-title flex-wrap">
        <small>{rows.length} steady sessions · all HR bands</small>
      </div>
      {!rows.length ? (
        <Blank>
          No 20-minute steady section with uninterrupted measurements.
        </Blank>
      ) : (
        <div className="tablewrap matched-list halves">
          <table>
            <thead>
              <tr>
                <th>Session</th>
                <th>First</th>
                <th>Second</th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((r) => {
                const a = activities.find((x) => x.id === r.id);
                return (
                  a && (
                    <tr key={r.id} onClick={() => open([a])}>
                      <td>
                        <button className="text-left">
                          <b>{dayOf(ts(r.day))}</b>
                          <small>
                            {r.minutes} min · {clock(r.start)}
                          </small>
                        </button>
                      </td>
                      {[r.first, r.second].map((h, i) => (
                        <td key={i}>
                          {format(h.value, unit)}
                          <small>{num(h.hr, " bpm", 1)}</small>
                        </td>
                      ))}
                      <td>
                        {signed(r.outputChange, "%")}
                        <small>{signed(r.hrChange, " bpm")}</small>
                      </td>
                    </tr>
                  )
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <small>
        Change shows {sport === "running" ? "speed" : "power"} and HR in the
        second half relative to the first. Each row gives the duration and start
        of the longest steady stretch after warm-up. Each 5-minute block stays
        within 10% of the first block’s output.
      </small>
    </section>
  );
}
export default function Comparison(props: Props) {
  const { mode, sport, weeks, activities } = props;
  const [result, setResult] = useState<Result>(),
    [error, setError] = useState(""),
    [event, setEvent] = useState(props.initial?.event ?? ""),
    [condition, setCondition] = useState(props.initial?.condition ?? "");
  const efficiency = mode === "efficiency";
  const endurance = sport === "running" || sport === "cycling";
  const [temp, setTemp] = useState(false);
  useEffect(() => {
    let stale = false;
    setResult(undefined);
    setError("");
    api<Result>(
      "comparison?mode=" +
        mode +
        "&sport=" +
        sport +
        "&weeks=" +
        weeks +
        "&match_temperature=" +
        temp,
    )
      .then((r) => {
        if (!stale) {
          setResult(r);
          setError("");
        }
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [mode, weeks, sport, activities, temp]);
  if (error) return <p role="alert">{error}</p>;
  if (!result) return <p className="py-8">Checking comparable efforts…</p>;
  const { groups, total, eligible, excluded } = result;
  const events = Array.from(new Set(groups.map((g) => g.event)));
  const current = events.includes(event) ? event : events[0];
  const matches = groups.filter((g) => g.event === current);
  const g = matches.find((g) => g.condition === condition) ?? matches[0];
  const key = weeks + "|" + current + "|" + g?.condition;
  const peers = groups.filter((p) =>
    endurance
      ? p.condition === g?.condition
      : p.event === current &&
        (sport === "strength" ||
          p.condition.split(" · ").slice(0, 2).join() ===
            g?.condition.split(" · ").slice(0, 2).join()),
  );
  const peerIds = new Set(
    efficiency && endurance
      ? peers.flatMap((p) => p.points.map((r) => r.id))
      : [],
  );
  const caption = efficiency
    ? endurance
      ? "Steady 5-minute efforts at similar heart rates"
      : sport === "swimming"
        ? "Swim pace at similar stroke counts"
        : "Load for the same exercise and rep count"
    : (
        {
          running: "Fastest continuous 5 and 10 km efforts",
          cycling: "Best continuous 5, 20 and 60 minute power",
          swimming: "Pool sets matched by stroke, distance and recovery",
          strength: "Work performed per exercise",
        } as Record<string, string>
      )[sport];
  return (
    <div className="compare-view">
      <div className="section-title flex-wrap">
        <h3>{caption}</h3>
        {endurance && (
          <label className="match-temp">
            <input
              type="checkbox"
              checked={temp}
              onChange={(e) => {
                setCondition("");
                setTemp(e.target.checked);
              }}
            />
            Group by device temperature
          </label>
        )}
      </div>
      <div className="analysis-controls">
        {g && (
          <>
            <label>
              {efficiency && endurance
                ? "Average heart rate"
                : groupName[sport]}
              <select
                aria-label="Benchmark"
                value={current}
                onChange={(e) => {
                  setEvent(e.target.value);
                  setCondition("");
                }}
              >
                {events.map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
            </label>
            <label>
              {sport === "strength" && !efficiency
                ? "Measure"
                : "Comparison group"}
              <select
                aria-label="Comparison group"
                value={g.condition}
                onChange={(e) => setCondition(e.target.value)}
              >
                {matches.map((m) => (
                  <option key={m.condition} value={m.condition}>
                    {m.condition} · {m.daily.length}{" "}
                    {m.daily.length === 1 ? "day" : "days"}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {g ? (
        <>
          <div className="metrics analysis-metrics">
            <Metric
              name={"Latest · " + units[g.unit]}
              value={format(g.latest, g.unit)}
              hint={
                (g.category === "volume" ? "Daily total · " : "Median · ") +
                dayOf(ts(g.daily.at(-1)!.day))
              }
            />
            <Metric
              name={
                g.category === "volume"
                  ? "Highest session total"
                  : "Best in period"
              }
              value={format(g.best, g.unit)}
              hint={
                timeUnit(g.unit)
                  ? "Lower is faster"
                  : g.unit === "estimated"
                    ? "Highest estimate"
                    : "Highest recorded"
              }
            />
            <Metric
              name={timeUnit(g.unit) ? "Time change" : "Median change"}
              value={
                g.change == null
                  ? "—"
                  : g.change === 0
                    ? "Unchanged"
                    : Math.abs(g.change) < 0.05
                      ? "<0.05%"
                      : signed(g.change, "%")
              }
              hint={
                g.change == null
                  ? `Needs ${g.window} days per half`
                  : matchingDays(g)
              }
            />
            <Metric
              name="Matching days"
              value={g.daily.length}
              hint={
                g.points.length +
                (g.points.length === 1 ? " effort · " : " efforts · ") +
                g.sessions +
                " of " +
                total +
                " sessions"
              }
            />
          </div>
          {g.category === "volume" && (
            <p>
              Daily totals describe training volume. Compare weight at fixed
              reps to assess strength.
            </p>
          )}
          {sport === "swimming" && (
            <p>
              Pace varies with effort and equipment. You can exclude easy swims
              or individual sets with fins in the training journal.
            </p>
          )}
          <EffortChart
            key={key}
            group={g}
            sport={sport}
            efficiency={efficiency}
            peers={peers}
            inspect={(id) => {
              const activity = activities.find((a) => a.id === id);
              if (activity) props.open([activity]);
            }}
          />
        </>
      ) : (
        <Blank>
          {total
            ? "No comparable efforts in this period. Try a longer range."
            : "No sessions for this sport in the selected weeks."}
        </Blank>
      )}
      {g &&
        result.records?.[current] &&
        Object.keys(result.records[current]).length > 0 && (
          <details className="record-list">
            <summary>Personal records · all time</summary>
            {Object.entries(result.records[current]).map(([unit, p]) => {
              const activity = activities.find((a) => a.id === p.id);
              return (
                <button
                  className="listrow"
                  key={unit}
                  disabled={!activity}
                  onClick={() => activity && props.open([activity])}
                >
                  <span className="flex-1">
                    {unit === "kg" ? "Heaviest lift" : units[unit]}
                    <small>
                      {dayOf(ts(p.day))}
                      {p.weight != null
                        ? " · " + num(p.weight, " kg", 2) + " × " + p.reps
                        : ""}
                    </small>
                  </span>
                  <b>{format(p.value, unit)}</b>
                  <ArrowUpRight size={14} />
                </button>
              );
            })}
          </details>
        )}
      <details className="match-info">
        <summary>
          How sessions match · {eligible} / {total} usable across all groups
        </summary>
        {efficiency && endurance ? (
          <p>
            After the first 10 elapsed minutes, complete 5-minute blocks are
            grouped by average HR in 5 bpm bands. Each minute’s output must stay
            within 15% of the block mean. Outdoor runs require a net grade
            within 1% and each minute within 3%. Missing HR or output
            disqualifies a block.
          </p>
        ) : (
          <p>{methods[sport]}</p>
        )}
        {efficiency && sport === "swimming" && (
          <p>
            The average stroke count per length must fall in the same two-stroke
            band.
          </p>
        )}
        {efficiency && sport === "strength" && (
          <p>
            Compare the recorded weight of individual working sets with exactly
            the same repetition count.
          </p>
        )}
        {["running", "cycling"].includes(sport) && (
          <p>
            Timer stops and sample gaps over 10 seconds split recordings.
            Average device temperature can differ from ambient temperature.
            Matching by 10 °C bands excludes sessions without temperature.
          </p>
        )}
        <p>
          Each date contributes one median for matched efforts or one daily
          total for training volume. The line uses the latest{" "}
          {sport === "swimming" ? "five" : "three"} matching dates. Change
          compares the medians of both halves of the selected period and
          requires that many days per half and a nonzero baseline.
        </p>
        {Object.entries(excluded).map(([reason, n]) => (
          <p key={reason}>
            {n} excluded · {reason}
          </p>
        ))}
      </details>
      {efficiency && endurance && g && (
        <details>
          <summary>First vs second half</summary>
          <Halves
            rows={result.halves.filter((r) => peerIds.has(r.id))}
            activities={activities}
            sport={sport}
            open={props.open}
          />
        </details>
      )}
      {g && (
        <details>
          <summary>Matching sessions ({g.sessions})</summary>
          <PointTable key={key} g={g} {...props} />
        </details>
      )}
    </div>
  );
}
