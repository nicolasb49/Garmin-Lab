import { lazy, Suspense, useState } from "react";
import { Journal } from "./Journal";
import { WorkoutSymptoms } from "./RecoveryForms";
import { StrengthDetails, type LocalActions } from "./StrengthDetails";
import { Columns2, Search, Dumbbell } from "lucide-react";
import {
  type View,
  originLabel,
  type Activity,
  sports,
  label,
  clock,
  dist,
  num,
  pace,
  dateText,
  duration,
} from "./model";
import { ActivityTable, Blank, Modal, Sport } from "./components";

export function Activities({
  activities,
  open,
  initialSport,
  logStrength,
}: View & { initialSport?: string }) {
  const [q, setQ] = useState(""),
    [sport, setSport] = useState(
      initialSport && sports.includes(initialSport) ? initialSport : "",
    ),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [selection, setIds] = useState<string[]>([]),
    [visible, setVisible] = useState(25);
  const rows = activities.filter(
    (a) =>
      (!sport || a.sport === sport) &&
      (!from || a.start.slice(0, 10) >= from) &&
      (!to || a.start.slice(0, 10) <= to) &&
      (a.name + " " + a.sport).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const selected = activities.filter((a) => selection.includes(a.id));
  const ids = selected.map((a) => a.id);
  return (
    <>
      <div className="pagehead">
        <h1>Activities</h1>
        <div className="actions">
          <button className="secondary" onClick={() => logStrength({})}>
            <Dumbbell />
            Log strength
          </button>
          <button
            className="primary"
            disabled={selected.length !== 2}
            onClick={() => open(selected)}
          >
            <Columns2 />
            Compare {ids.length}/2
          </button>
        </div>
      </div>
      <section className="panel activity-log">
        <div className="filters">
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Search activities"
              type="search"
              value={q}
              placeholder="Search activities"
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter discipline"
            value={sport}
            onChange={(e) => setSport(e.target.value)}
          >
            <option value="">All sports</option>
            {[...new Set([...sports, ...activities.map((a) => a.sport)])].map(
              (s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ),
            )}
          </select>
          <label>
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          {(q || sport || from || to || ids.length > 0) && (
            <button
              className="subtle"
              onClick={() => {
                setQ("");
                setFrom("");
                setTo("");
                setSport("");
                setIds([]);
              }}
            >
              Clear
            </button>
          )}
        </div>
        <div className="section-title">
          <h2>
            {rows.length} {rows.length === 1 ? "session" : "sessions"}
          </h2>
          {ids.length > 0 && (
            <small>{selected.map((a) => a.name).join(" / ")}</small>
          )}
        </div>
        {rows.length ? (
          <ActivityTable
            rows={rows.slice(0, visible)}
            sport={sport}
            open={open}
            selection={ids}
            toggle={(id) =>
              setIds(
                ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id],
              )
            }
          />
        ) : (
          <Blank>
            {activities.length
              ? "No sessions match these filters."
              : "No recorded activities yet."}
          </Blank>
        )}
        {visible < rows.length && (
          <button
            className="secondary mt-5"
            onClick={() => setVisible(visible + 25)}
          >
            Show more
          </button>
        )}
      </section>
    </>
  );
}
const Recording = lazy(() => import("./Recording"));
const details: Record<string, (a: Activity) => string> = {
  "Swim pace": (a) => (a.sport === "swimming" && a.pace ? pace(a) : "—"),
  "Active swim": (a) => clock(a.activeTime),
  "Rest & pauses": (a) => clock(a.restTime),
  Elapsed: (a) => clock(a.elapsedTime),
  Timer: (a) => clock(a.duration),
  "Swim speed": (a) => num(a.swimSpeed, " m/s", 2),
  "Pace incl. rests": (a) =>
    a.elapsedPace ? clock(a.elapsedPace) + " /100 m" : "—",
  "Speed incl. rests": (a) => num(a.elapsedSpeed, " m/s", 2),
  "Pool length": (a) => num(a.poolLength, " m", 2),
  "Active lengths": (a) => num(a.activeLengths),
  Distance: (a) => dist(a.distance),
  "Pace / speed": (a) =>
    a.sport !== "swimming" && (a.pace || a.kph) ? pace(a) : "—",
  "Average HR": (a) => num(a.hr, " bpm"),
  "Peak HR": (a) => num(a.maxHr, " bpm"),
  Ascent: (a) => num(a.ascent, " m"),
  "Average power": (a) => num(a.power, " W"),
  "Normalized power": (a) => num(a.np, " W"),
  Cadence: (a) => num(a.cadence, " /min"),
  SWOLF: (a) => num(a.swolf),
  Strokes: (a) => num(a.strokes),
  Sets: (a) => num(a.sets),
  Reps: (a) => num(a.reps),
  "External volume": (a) => num(a.volume, " kg·reps", 1),
  "Best 20 min": (a) => num(a.power20, " W", 1),
  "FTP estimate · at ride": (a) => num(a.ftpEstimate, " W"),
  "Power / FTP": (a) =>
    a.ftpReference == null
      ? "—"
      : num(a.ftpPct, "%") +
        " of " +
        num(a.ftpReference, " W") +
        (a.ftpManual ? " · manual" : " · estimated"),
  "Speed / CSS": (a) =>
    a.cssPct == null
      ? "—"
      : num(a.cssPct, "%") + " of " + clock(a.cssReference) + " /100 m",
  "HR coverage": (a) => duration(a.hrSeconds),
  "HR zone load · calculated": (a) => num(a.load, " AU"),
  "Garmin load · estimated": (a) => num(a.garminLoad),
  "Training effect · estimated": (a) => num(a.trainingEffect, "", 1),
  "VO₂ max · estimated": (a) => num(a.vo2, "", 1),
  "Energy · estimated": (a) => num(a.calories, " kcal"),
};
function SwimTime({ a }: { a: Activity }) {
  if (a.sport !== "swimming") return null;
  const fraction =
    a.activeTime && a.elapsedTime && a.restTime != null
      ? a.activeTime / a.elapsedTime
      : null;
  return (
    <div className="swim-time">
      {fraction != null && (
        <>
          <div className="flex items-center justify-between">
            <b className="swim-highlight">
              Swimming · {num(fraction * 100, "%")}
            </b>
            <small>Rest & pauses · {num((1 - fraction) * 100, "%")}</small>
          </div>
          <div className="time-track">
            <div style={{ width: fraction * 100 + "%" }} />
          </div>
        </>
      )}
      <small>
        {a.lengthMismatch ? "FIT lengths could not be reconciled. " : ""}
        {a.swimSource === "lengths"
          ? "Pace and speed use active FIT lengths."
          : a.swimSource === "moving"
            ? "Pace and speed use Garmin moving time."
            : "Active pace unavailable without reliable swim time."}{" "}
        {fraction != null &&
          "Rest includes all elapsed time outside the swim, including timer stops."}
      </small>
    </div>
  );
}
export function Details({
  rows,
  journal,
  close,
  reload,
  ...local
}: LocalActions & {
  rows: Activity[];
  journal?: boolean;
  close: () => void;
  reload: () => Promise<void>;
}) {
  const [active, setActive] = useState(0);
  const [changes, setChanges] = useState<Record<string, boolean>>({});
  const unsaved = Object.values(changes).some(Boolean);
  function track(key: string, dirty: boolean) {
    setChanges((previous) =>
      previous[key] === dirty ? previous : { ...previous, [key]: dirty },
    );
  }
  function dismiss() {
    if (!unsaved || confirm("Discard unsaved changes?")) close();
  }
  const [recording, setRecording] = useState(false);
  const essentials = new Set([
    "Timer",
    "Distance",
    "Average HR",
    "Pace / speed",
    "Swim pace",
    "Active swim",
    "Sets",
    "Reps",
    "External volume",
    "Average power",
  ]);
  const entries = Object.entries(details).filter(([, fn]) =>
    rows.some((a) => fn(a) !== "—"),
  );
  function facts(primary: boolean) {
    const visible = entries.filter(([key]) => essentials.has(key) === primary);
    return (
      visible.length > 0 && (
        <div className={"facts " + (rows.length === 2 ? "compare" : "")}>
          {visible.map(([name, fn]) => (
            <div key={name}>
              <span>{name}</span>
              {rows.map((a) => (
                <b key={a.id}>{fn(a)}</b>
              ))}
            </div>
          ))}
        </div>
      )
    );
  }
  const more = facts(false);
  return (
    <Modal close={dismiss} wide>
      <p className="eyebrow">
        {rows.length === 2 ? "Comparison" : "Activity details"}
      </p>
      <div className={"titles " + (rows.length === 2 ? "compare" : "")}>
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-3">
            <Sport sport={a.sport} />
            <div>
              <h2>{a.name}</h2>
              <small>
                {originLabel(a)} · {label(a.sport)} ·{" "}
                {dateText(a.start, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}{" "}
                · {a.start.slice(11, 16)}
              </small>
            </div>
          </div>
        ))}
      </div>
      {facts(true)}
      {rows.length === 2 && (
        <div className="switch">
          {rows.map((a, i) => (
            <button
              key={a.id}
              aria-pressed={i === active}
              onClick={() => setActive(i)}
            >
              {dateText(a.start)} · {a.name}
            </button>
          ))}
        </div>
      )}
      {rows[active].noPower && (
        <p>
          No power data recorded. This ride counts towards training volume and
          is excluded from FTP and power comparisons.
        </p>
      )}
      {rows[active].sport === "strength" && (
        <StrengthDetails
          key={rows[active].id}
          {...local}
          journalDirty={unsaved}
          activity={rows[active]}
        />
      )}
      {rows.map((a, i) => (
        <div key={a.id} hidden={i !== active}>
          <Journal
            activity={a}
            initiallyOpen={journal}
            refresh={reload}
            changed={(dirty) => track(a.id, dirty)}
          />
          <WorkoutSymptoms
            day={a.start.slice(0, 10)}
            onSaved={reload}
            changed={(dirty) => track("symptoms-" + a.id, dirty)}
          />
        </div>
      ))}
      {more && (
        <details>
          <summary>More measurements</summary>
          {more}
          <small>
            Garmin and FIT summaries. Pace, speed, threshold ratios and HR zone
            load are calculated locally.
          </small>
        </details>
      )}
      {rows[active].origin !== "manual" && (
        <details onToggle={(e) => setRecording(e.currentTarget.open)}>
          <summary>
            {rows[active].origin === "enriched" || rows[active].needsSets
              ? "Original Garmin recording and intervals"
              : "Recording and intervals"}
          </summary>
          {recording && (
            <>
              <SwimTime a={rows[active]} />
              <Suspense fallback={<p>Loading recording…</p>}>
                <Recording key={rows[active].id} a={rows[active]} />
              </Suspense>
            </>
          )}
        </details>
      )}
    </Modal>
  );
}
