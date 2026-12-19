import { lazy, Suspense, useState, type FormEvent } from "react";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Check,
  Flag,
  Dumbbell,
  Layers,
} from "lucide-react";
import {
  api,
  type View,
  type Plan,
  type Step,
  step,
  monday,
  iso,
  plus,
  today,
  create,
  color,
  dateText,
  duration,
  label,
  sports,
  sum,
} from "./model";
import { Pager, PlanList, Blank, Modal } from "./components";

const VolumeChart = lazy(() => import("./VolumeChart"));

function DailyVolume({
  days,
  activities,
}: {
  days: string[];
  activities: View["activities"];
}) {
  const groups = new Set<string>();
  const chart = days.map((day) => {
    const totals: Record<string, number> = {};
    for (const a of activities) {
      if (!a.start.startsWith(day) || !a.duration) continue;
      const key = sports.includes(a.sport) ? a.sport : "other";
      totals[key] = (totals[key] ?? 0) + a.duration;
      groups.add(key);
    }
    return { day, ...totals };
  });
  return groups.size ? (
    <Suspense fallback={<p>Loading daily totals…</p>}>
      <VolumeChart chart={chart} groups={[...groups]} />
      <div className="legend">
        {[...groups].map((sport) => (
          <span key={sport}>
            <i style={{ background: color(sport) }} />
            {label(sport)}
          </span>
        ))}
      </div>
    </Suspense>
  ) : (
    <Blank>No timed sessions this week.</Blank>
  );
}

