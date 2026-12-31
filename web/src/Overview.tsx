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
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import {
  type View,
  type Status,
  dateText,
  duration,
  label,
  num,
  tint,
  today,
} from "./model";
import { Sport } from "./components";
import { PainCell } from "./PainCell";
import { ReactionMarks } from "./ReactionMarks";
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
  type TrainingBoard,
  type UnratedRow,
  complaint,
  felt,
  headline,
  kindName,
  kindSport,
  nights,
  oftenWorse,
  quiet,
  quietText,
  ratingLabel,
  symptomTrend,
  verdict,
} from "./overviewData";
import {
  type Highlight,
  type Progress,
  type RangeProps,
  weeklyReadings,
} from "./progress";
import { RecentTraining } from "./RecentTraining";
import { ReturnLine } from "./ReturnToSport";
import {
  effortNote,
  effortTitle,
  heartRate,
  measured,
  sameEffortLine,
  sessionWords,
} from "./effortData";
import { awaitingSets } from "./strength";
import { metres } from "./swimData";
import { useLocalData } from "./useRecovery";
import { WeeklyOverview } from "./WeeklySummary";
import "./overview.css";

const readings = [
  ["sleep", "Sleep", Moon, ""],
  ["hrv", "Overnight HRV", Activity, " ms"],
  ["resting", "Resting HR", HeartPulse, " bpm"],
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
  if (row.level && b)
    return (
      <LevelDetail level={{ ...row.level, status: row.status }} item={b} />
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
      {row.effort && <small>{sameEffortLine(row.effort)}</small>}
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

// Pace or power at one heart rate, against the weeks before or before a break.
function LevelDetail({
  level,
  item: b,
}: {
  level: NonNullable<SportRow["level"]> & { status: SportRow["status"] };
  item: Highlight;
}) {
  const { back, pause, sport, apart } = level;
  const at = `${measured(sport)} at ${heartRate(level)}`;
  const note = effortNote({ ...level, highlight: b });
  if (b.delta == null)
    return (
      <>
        {back
          ? `Back since ${dateText(pause!.day!)} after ${pause!.gap} days without a ${sessionWords(sport).one}`
          : at}
        <small>
          {back || apart ? note : `${matchingDays(b)}, needs ${b.window} each`}
        </small>
      </>
    );
  return (
    <>
      {at}{" "}
      <b>
        {formatValue(b.previous, b.unit, true)} →{" "}
        {formatValue(b.current, b.unit)}
      </b>
      <small>
        {back ? effortTitle({ ...level, highlight: b }) : matchingDays(b)}
      </small>
      {note && <small>{note}</small>}
    </>
  );
}

const capital = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

function Verdict({ row }: { row: StatusRow }) {
  return (
    <span className={"status-verdict " + row.status}>
      {row.status === "improving" && <TrendingUp size={14} />}
      {["watch", "changed", "mixed", "lower"].includes(row.status) && (
        <TriangleAlert size={14} />
      )}
      {verdict(row)}
    </span>
  );
}

function BlockHead({
  name,
  link,
  children,
}: {
  name: string;
  link?: string;
  children?: ReactNode;
}) {
  return (
    <div className="block-head">
      <h2>
        {link ? (
          <a href={link}>
            {name} <ChevronRight size={16} />
          </a>
        ) : (
          name
        )}
      </h2>
      {children}
    </div>
  );
}

// Pain on top, training below it, on the same dates. The last column answers what
// the complaint in the first rows did the day after each kind of training.
function DayBoard({
  rows,
  training,
}: {
  rows: (SymptomRow | UnratedRow)[];
  training: TrainingBoard;
}) {
  const { days, complaint: main } = training;
  const trained = training.rows.some((row) => row.kind !== "rest");
  const gaps = rows.some(
    (row) => row.kind === "symptom" && row.history.some((d) => d.level == null),
  );
  return (
    <section className="panel day-board">
      <BlockHead name="Training and symptoms">
        <span>
          {dateText(days[0])} – {dateText(days[13])}
        </span>
      </BlockHead>
      <div className="day-row day-dates" aria-hidden="true">
        <span />
        <div className="day-cells">
          {days.map((day) => (
            <span key={day} className={day === today() ? "now" : ""}>
              {Number(day.slice(-2))}
            </span>
          ))}
        </div>
      </div>
      {rows.map((row) =>
        row.kind === "symptoms" ? (
          <a className="day-row" href="#check-in" key="symptoms">
            <span className="day-name">
              <b>Symptoms</b>
            </span>
            <span>No rating in the last seven days</span>
            <Verdict row={row} />
            <ChevronRight size={16} />
          </a>
        ) : (
          <a
            className="day-row"
            href={"#insights?complaint=" + row.key}
            key={row.key}
          >
            <span className="day-name">
              <b>{row.name}</b>
              <small>
                {ratingLabel(row.level)} {when(row.day)} · {symptomTrend(row)}
              </small>
            </span>
            <div
              className="day-cells"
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
                <PainCell
                  key={d.day}
                  level={d.level}
                  title={dateText(d.day) + " · " + ratingLabel(d.level)}
                />
              ))}
            </div>
            <Verdict row={row} />
            <ChevronRight size={16} />
          </a>
        ),
      )}
      <div className="day-row day-training">
        <span className="day-name">
          <b>Training</b>
          <small>
            {trained ? "Minutes per day" : "None in the last 14 days"}
          </small>
        </span>
        {main && (
          <span className="day-after">
            <b>{capital(complaint(main.name))} the day after</b>
            <small>Last 12 weeks</small>
          </span>
        )}
      </div>
      {training.rows.map((row) => (
        <TrainingRow key={row.kind} row={row} days={days} rated={!!main} />
      ))}
      {main && (
        <small>
          “Worse” means a higher rating the day after than the day before. A day
          with several kinds of training counts for each. A few days can be
          chance, and timing alone does not show a cause.
          {gaps && " Dashed days have no rating."}
        </small>
      )}
    </section>
  );
}

