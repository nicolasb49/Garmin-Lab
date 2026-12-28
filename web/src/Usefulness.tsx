import { useState } from "react";
import { api, dateText, num } from "./model";
import { useLocalData } from "./useRecovery";
import {
  type Outcome,
  type Usefulness,
  answerable,
  closest,
  pace,
  rarelyOpened,
} from "./usefulnessData";

const outcomes: Record<Outcome, string> = {
  changed: "Changed what I did",
  informed: "Good to know",
  unhelpful: "Not useful",
};
const stages = {
  supported: "Supported association",
  emerging: "Emerging pattern",
  inconclusive: "Enough data, no clear direction",
  waiting: "Waiting for data",
  none: "No matching dates",
} as const;
const sources = {
  insight: "Insights",
  ask: "Ask",
  explain: "Explanation",
  weekly: "Weekly interpretation",
};
const days = (n: number) => n + (n === 1 ? " day" : " days");

type Section = {
  data: Usefulness;
  act: (path: string, method: string, body?: unknown) => void;
};

function Answerable({ data, act }: Section) {
  const { history, limits, questions } = data;
  const near = closest(questions);
  function question(q: Usefulness["questions"][number]) {
    return (
      <li key={q.key}>
        <div>
          <b>{q.title}</b>
          <small>
            {stages[q.stage]} · {q.n} of {q.minimum} paired dates
            {q.stage === "waiting" && " · " + pace(q)}
          </small>
          <small>Could help decide · {q.decision}</small>
        </div>
        <button
          className="link"
          onClick={() =>
            act("usefulness/hidden", "PUT", { key: q.key, hidden: !q.hidden })
          }
        >
          {q.hidden ? "Show again" : "Stop showing"}
        </button>
      </li>
    );
  }
  const hidden = questions.filter((q) => q.hidden);
  return (
    <section className="panel">
      <h2>What Insights can answer</h2>
      <p>{answerable(data)}</p>
      <div className="answerable-history">
        {history.map((h) => (
          <div key={h.end}>
            <span
              role="img"
              aria-label={`${h.ready} of ${h.total} questions`}
              className="answerable-bar"
            >
              <i
                style={{
                  height: (h.total ? (100 * h.ready) / h.total : 0) + "%",
                }}
              />
            </span>
            <b>
              {h.ready} of {h.total}
            </b>
            <small>{dateText(h.end)}</small>
          </div>
        ))}
      </div>
      <small>
        Questions with enough data in the 12 weeks through each date, recomputed
        from today’s log. The total grows when you start logging a symptom or
        play football.
      </small>
      {near.length > 0 && (
        <>
          <h3>Closest to an estimate</h3>
          <ul className="useful-list">{near.map(question)}</ul>
        </>
      )}
      {limits.length > 0 && (
        <>
          <h3>Entries that waiting questions depend on</h3>
          <ul className="useful-list">
            {limits.map((l) => (
              <li key={l.key}>
                <div>
                  <b>{l.name}</b>
                  <small>
                    Logged on {l.days} of the last {l.of} days
                  </small>
                </div>
                <span>
                  {l.questions} {l.questions === 1 ? "question" : "questions"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <details>
        <summary>All questions · {questions.length - hidden.length}</summary>
        <ul className="useful-list">
          {questions.filter((q) => !q.hidden).map(question)}
        </ul>
      </details>
      {hidden.length > 0 && (
        <details>
          <summary>No longer shown · {hidden.length}</summary>
          <p>
            They still count in the correction for multiple comparisons, so
            hiding one never makes another look stronger.
          </p>
          <ul className="useful-list">{hidden.map(question)}</ul>
        </details>
      )}
    </section>
  );
}

function Decisions({ data, act }: Section) {
  const { ask, feedback, outcomes: totals } = data;
  const asked = ask.answered + ask.insufficient + ask.unmatched + ask.failed;
  return (
    <section className="panel">
      <h2>Did it help?</h2>
      <p>
        Rate a finding, an explanation or an answer where you read it. Last 12
        weeks.
      </p>
      <div className="useful-counts">
        {(Object.keys(outcomes) as Outcome[]).map((k) => (
          <div key={k}>
            <strong>{num(totals[k])}</strong>
            <small>{outcomes[k]}</small>
          </div>
        ))}
      </div>
      {feedback.length ? (
        <details>
          <summary>Ratings · {feedback.length}</summary>
          <ul className="useful-list">
            {feedback.map((f) => (
              <li key={f.id}>
                <div>
                  <b>{f.title}</b>
                  <small>
                    {dateText(f.day, { dateStyle: "medium" })} ·{" "}
                    {sources[f.source]} · {outcomes[f.outcome]}
                  </small>
                  {f.note && <p>{f.note}</p>}
                </div>
                <button
                  className="link"
                  onClick={() => act("usefulness/feedback/" + f.id, "DELETE")}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p>No ratings yet.</p>
      )}
      <h3>Ask</h3>
      <p>
        {asked
          ? `${ask.answered} of ${asked} questions answered from your data. ${ask.insufficient} lacked data, ${ask.unmatched} ${ask.unmatched === 1 ? "was" : "were"} outside what Ask compares${ask.failed ? ` and ${ask.failed} failed` : ""}.`
          : "No questions asked since recording began."}
      </p>
    </section>
  );
}

function Views({ data, act }: Section) {
  const { tracking, features } = data;
  const rare = rarelyOpened(data);
  return (
    <section className="panel">
      <h2>Views you use</h2>
      {!tracking.enabled ? (
        <p>Recording is off. Turning it on starts a new 12-week period.</p>
      ) : rare ? (
        <p>
          {rare.length
            ? "Opened on two days or fewer in 12 weeks: " +
              rare.map((f) => f.name).join(", ") +
              ". These are candidates to remove. Nothing is removed automatically."
            : "You opened every view on more than two days in the last 12 weeks."}
        </p>
      ) : (
        <p>
          {tracking.since
            ? `Recording since ${dateText(tracking.since, { dateStyle: "medium" })}. `
            : ""}
          It takes 12 weeks of use to tell which views you don’t need.{" "}
          {days(tracking.days)} recorded so far.
        </p>
      )}
      <details>
        <summary>Days opened · last 12 weeks</summary>
        <ul className="useful-list">
          {features.map((f) => (
            <li key={f.key}>
              <b>{f.name}</b>
              <span>{f.days ? days(f.days) : "Not opened"}</span>
            </li>
          ))}
        </ul>
      </details>
      <small>
        Stored only in your local database: which view was opened on which day
        and how many questions Ask could answer. Not your questions, and not
        what you looked at.
      </small>
      <div className="actions">
        <button
          className="secondary"
          onClick={() =>
            act("usefulness/settings", "PUT", { enabled: !tracking.enabled })
          }
        >
          {tracking.enabled ? "Turn off recording" : "Turn on recording"}
        </button>
        <button
          className="link"
          onClick={() => {
            if (confirm("Delete all ratings and usage counts?"))
              act("usefulness", "DELETE");
          }}
        >
          Delete ratings and counts
        </button>
      </div>
    </section>
  );
}

export function UsefulnessReview({ refresh }: { refresh: () => void }) {
  const [version, reload] = useState(0);
  const [failed, fail] = useState("");
  const { data, error } = useLocalData<Usefulness>("usefulness", version);
  async function act(path: string, method: string, body?: unknown) {
    fail("");
    try {
      await api(path, method, body);
      reload((v) => v + 1);
      if (path === "usefulness/hidden") refresh();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Checking which questions have data…</p>;
  const props = { data, act };
  return (
    <div className="insight-stack usefulness">
      {failed && <p role="alert">{failed}</p>}
      <Answerable {...props} />
      <Decisions {...props} />
      <Views {...props} />
    </div>
  );
}
