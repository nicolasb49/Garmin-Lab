import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { axis, grid, tooltip } from "./components";
import { dateText, clock, num } from "./model";
import {
  type Filters,
  type Measure,
  type Row,
  season,
  typical,
} from "./brickData";

export function signed(value?: number | null, unit = " s/km") {
  if (value == null) return "—";
  const n = Math.round(value * 10) / 10;
  return (n > 0 ? "+" : n < 0 ? "−" : "") + num(Math.abs(n), unit, 1);
}
const fmtDate = (ms: number) =>
  dateText(new Date(ms).toISOString(), {
    day: "numeric",
    month: "short",
    year: "2-digit",
  });
const getPace = (r: Row) => r.pace;

function PenaltyPlot({
  rows,
  byPower,
  select,
}: {
  rows: Row[];
  byPower: boolean;
  select: (id: string) => void;
}) {
  const points = rows
    .filter(
      (r) => r.pace?.difference != null && (!byPower || r.intensity != null),
    )
    .map((r) => ({
      x: byPower ? r.intensity! : Date.parse(r.day),
      y: r.pace!.difference!,
      row: r,
    }))
    .sort((a, b) => a.x - b.x);
  if (!points.length)
    return (
      <p className="brick-empty">
        {byPower
          ? "This chart needs a matched run, measured ride power and a pre-ride FTP estimate."
          : "No run has three standalone dates in a matching heart rate band yet."}
      </p>
    );
  const vals = points.map((p) => p.y);
  const first = points[0].x,
    last = points.at(-1)!.x;
  const pad = Math.max(0, ((byPower ? 4 : 86400000) - (last - first)) / 2);
  return (
    <div className="brick-plot">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={points}
          margin={{ top: 10, left: 0, right: 24, bottom: 0 }}
        >
          <CartesianGrid {...grid} />
          <XAxis
            {...axis}
            type="number"
            dataKey="x"
            domain={[first - pad, last + pad]}
            ticks={
              first === last
                ? [first]
                : byPower
                  ? undefined
                  : [...new Set(points.map((p) => p.x))]
            }
            tickFormatter={byPower ? (v) => num(v, "%", 1) : fmtDate}
            minTickGap={20}
          />
          <YAxis
            {...axis}
            type="number"
            dataKey="y"
            width={52}
            domain={[Math.min(0, ...vals) - 3, Math.max(0, ...vals) + 3]}
            tickFormatter={(v) => signed(v, "s")}
          />
          <ReferenceLine y={0} stroke="var(--faint)" strokeDasharray="4 4" />
          <Tooltip
            {...tooltip}
            content={({ payload }) => {
              const p = payload?.[0]?.payload as
                (typeof points)[number] | undefined;
              return p ? (
                <div className="effort-tooltip">
                  <b>{fmtDate(Date.parse(p.row.day))}</b>
                  <small>
                    {signed(p.y)} at {p.row.pace!.band}–&lt;
                    {p.row.pace!.band + 5} bpm
                  </small>
                  {p.row.intensity != null && (
                    <small>{num(p.row.intensity, "% FTP", 1)}</small>
                  )}
                </div>
              ) : null;
            }}
          />
          <Scatter
            dataKey="y"
            fill={byPower ? "var(--cycling)" : "var(--running)"}
            isAnimationActive={false}
            onClick={(point) => {
              if (point.payload?.row) select(point.payload.row.run);
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function ComparisonTable({ rows }: { rows: Row[] }) {
  const measures: [string, (r: Row) => Measure | null | undefined, boolean][] =
    [
      ["Pace at similar HR", getPace, false],
      ["First kilometre", (r) => r.splits[0], false],
      ["HR at similar pace", (r) => r.pulse, true],
    ];
  const summaries = measures.map(([title, pick, hr]) => ({
    title,
    hr,
    ...typical(rows, pick),
    latest: pick(rows[0]),
  }));
  const individual = !summaries.some((s) => s.result);
  return (
    <>
      {individual && (
        <p>Latest brick · {dateText(rows[0].day, { dateStyle: "medium" })}</p>
      )}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Measure</th>
              <th>Standalone</th>
              <th>After cycling</th>
              <th>Paired difference</th>
              <th>{individual ? "Reference days" : "Brick days"}</th>
            </tr>
          </thead>
          <tbody>
            {summaries.map(({ title, hr, days, result, latest }) => {
              const values = individual ? latest : result;
              const fmt = (v?: number | null) =>
                v == null ? "—" : hr ? num(v, " bpm", 1) : clock(v) + " /km";
              return (
                <tr key={title}>
                  <td>{title}</td>
                  <td>{fmt(values?.baseline)}</td>
                  <td>{fmt(values?.value)}</td>
                  <td>
                    <b>{signed(values?.difference, hr ? " bpm" : " s/km")}</b>
                  </td>
                  <td>{individual ? (latest?.days ?? 0) : days.length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <small>
        Positive seconds mean slower running.{" "}
        {individual
          ? (rows[0].reason ??
            "Each comparison needs three matching standalone dates.")
          : "Each column uses the median across matched days. We calculate each difference before taking the median."}
      </small>
    </>
  );
}

function Kilometres({ rows }: { rows: Row[] }) {
  const aggregate = Array.from(
    { length: Math.max(0, ...rows.map((r) => r.splits.length)) },
    (_, i) => {
      const { days, result } = typical(rows, (r) => r.splits[i]);
      return {
        km: i + 1,
        n: days.length,
        brick: result?.value ?? null,
        solo: result?.baseline ?? null,
      };
    },
  );
  const individual = aggregate.some((d) => d.brick != null)
    ? undefined
    : rows.find((r) => r.splits.length);
  const data = individual
    ? individual.splits.map((split, i) => ({
        km: i + 1,
        n: split.days,
        brick: split.value,
        solo: split.baseline,
      }))
    : aggregate.filter((d) => d.brick != null);
  if (!data.length)
    return (
      <p className="brick-empty">
        No uninterrupted opening kilometre with recorded distance yet.
      </p>
    );
  // Give even a perfectly steady run a visible range at whole-second precision.
  const paces = data.flatMap((d) => [d.brick, d.solo]).filter((v) => v != null);
  const slowest = Math.ceil(Math.max(...paces));
  const fastest = Math.floor(Math.min(...paces));
  return (
    <>
      {individual && (
        <p>
          Latest brick with splits ·{" "}
          {dateText(individual.day, { dateStyle: "medium" })}
        </p>
      )}
      <div className="brick-plot">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 10, right: 24, bottom: 0 }}>
            <CartesianGrid {...grid} />
            <XAxis {...axis} dataKey="km" tickFormatter={(v) => v + " km"} />
            <YAxis
              {...axis}
              width={52}
              reversed
              domain={[fastest - 5, slowest + 5]}
              allowDecimals={false}
              tickFormatter={clock}
            />
            <Tooltip
              {...tooltip}
              formatter={(v) => clock(Number(v)) + " /km"}
              labelFormatter={(km) =>
                "Km " +
                km +
                " · " +
                data.find((d) => d.km === Number(km))?.n +
                (individual ? " reference days" : " matched brick days")
              }
            />
            <Line
              dataKey="solo"
              name="Standalone"
              stroke="var(--body)"
              strokeDasharray="5 3"
              strokeWidth={2}
              dot={{ r: 4 }}
              isAnimationActive={false}
            />
            <Line
              dataKey="brick"
              name="After cycling"
              stroke="var(--running)"
              strokeWidth={2.5}
              dot={{ r: 4 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="legend">
        <span>
          <i style={{ background: "var(--running)" }} />
          After cycling
        </span>
        {data.some((d) => d.solo != null) && (
          <span>
            <i style={{ background: "var(--body)" }} />
            Standalone
          </span>
        )}
      </div>
      <small>
        Faster ↑ ·{" "}
        {individual
          ? "Standalone pace appears for splits with at least three reference dates."
          : "Median pace for each uninterrupted kilometre. The matching dates can change with distance."}{" "}
        Heart rate is unrestricted here.
      </small>
    </>
  );
}

export function BrickCharts({
  rows,
  filters,
  select,
}: {
  rows: Row[];
  filters: Filters;
  select: (id: string) => void;
}) {
  const { days, result } = typical(rows, getPace);
  const trend = season(days, filters);
  const change = trend
    ? Math.round((trend.recent - trend.earlier) * 10) / 10
    : null;
  return (
    <>
      <section className="panel brick-summary">
        <div className="section-title">
          <h2>Brick penalty</h2>
          <span>
            {days.length} matched {days.length === 1 ? "day" : "days"} ·{" "}
            {rows.length} {rows.length === 1 ? "brick" : "bricks"}
          </span>
        </div>
        <div className="reading">
          <strong>
            {result
              ? Math.abs(result.difference) < 0.05
                ? "Your median pace difference was zero."
                : "Your median pace was " +
                  num(Math.abs(result.difference), " s/km", 1) +
                  (result.difference > 0 ? " slower" : " faster") +
                  " at a similar heart rate when running after cycling."
              : "A typical penalty needs three matched brick days."}
          </strong>
          <p>
            {trend
              ? "The median difference " +
                (change === 0
                  ? "held steady at " + signed(trend.recent)
                  : "went from " +
                    signed(trend.earlier) +
                    " to " +
                    signed(trend.recent)) +
                " across the two halves of the period (" +
                trend.before +
                " days through " +
                fmtDate(Date.parse(trend.split)) +
                ", " +
                trend.after +
                " after)."
              : "Season changes appear once both halves of the period have at least three matched days."}
          </p>
        </div>
        <ComparisonTable rows={rows} />
      </section>
      {days.length > 0 && (
        <div className="two brick-charts">
          <section className="panel">
            <h2>Penalty over time</h2>
            <p>Seconds per km · Select a point to see its run</p>
            <PenaltyPlot rows={rows} byPower={false} select={select} />
          </section>
          <section className="panel">
            <h2>Ride intensity and penalty</h2>
            <p>Seconds per km · Average watts as a share of pre-ride FTP</p>
            <PenaltyPlot rows={rows} byPower select={select} />
          </section>
        </div>
      )}
      <section className="panel">
        <h2>Opening kilometres</h2>
        <Kilometres rows={rows} />
      </section>
    </>
  );
}
