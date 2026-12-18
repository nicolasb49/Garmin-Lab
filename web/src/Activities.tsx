import { useEffect, useState } from "react";
import { Columns2, Search } from "lucide-react";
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
import {
  api,
  type View,
  type Activity,
  sports,
  color,
  label,
  clock,
  dist,
  num,
  pace,
  dateText,
  duration,
} from "./model";
import {
  ActivityTable,
  Blank,
  Modal,
  Sport,
  axis,
  grid,
  tooltip,
} from "./components";

export function Activities({ activities, open }: View) {
  const [q, setQ] = useState(""),
    [sport, setSport] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [ids, setIds] = useState<string[]>([]),
    [visible, setVisible] = useState(25);
  const rows = activities.filter(
    (a) =>
      (!sport || a.sport === sport) &&
      (!from || a.start.slice(0, 10) >= from) &&
      (!to || a.start.slice(0, 10) <= to) &&
      (a.name + " " + a.sport).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const selected = activities.filter((a) => ids.includes(a.id));
  return (
    <>
      <div className="pagehead">
        <h1>Activities</h1>
        <button
          className="primary"
          disabled={selected.length !== 2}
          onClick={() => open(selected)}
        >
          <Columns2 />
          Compare {ids.length}/2
        </button>
      </div>
      <div className="filters">
        <label className="search">
          <Search size={16} />
          <input
            aria-label="Search activities"
            type="search"
            value={q}
            placeholder="Search activities"
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter discipline"
          value={sport}
          onChange={(e) => setSport(e.target.value)}
        >
          <option value="">All sports</option>
          {[...new Set([...sports, ...activities.map((a) => a.sport)])].map(
            (s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ),
          )}
        </select>
        <label>
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        {(q || sport || from || to || ids.length > 0) && (
          <button
            className="subtle"
            onClick={() => {
              setQ("");
              setFrom("");
              setTo("");
              setSport("");
              setIds([]);
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="section-title">
        <h2>{rows.length} sessions</h2>
        {ids.length > 0 && (
          <small>{selected.map((a) => a.name).join(" / ")}</small>
        )}
      </div>
      {rows.length ? (
        <ActivityTable
          rows={rows.slice(0, visible)}
          open={open}
          selection={ids}
          toggle={(id) =>
            setIds(
              ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
            )
          }
        />
      ) : (
        <Blank>
          {activities.length
            ? "No sessions match these filters."
            : "No activities synced from Garmin yet."}
        </Blank>
      )}
      {visible < rows.length && (
        <button
          className="secondary mt-5"
          onClick={() => setVisible(visible + 25)}
        >
          Show more
        </button>
      )}
    </>
  );
}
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
function Recording({ a }: { a: Activity }) {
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
  const extra = [
    "distance",
    "hr",
    "power",
    "reps",
    "weight",
    "strokes",
  ] as const;
  const cols = extra.filter((k) => laps.some((l) => l[k] != null));
  const units = {
    distance: "m",
    hr: "bpm",
    power: "W",
    reps: "",
    weight: "kg",
    strokes: "",
  };
  return (
    <>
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
                    stroke="#738087"
                    fill="#141819"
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
      <section>
        <div className="section-title">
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
                {label(t)}s
              </button>
            ))}
          </div>
        </div>
        {laps.length ? (
          <div className="tablewrap laplist">
            <table>
              <thead>
                <tr>
                  <th>Interval</th>
                  <th>Start</th>
                  <th>Time</th>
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
                        {i + 1} · {label(l.type)}
                      </button>
                    </td>
                    <td>{clock(l.t)}</td>
                    <td>{clock(l.duration)}</td>
                    {cols.map((k) => (
                      <td key={k}>{num(l[k], " " + units[k], 1)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Blank>No intervals in this recording.</Blank>
        )}
      </section>
    </>
  );
}
const details: Record<string, (a: Activity) => string> = {
  Time: (a) => clock(a.duration),
  Distance: (a) => dist(a.distance),
  "Pace / speed": (a) => (a.pace || a.kph ? pace(a) : "—"),
  "Average HR": (a) => num(a.hr, " bpm"),
  "Peak HR": (a) => num(a.maxHr, " bpm"),
  Ascent: (a) => num(a.ascent, " m"),
  "Average power": (a) => num(a.power, " W"),
  "Normalized power": (a) => num(a.np, " W"),
  Cadence: (a) => num(a.cadence, " /min"),
  SWOLF: (a) => num(a.swolf),
  Strokes: (a) => num(a.strokes),
  Sets: (a) => num(a.sets),
  Reps: (a) => num(a.reps),
  "Power / FTP": (a) => num(a.ftpPct, "%"),
  "Speed / CSS": (a) => num(a.cssPct, "%"),
  "HR coverage": (a) => duration(a.hrSeconds),
  "Zone load · calculated": (a) => num(a.load, " AU"),
  "Garmin load · estimated": (a) => num(a.garminLoad),
  "Training effect · estimated": (a) => num(a.trainingEffect, "", 1),
  "VO₂ max · estimated": (a) => num(a.vo2, "", 1),
  "Energy · estimated": (a) => num(a.calories, " kcal"),
};
export function Details({
  rows,
  close,
}: {
  rows: Activity[];
  close: () => void;
}) {
  const [active, setActive] = useState(0);
  return (
    <Modal close={close} wide>
      <p className="eyebrow">
        {rows.length === 2 ? "Comparison" : "Activity details"}
      </p>
      <div className={"titles " + (rows.length === 2 ? "compare" : "")}>
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-3">
            <Sport sport={a.sport} />
            <div>
              <h2>{a.name}</h2>
              <small>
                {label(a.sport)} ·{" "}
                {dateText(a.start, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}{" "}
                · {a.start.slice(11, 16)}
              </small>
            </div>
          </div>
        ))}
      </div>
      <div className={"facts " + (rows.length === 2 ? "compare" : "")}>
        {Object.entries(details)
          .filter(([, fn]) => rows.some((a) => fn(a) !== "—"))
          .map(([name, fn]) => (
            <div key={name}>
              <span>{name}</span>
              {rows.map((a) => (
                <b key={a.id}>{fn(a)}</b>
              ))}
            </div>
          ))}
      </div>
      <small>
        Garmin and FIT summaries · Pace, speed, threshold ratios and zone load
        calculated locally.
      </small>
      {rows.length === 2 && (
        <div className="switch mt-6">
          {rows.map((a, i) => (
            <button
              key={a.id}
              aria-pressed={i === active}
              onClick={() => setActive(i)}
            >
              {dateText(a.start)} · {a.name}
            </button>
          ))}
        </div>
      )}
      <Recording key={rows[active].id} a={rows[active]} />
    </Modal>
  );
}
