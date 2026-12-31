import { useState } from "react";
import { CalendarDays, ChevronDown, Download } from "lucide-react";
import { today, type View } from "./model";
import { painStep } from "./monitoring";
import { useLocalData } from "./useRecovery";
import {
  ComplaintHistory,
  type ComplaintData,
  type HistoryFilters,
} from "./ComplaintHistory";
import "./physio.css";

type Volume = { sessions: number; seconds: number | null; time: string };
type Report = {
  history?: ComplaintData;
  start: string;
  end: string;
  days: number;
  split: string;
  symptoms: {
    rated: number;
    lastDay: string | null;
    lastLevel: number | null;
    lastLabels?: string[];
    lastAround?: string | null;
    maximum: number | null;
    course?: { day: string; level: number | null; labels: string[] }[];
    average: string | null;
    bands: { color: string; label: string; count: number }[];
    frequent: { label: string; days: number; maximum?: number }[];
  };
  training: Volume & {
    activeDays: number;
    rehab: number;
    strengthLog: { day: string; focus: string; time: string }[];
    sports: (Volume & { name: string; breakdown?: string[] })[];
  };
  prior: {
    threshold: number;
    insight: string;
    events: {
      day: string;
      level: number;
      label: string;
      before: [string[], string[]];
    }[];
  };
  metrics: {
    label: string;
    count: number;
    average: string | null;
    first: string | null;
    second: string | null;
    delta: string | null;
  }[];
};

const date = (day: string) => day.split("-").reverse().join(".");
const days = (n: number) => (n === 1 ? "1 Tag" : n + " Tage");

const shortDate = (day: string) => date(day).slice(0, 6);

function SymptomCourse({ report }: { report: Report }) {
  const { symptoms: s } = report;
  const { course } = s;
  // The static build can update while an earlier Python server is still running.
  if (!course)
    return (
      <p>
        Ø {s.average} · Max. {s.maximum}
      </p>
    );
  const abbreviated = course.length < report.days;
  const stamp = abbreviated ? date : shortDate;
  return (
    <figure className="physio-course">
      <figcaption>
        <span>Tageshöchstwerte</span>
        <span>
          {abbreviated && "Gesamt · "}Ø {s.average} · Max. {s.maximum}
        </span>
      </figcaption>
      <ol className={course.length > 14 ? "dense" : undefined}>
        {course.map(({ day, level, labels }) => {
          const description = [
            date(day),
            level === null ? "Kein Eintrag" : level + "/10",
            ...labels,
          ].join(" · ");
          return (
            <li
              key={day}
              title={description}
              aria-label={description}
              className={day === s.lastDay ? "latest" : undefined}
            >
              <span aria-hidden="true">{level ?? "–"}</span>
              {level !== null && level > 0 && (
                <div
                  style={{
                    height: level * 3.6,
                    background: `var(--pain-${painStep(level)})`,
                  }}
                />
              )}
            </li>
          );
        })}
      </ol>
      <div className="physio-axis">
        <span>{stamp(course[0].day)}</span>
        {course.some((d) => d.level === null) && <span>– kein Eintrag</span>}
        <span>{stamp(course[course.length - 1].day)}</span>
      </div>
    </figure>
  );
}

