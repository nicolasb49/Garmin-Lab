import { useState } from "react";
import {
  BarChart,
  ResponsiveContainer,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  LineChart,
  Line,
} from "recharts";
import {
  ArrowRight,
  CalendarDays,
  HeartPulse,
  Moon,
  Activity,
  BatteryMedium,
  Flag,
  Plus,
} from "lucide-react";
import {
  type View,
  type Day,
  type Status,
  plus,
  monday,
  dateText,
  today,
  sports,
  color,
  label,
  create,
  duration,
  dist,
  num,
  sum,
} from "./model";
import {
  ActivityTable,
  PlanList,
  Blank,
  Metric,
  Pager,
  axis,
  grid,
  tooltip,
} from "./components";

const vitals = [
  ["sleep", "Sleep", Moon, "#b39af8", ""],
  ["hrv", "Overnight HRV", Activity, "#c5ef66", " ms"],
  ["resting", "Resting HR", HeartPulse, "#ff9166", " bpm"],
  ["battery", "Body Battery", BatteryMedium, "#60c6ff", ""],
] as const;
function Recovery({ days }: { days: Day[] }) {
  const day = days.find((d) => d.day === today());
  const series = Array.from(
    { length: 14 },
    (_, i) => days.find((d) => d.day === plus(today(), i - 13)) ?? {},
  );
  return (
    <section>
      <div className="section-title">
        <h2>Recovery</h2>
        <span className="eyebrow">Today</span>
      </div>
      <div className="vitals">
        {vitals.map(([k, name, Icon, c, unit]) => (
          <div key={k}>
            <div className="flex items-center gap-2">
              <Icon size={15} color={c} />
              {name}
            </div>
            <div className="flex items-end justify-between gap-2 mt-2">
              <strong>
                {k === "sleep" ? duration(day?.sleep) : num(day?.[k], unit)}
              </strong>
              {series.some((d) => k in d) && (
                <div className="spark">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={series}>
                      <YAxis hide domain={["auto", "auto"]} />
                      <Line
                        isAnimationActive={false}
                        type="linear"
                        dataKey={k}
                        stroke={c}
                        strokeWidth={1.6}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      <small>
        {day
          ? "Garmin estimates · 14-day trends"
          : "No recovery readings for today."}
      </small>
    </section>
  );
}
export function Overview({
  activities,
  plans,
  days,
  go,
  edit,
  open,
  status,
}: View & { status: Status }) {
  const [week, setWeek] = useState(monday(today()));
  const end = plus(week, 6),
    weekdays = Array.from({ length: 7 }, (_, i) => plus(week, i));
  const rows = activities.filter((a) =>
    weekdays.includes(a.start.slice(0, 10)),
  );
  const upcoming = plans
    .filter((p) => p.kind === "workout" && p.day >= today())
    .slice(0, 4);
  const races = plans
    .filter((p) => p.kind === "race" && p.day >= today())
    .slice(0, 3);
  const groups = [...sports, "other"].filter(
    (k) => k !== "other" || rows.some((a) => !sports.includes(a.sport)),
  );
  const chart = weekdays.map((day) => {
    const a = rows.filter((s) => s.start.startsWith(day));
    return {
      day,
      ...Object.fromEntries(
        groups.map((k) => [
          k,
          sum(
            a
              .filter((s) =>
                k === "other" ? !sports.includes(s.sport) : s.sport === k,
              )
              .map((s) => s.duration),
          ),
        ]),
      ),
    };
  });
  const daily = activities.filter((a) => a.start.startsWith(today()));
  const planned = plans.filter(
    (p) => p.kind === "workout" && weekdays.includes(p.day),
  );
  const load = sum(rows.map((a) => a.garminLoad));
  return (
    <>
      <div className="pagehead">
        <div>
          <p className="eyebrow flex gap-2 items-center">
            <CalendarDays size={14} />
            {dateText(today(), {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
          <h1>Overview</h1>
        </div>
        <button className="primary" onClick={() => edit(create("workout"))}>
          <Plus />
          Plan workout
        </button>
      </div>
      {!status.configured && (
        <button className="notice" onClick={() => go("Settings")}>
          Connect Garmin in Settings to start syncing <ArrowRight />
        </button>
      )}
      <div className="split">
        <div className="min-w-0">
          <section className="weekly">
            <div className="section-title">
              <h2>Training week</h2>
              <Pager
                text={dateText(week) + " – " + dateText(end)}
                onMove={(n) => setWeek(plus(week, n * 7))}
                reset={
                  week !== monday(today())
                    ? () => setWeek(monday(today()))
                    : undefined
                }
              />
            </div>
            <div className="metrics">
              <Metric
                name="Training time"
                value={duration(sum(rows.map((a) => a.duration)))}
              />
              <Metric
                name="Distance"
                value={dist(sum(rows.map((a) => a.distance)))}
              />
              <Metric name="Sessions" value={rows.length || "—"} />
              <Metric
                name="Garmin load"
                value={num(load)}
                hint={
                  load != null
                    ? "Estimated · " +
                      rows.filter((a) => a.garminLoad != null).length +
                      "/" +
                      rows.length
                    : "No estimate"
                }
              />
            </div>
            <div className="chart weeklychart">
              {!rows.length ? (
                <div className="weekempty">
                  <Blank>
                    {status.running
                      ? "Syncing activity history…"
                      : "No recorded sessions this week."}
                  </Blank>
                  <div className="weeklabels">
                    {weekdays.map((d) => (
                      <span key={d}>{dateText(d, { weekday: "short" })}</span>
                    ))}
                  </div>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chart}
                    margin={{ top: 10, left: -8, right: 4, bottom: 3 }}
                  >
                    <CartesianGrid {...grid} />
                    <XAxis
                      dataKey="day"
                      {...axis}
                      tickFormatter={(d) => dateText(d, { weekday: "short" })}
                    />
                    <YAxis
                      {...axis}
                      width={54}
                      tickFormatter={(s) => duration(s)}
                    />
                    <Tooltip
                      {...tooltip}
                      labelFormatter={(d) => dateText(String(d))}
                      formatter={(v, k) => [
                        duration(Number(v)),
                        label(String(k)),
                      ]}
                    />
                    {groups.map((k) => (
                      <Bar
                        key={k}
                        dataKey={k}
                        stackId="t"
                        maxBarSize={44}
                        radius={4}
                        fill={color(k)}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="legend">
              {groups.map((k) => (
                <span key={k}>
                  <i style={{ background: color(k) }} />
                  {label(k)}
                </span>
              ))}
              {planned.length > 0 && (
                <span className="ml-auto">
                  {duration(sum(planned.map((p) => p.duration)))} planned
                </span>
              )}
            </div>
          </section>
          <section>
            <div className="section-title">
              <h2>Recent activities</h2>
              <button className="link" onClick={() => go("Activities")}>
                View all <ArrowRight />
              </button>
            </div>
            {activities.length ? (
              <ActivityTable rows={activities.slice(0, 5)} open={open} />
            ) : (
              <Blank>Synced sessions will appear here.</Blank>
            )}
          </section>
        </div>
        <aside>
          <Recovery days={days} />
          <section>
            <div className="section-title">
              <h2>Today</h2>
              <span>{duration(sum(daily.map((a) => a.duration)))}</span>
            </div>
            {daily.length ? (
              daily.map((a) => (
                <button
                  key={a.id}
                  onClick={() => open([a])}
                  className="listrow"
                >
                  <i style={{ background: color(a.sport) }} />
                  <b className="truncate flex-1">{a.name}</b>
                  {duration(a.duration)}
                </button>
              ))
            ) : (
              <p>No completed sessions today.</p>
            )}
          </section>
          <section>
            <div className="section-title">
              <h2>Upcoming workouts</h2>
              <button
                aria-label="Open training calendar"
                className="icon"
                onClick={() => go("Training")}
              >
                <ArrowRight />
              </button>
            </div>
            {upcoming.length ? (
              <PlanList list={upcoming} edit={edit} />
            ) : (
              <Blank action="Plan workout" run={() => edit(create("workout"))}>
                Your training calendar is clear.
              </Blank>
            )}
          </section>
          <section>
            <div className="section-title">
              <h2 className="flex items-center gap-2">
                <Flag size={16} />
                Race goals
              </h2>
              {races.length > 0 && (
                <button
                  className="icon"
                  aria-label="Add race"
                  onClick={() => edit(create("race"))}
                >
                  <Plus />
                </button>
              )}
            </div>
            {races.length ? (
              <PlanList list={races} edit={edit} />
            ) : (
              <Blank action="Add race" run={() => edit(create("race"))}>
                No upcoming races.
              </Blank>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
