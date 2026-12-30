import { type ReactNode, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarCheck,
  ChartNoAxesCombined,
  Dumbbell,
  HeartPulse,
  Moon,
} from "lucide-react";
import {
  type View,
  type Status,
  color,
  dateText,
  duration,
  label,
  monday,
  num,
  sum,
  today,
} from "./model";
import { Blank } from "./components";
import { DailyEditor } from "./RecoveryForms";
import { Spark, TrainingVolume } from "./ProgressCharts";
import {
  ChangeLabel,
  ComparisonNote,
  description,
  matchingDays,
  ProgressData,
  ProgressRange,
  rangeLabel,
} from "./ProgressUI";
import {
  type OverviewData,
  footballSummary,
  leadEvidence,
  symptomSummary,
  trainingSummary,
} from "./overviewData";
import { type Progress, type RangeProps, weeklyReadings } from "./progress";
import { Priorities } from "./Priorities";
import { awaitingSets } from "./strength";
import { useLocalData } from "./useRecovery";
import { WeeklyOverview } from "./WeeklySummary";
import "./overview.css";

const readings = [
  ["sleep", "Sleep", Moon, "#7963bd", ""],
  ["hrv", "Overnight HRV", Activity, "#2174db", " ms"],
  ["resting", "Resting HR", HeartPulse, "#cf596c", " bpm"],
] as const;
type ReadingKey = (typeof readings)[number][0];
const reading = (key: ReadingKey, unit: string, v?: number | null) =>
  key === "sleep" ? duration(v) : num(v, unit, 1);
const when = (day: string) => (day === today() ? "Today" : dateText(day));
const signed = (seconds: number) =>
  Math.abs(seconds) < 60
    ? "Same"
    : (seconds > 0 ? "+" : "−") + duration(Math.abs(seconds));

function Focus({ data }: { data: OverviewData }) {
  const focus = data.priorities[0];
  const lead = leadEvidence(data.progress);
  let context: ReactNode;
  if (lead?.kind === "symptoms")
    context = symptomSummary(data.recovery.symptoms);
  else if (lead?.kind === "football") context = footballSummary(lead);
  else if (lead?.kind === "sport" && lead.highlight?.delta != null) {
    const b = lead.highlight;
    context = (
      <>
        {label(lead.sport)} · {description(b, lead.sport)} ·{" "}
        <ChangeLabel item={b} /> {matchingDays(b)}
      </>
    );
  }
  return (
    <section className="progress-focus" aria-label="Current focus">
      <ChartNoAxesCombined size={21} />
      <div>
        {focus && (
          <a className="season-goal" href="#settings">
            Season focus · {focus.goal}
          </a>
        )}
        <h2>{trainingSummary(data.training)}</h2>
        {context && <p>{context}</p>}
      </div>
    </section>
  );
}

function RecoveryToday({ data }: { data: OverviewData["recovery"] }) {
  const { checkIn, symptoms } = data;
  const shown = symptoms.slice(0, 4);
  return (
    <section className="panel">
      <div className="section-title">
        <h2>Latest recovery</h2>
        <a className="link" href="#recovery">
          View trends <ArrowRight />
        </a>
      </div>
      <div className="today-readings">
        {readings.map(([key, name, Icon, ink, unit]) => {
          const r = data.readings[key];
          return (
            <div key={key}>
              <span>
                <Icon color={ink} size={16} />
                {name}
              </span>
              <strong>{reading(key, unit, r?.value)}</strong>
              <small>{r ? when(r.day) : "Not recorded"}</small>
              {r?.usual != null && (
                <small>{reading(key, unit, r.usual)} avg, prior 14 days</small>
              )}
            </div>
          );
        })}
      </div>
      <div className="symptom-status">
        {shown.length ? (
          <>
            <small>Symptoms out of 10 · last 14 days</small>
            {shown.map((s) => (
              <div className="symptom-row" key={s.key}>
                <span>{s.name}</span>
                <div
                  className="symptom-days"
                  role="img"
                  aria-label={s.history
                    .filter((d) => d.level != null)
                    .map((d) => dateText(d.day) + " " + d.level)
                    .join(", ")}
                >
                  {s.history.map((d) => (
                    <i
                      key={d.day}
                      title={
                        dateText(d.day) +
                        " · " +
                        (d.level == null ? "Not rated" : d.level + "/10")
                      }
                      className={
                        d.level == null ? "unrated" : d.level ? "" : "zero"
                      }
                      style={
                        d.level ? { height: d.level * 10 + "%" } : undefined
                      }
                    />
                  ))}
                </div>
                <span>
                  {s.level}/10
                  {s.day !== today() && <small>{dateText(s.day)}</small>}
                </span>
              </div>
            ))}
            {symptoms.length > shown.length && (
              <a className="link" href="#recovery">
                {symptoms.length - shown.length} more
              </a>
            )}
          </>
        ) : (
          <small>No symptom ratings in the last 14 days</small>
        )}
        <small>
          {checkIn.latest
            ? "Last check-in " +
              when(checkIn.latest).toLowerCase() +
              (checkIn.streak > 1 ? ` · ${checkIn.streak} days in a row` : "")
            : "No check-ins yet"}
        </small>
      </div>
    </section>
  );
}

