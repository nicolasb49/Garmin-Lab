import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { dateText, duration, today } from "./model";
import { Blank } from "./components";
import { PainCell } from "./PainCell";
import {
  type History,
  interventions,
  wellbeing,
  fatigue,
  aroundTraining,
  byComplaint,
  dayLevel,
  pair,
  pairName,
  dayRatings,
  ratingText,
} from "./monitoring";

type Props = {
  history: History;
  start: string;
  editDay: (day: string) => void;
  logRehab: () => void;
  editRehab: (id: number) => void;
};
const date = (d: string) =>
  dateText(d, {
    year: d.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric",
    month: "short",
    day: "numeric",
  });

// One row per date and one column per rating, so a complaint reads down the page.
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
  const shown = new Set(days.map((d) => d.day));
  const groups = dayRatings(
    history.observations.filter((o) => shown.has(o.observed_day)),
  );
  const complaints = byComplaint(groups.map((group) => group[0])).sort(
    (a, b) => b.length - a.length,
  );
  if (!days.length) return null;
  return (
    <div className="check-in-scroll">
      <div
        className="check-in-grid"
        style={{
          gridTemplateColumns: `max-content repeat(2, minmax(min-content, 1.4fr)) repeat(${complaints.length}, minmax(min-content, 1fr)) max-content`,
        }}
      >
        <div className="check-in-names" aria-hidden="true">
          <span />
          <span>Wellbeing</span>
          <span>Fatigue</span>
          {complaints.map(([o]) => (
            <span key={pair(o)}>
              {pairName(o, labels)
                .split(" · ")
                .map((part) => (
                  <span key={part}>{part}</span>
                ))}
            </span>
          ))}
          <span />
        </div>
        {days.map((d) => {
          const entries = groups.filter((g) => g[0].observed_day === d.day);
          const around = entries.filter((g) => aroundTraining(g));
          const name = current && d.day === now ? "Today" : date(d.day);
          const said = [
            name,
            d.wellbeing != null && "Wellbeing " + wellbeing[d.wellbeing - 1],
            d.fatigue != null && "Fatigue " + fatigue[d.fatigue - 1],
            ...entries.map((g) => pairName(g[0], labels) + " " + ratingText(g)),
          ].filter(Boolean);
          return (
            <button
              key={d.day}
              className="check-in-day"
              aria-label={said.join(", ")}
              aria-current={current === d.day ? "date" : undefined}
              onClick={() => editDay(d.day)}
            >
              <b>{name}</b>
              {(
                [
                  [d.wellbeing, wellbeing, (n: number) => n <= 2],
                  [d.fatigue, fatigue, (n: number) => n >= 4],
                ] as const
              ).map(([value, names, poor], i) => (
                <span
                  key={i}
                  className={
                    "felt" +
                    (value == null ? " unrated" : poor(value) ? " poor" : "")
                  }
                >
                  {value != null && names[value - 1]}
                </span>
              ))}
              {complaints.map(([o]) => {
                const group = entries.find((g) => pair(g[0]) === pair(o));
                return (
                  <PainCell
                    key={pair(o)}
                    level={group ? dayLevel(group) : null}
                    title={
                      pairName(o, labels) +
                      " · " +
                      (group ? ratingText(group) : "Not rated")
                    }
                  />
                );
              })}
              <Pencil size={15} />
              {around.length > 0 && (
                <small>
                  {around
                    .map(
                      (g) => pairName(g[0], labels) + " " + aroundTraining(g),
                    )
                    .join(" · ")}
                </small>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ObservationHistory({
  history,
  start,
  editDay,
  logRehab,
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
      <details className="rehab-history" open={rehab.length > 0}>
        <summary>Rehab log{rehab.length > 0 && " · " + rehab.length}</summary>
        <button className="secondary" onClick={logRehab}>
          <Plus /> Log rehab
        </button>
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
