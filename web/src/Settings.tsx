import { InsightSettings } from "./InsightSettings";
import { LocalAI } from "./LocalAI";
import { useState, type FormEvent } from "react";
import { RefreshCw, Check } from "lucide-react";
import {
  api,
  clock,
  dateText,
  type Profile,
  type Status,
  stamp,
} from "./model";
import { TrackingOptions, usePriorities } from "./TrackingOptions";
import { Metric } from "./components";

export function Settings({
  profile,
  status: s,
  reload,
  sync,
}: {
  profile: Profile;
  status: Status;
  reload: () => Promise<void>;
  sync: () => void;
}) {
  const [tracking, setTracking] = useState(false);
  const [version, refresh] = useState(0);
  const { data: options, error: optionsError } = usePriorities(version);
  const goal = options?.goals[0];
  const [p, setP] = useState(profile),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const form = new FormData(e.currentTarget);
    const zones = Array.from({ length: 5 }, (_, i) =>
      Number(form.get("z" + i)),
    ).filter(Boolean);
    try {
      await api("profile", "PUT", {
        ftp: p.ftp,
        zones,
      });
      await reload();
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <div className="pagehead">
        <h1>Settings</h1>
      </div>
      <div className="two">
        <div className="grid gap-[var(--gap)] min-w-0">
          <section className="panel">
            <div className="section-title flex-wrap">
              <h2>Season focus</h2>
              <button className="link" onClick={() => setTracking(true)}>
                Training priorities & tracking
              </button>
            </div>
            {optionsError ? (
              <p role="alert">{optionsError}</p>
            ) : !options ? (
              <p>Loading priorities…</p>
            ) : goal ? (
              <>
                <strong className="season-goal">{goal}</strong>
                <small>
                  {
                    options.topics[
                      Object.hasOwn(options.focus, goal)
                        ? options.focus[goal]
                        : options.suggestions[goal]
                    ]
                  }{" "}
                  · First priority
                </small>
              </>
            ) : (
              <p>Add a training priority to set your season focus.</p>
            )}
            <p>
              Reorder your goals to change what appears first in Overview,
              Training review and Insights.
            </p>
          </section>
          <InsightSettings />
          <LocalAI />
          {tracking && (
            <TrackingOptions
              close={() => setTracking(false)}
              saved={() => refresh((v) => v + 1)}
            />
          )}
          <form
            onChange={() => setSaved(false)}
            onSubmit={save}
            className="form panel"
          >
            <h2>Training thresholds</h2>
            <div className="formgrid">
              <div className="grid gap-1 content-start">
                <small>
                  Cycling FTP ·{" "}
                  {profile.cyclingFtp.ftpEstimate == null
                    ? "automatic"
                    : `95% of ${profile.cyclingFtp.windowDays}-day 20-min best`}
                </small>
                <a className="link justify-self-start" href="#cycling">
                  {profile.cyclingFtp.ftpEstimate == null
                    ? "View required rides"
                    : profile.cyclingFtp.ftpEstimate.toFixed(0) +
                      " W · estimated"}
                </a>
              </div>
              <div className="grid gap-1 content-start">
                <small>
                  Swim CSS ·{" "}
                  {profile.cssReference.source === "estimated"
                    ? "estimated from hard efforts"
                    : profile.cssReference.source}
                  {profile.css != null && profile.cssReference.day
                    ? " · " +
                      dateText(profile.cssReference.day, {
                        dateStyle: "medium",
                      })
                    : ""}
                </small>
                <a className="link justify-self-start" href="#swimming">
                  {profile.css == null
                    ? "Insufficient data · Manage CSS"
                    : clock(profile.css) + " / 100 m"}
                </a>
              </div>
            </div>
            <label>
              Manual FTP override · watts
              <input
                type="number"
                min={1}
                max={2000}
                placeholder="Automatic"
                value={p.ftp ?? ""}
                onChange={(e) =>
                  setP({ ...p, ftp: Number(e.target.value) || null })
                }
              />
            </label>
            <small>
              Leave blank to use each ride’s estimate for Power / FTP. A manual
              value applies to all rides and leaves the automatic history
              intact. Same-day edits replace that day’s manual entry.
            </small>
            <h3>Heart rate zones · bpm</h3>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <label key={i}>
                  Z{i + 1}
                  <input
                    type="number"
                    name={"z" + i}
                    min={30}
                    max={240}
                    defaultValue={p.zones[i] ?? ""}
                  />
                </label>
              ))}
            </div>
            <small>
              Enter the lower limit of each zone in ascending order, or leave
              all five empty. These values apply to the entire training history.
            </small>
            {error && <p role="alert">{error}</p>}
            <div className="flex items-center gap-3">
              <button className="primary">Save thresholds</button>
              {saved && (
                <span className="flex items-center gap-2">
                  <Check size={16} />
                  Saved
                </span>
              )}
            </div>
          </form>
        </div>
        <div className="panel">
          <div className="section-title">
            <h2>Garmin Connect</h2>
            <button
              className="secondary"
              disabled={!s.configured || s.running}
              onClick={sync}
            >
              <RefreshCw className={s.running ? "animate-spin" : ""} />
              {s.running ? "Syncing" : "Sync now"}
            </button>
          </div>
          <p>
            {!s.configured
              ? "Set GARMIN_API_KEY in the local .env file."
              : s.running
                ? s.phase || "Connecting…"
                : s.issues.length
                  ? "Needs attention"
                  : s.success
                    ? "Connected · Automatic sync every hour"
                    : "Key configured · Ready to sync"}
          </p>
          <p>Last successful sync · {stamp(s.success)}</p>
          <details>
            <summary>Sync history and coverage</summary>
            <div className="metrics">
              <Metric name="Activities" value={s.activities} />
              <Metric name="FIT imports" value={s.fit} />
              <Metric name="Health days" value={s.days} />
            </div>
            <dl>
              {[
                ["Last attempt", stamp(s.started)],
                ["New or updated", s.updated ?? "—"],
                ["Activity history", s.first ? s.first + " – " + s.last : "—"],
                [
                  "Health history",
                  s.healthFirst ? s.healthFirst + " – " + s.healthLast : "—",
                ],
                ["Sessions", s.sessions],
                ["Unavailable FIT files", s.activities - s.fit],
                ["Missing average HR", s.noHR],
                ["No usable HR stream", s.noSeries],
                ["Missing calendar days", s.healthFirst ? s.missingDates : "—"],
                ["Days with sleep", s.coverage.sleep + " / " + s.days],
                ["Days with HRV", s.coverage.hrv + " / " + s.days],
                ["Days with resting HR", s.coverage.resting + " / " + s.days],
                ["Days with Body Battery", s.coverage.battery + " / " + s.days],
                ["Days with steps", s.coverage.steps + " / " + s.days],
                ["Days with stress", s.coverage.stress + " / " + s.days],
                ["Days with SpO₂", s.coverage.spo2 + " / " + s.days],
                ["Days with hydration", s.coverage.hydration + " / " + s.days],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </details>
          {s.days > 0 && (
            <details className="mb-5">
              <summary>
                Daily data gaps · {s.gaps.length}{" "}
                {s.gaps.length === 1 ? "period" : "periods"}
              </summary>
              {s.gaps.length ? (
                <dl className="laplist">
                  {s.gaps.map((gap) => (
                    <div key={gap.from}>
                      <dt>
                        {gap.from}
                        {gap.to !== gap.from ? " – " + gap.to : ""}
                      </dt>
                      <dd>{gap.missing.join(", ")}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p>
                  All six daily indicators are present throughout the imported
                  period.
                </p>
              )}
              <small>
                Within the first and last imported days. Checks cover sleep,
                HRV, resting HR, Body Battery, steps and stress. Missing
                readings can occur without a sync error.
              </small>
            </details>
          )}
          <small>
            To replace your key, edit GARMIN_API_KEY in .env and run Sync now.
            Original files and health records stay on this computer.
          </small>
          {s.issues.length > 0 && (
            <section>
              <h3 role="alert">{s.issues.length} sync issues</h3>
              <div className="laplist">
                {s.issues.map((i) => (
                  <div className="issue" key={i.item}>
                    <b>{i.item}</b>
                    <p>
                      {i.message} · {stamp(i.at)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
          <details>
            <summary>Health and performance feeds</summary>
            {s.feeds.length ? (
              <dl>
                {s.feeds.map((f) => (
                  <div key={f.kind}>
                    <dt>{f.kind}</dt>
                    <dd>
                      {f.windows} checks · {stamp(f.checked)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <small>No feeds checked yet.</small>
            )}
            <small>Checks include empty responses from Garmin.</small>
          </details>
        </div>
      </div>
    </>
  );
}
