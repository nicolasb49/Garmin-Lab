import { Explain } from "./Explain";
import { useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { axis, grid, tooltip } from "./components";
import { clock, color, dateText, num, type Activity, type View } from "./model";
import { ftpTimeline, type FtpPoint } from "./ftp";
import type { Progress } from "./progress";

const fullDate = (day: string) => dateText(day, { dateStyle: "medium" });
const iso = (x: number) => new Date(x).toISOString();
const watts = (v?: number | null) => num(v, " W");

function EstimateChart({
  points,
  open,
}: {
  points: FtpPoint[];
  open: View["open"];
}) {
  const start = points[0].x,
    end = points.at(-1)!.x;
  const showYear = iso(start).slice(0, 4) !== iso(end).slice(0, 4);
  return (
    <div className="ftp-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={points}
          margin={{ top: 12, right: 28, bottom: 0, left: 0 }}
          onClick={(state) => {
            const source = points.find(
              (p) => p.x === Number(state.activeLabel),
            )?.source;
            if (source) open([source]);
          }}
        >
          <CartesianGrid {...grid} />
          <XAxis
            {...axis}
            type="number"
            dataKey="x"
            domain={[start, end]}
            ticks={points.filter((p) => p.source).map((p) => p.x)}
            interval="preserveStartEnd"
            minTickGap={18}
            tickFormatter={(x) =>
              dateText(iso(x), {
                day: "numeric",
                month: "short",
                year: showYear ? "2-digit" : undefined,
              })
            }
          />
          <YAxis
            {...axis}
            width={55}
            allowDecimals={false}
            domain={["dataMin - 5", "dataMax + 5"]}
            tickFormatter={watts}
          />
          <Tooltip
            {...tooltip}
            content={({ active, payload }) => {
              const p = payload?.[0]?.payload as FtpPoint | undefined;
              return active && p?.source ? (
                <div className="effort-tooltip">
                  <small>{fullDate(iso(p.x))}</small>
                  <b>{watts(p.watts)} · estimated FTP</b>
                  <small>
                    Best 20 min · {num(p.source.power20, " W", 1)} on{" "}
                    {fullDate(p.source.start)}
                  </small>
                </div>
              ) : null;
            }}
          />
          <Line
            type="stepAfter"
            dataKey="watts"
            name="Estimated FTP"
            stroke={color("cycling")}
            strokeWidth={2.5}
            dot={{
              fill: color("cycling"),
              stroke: "var(--surface)",
              strokeWidth: 1.5,
              r: 4,
            }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ThresholdPower({ view, data }: { view: View; data: Progress }) {
  const [all, setAll] = useState(false);
  const { profile, activities, open } = view;
  const { windowDays, ftpEstimate, ftpSourceId } = profile.cyclingFtp;
  const source = activities.find((a) => a.id === ftpSourceId);
  const from = all ? "" : data.previous.from,
    to = data.current.to;
  const { efforts, points, unpowered, total } = ftpTimeline(
    activities,
    windowDays,
    from,
    to,
  );
  const manual = Object.entries(profile.ftpHistory)
    .filter(([day]) => day >= from && day <= to)
    .sort();
  const before =
    activities.some(
      (a) => a.start < data.previous.from && a.sport === "cycling",
    ) ||
    Object.keys(profile.ftpHistory).some((day) => day < data.previous.from);
  return (
    <section className="panel threshold-power">
      <div className="section-title">
        <h2>Estimated FTP</h2>
        <Explain
          focus={{
            topic: "ftp",
            sport: "cycling",
            start: from || efforts[0]?.start.slice(0, 10) || data.previous.from,
            end: to,
          }}
        />
        <a className="link" href="#timeline/cycling">
          Open timeline <ArrowRight />
        </a>
        {before && (
          <button className="link" onClick={() => setAll(!all)}>
            {all ? "Use selected period" : "Show full history"}
          </button>
        )}
      </div>
      <div className="volume-summary">
        <strong>{watts(ftpEstimate)}</strong>
        <span>Estimated · 95% of {windowDays}-day best</span>
        {source && (
          <button className="link" onClick={() => open([source])}>
            {num(source.power20, " W", 1)} for 20 min · {fullDate(source.start)}{" "}
            <ArrowUpRight />
          </button>
        )}
      </div>
      {source ? (
        <small>
          Based on recorded rides. An easy 20 minutes understates threshold.
        </small>
      ) : (
        <p>No complete 20-minute power effort in the last {windowDays} days.</p>
      )}
      {points.length >= 2 && <EstimateChart points={points} open={open} />}
      {points.length > 0 ? (
        <p>
          {points.length > 1 && (
            <b>
              {watts(points[0].watts)} → {watts(points.at(-1)?.watts)} ·{" "}
            </b>
          )}
          {efforts.length} of {total} {total === 1 ? "ride" : "rides"} qualified
          · {fullDate(efforts[0].start)}
          {points.length > 1
            ? " – " +
              fullDate(efforts.at(-1)!.start) +
              ". Select a point to open the ride behind the estimate."
            : ". A second riding day is needed for a trend."}
        </p>
      ) : (
        <p>No qualifying 20-minute efforts in this period.</p>
      )}
      <p>
        Each estimate uses 95% of the best continuous 20-minute power over{" "}
        {windowDays} days including that ride. It can be low without an all-out
        effort or fall when a peak leaves the window.
      </p>
      {unpowered > 0 && (
        <div className="ftp-reference">
          <div>
            <b>
              {unpowered} {unpowered === 1 ? "ride" : "rides"} without power
              data
            </b>
            <small>
              Time, distance and heart rate still count where recorded. These
              rides have no effect on FTP.
            </small>
          </div>
          <a className="link" href="#activities/cycling">
            View rides <ArrowRight />
          </a>
        </div>
      )}
      <div className="ftp-reference">
        <div>
          <b>Power / FTP reference</b>
          <small>
            {profile.ftp
              ? watts(profile.ftp) + " · manual override for all rides"
              : "Automatic · estimate on each ride date"}
          </small>
        </div>
        <a className="link" href="#settings">
          Settings <ArrowRight />
        </a>
      </div>
      {(efforts.length > 0 || manual.length > 0) && (
        <details>
          <summary>Source rides and manual entries</summary>
          <small>
            20-minute efforts include recorded zeros. Pauses, missing power and
            gaps over 10 seconds break an effort. Speed and heart rate never
            substitute for power measurements.
          </small>
          {[...efforts].reverse().map((ride) => (
            <button
              className="ftp-evidence"
              key={ride.id}
              onClick={() => open([ride])}
            >
              <span>
                {fullDate(ride.start)} · {ride.start.slice(11, 16)}
                <small>
                  20 min at {clock(ride.power20Offset)} ·{" "}
                  {num(ride.power20, " W", 1)}
                </small>
              </span>
              <b>{watts(ride.ftpEstimate)}</b>
              <ArrowUpRight size={16} />
            </button>
          ))}
          {manual.length > 0 && (
            <dl>
              {manual.map(([day, w]) => (
                <div key={day}>
                  <dt>Manual · {fullDate(day)}</dt>
                  <dd>{watts(w)}</dd>
                </div>
              ))}
            </dl>
          )}
        </details>
      )}
    </section>
  );
}
