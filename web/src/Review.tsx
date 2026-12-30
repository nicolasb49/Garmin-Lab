import { ComplaintHistory } from "./ComplaintHistory";
import { Explain } from "./Explain";
import { useEffect, useState, lazy } from "react";

import { ArrowUpRight } from "lucide-react";
import {
  api,
  color,
  dateText,
  duration,
  label,
  num,
  originLabel,
  plus,
  today,
  sports,
  type View,
} from "./model";
import { Blank } from "./components";
import { type Priority, orderedSports } from "./progress";

const VolumeChart = lazy(() => import("./VolumeChart"));
type Change = {
  current: number | null;
  previous: number | null;
  delta: number | null;
  percent: number | null;
};
type Period = {
  from: string;
  to: string;
  observed: number;
  untimed: number;
  time: number | null;
  sports: Record<string, number>;
  zones: number[];
  hrSeconds: number;
};
type ReviewData = {
  priorities: Priority[];
  previous: Period;
  current: Period;
  changes: Record<string, Change>;
  weeks: Period[];
  recovery: Record<string, Change & { pairs: number }>;
  heat: { day: string; ids: string[]; seconds: number | null }[];
};

const range = (p: Period) =>
  dateText(p.from) +
  " – " +
  dateText(p.to, { day: "numeric", month: "short", year: "numeric" });
function changeText(c: Change, time = false) {
  if (c.delta == null) return "—";
  if (c.delta === 0) return "Unchanged";
  if (!time && Math.abs(c.delta) < 0.05) return "< 0.1";
  const sign = c.delta > 0 ? "+" : c.delta < 0 ? "−" : "";
  return (
    sign +
    (time ? duration(Math.abs(c.delta)) : num(Math.abs(c.delta), "", 1)) +
    (c.percent != null
      ? "  (" + sign + num(Math.abs(c.percent), "%", 1) + ")"
      : "")
  );
}
const indicators = [
  ["time", "Training time"],
  ["sessions", "Sessions"],
  ["trainingDays", "Training days"],
  ["longest", "Longest gap"],
];
const recovery = [
  ["sleep", "Sleep", ""],
  ["hrv", "Overnight HRV", " ms"],
  ["resting", "Resting HR", " bpm"],
];
const shortDay = (d: string) =>
  dateText(d, { weekday: "short", month: "short", day: "numeric" });
