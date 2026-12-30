import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChartColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { ComplaintHistory } from "./ComplaintHistory";
import { Sport } from "./components";
import { useWeeklyArchive, WeeklyInterpretation } from "./Weekly";
import {
  type Activity,
  type View,
  color,
  dateText,
  duration,
  label,
  num,
  plus,
  sports,
  today,
} from "./model";
import {
  type Week,
  change,
  endurance,
  weekSummary,
  weekZones,
} from "./weekData";
import "./weeklySummary.css";

function range({ from, to }: Week, year = false) {
  const end = year ? dateText(to, { dateStyle: "medium" }) : dateText(to);
  if (from === to) return end;
  const start =
    from.slice(0, 7) === to.slice(0, 7)
      ? Number(from.slice(8))
      : dateText(from);
  return start + "–" + end;
}

const km = (distance: number | null) =>
  distance == null ? "—" : num(distance / 1000, " km", 2);
const time = (seconds: number | null) =>
  seconds === 0 ? "0m" : duration(seconds);
function delta(value: number | null, distance = false) {
  if (value == null) return "—";
  if (Math.abs(value) < (distance ? 5 : 0.5)) return "Same";
  return (value > 0 ? "+" : "−") + (distance ? km : time)(Math.abs(value));
}

function comparison(current: Week, previous: Week) {
  if (current.covered < current.days)
    return (
      current.covered + " of " + current.days + " days covered · Changes hidden"
    );
  if (previous.covered < previous.days)
    return "Incomplete records for " + range(previous) + " · Changes hidden";
  const difference = change(current.time, previous.time);
  if (difference == null)
    return "Missing training time · Compared with " + range(previous);
  return (
    <>
      <b>{delta(difference)}</b> vs {range(previous)}
    </>
  );
}

