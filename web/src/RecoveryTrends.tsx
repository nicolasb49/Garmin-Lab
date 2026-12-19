import { ArrowUpRight } from "lucide-react";
import { useState, useMemo, useEffect, useRef, Suspense } from "react";
import {
  type View,
  plus,
  today,
  dateText,
  sportName,
  duration,
  num,
} from "./model";
import { Blank } from "./components";
import { Trend } from "./Trends";
import {
  type History,
  pair,
  levelLabel,
  phaseLabel,
  pairName,
  source,
  recoveryDays,
  recoveryTrend,
  recoveryNames,
  trainingKeys,
} from "./monitoring";

const emptyHistory: History = {
  preferences: { goals: [], labels: [] },
  days: [],
  rehab: [],
  observations: [],
};
type Props = Pick<View, "activities" | "days" | "open"> & {
  history?: History;
  editDay: (day: string) => void;
  start: string;
  end: string;
  weekly: boolean;
};
export function RecoveryTrends({
  activities,
  days,
  history = emptyHistory,
  open,
  editDay,
  start,
  end,
  weekly,
}: Props) {
  const [focus, inspect] = useState("");
  const focusPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    inspect("");
  }, [start, end]);
  useEffect(() => {
    if (focus) focusPanel.current?.scrollIntoView({ block: "nearest" });
  }, [focus]);
  const [picked, pick] = useState(""),
    [other, compare] = useState<string>(),
    [sport, filter] = useState("");
  const dates = useMemo(() => {
    const list: string[] = [];
    for (let d = plus(start, -14); d <= end; d = plus(d, 1)) list.push(d);
    return list;
  }, [start, end]);
  const all = useMemo(
    () => recoveryDays(days, history, activities, ""),
    [days, history, activities],
  );
  const available = activities.filter(
    (a) => a.start.slice(0, 10) >= start && a.start.slice(0, 10) <= end,
  );
  const sports = [...new Set(available.map((a) => a.sport))];
  const sportFilter = sports.includes(sport) ? sport : "";
  const selected = useMemo(
    () =>
      sportFilter ? recoveryDays(days, history, activities, sportFilter) : all,
    [all, days, history, activities, sportFilter],
  );
  if (history === emptyHistory) return null;
  const labels = history.preferences.labels;
  const symptoms = Object.fromEntries(
    history.observations
      .filter((o) => o.observed_day >= start)
      .map((o) => [pair(o), pairName(o, labels)]),
  );
  const names = { ...symptoms, ...recoveryNames };
  const keys = Object.keys(names).filter((k) =>
    dates.slice(14).some((d) => all.get(d)?.[k] != null),
  );
  const key = keys.includes(picked) ? picked : keys[0];
  if (!key)
    return (
      <Blank>
        There are no readings in this period. Add a check-in or choose another
        date range.
      </Blank>
    );
  const second =
    other === undefined && symptoms[key] && keys.includes("duration")
      ? "duration"
      : other && keys.includes(other) && other !== key
        ? other
        : "";
  const exposure = [key, second].some((k) => trainingKeys.includes(k));
  const showFocus = focus >= start && focus <= end;
  const lastDay = weekly ? plus(focus || start, 6) : focus;
  const readings = showFocus
    ? history.observations.filter(
        (o) => o.observed_day >= focus && o.observed_day <= lastDay,
      )
    : [];
  const byId = new Map(activities.map((a) => [a.id, a]));
  const options = keys.map((k) => (
    <option key={k} value={k}>
      {names[k]}
    </option>
  ));
  function graph(k: string, color: string) {
    const data = recoveryTrend(selected, dates, k, weekly);
    const isTraining = trainingKeys.includes(k);
    const hasBaseline = data.some((d) => d.baseline != null);
    const latest = data.at(-1)!;
    const value = (n: unknown) =>
      typeof n !== "number"
        ? "—"
        : k === "sleep" || k === "duration"
          ? duration(n)
          : num(n, "", 1);
    const usable = available.filter(
      (a) => !sportFilter || sportFilter === a.sport,
    );
    const included = usable.filter(
      (a) => a[k as "load" | "duration" | "garminLoad"] != null,
    ).length;
    return (
      <section className="trend recovery-series" key={k}>
        <div className="series-heading">
          <div>
            <b>
              <i style={{ backgroundColor: color }} />
              {names[k]}
              {symptoms[k] ? " · 0–10" : ""}
            </b>
            <small>
              {source(k)}
              {k === "wellbeing"
                ? " · 1 very poor to 5 great"
                : k === "fatigue"
                  ? " · 1 none to 5 extreme"
                  : ""}
              {symptoms[k] ? " · daily peak" : ""}
              {weekly && (isTraining ? " · weekly sum" : " · weekly mean")}
              {isTraining &&
                " · " + included + " of " + usable.length + " sessions"}
            </small>
          </div>
          <div className="series-values">
            <span>
              {weekly
                ? "Week of " + dateText(latest.day)
                : end === today()
                  ? "Today"
                  : dateText(end)}{" "}
              <b>{value(latest[k])}</b>
            </span>
            {hasBaseline && (
              <span className="baseline-key">
                Prior 14 days <b>{value(latest.baseline)}</b>
              </span>
            )}
          </div>
        </div>
        <Suspense fallback={<p>Loading trend…</p>}>
          <Trend
            data={data}
            title={names[k]}
            keys={[k]}
            lineColor={color}
            daily={!weekly}
            measure={{ key: k, name: names[k], compare: !!second, inspect }}
          />
        </Suspense>
      </section>
    );
  }
  return (
    <div className={"recovery-plots" + (second ? " paired" : "")}>
      <div className="analysis-controls">
        <label>
          Metric
          <select
            aria-label="Recovery metric"
            value={key}
            onChange={(e) => {
              pick(e.target.value);
              if (e.target.value === second) compare("");
            }}
          >
            {options}
          </select>
        </label>
        <label>
          Compare with
          <select
            aria-label="Compare with"
            value={second}
            onChange={(e) => compare(e.target.value)}
          >
            <option value="">None</option>
            {options.filter((o) => o.key !== key)}
          </select>
        </label>
        {exposure && (
          <label>
            Training exposure
            <select
              aria-label="Training exposure"
              value={sportFilter}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="">All sports</option>
              {sports.map((s) => (
                <option key={s} value={s}>
                  {sportName(s)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {graph(key, "#2164da")}
      {second && graph(second, "#088474")}
      {showFocus && (
        <div className="observed-focus" ref={focusPanel}>
          <div className="section-title">
            <h3>
              {weekly ? "Week of " : ""}
              {dateText(focus)} · symptom observations
            </h3>
            <button className="link" onClick={() => inspect("")}>
              Dismiss
            </button>
          </div>
          {!readings.length && <p>No symptoms rated for these dates.</p>}
          {readings.map((o) => {
            const activity = o.session_id ? byId.get(o.session_id) : undefined;
            return (
              <button
                className="history-row"
                key={o.id}
                disabled={!!o.session_id && !activity}
                onClick={() =>
                  activity ? open([activity]) : editDay(o.observed_day)
                }
              >
                <b>
                  {dateText(o.observed_day)} {o.observed_at?.slice(11, 16)}
                </b>
                <span>
                  {pairName(o, labels)} · {levelLabel(o.level)}
                  <small>
                    {activity
                      ? phaseLabel(o, activity.start) +
                        " · " +
                        activity.name +
                        " · " +
                        dateText(activity.start)
                      : o.session_id
                        ? "Activity unavailable"
                        : "Daily check-in"}
                  </small>
                </span>
                <ArrowUpRight size={15} />
              </button>
            );
          })}
        </div>
      )}
      <small>
        Select a date in the chart to see its symptom observations. Gaps mean no
        reading. The dashed average needs at least 7 of the preceding 14 days.
        {weekly ? " Weeks start Monday and may be partial." : ""}{" "}
        {exposure ? "The sport filter applies only to training." : ""}
      </small>
    </div>
  );
}
