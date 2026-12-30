import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  type Activity,
  type View,
  dateText,
  duration,
  label,
  num,
} from "./model";
import { ComplaintHistory } from "./ComplaintHistory";
import { Sport } from "./components";
import { ChangeLabel, description, matchingDays } from "./ProgressUI";
import { ReturnLine } from "./ReturnToSport";
import {
  type Evidence,
  type GoalProgress,
  type RecoveryEvidence,
  type SportEvidence,
  footballSummary,
} from "./overviewData";
import { metres } from "./swimData";

type Open = View["open"];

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
  version,
  activities,
  open,
}: {
  progress: GoalProgress[];
  version: unknown;
  activities: Activity[];
  open: Open;
}) {
  const history = (
    <ComplaintHistory
      key="symptoms"
      activities={activities}
      open={open}
      version={version}
    />
  );
  function row(e: Evidence): ReactNode {
    if (e.kind === "symptoms") return history;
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
      {!progress.some((group) =>
        group.evidence.some((e) => e.kind === "symptoms"),
      ) && <div className="other-complaints">{history}</div>}
    </section>
  );
}
