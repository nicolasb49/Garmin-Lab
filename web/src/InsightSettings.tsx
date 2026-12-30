import { type FormEvent, useState } from "react";
import { api, dateText } from "./model";
import { useLocalData } from "./useRecovery";
import { type Outcome, type Usefulness, rarelyOpened } from "./usefulnessData";

const outcomes: Record<Outcome, string> = {
  changed: "Changed what I did",
  informed: "Good to know",
  unhelpful: "Not useful",
};
const sources = {
  insight: "Insights",
  ask: "Ask",
  explain: "Explanation",
  weekly: "Weekly interpretation",
};

function Evidence({ settings }: Pick<Usefulness, "settings">) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await api("insights/settings", "PUT", {
        minimum: Number(form.get("minimum")),
        coverage: Number(form.get("coverage")),
      });
      setStatus("Saved");
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="form" onSubmit={save} onChange={() => setStatus("")}>
      <h2>Evidence requirements</h2>
      <div className="formgrid">
        <label>
          Minimum paired dates
          <input
            type="number"
            name="minimum"
            required
            min={16}
            max={120}
            defaultValue={settings.minimum}
          />
        </label>
        <label>
          Minimum coverage (%)
          <input
            type="number"
            name="coverage"
            required
            min={50}
            max={100}
            defaultValue={settings.coverage}
          />
        </label>
      </div>
      <div className="actions flex-wrap">
        <button className="primary" disabled={busy}>
          Save evidence requirements
        </button>
        <span role="status">{status}</span>
      </div>
    </form>
  );
}

export function InsightSettings() {
  const [version, reload] = useState(0);
  const [failed, fail] = useState("");
  const { data, error } = useLocalData<Usefulness>("usefulness", version);
  async function act(path: string, method: string, body?: unknown) {
    fail("");
    try {
      await api(path, method, body);
      reload((v) => v + 1);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Loading Insights settings…</p>;
  const { hidden, tracking, feedback, features, ask, outcomes: totals } = data;
  const rare = rarelyOpened(data);
  return (
    <section className="panel wrap-anywhere">
      <Evidence settings={data.settings} />
      <details>
        <summary>How Insights checks evidence</summary>
        <p>
          Associations need paired dates across eight weeks and the same
          direction in both windows. Automatic comparisons account for all
          planned questions, including hidden ones and those with missing data.
          Manual searches always remain exploratory.
        </p>
        <p>
          Supported associations also need 40 dates across 12 weeks, 75%
          coverage, at least a quarter of dates in each window, all planned
          adjustments and no single date changing the estimate by more than 25%.
          These checks do not apply to complaint counts or observations.
        </p>
      </details>
      {hidden.length > 0 && (
        <details>
          <summary>Hidden questions · {hidden.length}</summary>
          <dl>
            {hidden.map(({ key, title }) => (
              <div key={key}>
                <dt>{title}</dt>
                <dd>
                  <button
                    className="link"
                    onClick={() =>
                      act("usefulness/hidden", "PUT", { key, hidden: false })
                    }
                  >
                    Show again
                  </button>
                </dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <details>
        <summary>Saved feedback · {feedback.length}</summary>
        <dl className="laplist">
          {feedback.map((f) => (
            <div key={f.id}>
              <dt>
                <b>{f.title}</b>
                <small className="block">
                  {dateText(f.day, { dateStyle: "medium" })} ·{" "}
                  {sources[f.source]} · {outcomes[f.outcome]}
                </small>
                {f.note && <p>{f.note}</p>}
              </dt>
              <dd>
                <button
                  className="link"
                  onClick={() => act("usefulness/feedback/" + f.id, "DELETE")}
                >
                  Delete
                </button>
              </dd>
            </div>
          ))}
        </dl>
        {!feedback.length && <p>No feedback saved yet.</p>}
      </details>
      <details>
        <summary>Usage recording · {tracking.enabled ? "On" : "Off"}</summary>
        <p>
          Record days you opened each view and how often Ask could answer. Only
          saved feedback can include question text. Everything stays on this
          computer.
        </p>
        <div className="actions flex-wrap my-3">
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
        <h3>Last 12 weeks</h3>
        <p>
          {(Object.keys(outcomes) as Outcome[])
            .map((k) => outcomes[k] + " · " + totals[k])
            .join(" / ")}
        </p>
        <p>
          Ask · {ask.answered} answered, {ask.insufficient} lacked data,{" "}
          {ask.unmatched} outside scope, {ask.failed} failed.
        </p>
        {!!rare?.length && (
          <p>
            Opened on two days or fewer · {rare.map((f) => f.name).join(", ")}.
          </p>
        )}
        <dl className="laplist">
          {features.map((f) => (
            <div key={f.key}>
              <dt>{f.name}</dt>
              <dd>
                {f.days} {f.days === 1 ? "day" : "days"}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      {failed && <p role="alert">{failed}</p>}
    </section>
  );
}
