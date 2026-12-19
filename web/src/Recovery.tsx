import { useState } from "react";
import {
  ArrowRight,
  HeartPulse,
  Moon,
  Activity,
  BatteryMedium,
} from "lucide-react";
import {
  type View,
  type Day,
  dateText,
  plus,
  today,
  monday,
  duration,
  num,
} from "./model";
import { BackToOverview, Blank } from "./components";
import type { Point } from "./TrendChart";
import { Period, Trend } from "./Trends";

const vitals = [
  ["sleep", "Sleep", Moon, "#805acb", ""],
  ["resting", "Resting HR", HeartPulse, "#de5268", " bpm"],
  ["hrv", "Overnight HRV", Activity, "#2879e9", " ms"],
  ["battery", "Body Battery", BatteryMedium, "#089b78", ""],
] as const;
function average(days: Day[], key: (typeof vitals)[number][0]) {
  const values = days.map((d) => d[key]).filter((v): v is number => v != null);
  return values.length ? values.reduce((a, b) => a + b) / values.length : null;
}

export function Recovery({ days }: Pick<View, "days">) {
  const now = today();
  const day = days.find((d) => d.day === now);
  const start = plus(now, -14);
  const history = days.filter((d) => d.day < now && d.day >= start);
  const present = vitals.filter(
    ([k]) => day?.[k] != null || history.some((d) => d[k] != null),
  );
  return (
    <section className="panel recovery">
      <div className="section-title">
        <h2>Recovery</h2>
        <a className="link" href="#recovery">
          View trends <ArrowRight />
        </a>
      </div>
      {present.length ? (
        <>
          <div className="vitals">
            <div className="vital-labels">
              <span />
              <span>Today</span>
              <span title="Average of available readings over the previous 14 days">
                14-day avg
              </span>
            </div>
            {present.map(([k, name, Icon, c, unit]) => {
              const format = (v?: number | null) =>
                k === "sleep" ? duration(v) : num(v, unit);
              return (
                <div key={k}>
                  <div className="vital-name">
                    <span style={{ color: c, background: c + "12" }}>
                      <Icon size={18} />
                    </span>
                    {name}
                  </div>
                  <strong>{format(day?.[k])}</strong>
                  <span>{format(average(history, k))}</span>
                </div>
              );
            })}
          </div>
          {!vitals.some(([k]) => day?.[k] != null) && (
            <small>No recovery readings for today yet.</small>
          )}
        </>
      ) : (
        <Blank>No recent recovery readings.</Blank>
      )}
    </section>
  );
}

export function RecoveryHistory({ days }: Pick<View, "days">) {
  const [weeks, setWeeks] = useState("daily");
  const daily = weeks === "daily";
  const count = daily ? 14 : Number(weeks);
  const start = daily
    ? plus(today(), -13)
    : plus(monday(today()), -7 * (count - 1));
  const visibleDays = days.filter((d) => d.day >= start && d.day <= today());
  const buckets = new Map<string, Day[]>();
  for (const day of visibleDays) {
    const week = daily ? day.day : monday(day.day);
    if (!buckets.has(week)) buckets.set(week, []);
    buckets.get(week)!.push(day);
  }
  const data = Array.from({ length: count }, (_, i) => {
    const day = plus(start, daily ? i : i * 7);
    const group = buckets.get(day) ?? [];
    const point: Point = { day };
    for (const [k] of vitals) point[k] = average(group, k);
    return point;
  });
  return (
    <>
      <BackToOverview />
      <div className="pagehead">
        <h1>Recovery</h1>
        <Period daily weeks={weeks} change={setWeeks} />
      </div>
      <div className="panel">
        <Trend
          daily={daily}
          title={daily ? "Daily readings" : "Weekly averages"}
          keys={vitals.map(([key]) => key)}
          data={data}
          lineColor="#2979eb"
        />
        {!daily && (
          <small>
            Weeks start on Monday. Averages include only days with readings.
          </small>
        )}
        <details>
          <summary>Daily health records</summary>
          {visibleDays.length ? (
            <div className="tablewrap daily-records">
              <table>
                <thead>
                  <tr>
                    {[
                      "Date",
                      "Sleep",
                      "HRV",
                      "RHR",
                      "Stress",
                      "Battery",
                      "Steps",
                      "SpO₂",
                      "Sleep score",
                      "Hydration",
                      "Weight",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleDays.map((d) => (
                    <tr key={d.day}>
                      <td>
                        {dateText(d.day, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>
                      <td>{duration(d.sleep)}</td>
                      <td>{num(d.hrv, " ms")}</td>
                      <td>{num(d.resting, " bpm")}</td>
                      <td>{num(d.stress)}</td>
                      <td>{num(d.battery)}</td>
                      <td>{num(d.steps)}</td>
                      <td>{num(d.spo2, "%")}</td>
                      <td>{num(d.score)}</td>
                      <td>{num(d.hydration, " ml")}</td>
                      <td>{num(d.weight, " kg", 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Blank>No health records in this period.</Blank>
          )}
        </details>
      </div>
    </>
  );
}
