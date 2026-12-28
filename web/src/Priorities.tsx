import type { ReactNode } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import {
  type Activity,
  type View,
  dateText,
  dist,
  duration,
  label,
  num,
  today,
} from "./model";
import { Sport } from "./components";
import { ChangeLabel, description, matchingDays } from "./ProgressUI";
import { ReturnLine } from "./ReturnToSport";
import {
  type Evidence,
  type GoalProgress,
  type RecoveryEvidence,
  type SportEvidence,
  type SymptomEvidence,
  footballSummary,
  ratingLabel,
} from "./overviewData";
import { metres } from "./swimData";

type Open = View["open"];

function SymptomRows({
  item,
  activities,
  open,
}: {
  item: SymptomEvidence;
  activities: Activity[];
  open: Open;
}) {
  return (
    <div className="goal-symptoms">
      <p>
        {item.ratedDays
          ? `Symptoms rated on ${item.ratedDays} of the last 14 days`
          : "No symptom ratings in the last 14 days"}{" "}
        <a className="link" href="#recovery">
          Symptom history <ArrowRight />
        </a>
      </p>
      {item.exposures.length > 0 && (
        <>
          <table>
            <thead>
              <tr>
                <th>Latest runs and football</th>
                <th>Same day</th>
                <th>Next day</th>
              </tr>
            </thead>
            <tbody>
              {item.exposures.map((e) => {
                const session = activities.find((a) => a.id === e.id);
                const name = [
                  dateText(e.day),
                  label(e.sport),
                  e.distance
                    ? dist(e.distance)
                    : e.duration
                      ? duration(e.duration)
                      : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <tr key={e.id}>
                    <td>
                      {session ? (
                        <button
                          className="link"
                          onClick={() => open([session])}
                        >
                          {name}
                        </button>
                      ) : (
                        name
                      )}
                    </td>
                    <td>{ratingLabel(e.sameDay)}</td>
                    <td>{ratingLabel(e.nextDay, e.day === today())}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <small>
            Highest rating on each date. The order of events does not show a
            cause.
          </small>
        </>
      )}
    </div>
  );
}

const readings = [
  ["sleep", "Sleep", ""],
  ["hrv", "Overnight HRV", " ms"],
  ["resting", "Resting HR", " bpm"],
] as const;
function RecoveryRow({ item }: { item: RecoveryEvidence }) {
  return (
    <a href="#review" className="goal-recovery">
      {readings.map(([key, name, unit]) => {
        const { previous, current, delta, pairs } = item.readings[key];
        const value = (v: number | null) =>
          key === "sleep" ? duration(v) : num(v, unit, 1);
        return (
          <span key={key}>
            {name}
            <b>
              {delta == null
                ? "Too few paired days"
                : value(previous) + " → " + value(current)}
            </b>
            <small>
              {pairs} matched {pairs === 1 ? "day" : "days"}
            </small>
          </span>
        );
      })}
      <ChevronRight size={16} />
    </a>
  );
}

function SportRow({ item }: { item: SportEvidence }) {
  const { sport, highlight: b, longest, target, sessions, last } = item;
  return (
    <a href={"#" + sport} className="sport-status">
      <span className="sport-name">
        <Sport sport={sport} />
        {label(sport)}
      </span>
      <div>
        {b ? (
          <>
            {description(b, sport)}
            {sport !== "strength" && <small>{b.condition}</small>}
          </>
        ) : !sessions ? (
          "No sessions in the last 12 weeks"
        ) : item.exercise ? (
          item.exercise + " · no matching sets in the last 12 weeks"
        ) : (
          "No comparable efforts yet"
        )}
        {longest ? (
          <small>
            Longest continuous freestyle {metres(longest.value)}
            {target != null && " of " + metres(target)} ·{" "}
            {dateText(longest.day)}
          </small>
        ) : (
          target != null && (
            <small>
              No continuous freestyle set toward {metres(target)} yet
            </small>
          )
        )}
        {item.return && <ReturnLine item={item.return} />}
      </div>
      <div className="sport-result">
        {b ? (
          <>
            <ChangeLabel item={b} />
            <small>{matchingDays(b)}</small>
          </>
        ) : (
          last && (
            <small>
              Last session {dateText(last, { dateStyle: "medium" })}
            </small>
          )
        )}
      </div>
      <ChevronRight size={16} />
    </a>
  );
}

export function Priorities({
  progress,
  activities,
  open,
}: {
  progress: GoalProgress[];
  activities: Activity[];
  open: Open;
}) {
  function row(e: Evidence): ReactNode {
    if (e.kind === "symptoms")
      return (
        <SymptomRows
          key={e.kind}
          item={e}
          activities={activities}
          open={open}
        />
      );
    if (e.kind === "recovery") return <RecoveryRow key={e.kind} item={e} />;
    if (e.kind === "football") return <p key={e.kind}>{footballSummary(e)}</p>;
    return <SportRow key={e.sport} item={e} />;
  }
  return (
    <section className="panel">
      <div className="section-title">
        <h2>Priorities and progress</h2>
        <a className="link" href="#settings">
          Edit priorities
        </a>
      </div>
      <p className="goal-note">
        What your log shows for each priority. Changes compare the recent six
        weeks with the six before.
      </p>
      {progress.map(({ goals, area, evidence }) => (
        <article className="goal-progress" key={goals[0] ?? "other"}>
          <header>
            {goals.length ? (
              goals.map((g) => <h3 key={g}>{g}</h3>)
            ) : (
              <h3>Other sports</h3>
            )}
          </header>
          <div>
            {evidence.length ? (
              evidence.map(row)
            ) : (
              <p>
                {area === "general"
                  ? "No measurement is linked. Choose an analysis area in Settings to follow one."
                  : "Covered by the measurements above."}
              </p>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
