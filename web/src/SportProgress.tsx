import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { color, dateText, num, type Profile, type View } from "./model";
import { Blank } from "./components";
import {
  type Benchmark,
  type Progress,
  primary,
  metricName,
  paceUnit,
  workload,
} from "./progress";
import { ChangeLabel, formatValue, Guidance } from "./ProgressUI";
import { PerformanceChart, Spark, TrainingVolume } from "./ProgressCharts";

const metrics: Record<string, string[]> = {
  swimming: ["pace", "efficiency", "endurance"],
  cycling: ["power", "efficiency", "endurance"],
  running: ["pace", "efficiency", "endurance"],
  strength: ["load", "reps", "sets", "volume", "bodyweight", "estimated"],
};

function requirements(sport: string, metric: string) {
  if (sport === "strength")
    return "Log named working sets with reps and weight, or mark bodyweight sets. Warm-ups are excluded.";
  if (sport === "swimming")
    return metric === "endurance"
      ? "Record continuous freestyle in a pool with known length."
      : "Use continuous, single-stroke pool sets with known pool length and rest." +
          (metric === "efficiency" ? " Stroke counts are required." : "");
  if (metric === "efficiency")
    return (
      "After a ten-minute warm-up, record five steady minutes with heart rate and " +
      (sport === "running"
        ? "pace on near-level terrain or a treadmill."
        : "cycling power.")
    );
  if (metric === "pace")
    return "A continuous 5 or 10 km run with a usable distance stream is needed.";
  if (metric === "power")
    return "At least five continuous minutes of recorded cycling power are needed.";
  return "Record a session with distance.";
}
function GroupChart({
  item: b,
  data,
  sport,
  view,
  compare,
}: {
  item: Benchmark;
  data: Progress;
  sport: string;
  view: View;
  compare: () => void;
}) {
  const [chosen, setDay] = useState("");
  const selected = b.series.find((p) => p.day === chosen) ?? b.series.at(-1)!;
  const activities = view.activities.filter((a) => selected.ids.includes(a.id));
  const fmt = (v: number | null) => formatValue(v, b.unit);
  const matched = b.delta != null;
  const detail =
    b.metric === "efficiency" || b.metric === "load"
      ? "efficiency"
      : "progress";
  return (
    <>
      <div className="benchmark-unit">
        {sport === "strength"
          ? matched
            ? "Recent median"
            : "Latest reading"
          : metricName(sport, b.metric) + (matched ? " · recent median" : "")}
      </div>
      <div className="benchmark-result">
        <strong>{fmt(matched ? b.current : b.series.at(-1)!.value)}</strong>
        <ChangeLabel item={b} />
      </div>
      <div className="benchmark-note">
        {matched
          ? "Median up to " +
            dateText(data.previous.to) +
            " · " +
            fmt(b.previous)
          : "Latest · " +
            dateText(b.series.at(-1)!.day, { dateStyle: "medium" })}{" "}
        · Matching days {b.before} → {b.after}
      </div>
      <PerformanceChart data={data} item={b} sport={sport} select={setDay} />
      <div className="chart-caption">
        <span>
          {b.series.length >= 3
            ? "Line · median of 3 matching days"
            : "Daily values"}
          {paceUnit(b.unit) && " · faster ↑"}
        </span>
        {activities.length === 1 && (
          <button className="link" onClick={() => view.open(activities)}>
            {dateText(selected.day)} · {fmt(selected.value)} <ArrowUpRight />
          </button>
        )}
        {activities.length > 1 && (
          <details>
            <summary>
              {dateText(selected.day)} · {activities.length} sessions
            </summary>
            {activities.map((a) => (
              <button
                key={a.id}
                className="link"
                onClick={() => view.open([a])}
              >
                {a.start.slice(11, 16)} · {a.name} <ArrowUpRight />
              </button>
            ))}
          </details>
        )}
      </div>
      <Guidance item={b} sport={sport} />
      {b.metric !== "endurance" && b.metric !== "bodyweight" && (
        <a onClick={compare} href={"#" + sport + "/" + detail} className="link">
          Compare individual efforts <ArrowRight />
        </a>
      )}
    </>
  );
}

