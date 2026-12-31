import { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  NotebookPen,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  HeartPulse,
} from "lucide-react";
import {
  type View,
  today,
  color,
  dateText,
  duration,
  label,
  num,
  sports,
} from "./model";
import {
  type Benchmark,
  type PeriodComparison,
  type Progress,
  type RangeProps,
  primary,
  benchmarkKey,
  featuredSport,
  orderedSports,
  metricName,
  paceUnit,
} from "./progress";
import {
  ProgressRange,
  completedDay,
  description,
  formatValue,
} from "./ProgressUI";
import { Reading, fullDay, spanLabel } from "./Reading";
import {
  type History,
  leadingComplaint,
  recoveryDays,
  pair,
  pairName,
  dayRatings,
  interventions,
  ratingText,
} from "./monitoring";
import { AskLink } from "./Navigation";
import { useLocalData, useRecovery } from "./useRecovery";
import { DailyEditor, ExistingRehab } from "./RecoveryForms";
import {
  type Lane,
  type Selection,
  type Span,
  calendar,
  countDays,
  offset,
  selection,
  preset,
  trainingByDate,
} from "./timelineData";
import { SeasonTrack } from "./SeasonTrack";
import { Moments } from "./Moments";
import { TimelinePlot } from "./TimelinePlot";

type Props = View &
  RangeProps & {
    query: string;
    initialSport?: string;
    group: string | null;
    through: string;
  };
type State = { sport: string; group: string | null };
type Measures = {
  day: string;
  rows: View["activities"];
  high: number | null;
  duration: number | null;
};

function makeLanes(
  days: string[],
  history: History,
  view: Pick<View, "activities" | "days">,
  sport: string,
  all: boolean,
  b?: Benchmark,
) {
  const daily = recoveryDays(view.days, history, [], "");
  const training = trainingByDate(
    view.activities,
    all ? "" : sport,
    new Set(view.days.map((d) => d.day)),
  );
  const dates = days.map((day) => ({ day, ...training(day) }));
  const points = new Map(b?.series.map((row) => [row.day, row.value]));
  const lanes: Lane[] = [];
  if (b)
    lanes.push({
      key: "performance",
      name: metricName(sport, b.metric) + (paceUnit(b.unit) ? " ↑" : ""),
      kind: "points",
      color: color(sport),
      reverse: paceUnit(b.unit),
      values: days.map((d) => points.get(d) ?? null),
      fmt: (v) => formatValue(v, b.unit),
    });
  lanes.push(
    {
      key: "time",
      name: "Training time",
      kind: "bars",
      color: "var(--total)",
      values: dates.map((d) => d.duration),
      fmt: duration,
    },
    {
      key: "high",
      name: "HR zones 4–5",
      kind: "bars",
      color: "var(--step-4)",
      values: dates.map((d) => d.high),
      fmt: duration,
    },
  );
  function reading(
    key: string,
    name: string,
    ink: string,
    fmt: Lane["fmt"],
    domain?: Lane["domain"],
  ) {
    lanes.push({
      key,
      name,
      color: ink,
      kind: key.startsWith("symptom-") ? "points" : "line",
      values: days.map((day) => daily.get(day)?.[key] ?? null),
      fmt,
      domain,
    });
  }
  reading("hrv", "Overnight HRV", "var(--body)", (v) => num(v, " ms", 1));
  reading("sleep", "Sleep", "var(--body)", duration);
  reading("resting", "Resting HR", "var(--body)", (v) => num(v, " bpm"));
  reading("fatigue", "Fatigue", "var(--body)", (v) => num(v, "/5"), [1, 5]);
  reading("wellbeing", "Wellbeing", "var(--body)", (v) => num(v, "/5"), [1, 5]);
  const symptoms = new Map(
    history.observations.map((o) => [
      pair(o),
      pairName(o, history.preferences.labels),
    ]),
  );
  for (const [key, name] of symptoms)
    reading(key, name, "var(--pain-3)", (v) => num(v, "/10"), [0, 10]);
  const rehab = new Map<string, number>();
  for (const r of history.rehab) rehab.set(r.day, 1 + (rehab.get(r.day) ?? 0));
  lanes.push({
    key: "rehab",
    name: "Rehab sessions",
    color: "var(--body)",
    kind: "bars",
    values: days.map((d) => rehab.get(d) ?? null),
    fmt: (v) => num(v),
  });
  return { lanes, dates };
}

