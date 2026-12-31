import { useEffect, useState } from "react";
import { api, type Activity, color, label, clock, num } from "./model";
import { Blank, axis, grid, tooltip } from "./components";
import {
  CartesianGrid,
  LineChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
  ReferenceArea,
  Brush,
} from "recharts";
type Lap = {
  kind: string;
  t: number;
  type: string;
  duration?: number;
  distance?: number;
  hr?: number;
  power?: number;
  reps?: number;
  weight?: number;
  strokes?: number;
  stroke?: string;
  pace?: number;
  followingRest?: number;
  lengths?: number;
  exercise?: string;
};
type Detail = { series: Record<string, number>[]; laps: Lap[] };
const channels: Record<string, string> = {
  hr: "Heart rate · bpm",
  power: "Power · W",
  speed: "Speed · m/s",
  cadence: "Cadence · /min",
  elevation: "Elevation · m",
  distance: "Distance · m",
};
export default function Recording({ a }: { a: Activity }) {
  const [data, setData] = useState<Detail>(),
    [err, setErr] = useState(""),
    [channel, setChannel] = useState(""),
    [kind, setKind] = useState(""),
    [lap, setLap] = useState<Lap>();
  useEffect(() => {
    api<Detail>("activities/" + a.id)
      .then(setData)
      .catch((e) => setErr(e.message));
  }, [a.id]);
  if (!data) return <p>{err || "Reading session…"}</p>;
  const available = Object.keys(channels).filter((k) =>
    data.series.some((row) => row[k] != null),
  );
  const metric = channel || available[0];
  const types = Array.from(new Set(data.laps.map((l) => l.kind)));
  const laps = data.laps.filter((l) => l.kind === (kind || types[0]));
  const swim = a.sport === "swimming";
  const sets = (kind || types[0]) === "swim";
  const extra = [
    "distance",
    "hr",
    "power",
    "reps",
    "weight",
    "strokes",
  ] as const;
  const showPace = laps.some((l) => l.pace != null);
  const showStroke = laps.some((l) => l.stroke);
  const cols = extra.filter((k) => laps.some((l) => l[k] != null));
  const units = {
    distance: "m",
    hr: "bpm",
    power: "W",
    reps: "",
    weight: "kg",
    strokes: "",
  };
  const intervalTable = (
    <section>
      <div className="section-title flex-wrap">
        <h3>Intervals</h3>
        <div className="switch">
          {types.map((t) => (
            <button
              key={t}
              aria-pressed={t === (kind || types[0])}
              onClick={() => {
                setKind(t);
                setLap(undefined);
              }}
            >
              {t === "swim" ? "Swim sets" : label(t) + "s"}
            </button>
          ))}
        </div>
      </div>
      {laps.length ? (
        <div className="tablewrap laplist">
          <table>
            <thead>
              <tr>
                <th>{sets ? "Set" : "Interval"}</th>
                <th>Start</th>
                <th>{sets ? "Swim time" : "Time"}</th>
                {showPace && <th>min / 100 m</th>}
                {sets && <th>Rest after</th>}
                {showStroke && <th>Stroke</th>}
                {cols.map((k) => (
                  <th key={k}>{label(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {laps.map((l, i) => (
                <tr
                  key={i}
                  className={lap === l ? "picked" : ""}
                  onClick={() => setLap(lap === l ? undefined : l)}
                >
                  <td>
                    <button>
                      {i + 1} ·{" "}
                      {sets
                        ? num(
                            l.lengths,
                            l.lengths === 1 ? " length" : " lengths",
                          )
                        : l.type === "idle"
                          ? "Rest"
                          : label(l.exercise || l.type)}
                    </button>
                  </td>
                  <td>{clock(l.t)}</td>
                  <td>{clock(l.duration)}</td>
                  {showPace && (
                    <td className={l.pace ? "swim-highlight" : ""}>
                      {clock(l.pace)}
                    </td>
                  )}
                  {sets && <td>{clock(l.followingRest)}</td>}
                  {showStroke && <td>{l.stroke ? label(l.stroke) : "—"}</td>}
                  {cols.map((k) => (
                    <td key={k}>{num(l[k], " " + units[k], 2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Blank>No intervals in this recording.</Blank>
      )}
      {sets && (
        <small className="mt-3">
          Sets group consecutive active lengths, including drills. Rest after
          shows recorded idle lengths only. Select a row to highlight it on the
          chart.
        </small>
      )}
    </section>
  );
  return (
    <>
      {swim && intervalTable}
      <section>
        <div className="section-title flex-wrap">
          <h3>Recorded samples</h3>
          {available.length > 0 && (
            <select
              aria-label="Measurement"
              value={metric}
              onChange={(e) => setChannel(e.target.value)}
            >
              {available.map((k) => (
                <option key={k} value={k}>
                  {channels[k]}
                </option>
              ))}
            </select>
          )}
        </div>
        {available.length ? (
          <>
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={data.series}
                  margin={{ right: 12, bottom: 10, left: -5, top: 10 }}
                >
                  <CartesianGrid {...grid} />
                  <XAxis
                    type="number"
                    domain={["dataMin", "dataMax"]}
                    dataKey="t"
                    tickFormatter={clock}
                    {...axis}
                  />
                  <YAxis {...axis} domain={["auto", "auto"]} />
                  <Tooltip
                    {...tooltip}
                    labelFormatter={(v) => clock(Number(v))}
                    formatter={(v) => [num(Number(v), "", 2), channels[metric]]}
                  />
                  <Line
                    dataKey={metric}
                    stroke={color(a.sport)}
                    dot={false}
                    isAnimationActive={false}
                    strokeWidth={1.5}
                  />
                  {lap && lap.duration != null && (
                    <ReferenceArea
                      x1={lap.t}
                      x2={lap.t + lap.duration}
                      fill={color(a.sport)}
                      fillOpacity={0.18}
                    />
                  )}
                  <Brush
                    dataKey="t"
                    height={20}
                    travellerWidth={7}
                    tickFormatter={clock}
                    stroke="var(--faint)"
                    fill="var(--soft)"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <small>
              Elapsed time · Drag the handles to zoom.{" "}
              {a.gaps ? num(a.gaps) + " sampling gaps over 10s." : ""}
            </small>
          </>
        ) : (
          <Blank>
            {a.fit_status === "Imported"
              ? "No chartable samples in this session."
              : a.fit_status + " · Summary only"}
          </Blank>
        )}
      </section>
      {!swim && intervalTable}
    </>
  );
}
