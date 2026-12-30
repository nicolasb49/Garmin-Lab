import { useMemo, useState } from "react";
import { type View, dateText, dist, duration } from "./model";
import { type Moment, aroundTraining } from "./monitoring";
import { ratingLabel } from "./overviewData";
import { useLocalData } from "./useRecovery";
import "./complaintHistory.css";

type Exercise = {
  name: string;
  sets: number;
  bodyweight: number;
  topKg: number | null;
  changeKg: number | null;
};
type Session = {
  id: string;
  sport: string;
  duration: number | null;
  distance: number | null;
  exercises: Exercise[];
};
type Day = {
  day: string;
  sessions: Session[];
  previous: number | null;
  // The day's own value, with any ratings around training next to it.
  same: { level: number | null; around: { phase: Moment; level: number }[] };
  next: number | null;
  nextPending: boolean;
};
export type ComplaintData = {
  complaints: Record<string, string>;
  complaint: string | null;
  sports: Record<string, string>;
  sport: string;
  days: Day[];
  more: boolean;
};

const germanMoments = {
  morning: "morgens",
  before: "vor",
  during: "während",
  after: "nach",
  delayed: "später",
};

function DayRating({
  level,
  around = "",
  pending = false,
  de,
}: {
  level: number | null;
  around?: string;
  pending?: boolean;
  de: boolean;
}) {
  if (level === null)
    return (
      <span className="complaint-gap">
        {!de
          ? ratingLabel(null, pending)
          : pending
            ? "Noch nicht"
            : "Nicht bewertet"}
      </span>
    );
  return (
    <div>
      <b>{ratingLabel(level)}</b>
      {around && <span className="complaint-around"> {around}</span>}
    </div>
  );
}

function exerciseLine(e: Exercise, de: boolean) {
  const kg = (n: number) => n.toLocaleString(de ? "de-DE" : "en-GB") + " kg";
  const unit = de ? ["Satz", "Sätze"] : ["set", "sets"];
  const parts = [
    e.name || (de ? "Ohne Namen" : "Unnamed exercise"),
    e.sets + " " + unit[e.sets === 1 ? 0 : 1],
  ];
  if (e.bodyweight)
    parts.push(
      (e.bodyweight === e.sets ? "" : e.bodyweight + "× ") +
        (de ? "Körpergewicht" : "Bodyweight"),
    );
  if (e.topKg != null) {
    let load = (de ? "Max. " : "Top ") + kg(e.topKg);
    if (e.changeKg != null)
      load += e.changeKg
        ? " (" + (e.changeKg > 0 ? "+" : "") + kg(e.changeKg) + ")"
        : de
          ? " (unverändert)"
          : " (unchanged)";
    parts.push(load);
  } else if (e.sets > e.bodyweight) {
    parts.push(de ? "Gewicht unvollständig" : "Weight incomplete");
  }
  return parts.join(" · ");
}

function Exercises({ items, de }: { items: Exercise[]; de: boolean }) {
  if (!items.length)
    return (
      <small>
        {de ? "Keine Arbeitssätze erfasst" : "No working sets recorded"}
      </small>
    );
  const lines = items.map((item, i) => (
    <small key={i}>{exerciseLine(item, de)}</small>
  ));
  return (
    <>
      {lines.slice(0, 2)}
      {lines.length > 2 && (
        <details>
          <summary>
            {de ? "Weitere Übungen" : "More exercises"} ({lines.length - 2})
          </summary>
          {lines.slice(2)}
        </details>
      )}
    </>
  );
}

function sessionTitle(s: Session, name: string, de: boolean) {
  const parts = [name];
  if (s.duration && s.duration > 0) {
    const minutes =
      s.duration < 60 ? "< 1 min" : Math.round(s.duration / 60) + " min";
    parts.push(de ? minutes : duration(s.duration));
  }
  if (s.distance && s.distance > 0) {
    parts.push(
      de
        ? (s.distance / 1000).toLocaleString("de-DE", {
            maximumFractionDigits: 2,
          }) + " km"
        : dist(s.distance),
    );
  }
  return parts.join(" · ");
}

export type HistoryFilters = { complaint: string; sport: string };
type Props = Partial<Pick<View, "activities" | "open">> & {
  version: unknown;
  start?: string;
  end?: string;
  initial?: ComplaintData;
  selection?: HistoryFilters;
  onFilter?: (filters: HistoryFilters) => void;
};

