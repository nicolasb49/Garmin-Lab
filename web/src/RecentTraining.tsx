import { ChevronRight } from "lucide-react";
import { color, dateText, num, plus, stamp, type View } from "./model";
import { useLocalData } from "./useRecovery";
import "./recentTraining.css";

const names = {
  running: "Running",
  cycling: "Cycling",
  swimming: "Swimming",
  lower: "Lower body",
  upper: "Upper body",
};
type Measure = keyof typeof names;
type Week = {
  start: string;
  total: number;
  complete: boolean;
  sessions: { id: string; value: number; complete: boolean }[];
};
type Recent = {
  start: string;
  end: string;
  rows: {
    key: Measure;
    current: Week;
    history: Week[];
    usual: { low: number; median: number; high: number } | null;
    state: "below" | "within" | "above" | null;
  }[];
  otherSets: number;
  latestRun: {
    distance: number;
    longest: number | null;
    percent: number | null;
  } | null;
};

function amount(key: Measure, value: number) {
  if (key === "lower" || key === "upper")
    return num(value, Math.round(value) === 1 ? " set" : " sets");
  if (key === "swimming") return num(value, " m");
  return num(value / 1000, " km", 1);
}

const states = {
  below: "Less than usual",
  within: "As usual",
  above: "More than usual",
};
// The unit follows once, as in "24–32 sets".
const range = (key: Measure, low: number, high: number) =>
  amount(key, low).split(" ")[0] + "–" + amount(key, high);

const measureSport: Record<Measure, string> = {
  running: "running",
  cycling: "cycling",
  swimming: "swimming",
  lower: "strength",
  upper: "strength",
};

// Each measure has its own scale, up to its largest week shown.
function UsualBar({
  current,
  usual,
  history,
  ink,
}: Pick<Recent["rows"][number], "usual" | "history"> & {
  current: number;
  ink: string;
}) {
  const max =
    Math.max(current, usual?.high ?? 0, ...history.map((w) => w.total)) || 1;
  const at = (v: number) => (100 * v) / max + "%";
  return (
    <span className="usual-bar" aria-hidden="true">
      {usual && (
        <i
          className="usual"
          style={{ left: at(usual.low), width: at(usual.high - usual.low) }}
        />
      )}
      <i className="value" style={{ width: at(current), background: ink }} />
    </span>
  );
}

function RunLine({ run }: { run: NonNullable<Recent["latestRun"]> }) {
  const { distance, longest, percent } = run;
  return (
    <small>
      Latest run {amount("running", distance)}
      {percent != null &&
        ` (${percent < 0.1 ? "<0.1%" : num(percent, "%", 1)} longer)`}{" "}
      ·{" "}
      {longest == null
        ? "First run in 30 days"
        : "Longest in the 30 days before " + amount("running", longest)}
    </small>
  );
}

export function RecentTraining({
  version,
  view,
}: {
  version: unknown;
  view: View;
}) {
  const { data, error } = useLocalData<Recent>("recent-training", version);
  if (error) return <p role="alert">Last 7 days · {error}</p>;
  if (!data || (!data.rows.length && !data.otherSets)) return null;
  const { start, end, rows, latestRun, otherSets } = data;
  const activities = new Map(view.activities.map((a) => [a.id, a]));
  return (
    <section className="panel recent-training">
      <h2>Last 7 days</h2>
      <p>
        {dateText(start)} – {dateText(end)} · The grey band is your usual week,
        the middle half of the eight before
      </p>
      {rows.map(({ key, current, history, usual, state }) => {
        const format = (n: number) => amount(key, n);
        return (
          <details key={key}>
            <summary>
              <span>
                {names[key]}
                {(key === "lower" || key === "upper") && (
                  <small>Working sets</small>
                )}
              </span>
              <UsualBar
                current={current.total}
                usual={usual}
                history={history}
                ink={color(measureSport[key])}
              />
              <strong>
                {!current.complete && "At least "}
                {format(current.total)}
              </strong>
              <span>
                {state ? (
                  <b>{states[state]}</b>
                ) : (
                  !current.complete && <b>Incomplete</b>
                )}{" "}
                {usual
                  ? `· usually ${range(key, usual.low, usual.high)}`
                  : `Too early to compare, ${history.length} of 4 complete weeks`}
              </span>
              <ChevronRight size={16} />
              {key === "running" && latestRun && <RunLine run={latestRun} />}
            </summary>
            {[current, ...history].map((week) => (
              <div key={week.start}>
                <b>
                  {dateText(week.start)} – {dateText(plus(week.start, 6))} ·{" "}
                  {!week.complete && "At least "}
                  {format(week.total)}
                </b>
                {week.sessions.map(({ id, value, complete }) => {
                  const activity = activities.get(id);
                  return (
                    activity && (
                      <button
                        className="link"
                        key={id}
                        onClick={() => view.open([activity])}
                      >
                        {stamp(activity.start)} · {activity.name} ·{" "}
                        {complete
                          ? format(value)
                          : value
                            ? "At least " + format(value)
                            : "Missing data"}
                      </button>
                    )
                  );
                })}
              </div>
            ))}
          </details>
        );
      })}
      {otherSets > 0 && (
        <p>
          {otherSets}{" "}
          {otherSets === 1
            ? "set of another exercise is"
            : "sets of other exercises are"}{" "}
          not included.
        </p>
      )}
    </section>
  );
}