function Events({
  dates,
  history,
  view,
  inspect,
  rehab,
}: {
  dates: Measures[];
  history: History;
  view: View;
  inspect: (d: string) => void;
  rehab: (id: number) => void;
}) {
  const start = dates[0].day,
    end = dates.at(-1)!.day;
  const entries = dates.flatMap((d) => d.rows.filter((a) => a.hasJournal));
  const treatments = history.rehab.filter(
    (r) => r.day >= start && r.day <= end,
  );
  if (!entries.length && !treatments.length) return null;
  const left = (day: string) =>
    ((countDays({ from: start, to: day }) - 0.5) * 100) / dates.length + "%";
  return (
    <div className="time-events">
      {!!entries.length && (
        <div>
          {entries.map((a) => (
            <button
              key={a.id}
              aria-label={"Journal · " + a.name + " · " + a.start}
              title={a.name + " · " + a.start.slice(0, 10)}
              style={{ left: left(a.start.slice(0, 10)) }}
              onClick={() => {
                inspect(a.start.slice(0, 10));
                view.open([a], true);
              }}
            >
              <NotebookPen size={14} />
            </button>
          ))}
        </div>
      )}
      {!!treatments.length && (
        <div>
          {treatments.map((r) => (
            <button
              key={r.id}
              aria-label={interventions[r.kind] + " · " + r.day}
              title={interventions[r.kind] + " · " + r.day}
              style={{ left: left(r.day) }}
              onClick={() => {
                inspect(r.day);
                rehab(r.id);
              }}
            >
              <HeartPulse size={14} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function DayDetails({
  entry,
  view,
  history,
  edit,
  rehab,
}: {
  entry: Measures;
  view: View;
  history: History;
  edit: () => void;
  rehab: (id: number) => void;
}) {
  const { day, rows } = entry;
  const plans = view.plans.filter(
    (p) => p.day <= day && (p.end || p.day) >= day,
  );
  return (
    <section className="time-detail">
      <div className="section-title">
        <h3>{fullDay(day)}</h3>
        <button className="link" onClick={edit}>
          Daily check-in <ArrowUpRight />
        </button>
      </div>
      {!rows.length && <p>No session recorded.</p>}
      {rows.some((a) => a.brickPartner) && (
        <a className="link" href="#bricks">
          Bike → run · Brick analysis <ArrowUpRight />
        </a>
      )}
      {rows.map((a) => (
        <div key={a.id} className="time-session">
          <button onClick={() => view.open([a])}>
            <i style={{ background: color(a.sport) }} />
            {a.name} · {duration(a.duration)} <ArrowUpRight />
          </button>
          <button className="link" onClick={() => view.open([a], true)}>
            <NotebookPen /> {a.hasJournal ? "Journal" : "Add journal"}
          </button>
        </div>
      ))}
      {plans.map((p) => (
        <button key={p.id} className="link" onClick={() => view.edit(p)}>
          Planned {p.kind} · {p.title}
        </button>
      ))}
      {dayRatings(
        history.observations.filter((o) => o.observed_day === day),
      ).map((group) => (
        <button key={group[0].id} className="link" onClick={edit}>
          {pairName(group[0], history.preferences.labels)} · {ratingText(group)}
        </button>
      ))}
      {history.rehab
        .filter((r) => r.day === day)
        .map((r) => (
          <button key={r.id} className="link" onClick={() => rehab(r.id)}>
            {interventions[r.kind]}
            {r.minutes != null && " · " + r.minutes + "m"}
          </button>
        ))}
    </section>
  );
}

function Comparison({
  data,
  view,
  sport,
  item,
  selected,
  set,
  all,
  visible,
}: {
  data: Progress;
  view: View;
  sport: string;
  item?: Benchmark;
  selected?: Selection;
  set: (s?: Selection) => void;
  all: boolean;
  visible: string[];
}) {
  const s = selected ?? selection(data.current.from, data.current.to);
  const length = countDays(s);
  const { data: result, error } = useLocalData<PeriodComparison>(
    selected
      ? "timeline?sport=" +
          sport +
          "&start=" +
          s.from +
          "&end=" +
          s.to +
          "&previous=" +
          s.previous
      : null,
    view.activities,
  );
  const comparison = selected ? result : data;
  const match =
    item &&
    comparison?.sports[sport].find(
      (g) => benchmarkKey(g) === benchmarkKey(item),
    );
  const previous = { from: s.previous, to: offset(s.previous, length - 1) };
  const earliest = data.previous.from,
    latest = data.current.to;
  return (
    <section className="panel time-comparison">
      <div className="section-title">
        <h2>Compare periods</h2>
        {selected && (
          <button className="link" onClick={() => set()}>
            Reset comparison
          </button>
        )}
      </div>
      <div className="time-fields">
        <label>
          From
          <input
            type="date"
            min={earliest}
            max={s.to}
            value={s.from}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                set(selection(e.target.value, s.to));
            }}
          />
        </label>
        <label>
          To
          <input
            type="date"
            min={s.from}
            max={latest}
            value={s.to}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                set(selection(s.from, e.target.value));
            }}
          />
        </label>
        <label>
          Earlier period starts
          <input
            type="date"
            min="1990-01-01"
            max={offset(s.from, -length)}
            value={s.previous}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                set({ ...s, previous: e.target.value });
            }}
          />
        </label>
        <small>
          {length} {length === 1 ? "day" : "days"} each
          <br />
          {spanLabel(previous)} → {spanLabel(s)}
        </small>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : comparison ? (
        <Reading
          data={comparison}
          view={view}
          item={match}
          sport={sport}
          allSports={all}
          visible={visible}
        />
      ) : (
        <p role="status">Matching dates and efforts…</p>
      )}
    </section>
  );
}

