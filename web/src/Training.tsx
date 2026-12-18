import { useState, type FormEvent } from "react";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Check,
  Flag,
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

export function Training({ activities, plans, edit, open }: View) {
  const [cursor, setCursor] = useState(today()),
    [month, setMonth] = useState(true);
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
        <h1>Training</h1>
        <button
          className="primary"
          onClick={() => edit(create("workout", cursor))}
        >
          <Plus /> Plan workout
        </button>
      </div>
      <div className="section-title flex-wrap">
        <Pager
          text={
            month
              ? dateText(first, { month: "long", year: "numeric" })
              : dateText(start) + " – " + dateText(last)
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
      <div className="calendarwrap">
        <div className={"calendar " + (month ? "" : "week")}>
          {days.slice(0, 7).map((d) => (
            <div className="weekday" key={d}>
              {dateText(d, { weekday: "short" })}
            </div>
          ))}
          {days.map((day) => {
            const recorded = activities.filter((a) => a.start.startsWith(day));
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
                  <Plus size={14} />
                </button>
                {scheduled.map((p) => (
                  <button
                    key={p.id}
                    className="entry planned"
                    onClick={() => edit(p)}
                    style={{ color: color(p.sport) }}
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
                      color: color(a.sport),
                      backgroundColor: color(a.sport) + "12",
                    }}
                  >
                    <Check />
                    {a.name} · {duration(a.duration)}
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
      <section>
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