export function ComplaintHistory({
  version,
  activities,
  open,
  start,
  end,
  initial,
  selection,
  onFilter,
}: Props) {
  const de = !!initial;
  const week = !!start && !de;
  const [local, setLocal] = useState<HistoryFilters>();
  const filters = selection ?? local;
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const params = new URLSearchParams({ limit: week ? "7" : "3" });
  if (start && end) {
    params.set("start", start);
    params.set("end", end);
  }
  if (de) params.set("german", "true");
  if (week) params.set("sport", "all");
  const refresh = useMemo(() => ({ version, retry }), [version, retry]);
  // Keep the filters mounted and focused when the next page or selection loads.
  const base = useLocalData<ComplaintData>(
    initial ? null : "complaints?" + params,
    refresh,
  );
  const defaults = initial ?? base.data;
  const complaint =
    filters && defaults?.complaints[filters.complaint]
      ? filters.complaint
      : defaults?.complaint;
  const sport = filters?.sport ?? defaults?.sport;
  const changed =
    complaint !== defaults?.complaint || sport !== defaults?.sport;
  if (complaint) params.set("complaint", complaint);
  if (sport) params.set("sport", sport);
  if (page) {
    params.set("limit", "14");
    params.set("offset", String((page - 1) * 14));
  }
  const filtered = useLocalData<ComplaintData>(
    changed || page ? "complaints?" + params : null,
    refresh,
  );
  const data = changed || page ? filtered.data : defaults;
  function select(complaint: string, sport: string) {
    (onFilter ?? setLocal)({ complaint, sport });
    setPage(0);
  }
  const heading = de ? "Beschwerden und Training" : "Symptoms and training";
  const previous = de ? "Neuere Tage" : "Newer days";
  const older = de ? "Ältere Tage" : "Older days";
  const labels = de
    ? ["Vortag", "Am selben Tag", "Folgetag"]
    : ["Day before", "Same day", "Day after"];
  const none = de ? "Kein Training erfasst" : "No recorded training";
  const hasAround = data?.days.some((d) => d.same.around.length);
  const hasStrength = data?.days.some((d) =>
    d.sessions.some((s) => s.exercises.length),
  );
  return (
    <section className="complaint-history" aria-label={heading}>
      <div className="complaint-title">
        <h3>{heading}</h3>
        {week && start && end && (
          <small>
            {dateText(start)} – {dateText(end, { dateStyle: "medium" })}
          </small>
        )}
        {!de && !week && (
          <a className="link" href="#recovery">
            Symptom history
          </a>
        )}
      </div>
      {defaults && complaint && sport && (
        <div className="complaint-filters">
          <label>
            {de ? "Beschwerde" : "Complaint"}
            <select
              value={complaint}
              onChange={(e) => select(e.target.value, sport)}
            >
              {Object.entries(defaults.complaints).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {de ? "Sportart" : "Sport"}
            <select
              value={sport}
              onChange={(e) => select(complaint, e.target.value)}
            >
              <option value="all">{de ? "Alle Tage" : "All days"}</option>
              <option value="training">
                {de ? "Alle Sportarten" : "All sports"}
              </option>
              {Object.entries(defaults.sports).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              <option value="none">{none}</option>
            </select>
          </label>
        </div>
      )}
      {base.error || ((changed || page > 0) && filtered.error) ? (
        <p role="alert">
          {de
            ? "Verlauf konnte nicht geladen werden."
            : "Could not load history."}{" "}
          <button className="link" onClick={() => setRetry(retry + 1)}>
            {de ? "Erneut versuchen" : "Retry"}
          </button>
        </p>
      ) : !data ? (
        <p role="status">{de ? "Verlauf wird geladen…" : "Loading history…"}</p>
      ) : !data.complaint ? (
        <p>
          {de
            ? "Keine Bewertungen im Zeitraum."
            : "No symptoms rated in this period."}
        </p>
      ) : !data.days.length ? (
        <p role="status">
          {de ? "Keine passenden Tage." : "No matching days."}
        </p>
      ) : (
        <>
          <table aria-label={data.complaints[data.complaint]}>
            <thead>
              <tr>
                <th scope="col">
                  {de ? "Datum und Training" : "Date and training"}
                </th>
                {labels.map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.days.map((d) => (
                <tr key={d.day}>
                  <th scope="row">
                    <time dateTime={d.day}>
                      {de
                        ? d.day.split("-").reverse().join(".")
                        : dateText(d.day, { dateStyle: "medium" })}
                    </time>
                    {!d.sessions.length && <span>{none}</span>}
                    {d.sessions.map((s) => {
                      const activity = activities?.find((a) => a.id === s.id);
                      const title = sessionTitle(s, data.sports[s.sport], de);
                      return (
                        <div key={s.id}>
                          {activity && open ? (
                            <button
                              className="link"
                              onClick={() => open([activity])}
                            >
                              {title}
                            </button>
                          ) : (
                            title
                          )}
                          {s.sport === "strength" && (
                            <Exercises items={s.exercises} de={de} />
                          )}
                        </div>
                      );
                    })}
                  </th>
                  <td>
                    <small aria-hidden="true">{labels[0]}</small>
                    <DayRating level={d.previous} de={de} />
                  </td>
                  <td>
                    <small aria-hidden="true">{labels[1]}</small>
                    <DayRating
                      level={d.same.level}
                      around={aroundTraining(
                        d.same.around,
                        de ? germanMoments : undefined,
                      )}
                      de={de}
                    />
                  </td>
                  <td>
                    <small aria-hidden="true">{labels[2]}</small>
                    <DayRating level={d.next} pending={d.nextPending} de={de} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            {hasStrength &&
              (de
                ? "Arbeitssätze · Änderung zum letzten Höchstgewicht derselben Übung. "
                : "Working sets · Change from the last top weight for that exercise. ")}
            {hasAround &&
              (de
                ? "Klein daneben: Werte rund ums Training. "
                : "Smaller values are ratings around training. ")}
            {de
              ? "Die zeitliche Abfolge belegt keine Ursache."
              : "Timing alone does not show cause."}
          </small>
        </>
      )}
      {(page > 0 || data?.more) && (
        <div className="complaint-pages">
          {page > 0 && (
            <button className="link" onClick={() => setPage(page - 1)}>
              {page === 1 ? (de ? "Weniger anzeigen" : "Show less") : previous}
            </button>
          )}
          {data?.more && (
            <button className="link" onClick={() => setPage(page + 1)}>
              {page ? older : de ? "Weitere Tage anzeigen" : "Show more days"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
