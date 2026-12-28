import { useEffect, useState, lazy } from "react";
import {
  api,
  type View,
  color,
  num,
  duration,
  sum,
  type Activity,
} from "./model";
import { Blank } from "./components";

import type { Point } from "./TrendChart";
export const Trend = lazy(() => import("./TrendChart"));
export function Period({
  weeks,
  change,
  daily,
}: {
  weeks: string;
  change: (n: string) => void;
  daily?: boolean;
}) {
  return (
    <select
      aria-label="Period"
      value={weeks}
      onChange={(e) => change(e.target.value)}
    >
      {daily && <option value="daily">14 days</option>}
      {[4, 12, 26, 52, 104].map((n) => (
        <option key={n} value={n}>
          {n} weeks
        </option>
      ))}
    </select>
  );
}

export function WeeklyTrends({
  sport,
  weeks,
  rows,
  activities,
  profile,
  go,
}: View & { sport: string; weeks: string; rows: Activity[] }) {
  const [data, setData] = useState<Point[]>(),
    [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    setError("");
    setData(undefined);
    api<Point[]>("trends?sport=" + sport + "&weeks=" + weeks)
      .then((d) => {
        if (!stale) setData(d);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [sport, weeks, activities]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>Loading weekly trends…</p>;

  const zones = Array.from(
    { length: 6 },
    (_, i) => sum(rows.map((a) => a.zones?.[i])) ?? 0,
  );
  const total = zones.reduce((s, n) => s + n, 0);
  const swimming = sport === "swimming";
  const keys =
    sport === "strength"
      ? rows.some((a) => a.needsSets)
        ? ["duration", "sets", "reps", "volume", "hr"]
        : ["sets", "reps", "volume", "duration", "hr"]
      : sport === "cycling"
        ? ["distance", "power", "kph", "duration", "hr", "vo2"]
        : swimming
          ? [
              "distance",
              "swimPace",
              "activeTime",
              "restTime",
              "elapsedTime",
              "duration",
              "swimSpeed",
              "hr",
            ]
          : ["distance", "pace", "duration", "hr", "vo2"];
  return (
    <>
      <Trend
        title="Weekly trends"
        data={swimming ? data.map((d) => ({ ...d, swimPace: d.pace })) : data}
        keys={[
          ...keys,
          ...(rows.length ? ["count"] : []),
          "garminLoad",
          "load",
        ]}
        lineColor={color(sport)}
      />
      <small>
        Weeks start on Monday and include the current week so far. These totals
        and averages reflect the mix of workouts. Use Compare efforts for
        matched trends.
      </small>
      {sport === "strength" && rows.some((a) => a.needsSets) && (
        <small>
          Workouts without logged sets count towards time and frequency. Weekly
          set, rep and volume totals cover recorded work only.
        </small>
      )}
      {sport === "strength" && (
        <small>
          Volume counts external weight × reps for sessions with complete loads.
          Warm-ups and bodyweight sets add no external weight.
        </small>
      )}
      <details>
        <summary>Heart rate zones</summary>
        {!profile.zones.length ? (
          <Blank action="Configure zones" run={() => go("Settings")}>
            Set five zone floors to calculate load.
          </Blank>
        ) : !total ? (
          <Blank>No usable heart rate samples for this period.</Blank>
        ) : (
          <>
            {zones.map((v, i) => (
              <div className="zone" key={i}>
                <span>{i ? "Z" + i : "Below"}</span>
                <div>
                  <div
                    style={{
                      width: (v / total) * 100 + "%",
                      background: color(sport),
                    }}
                  />
                </div>
                <b>{duration(v)}</b>
                <span>{num((v / total) * 100, "%")}</span>
              </div>
            ))}
            <small>
              {duration(total)} of recorded HR ·{" "}
              {rows.filter((a) => a.zones).length} of {rows.length} sessions
            </small>
          </>
        )}
      </details>
      <details>
        <summary>Methods and limitations</summary>
        <p>
          Weeks start Monday. Time and distance sum available sessions. Swimming
          pace uses total active time per 100 m, from FIT lengths or Garmin
          moving time. Running pace uses timer time per km. Both include only
          sessions with valid distance and time. Swim rests include timer stops.
          Weekly HR and power use duration-weighted averages. VO₂ max uses
          available daily means. Garmin estimates may be missing.
        </p>
        <p>
          HR zone load is calculated from heart rate zones (Edwards-style). Each
          active minute in a configured zone earns its zone number in arbitrary
          units. Samples below Z1, timer pauses and gaps over 10 seconds
          contribute nothing. Missing HR lowers coverage. Heart rate can lag
          short intervals and is a poor measure of strength work. Garmin load is
          a Garmin estimate on a separate scale. Neither predicts readiness or
          injury.
        </p>
      </details>
    </>
  );
}
