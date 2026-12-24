import { useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, Download } from "lucide-react";
import { today, type View } from "./model";
import { useLocalData } from "./useRecovery";
import "./physio.css";

type Volume = { sessions: number; seconds: number | null; time: string };
type Report = {
  start: string;
  end: string;
  days: number;
  split: string;
  symptoms: {
    rated: number;
    lastDay: string | null;
    lastLevel: number | null;
    maximum: number | null;
    average: string | null;
    bands: { color: string; label: string; count: number }[];
    frequent: { label: string; days: number }[];
  };
  training: Volume & {
    activeDays: number;
    rehab: number;
    sports: (Volume & { name: string })[];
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
  }[];
};

const date = (day: string) => day.split("-").reverse().join(".");
const days = (n: number) => (n === 1 ? "1 Tag" : n + " Tage");

function Symptoms({ report }: { report: Report }) {
  const { symptoms: s } = report;
  let offset = 0;
  const segments = s.bands.map(({ color, count }) => {
    const start = offset;
    offset += s.rated ? (count * 100) / s.rated : 0;
    return color + " " + start + "% " + offset + "%";
  });
  return (
    <section>
      <div className="section-title">
        <h2>Symptomatik</h2>
        <span>
          Bewertete Tage · {s.rated} von {report.days}
        </span>
      </div>
      {s.lastDay ? (
        <>
          <div className="physio-ratings">
            <div
              className="physio-ring"
              style={{
                background: "conic-gradient(" + segments.join(",") + ")",
              }}
            >
              <span>
                <small>Mittelwert</small>
                <strong>{s.average} / 10</strong>
              </span>
            </div>
            <dl aria-label="Tage nach höchstem Symptomwert">
              {s.bands.map(({ color, label, count }) => (
                <div key={label}>
                  <dt>
                    <i style={{ background: color }} />
                    {label}
                  </dt>
                  <dd>{days(count)}</dd>
                </div>
              ))}
            </dl>
            <div className="physio-last">
              <small>Zuletzt am {date(s.lastDay)}</small>
              <strong>{s.lastLevel} / 10</strong>
              <small>Höchstwert</small>
              <b>{s.maximum} / 10</b>
            </div>
          </div>
          {s.frequent.length ? (
            <>
              <small>Häufigste Beschwerden · Tage mit Werten über 0</small>
              <dl className="physio-frequent">
                {s.frequent.map((item) => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{days(item.days)}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <p>Alle erfassten Werte lagen bei 0/10.</p>
          )}
        </>
      ) : (
        <p>Keine Symptomwerte im Zeitraum.</p>
      )}
    </section>
  );
}

function Training({ training: t }: Pick<Report, "training">) {
  return (
    <section>
      <div className="section-title">
        <h2>Training</h2>
        {!!t.sessions && <strong>{t.time}</strong>}
      </div>
      <div className="physio-volume">
        <p>
          {t.sessions
            ? (t.sessions === 1 ? "1 Einheit" : t.sessions + " Einheiten") +
              " an " +
              (t.activeDays === 1 ? "1 Tag" : t.activeDays + " Tagen")
            : "Kein Training eingetragen."}
        </p>
        <p>Reha separat · {t.rehab}×</p>
      </div>
      {t.sports.map((sport) => (
        <div className="physio-sport" key={sport.name}>
          <span>
            {sport.sessions}× {sport.name}
          </span>
          <div aria-hidden="true">
            {sport.seconds && t.seconds && (
              <div style={{ width: (100 * sport.seconds) / t.seconds + "%" }} />
            )}
          </div>
          <b>{sport.time}</b>
        </div>
      ))}
    </section>
  );
}

function PreviousDays({ prior }: Pick<Report, "prior">) {
  const [visible, show] = useState(3);
  const { events, threshold, insight } = prior;
  return (
    <section className="physio-prior">
      <div className="section-title">
        <h2>Training an den beiden Vortagen</h2>
        <span>
          {days(events.length)} ab {threshold}/10
        </span>
      </div>
      <p>{insight}</p>
      {!!events.length && (
        <table aria-label="Tage mit stärkeren Beschwerden, höchste Werte zuerst">
          <thead>
            <tr>
              <th>Datum</th>
              <th>Wert</th>
              <th>Region · Symptom</th>
              <th>Vortag</th>
              <th>Zwei Tage vorher</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, visible).map((event) => (
              <tr key={event.day}>
                <td>{date(event.day)}</td>
                <td>
                  <b>{event.level}/10</b>
                </td>
                <td>{event.label}</td>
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
      )}
      {events.length > 3 && (
        <div className="physio-volume">
          <small>Im PDF stehen die drei höchsten Tageswerte.</small>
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
        </div>
      )}
    </section>
  );
}

function Trends({ report }: { report: Report }) {
  return (
    <section className="physio-trends">
      <div className="section-title">
        <h2>Verlauf und Erholung</h2>
        {report.days > 1 && (
          <span>
            Mittelwerte · 1. und 2. Hälfte im Vergleich · 2. Hälfte ab{" "}
            {date(report.split)}
          </span>
        )}
      </div>
      <div className="physio-values">
        {report.metrics.map((m) => (
          <div key={m.label}>
            <small>
              {m.label} · {days(m.count)}
            </small>
            <strong>{m.average ?? "—"}</strong>
            {report.days > 1 && (
              <span>
                {m.first ?? "—"}{" "}
                <ArrowRight size={13} aria-label="zur zweiten Hälfte" />{" "}
                {m.second ?? "—"}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export default function Physio({
  through,
  activities,
}: Pick<View, "activities"> & { through: string }) {
  const [period, setPeriod] = useState("14");
  const [threshold, setThreshold] = useState("4");
  const [until, setUntil] = useState(through);
  const end = until || today();
  const path =
    "recovery/physio?" + new URLSearchParams({ period, end, threshold });
  const { data, error } = useLocalData<Report>(path, activities);
  return (
    <div className="physio" lang="de">
      <a className="link back" href="#symptoms">
        <ArrowLeft /> Symptome
      </a>
      <div className="pagehead">
        <div>
          <h1>Physio-Bericht</h1>
          {data && (
            <p>
              {data.days > 1 && date(data.start) + " bis "}
              {date(data.end)}
            </p>
          )}
        </div>
        {data && (
          <a className="primary" href={"/api/" + path + "&pdf=true"} download>
            <Download /> PDF herunterladen
          </a>
        )}
      </div>
      <div className="review-range physio-controls">
        <div className="switch" role="group" aria-label="Zeitraum">
          {["7", "14", "30", "all"].map((key) => (
            <button
              key={key}
              aria-pressed={period === key}
              onClick={() => setPeriod(key)}
            >
              {key === "all" ? "Gesamt" : key + " Tage"}
            </button>
          ))}
        </div>
        <label>
          Bis einschließlich
          <input
            type="date"
            min="1990-01-01"
            max={today()}
            value={end}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                setUntil(e.target.value);
            }}
          />
        </label>
        <label>
          Stärkere Beschwerden ab
          <select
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
            <Trends report={data} />
            <PreviousDays prior={data.prior} />
          </article>
          <small className="physio-note">
            Pro Tag zählt der höchste Symptomwert. Fehlende Angaben bleiben
            offen. Die zeitliche Abfolge belegt keine Ursache. Der PDF-Export
            enthält keine Notizen.
          </small>
        </>
      )}
    </div>
  );
}
