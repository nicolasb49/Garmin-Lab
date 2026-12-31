import { useEffect, useRef, type CSSProperties } from "react";
import { ArrowDown, ArrowUp, Equal } from "lucide-react";
import { tint } from "./model";
import { germanMoments } from "./ComplaintHistory";
import { aroundTraining, painStep, type Rating } from "./monitoring";
import { PainCell } from "./PainCell";

type Change = "better" | "same" | "worse" | null;
export type GlanceData = {
  complaint: string | null;
  label: string | null;
  options: Record<string, string>;
  now?: { day: string; level: number };
  peak?: { day: string; level: number };
  course?: {
    present: boolean;
    since: string;
    days: number;
    before: { day: string; level: number } | null;
  };
  trend?: Change;
  around?: { day: string; ratings: Rating[] } | null;
  response?: {
    start: string;
    rows: {
      name: string;
      days: number;
      higher: number;
      same: number;
      lower: number;
    }[];
  };
  grid: {
    days: string[];
    complaints: { key: string; label: string; levels: (number | null)[] }[];
    moreComplaints: number;
    training: {
      name: string;
      sport: string | null;
      minutes: (number | null)[];
    }[];
  };
  load: {
    start: string;
    end: string;
    rows: {
      name: string;
      value: string;
      usual: string | null;
      state: "above" | "within" | "below" | null;
    }[];
  };
};

const weekday = new Intl.DateTimeFormat("de", {
  weekday: "short",
  timeZone: "UTC",
});
const trends = {
  better: "Besser",
  same: "Etwa gleich",
  worse: "Schlechter",
};
const states = {
  above: "mehr als üblich",
  within: "wie üblich",
  below: "weniger als üblich",
};

