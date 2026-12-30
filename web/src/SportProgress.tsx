import { type ReactNode, useState } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import { dateText, duration, num, type View } from "./model";
import { Blank } from "./components";
import {
  type Benchmark,
  type BenchmarkRecord,
  benchmarkKey,
  timelineLink,
  type Progress,
  primary,
  metricName,
  paceUnit,
} from "./progress";
import { ChangeLabel, formatValue, matchingDays } from "./ProgressUI";
import { Reading, fullDay } from "./Reading";
import { SeasonTrack } from "./SeasonTrack";
import { incompleteReason, incompleteWorkouts } from "./strength";
import { useLocalData } from "./useRecovery";
import { ThresholdPower } from "./ThresholdPower";
import { PerformanceChart, TrainingVolume } from "./ProgressCharts";

const metrics: Record<string, string[]> = {
  cycling: ["power", "efficiency", "endurance"],
  running: ["pace", "efficiency", "endurance"],
  strength: ["load", "reps", "sets", "volume", "bodyweight", "estimated"],
};

function requirements(sport: string, metric: string) {
  if (sport === "strength")
    return "Log named working sets with reps and weight, or mark bodyweight sets. Warm-ups are excluded.";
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
  record,
}: {
  item: Benchmark;
  data: Progress;
  sport: string;
  view: View;
  compare: () => void;
  record?: BenchmarkRecord;
}) {
  const [chosen, setDay] = useState("");
  const selected = b.series.find((p) => p.day === chosen) ?? b.series.at(-1)!;
  const activities = view.activities.filter((a) => selected.ids.includes(a.id));
  const source = record && view.activities.find((a) => a.id === record.id);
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
        · {matchingDays(b)}
      </div>
      <SeasonTrack
        view={view}
        from={data.previous.from}
        to={data.current.to}
        breaks={data.breaks}
      />
      <PerformanceChart
        data={data}
        item={b}
        sport={sport}
        select={setDay}
        record={record}
      />
      {source && record && (
        <button
          className="link record-link"
          onClick={() => view.open([source])}
        >
          <i />{" "}
          {b.metric === "estimated" ? "Highest estimate" : "Personal record"} ·{" "}
          {formatValue(record.value, b.unit)} · {fullDay(record.day)}{" "}
          <ArrowUpRight />
        </button>
      )}
      <div className="chart-caption">
        <span>
          {b.series.length >= b.window
            ? `Line · median of ${b.window} matching days`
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
      <Reading data={data} item={b} sport={sport} view={view} />
      <div className="chart-actions">
        <a href={timelineLink(sport, b)} className="link">
          See in timeline <ArrowRight />
        </a>
        {b.metric !== "endurance" && b.metric !== "bodyweight" && (
          <a
            onClick={compare}
            href={"#" + sport + "/" + detail}
            className="link"
          >
            Compare individual efforts <ArrowRight />
          </a>
        )}
      </div>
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

function MissingSets({ view }: { view: View }) {
  const pending = incompleteWorkouts(view.activities);
  if (!pending.length) return null;
  return (
    <section className="panel missing-sets">
      <details>
        <summary>
          Workouts to complete · {pending.length}{" "}
          {pending.length === 1 ? "workout" : "workouts"} · All time
        </summary>
        <p>
          These Garmin recordings are missing set details or exercise names.
          Named sets with reps make exercise comparisons possible.
        </p>
        <div className="set-queue">
          {pending.map((a) => (
            <div key={a.id}>
              <button className="set-session" onClick={() => view.open([a])}>
                <b>
                  {dateText(a.start, { dateStyle: "medium" })} ·{" "}
                  {a.start.slice(11, 16)}
                </b>
                <small>
                  {a.name} · {duration(a.duration)} · {incompleteReason(a)}
                </small>
              </button>
              <button
                className="link"
                onClick={() => view.logStrength({ target: a })}
              >
                Log exercises <ArrowRight />
              </button>
            </div>
          ))}
        </div>
      </details>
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
  lead,
}: {
  data: Progress;
  sport: string;
  view: View;
  selection: Selection;
  update: (s: Selection) => void;
  // Recorded sessions shown first. The benchmark then folds away while it has
  // nothing to compare.
  lead?: ReactNode;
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
    primary(groups, data.highlights[sport])?.event ||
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
  const { data: records, error: recordError } = useLocalData<BenchmarkRecord[]>(
    b && ["pace", "power", "load", "bodyweight", "estimated"].includes(b.metric)
      ? "progress/records?sport=" + sport
      : null,
    view.activities,
  );
  const reset = () => update(base);
  // Decided once, so choosing a measure without a comparison keeps it open.
  const [open, setOpen] = useState(b?.delta != null);
  const benchmark = (
    <section className="panel benchmark">
      <div className="section-title">
        <h2>
          {current === "endurance"
            ? "Endurance · longest distance"
            : b?.category === "volume"
              ? "Training volume"
              : current === "efficiency"
                ? "Efficiency"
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
            onChange={(e) => update({ metric: current, event: e.target.value })}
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
          record={records?.find((r) => benchmarkKey(r) === benchmarkKey(b))}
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
      {recordError && (
        <small role="alert">Personal records unavailable · {recordError}</small>
      )}
    </section>
  );
  return (
    <>
      {strength && <MissingSets view={view} />}
      <div className="progress-grid">
        {lead ?? benchmark}
        <TrainingVolume data={data} rows={rows} sport={sport} />
      </div>
      {lead && (
        <button
          className="panel more-toggle"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          Pace, heart rate and endurance <ChevronDown />
        </button>
      )}
      {lead && open && <div className="progress-grid single">{benchmark}</div>}
      {sport === "cycling" && <ThresholdPower view={view} data={data} />}
      {strength && active && (
        <Records name={active} records={data.records[active]} view={view} />
      )}
    </>
  );
}
