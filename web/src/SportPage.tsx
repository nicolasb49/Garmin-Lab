import { lazy, useState } from "react";
import { Plus, Dumbbell } from "lucide-react";
import {
  type View,
  type Profile,
  type Activity,
  clock,
  today,
  monday,
  plus,
  create,
  dateText,
  sportMetrics,
  sum,
  num,
  duration,
  sportName,
} from "./model";
import { Metric, Sport, SessionsAndPlans, Blank } from "./components";
import { Period, WeeklyTrends } from "./Trends";

const Comparison = lazy(() => import("./Comparison"));

const tabs = [
  ["summary", "Summary"],
  ["trends", "Weekly trends"],
  ["progress", "Progress"],
  ["efficiency", "Efficiency"],
] as const;

function SwimThreshold({ css, cssSamples }: Profile) {
  const distances = [200, 400] as const;
  const missing = distances.filter((d) => !cssSamples[d].count);
  return (
    <section className="swim-threshold">
      <div className="section-title">
        <h2>Critical Swim Speed</h2>
        <span>Freestyle · All time</span>
      </div>
      <div className="metrics">
        <Metric name="CSS pace" value={clock(css)} hint="min / 100 m" />
        {distances.map((d) => {
          const { mean, count } = cssSamples[d];
          return (
            <Metric
              key={d}
              name={d + " m avg"}
              value={clock(mean)}
              hint={count + (count === 1 ? " interval" : " intervals")}
            />
          );
        })}
      </div>
      <small>
        {missing.length
          ? "To estimate CSS, record a continuous freestyle interval at " +
            missing.map((d) => d + " m").join(" and ") +
            " in the pool."
          : css == null
            ? "CSS is unavailable because the 400 m average must be longer than the 200 m average."
            : "CSS pace = (400 m average − 200 m average) ÷ 2. This estimate uses all continuous freestyle intervals, including easy efforts."}
      </small>
    </section>
  );
}

function Summary({ sport, rows }: { sport: string; rows: Activity[] }) {
  if (!rows.length)
    return <Blank>No sessions in these weeks. Try a longer period.</Blank>;
  return (
    <>
      <div className="metrics sport-summary">
        {sportMetrics(sport, rows).map((m) => (
          <Metric key={m.name} {...m} />
        ))}
      </div>
      {sport === "strength" && rows.some((a) => a.volume != null) && (
        <small className="volume-note">
          External volume · {num(sum(rows.map((a) => a.volume)), " kg·reps", 1)}{" "}
          across {rows.filter((a) => a.volume != null).length} of {rows.length}{" "}
          sessions
        </small>
      )}
      {sport === "swimming" && (
        <details>
          <summary>Swim time and breaks</summary>
          <div className="metrics">
            <Metric
              name="Timer time"
              value={duration(sum(rows.map((a) => a.duration)))}
            />
            <Metric
              name="Rest & pauses"
              value={duration(sum(rows.map((a) => a.restTime)))}
            />
            <Metric
              name="Elapsed time"
              value={duration(sum(rows.map((a) => a.elapsedTime)))}
            />
          </div>
          <p>
            Active pace excludes rests and timer stops. Totals use available
            measurements.
          </p>
        </details>
      )}
    </>
  );
}

export function SportPage({
  sport,
  tab,
  ...view
}: View & { sport: string; tab?: string }) {
  const [weeks, setWeeks] = useState("12");
  const mode = tabs.find(([id]) => id === tab)?.[0] ?? "summary";
  const start = plus(monday(today()), -7 * (Number(weeks) - 1));
  const end = today();
  const rows = view.activities.filter(
    (a) => a.sport === sport && a.start >= start && a.start.slice(0, 10) <= end,
  );
  const range = (d: string) =>
    dateText(d, { day: "numeric", month: "short", year: "numeric" });
  return (
    <>
      <div className="pagehead sport-head">
        <div className="flex items-center gap-3">
          <Sport sport={sport} />
          <h1>{sportName(sport)}</h1>
        </div>
        <div className="actions">
          <Period weeks={weeks} change={setWeeks} />
          <button
            className={sport === "strength" ? "secondary" : "primary"}
            onClick={() => view.edit({ ...create("workout"), sport })}
          >
            <Plus /> Plan workout
          </button>
          {sport === "strength" && (
            <button className="primary" onClick={() => view.logStrength({})}>
              <Dumbbell />
              Log strength
            </button>
          )}
        </div>
      </div>
      <nav className="analysis-nav" aria-label="Sport analysis">
        {tabs.map(([id, text]) => (
          <a
            key={id}
            href={"#" + sport + (id === "summary" ? "" : "/" + id)}
            aria-current={mode === id ? "page" : undefined}
          >
            {text}
          </a>
        ))}
      </nav>
      <div className="panel analysis">
        {mode === "summary" ? (
          <>
            <div className="section-title">
              <h2>Training summary</h2>
              <span>
                {range(start)} – {range(end)}
              </span>
            </div>
            <Summary sport={sport} rows={rows} />
            {sport === "swimming" && <SwimThreshold {...view.profile} />}
          </>
        ) : mode === "trends" ? (
          <WeeklyTrends {...view} rows={rows} sport={sport} weeks={weeks} />
        ) : (
          <Comparison
            key={mode}
            mode={mode}
            weeks={weeks}
            sport={sport}
            activities={view.activities}
            open={view.open}
          />
        )}
      </div>
      {mode === "summary" && (
        <div className="dashboard">
          <SessionsAndPlans {...view} sport={sport} />
        </div>
      )}
    </>
  );
}