// The year only matters when it differs from the end of the report.
export function shortDate(day: string, end: string) {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.` + (y === end.slice(0, 4) ? "" : y.slice(2));
}

function Facts({ data, end }: { data: GlanceData; end: string }) {
  const { now, peak, course, trend } = data;
  if (!now || !peak || !course) return null;
  const { before } = course;
  return (
    <dl className="physio-facts">
      <div className="now">
        <dt>Zuletzt am {shortDate(now.day, end)}</dt>
        <dd className={"pain-" + painStep(now.level)}>{now.level}/10</dd>
        <small>Tageswert</small>
      </div>
      <div>
        <dt>
          {course.present ? "Spürbar" : "Beschwerdefrei"}{" "}
          {before ? "seit" : "mindestens seit"}
        </dt>
        <dd>{shortDate(course.since, end)}</dd>
        <small>
          {course.days === 1 ? "1 Tag" : course.days + " Tage"} ·{" "}
          {before
            ? `davor ${before.level}/10 am ${shortDate(before.day, end)}`
            : "keine früheren Werte"}
        </small>
      </div>
      <div>
        <dt>Höchster Wert</dt>
        <dd>{peak.level}/10</dd>
        <small>am {shortDate(peak.day, end)}</small>
      </div>
      <div>
        <dt>Verlauf</dt>
        <dd className={trend ?? undefined}>
          {trend ? trends[trend] : "Offen"}
        </dd>
        <small>
          {trend ? "letzte 3 gegen 7 Tage davor" : "zu wenige Werte"}
        </small>
      </div>
    </dl>
  );
}

function DayGrid({ grid, end }: { grid: GlanceData["grid"]; end: string }) {
  const { days, complaints, training } = grid;
  const scroller = useRef<HTMLDivElement>(null);
  // On a narrow screen the latest days matter most.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [days.length, end]);
  return (
    <div className="physio-scroll" ref={scroller}>
      <div
        className="physio-grid"
        style={{ "--days": days.length } as CSSProperties}
      >
        <div className="dates">
          <small>Beschwerden, 0 bis 10</small>
          {days.map((day) => (
            <time
              key={day}
              dateTime={day}
              className={day === end ? "now" : undefined}
            >
              <small>{weekday.format(new Date(day)).replace(".", "")}</small>
              {day.slice(8)}
            </time>
          ))}
        </div>
        {complaints.map(({ key, label, levels }, i) => (
          <div key={key}>
            {i ? <span>{label}</span> : <b>{label}</b>}
            {levels.map((level, j) => (
              <PainCell
                key={j}
                level={level}
                title={`${shortDate(days[j], end)} · ${label} · ${
                  level == null ? "Nicht bewertet" : level + "/10"
                }`}
              />
            ))}
          </div>
        ))}
        {grid.moreComplaints > 0 && (
          <div>
            <small>+ {grid.moreComplaints} weitere Beschwerden</small>
          </div>
        )}
        <div className="second">
          <small>
            {training.length
              ? "Training, Minuten"
              : "Kein Training eingetragen."}
          </small>
        </div>
        {training.map(({ name, sport, minutes }) => (
          <div key={name}>
            <span>{name}</span>
            {minutes.map((value, j) => (
              <span
                key={j}
                className="minutes"
                title={
                  value == null
                    ? undefined
                    : `${shortDate(days[j], end)} · ${name} · ${
                        value ? value + " min" : "ohne Zeit"
                      }`
                }
                style={
                  value == null ? undefined : { background: tint(sport ?? "") }
                }
              >
                {value === 0 ? "•" : value}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const outcomes = [
  ["higher", "worse", ArrowUp],
  ["same", "same", Equal],
  ["lower", "better", ArrowDown],
] as const;

function Response({ data, end }: { data: GlanceData; end: string }) {
  const { response, around } = data;
  if (!response) return null;
  return (
    <section>
      <h2>Reaktion auf Training</h2>
      <small>
        Wert am Tag danach gegen den Tag davor, seit{" "}
        {shortDate(response.start, end)}
      </small>
      {response.rows.length ? (
        <ul>
          {response.rows.map((row) => (
            <li
              key={row.name}
              className={
                row.days > 1 && row.higher * 2 > row.days ? "often" : undefined
              }
            >
              <span>{row.name}</span>
              <span className="marks" aria-hidden="true">
                {outcomes.flatMap(([key, tone, Icon]) =>
                  row.days > 8
                    ? row[key] > 0 && (
                        <i
                          key={key}
                          className={tone + " share"}
                          style={{ flexGrow: row[key] }}
                        />
                      )
                    : Array.from({ length: row[key] }, (_, i) => (
                        <i key={key + i} className={tone}>
                          <Icon />
                        </i>
                      )),
                )}
              </span>
              <span
                title={`${row.higher} höher, ${row.same} gleich, ${row.lower} niedriger`}
              >
                {row.higher} von {row.days} höher
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Noch zu wenige Werte an Folgetagen.</p>
      )}
      {around && (
        <small>
          Rund ums Training am {shortDate(around.day, end)}:{" "}
          {aroundTraining(around.ratings, germanMoments)}
        </small>
      )}
    </section>
  );
}

function Load({ load, end }: { load: GlanceData["load"]; end: string }) {
  return (
    <section>
      <h2>Belastung der letzten 7 Tage</h2>
      <small>
        {shortDate(load.start, end)} bis {shortDate(load.end, end)} gegen die
        übliche Woche
      </small>
      {load.rows.length ? (
        <ul>
          {load.rows.map(({ name, value, usual, state }) => (
            <li key={name} className={state ?? undefined}>
              <span>{name}</span>
              <b>{value}</b>
              <span title={state ? states[state] : undefined}>
                {state === "above" && <ArrowUp aria-label={states.above} />}
                {usual ? "üblich " + usual : "noch kein Vergleich"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Kein Training eingetragen.</p>
      )}
    </section>
  );
}

// Everything a physiotherapist needs first, readable within seconds.
export function Glance({
  data,
  end,
  days,
  choose,
}: {
  data: GlanceData;
  end: string;
  days: number;
  choose: (complaint: string) => void;
}) {
  const options = Object.entries(data.options);
  return (
    <>
      {data.complaint ? (
        <>
          <div className="physio-main">
            <h2>{data.label}</h2>
            {options.length > 1 && (
              <label>
                Beschwerde
                <select
                  value={data.complaint}
                  onChange={(e) => choose(e.target.value)}
                >
                  {options.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <Facts data={data} end={end} />
        </>
      ) : (
        <p>Keine Symptomwerte im Zeitraum.</p>
      )}
      <DayGrid grid={data.grid} end={end} />
      <div className="physio-pair">
        <Response data={data} end={end} />
        <Load load={data.load} end={end} />
      </div>
      <small className="physio-note">
        {data.grid.days.length < days &&
          `Tabelle: letzte ${data.grid.days.length} Tage. `}
        Leere Felder sind nicht bewertet. Die zeitliche Abfolge belegt keine
        Ursache.
      </small>
    </>
  );
}