function Symptoms({ report }: { report: Report }) {
  const { symptoms: s } = report;
  const labels =
    s.lastLevel === 0
      ? ["Keine Beschwerden angegeben"]
      : (s.lastLabels ?? ["Tageshöchstwert"]);
  return (
    <section>
      <div className="section-title">
        <h2>Beschwerden</h2>
        {s.rated > 0 && (
          <span>
            {report.days === 1
              ? "1 Tag"
              : s.rated + " von " + report.days + " Tagen"}{" "}
            erfasst
          </span>
        )}
      </div>
      {s.lastDay ? (
        <>
          <div className="physio-highlight physio-latest">
            <strong>
              {s.lastLevel}
              <span> / 10</span>
            </strong>
            <div>
              {labels.slice(0, 2).map((label, i) => (
                <b key={i}>{label}</b>
              ))}
              {labels.length > 2 && (
                <details>
                  <summary>+ {labels.length - 2} weitere</summary>
                  {labels.slice(2).map((label, i) => (
                    <b key={i}>{label}</b>
                  ))}
                </details>
              )}
              <time dateTime={s.lastDay}>Zuletzt am {date(s.lastDay)}</time>
              {s.lastAround && <small>{s.lastAround}</small>}
            </div>
          </div>
          {s.rated > 1 && <SymptomCourse report={report} />}
          {s.frequent.length > 0 && (s.rated > 1 || s.frequent.length > 1) && (
            <table className="physio-complaints">
              <thead>
                <tr>
                  <th>
                    {s.rated > 1 ? "Häufigste Beschwerden" : "Beschwerden"}
                  </th>
                  <th>Tage</th>
                  {s.course && <th>Max.</th>}
                </tr>
              </thead>
              <tbody>
                {s.frequent.map((item) => (
                  <tr key={item.label}>
                    <td>{item.label}</td>
                    <td>{item.days}</td>
                    {s.course && (
                      <td>
                        <b>{item.maximum}/10</b>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!s.course && (
            <p className="mt-3">
              Für den neuen Verlauf und das aktualisierte PDF bitte Garmin Lab
              neu starten.
            </p>
          )}
        </>
      ) : (
        <p>Keine Symptomwerte im Zeitraum.</p>
      )}
    </section>
  );
}

function StrengthLog({
  breakdown,
  log,
}: {
  breakdown: string[];
  log: Report["training"]["strengthLog"];
}) {
  return (
    <details className="physio-strength">
      <summary>
        <span>
          {breakdown.map((item) => (
            <span key={item}>{item}</span>
          ))}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <p>
        Grundlage sind die nachgetragenen Arbeitssätze. „Unklar“ bedeutet, dass
        Übungen fehlen oder sich nicht zuordnen lassen.
      </p>
      <ul>
        {log.map(({ day, focus, time }, index) => (
          <li key={index}>
            <time dateTime={day}>{date(day)}</time>
            <span>{focus}</span>
            <span>{time}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Training({ training: t }: Pick<Report, "training">) {
  return (
    <section>
      <div className="section-title">
        <h2>Training</h2>
        <span>
          {t.sessions === 1 ? "1 Einheit" : t.sessions + " Einheiten"}
          {t.rehab > 0 && " · " + t.rehab + "× Reha separat"}
        </span>
      </div>
      {t.sessions ? (
        <>
          <div className="physio-highlight">
            <strong>{t.time}</strong>
            <span>
              an {t.activeDays === 1 ? "1 Tag" : t.activeDays + " Tagen"}
            </span>
          </div>
          {t.sports.map((sport) => (
            <div key={sport.name}>
              <div className="physio-sport">
                <span>{sport.name}</span>
                <span>{sport.sessions}×</span>
                <b>{sport.time}</b>
              </div>
              {sport.breakdown && (
                <StrengthLog breakdown={sport.breakdown} log={t.strengthLog} />
              )}
            </div>
          ))}
        </>
      ) : (
        <p>Kein Training eingetragen.</p>
      )}
    </section>
  );
}

function PreviousDays({
  prior,
  setThreshold,
  long,
}: Pick<Report, "prior"> & {
  setThreshold: (value: string) => void;
  long: boolean;
}) {
  const [visible, show] = useState(3);
  const { events, threshold, insight } = prior;
  return (
    <section className="physio-prior">
      <div className="section-title">
        <h2>Training vor stärkeren Beschwerden</h2>
        <label>
          {days(events.length)} ab
          <select
            aria-label="Stärkere Beschwerden ab"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          >
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1}/10
              </option>
            ))}
          </select>
        </label>
      </div>
      {events.length ? (
        <table aria-label="Höchste Symptomwerte und vorheriges Training">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Beschwerden</th>
              <th>Vortag</th>
              <th>Zwei Tage vorher</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, visible).map((event) => (
              <tr key={event.day}>
                <td>{long ? date(event.day) : shortDate(event.day)}</td>
                <td>
                  <b>{event.level}/10</b> {event.label}
                </td>
                {event.before.map((entries, i) => (
                  <td key={i}>
                    <small>{i === 0 ? "Vortag" : "Zwei Tage vorher"}</small>
                    {entries.length ? (
                      entries.map((entry, j) => <div key={j}>{entry}</div>)
                    ) : (
                      <span>Kein Eintrag</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>{insight}</p>
      )}
      {events.length > 3 && (
        <button
          className="link"
          onClick={() => show(visible < events.length ? visible + 30 : 3)}
        >
          {visible < events.length
            ? "Weitere Tage anzeigen"
            : "Weniger anzeigen"}
          <ChevronDown
            className={visible >= events.length ? "rotate-180" : ""}
          />
        </button>
      )}
    </section>
  );
}

function Recovery({ metrics }: Pick<Report, "metrics">) {
  const readings = metrics.slice(1).filter((m) => m.count);
  if (!readings.length) return null;
  return (
    <section className="physio-recovery">
      <div className="section-title">
        <h2>Erholung</h2>
        <span>
          Mittelwerte
          {readings.some((m) => m.delta) &&
            " · Änderung von der 1. zur 2. Hälfte"}
        </span>
      </div>
      <div className="physio-values">
        {readings.map((m) => (
          <div key={m.label}>
            <small>{m.label}</small>
            <b>{m.average}</b>
            {m.delta && <span>{m.delta}</span>}
          </div>
        ))}
      </div>
    </section>
  );
}

// The PDF keeps its own print colours. Bands run from zero to 7–10.
const bandColors = [
  "var(--usual)",
  "var(--pain-1)",
  "var(--pain-3)",
  "var(--pain-4)",
];

function Details({ report }: { report: Report }) {
  const { symptoms: s, prior, metrics } = report;
  let offset = 0;
  const segments = s.bands.map(({ count }, i) => {
    const start = offset;
    offset += s.rated ? (count * 100) / s.rated : 0;
    return bandColors[i] + " " + start + "% " + offset + "%";
  });
  return (
    <details className="physio-details">
      <summary>Verlauf und Details</summary>
      {s.rated > 0 && (
        <div className="physio-distribution">
          <div
            aria-hidden="true"
            className="physio-ring"
            style={{ background: "conic-gradient(" + segments.join(",") + ")" }}
          />
          <div>
            <b>Höchster Symptomwert pro Tag</b>
            <div className="legend">
              {s.bands.map(({ label, count }, i) => (
                <span key={label}>
                  <i style={{ background: bandColors[i] }} />
                  {label} · {days(count)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Mittelwerte</th>
              <th>Tage</th>
              <th>Gesamt</th>
              <th>1. Hälfte</th>
              <th>2. Hälfte</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr key={m.label}>
                <td>{m.label}</td>
                <td>{m.count}</td>
                <td>{m.average ?? "—"}</td>
                <td>{m.first ?? "—"}</td>
                <td>{m.second ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.days > 1 && (
        <p>
          Die zweite Hälfte beginnt am {date(report.split)}. Änderungen
          erscheinen ab zwei Messwerten je Hälfte. Fehlende Werte bleiben offen.
        </p>
      )}
      {prior.events.length > 0 && <p>{prior.insight}</p>}
      <p>
        Das PDF zeigt die drei höchsten Tageswerte ab der gewählten Schwelle und
        enthält keine Notizen. Der Verlauf im PDF zeigt einen Auszug für die
        gewählte Beschwerde und Sportart.
      </p>
    </details>
  );
}

export default function Physio({
  through,
  activities,
}: Pick<View, "activities"> & { through: string }) {
  const [filters, setFilters] = useState<HistoryFilters>();
  const [period, setPeriod] = useState("14");
  const [threshold, setThreshold] = useState("4");
  const [until, setUntil] = useState(through);
  const end = until || today();
  const path =
    "recovery/physio?" + new URLSearchParams({ period, end, threshold });
  const { data, error } = useLocalData<Report>(path, activities);
  return (
    <div className="physio" lang="de">
      <div className="pagehead">
        <h1>Physio-Bericht</h1>
        {data && (
          <a
            className="primary"
            href={
              "/api/" +
              path +
              "&pdf=true" +
              (filters ? "&" + new URLSearchParams(filters) : "")
            }
            download
          >
            <Download /> PDF herunterladen
          </a>
        )}
      </div>
      <div className="physio-controls">
        <div className="switch" role="group" aria-label="Zeitraum">
          {["7", "14", "30", "all"].map((key) => (
            <button
              key={key}
              aria-pressed={period === key}
              onClick={() => {
                if (period !== key) {
                  setFilters(undefined);
                  setPeriod(key);
                }
              }}
            >
              {key === "all" ? "Gesamt" : key + " Tage"}
            </button>
          ))}
        </div>
        <label className="physio-range">
          {data && data.days > 1
            ? date(data.start) + " bis"
            : "Bis einschließlich"}
          <span>
            <span aria-hidden="true">
              {date(end)} <CalendarDays size={15} />
            </span>
            <input
              type="date"
              aria-label="Bis einschließlich"
              min="1990-01-01"
              max={today()}
              value={end}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid) {
                  setFilters(undefined);
                  setUntil(e.target.value);
                }
              }}
            />
          </span>
        </label>
      </div>
      {error ? (
        <p role="alert">
          Der Bericht konnte nicht geladen werden. Bitte erneut versuchen.
        </p>
      ) : !data ? (
        <p role="status">Bericht wird erstellt…</p>
      ) : (
        <>
          <article className="panel physio-sheet">
            <div className="physio-summary">
              <Symptoms report={data} />
              <Training training={data.training} />
            </div>
            {data.symptoms.rated > 0 && (
              <PreviousDays
                prior={data.prior}
                long={data.days > 30}
                setThreshold={setThreshold}
              />
            )}
            <Recovery metrics={data.metrics} />
            {data.history && (
              <ComplaintHistory
                initial={data.history}
                start={data.start}
                end={data.end}
                version={activities}
                selection={filters}
                onFilter={setFilters}
              />
            )}
          </article>
          <Details report={data} />
        </>
      )}
    </div>
  );
}
