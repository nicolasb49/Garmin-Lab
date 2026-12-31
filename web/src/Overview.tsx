import { type ReactNode, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarCheck,
  ChevronRight,
  Dumbbell,
  HeartPulse,
  Moon,
  Smile,
} from "lucide-react";
import {
  type View,
  type Status,
  dateText,
  duration,
  label,
  monday,
  num,
  sum,
  today,
} from "./model";
import { Sport } from "./components";
import { DailyEditor } from "./RecoveryForms";
import { Spark, TrainingVolume } from "./ProgressCharts";
import {
  ComparisonNote,
  description,
  formatValue,
  matchingDays,
  ProgressData,
  ProgressRange,
  rangeLabel,
} from "./ProgressUI";
import {
  type NightSign,
  type OverviewData,
  type RecoveryRow,
  type SportRow,
  type StatusRow,
  type SymptomRow,
  felt,
  headline,
  quiet,
  quietText,
  ratingLabel,
  symptomTrend,
  verdict,
} from "./overviewData";
import { type Progress, type RangeProps, weeklyReadings } from "./progress";
import { ReturnLine } from "./ReturnToSport";
import { awaitingSets } from "./strength";
import { metres } from "./swimData";
import { useLocalData } from "./useRecovery";
import { WeeklyOverview } from "./WeeklySummary";
import "./overview.css";

const readings = [
  ["sleep", "Sleep", Moon, "#7963bd", ""],
  ["hrv", "Overnight HRV", Activity, "#2174db", " ms"],
  ["resting", "Resting HR", HeartPulse, "#cf596c", " bpm"],
] as const;
const nightSigns: Record<
  NightSign["key"],
  [name: string, format: (v: number) => string]
> = {
  respiration: ["breathing rate", (v) => num(v, "/min")],
  awake: ["awake", (v) => (v < 60 ? "0m" : duration(v))],
  sleepStress: ["sleep stress", (v) => num(v)],
  hrv: ["HRV", (v) => num(v, " ms")],
  resting: ["resting HR", (v) => num(v, " bpm")],
};
type ReadingKey = (typeof readings)[number][0];
const reading = (key: ReadingKey, unit: string, v?: number | null) =>
  key === "sleep" ? duration(v) : num(v, unit, 1);
const when = (day: string) => (day === today() ? "today" : dateText(day));

function SportDetail({ row }: { row: SportRow }) {
  const { sport, sessions, last, highlight: b, longest, target } = row;
  if (sport === "football")
    return (
      <>
        {sessions} {sessions === 1 ? "session" : "sessions"} in the last 12
        weeks
        {last && <small>Last on {dateText(last)}</small>}
      </>
    );
  // The return has its own benchmark. A second one without a change adds nothing.
  if (row.status === "returning" && row.return)
    return <ReturnLine item={row.return} />;
  return (
    <>
      {b ? (
        <>
          {description(b, sport)}
          {b.delta != null && (
            <b>
              {" "}
              {formatValue(b.previous, b.unit, true)} →{" "}
              {formatValue(b.current, b.unit)}
            </b>
          )}
          <small>
            {sport !== "strength" && b.condition + " · "}
            {matchingDays(b)}
            {b.delta == null && `, needs ${b.window} each`}
          </small>
        </>
      ) : row.exercise ? (
        row.exercise + " · no matching sets in the last 12 weeks"
      ) : (
        "No comparable efforts yet"
      )}
      {target != null && (
        <small>
          {longest
            ? `Longest continuous freestyle ${metres(longest.value)} of ${metres(target)} · ${dateText(longest.day)}`
            : `No continuous freestyle set toward ${metres(target)} yet`}
        </small>
      )}
      {row.return && <ReturnLine item={row.return} />}
    </>
  );
}

const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