export function Training({
  activities,
  plans,
  edit,
  open,
  week,
  logStrength,
}: View & { week?: string }) {
  const validWeek =
    week &&
    /^\d{4}-\d{2}-\d{2}$/.test(week) &&
    Number.isFinite(Date.parse(week));
  const [cursor, setCursor] = useState(
      validWeek && week !== monday(today()) ? week : today(),
    ),
    [showVolume, setShowVolume] = useState(Boolean(validWeek)),
    [month, setMonth] = useState(
      () => !validWeek && !window.matchMedia("(max-width: 760px)").matches,
    );
  const first = cursor.slice(0, 7) + "-01";
  const next = (n: number) => {
    const d = new Date(first + "T12:00");
    d.setMonth(d.getMonth() + n);
    return iso(d);
  };
  const start = monday(month ? first : cursor);
  const last = month ? plus(monday(plus(next(1), -1)), 6) : plus(start, 6);
  const days = Array.from({ length: 42 }, (_, i) => plus(start, i)).filter(
    (d) => d <= last,
  );
  const season = plans.filter((p) => p.kind !== "workout");
  return (
    <>
      <div className="pagehead">
        <h1>Calendar</h1>
        <div className="actions">
          <button
            className="secondary"
            onClick={() =>
              logStrength({ day: cursor > today() ? today() : cursor })
            }
          >
            <Dumbbell />
            Log strength
          </button>
          <button
            className="primary"
            onClick={() => edit(create("workout", cursor))}
          >
            <Plus /> Plan workout
          </button>
        </div>
      </div>
      <section className="panel planner">
        <div className="section-title flex-wrap">
          <Pager
            text={
              month
                ? dateText(first, { month: "long", year: "numeric" })
                : dateText(start) +
                  " – " +
                  dateText(last, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
            }
            onMove={(n) => setCursor(month ? next(n) : plus(cursor, 7 * n))}
            reset={() => setCursor(today())}
          />
          <div className="switch">
            <button aria-pressed={!month} onClick={() => setMonth(false)}>
              Week
            </button>
            <button aria-pressed={month} onClick={() => setMonth(true)}>
              Month
            </button>
          </div>
        </div>
        {!month && (
          <details
            className="daily-volume"
            open={showVolume}
            onToggle={(e) => setShowVolume(e.currentTarget.open)}
          >
            <summary>Daily training time</summary>
            {showVolume && <DailyVolume days={days} activities={activities} />}
          </details>
        )}
        <div className="calendarwrap">
          <div className={"calendar " + (month ? "month" : "week")}>
            {days.slice(0, 7).map((d) => (
              <div className="weekday" key={d}>
                {dateText(d, { weekday: "short" })}
              </div>
            ))}
            {days.map((day) => {
              const recorded = activities.filter((a) =>
                a.start.startsWith(day),
              );
              const scheduled = plans.filter(
                (p) =>
                  p.day === day ||
                  (p.kind === "block" && p.day <= day && p.end && p.end >= day),
              );
              return (
                <div
                  key={day}
                  className={
                    "calday " +
                    (day === today() ? "current " : "") +
                    (month && day.slice(0, 7) !== first.slice(0, 7)
                      ? "outside"
                      : "")
                  }
                >
                  <button
                    className="dayhead"
                    aria-label={"Plan workout on " + day}
                    onClick={() => edit(create("workout", day))}
                  >
                    <span>{Number(day.slice(-2))}</span>
                    <span className="agenda-weekday">
                      {dateText(day, { month: "short" })} ·{" "}
                      {dateText(day, { weekday: "long" })}
                    </span>
                    <Plus size={14} />
                  </button>
                  {scheduled.map((p) => (
                    <button
                      key={p.id}
                      className="entry planned"
                      onClick={() => edit(p)}
                      style={{
                        color:
                          "color-mix(in srgb," +
                          color(p.sport) +
                          " 68%, #142238)",
                      }}
                    >
                      {p.kind === "race" ? (
                        <Flag />
                      ) : p.kind === "block" ? (
                        <Layers />
                      ) : null}
                      {p.title} {p.duration ? duration(p.duration) : ""}
                    </button>
                  ))}
                  {recorded.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => open([a])}
                      className="entry"
                      style={{
                        color:
                          "color-mix(in srgb," +
                          color(a.sport) +
                          " 68%, #142238)",
                        backgroundColor: color(a.sport) + "12",
                      }}
                    >
                      <Check />
                      {a.name} · {duration(a.duration)}
                      {a.origin === "manual"
                        ? " · Manual"
                        : a.origin === "enriched"
                          ? " · Local sets"
                          : ""}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        <div className="legend mt-4">
          <span>
            <Check size={14} />
            Completed
          </span>
          <span>
            <span className="dash" />
            Planned
          </span>
        </div>
      </section>
      <section className="panel season">
        <div className="section-title flex-wrap">
          <h2>Season plan</h2>
          <div className="flex gap-2">
            <button
              className="secondary"
              onClick={() => edit(create("block", cursor))}
            >
              <Layers />
              Add block
            </button>
            <button
              className="secondary"
              onClick={() => edit(create("race", cursor))}
            >
              <Flag />
              Add race
            </button>
          </div>
        </div>
        {season.length ? (
          <PlanList list={season} edit={edit} />
        ) : (
          <Blank>
            Add race goals and training blocks to map out your season.
          </Blank>
        )}
      </section>
    </>
  );
}
export function Builder({
  initial,
  close,
  done,
}: {
  initial: Plan;
  close: () => void;
  done: () => Promise<void>;
}) {
  const [p, setP] = useState(initial),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const workout = p.kind === "workout",
    race = p.kind === "race";
  function change(v: Partial<Plan>) {
    setP({ ...p, ...v });
  }
  function modify(i: number, key: keyof Step, value: string | number) {
    change({
      steps: p.steps.map((s, j) => (i === j ? { ...s, [key]: value } : s)),
    });
  }
  function move(i: number, n: number) {
    const steps = [...p.steps];
    [steps[i], steps[i + n]] = [steps[i + n], steps[i]];
    change({ steps });
  }
  async function save(e: FormEvent, remove = false) {
    e.preventDefault();
    if (remove && !confirm("Delete this " + p.kind + "?")) return;
    setBusy(true);
    try {
      const { id, duration: _, ...body } = p;
      await api(
        id ? "plans/" + id : "plans",
        remove ? "DELETE" : id ? "PUT" : "POST",
        remove ? undefined : body,
      );
      await done();
      close();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal close={close}>
      <form onSubmit={save} className="form">
        <p className="eyebrow">Training calendar</p>
        <h2>
          {p.id ? "Edit " : "New "}
          {race ? "race goal" : workout ? "workout" : "training block"}
        </h2>
        <label>
          Title
          <input
            required
            maxLength={100}
            value={p.title}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <div className="formgrid">
          <label>
            {p.kind === "block" ? "Starts" : "Date"}
            <input
              required
              type="date"
              value={p.day}
              onChange={(e) => change({ day: e.target.value })}
            />
          </label>
          <label>
            Discipline
            <select
              value={p.sport}
              onChange={(e) => change({ sport: e.target.value })}
            >
              {[...sports, "triathlon", "other"].map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </label>
          {p.kind === "block" && (
            <label>
              Ends
              <input
                type="date"
                required
                min={p.day}
                value={p.end ?? ""}
                onChange={(e) => change({ end: e.target.value })}
              />
            </label>
          )}
          {race && (
            <label>
              Priority
              <select
                value={p.priority}
                onChange={(e) => change({ priority: e.target.value })}
              >
                {["A", "B", "C"].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
          )}
          {!workout && (
            <label>
              Goal
              <input
                maxLength={100}
                value={p.goal}
                onChange={(e) => change({ goal: e.target.value })}
              />
            </label>
          )}
        </div>
        {workout && (
          <div>
            <div className="section-title">
              <h3>Workout steps</h3>
              <span>
                {duration(sum(p.steps.map((s) => s.minutes * s.repeat * 60)))}
              </span>
            </div>
            {p.steps.map((s, i) => (
              <div className="step" key={i}>
                <label>
                  Step {i + 1}
                  <input
                    required
                    maxLength={80}
                    value={s.label}
                    onChange={(e) => modify(i, "label", e.target.value)}
                  />
                </label>
                <label>
                  Minutes
                  <input
                    required
                    type="number"
                    step="any"
                    min=".01"
                    max={1440}
                    value={s.minutes || ""}
                    onChange={(e) =>
                      modify(i, "minutes", Number(e.target.value))
                    }
                  />
                </label>
                <label>
                  Repeat
                  <input
                    required
                    type="number"
                    min={1}
                    max={100}
                    value={s.repeat || ""}
                    onChange={(e) =>
                      modify(i, "repeat", Number(e.target.value))
                    }
                  />
                </label>
                <label>
                  Target
                  <input
                    value={s.target}
                    maxLength={80}
                    onChange={(e) => modify(i, "target", e.target.value)}
                  />
                </label>
                <div className="flex">
                  <button
                    type="button"
                    className="icon"
                    aria-label="Move up"
                    disabled={!i}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    className="icon"
                    aria-label="Move down"
                    disabled={i === p.steps.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    className="icon"
                    type="button"
                    aria-label="Remove step"
                    disabled={p.steps.length === 1}
                    onClick={() =>
                      change({ steps: p.steps.filter((_, j) => i !== j) })
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              className="link"
              disabled={p.steps.length >= 100}
              onClick={() => change({ steps: [...p.steps, step()] })}
            >
              <Plus />
              Add step
            </button>
          </div>
        )}
        <label>
          Notes
          <textarea
            rows={3}
            maxLength={1500}
            value={p.notes}
            onChange={(e) => change({ notes: e.target.value })}
          />
        </label>
        {err && <p role="alert">{err}</p>}
        <div className="flex justify-end gap-3">
          {p.id && (
            <button
              type="button"
              className="danger mr-auto"
              disabled={busy}
              onClick={(e) => save(e, true)}
            >
              Delete
            </button>
          )}
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save {p.kind}
          </button>
        </div>
      </form>
    </Modal>
  );
}