export function Review({
  activities,
  profile,
  open,
  go,
  through,
}: View & { through: string }) {
  const yesterday = plus(today(), -1);
  const [end, setEnd] = useState(through <= yesterday ? through : ""),
    [result, setResult] = useState<ReviewData>(),
    [error, setError] = useState(""),
    [selected, setSelected] = useState("");
  useEffect(() => {
    let stale = false;
    setError("");
    setSelected("");
    api<ReviewData>("review?end=" + (end || yesterday))
      .then((data) => {
        if (!stale) setResult(data);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [end, yesterday, activities]);
  if (!result)
    return (
      <p role={error ? "alert" : undefined}>
        {error || "Loading training review…"}
      </p>
    );
  const { current, previous, weeks, heat, changes } = result;
  const halfWeeks = weeks.length / 2;
  const halfDays = heat.length / 2;
  const recoveryFirst = ["health", "recovery", "symptoms"].includes(
    result.priorities[0]?.area,
  );
  const groups = [
    ...orderedSports(sports, result.priorities),
    ...(changes.other ? ["other"] : []),
  ];
  const selectedDay = heat.find((d) => d.day === selected);
  const zones = current.zones.reduce((s, n) => s + n, 0),
    oldZones = previous.zones.reduce((s, n) => s + n, 0);
  const chart = weeks.map((w) => ({ day: w.from, ...w.sports }));
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Training review</h1>
          {result.priorities[0] && (
            <p className="season-goal">
              Season focus · {result.priorities[0].goal}
            </p>
          )}
        </div>
        <a
          className="link"
          href={`#timeline?previous=${previous.from}&from=${current.from}&end=${current.to}`}
        >
          Open timeline <ArrowUpRight />
        </a>
      </div>
      <div className="panel">
        <div className="review-range">
          <div>
            <h2>{range(current)}</h2>
            <Explain
              focus={{
                topic: "overview",
                start: current.from,
                previous: previous.from,
                end: current.to,
              }}
            />
            <small>
              {halfWeeks} weeks · Compared with {range(previous)}
            </small>
          </div>
          <div className="flex items-center gap-3">
            {end && end !== yesterday && (
              <button className="link" onClick={() => setEnd("")}>
                Latest
              </button>
            )}
            <label>
              Through{" "}
              <input
                aria-label="Review end date"
                type="date"
                min="1990-03-01"
                max={yesterday}
                value={end || yesterday}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid)
                    setEnd(e.target.value);
                }}
              />
            </label>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {!current.observed && !previous.observed ? (
          <Blank>
            No history for these dates. Choose a different end date or sync
            Garmin.
          </Blank>
        ) : (
          <>
            <div className="metrics review-metrics">
              {indicators.map(([key, title]) => {
                const c = changes[key];
                return (
                  <div key={key} className="metric">
                    <div>{title}</div>
                    <strong>
                      {key === "time"
                        ? duration(c.current)
                        : num(c.current, key === "longest" ? " d" : "")}
                    </strong>
                    <small>{changeText(c, key === "time")}</small>
                  </div>
                );
              })}
            </div>
            <small>
              {current.observed} / {halfDays} days with data ·{" "}
              {previous.observed} / {halfDays} previously.{" "}
              {current.observed + previous.observed < heat.length
                ? "Changes hidden for incomplete periods. "
                : ""}
              {current.untimed + previous.untimed > 0
                ? "Missing durations hide overall and affected sport time changes. "
                : ""}
              Gap counts consecutive observed days without a session.
            </small>
            <div className="two review-grid">
              <section>
                <div className="section-title">
                  <h2>Weekly volume</h2>
                  <small>Session time · {weeks.length} weeks</small>
                </div>
                {weeks.some((w) => w.time) ? (
                  <VolumeChart
                    chart={chart}
                    groups={groups}
                    start={current.from}
                  />
                ) : (
                  <Blank>No timed sessions in these weeks.</Blank>
                )}
                <small>
                  Per week ·{" "}
                  {duration(
                    current.time == null ||
                      current.observed < halfDays ||
                      current.untimed
                      ? null
                      : current.time / halfWeeks,
                  )}{" "}
                  ·{" "}
                  {num(
                    current.observed === halfDays &&
                      changes.sessions.current != null
                      ? changes.sessions.current / halfWeeks
                      : null,
                    " sessions",
                    2,
                  )}
                </small>
              </section>
              <section>
                <div className="section-title">
                  <h2>Training mix</h2>
                  <small>Share of recorded time</small>
                </div>
                <div className="mixbar">
                  {groups.map((s) => (
                    <div
                      key={s}
                      style={{
                        background: color(s),
                        width: current.time
                          ? ((changes[s].current ?? 0) / current.time) * 100 +
                            "%"
                          : "0",
                      }}
                    />
                  ))}
                </div>
                <div className="tablewrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Sport</th>
                        <th>Share</th>
                        <th>Time</th>
                        <th>Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groups.map((s) => (
                        <tr key={s}>
                          <td>
                            <i
                              style={{ background: color(s), marginRight: 8 }}
                            />
                            {label(s)}
                          </td>
                          <td>
                            {current.time && changes[s].current != null
                              ? num(
                                  (100 * (changes[s].current ?? 0)) /
                                    current.time,
                                  "%",
                                )
                              : "—"}
                          </td>
                          <td>{duration(changes[s].current)}</td>
                          <td>{changeText(changes[s], true)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <details className="review-detail">
              <summary>Consistency by day</summary>
              <section className="heat-section">
                <div className="section-title flex-wrap">
                  <div className="heat-key">
                    {[
                      "No data",
                      "No session",
                      "< 30m",
                      "30–59m",
                      "1–<2h",
                      "2h+",
                    ].map((s, i) => (
                      <span key={s}>
                        <i className={"level-" + i} />
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="heat-grid">
                  {[previous, current].map((period, j) => (
                    <div key={period.from}>
                      <small>{range(period)}</small>
                      <div className="heat">
                        {heat
                          .slice(halfDays * j, halfDays * (j + 1))
                          .map((d) => {
                            const v = d.seconds,
                              level =
                                v == null
                                  ? 0
                                  : v === 0
                                    ? 1
                                    : v < 1800
                                      ? 2
                                      : v < 3600
                                        ? 3
                                        : v < 7200
                                          ? 4
                                          : 5;
                            const text =
                              shortDay(d.day) +
                              " · " +
                              (v == null
                                ? d.ids.length
                                  ? "Duration missing"
                                  : "No data"
                                : v === 0
                                  ? "No session"
                                  : duration(v));
                            return (
                              <button
                                key={d.day}
                                className={"level-" + level}
                                title={text}
                                aria-label={text}
                                aria-pressed={selected === d.day}
                                onClick={() => setSelected(d.day)}
                              >
                                {Number(d.day.slice(-2))}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="heat-focus">
                  {selectedDay ? (
                    <>
                      <span>
                        {shortDay(selectedDay.day)} ·{" "}
                        {selectedDay.ids.length
                          ? selectedDay.seconds == null
                            ? "Duration missing"
                            : duration(selectedDay.seconds)
                          : selectedDay.seconds == null
                            ? "No data"
                            : "No session"}
                      </span>
                      {activities
                        .filter((a) => selectedDay.ids.includes(a.id))
                        .map((a) => (
                          <button
                            key={a.id}
                            className="link"
                            onClick={() => open([a])}
                          >
                            {a.name}
                            {a.origin !== "garmin" && " · " + originLabel(a)}
                            <ArrowUpRight />
                          </button>
                        ))}
                    </>
                  ) : (
                    <small>Select a date to inspect its sessions.</small>
                  )}
                </div>
              </section>
            </details>
            <details className="review-detail" open={recoveryFirst}>
              <summary>Intensity and recovery</summary>
              <div className="two review-grid">
                <section>
                  <div className="section-title">
                    <h2>Intensity</h2>
                    <small>Heart rate · time in zone</small>
                  </div>
                  {!profile.zones.length ? (
                    <Blank action="Configure zones" run={() => go("Settings")}>
                      Set your five HR floors to compare intensity.
                    </Blank>
                  ) : !zones && !oldZones ? (
                    <Blank>No usable HR exposure in either period.</Blank>
                  ) : (
                    <>
                      <div className="zone review-zone">
                        <span>Zone</span>
                        <span />
                        <span>Time</span>
                        <span>Previous</span>
                        <span>Current</span>
                      </div>
                      {current.zones.map((v, i) => (
                        <div className="zone review-zone" key={i}>
                          <span>{i ? "Z" + i : "Below"}</span>
                          <div>
                            <div
                              style={{
                                width: zones ? (100 * v) / zones + "%" : "0%",
                                background: "var(--accent)",
                              }}
                            />
                          </div>
                          <span>{zones ? duration(v) : "—"}</span>
                          <span>
                            {oldZones
                              ? num(
                                  (100 * previous.zones[i]) / oldZones,
                                  "%",
                                  1,
                                )
                              : "—"}
                          </span>
                          <b>{zones ? num((100 * v) / zones, "%", 1) : "—"}</b>
                        </div>
                      ))}
                      <small>
                        Recorded HR · {duration(zones)} of{" "}
                        {duration(current.time)}. Previously{" "}
                        {duration(oldZones)} of {duration(previous.time)}.
                        Current thresholds apply throughout.
                      </small>
                    </>
                  )}
                </section>
                <section>
                  <div className="section-title">
                    <h2>Recovery</h2>
                    <small>Garmin · daily means</small>
                  </div>
                  <div className="tablewrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Measure</th>
                          <th>Previous</th>
                          <th>Current</th>
                          <th>Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recovery.map(([k, name, unit]) => {
                          const c = result.recovery[k];
                          const format = (v: number | null) =>
                            k === "sleep" ? duration(v) : num(v, unit, 1);
                          return (
                            <tr key={k}>
                              <td>
                                {name}
                                <small>
                                  {c.pairs} / {halfDays} pairs
                                </small>
                              </td>
                              <td>{format(c.previous)}</td>
                              <td>{format(c.current)}</td>
                              <td>{changeText(c, k === "sleep")}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <small className="mt-3">
                    Readings are paired {halfWeeks} weeks apart. Changes need{" "}
                    {Math.ceil(halfDays * 0.75)} paired days.
                  </small>
                </section>
              </div>
            </details>
          </>
        )}
        <ComplaintHistory
          key={current.to}
          start={weeks.at(-1)!.from}
          end={current.to}
          activities={activities}
          open={open}
          version={activities}
        />
      </div>
    </>
  );
}
