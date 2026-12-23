import { Weekly } from "./Weekly";
import { WeeklySummary } from "./WeeklySummary";
import { useState } from "react";
import {
  ArrowRight,
  ChevronRight,
  Plus,
  Activity,
  Moon,
  HeartPulse,
  ChartNoAxesCombined,
} from "lucide-react";
import {
  type View,
  type Status,
  dateText,
  sports,
  color,
  label,
  create,
  duration,
  num,
  clock,
} from "./model";
import { Sport } from "./components";
import { QuickCheckIn } from "./RecoveryForms";
import { BenchmarkSpark, Spark, TrainingVolume } from "./ProgressCharts";
import {
  ChangeLabel,
  ComparisonNote,
  description,
  formatValue,
  ProgressData,
  ProgressRange,
  rangeLabel,
  changeLabel,
} from "./ProgressUI";
import {
  type Progress,
  type RangeProps,
  direction,
  orderedSports,
  featuredSport,
  primary,
  weeklyReadings,
} from "./progress";

const readings = [
  ["sleep", "Sleep", Moon, "#7963bd", ""],
  ["hrv", "Night HRV", Activity, "#2174db", " ms"],
  ["resting", "Resting HR", HeartPulse, "#cf596c", " bpm"],
] as const;

function RecoverySummary({
  data,
  days,
  refresh,
}: {
  refresh: () => void;
  data: Progress;
  days: View["days"];
}) {
  return (
    <section className="panel recovery-summary">
      <div className="section-title">
        <h2>Recovery</h2>
        <a className="link" href="#recovery">
          View trends <ArrowRight />
        </a>
      </div>
      <p>Last {data.weeks.length / 2} weeks · matched daily averages</p>
      <div className="recovery-rows">
        {readings.map(([key, name, Icon, ink, unit]) => {
          const { current, previous, pairs, delta } = data.recovery[key];
          const fmt = (v: number | null) =>
            key === "sleep" ? duration(v) : num(v, unit, 1);
          return (
            <div
              key={key}
              title={
                pairs + " paired days · " + fmt(previous) + " → " + fmt(current)
              }
            >
              <span>
                <Icon color={ink} size={17} />
                {name}
              </span>
              <Spark values={weeklyReadings(days, data.weeks, key)} ink={ink} />
              <strong>{fmt(current)}</strong>
              <small>
                {delta == null
                  ? pairs
                    ? "Few pairs"
                    : "No pairs"
                  : delta === 0
                    ? "Same"
                    : (delta > 0 ? "+" : "−") + fmt(Math.abs(delta))}
              </small>
            </div>
          );
        })}
      </div>
      <QuickCheckIn refresh={refresh} />
    </section>
  );
}

const need: Record<string, string> = {
  swimming: "Pool lengths with stroke and distance",
  running: "Continuous running or steady HR data",
  cycling: "Recorded power over five minutes",
  strength: "Named exercises with sets and reps",
};

function RecoveryFocus({ data }: { data: Progress }) {
  const { ratedDays, zeroDays, rehab, checkIns } = data.tracking!;
  const area = data.priorities[0].area;
  const symptoms = area !== "recovery";
  const metric = readings
    .filter(([key]) => data.recovery[key].delta != null)
    .sort(([a], [b]) => data.recovery[b].pairs - data.recovery[a].pairs)[0];
  const parts: string[] = [];
  if (symptoms && ratedDays) {
    parts.push(
      `${ratedDays} ${ratedDays === 1 ? "day" : "days"} with symptom ratings · ${zeroDays} with only zero ratings`,
    );
  }
  if (area !== "symptoms" && metric) {
    const [key, name, , , unit] = metric;
    const c = data.recovery[key];
    const fmt = (v: number | null) =>
      key === "sleep" ? duration(v) : num(v, unit, 1);
    parts.push(
      `${name} · ${fmt(c.previous)} → ${fmt(c.current)} across ${c.pairs} paired days`,
    );
  }
  if (rehab && symptoms)
    parts.push(`${rehab} rehab ${rehab === 1 ? "session" : "sessions"}`);
  if (!parts.length)
    parts.push(
      area === "symptoms"
        ? "No symptom ratings recorded"
        : `${checkIns} daily check-in${checkIns === 1 ? "" : "s"} · Too few paired readings for a recovery comparison`,
    );
  return (
    <a href={area === "symptoms" ? "#symptoms" : "#recovery"}>
      <strong>
        {area === "symptoms" ? "Symptoms" : "Recovery"} · Last{" "}
        {data.weeks.length / 2} weeks
      </strong>
      {" · "}
      {parts.join(" · ")} <ChevronRight size={16} />
    </a>
  );
}

function FocusSummary({
  data,
  activities,
}: {
  data: Progress;
  activities: View["activities"];
}) {
  const focus = data.priorities[0];
  const football = focus?.area === "football";
  const sessions = football
    ? activities.filter(
        (a) =>
          /football|soccer/i.test(a.sport) &&
          a.start >= data.current.from &&
          a.start.slice(0, 10) <= data.current.to,
      ).length
    : 0;
  return (
    <div className="progress-focus">
      <ChartNoAxesCombined size={21} />
      <div>
        {focus && (
          <a className="season-goal" href="#settings">
            Season focus · {focus.goal}
          </a>
        )}
        {data.tracking ? (
          <RecoveryFocus data={data} />
        ) : football ? (
          <a href="#activities">
            <strong>Football</strong> · {sessions}{" "}
            {sessions === 1 ? "session" : "sessions"} recorded in the last{" "}
            {data.weeks.length / 2} weeks.
            <ChevronRight size={16} />
          </a>
        ) : (
          <ProgressSummary data={data} />
        )}
      </div>
    </div>
  );
}

