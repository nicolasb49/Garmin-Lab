import { AskLink } from "./Navigation";
import { useMemo, useState, type FormEvent } from "react";
import { ChevronDown, ArrowRight } from "lucide-react";
import {
  api,
  plus,
  today,
  sports,
  sportName,
  dateText,
  type View,
} from "./model";
import { FeedbackRow } from "./FeedbackRow";
import { UsefulnessReview } from "./Usefulness";
import { TrackingOptions } from "./TrackingOptions";
import { useLocalData } from "./useRecovery";
import {
  initialQuery,
  type Observation,
  groupedQuestions,
  observationChange,
  observationValue,
  evidence,
  minLag,
  normalize,
  outcomes,
  outdoor,
  type Query,
  type Question,
  type Overview,
  type Result,
} from "./insight";
import { Difference, InsightDetail, type Sources } from "./InsightDetail";
import { defaultWeeks } from "./progress";
import "./insights.css";

type Context = { data: Overview; range: string; source: Sources };
type Investigate = { explore: (q: Query) => void };

function Loaded({
  q,
  data,
  range,
  source,
  explore,
  refresh,
}: Context & Investigate & { q: Question; refresh: () => void }) {
  const [failed, fail] = useState("");
  async function hide() {
    try {
      await api("usefulness/hidden", "PUT", { key: q.key, hidden: true });
      refresh();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  const { data: result, error } = useLocalData<Result>(
    `insights/questions/${q.index}?${range}&revision=${data.revision}`,
  );
  return (
    <>
      {result ? (
        <InsightDetail q={result} source={source} />
      ) : (
        <p role="status">{error || "Loading observations…"}</p>
      )}
      {q.decision && (
        <p>
          <b>Could help decide</b> · {q.decision}
        </p>
      )}
      <div className="question-actions">
        <button className="link" onClick={() => explore(q.query)}>
          Explore this question <ArrowRight />
        </button>
        {q.key && (
          <button className="link" onClick={hide}>
            Stop showing this
          </button>
        )}
      </div>
      {failed && <p role="alert">{failed}</p>}
      {q.key && q.status !== "insufficient" && (
        <FeedbackRow source="insight" keyName={q.key} title={q.title} />
      )}
    </>
  );
}

function Heading({ q }: { q: Question | Result }) {
  return (
    <div className="insight-intro">
      <div>
        {q.manual && (
          <span className={"evidence " + q.status}>{evidence[q.status]}</span>
        )}
        <span className="evidence-meta">
          {q.topicLabel} · {q.timing}
        </span>
        <h3>{q.title}</h3>
      </div>
      {q.status !== "insufficient" && <Difference q={q} />}
    </div>
  );
}

function observation(row: Observation) {
  const format = (v: number) => observationValue(row, v);
  return (
    <details key={row.key} className="observation">
      <summary>
        <span>
          {row.key === "minutes" ? "Time per training day" : row.name}
          {row.match && <small>{row.match}</small>}
        </span>
        <span>{format(row.previous)}</span>
        <span>{format(row.current)}</span>
        <span>{observationChange(row)}</span>
      </summary>
      <p>
        {row.source}.{" "}
        {["sleep", "hrv", "resting"].includes(row.key)
          ? `Mean over matched weekdays, at least ${row.window} pairs.`
          : `Median on recorded days, at least ${row.window} per window.`}
        {row.match && " First matching session per date."}
      </p>
      <p>
        Earlier · {row.before} days · middle 50%{" "}
        {row.earlierRange.map(format).join(" – ")}
        <br />
        Recent · {row.after} days · middle 50%{" "}
        {row.recentRange.map(format).join(" – ")}
      </p>
    </details>
  );
}

function Observations({ data }: { data: Overview }) {
  const rows = data.observations;
  const dates = (first: string, last: string) =>
    dateText(first, {
      day: "numeric",
      month: "short",
      year: first.slice(0, 4) !== last.slice(0, 4) ? "numeric" : undefined,
    }) +
    " – " +
    dateText(last, { dateStyle: "medium" });
  return (
    <section className="panel recorded-observations">
      <div className="section-title">
        <h2>Observations</h2>
        <span className="insight-windows">
          <span>Earlier · {dates(data.start, plus(data.recentFrom, -1))}</span>
          <span>Recent · {dates(data.recentFrom, data.end)}</span>
        </span>
      </div>
      {rows.length ? (
        <>
          <div className="observation-head">
            <span>Measure</span>
            <span>Earlier</span>
            <span>Recent</span>
            <span>Change</span>
          </div>
          {rows.slice(0, 4).map(observation)}
          {rows.length > 4 && (
            <details>
              <summary>More observations · {rows.length - 4}</summary>
              {rows.slice(4).map(observation)}
            </details>
          )}
        </>
      ) : (
        <p>
          {data.recordedDays
            ? `Data on ${data.recordedDays} ${data.recordedDays === 1 ? "day" : "days"}. No measure has enough comparable readings in both windows.`
            : "No records in this period. Choose another end date or a longer period."}
        </p>
      )}
    </section>
  );
}

function Findings(props: Context & Investigate & { refresh: () => void }) {
  const { data } = props;
  const [opened, show] = useState<number>();
  const { emerging, supported, withheld } = groupedQuestions(data);
  function card(q: Question) {
    const active = opened === q.index;
    return (
      <article className="checked-question" key={q.index}>
        <button
          className="question-toggle"
          aria-expanded={active}
          onClick={() => show(active ? undefined : q.index)}
        >
          {q.status === "insufficient" ? (
            <div>
              <b>
                {q.xName} and {q.yName}
              </b>
              <p>
                {q.timing} · {q.n} paired dates
              </p>
            </div>
          ) : (
            <Heading q={q} />
          )}
          <ChevronDown size={18} />
        </button>
        {active && <Loaded {...props} q={q} />}
      </article>
    );
  }
  function section(
    title: string,
    items: Question[],
    note: string,
    empty: string,
  ) {
    return (
      <section className="panel associations">
        <h2>{title}</h2>
        <p>{items.length ? note : empty}</p>
        {items.slice(0, 3).map(card)}
        {items.length > 3 && (
          <details>
            <summary>
              More {title.toLowerCase()} · {items.length - 3}
            </summary>
            {items.slice(3).map(card)}
          </details>
        )}
      </section>
    );
  }
  return (
    <div className="insight-stack">
      <Observations data={data} />
      {section(
        "Emerging patterns",
        emerging,
        "Tentative associations. Chance, gaps or unmeasured factors may explain them.",
        "No tentative patterns to report in this period.",
      )}
      {section(
        "Supported associations",
        supported,
        "Consistent across both windows after correction for multiple comparisons.",
        "No relationship met the full evidence requirements in this period.",
      )}
      <details className="panel question-list">
        <summary>Evidence checks · {data.questions.length} questions</summary>
        <p>
          Each comparison needs at least {data.settings.minimum} paired dates
          across eight weeks and {data.settings.coverage}% coverage. Both
          windows must agree in direction. Automatic intervals account for all
          planned questions, including those with missing data.
        </p>
        <p>
          Support also requires 40 dates across 12 weeks, 75% coverage, at least
          a quarter of dates in each window, all planned adjustments and no
          single date changing the estimate by more than 25%. Manual searches
          always remain exploratory.
        </p>
        {withheld.length > 0 && (
          <>
            <h3>Insufficient evidence · {withheld.length}</h3>
            {withheld.map(card)}
          </>
        )}
      </details>
    </div>
  );
}

function Explore({
  source,
  range,
  data,
  input,
  update,
}: Context & { input: Query; update: (q: Query) => void }) {
  const q = normalize(data, input);
  const x = data.predictors[q.x],
    y = data.outcomes[q.y];
  const [result, set] = useState<Result>(),
    [error, fail] = useState(""),
    [busy, start] = useState(false);
  function edit(changes: Partial<Query>) {
    update(normalize(data, { ...q, ...changes }));
    set(undefined);
    fail("");
  }
  const filters = Array.from(new Set([...data.sports, ...sports]));
  const requiredSport = ["mix", "distance"].includes(q.x);
  async function submit(e: FormEvent) {
    e.preventDefault();
    start(true);
    fail("");
    set(undefined);
    try {
      const answer = await api<Result>("insights/explore?" + range, "POST", q);
      if (answer.revision === data.revision) set(answer);
      else fail("The log changed. Refresh Insights to use the latest data.");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      start(false);
    }
  }
  return (
    <div className="insight-stack">
      <section className="panel">
        <form className="form" onSubmit={submit}>
          <div>
            <h2>Explore a relationship</h2>
            <p>
              Choose one predictor and one outcome. Custom results stay
              exploratory because repeated searches can find chance patterns.
            </p>
          </div>
          <fieldset disabled={busy} className="formgrid">
            <label>
              Predictor
              <select
                value={q.x}
                onChange={(e) =>
                  edit({
                    x: e.target.value,
                    lag: 0,
                    window: "",
                    sport: "",
                    partner: "",
                  })
                }
              >
                {Object.entries(data.predictors).map(([k, m]) => (
                  <option key={k} value={k}>
                    {k.startsWith("exercise:") ? "Exercise · " : ""}
                    {m.name}
                  </option>
                ))}
              </select>
              <span>{x.source}</span>
            </label>
            <label>
              Outcome
              <select
                value={q.y}
                onChange={(e) =>
                  edit({
                    y: e.target.value,
                    condition: "",
                    tag: "",
                    temperature: false,
                  })
                }
              >
                {outcomes(data, q.x).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.name}
                  </option>
                ))}
              </select>
              <span>{y.source}</span>
            </label>
            {x.window ? (
              <label>
                Time before activity
                <select
                  value={q.window}
                  onChange={(e) => edit({ window: e.target.value })}
                >
                  <option value="0-24">Up to 24 hours</option>
                  <option value="24-48">Over 24 to 48 hours</option>
                </select>
              </label>
            ) : (
              <label>
                Outcome timing
                <select
                  value={q.lag}
                  onChange={(e) => edit({ lag: Number(e.target.value) })}
                >
                  {[0, 1, 2, 3, 4, 5, 6, 7].slice(minLag(q, data)).map((n) => (
                    <option key={n} value={n}>
                      {n === 0
                        ? "Same day"
                        : n === 1
                          ? "Next day"
                          : n + " days later"}
                    </option>
                  ))}
                </select>
                {x.earlier && (
                  <span>Only earlier dates can be used for this measure.</span>
                )}
              </label>
            )}
            {x.scope && (
              <label>
                Training sport
                <select
                  value={q.sport}
                  onChange={(e) => edit({ sport: e.target.value })}
                >
                  {!requiredSport && <option value="">All sports</option>}
                  {filters.map((s) => (
                    <option key={s} value={s}>
                      {sportName(s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {q.x === "mix" && (
              <label>
                Additional sport
                <select
                  value={q.partner}
                  onChange={(e) => edit({ partner: e.target.value })}
                >
                  {filters
                    .filter((s) => s !== q.sport)
                    .map((s) => (
                      <option key={s} value={s}>
                        {sportName(s)}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {y.sport && (
              <label>
                Comparable {sportName(y.sport).toLowerCase()} efforts
                <select
                  value={q.condition}
                  onChange={(e) => edit({ condition: e.target.value })}
                >
                  <option value="">Most frequent matching conditions</option>
                  {data.matches[q.y]?.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                {!data.matches[q.y]?.length && (
                  <span>No qualifying efforts in this period.</span>
                )}
              </label>
            )}
            {y.sport && !!data.tags.length && (
              <label>
                Activity journal tag
                <select
                  value={q.tag}
                  onChange={(e) => edit({ tag: e.target.value })}
                >
                  <option value="">All tags</option>
                  {data.tags.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            )}
            {outdoor(q.y) && (
              <label className="temperature">
                <input
                  type="checkbox"
                  checked={q.temperature}
                  onChange={(e) => edit({ temperature: e.target.checked })}
                />
                Match a 10 °C temperature band
              </label>
            )}
          </fieldset>
          <div>
            <button className="primary" disabled={busy}>
              {busy ? "Comparing…" : "Compare observations"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      </section>
      {result && (
        <section aria-live="polite" className="panel investigation">
          <Heading q={result} />
          <InsightDetail q={result} source={source} />
        </section>
      )}
    </div>
  );
}

function Preferences({
  data,
  refresh,
}: {
  data: Overview;
  refresh: () => void;
}) {
  const [settings, edit] = useState(data.settings),
    [dialog, show] = useState(false),
    [busy, start] = useState(false),
    [error, fail] = useState("");
  async function save(e: FormEvent) {
    e.preventDefault();
    start(true);
    try {
      await api("insights/settings", "PUT", {
        minimum: settings.minimum,
        coverage: settings.coverage,
      });
      refresh();
    } catch (e) {
      fail((e as Error).message);
      start(false);
    }
  }
  return (
    <section className="panel">
      <form className="form" onSubmit={save}>
        <div>
          <h2>Evidence requirements</h2>
          <p>
            Set the minimum for paired dates and coverage. Checks on
            uncertainty, time trends and individual dates always apply.
          </p>
        </div>
        <div className="formgrid">
          <label>
            Minimum paired dates
            <input
              type="number"
              min={16}
              max={120}
              required
              value={settings.minimum || ""}
              onChange={(e) =>
                edit({ ...settings, minimum: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Minimum coverage (%)
            <input
              type="number"
              min={50}
              max={100}
              required
              value={settings.coverage || ""}
              onChange={(e) =>
                edit({ ...settings, coverage: Number(e.target.value) })
              }
            />
          </label>
        </div>
        <div>
          <h3>Season focus & training priorities</h3>
          <p>
            Among findings with similar evidence, your first goals come first.
          </p>
        </div>
        {data.goals.map((goal, i) => (
          <div className="priority-mapping" key={i}>
            <span className="season-goal">
              {i + 1}. {goal}
            </span>
            <small>{data.topics[settings.focus[goal]]}</small>
          </div>
        ))}
        <div className="actions">
          <button className="primary" disabled={busy}>
            Save evidence requirements
          </button>
          <button type="button" className="link" onClick={() => show(true)}>
            Edit goals and analysis areas
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
      {dialog && <TrackingOptions close={() => show(false)} saved={refresh} />}
    </section>
  );
}

const tabs = [
  ["", "Findings"],
  ["explore", "Explore"],
  ["settings", "Evidence & goals"],
  ["usefulness", "Usefulness"],
];
export default function Insights({
  tab,
  activities,
  inspecting,
  open,
  go,
}: Pick<View, "activities" | "open" | "go"> & {
  tab?: string;
  inspecting: boolean;
}) {
  const yesterday = plus(today(), -1);
  const [weeks, period] = useState(defaultWeeks),
    [through, end] = useState(""),
    [version, reload] = useState(0),
    [input, update] = useState<Query>();
  const selected = tabs.some(([id]) => id === tab) ? tab : "";
  const range = "weeks=" + weeks + "&end=" + (through || yesterday);
  const stamp = useMemo(
    () => ({ version, activities, inspecting }),
    [activities, version, inspecting],
  );
  const { data, error } = useLocalData<Overview>("insights?" + range, stamp);
  const source = useMemo(
    () => ({ activities: new Map(activities.map((a) => [a.id, a])), open }),
    [activities, open],
  );
  function explore(q: Query) {
    update(q);
    go("insights/explore");
  }
  const context = data && { data, range, source };
  function refresh() {
    reload((v) => v + 1);
    go("insights");
  }
  return (
    <div className="insights">
      <div className="pagehead">
        <div>
          <h1>Insights</h1>
          <p>Associations in your log cannot establish cause and effect.</p>
        </div>
        {selected !== "usefulness" && (
          <div className="review-range">
            {data && (
              <a
                className="link"
                href={
                  weeks > 104
                    ? "#timeline?end=" + data.end
                    : `#timeline?previous=${data.start}&from=${data.recentFrom}&end=${data.end}`
                }
              >
                Open timeline <ArrowRight />
              </a>
            )}
            {data && <AskLink start={data.start} end={data.end} />}
            <label>
              Period
              <select
                value={weeks}
                onChange={(e) => period(Number(e.target.value))}
              >
                {[8, 12, 26, 52, 104, 156, 260].map((n) => (
                  <option key={n} value={n}>
                    {n} weeks
                  </option>
                ))}
              </select>
            </label>
            <label>
              Through
              <input
                type="date"
                min="1990-01-01"
                max={yesterday}
                value={through || yesterday}
                onChange={(e) => {
                  if (e.target.validity.valid) end(e.target.value);
                }}
              />
            </label>
          </div>
        )}
      </div>
      <nav className="analysis-nav" aria-label="Insights">
        {tabs.map(([id, text]) => (
          <a
            key={id}
            href={"#insights" + (id ? "/" + id : "")}
            aria-current={selected === id ? "page" : undefined}
          >
            {text}
          </a>
        ))}
      </nav>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="link" onClick={refresh}>
            Retry
          </button>
        </p>
      ) : context && data ? (
        <div key={range + data.revision}>
          {selected === "explore" ? (
            <Explore
              {...context}
              input={input ?? initialQuery(data)}
              update={update}
            />
          ) : selected === "usefulness" ? (
            <UsefulnessReview refresh={() => reload((v) => v + 1)} />
          ) : selected === "settings" ? (
            <Preferences data={data} refresh={refresh} />
          ) : (
            <Findings {...context} explore={explore} refresh={refresh} />
          )}
        </div>
      ) : (
        <p role="status">Matching local observations…</p>
      )}
    </div>
  );
}
