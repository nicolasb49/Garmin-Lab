import { lazy, useState } from "react";
import { Plus, Dumbbell } from "lucide-react";
import {
  type View,
  type Activity,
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
import { Metric, Sport, Blank } from "./components";

import { WeeklyTrends } from "./Trends";

import { type RangeProps } from "./progress";
import {
  ComparisonNote,
  completedDay,
  ProgressData,
  ProgressRange,
  rangeLabel,
} from "./ProgressUI";
import { AskLink } from "./Navigation";
import { ReturnToSport } from "./ReturnToSport";
import { RecentRuns } from "./RecentRuns";
import { SameEffortPanel } from "./SameEffort";
import { SportProgress, type Selection } from "./SportProgress";

const SwimmingProgress = lazy(() => import("./SwimmingProgress"));
const Comparison = lazy(() => import("./Comparison"));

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

export default function SportPage({
  sport,
  tab,
  weeks,
  change,
  reload,
  ...view
}: View &
  RangeProps & { sport: string; tab?: string; reload: () => Promise<void> }) {
  const [selection, setSelection] = useState<Selection>({});
  const compare = tab === "progress" || tab === "efficiency";
  const weekly = tab === "trends";
  const start = plus(monday(today()), -7 * (Number(weeks) - 1));
  const rows = view.activities.filter(
    (a) =>
      a.sport === sport && a.start >= start && a.start.slice(0, 10) <= today(),
  );
  return (
    <div className="progress-workspace">
      <div className="pagehead progress-heading">
        <div className="flex items-center gap-3">
          <Sport sport={sport} />
          <div>
            <h1>{sportName(sport)}</h1>
            <p>
              {weekly
                ? dateText(start, { dateStyle: "medium" }) +
                  " – " +
                  dateText(today(), { dateStyle: "medium" }) +
                  " · Calendar weeks"
                : rangeLabel(weeks)}
            </p>
          </div>
        </div>
        <ProgressRange weeks={weeks} change={change} />
        <div className="actions">
          <AskLink
            sport={sport}
            start={plus(completedDay(), 1 - 7 * Number(weeks))}
            end={completedDay()}
          />
          <button
            className={sport === "strength" ? "secondary" : "primary"}
            onClick={() => view.edit({ ...create("workout"), sport })}
          >
            <Plus /> Plan workout
          </button>
          {sport === "strength" && (
            <button className="primary" onClick={() => view.logStrength({})}>
              <Dumbbell /> Log strength
            </button>
          )}
        </div>
      </div>
      <nav className="analysis-nav" aria-label="Sport analysis">
        <a
          href={"#" + sport}
          aria-current={!compare && !weekly ? "page" : undefined}
        >
          Progress
        </a>
        <a
          href={"#" + sport + "/progress"}
          aria-current={compare ? "page" : undefined}
        >
          Compare efforts
        </a>
        <a
          href={"#" + sport + "/trends"}
          aria-current={weekly ? "page" : undefined}
        >
          Weekly stats
        </a>
      </nav>
      {!weekly &&
        !compare &&
        (sport === "running" ? (
          <SameEffortPanel sport="running" view={view} />
        ) : (
          <ReturnToSport sport={sport} activities={view.activities} />
        ))}
      {weekly ? (
        <section className="panel analysis">
          <a className="link back" href={"#timeline/" + sport}>
            Open timeline
          </a>
          <WeeklyTrends {...view} rows={rows} sport={sport} weeks={weeks} />
          <details>
            <summary>Period totals and averages</summary>
            <Summary sport={sport} rows={rows} />
          </details>
        </section>
      ) : compare ? (
        <section className="panel analysis">
          <a className="link back" href={"#timeline/" + sport}>
            Open timeline
          </a>
          <div className="progress-range effort-switch">
            <a
              href={"#" + sport + "/progress"}
              aria-current={tab === "progress" ? "page" : undefined}
            >
              Recorded efforts
            </a>
            <a
              href={"#" + sport + "/efficiency"}
              aria-current={tab === "efficiency" ? "page" : undefined}
            >
              {sport === "strength"
                ? "Fixed reps"
                : sport === "swimming"
                  ? "Stroke count"
                  : "Efficiency"}
            </a>
          </div>
          <Comparison
            key={tab}
            mode={tab}
            initial={selection.detail}
            weeks={weeks}
            sport={sport}
            activities={view.activities}
            open={view.open}
          />
        </section>
      ) : sport === "swimming" ? (
        <SwimmingProgress
          weeks={weeks}
          view={view}
          reload={reload}
          compare={(detail) => setSelection({ detail })}
        />
      ) : (
        <ProgressData weeks={weeks} activities={view.activities}>
          {(data) => (
            <>
              <SportProgress
                data={data}
                sport={sport}
                view={view}
                selection={selection}
                update={setSelection}
                lead={
                  sport === "running" ? (
                    <RecentRuns view={view} from={data.previous.from} />
                  ) : undefined
                }
              />
              {sport === "cycling" && (
                <SameEffortPanel sport="cycling" view={view} />
              )}
              <ComparisonNote data={data} />
            </>
          )}
        </ProgressData>
      )}
    </div>
  );
}
