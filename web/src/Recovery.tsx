import { useState } from "react";
import {
  ArrowRight,
  CalendarCheck,
  Plus,
  SlidersHorizontal,
  HeartPulse,
  Moon,
  Activity,
  BatteryMedium,
} from "lucide-react";
import {
  type View,
  dateText,
  plus,
  today,
  monday,
  duration,
  num,
} from "./model";
import { BackToOverview, Blank } from "./components";
import { Period } from "./Trends";
import { average, type History, type Rehab } from "./monitoring";
import { useRecovery } from "./useRecovery";
import {
  QuickCheckIn,
  DailyEditor,
  RehabEditor,
  ExistingRehab,
} from "./RecoveryForms";
import { TrackingOptions } from "./TrackingOptions";
import { RecoveryTrends } from "./RecoveryTrends";
import { ObservationHistory } from "./ObservationHistory";
import "./recovery.css";

const vitals = [
  ["sleep", "Sleep", Moon, "#805acb", ""],
  ["resting", "Resting HR", HeartPulse, "#de5268", " bpm"],
  ["hrv", "Overnight HRV", Activity, "#2879e9", " ms"],
  ["battery", "Body Battery", BatteryMedium, "#089b78", ""],
] as const;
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
              <span title="Average of at least 7 readings in the previous 14 days">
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
                  <span>
                    {format(
                      average(
                        history.map((d) => d[k]),
                        7,
                      ),
                    )}
                  </span>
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
      <QuickCheckIn />
    </section>
  );
}

export function RecoveryHistory({
  days,
  activities,
  open,
  inspecting,
}: Pick<View, "days" | "activities" | "open"> & { inspecting: boolean }) {
  const [weeks, setWeeks] = useState("daily"),
    [through, setThrough] = useState("");
  const [revision, refresh] = useState(0),
    [tracking, manage] = useState(false);
  const [editDay, setDay] = useState<string>(),
    [rehab, setRehab] = useState<Rehab | number>();
  const end = through || today();
  const daily = weeks === "daily";
  const start = daily
    ? plus(end, -13)
    : plus(monday(end), -7 * (Number(weeks) - 1));
  const visibleDays = days.filter((d) => d.day >= start && d.day <= end);
  const { data: history, error } = useRecovery<History>(
    "history?start=" + plus(start, -14) + "&end=" + end,
    revision * 2 + Number(inspecting),
  );
  function saved() {
    setDay(undefined);
    setRehab(undefined);
    refresh((n) => n + 1);
  }
  const priority = history?.preferences.goals[0];
  return (
    <>
      <BackToOverview />
      <div className="pagehead recovery-head">
        <div>
          <h1>Recovery</h1>
          <button className="priority-link" onClick={() => manage(true)}>
            <SlidersHorizontal size={14} />
            {priority
              ? "Priority · " + priority
              : "Training priorities & tracking"}
          </button>
        </div>
        <div className="actions">
          <button
            className="secondary"
            onClick={() =>
              setRehab({ day: end, kind: "physio", minutes: null, notes: "" })
            }
          >
            <Plus />
            Log rehab
          </button>
          <button className="primary" onClick={() => setDay(end)}>
            <CalendarCheck />
            Daily check-in
          </button>
        </div>
      </div>
      <div className="panel recovery-history">
        <div className="section-title">
          <h2>{daily ? "Daily readings" : "Weekly averages & totals"}</h2>
          <div className="review-range">
            <Period daily weeks={weeks} change={setWeeks} />
            <label>
              Through
              <input
                type="date"
                min="1990-01-01"
                max={today()}
                value={end}
                onChange={(e) => {
                  if (e.target.value && e.target.validity.valid)
                    setThrough(e.target.value);
                }}
              />
            </label>
            {through && through !== today() && (
              <button className="link" onClick={() => setThrough("")}>
                Today
              </button>
            )}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        {!history && !error && <p>Loading recovery history…</p>}
        <RecoveryTrends
          history={history}
          days={days}
          activities={activities}
          start={start}
          end={end}
          weekly={!daily}
          open={open}
          editDay={setDay}
        />
        {history && (
          <>
            <small className="recovery-caution">
              Timing alone cannot establish cause. These observations can inform
              a conversation with a healthcare professional. They cannot
              diagnose injury or determine readiness to train.
            </small>
            <ObservationHistory
              history={history}
              activities={activities}
              start={start}
              end={end}
              open={open}
              editDay={setDay}
              editRehab={setRehab}
            />
          </>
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
      {tracking && (
        <TrackingOptions close={() => manage(false)} saved={saved} />
      )}
      {editDay && (
        <DailyEditor initialDay={editDay} close={saved} saved={saved} />
      )}
      {typeof rehab === "number" ? (
        <ExistingRehab
          id={rehab}
          close={() => setRehab(undefined)}
          saved={saved}
        />
      ) : (
        rehab && (
          <RehabEditor
            initial={rehab}
            close={() => setRehab(undefined)}
            saved={saved}
          />
        )
      )}
    </>
  );
}