function RecoveryDetail({ row }: { row: RecoveryRow }) {
  const { feeling } = row;
  const [first, second] = feeling
    ? (["fatigue", "wellbeing"] as const)
        .filter((key) => feeling[key] != null)
        .map((key) => capital(felt(feeling, key)))
    : [];
  return (
    <div className="status-readings">
      {readings.map(([key, name, Icon, ink, unit]) => {
        const r = row.readings[key];
        return (
          <span key={key}>
            <small>
              <Icon color={ink} size={14} /> {name}
            </small>
            <b className={r.status}>{reading(key, unit, r.recent)}</b>
            <small>
              {r.usual == null
                ? "Too few nights"
                : "usually " + reading(key, unit, r.usual)}
            </small>
            {r.day && (
              <small>
                {when(r.day)} {reading(key, unit, r.value)}
              </small>
            )}
          </span>
        );
      })}
      <span>
        <small>
          <Smile color="#3c8b99" size={14} /> How you feel
        </small>
        <b className={feeling?.poor.length ? "outside" : ""}>
          {first ?? "Not rated"}
        </b>
        {second && <small>{second}</small>}
        {feeling && <small>{when(feeling.day)}</small>}
      </span>
      {row.night && (
        <p>
          <b>Last night stood out</b>{" "}
          {row.night
            .map(({ key, value, usual }) => {
              const [name, format] = nightSigns[key];
              return `${name} ${format(value)} (usually ${format(usual)})`;
            })
            .join(" · ")}
        </p>
      )}
    </div>
  );
}

function SymptomDetail({ row }: { row: SymptomRow }) {
  return (
    <div className="status-symptom">
      <span>
        <b>{ratingLabel(row.level)}</b> {when(row.day)}
        <small>{symptomTrend(row)}</small>
      </span>
      <div
        className="symptom-days"
        role="img"
        aria-label={
          "Last 14 days: " +
          row.history
            .filter((d) => d.level != null)
            .map((d) => dateText(d.day) + " " + d.level)
            .join(", ")
        }
      >
        {row.history.map((d) => (
          <i
            key={d.day}
            title={dateText(d.day) + " · " + ratingLabel(d.level)}
            className={d.level == null ? "unrated" : d.level ? "" : "zero"}
            style={d.level ? { height: d.level * 10 + "%" } : undefined}
          />
        ))}
      </div>
    </div>
  );
}

function parts(row: StatusRow): [link: string, name: ReactNode, ReactNode] {
  if (row.kind === "recovery")
    return ["#recovery", "Recovery", <RecoveryDetail row={row} />];
  if (row.kind === "symptom")
    return [
      "#insights?complaint=" + row.key,
      row.name,
      <SymptomDetail row={row} />,
    ];
  if (row.kind === "symptoms")
    return ["#check-in", "Symptoms", "No rating in the last seven days"];
  return [
    row.sport === "football" ? "#activities" : "#" + row.sport,
    <>
      <Sport sport={row.sport} />
      {label(row.sport)}
    </>,
    <SportDetail row={row} />,
  ];
}

function StatusBoard({ data }: { data: OverviewData }) {
  const { title, gaps } = headline(data.rows);
  const rest = data.rows.filter(quiet);
  return (
    <section className="panel status-board" aria-label="Current status">
      {data.focus && (
        <a className="season-goal" href="#settings">
          Season focus · {data.focus}
        </a>
      )}
      <h2>{title}</h2>
      {gaps && <p>{gaps}</p>}
      <div className="status-rows">
        {data.rows
          .filter((row) => !quiet(row))
          .map((row) => {
            const [link, name, detail] = parts(row);
            return (
              <a className="status-row" href={link} key={link}>
                <span className="status-name">{name}</span>
                <span className={"status-verdict " + row.status}>
                  {verdict(row)}
                </span>
                <div>{detail}</div>
                <ChevronRight size={16} />
              </a>
            );
          })}
      </div>
      {rest.length > 0 && (
        <p>Also tracked · {rest.map(quietText).join(" · ")}</p>
      )}
      <details>
        <summary>How verdicts work</summary>
        <p>
          Sports compare matched efforts from the last six weeks with the six
          before. A verdict needs at least three matching days in each, or five
          for swimming. The median must move by 3% or more and leave the middle
          half of the earlier days. Effort, equipment and conditions can still
          explain a difference.
        </p>
        <p>
          Recovery compares seven nights with the 28 before. A measure stands
          out once its average shifts by your usual night-to-night variation in
          the less favourable direction. An unusual last night and high fatigue
          or poor wellbeing in your latest check-in each count as one more sign.
          Two signs ask for a look. Either of them next to a usual week shows as
          mixed signals.
        </p>
        <p>
          Last night stands out when at least two of breathing rate, time awake,
          sleep stress, HRV and resting HR move 1.5 times your usual variation
          or more in the less favourable direction. It says nothing about the
          reason.
        </p>
        <p>
          Symptoms combine level and direction. Ratings of 3 or more, or a rise
          of at least one point over three days, always ask for a look. These
          rules are practical cutoffs, not medical ones.
        </p>
      </details>
    </section>
  );
}