function Workspace({
  initial,
  weeks,
  sport,
  group,
  choose,
  data,
  history,
  view,
  refresh,
}: {
  data: Progress;
  history: History;
  view: View;
  initial: ReturnType<typeof preset>;
  weeks: string;
  choose: (s: State) => void;
  refresh: () => void;
} & State) {
  const [picked, setPicked] = useState<string>();
  const [zoom, setZoom] = useState<Span>();
  const [selected, setSelected] = useState<Selection | undefined>(
    initial?.selection,
  );
  const [all, setAll] = useState(initial?.all ?? true);
  const [visibility, toggle] = useState<Record<string, boolean>>({});
  const [editor, setEditor] = useState<"day" | number>();
  const comparison = useRef<HTMLDivElement>(null);
  const from = zoom?.from ?? data.previous.from,
    to = zoom?.to ?? data.current.to;
  const days = useMemo(() => calendar({ from, to }), [from, to]);
  const groups = data.sports[sport];
  const exact = groups.find((g) => benchmarkKey(g) === group);
  const item = exact ?? primary(groups) ?? groups[0];
  const { activities, days: health } = view;
  const { lanes, dates } = useMemo(
    () =>
      makeLanes(days, history, { activities, days: health }, sport, all, item),
    [days, history, activities, health, sport, all, item],
  );
  const pinned = picked && picked >= from && picked <= to ? picked : to;
  const entry = dates[days.indexOf(pinned)];
  const symptom = leadingComplaint(history.observations, to);
  const visible = lanes.filter(
    (l) =>
      visibility[l.key] ??
      (initial?.lanes
        ? initial.lanes.includes(l.key)
        : ["performance", "time", "hrv", "sleep"].includes(l.key) ||
          l.key === symptom),
  );
  if (!visible.length) visible.push(lanes[0]);
  function inspect(day: string) {
    if (day < from || day > to) setZoom(undefined);
    setPicked(day);
  }
  function select(s?: Selection) {
    setSelected(s);
    if (!s || s.from < from || s.to > to) setZoom(undefined);
    if (s) setPicked(s.to);
  }
  function saved() {
    setEditor(undefined);
    refresh();
  }
  const comparePanel = (
    <div ref={comparison}>
      <Comparison
        data={data}
        view={view}
        sport={sport}
        item={item}
        selected={selected}
        set={select}
        all={all}
        visible={visible.map((l) => l.key)}
      />
    </div>
  );
  return (
    <>
      <Moments
        end={data.current.to}
        weeks={weeks}
        activities={activities}
        sport={sport}
        focused={!!initial}
      />
      {initial && comparePanel}
      <section className="panel time-board">
        <div className="time-tools">
          <select
            aria-label="Discipline"
            value={sport}
            onChange={(e) => choose({ sport: e.target.value, group: null })}
          >
            {sports.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
          <select
            className="time-measure"
            aria-label="Timeline benchmark"
            disabled={!item}
            value={item ? benchmarkKey(item) : ""}
            onChange={(e) => choose({ sport, group: e.target.value })}
          >
            {!item && <option value="">No matching efforts</option>}
            {groups.map((g) => (
              <option key={benchmarkKey(g)} value={benchmarkKey(g)}>
                {label(g.category)} · {description(g, sport)}
                {sport !== "strength" && " · " + g.condition} ·{" "}
                {g.series.length}d
              </option>
            ))}
          </select>
          <select
            aria-label="Training scope"
            value={all ? "all" : "sport"}
            onChange={(e) => setAll(e.target.value === "all")}
          >
            <option value="all">All training</option>
            <option value="sport">{label(sport)} only</option>
          </select>
          <details className="track-select">
            <summary className="secondary">
              <SlidersHorizontal /> Metrics
            </summary>
            <div>
              {lanes.map((l) => (
                <label key={l.key}>
                  <input
                    type="checkbox"
                    checked={visible.includes(l)}
                    disabled={visible.length === 1 && visible[0] === l}
                    onChange={() =>
                      toggle({ ...visibility, [l.key]: !visible.includes(l) })
                    }
                  />
                  {l.name}
                </label>
              ))}
            </div>
          </details>
        </div>
        {group && !exact && (
          <small>
            The original benchmark has no matches here. Showing available data.
          </small>
        )}
        <div className="time-window">
          <span>
            {spanLabel({ from, to })} · {days.length} days
          </span>
          <a className="link" href="#bricks">
            Brick analysis <ArrowUpRight />
          </a>
          <button
            className="link"
            onClick={() =>
              comparison.current?.scrollIntoView({ block: "start" })
            }
          >
            {selected ? "View comparison" : "Compare periods"}{" "}
            {initial ? "↑" : "↓"}
          </button>
          {selected &&
            countDays(selected) > 1 &&
            (selected.from !== from || selected.to !== to) && (
              <button className="link" onClick={() => setZoom(selected)}>
                <ZoomIn /> Zoom to selection
              </button>
            )}
          {zoom && (
            <button className="link" onClick={() => setZoom(undefined)}>
              <ZoomOut /> Full range
            </button>
          )}
        </div>
        <div className="time-context">
          <SeasonTrack
            breaks={data.breaks}
            view={view}
            from={from}
            to={to}
            inspect={inspect}
          />
          <Events
            dates={dates}
            history={history}
            view={view}
            inspect={inspect}
            rehab={setEditor}
          />
        </div>
        <TimelinePlot
          lanes={visible}
          days={days}
          pinned={pinned}
          pin={inspect}
          selected={selected}
          compare={select}
        />
        <DayDetails
          entry={entry}
          view={view}
          history={history}
          edit={() => setEditor("day")}
          rehab={setEditor}
        />
        <details className="time-guide">
          <summary>How to read this timeline</summary>
          <p>
            Each row has its own scale. The value follows the cursor. The range
            below it shows the scale. Blank dates have no measurement. Dots show
            daily medians for comparable efforts, daily totals for strength
            volume and the longest distance for endurance. Faster pace appears
            higher.
          </p>
          <p>
            The training filter changes time and measured minutes in heart rate
            zones 4–5. Missing heart rate readings can lower zone time. Recovery
            covers all sports. Symptom dots show the day’s rating for that
            symptom. Ratings around training appear when you choose a day. Only
            explicit zeros count.
          </p>
          <p>
            Choose a day for its sessions, journal and check-in. Drag or use the
            date fields to compare with the preceding period of equal length.
            You can move the earlier period outside the chart. The first Monday
            pairs with the first Monday, and so on. Recovery changes need pairs
            on at least 75% of days.
          </p>
        </details>
      </section>
      {!initial && comparePanel}
      {editor === "day" && (
        <DailyEditor
          initialDay={pinned}
          close={() => setEditor(undefined)}
          saved={saved}
        />
      )}
      {typeof editor === "number" && (
        <ExistingRehab
          id={editor}
          close={() => setEditor(undefined)}
          saved={saved}
        />
      )}
    </>
  );
}

export default function Timeline({
  initialSport,
  group,
  weeks: defaultWeeks,
  change: changeDefault,
  query,
  through: initialEnd,
  ...view
}: Props) {
  const [end, setEnd] = useState(initialEnd);
  const [override, setOverride] = useState(false);
  const initial = override ? undefined : preset(query, initialEnd);
  const weeks = initial?.weeks ?? defaultWeeks;
  function change(w: string) {
    setOverride(true);
    changeDefault(w);
  }
  const [chosen, choose] = useState<State>();
  const [revision, refresh] = useState(0);
  const through = end || completedDay();
  const start = offset(through, 1 - 7 * Number(weeks));
  const { data, error } = useLocalData<Progress>(
    "progress?weeks=" + weeks + "&end=" + through,
    view.activities,
  );
  // Ratings can also be saved from an open workout, which reloads the log.
  const version = useMemo(
    () => ({ revision, activities: view.activities }),
    [revision, view.activities],
  );
  const history = useRecovery<History>(
    "history?start=" + start + "&end=" + through,
    version,
  );
  const sorted = data && orderedSports(sports, data.priorities);
  const sport =
    chosen?.sport ??
    (initialSport && sports.includes(initialSport)
      ? initialSport
      : data &&
        (featuredSport(sports, data)?.sport ??
          sorted?.find((s) => data.sports[s].length) ??
          sorted?.[0]));
  return (
    <div className="progress-workspace timeline-page">
      <div className="pagehead progress-heading">
        <div>
          <h1>Timeline</h1>
          <p>Performance, training and recovery</p>
        </div>
        <ProgressRange weeks={weeks} change={change} />
        <div className="review-range">
          <label>
            Through
            <input
              type="date"
              min="1990-01-01"
              max={today()}
              value={through}
              onChange={(e) => {
                if (e.target.value && e.target.validity.valid) {
                  setOverride(true);
                  setEnd(e.target.value);
                }
              }}
            />
          </label>
          {end && (
            <button
              className="link"
              onClick={() => {
                setOverride(true);
                setEnd("");
              }}
            >
              Latest complete day
            </button>
          )}
          {through === today() && <small>Today is still in progress.</small>}
          <AskLink start={start} end={through} />
        </div>
      </div>
      {error || history.error ? (
        <p role="alert">{error || history.error}</p>
      ) : data && history.data && sport ? (
        <Workspace
          key={[start, !!initial].join("/")}
          initial={initial}
          weeks={weeks}
          sport={sport}
          group={chosen ? chosen.group : group}
          choose={choose}
          data={data}
          history={history.data}
          view={view}
          refresh={() => refresh((n) => n + 1)}
        />
      ) : (
        <p role="status">Aligning training and recovery…</p>
      )}
    </div>
  );
}