function ProgressSummary({ data }: { data: Progress }) {
  const headline = featuredSport(sports, data);
  const days = data.changes.trainingDays;

  const b = headline?.item;
  let finding = "";
  if (b?.unit === "swim") {
    finding = `Median pace was ${clock(b.current)} per 100 m across ${b.after} matching days in the last ${data.weeks.length / 2} weeks.`;
  } else if (b) {
    const steady = direction(b) === "steady";
    finding = steady
      ? "held steady (under 1% change)"
      : b.unit === "pace"
        ? "was " + changeLabel(b) + " per km"
        : (b.delta! > 0 ? "rose by " : "fell by ") +
          formatValue(Math.abs(b.delta!), b.unit);
    finding += ` across ${b.before + b.after} matching days.`;
  }
  return (
    <>
      {b ? (
        <a href={"#" + headline.sport}>
          <strong>
            {label(headline.sport)} · {description(b, headline.sport)}
          </strong>{" "}
          {b.unit === "swim" && "· "}
          {finding}
          <ChevronRight size={16} />
        </a>
      ) : (
        <span>
          {days.delta != null &&
          data.previous.sessions + data.current.sessions > 0
            ? "Training days went from " +
              days.previous +
              " to " +
              days.current +
              " across the two halves. "
            : ""}
          {data.previous.sessions + data.current.sessions
            ? "Each half needs five matching days for swim pace or three for other measures."
            : "No sessions recorded in this period. Try a longer range or check sync."}
        </span>
      )}
    </>
  );
}

function BySport({ data }: { data: Progress }) {
  return (
    <section className="panel sport-overview">
      <div className="section-title">
        <h2>Performance by sport</h2>
        <a className="link" href="#review">
          Training review <ArrowRight />
        </a>
      </div>
      <div className="sport-line column-labels">
        <span>Sport</span>
        <span>Comparable effort</span>
        <span>Trend</span>
        <span>Latest</span>
        <span>Last {data.weeks.length / 2} weeks</span>
      </div>
      {orderedSports(sports, data.priorities).map((s) => {
        const b = primary(data.sports[s]),
          latest = b?.series.at(-1);
        const time = data.changes[s];
        return (
          <a key={s} href={"#" + s} className="sport-line">
            <span className="sport-name">
              <Sport sport={s} />
              {label(s)}
            </span>
            <div className="sport-context">
              {b ? (
                <>
                  {description(b, s)}
                  <small>
                    {s === "strength"
                      ? b.metric === "load"
                        ? "Weight at fixed reps"
                        : ""
                      : b.condition}
                  </small>
                </>
              ) : (
                <small>
                  {time.previous === 0 && time.current === 0
                    ? "No sessions recorded"
                    : need[s]}
                </small>
              )}
            </div>
            <div className="row-trend">
              {b && <BenchmarkSpark data={data} item={b} ink={color(s)} />}
            </div>
            <div className="row-latest">
              {b && latest ? (
                <>
                  {formatValue(latest.value, b.unit)}
                  <small>
                    {dateText(latest.day, {
                      day: "numeric",
                      month: "short",
                      year: "2-digit",
                    })}
                  </small>
                </>
              ) : (
                "—"
              )}
            </div>
            <div className="sport-change">
              {b ? (
                <>
                  <ChangeLabel item={b} />
                  {b.unit === "swim" && b.delta != null && (
                    <small>Earlier → recent median</small>
                  )}
                </>
              ) : (
                <span className="progress-change unknown">No benchmark</span>
              )}
              {b?.delta == null &&
              time.delta != null &&
              (time.current || time.previous) ? (
                <small>
                  Time {duration(time.previous)} → {duration(time.current)}
                </small>
              ) : null}
            </div>
            <ChevronRight size={16} />
          </a>
        );
      })}
      <ComparisonNote data={data} />
    </section>
  );
}

export default function Overview({
  status,
  weeks,
  change,
  ...view
}: View & RangeProps & { status: Status }) {
  const [revision, refresh] = useState(0);
  return (
    <div className="progress-workspace">
      <div className="pagehead progress-heading">
        <div>
          <h1>Overview</h1>
          <p>{rangeLabel(weeks)}</p>
        </div>
        <ProgressRange weeks={weeks} change={change} />
        <button
          className="primary"
          onClick={() => view.edit(create("workout"))}
        >
          <Plus /> Plan workout
        </button>
      </div>
      {!status.configured && (
        <a className="notice" href="#settings">
          Connect Garmin in Settings to start syncing <ArrowRight size={16} />
        </a>
      )}
      <ProgressData
        activities={view.activities}
        weeks={weeks}
        revision={revision}
      >
        {(data) => {
          const recovery = (
            <RecoverySummary
              data={data}
              days={view.days}
              refresh={() => refresh((n) => n + 1)}
            />
          );
          return (
            <>
              <FocusSummary data={data} activities={view.activities} />
              <WeeklySummary
                activities={view.activities}
                days={view.days}
                profile={view.profile}
              />
              <Weekly />
              {!data.tracking && <BySport data={data} />}
              <div className="progress-grid overview-grid">
                {data.tracking && recovery}
                <TrainingVolume data={data} />
                {!data.tracking && recovery}
              </div>
              {data.tracking && <BySport data={data} />}
            </>
          );
        }}
      </ProgressData>
    </div>
  );
}
