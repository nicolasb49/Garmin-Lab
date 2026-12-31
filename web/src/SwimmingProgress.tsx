import { useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { clock, color, dateText, label, num, type View } from "./model";
import { Blank, Metric } from "./components";
import { Spark, TrainingVolume } from "./ProgressCharts";
import { matchingDays } from "./ProgressUI";
import { timelineLink, type Benchmark } from "./progress";
import { useLocalData } from "./useRecovery";
import { RecentSwims } from "./RecentSwims";
import { SameEffortPanel } from "./SameEffort";
import { SwimThreshold } from "./SwimThreshold";
import { DevelopmentChart, Efficiency, type Mark } from "./SwimCharts";
import {
  cssSeries,
  intervalSelection,
  type IntervalChoice,
  distanceRows,
  metres,
  paceChange,
  swimPace,
  typical,
  weeklyDistance,
  type Interval,
  type Supporting,
  type SwimData,
} from "./swimData";
import "./swimming.css";

const modes = ["Pace", "Efficiency", "Endurance", "CSS"] as const;
type Mode = (typeof modes)[number];
type Props = {
  weeks: string;
  view: View;
  reload: () => Promise<void>;
  compare: (g: { event: string; condition: string }) => void;
};
const ink = color("swimming");
const full = (day: string) => dateText(day, { dateStyle: "medium" });
const pct = (n?: number | null) => num(n, "%", 1);
function signedDistance(value?: number | null) {
  if (value == null) return "—";
  if (value === 0) return "Unchanged";
  return (value > 0 ? "+" : "") + metres(value);
}

function Card({
  name,
  value,
  hint,
  change,
  days,
  values,
  reverse,
  choose,
}: {
  name: string;
  value: string;
  hint: string;
  change: string;
  days?: string;
  values: (number | null)[];
  reverse?: boolean;
  choose: () => void;
}) {
  return (
    <button className="panel swim-card" onClick={choose}>
      <Metric name={name} value={value} hint={hint} />
      <div>
        <small>{change}</small>
        <Spark ink={ink} reverse={reverse} values={values} />
      </div>
      {days && <small>{days}</small>}
    </button>
  );
}

function Distances({
  data,
  stroke,
  group,
  select,
  open,
}: {
  data: SwimData;
  stroke: string;
  group?: Interval;
  select: (g: Interval) => void;
  open: (ids: string[]) => void;
}) {
  const rows = distanceRows(data, stroke, group);
  return (
    <section className="panel swim-distances">
      <div className="section-title">
        <h2>Performance by distance</h2>
        <span>{label(stroke)} · exact sets</span>
      </div>
      {rows.some((r) => r.record) ? (
        <>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Distance</th>
                  <th>Personal best</th>
                  <th>Best pace</th>
                  <th>Recent typical pace</th>
                  <th>Trend</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ distance, record, group: g }) => (
                  <tr
                    key={distance}
                    className={
                      distance === data.target && stroke === "freestyle"
                        ? "swim-target"
                        : ""
                    }
                  >
                    <td>
                      {g ? (
                        <button className="link" onClick={() => select(g)}>
                          {metres(distance)}
                        </button>
                      ) : (
                        metres(distance)
                      )}
                      {distance === data.target && stroke === "freestyle" && (
                        <small>Goal</small>
                      )}
                    </td>
                    <td data-field="Personal best">
                      {record ? (
                        <button
                          className="link"
                          title={full(record.day) + " · " + record.condition}
                          onClick={() => open([record.id])}
                        >
                          {clock(record.duration)}
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-field="Best pace">{swimPace(record?.value)}</td>
                    <td data-field="Recent typical pace" title={g?.condition}>
                      {swimPace(typical(g))}
                    </td>
                    <td data-field="Trend">
                      {paceChange(g?.delta)}
                      {g?.delta != null && <small>{matchingDays(g)}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details>
            <summary>Records and comparisons</summary>
            <p>
              Personal best and best pace use the fastest eligible exact set
              across all dates and pools. Recent pace needs five matching days
              in the recent half. Trends compare daily medians across both
              halves, in seconds per 100 m. A dash means insufficient data.
            </p>
            {rows.map(
              ({ distance, group: g }) =>
                g && (
                  <small key={distance}>
                    {metres(distance)} · {g.condition} · {g.before} earlier /{" "}
                    {g.after} recent days
                  </small>
                ),
            )}
          </details>
        </>
      ) : (
        <Blank>No eligible standard distances recorded for this stroke.</Blank>
      )}
    </section>
  );
}

function Evidence({
  item,
  compare,
  open,
}: {
  item: Benchmark;
  compare: Props["compare"];
  open: (ids: string[]) => void;
}) {
  const endurance = item.metric === "endurance";
  const fmt = endurance ? metres : swimPace;
  return (
    <details>
      <summary>Matching rules and observations</summary>
      <p>
        {endurance
          ? "Daily longest uninterrupted freestyle set in the selected pool length. Pace exclusions do not remove recorded endurance work."
          : "Same distance, stroke, pool length and preceding rest band. Opening sets stand alone. Rests over two minutes, timing gaps, drills and journal exclusions are omitted."}{" "}
        {item.metric === "efficiency" &&
          "Efficiency also matches strokes per length. "}
        The line shows a rolling median of {item.window} matching days. The
        dashed divider separates the two halves. A comparison needs that many in
        each half.
      </p>
      <div className="reading-periods">
        {[item.earlierRange, item.recentRange].map((range, i) => (
          <div key={i}>
            <b>
              {i ? "Recent" : "Earlier"} · {i ? item.after : item.before} days
            </b>
            <small>Median · {fmt(i ? item.current : item.previous)}</small>
            {range && (
              <small>
                Middle 50% · {fmt(range[0])} – {fmt(range[1])}
              </small>
            )}
          </div>
        ))}
      </div>
      <div className="chart-actions">
        <a className="link" href={timelineLink("swimming", item)}>
          Open timeline <ArrowUpRight />
        </a>
        {!endurance && (
          <a
            className="link"
            href={
              "#swimming/" +
              (item.metric === "efficiency" ? "efficiency" : "progress")
            }
            onClick={() =>
              compare({ event: item.event, condition: item.condition })
            }
          >
            Compare efforts <ArrowUpRight />
          </a>
        )}
      </div>
      <div className="evidence-sessions">
        {[...item.series].reverse().map((p) => (
          <div key={p.day}>
            <span>
              {full(p.day)} · {fmt(p.value)}
            </span>
            <button className="link" onClick={() => open(p.ids)}>
              View swim{p.ids.length > 1 ? "s" : ""}
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}

function Endurance({
  data,
  run,
  group,
  open,
}: {
  data: SwimData;
  run?: SwimData["endurance"][number];
  group?: Interval;
  open: (ids: string[]) => void;
}) {
  const best = data.longest;
  const { target } = data;
  const rows: [
    string,
    Supporting | null | undefined,
    (n: number | null) => string,
  ][] = [
    ["Longest freestyle", run, metres],
    ["Longest continuous time", run?.time, clock],
    ["Rest ratio", data.restRatio, pct],
    ["Pace fade", group?.fade, pct],
    ["Distance per session", data.sessionDistance, metres],
  ];
  return (
    <section className="panel swim-endurance">
      <div className="section-title">
        <h2>Endurance development</h2>
        <span>{run?.condition}</span>
      </div>
      <div className="volume-summary">
        <strong>{metres(best?.value)}</strong>{" "}
        {target != null && "of " + metres(target) + " "}continuous
        {best && (
          <button className="link" onClick={() => open([best.id])}>
            All-time longest · {full(best.day)}{" "}
            <ArrowUpRight className="inline" />
          </button>
        )}
      </div>
      {best && (
        <>
          {target != null && (
            <progress
              max={target}
              value={Math.min(best.value, target)}
              aria-label="Continuous freestyle goal"
            />
          )}
          <small>
            {target != null &&
              (best.value >= target
                ? "Target reached · "
                : metres(target - best.value) + " to go · ")}
            {clock(best.duration)} uninterrupted freestyle
          </small>
        </>
      )}
      <div className="swim-readings">
        <div>
          <small>Daily medians</small>
          <small>Earlier</small>
          <small>Recent</small>
          <small>Trend</small>
        </div>
        {rows.map(([name, item, fmt]) => (
          <div key={name}>
            <span>
              {name}
              {name === "Pace fade" && group && (
                <small>
                  {group.event} · {group.condition}
                </small>
              )}
              {item?.previous != null && item.current != null && (
                <small>{matchingDays(item)}</small>
              )}
            </span>
            <span>{fmt(item?.previous ?? null)}</span>
            <b>{fmt(item?.current ?? null)}</b>
            <div>
              {item?.series.length ? (
                <Spark ink={ink} values={item.series.map((p) => p.value)} />
              ) : (
                "—"
              )}
            </div>
          </div>
        ))}
      </div>
      <details>
        <summary>How endurance is measured</summary>
        <p>
          Distance and time use each day’s longest single freestyle efforts
          independently. The all-time longest uses all recorded pool lengths and
          dates. Separate sets never add up to a continuous swim.
        </p>
        <p>
          Rest ratio includes pauses as a share of elapsed time. Session
          distance includes every stroke. Pace fade compares the last and first
          equal portions of each matched set with at least four lengths,
          omitting an odd middle length. Positive fade means slower. The columns
          show period medians of the available daily readings.
        </p>
      </details>
    </section>
  );
}

export default function SwimmingProgress({
  weeks,
  view,
  reload,
  compare,
}: Props) {
  const { data, error } = useLocalData<SwimData>(
    "progress/swimming?weeks=" + weeks,
    view.activities,
  );
  const [chosenMode, setMode] = useState<Mode>();
  const [detail, setDetail] = useState(false);
  const [choice, choose] = useState<IntervalChoice>({});
  const [pool, selectPool] = useState<number>();
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Matching pool sets…</p>;
  const { intervals } = data;
  const mode = chosenMode ?? (intervals.length ? "Pace" : "Endurance");
  const { strokes, stroke, distances, distance, options, group, efficiency } =
    intervalSelection(data, choice);
  const run = data.endurance.find((g) => g.pool === pool) ?? data.endurance[0];
  const item =
    mode === "Pace"
      ? group
      : mode === "Efficiency"
        ? efficiency
        : mode === "Endurance"
          ? run
          : undefined;
  const { profile, activities } = view;
  const swims = activities.filter(
    (a) =>
      a.sport === "swimming" &&
      a.start >= data.previous.from &&
      a.start.slice(0, 10) <= data.current.to,
  );
  const weekly = weeklyDistance(data, swims);
  const css = cssSeries(profile.cssHistory, data);
  const ref = profile.cssReference;
  const interval = mode === "Pace" || mode === "Efficiency";
  const rolling = new Map(item?.series.map((p) => [p.day, p.rolling]));
  const marks: Mark[] =
    mode === "CSS"
      ? css
      : mode === "Endurance"
        ? (run?.series ?? [])
        : (group?.points
            .filter(
              (p) =>
                mode === "Pace" || (efficiency && p.band === efficiency.band),
            )
            .map((p) => ({ ...p, rolling: rolling.get(p.day) ?? null })) ?? []);
  function open(ids: string[]) {
    const rows = activities.filter((a) => ids.includes(a.id));
    if (rows.length) view.open(rows);
  }
  function show(next: Mode) {
    setMode(next);
    setDetail(true);
    // The charts only exist while their section is open.
    requestAnimationFrame(() =>
      document
        .getElementById("swim-development")
        ?.scrollIntoView({ block: "start" }),
    );
  }
  return (
    <>
      <RecentSwims data={data} open={open} />
      <section className="swim-summary">
        <div className="section-title">
          <h2>Performance summary</h2>
          <span>
            {[
              data.longest && "All-time best " + metres(data.longest.value),
              data.target != null &&
                "Goal " + metres(data.target) + " continuous freestyle",
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <div className="swim-cards">
          <Card
            name="Current CSS"
            value={swimPace(ref.pace)}
            hint={
              ref.pace == null
                ? ref.quality
                : label(ref.source) +
                  " · " +
                  ref.quality +
                  (ref.day ? " · " + full(ref.day) : "")
            }
            change={paceChange(css.at(-1)?.delta)}
            values={css.flatMap((p) =>
              p.delta == null ? [null, p.value] : [p.value],
            )}
            reverse
            choose={() => show("CSS")}
          />
          <Card
            name={
              "Interval pace" + (group ? " · " + metres(group.distance) : "")
            }
            value={swimPace(typical(group) ?? group?.series.at(-1)?.value)}
            hint={
              group
                ? label(stroke) +
                  " · " +
                  (typical(group) != null
                    ? "Recent median"
                    : "Latest matching day")
                : "No matching sets"
            }
            change={paceChange(group?.delta)}
            days={group?.delta != null ? matchingDays(group) : undefined}
            values={group?.series.map((p) => p.value) ?? []}
            reverse
            choose={() => show("Pace")}
          />
          <Card
            name="Longest freestyle · this period"
            value={metres(run?.longest.value)}
            hint={
              run
                ? "Uninterrupted · " + clock(run.longest.duration)
                : "No continuous sets"
            }
            change={
              run?.delta != null
                ? "Median " + signedDistance(run.delta).toLowerCase()
                : "—"
            }
            days={run?.delta != null ? matchingDays(run) : undefined}
            values={run?.series.map((p) => p.value) ?? []}
            choose={() => show("Endurance")}
          />
          <Card
            name="Average weekly distance"
            value={metres(weekly.average)}
            hint={weekly.count ? "Per complete week" : "No complete weeks"}
            change={signedDistance(weekly.delta)}
            values={weekly.values}
            choose={() =>
              document.getElementById("swim-volume")?.scrollIntoView()
            }
          />
        </div>
      </section>
      <div id="swim-volume">
        <TrainingVolume data={data} rows={swims} sport="swimming" />
      </div>
      <button
        className="panel more-toggle"
        aria-expanded={detail}
        onClick={() => setDetail(!detail)}
      >
        Pace, stroke count, endurance and records <ChevronDown />
      </button>
      {detail && (
        <>
          <section id="swim-development" className="panel benchmark">
            <div className="section-title">
              <h2>Performance development</h2>
              <div role="group" aria-label="Measure" className="measure-switch">
                {modes.map((m) => (
                  <button
                    key={m}
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            {interval && (
              <div className="benchmark-controls">
                {strokes.length > 1 && (
                  <select
                    aria-label="Stroke"
                    value={stroke}
                    onChange={(e) => choose({ stroke: e.target.value })}
                  >
                    {strokes.map((s) => (
                      <option key={s} value={s}>
                        {label(s)}
                      </option>
                    ))}
                  </select>
                )}
                {distances.length > 0 && (
                  <select
                    aria-label="Interval distance"
                    value={distance}
                    onChange={(e) =>
                      choose({ stroke, distance: Number(e.target.value) })
                    }
                  >
                    {distances.map((d) => (
                      <option key={d} value={d}>
                        {metres(d)}
                      </option>
                    ))}
                  </select>
                )}
                {options.length > 1 ? (
                  <select
                    aria-label="Pool and rest"
                    value={group.condition}
                    onChange={(e) =>
                      choose({ stroke, distance, condition: e.target.value })
                    }
                  >
                    {options.map((g) => (
                      <option key={g.condition}>{g.condition}</option>
                    ))}
                  </select>
                ) : (
                  group && <span>{group.condition}</span>
                )}
                {mode === "Efficiency" && efficiency && (
                  <select
                    aria-label="Stroke count band"
                    value={efficiency.band}
                    onChange={(e) =>
                      choose({
                        stroke,
                        distance,
                        condition: group.condition,
                        band: e.target.value,
                      })
                    }
                  >
                    {group.efficiency.map((g) => (
                      <option key={g.band}>{g.band}</option>
                    ))}
                  </select>
                )}
              </div>
            )}
            {mode === "Endurance" && run && (
              <div className="benchmark-controls">
                {data.endurance.length > 1 ? (
                  <select
                    aria-label="Pool length"
                    value={run.pool}
                    onChange={(e) => selectPool(Number(e.target.value))}
                  >
                    {data.endurance.map((g) => (
                      <option key={g.pool} value={g.pool}>
                        {g.condition}
                      </option>
                    ))}
                  </select>
                ) : (
                  run.condition
                )}
              </div>
            )}
            {mode === "Efficiency" && !efficiency ? (
              <Blank>No stroke counts for the selected intervals.</Blank>
            ) : (
              <DevelopmentChart
                key={[mode, item?.event, item?.condition].join("|")}
                data={data}
                marks={marks}
                endurance={mode === "Endurance"}
                open={open}
              />
            )}
            {item && <Evidence item={item} compare={compare} open={open} />}
            {mode === "CSS" && (
              <SwimThreshold profile={profile} reload={reload} />
            )}
          </section>
          <Distances
            data={data}
            group={group}
            stroke={stroke}
            open={open}
            select={(g) => {
              choose({ stroke, distance: g.distance, condition: g.condition });
              show("Pace");
            }}
          />
          <div className="two swim-detail">
            <Efficiency group={group} open={open} />
            <Endurance data={data} run={run} group={group} open={open} />
          </div>
        </>
      )}
      <SameEffortPanel sport="swimming" view={view} />
    </>
  );
}