function TrainingContext({ data }: { data: OverviewData["training"] }) {
  const { previous, current, change } = data;
  const rows = data.sports.filter((s) => s.current || s.previous);
  const max = Math.max(
    1,
    ...rows.flatMap((s) => [s.current ?? 0, s.previous ?? 0]),
  );
  return (
    <section className="panel training-context">
      <div className="section-title">
        <h2>Training · last 14 days</h2>
        <a
          className="link"
          href={`#timeline?previous=${previous.from}&from=${current.from}&end=${current.to}`}
        >
          Explore timeline <ArrowRight />
        </a>
      </div>
      <div className="volume-summary">
        <strong>{duration(current.time)}</strong>
        <span>
          {change.delta == null
            ? "Incomplete records · changes hidden"
            : signed(change.delta) +
              " vs " +
              duration(previous.time) +
              " before"}
        </span>
      </div>
      {rows.length ? (
        <>
          {rows.map((s) => (
            <div className="sport-time" key={s.sport}>
              <span>{label(s.sport)}</span>
              <div className="time-track" aria-hidden="true">
                <span
                  style={{
                    width: (100 * (s.current ?? 0)) / max + "%",
                    background: color(s.sport),
                  }}
                />
                {s.previous != null && (
                  <b
                    style={{
                      left: `calc(${(100 * s.previous) / max}% - 1px)`,
                    }}
                  />
                )}
              </div>
              <span>{s.current === 0 ? "0m" : duration(s.current)}</span>
              <span>{s.delta == null ? "—" : signed(s.delta)}</span>
            </div>
          ))}
          <small>
            Bars show {dateText(current.from)} – {dateText(current.to)}. Lines
            mark the 14 days before.
          </small>
        </>
      ) : (
        <Blank>No timed sessions in the last 28 days.</Blank>
      )}
    </section>
  );
}

function Changes({ events }: { events: OverviewData["changes"] }) {
  if (!events.length) return null;
  return (
    <section className="panel">
      <div className="section-title">
        <h2>What changed</h2>
        <a className="link" href="#timeline">
          All changes <ArrowRight />
        </a>
      </div>
      <div className="change-list">
        {events.map((e) => (
          <article key={e.link + e.title}>
            <small>
              {dateText(e.day)} – {dateText(e.end)}
            </small>
            <h3>{e.title}</h3>
            {e.text.split(/(?<=\.) /).map((line) => (
              <p key={line}>{line}</p>
            ))}
            <a className="link" href={e.link}>
              Explore comparison <ArrowRight />
            </a>
          </article>
        ))}
      </div>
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
  const done = data?.recovery.checkIn.today;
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
        <>
          <Focus data={data} />
          <div className="status-grid">
            <RecoveryToday data={data.recovery} />
            <TrainingContext data={data.training} />
          </div>
          <Changes events={data.changes} />
          <Priorities
            progress={data.progress}
            version={version}
            activities={activities}
            open={view.open}
          />
        </>
      )}
      <More
        name="Weekly overview"
        hint={
          week.length
            ? duration(sum(week.map((a) => a.duration))) + " this week so far"
            : "No sessions yet this week"
        }
      >
        <WeeklyOverview
          version={version}
          activities={activities}
          days={days}
          profile={profile}
        />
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
