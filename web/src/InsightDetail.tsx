import { Explain } from "./Explain";
import { useState } from "react";
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { axis, grid, tooltip } from "./components";
import { num, type Activity, type View } from "./model";
import type { Result, Question } from "./insight";

export type Sources = Pick<View, "open"> & {
  activities: Map<string, Activity>;
};
function value(n: number, unit = "") {
  const digits = Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 5 : 2;
  return num(n, unit ? " " + unit : "", digits);
}
function change(n: number, unit = "") {
  return (n > 0 ? "+" : "") + value(n, unit);
}
export function Difference({ q }: { q: Question | Result }) {
  if (q.effect == null || !q.interval) return null;
  return (
    <div className="difference">
      <strong>{change(q.effect, q.yUnit)}</strong>
      <span>
        {q.binary
          ? "Adjusted group difference"
          : `Adjusted · ${value(q.low!)} → ${value(q.high!, q.xUnit)}`}
      </span>
    </div>
  );
}

function RawPlot({ q }: { q: Result }) {
  const symptom = q.query.y.startsWith("symptom:");
  const checkIn = ["wellbeing", "fatigue"].includes(q.query.y);
  return (
    <figure className="pair-plot">
      <figcaption>
        {q.yName} · {q.yUnit}
      </figcaption>
      <ResponsiveContainer width="100%" height={218}>
        <ScatterChart margin={{ left: 0, right: 18, top: 12, bottom: 0 }}>
          <CartesianGrid {...grid} />
          <XAxis
            {...axis}
            dataKey="x"
            type="number"
            name={q.xName}
            domain={q.binary ? [-0.25, 1.25] : ["auto", "auto"]}
            ticks={q.binary ? [0, 1] : undefined}
            tickFormatter={(v) =>
              q.binary ? (v ? "With" : "Without") : value(v)
            }
          />
          <YAxis
            {...axis}
            dataKey="y"
            type="number"
            name={q.yName}
            domain={symptom ? [0, 10] : checkIn ? [1, 5] : ["auto", "auto"]}
            ticks={
              symptom
                ? [0, 2, 4, 6, 8, 10]
                : checkIn
                  ? [1, 2, 3, 4, 5]
                  : undefined
            }
            tickFormatter={(v) => value(v)}
            width={53}
          />
          <Tooltip
            {...tooltip}
            content={({ payload }) => {
              const row = payload?.[0]?.payload;
              return row ? (
                <div className="pair-tip">
                  {row.day}
                  <br />
                  {q.binary
                    ? row.x
                      ? "With"
                      : "Without"
                    : value(row.x, q.xUnit)}{" "}
                  · {value(row.y, q.yUnit)}
                </div>
              ) : null;
            }}
          />
          <Scatter
            data={q.rows}
            fill="var(--total)"
            fillOpacity={0.48}
            isAnimationActive={false}
          />
        </ScatterChart>
      </ResponsiveContainer>
      <div>
        {q.xName}
        {q.xUnit && " · " + q.xUnit}
      </div>
      <small>
        Each dot represents one observed date before adjustment. Identical
        values overlap.
      </small>
    </figure>
  );
}