function TrainingRow({
  row: { kind, seconds, after },
  days,
  rated,
}: {
  row: TrainingBoard["rows"][number];
  days: string[];
  rated: boolean;
}) {
  const rest = kind === "rest";
  const time = (s: number) =>
    rest ? "no training" : s ? duration(s) : "no recorded time";
  const recorded = seconds.flatMap((s, i) =>
    s == null ? [] : [dateText(days[i]) + " " + time(s)],
  );
  return (
    <div className="day-row">
      <span className="day-name">
        <b>{kindName(kind)}</b>
        {kind === "strength" && <small>No exercises logged</small>}
      </span>
      <div className="day-cells" role="img" aria-label={recorded.join(", ")}>
        {seconds.map((s, i) => (
          <span
            key={days[i]}
            className={"minutes" + (rest && s != null ? " rest" : "")}
            title={
              s == null
                ? undefined
                : `${dateText(days[i])} · ${kindName(kind)} · ${time(s)}`
            }
            style={
              s == null || rest
                ? undefined
                : { background: tint(kindSport(kind)) }
            }
          >
            {s == null || rest ? "" : s ? Math.max(1, Math.round(s / 60)) : "•"}
          </span>
        ))}
      </div>
      {rated && (
        <span
          className={"day-after" + (after && oftenWorse(after) ? " often" : "")}
          title={
            after
              ? `${after.worse} worse, ${after.same} the same, ${after.better} better`
              : undefined
          }
        >
          {after ? (
            <>
              <ReactionMarks {...after} limit={4} />
              {after.worse} of {after.days} worse
            </>
          ) : (
            "No rated days yet"
          )}
        </span>
      )}
    </div>
  );
}

// Gaps stay open. The dashed line is the mean of the 28 nights before the shaded week.
function NightLine({
  series,
  usual,
  format,
}: {
  series: ReturnType<typeof nights>;
  usual: number | null;
  format: (v: number) => string;
}) {
  const values = series.flatMap((n) => (n.value == null ? [] : [n.value]));
  if (values.length < 2) return null;
  const all = usual == null ? values : [...values, usual];
  const low = Math.min(...all),
    span = Math.max(...all) - low || 1;
  const x = (i: number) => (100 * (i + 0.5)) / series.length;
  const y = (v: number) => 90 - (80 * (v - low)) / span;
  const last = series.map((n) => n.value != null).lastIndexOf(true);
  return (
    <div className="night-line">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <rect className="recent" x="80" width="20" height="100" />
        {usual != null && (
          <line className="usual" x2="100" y1={y(usual)} y2={y(usual)} />
        )}
        <path
          d={series
            .map((n, i) =>
              n.value == null
                ? ""
                : (series[i - 1]?.value == null ? "M" : "L") +
                  x(i) +
                  "," +
                  y(n.value) +
                  // A single night between two gaps still shows as a dot.
                  (series[i - 1]?.value == null && series[i + 1]?.value == null
                    ? "h.01"
                    : ""),
            )
            .join(" ")}
        />
        {series.map((n, i) => (
          <rect
            key={n.day}
            className="night"
            x={(100 * i) / series.length}
            width={100 / series.length}
            height="100"
          >
            <title>
              {dateText(n.day) +
                " · " +
                (n.value == null ? "No reading" : format(n.value))}
            </title>
          </rect>
        ))}
      </svg>
      <i style={{ left: x(last) + "%", top: y(series[last].value!) + "%" }} />
    </div>
  );
}

