import { useState } from "react";
import { Pencil } from "lucide-react";
import { dateText, duration, today } from "./model";
import { Blank } from "./components";
import {
  type History,
  interventions,
  wellbeing,
  fatigue,
  pairName,
  levelLabel,
  moments,
} from "./monitoring";

type Props = {
  history: History;
  start: string;
  editDay: (day: string) => void;
  editRehab: (id: number) => void;
};
const date = (d: string) =>
  dateText(d, { year: "numeric", month: "short", day: "numeric" });

export function CheckInRows({
  history,
  days = history.days,
  current,
  editDay,
}: Pick<Props, "history" | "editDay"> & {
  days?: History["days"];
  current?: string;
}) {
  const { labels } = history.preferences;
  const now = today();
  return days.map((d) => {
    const entries = history.observations.filter(
      (o) => o.observed_day === d.day,
    );
    return (
      <button
        key={d.day}
        className="history-row"
        aria-current={current === d.day ? "date" : undefined}
        onClick={() => editDay(d.day)}
      >
        <b>{current && d.day === now ? "Today" : date(d.day)}</b>
        <span>
          {d.wellbeing != null && (
            <small>Wellbeing · {wellbeing[d.wellbeing - 1]}</small>
          )}
          {d.fatigue != null && (
            <small>Fatigue · {fatigue[d.fatigue - 1]}</small>
          )}
          {entries.map((o) => (
            <small key={o.id}>
              {pairName(o, labels)} · {levelLabel(o.level)}
              {o.phase !== "daily" && " · " + moments[o.phase]}
            </small>
          ))}
          {d.wellbeing == null && d.fatigue == null && !entries.length && (
            <small>Notes</small>
          )}
        </span>
        <Pencil size={15} />
      </button>
    );
  });
}

export function ObservationHistory({
  history,
  start,
  editDay,
  editRehab,
}: Props) {
  const checkins = history.days.filter((d) => d.day >= start);
  const rehab = history.rehab.filter((r) => r.day >= start);
  const [visible, show] = useState(14);
  return (
    <>
      <details className="check-in-history">
        <summary>Daily check-ins · {checkins.length}</summary>
        {!checkins.length && <Blank>No check-ins in this period.</Blank>}
        <CheckInRows
          history={history}
          days={checkins.slice(0, visible)}
          editDay={editDay}
        />
        {checkins.length > visible && (
          <button className="link" onClick={() => show(visible + 28)}>
            Show more
          </button>
        )}
      </details>
      <details className="rehab-history">
        <summary>Rehabilitation history · {rehab.length}</summary>
        {!rehab.length && <Blank>No rehab entries in this period.</Blank>}
        <div className="rehab-timeline">
          {rehab.map((r) => (
            <button
              key={r.id}
              className="history-row"
              onClick={() => editRehab(r.id)}
            >
              <b>{date(r.day)}</b>
              <span>
                <b>
                  {interventions[r.kind]}
                  {r.minutes ? " · " + duration(r.minutes * 60) : ""}
                </b>
              </span>
              <Pencil size={15} />
            </button>
          ))}
        </div>
      </details>
    </>
  );
}