function Observations({ q, source }: { q: Result; source: Sources }) {
  const [count, show] = useState(25);
  const controls = q.controls.filter(
    (k) => !k.toLowerCase().includes("calendar trend"),
  );
  return (
    <details>
      <summary>View {q.n} paired observations</summary>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th>{q.xName}</th>
              <th>Outcome date</th>
              <th>{q.yName}</th>
              {controls.map((c) => (
                <th key={c}>{c}</th>
              ))}
              <th>Linked activities</th>
            </tr>
          </thead>
          <tbody>
            {q.rows
              .slice(-count)
              .reverse()
              .map((r) => (
                <tr key={r.day}>
                  <td>{r.from}</td>
                  <td>
                    {q.binary
                      ? r.x
                        ? "With"
                        : "Without"
                      : value(r.x, q.xUnit)}
                  </td>
                  <td>{r.day}</td>
                  <td>{value(r.y, q.yUnit)}</td>
                  {controls.map((c) => (
                    <td key={c}>{num(r.cov[c], "", 2)}</td>
                  ))}
                  <td>
                    {!r.ids.length && "—"}
                    {r.ids.map((id) => {
                      const a = source.activities.get(id);
                      return a ? (
                        <button
                          className="link"
                          key={id}
                          onClick={() => source.open([a])}
                        >
                          {a.name} · {a.start.slice(0, 10)}
                        </button>
                      ) : (
                        <span key={id}>Activity unavailable</span>
                      );
                    })}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {q.n > count && (
        <button className="link" onClick={() => show(count + 25)}>
          Show older dates
        </button>
      )}
    </details>
  );
}

export function InsightDetail({ q, source }: { q: Result; source: Sources }) {
  const shown = q.status !== "insufficient";
  return (
    <div className="insight-detail">
      <Explain
        focus={{
          topic: "insight",
          start: q.start,
          end: q.end,
          query: q.query,
          automatic: !q.manual,
        }}
      />
      <div className="evidence-grid">
        <div>
          <h3>{shown ? "Comparison" : "Why this was withheld"}</h3>
          {!shown ? (
            <p>{q.reason}</p>
          ) : (
            <p>
              {q.xName} · {q.yName}
            </p>
          )}
          {q.cautions?.map((t) => (
            <p key={t}>{t}</p>
          ))}
          {q.match && (
            <p>
              <b>Matched efforts</b> · {q.match}
            </p>
          )}
        </div>
        {q.n >= 2 && <RawPlot q={q} />}
      </div>
      {q.n > 0 && <Observations q={q} source={source} />}
      <details>
        <summary>Statistics, method and limitations</summary>
        <p>
          <b>Coverage</b> · {q.n} of {q.eligible} eligible dates (
          {num(q.coverage * 100, "%", 1)}) across {q.weeks} weeks.
        </p>
        {q.groups && (
          <p>
            {q.groups[1]} dates with exposure and {q.groups[0]} without.
          </p>
        )}
        {Object.entries(q.removed).map(([k, n]) => (
          <p key={k}>
            {k} · {n}
          </p>
        ))}

        {shown && q.interval && (
          <p>
            Approximate{" "}
            {q.manual ? "95% interval" : "95% family-adjusted interval"} ·{" "}
            {value(q.interval[0])} to {value(q.interval[1], q.yUnit)}.
          </p>
        )}
        {q.halfCounts && (
          <p>
            Outcome dates · {q.halfCounts[0]} before {q.recentFrom} and{" "}
            {q.halfCounts[1]} from that date onward.
          </p>
        )}
        <p>
          Method {q.method} · {q.start} to {q.end} · {q.timing}
        </p>
        <p>
          <b>{q.xName}</b> · {q.definitions[0]}
        </p>
        <p>
          <b>{q.yName}</b> · {q.definitions[1]}
        </p>
        {q.query.tag && <p>Journal tag · {q.query.tag}</p>}
        <p>
          At least {q.minimum} paired dates across eight or more weeks and{" "}
          {q.requiredCoverage}% coverage are required. Eligible dates are
          counted after activity and benchmark filters, before missing values
          are removed.
        </p>
        <p>
          The linear model estimates{" "}
          {q.binary
            ? "a difference between groups"
            : "a difference from the 25th to the 75th percentile of the predictor"}
          . Approximate 95% intervals use the larger of leverage-adjusted and
          serial-dependence-adjusted errors over 14 calendar days.{" "}
          {q.manual
            ? "The interval does not correct for repeated manual searches."
            : "Bonferroni adjustment covers all " +
              q.family +
              " planned comparisons."}
        </p>
        {!!q.controls.length && (
          <p>Model adjustments · {q.controls.join(", ")}.</p>
        )}
        {!!q.omitted.length && (
          <p>Unavailable or constant · {q.omitted.join(", ")}.</p>
        )}
        {q.halves && shown && (
          <>
            <p>
              Earlier and later estimates ·{" "}
              {q.halves
                .map((v) => (v == null ? "Unavailable" : change(v, q.yUnit)))
                .join(" and ")}
              . Largest change after removing one date ·{" "}
              {value(q.impact!, q.yUnit)}.
            </p>
            <p>
              Absolute difference · {value(q.standardized!)} outcome standard
              deviations.
            </p>
          </>
        )}
        <ul>
          {q.limitations.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