function Breakdown({ current, previous }: { current: Week; previous: Week }) {
  const n = current.rows.length;
  const rows = [...sports];
  if (current.bySport.other.sessions || previous.bySport.other.sessions)
    rows.push("other");
  const missing = !current.complete || !previous.complete;
  return (
    <div className="week-breakdown">
      <div className="volume-summary">
        <strong>{time(current.time.value)}</strong>
        <span>
          {n} {n === 1 ? "session" : "sessions"} · {current.activeDays} active{" "}
          {current.activeDays === 1 ? "day" : "days"}
        </span>
      </div>
      <small>{comparison(current, previous)}</small>
      <table aria-label="Weekly training by sport">
        <thead>
          <tr>
            <th>Sport</th>
            <th>Time</th>
            <th>Distance</th>
            <th>Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((sport) => {
            const row = current.bySport[sport];
            const distance = endurance.includes(sport);
            const key = distance ? "distance" : "time";
            const diff = change(row[key], previous.bySport[sport][key]);
            return (
              <tr key={sport}>
                <th scope="row">
                  <div className="sport-name">
                    <Sport sport={sport} />
                    <span>
                      {label(sport)}
                      <small>
                        {row.sessions}{" "}
                        {row.sessions === 1 ? "session" : "sessions"}
                      </small>
                    </span>
                  </div>
                </th>
                <td>{row.sessions ? time(row.time.value) : "—"}</td>
                <td>{distance ? km(row.distance.value) : "—"}</td>
                <td>{delta(diff, distance)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {current.covered === current.days &&
        previous.covered === previous.days &&
        missing && (
          <small>
            Only recorded values are included. Missing measurements hide the
            affected changes.
          </small>
        )}
    </div>
  );
}

const zoneColors = [
  "#aebaca",
  "#498be6",
  "#12a082",
  "#e7b444",
  "#eb803b",
  "#d34c61",
];

function Zones({ rows, floors }: { rows: Activity[]; floors: number[] }) {
  const [scope, setScope] = useState("endurance");
  const [expanded, expand] = useState(false);
  const { zones, measured, time: total, sessions } = weekZones(rows, scope);
  return (
    <div className="week-zones" data-expanded={expanded}>
      <div className="section-title">
        <h3>Heart rate zones</h3>
        <select
          aria-label="Heart rate sport"
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="endurance">Endurance</option>
          <option value="all">All sports</option>
          {endurance.map((s) => (
            <option key={s} value={s}>
              {label(s)}
            </option>
          ))}
        </select>
      </div>
      {!floors.length ? (
        <p>
          <a className="link" href="#settings">
            Set heart rate zones
          </a>{" "}
          to see time in each zone.
        </p>
      ) : !sessions ? (
        <p>
          No {scope === "all" ? "" : scope + " "}sessions recorded this week.
        </p>
      ) : !measured ? (
        <p>No recorded heart rate for these sessions.</p>
      ) : (
        <>
          <div className="week-zone-bar" aria-hidden="true">
            {zones.map((v, i) => (
              <span
                key={i}
                style={{
                  width: (100 * v) / measured + "%",
                  background: zoneColors[i],
                }}
              />
            ))}
          </div>
          {zones.map((value, i) => (
            <div className="week-zone" key={i}>
              <span>
                <i style={{ background: zoneColors[i] }} />
                {i ? "Z" + i : "Below Z1"}
              </span>
              <span>
                {!i
                  ? "<" + floors[0]
                  : i === 5
                    ? floors[4] + "+"
                    : floors[i - 1] + "–" + (floors[i] - 1)}{" "}
                bpm
              </span>
              <b>{time(value)}</b>
              <span>{num((100 * value) / measured, "%", 1)}</span>
            </div>
          ))}
          <div className="week-coverage">
            <small>
              HR recorded for {time(measured)}
              {total != null && measured <= total && (
                <>
                  {" "}
                  of {time(total)} ({num((100 * measured) / total, "%", 1)})
                </>
              )}
            </small>
            <button
              className="link"
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              Zone details <ChevronDown />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Trends({ weeks, isCurrent }: { weeks: Week[]; isCurrent: boolean }) {
  const last = weeks.length - 1;
  const [selected, select] = useState(last);
  const [hover, preview] = useState<number>();
  const active = hover ?? selected;
  const week = weeks[active];
  const dates = weeks.map((w) => range(w, true));
  return (
    <div className="week-trends" onMouseLeave={() => preview(undefined)}>
      <div className="section-title">
        <h3>{weeks.length}-week trends</h3>
        <small>
          {dates[active]}
          {!week.covered
            ? " · No records"
            : !week.complete
              ? " · Incomplete data"
              : isCurrent && active === last && " · Week so far"}
        </small>
      </div>
      <div className="week-charts">
        {["time", ...endurance].map((key) => {
          const training = key === "time";
          const title = training ? "Training time" : label(key);
          const format = training ? time : km;
          const values = weeks.map((w) =>
            training ? w.time : w.bySport[key].distance,
          );
          const max = Math.max(1, ...values.map((v) => v.value ?? 0));
          return (
            <div key={key} className="week-chart">
              <div>
                {title}
                <b>{format(values[active].value)}</b>
              </div>
              <div
                className="week-bars"
                style={{ color: training ? "var(--accent)" : color(key) }}
              >
                {values.map(({ value, complete }, i) => (
                  <button
                    key={i}
                    aria-label={
                      title +
                      ", " +
                      dates[i] +
                      ", " +
                      (value == null ? "no data" : format(value)) +
                      (complete ? "" : ", incomplete")
                    }
                    tabIndex={i === selected ? 0 : -1}
                    aria-pressed={i === selected}
                    className={i === active ? "highlight" : ""}
                    onMouseEnter={() => preview(i)}
                    onFocus={() => {
                      preview(undefined);
                      select(i);
                    }}
                    onClick={() => select(i)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                        e.preventDefault();
                        const next = e.key === "ArrowLeft" ? i - 1 : i + 1;
                        e.currentTarget.parentElement
                          ?.querySelectorAll("button")
                          [next]?.focus();
                      }
                    }}
                  >
                    {value == null ? (
                      "–"
                    ) : (
                      <span
                        className={
                          !complete || (isCurrent && i === last)
                            ? "partial"
                            : ""
                        }
                        style={{ height: (100 * value) / max + "%" }}
                      />
                    )}
                  </button>
                ))}
              </div>
              <small>
                <span>{dateText(weeks[0].from)}</span>
                <span>{dateText(weeks[last].from)}</span>
              </small>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function WeeklyOverview({
  activities,
  days,
  profile,
  version,
}: Pick<View, "activities" | "days" | "profile"> & { version: unknown }) {
  const [selected, select] = useState("");
  const [trends, showTrends] = useState(false);
  const now = today();
  const archive = useWeeklyArchive(selected, now);
  const logVersion = useMemo(() => Symbol(), [activities, days]);
  const summary = useMemo(
    () => weekSummary(activities, days, selected, now, archive.dates),
    [activities, days, selected, now, archive.dates],
  );
  const { choices, current, previous, weeks, isCurrent } = summary;
  const saved = useMemo(
    () => new Set(archive.dates.map((day) => plus(day, -6))),
    [archive.dates],
  );
  const index = choices.indexOf(current.from);
  const move = (i: number) => select(i === 0 ? "" : choices[i]);
  const hasHistory = weeks.some((week) => week.covered);
  return (
    <section className="panel weekly-summary" aria-label="Weekly overview">
      <div className="section-title week-header">
        <div>
          <h2>Weekly overview</h2>
          <a
            className="link"
            href={"#training/" + current.from}
            title="Open week in calendar"
          >
            {range(current, true)}
            <ArrowUpRight />
          </a>
        </div>
        <div className="pager">
          <button
            className="icon"
            aria-label="Previous week"
            disabled={index === choices.length - 1}
            onClick={() => move(index + 1)}
          >
            <ChevronLeft />
          </button>
          <select
            aria-label="Week"
            value={current.from}
            onChange={(e) => move(e.target.selectedIndex)}
          >
            {choices.map((day, i) => (
              <option key={day} value={day}>
                {i === 0
                  ? "This week"
                  : i === 1
                    ? "Last week"
                    : "Week of " + dateText(day, { dateStyle: "medium" })}
                {saved.has(day) && " · Saved"}
              </option>
            ))}
          </select>
          <button
            className="icon"
            aria-label="Next week"
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      {current.covered ? (
        <div className="week-main">
          <Breakdown current={current} previous={previous} />
          <Zones rows={current.rows} floors={profile.zones} />
        </div>
      ) : (
        <p className="week-empty">
          No training or daily records for this week.
        </p>
      )}
      <ComplaintHistory
        key={current.from}
        start={current.from}
        end={current.to}
        version={version}
      />
      <WeeklyInterpretation
        key={isCurrent ? "live-" + current.to : current.to}
        summary={summary}
        logVersion={logVersion}
        archive={archive}
      />
      <div className="week-more">
        {hasHistory && (
          <button
            className="link"
            aria-expanded={trends}
            onClick={() => showTrends(!trends)}
          >
            <ChartColumn /> {weeks.length}-week trends <ChevronDown />
          </button>
        )}
        <a
          className="link"
          href={isCurrent ? "#review" : "#review?end=" + current.to}
        >
          Training review <ArrowUpRight />
        </a>
      </div>
      {hasHistory && trends && (
        <Trends weeks={weeks} isCurrent={isCurrent} key={current.from} />
      )}
    </section>
  );
}
