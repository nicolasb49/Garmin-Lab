import { useState, type FormEvent } from "react";
import { api, clock, label, type Profile, type SwimChoice } from "./model";
import { Metric } from "./components";
import { useLocalData } from "./useRecovery";

type Choices = {
  options: SwimChoice[];
  since: string;
  selection: {
    test?: SwimChoice[];
    hard?: SwimChoice[];
    manual?: number | null;
  };
};
type Props = { profile: Profile; reload: () => Promise<void> };

function describe(p: SwimChoice) {
  return `${p.day} · Set ${p.set} · ${p.distance} m in ${clock(p.seconds)} · ${p.pool} m pool`;
}

function matches(a: SwimChoice, b: SwimChoice) {
  return (
    a.id === b.id &&
    a.offset === b.offset &&
    a.seconds === b.seconds &&
    a.pool === b.pool &&
    a.day === b.day &&
    a.distance === b.distance &&
    a.set === b.set
  );
}

function Controls({
  choices,
  reload,
}: {
  choices: Choices;
  reload: Props["reload"];
}) {
  const { options, since, selection } = choices;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [long, setLong] = useState("");
  const recent = options.filter((p) => p.day >= since);
  const selected = options[Number(long)];
  const test = selection.test ?? [];
  const hard = selection.hard ?? [];
  async function save(body: object) {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      await api("css", "PUT", body);
      await reload();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const action = form.get("action");
    if (action === "manual") {
      void save({ action, pace: Number(form.get("pace")) });
    } else if (action === "test") {
      void save({
        action,
        efforts: [selected, options[Number(form.get("short"))]],
        maximal: form.has("confirmed"),
      });
    } else {
      void save({
        action,
        efforts: form.getAll("effort").map((i) => recent[Number(i)]),
        highIntensity: form.has("confirmed"),
      });
    }
  }
  return (
    <fieldset disabled={busy} className="grid gap-4 min-w-0">
      <small>
        Manual CSS takes priority, followed by a selected test, then an
        estimate. Changes apply from today.
      </small>
      <form className="form" onSubmit={submit}>
        <input type="hidden" name="action" value="manual" />
        <label>
          Manual CSS · seconds per 100 m
          <input
            type="number"
            name="pace"
            min="30"
            max="300"
            step="any"
            required
            defaultValue={selection.manual ?? ""}
            placeholder="e.g. 105"
          />
        </label>
        <div className="actions">
          <button className="secondary">Save override</button>
          {selection.manual != null && (
            <button
              className="link"
              type="button"
              onClick={() => save({ action: "manual", pace: null })}
            >
              Clear override
            </button>
          )}
        </div>
      </form>
      <small>
        Choose unassisted continuous freestyle sets recorded at 30–300 seconds
        per 100 m, opening the swim or after at least two minutes of recorded
        rest. Journal exclusions apply. The 400 m must be slower per 100 m than
        the 200 m, by at most 15%.
      </small>
      <details>
        <summary>Tested CSS · dedicated time trial</summary>
        {test.length > 0 && (
          <>
            {test.map((p) => (
              <small key={p.distance}>
                {describe(p)}
                {!options.some((o) => matches(o, p)) && " · unavailable"}
              </small>
            ))}
            <button
              className="link"
              onClick={() => save({ action: "test", efforts: null })}
            >
              Clear selected test
            </button>
          </>
        )}
        <form className="form" onSubmit={submit}>
          <input type="hidden" name="action" value="test" />
          <label>
            400 m effort
            <select
              required
              value={long}
              onChange={(e) => setLong(e.target.value)}
            >
              <option value="">Select a recorded 400 m</option>
              {options.map(
                (p, i) =>
                  p.distance === 400 && (
                    <option key={i} value={i}>
                      {describe(p)} · {p.id}
                    </option>
                  ),
              )}
            </select>
          </label>
          <label>
            200 m effort from the same test
            <select required name="short" key={long} disabled={!long}>
              <option value="">Select a later 200 m</option>
              {long &&
                options.map(
                  (p, i) =>
                    p.distance === 200 &&
                    p.id === selected?.id &&
                    p.offset > selected.offset && (
                      <option key={i} value={i}>
                        {describe(p)}
                      </option>
                    ),
                )}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="confirmed" required />
            Both efforts were maximal and unassisted in a dedicated CSS test.
          </label>
          <button className="secondary justify-self-start" disabled={!long}>
            Save test
          </button>
        </form>
      </details>
      <details>
        <summary>Estimated CSS · select hard efforts</summary>
        <p>
          Use only unassisted efforts rated 9–10 out of 10 in the last 42 days.
          Each distance needs two or more dates with the same pool length. Daily
          median times for each distance must be within 5% of the fastest daily
          median. The most recent qualifying pool group is used.
        </p>
        {recent.length ? (
          <form className="form" onSubmit={submit}>
            <input type="hidden" name="action" value="hard" />
            <div className="swim-set-list">
              {recent.map((p, i) => (
                <label
                  key={p.id + "-" + p.offset}
                  className="flex items-center gap-2"
                >
                  <input
                    type="checkbox"
                    name="effort"
                    value={i}
                    defaultChecked={hard.some((o) => matches(o, p))}
                  />
                  {describe(p)} · {p.id}
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="confirmed" required />
              All selected sets were unassisted and rated 9–10.
            </label>
            <button className="secondary justify-self-start">
              Save hard efforts
            </button>
          </form>
        ) : (
          <small>No eligible recent sets.</small>
        )}
        {hard.length > 0 && (
          <button
            className="link"
            onClick={() => save({ action: "hard", efforts: [] })}
          >
            Clear hard efforts
          </button>
        )}
      </details>
      {error && <p role="alert">{error}</p>}
      {saved && <small role="status">Saved locally</small>}
    </fieldset>
  );
}

export function SwimThreshold({ profile, reload }: Props) {
  const [opened, setOpened] = useState(false);
  const { data, error } = useLocalData<Choices>(opened ? "css" : null, profile);
  const ref = profile.cssReference;
  return (
    <section className="panel swim-threshold">
      <div className="section-title">
        <h2>Critical Swim Speed</h2>
        <span>
          Freestyle ·{" "}
          {ref.pace == null ? "Insufficient data" : label(ref.source)}
        </span>
      </div>
      <div className="metrics">
        <Metric name="CSS pace" value={clock(ref.pace)} hint="min / 100 m" />
        {ref.pace != null && (
          <Metric name="Calculated" value={ref.day} hint={ref.quality} />
        )}
        {ref.efforts.length > 0 && (
          <Metric
            name="Source"
            value={ref.efforts.length + " sets"}
            hint={
              ref.efforts[0].pool +
              " m pool · latest " +
              ref.efforts
                .map((p) => p.day)
                .sort()
                .at(-1)
            }
          />
        )}
      </div>
      <small>
        {ref.source === "manual"
          ? "Clear the override to use a selected test or eligible estimate."
          : ref.source === "insufficient"
            ? "Select a maximal test, mark recent hard sets or enter a manual pace."
            : "CSS uses (400 m seconds − 200 m seconds) ÷ 2."}
        {ref.source === "estimated" &&
          " Each time is the median of daily medians. The earliest set leaves the window on " +
            ref.expires +
            "."}
      </small>
      <details onToggle={(e) => setOpened(e.currentTarget.open)}>
        <summary>Manage CSS and eligibility</summary>
        {error ? (
          <p role="alert">{error}</p>
        ) : data ? (
          <Controls key={JSON.stringify(data)} choices={data} reload={reload} />
        ) : (
          <small>Checking pool sets…</small>
        )}
      </details>
      {!!profile.cssHistory.length && (
        <details>
          <summary>CSS history and evidence</summary>
          {[...profile.cssHistory].reverse().map((entry, i) => (
            <div key={i} className="py-2">
              <b>
                {entry.day} · {label(entry.source)} ·{" "}
                {entry.pace == null ? "—" : clock(entry.pace) + " /100 m"}
              </b>
              <small>
                {entry.quality} ·{" "}
                {new Date(entry.calculatedAt).toLocaleTimeString()}
              </small>
              {entry.efforts.map((p) => (
                <small key={p.id + "-" + p.offset}>
                  {describe(p)} · {p.seconds} s · {p.id}
                </small>
              ))}
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
