import { useState } from "react";
import {
  ArrowRight,
  ChartNoAxesCombined,
  Plus,
  ChevronRight,
} from "lucide-react";
import {
  type View,
  type Status,
  type Activity,
  plus,
  monday,
  dateText,
  today,
  sports,
  color,
  label,
  create,
  duration,
  dist,
  num,
  sum,
} from "./model";
import { Metric, Pager, SessionsAndPlans, Blank } from "./components";
import { Recovery } from "./Recovery";

function TrainingWeek({ activities, plans }: View) {
  const [selected, setSelected] = useState("");
  const current = monday(today());
  const week = selected || current;
  const latest = activities[0] && monday(activities[0].start.slice(0, 10));
  const end = plus(week, 6);
  const inWeek = (day: string) => day >= week && day <= end;
  const rows = activities.filter((a) => inWeek(a.start.slice(0, 10)));
  const planned = plans.filter((p) => p.kind === "workout" && inWeek(p.day));
  const time = (sessions: Activity[]) => sum(sessions.map((a) => a.duration));
  const total = time(rows);
  const groups = [...sports, "other"]
    .map((sport) => {
      const sessions = rows.filter((a) =>
        sport === "other" ? !sports.includes(a.sport) : a.sport === sport,
      );
      return { sport, count: sessions.length, seconds: time(sessions) };
    })
    .filter((g) => g.sport !== "other" || g.count);
  const timed = groups.filter((g) => g.seconds);
  const load = rows.filter((a) => a.garminLoad != null);
  const showYear =
    week.slice(0, 4) !== today().slice(0, 4) ||
    end.slice(0, 4) !== today().slice(0, 4);
  return (
    <section className="panel training-week">
      <div className="section-title">
        <h2>Training week</h2>
        <Pager
          text={
            dateText(week) +
            " – " +
            dateText(end) +
            (showYear ? " " + end.slice(0, 4) : "")
          }
          onMove={(n) => setSelected(plus(week, n * 7))}
          reset={week !== current ? () => setSelected("") : undefined}
        />
      </div>
      {rows.length ? (
        <>
          <div className="week-content">
            <a className="time-ring" href={"#training/" + week}>
              <svg viewBox="0 0 120 120" aria-hidden="true">
                {!total ? (
                  <circle cx="60" cy="60" r="52" stroke="var(--line)" />
                ) : (
                  timed.map(({ sport, seconds }, index) => {
                    const span = (seconds! / total) * 100;
                    const start =
                      (timed
                        .slice(0, index)
                        .reduce((n, g) => n + g.seconds!, 0) /
                        total) *
                      100;
                    const gap = timed.length > 1 ? Math.min(0.65, span / 2) : 0;
                    return (
                      <circle
                        key={sport}
                        pathLength="100"
                        cx="60"
                        cy="60"
                        r="52"
                        stroke={color(sport)}
                        strokeDasharray={`${span - gap} ${100 - span + gap}`}
                        strokeDashoffset={-start - gap / 2}
                      />
                    );
                  })
                )}
              </svg>
              <span>Training time</span>
              <strong>{duration(total)}</strong>
              <span className="day-link">
                By day <ChevronRight size={13} />
              </span>
            </a>
            <div className="week-list">
              {groups.map(({ sport, count, seconds }) => (
                <a
                  key={sport}
                  href={sport === "other" ? "#activities" : "#" + sport}
                >
                  <i style={{ background: color(sport) }} />
                  <b>{label(sport)}</b>
                  <span>
                    {count} {count === 1 ? "session" : "sessions"}
                  </span>
                  <b>{duration(seconds)}</b>
                  <ChevronRight size={15} />
                </a>
              ))}
            </div>
          </div>
          <div className="week-totals metrics">
            <Metric name="Sessions" value={num(rows.length)} />
            <Metric
              name="Distance"
              value={dist(sum(rows.map((a) => a.distance)))}
            />
            <Metric
              name="Garmin load"
              value={num(sum(load.map((a) => a.garminLoad)))}
              hint={
                load.length !== rows.length
                  ? load.length + " of " + rows.length + " sessions"
                  : undefined
              }
            />
          </div>
          {rows.some((a) => a.duration == null) && (
            <small>Time excludes sessions with missing duration.</small>
          )}
        </>
      ) : (
        <Blank>
          <span className="block">No recorded sessions this week.</span>
          {latest && latest !== week && (
            <button className="link mt-3" onClick={() => setSelected(latest)}>
              Last active week <ArrowRight />
            </button>
          )}
        </Blank>
      )}
      {!!planned.length && (
        <a className="planned-time link" href={"#training/" + week}>
          {duration(sum(planned.map((p) => p.duration)))} planned this week{" "}
          <ArrowRight />
        </a>
      )}
    </section>
  );
}

export function Overview({ status, ...view }: View & { status: Status }) {
  return (
    <>
      <div className="pagehead">
        <div>
          <h1>Overview</h1>
          <p>
            {dateText(today(), {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </p>
        </div>
        <div className="actions">
          <a className="secondary" href="#review">
            <ChartNoAxesCombined />
            Training review
          </a>
          <button
            className="primary"
            onClick={() => view.edit(create("workout"))}
          >
            <Plus /> Plan workout
          </button>
        </div>
      </div>
      {!status.configured && (
        <a className="notice" href="#settings">
          Connect Garmin in Settings to start syncing <ArrowRight size={16} />
        </a>
      )}
      <div className="dashboard">
        <TrainingWeek {...view} />
        <Recovery days={view.days} />
        <SessionsAndPlans {...view} />
      </div>
    </>
  );
}
