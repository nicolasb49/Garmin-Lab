import { useEffect, useState } from "react";
import { Review } from "./Review";
import { Comparison } from "./Comparison";
import "./performance.css";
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
import {
  api,
  type View,
  color,
  label,
  num,
  clock,
  duration,
  dist,
  dateText,
  sum,
  sports,
} from "./model";
import { axis, grid, tooltip, Blank, Metric, Sport } from "./components";

type Point = { day: string; [key: string]: string | number | null };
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
  sets: "Sets",
  reps: "Reps",
  load: "Zone load · AU",
  garminLoad: "Garmin load",
  sleep: "Sleep",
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
function Trend({
  data,
  title,
  keys,
  lineColor,
}: {
  data: Point[];
  title: string;
  keys: string[];
  lineColor: string;
}) {
  const [chosen, setChosen] = useState("");
  const present = keys.filter((k) => data.some((d) => d[k] != null));
  const key = present.includes(chosen) ? chosen : present[0];
  const bars = [
    "duration",
    "activeTime",
    "elapsedTime",
    "restTime",
    "distance",
    "load",
    "garminLoad",
    "sets",
    "reps",
  ].includes(key);
  return (
    <section>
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
      {!key ? (
        <Blank>No measurements in this period.</Blank>
      ) : (
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={data}
              margin={{ top: 8, right: 18, bottom: 3, left: 3 }}
            >
              <XAxis
                {...axis}
                dataKey="day"
                tickFormatter={(v) => dateText(v)}
                minTickGap={18}
              />
              <YAxis
                {...axis}
                domain={bars ? [0, "auto"] : ["auto", "auto"]}
                width={70}
                tickFormatter={(v) => fmt(key, v)}
              />
              <CartesianGrid {...grid} />
              <Tooltip
                {...tooltip}
                labelFormatter={(v) => "Week of " + dateText(String(v))}
                formatter={(v) => [fmt(key, Number(v)), names[key]]}
              />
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
export function Performance(view: View) {
  const { activities, profile, go, days } = view;
  const [mode, setMode] = useState<"review" | "progress" | "efficiency">(
    "review",
  );
  const [sport, setSport] = useState("running"),
    [weeks, setWeeks] = useState("12"),
    [data, setData] = useState<Point[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    if (mode !== "progress") return;
    let stale = false;
    setError("");
    setData([]);
    api<Point[]>("trends?sport=" + sport + "&weeks=" + weeks)
      .then((d) => {
        if (!stale) setData(d);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [sport, weeks, activities, mode]);
  const rows = activities.filter(
    (a) => a.sport === sport && data.length && a.start >= data[0].day,
  );
  const zones = Array.from(
    { length: 6 },
    (_, i) => sum(rows.map((a) => a.zones?.[i])) ?? 0,
  );
  const total = zones.reduce((s, n) => s + n, 0);
  const mainKeys =
    sport === "strength"
      ? ["reps", "sets", "duration", "hr"]
      : sport === "cycling"
        ? ["power", "kph", "hr", "vo2"]
        : sport === "swimming"
          ? ["swimPace", "swimSpeed", "hr"]
          : ["pace", "hr", "vo2"];
  const swimming = sport === "swimming";
  const usableSwims = rows.filter((a) => a.pace != null).length;
  const visibleDays = days.filter((d) => data.length && d.day >= data[0].day);
  const zoneColors = [
    "#707d82",
    "#7cbde0",
    "#82d8c0",
    "#c5ef66",
    "#f8bf60",
    "#ff896e",
  ];
  return (
    <>
      <div className="pagehead">
        <h1>Performance</h1>
        {mode !== "review" && (
          <select
            aria-label="Period"
            value={weeks}
            onChange={(e) => setWeeks(e.target.value)}
          >
            {[4, 12, 26, 52, 104].map((n) => (
              <option key={n} value={n}>
                {n} weeks
              </option>
            ))}
          </select>
        )}
      </div>
      <nav className="analysis-nav" aria-label="Performance views">
        {(["review", "progress", "efficiency"] as const).map((m) => (
          <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === "review" ? "Training review" : label(m)}
          </button>
        ))}
      </nav>
      {mode === "review" ? (
        <Review {...view} />
      ) : (
        <>
          <div className="tabs sport-tabs">
            {sports.map((s) => (
              <button
                key={s}
                onClick={() => setSport(s)}
                aria-pressed={s === sport}
              >
                <Sport sport={s} />
                {label(s)}
              </button>
            ))}
          </div>
          <Comparison
            key={mode + sport}
            mode={mode}
            weeks={weeks}
            sport={sport}
            activities={activities}
            open={view.open}
          />
          {mode === "progress" && (
            <details className="weekly-context">
              <summary>Weekly totals, intensity & recovery</summary>
              {error && <p role="alert">{error}</p>}
              <div className="metrics">
                <Metric
                  name={swimming ? "Active swim" : "Training time"}
                  value={duration(
                    sum(
                      rows.map((a) => (swimming ? a.activeTime : a.duration)),
                    ),
                  )}
                  hint={
                    swimming
                      ? "Timer · " + duration(sum(rows.map((a) => a.duration)))
                      : undefined
                  }
                />
                <Metric
                  name={sport === "strength" ? "Reps" : "Distance"}
                  value={
                    sport === "strength"
                      ? num(sum(rows.map((a) => a.reps)))
                      : dist(sum(rows.map((a) => a.distance)))
                  }
                />
                <Metric name="Sessions" value={rows.length || "—"} />
                <Metric
                  name={swimming ? "Rest & pauses" : "HR coverage"}
                  value={duration(
                    sum(rows.map((a) => (swimming ? a.restTime : a.hrSeconds))),
                  )}
                  hint={
                    swimming
                      ? "Elapsed · " +
                        duration(sum(rows.map((a) => a.elapsedTime)))
                      : undefined
                  }
                />
              </div>
              {swimming && rows.length > 0 && (
                <small>
                  Swim pace excludes rests and timer stops · {usableSwims} of{" "}
                  {rows.length} sessions with usable swim time and distance.
                </small>
              )}
              <div className="two">
                <Trend
                  title="Weekly volume"
                  data={data}
                  keys={
                    swimming
                      ? [
                          "activeTime",
                          "distance",
                          "restTime",
                          "elapsedTime",
                          "duration",
                        ]
                      : ["duration", "distance"]
                  }
                  lineColor={color(sport)}
                />
                <Trend
                  title={label(sport) + " trends"}
                  data={
                    swimming
                      ? data.map((d) => ({ ...d, swimPace: d.pace }))
                      : data
                  }
                  keys={mainKeys}
                  lineColor={color(sport)}
                />
                <Trend
                  title="Training load"
                  data={data}
                  keys={["load", "garminLoad"]}
                  lineColor={color(sport)}
                />
                <section>
                  <div className="section-title">
                    <h2>Intensity distribution</h2>
                    <small>Timer-on HR time</small>
                  </div>
                  {!profile.zones.length ? (
                    <Blank action="Configure zones" run={() => go("Settings")}>
                      Set five zone floors to calculate load.
                    </Blank>
                  ) : !total ? (
                    <Blank>No usable heart rate samples for this period.</Blank>
                  ) : (
                    <>
                      {zones.map((v, i) => (
                        <div className="zone" key={i}>
                          <span>{i ? "Z" + i : "Below"}</span>
                          <div>
                            <div
                              style={{
                                width: (v / total) * 100 + "%",
                                background: zoneColors[i],
                              }}
                            />
                          </div>
                          <b>{duration(v)}</b>
                          <span>{num((v / total) * 100, "%")}</span>
                        </div>
                      ))}
                      <small>
                        Calculated from FIT samples ·{" "}
                        {rows.filter((a) => a.zones).length} of {rows.length}{" "}
                        sessions
                      </small>
                    </>
                  )}
                </section>
                <Trend
                  title="Recovery · all sports"
                  data={data}
                  keys={["hrv", "resting", "sleep"]}
                  lineColor="#b39af8"
                />
                <section>
                  <div className="section-title">
                    <h2>Daily health</h2>
                    <small>Garmin</small>
                  </div>
                  {visibleDays.length ? (
                    <div className="tablewrap laplist">
                      <table>
                        <thead>
                          <tr>
                            {[
                              "Date",
                              "Sleep",
                              "HRV",
                              "RHR",
                              "Stress",
                              "Battery",
                              "Steps",
                              "SpO₂",
                              "Sleep score",
                              "Hydration",
                              "Weight",
                            ].map((k) => (
                              <th key={k}>{k}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {visibleDays.map((d) => (
                            <tr key={d.day}>
                              <td>{dateText(d.day)}</td>
                              <td>{duration(d.sleep)}</td>
                              <td>{num(d.hrv, " ms")}</td>
                              <td>{num(d.resting, " bpm")}</td>
                              <td>{num(d.stress)}</td>
                              <td>{num(d.battery)}</td>
                              <td>{num(d.steps)}</td>
                              <td>{num(d.spo2, "%")}</td>
                              <td>{num(d.score)}</td>
                              <td>{num(d.hydration, " ml")}</td>
                              <td>{num(d.weight, " kg", 1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <Blank>No health records in this period.</Blank>
                  )}
                </section>
              </div>
              <details>
                <summary>Methods and limitations</summary>
                <p>
                  Weeks start Monday. Time and distance sum available sessions.
                  Swimming pace uses total active time per 100 m, from FIT
                  lengths or Garmin moving time. Running pace uses timer time
                  per km. Both include only sessions with valid distance and
                  time. Swim rests include timer stops. Weekly HR and power use
                  duration-weighted averages. Recovery and VO₂ max use available
                  daily means. Garmin estimates may be missing.
                </p>
                <p>
                  Zone load is an Edwards-style estimate. Each active minute in
                  a configured zone earns its zone number in arbitrary units.
                  Samples below Z1, timer pauses and gaps over 10 seconds
                  contribute nothing. Missing HR lowers coverage. Heart rate can
                  lag short intervals and is a poor measure of strength work.
                  Garmin load uses a separate scale. Neither predicts readiness
                  or injury.
                </p>
              </details>
            </details>
          )}
        </>
      )}
    </>
  );
}
