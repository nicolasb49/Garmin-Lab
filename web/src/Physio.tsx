import { useRef, useState } from "react";
import { CalendarDays, ChevronDown, Download } from "lucide-react";
import { today, type View } from "./model";
import { useLocalData } from "./useRecovery";
import {
  ComplaintHistory,
  type ComplaintData,
  type HistoryFilters,
} from "./ComplaintHistory";
import { Glance, shortDate, type GlanceData } from "./PhysioGlance";
import "./physio.css";

type Volume = { sessions: number; seconds: number | null; time: string };
type Report = {
  // The static build can update while an earlier Python server is still running.
  glance?: GlanceData;
  history: ComplaintData;
  start: string;
  end: string;
  days: number;
  split: string;
  symptoms: {
    rated: number;
    maximum: number | null;
    average: string | null;
    bands: { label: string; count: number }[];
    frequent: { label: string; days: number; maximum: number }[];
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
    <section className="physio-prior physio-block">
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
                <td>
                  {long ? date(event.day) : shortDate(event.day, event.day)}
                </td>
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
    <section className="physio-block">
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

// Bands run from zero to 7–10.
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
    <section className="physio-details physio-block">
      <div className="section-title">
        <h2>Alle Werte</h2>
        <span>
          {s.rated} von {days(report.days)} bewertet
          {s.rated > 0 && ` · Ø ${s.average} · Max. ${s.maximum}`}
        </span>
      </div>
      {s.frequent.length > 0 && (
        <p>
          Häufigste Beschwerden:{" "}
          {s.frequent
            .map(
              (f) =>
                `${f.label} an ${f.days === 1 ? "1 Tag" : f.days + " Tagen"}, max. ${f.maximum}/10`,
            )
            .join(" · ")}
        </p>
      )}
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
        Das PDF hat zwei Seiten. Vorne steht die Übersicht, hinten stehen die
        drei höchsten Tageswerte ab der gewählten Schwelle, die Erholung und ein
        Auszug für die gewählte Beschwerde und Sportart. Notizen sind nicht
        enthalten.
      </p>
    </section>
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
    "recovery/physio?" +
    new URLSearchParams({
      period,
      end,
      threshold,
      ...(filters && { complaint: filters.complaint }),
    });
  const loaded = useLocalData<Report>(path, activities);
  // Keep the last report in place while the next selection loads.
  const last = useRef<Report>(undefined);
  if (loaded.data) last.current = loaded.data;
  const { error } = loaded;
  const data = loaded.data ?? last.current;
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
              (filters
                ? "&" + new URLSearchParams({ sport: filters.sport })
                : "")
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
          <article
            className="panel physio-sheet"
            aria-busy={!loaded.data || undefined}
          >
            {data.glance ? (
              <Glance
                data={data.glance}
                end={data.end}
                days={data.days}
                choose={(complaint) =>
                  setFilters({
                    complaint,
                    sport: filters?.sport ?? data.history.sport,
                  })
                }
              />
            ) : (
              <p>Für die neue Übersicht bitte Garmin Lab neu starten.</p>
            )}
          </article>
          <details className="panel physio-more">
            <summary>Zum Nachschlagen</summary>
            <Training training={data.training} />
            {data.symptoms.rated > 0 && (
              <PreviousDays
                prior={data.prior}
                long={data.days > 30}
                setThreshold={setThreshold}
              />
            )}
            <Recovery metrics={data.metrics} />
            <ComplaintHistory
              initial={data.history}
              start={data.start}
              end={data.end}
              version={activities}
              selection={filters}
              onFilter={setFilters}
            />
            <Details report={data} />
          </details>
        </>
      )}
    </div>
  );
}