function RecoveryAverages({
  data,
  days,
}: {
  data: Progress;
  days: View["days"];
}) {
  return (
    <section className="panel recovery-summary">
      <div className="section-title">
        <h2>Recovery averages</h2>
      </div>
      <p>Last {data.weeks.length / 2} weeks · matched weekdays</p>
      <div className="recovery-rows">
        {readings.map(([key, name, Icon, ink, unit]) => {
          const { current, pairs, delta } = data.recovery[key];
          return (
            <div key={key}>
              <span>
                <Icon color={ink} size={17} />
                {name}
              </span>
              <Spark values={weeklyReadings(days, data.weeks, key)} ink={ink} />
              <strong>{reading(key, unit, current)}</strong>
              <small>
                {delta == null
                  ? pairs
                    ? "Few pairs"
                    : "No pairs"
                  : delta === 0
                    ? "Same"
                    : (delta > 0 ? "+" : "−") +
                      reading(key, unit, Math.abs(delta))}
              </small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Supporting detail loads only when opened.
function More({
  name,
  hint,
  children,
}: {
  name: string;
  hint: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="panel overview-more"
      onToggle={(e) => {
        if (e.target === e.currentTarget) setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        {name} <span>{hint}</span>
      </summary>
      {open && children}
    </details>
  );
}

export default function Overview({
  status,
  weeks,
  change,
  ...view
}: View & RangeProps & { status: Status }) {
  const { activities, days, profile } = view;
  const [revision, setRevision] = useState(0);
  const [checkingIn, checkIn] = useState(false);
  const refresh = () => setRevision((n) => n + 1);
  const version = useMemo(
    () => ({ activities, days, revision }),
    [activities, days, revision],
  );
  const { data, error } = useLocalData<OverviewData>("overview", version);
  const done = data?.checkedIn;
  const pending = awaitingSets(activities, today());
  const week = activities.filter(
    (a) => a.start.slice(0, 10) >= monday(today()),
  );
  return (
    <div className="progress-workspace overview">
      <div className="pagehead">
        <div>
          <h1>Overview</h1>
          <p>
            {dateText(today(), {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
            {data && " · Comparisons end " + dateText(data.asOf)}
          </p>
        </div>
        <div className="actions flex-wrap">
          {pending && (
            <button
              className="secondary"
              onClick={() => view.logStrength({ target: pending })}
            >
              <Dumbbell /> Log sets ·{" "}
              {pending.start.startsWith(today())
                ? "today"
                : dateText(pending.start)}
            </button>
          )}
          <button
            className={data && !done ? "primary" : "secondary"}
            onClick={() => checkIn(true)}
          >
            <CalendarCheck /> {done ? "Edit check-in" : "Daily check-in"}
          </button>
        </div>
      </div>
      {!status.configured && (
        <a className="notice" href="#settings">
          Connect Garmin in Settings to start syncing <ArrowRight size={16} />
        </a>
      )}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={refresh}>
            Retry
          </button>
        </p>
      ) : !data ? (
        <p role="status" className="py-8">
          Reading your latest training…
        </p>
      ) : (
        <StatusBoard data={data} />
      )}
      <More
        name="Weekly overview"
        hint={
          week.length
            ? duration(sum(week.map((a) => a.duration))) + " this week so far"
            : "No sessions yet this week"
        }
      >
        <WeeklyOverview activities={activities} days={days} profile={profile} />
      </More>
      <More name="Volume and recovery history" hint={rangeLabel(weeks)}>
        <div className="progress-workspace">
          <ProgressRange weeks={weeks} change={change} />
          <ProgressData
            activities={activities}
            weeks={weeks}
            revision={revision}
          >
            {(progress) => (
              <>
                <div className="progress-grid overview-grid">
                  <TrainingVolume data={progress} />
                  <RecoveryAverages data={progress} days={days} />
                </div>
                <ComparisonNote data={progress} />
              </>
            )}
          </ProgressData>
        </div>
      </More>
      {checkingIn && (
        <DailyEditor
          initialDay={today()}
          close={() => {
            checkIn(false);
            refresh();
          }}
          saved={() => {
            checkIn(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}