function RecoveryBoard({
  row,
  days,
}: {
  row: RecoveryRow;
  days: View["days"];
}) {
  const { feeling } = row;
  const [first, second] = feeling
    ? (["fatigue", "wellbeing"] as const)
        .filter((key) => feeling[key] != null)
        .map((key) => capital(felt(feeling, key)))
    : [];
  return (
    <section className="panel recovery-board">
      <BlockHead name="Recovery" link="#recovery">
        <Verdict row={row} />
      </BlockHead>
      <div className="night-readings">
        {readings.map(([key, name, Icon, unit]) => {
          const r = row.readings[key];
          return (
            <div key={key}>
              <small>
                <Icon size={14} /> {name}
                {r.day && " · " + when(r.day)}
              </small>
              <strong>{reading(key, unit, r.value)}</strong>
              <small>
                <b className={r.status}>
                  7 nights {reading(key, unit, r.recent)}
                </b>
                {" · "}
                {r.usual == null
                  ? "too few nights"
                  : "usually " + reading(key, unit, r.usual)}
              </small>
              <NightLine
                series={nights(days, key)}
                usual={r.usual}
                format={(v) => reading(key, unit, v)}
              />
            </div>
          );
        })}
        <div>
          <small>
            <Smile size={14} /> How you feel
            {feeling && " · " + when(feeling.day)}
          </small>
          <strong className={feeling?.poor.length ? "poor" : ""}>
            {first ?? "Not rated"}
          </strong>
          {second && <small>{second}</small>}
        </div>
      </div>
      <small>
        Last 35 nights. The dashed line is your usual level and the last 7
        nights are shaded.
      </small>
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
    </section>
  );
}

function SportBoard({ rows }: { rows: SportRow[] }) {
  const rest = rows.filter(quiet);
  return (
    <section className="panel sport-board">
      <BlockHead name="Sports" link="#performance" />
      {rows
        .filter((row) => !quiet(row))
        .map((row) => (
          <a
            className="sport-row"
            href={row.sport === "football" ? "#activities" : "#" + row.sport}
            key={row.sport}
          >
            <Sport sport={row.sport} />
            <b>{label(row.sport)}</b>
            <Verdict row={row} />
            <ChevronRight size={16} />
            <div>
              <SportDetail row={row} />
            </div>
          </a>
        ))}
      {rest.length > 0 && (
        <p>Also tracked · {rest.map(quietText).join(" · ")}</p>
      )}
    </section>
  );
}

function Headline({ data }: { data: OverviewData }) {
  const { title, gaps } = headline(data.rows);
  return (
    <section className="panel status-board" aria-label="Current status">
      {data.focus && (
        <a className="season-goal" href="#settings">
          Season focus · {data.focus}
        </a>
      )}
      <h2>{title}</h2>
      {gaps && <p>{gaps}</p>}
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
          A faster session can simply be a harder one, so endurance sports
          compare at the same heart rate. Steady runs and rides are converted to
          one heart rate, and both sides need similar efforts. Swims compare
          sets of one distance at a similar heart rate, or matched sets alone
          while those are too few. After two weeks or more off, the comparison
          is with the six weeks before that break.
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
        {readings.map(([key, name, Icon, unit]) => {
          const { current, pairs, delta } = data.recovery[key];
          return (
            <div key={key}>
              <span>
                <Icon size={17} />
                {name}
              </span>
              <Spark
                values={weeklyReadings(days, data.weeks, key)}
                ink="var(--body)"
              />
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
  hint?: string;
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
        {name} {hint && <span>{hint}</span>}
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
  const sportRows = data?.rows.filter((row) => row.kind === "sport") ?? [];
  const done = data?.checkedIn;
  const pending = awaitingSets(activities, today());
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
        <>
          <Headline data={data} />
          <DayBoard
            training={data.training}
            rows={data.rows.filter(
              (row) => row.kind === "symptom" || row.kind === "symptoms",
            )}
          />
          {data.rows.map(
            (row) =>
              row.kind === "recovery" && (
                <RecoveryBoard key="recovery" row={row} days={days} />
              ),
          )}
        </>
      )}
      <div className="overview-pair">
        <RecentTraining version={version} view={view} />
        {sportRows.length > 0 && <SportBoard rows={sportRows} />}
      </div>
      <More name="Weekly overview">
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
