import { useState } from "react";
import { ArrowUpRight, Pencil } from "lucide-react";
import {
  type View,
  type Activity,
  plus,
  dateText,
  sportName,
  duration,
  originLabel,
} from "./model";
import { Blank } from "./components";
import {
  type History,
  type Reading,
  interventions,
  wellbeing,
  fatigue,
  pair,
  pairName,
  phaseLabel,
  windows,
  levelLabel,
} from "./monitoring";

type Props = Pick<View, "activities" | "open"> & {
  history: History;
  start: string;
  end: string;
  editDay: (day: string) => void;
  editRehab: (id: number) => void;
};
const date = (d: string) =>
  dateText(d, { year: "numeric", month: "short", day: "numeric" });
function Responses({
  items,
  activities,
  open,
  labels,
}: Pick<Props, "activities" | "open"> & {
  items: Reading[];
  labels: History["preferences"]["labels"];
}) {
  const [picked, pick] = useState("");
  const names = new Map(items.map((o) => [pair(o), pairName(o, labels)]));
  const key = names.has(picked) ? picked : pair(items[0]);
  const byId = new Map(activities.map((a) => [a.id, a]));
  const rows = new Map<string, { activity?: Activity; readings: Reading[] }>();
  for (const o of items) {
    if (pair(o) !== key || !o.session_id) continue;
    const id = o.session_id;
    if (!rows.has(id)) rows.set(id, { activity: byId.get(id), readings: [] });
    rows.get(id)!.readings.push(o);
  }
  return (
    <>
      <div className="section-title">
        <select
          aria-label="Activity symptom"
          value={key}
          onChange={(e) => pick(e.target.value)}
        >
          {[...names].map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <small>Highest reported intensity in each window · 0–10</small>
      </div>
      <div className="tablewrap">
        <table className="response-grid">
          <thead>
            <tr>
              <th>Activity</th>
              {windows.map((w) => (
                <th key={w}>{w}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows].map(([id, { activity: a, readings }]) => (
              <tr key={id} onClick={() => a && open([a])}>
                <td>
                  {a ? (
                    <button className="text-left">
                      <b className="block truncate">{a.name}</b>
                      <small>
                        {date(a.start)} · {a.start.slice(11, 16)} ·{" "}
                        {originLabel(a)}
                      </small>
                    </button>
                  ) : (
                    <span>Unavailable activity</span>
                  )}
                </td>
                {windows.map((w) => {
                  const levels = readings
                    .filter((o) => phaseLabel(o, a?.start) === w)
                    .map((o) => o.level);
                  const max = levels.length ? Math.max(...levels) : null;
                  return (
                    <td key={w} data-phase={w}>
                      {max == null ? (
                        "—"
                      ) : (
                        <span
                          className="response-value"
                          title={levelLabel(max)}
                          aria-label={levelLabel(max)}
                        >
                          {max}
                          <i style={{ width: max * 10 + "%" }} />
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <small>
        Windows use local time since the activity started. Only observations in
        this period appear. A dash means no rating. Open an activity for
        individual observations.
      </small>
      {items.some(
        (o) =>
          o.phase === "delayed" &&
          phaseLabel(o, byId.get(o.session_id!)?.start) === "Delayed",
      ) && (
        <small>
          Some times could not be matched to a window. Check the original
          activity times.
        </small>
      )}
    </>
  );
}

export function ObservationHistory({
  history,
  start,
  end,
  activities,
  open,
  editDay,
  editRehab,
}: Props) {
  const { labels } = history.preferences;
  const items = history.observations.filter((o) => o.observed_day >= start);
  const linked = items.filter((o) => o.session_id);
  const checkins = history.days.filter((d) => d.day >= start);
  const rehab = history.rehab.filter((r) => r.day >= start);
  const [visible, show] = useState(14);
  const [activityId, setActivityId] = useState("");
  const first = plus(start, -2);
  const recent = activities.filter(
    (a) => a.start.slice(0, 10) >= first && a.start.slice(0, 10) <= end,
  );
  return (
    <>
      <details className="response-history">
        <summary>
          Activity symptoms · {linked.length}{" "}
          {linked.length === 1 ? "observation" : "observations"}
        </summary>
        {!!recent.length && (
          <div className="follow-up">
            <label>
              Record a follow-up
              <select
                value={activityId}
                onChange={(e) => setActivityId(e.target.value)}
              >
                <option value="">Choose an activity</option>
                {recent.map((a) => (
                  <option value={a.id} key={a.id}>
                    {date(a.start)} · {a.start.slice(11, 16)} · {a.name} ·{" "}
                    {sportName(a.sport)} · {originLabel(a)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="secondary"
              disabled={!recent.some((a) => a.id === activityId)}
              onClick={() => open(recent.filter((a) => a.id === activityId))}
            >
              Open journal <ArrowUpRight />
            </button>
          </div>
        )}
        {linked.length ? (
          <Responses
            items={linked}
            activities={activities}
            open={open}
            labels={labels}
          />
        ) : (
          <p>
            In an activity journal, add a symptom and choose Before, During,
            After or Delayed. Delayed observations include a date and time.
          </p>
        )}
      </details>
      <details className="check-in-history">
        <summary>Daily check-ins · {checkins.length}</summary>
        {!checkins.length && <Blank>No check-ins in this period.</Blank>}
        {checkins.slice(0, visible).map((d) => {
          const entries = items.filter(
            (o) => !o.session_id && o.observed_day === d.day,
          );
          return (
            <button
              key={d.day}
              className="history-row"
              onClick={() => editDay(d.day)}
            >
              <b>{date(d.day)}</b>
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
                  </small>
                ))}
                {d.wellbeing == null &&
                  d.fatigue == null &&
                  !entries.length && <small>Notes</small>}
              </span>
              <Pencil size={15} />
            </button>
          );
        })}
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