function Records({
  name,
  records,
  view,
}: {
  name: string;
  records: Progress["records"][string];
  view: View;
}) {
  const labels: Record<string, string> = {
    kg: "Heaviest set",
    bodyReps: "Most bodyweight reps",
    estimated: "Estimated 1RM",
  };
  const entries = Object.entries(records ?? {});
  return (
    <section className="panel records">
      <div className="section-title">
        <h2>Personal records</h2>
        <span>{name} · All time</span>
      </div>
      {entries.length ? (
        entries.map(([key, p]) => {
          const a = view.activities.find((a) => a.id === p.id);
          return (
            <button key={key} disabled={!a} onClick={() => a && view.open([a])}>
              <span>{labels[key]}</span>
              <strong>
                {key === "bodyReps"
                  ? num(p.reps, " reps")
                  : num(p.value, " kg", 1) +
                    (key === "kg" ? " × " + p.reps : "")}
              </strong>
              <small>{dateText(p.day, { dateStyle: "medium" })}</small>
              <ArrowUpRight size={16} />
            </button>
          );
        })
      ) : (
        <p>
          Log a weighted or bodyweight set with reps to see a record for this
          exercise.
        </p>
      )}
    </section>
  );
}

function ThresholdPower({
  profile,
  data,
}: {
  profile: Profile;
  data: Progress;
}) {
  const history = Object.entries(profile.ftpHistory)
    .filter(([day]) => day >= data.previous.from && day <= data.current.to)
    .sort();
  const values = history.map(([, v]) => v);
  const diff = values.at(-1)! - values[0];
  const start = Date.parse(data.previous.from);
  const span = Date.parse(data.current.to) - start;
  return (
    <section className="panel threshold-power">
      <div className="section-title">
        <h2>Functional threshold power</h2>
        <a href="#settings" className="link">
          Update FTP <ArrowRight />
        </a>
      </div>
      <div className="volume-summary">
        <strong>{num(profile.ftp, " W")}</strong>
        <span>Current · manually set</span>
        {history.length >= 2 && (
          <>
            <Spark
              values={values}
              dates={history.map(([day]) => (Date.parse(day) - start) / span)}
              ink={color("cycling")}
            />
            <b>
              {diff > 0 ? "+" : ""}
              {num(diff, " W")} between entries
            </b>
          </>
        )}
      </div>
      {history.length < 2 && (
        <p>
          FTP changes appear after two dated entries in this range. Save FTP in
          Settings to start a history.
        </p>
      )}
      {history.length > 0 && (
        <details>
          <summary>Saved FTP values · {history.length}</summary>
          <dl>
            {history.map(([day, v]) => (
              <div key={day}>
                <dt>{dateText(day, { dateStyle: "medium" })}</dt>
                <dd>{v} W</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}

export type Selection = {
  exercise?: string;
  metric?: string;
  event?: string;
  condition?: string;
  detail?: { event: string; condition: string };
};

export function SportProgress({
  data,
  sport,
  view,
  selection,
  update,
}: {
  data: Progress;
  sport: string;
  view: View;
  selection: Selection;
  update: (s: Selection) => void;
}) {
  const groups = data.sports[sport];
  const strength = sport === "strength";
  const rows = view.activities.filter(
    (a) =>
      a.sport === sport &&
      a.start >= data.previous.from &&
      a.start.slice(0, 10) <= data.current.to,
  );
  const exercises = strength
    ? [
        ...new Set([
          ...groups.map((g) => g.event),
          ...Object.keys(data.records),
        ]),
      ].sort()
    : [];
  const active =
    selection.exercise ||
    primary(groups)?.event ||
    groups[0]?.event ||
    exercises[0];
  const available = strength
    ? groups.filter((g) => g.event === active)
    : groups;
  const choices = metrics[sport].filter(
    (m) => !strength || available.some((g) => g.metric === m),
  );
  const current =
    selection.metric ||
    primary(available)?.metric ||
    available[0]?.metric ||
    metrics[sport][0];
  const options = available.filter((g) => g.metric === current);
  const events = Array.from(new Set(options.map((o) => o.event)));
  const event = selection.event ?? options[0]?.event;
  const matches = options.filter((g) => g.event === event);
  const b = selection.condition
    ? matches.find((g) => g.condition === selection.condition)
    : matches[0];
  const base = { exercise: strength ? active : undefined };
  const reset = () => update(base);
  return (
    <>
      <div className="progress-grid">
        <section className="panel benchmark">
          <div className="section-title">
            <h2>
              {strength
                ? "Exercise progress"
                : workload(current)
                  ? "Endurance volume"
                  : "Performance"}
            </h2>
            {strength && exercises.length > 0 && (
              <select
                aria-label="Exercise"
                value={active}
                onChange={(e) => update({ exercise: e.target.value })}
              >
                {exercises.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            )}
          </div>
          {!strength && (
            <div className="measure-switch" role="group" aria-label="Measure">
              {choices.map((m) => (
                <button
                  key={m}
                  aria-pressed={current === m}
                  onClick={() => update({ metric: m })}
                >
                  {m === "efficiency"
                    ? "Efficiency"
                    : m === "endurance"
                      ? "Endurance"
                      : m === "power"
                        ? "Power"
                        : "Pace"}
                </button>
              ))}
            </div>
          )}
          <div className="benchmark-controls">
            {strength && choices.length > 0 && (
              <select
                aria-label="Measure"
                value={current}
                onChange={(e) => update({ ...base, metric: e.target.value })}
              >
                {!choices.includes(current) && (
                  <option value={current}>{metricName(sport, current)}</option>
                )}
                {choices.map((m) => (
                  <option key={m} value={m}>
                    {metricName(sport, m)}
                  </option>
                ))}
              </select>
            )}
            {!strength && events.length > 1 ? (
              <select
                aria-label="Benchmark"
                value={event}
                onChange={(e) =>
                  update({ metric: current, event: e.target.value })
                }
              >
                {event && !events.includes(event) && <option>{event}</option>}
                {events.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            ) : (
              !strength && event && <span>{event}</span>
            )}
            {matches.length > 1 ? (
              <select
                aria-label="Matching conditions"
                value={b?.condition ?? selection.condition}
                onChange={(e) =>
                  update({
                    ...base,
                    metric: current,
                    event,
                    condition: e.target.value,
                  })
                }
              >
                {!b && <option>{selection.condition}</option>}
                {matches.map((o) => (
                  <option key={o.condition} value={o.condition}>
                    {o.condition} · {o.series.length}{" "}
                    {o.series.length === 1 ? "day" : "days"}
                  </option>
                ))}
              </select>
            ) : (
              (!strength || current === "load") &&
              (b || selection.condition) && (
                <span>{b?.condition ?? selection.condition}</span>
              )
            )}
          </div>
          {b ? (
            <GroupChart
              key={current + b.event + b.condition}
              item={b}
              data={data}
              sport={sport}
              view={view}
              compare={() =>
                update({
                  ...base,
                  metric: current,
                  event: b.event,
                  condition: b.condition,
                  detail: { event: b.event, condition: b.condition },
                })
              }
            />
          ) : (
            <Blank>
              <b>
                {rows.length
                  ? "No matching efforts in this range."
                  : "No sessions in this range."}
              </b>
              {requirements(sport, current)} Try a longer range.
              {available.length > 0 && (
                <button className="link" onClick={reset}>
                  Show available efforts
                </button>
              )}
            </Blank>
          )}
        </section>
        <TrainingVolume data={data} rows={rows} sport={sport} />
      </div>
      {sport === "cycling" && (
        <ThresholdPower profile={view.profile} data={data} />
      )}
      {strength && active && (
        <Records name={active} records={data.records[active]} view={view} />
      )}
    </>
  );
}
