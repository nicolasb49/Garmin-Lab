import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Bookmark, Copy, Plus, Trash2, X, Ellipsis } from "lucide-react";
import {
  api,
  type Activity,
  dateText,
  today,
  originLabel,
  duration,
  setText,
} from "./model";
import { Modal } from "./components";
import {
  type EditorRequest,
  type Exercise,
  type Lift,
  type Library,
  type Template,
  exerciseNames,
  previousSets,
  type PastSets,
  matchingRecordings,
  exerciseKey,
  emptyExercise,
} from "./strength";

function SetRow({
  set,
  index,
  change,
  remove,
}: {
  set: Lift;
  index: number;
  change: (patch: Partial<Lift>) => void;
  remove?: () => void;
}) {
  const [more, setMore] = useState(false);
  const number = index + 1;
  return (
    <>
      <div className="lift-row">
        <span>{number}</span>
        <input
          type="number"
          inputMode="numeric"
          min="1"
          max="10000"
          required
          aria-label={"Reps for set " + number}
          value={set.reps ?? ""}
          onChange={(e) =>
            change({ reps: e.target.value ? Number(e.target.value) : null })
          }
        />
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min="0.001"
          max="3000"
          aria-label={"Weight in kg for set " + number}
          disabled={set.bodyweight}
          placeholder={set.bodyweight ? "BW" : "—"}
          value={set.weight ?? ""}
          onChange={(e) =>
            change({ weight: e.target.value ? Number(e.target.value) : null })
          }
        />
        <input
          type="checkbox"
          title="Bodyweight"
          aria-label={"Bodyweight for set " + number}
          checked={!!set.bodyweight}
          onChange={(e) =>
            change({ bodyweight: e.target.checked, weight: null })
          }
        />
        <button
          type="button"
          className="icon"
          aria-expanded={more}
          title="Effort and warm-up"
          aria-label={"Effort and warm-up for set " + number}
          onClick={() => setMore(!more)}
        >
          <Ellipsis />
        </button>
        <button
          type="button"
          className="icon"
          aria-label={"Remove set " + number}
          disabled={!remove}
          onClick={remove}
        >
          <X />
        </button>
      </div>
      {!more && (set.warmup || set.rpe != null || set.rir != null) && (
        <button
          type="button"
          className="effort-label"
          onClick={() => setMore(true)}
        >
          {[
            set.warmup ? "Warm-up" : "",
            set.rpe != null ? "RPE " + set.rpe : "",
            set.rir != null ? set.rir + " RIR" : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </button>
      )}
      {more && (
        <div className="effort-fields">
          <label>
            RPE (1–10)
            <input
              type="number"
              min="1"
              max="10"
              inputMode="decimal"
              step="any"
              value={set.rpe ?? ""}
              onChange={(e) =>
                change({
                  rpe: e.target.value ? Number(e.target.value) : null,
                  rir: null,
                })
              }
            />
          </label>
          <label>
            RIR (0–10)
            <input
              type="number"
              min="0"
              max="10"
              inputMode="numeric"
              value={set.rir ?? ""}
              onChange={(e) =>
                change({
                  rir: e.target.value ? Number(e.target.value) : null,
                  rpe: null,
                })
              }
            />
          </label>
          <label className="inline-check">
            <input
              type="checkbox"
              checked={!!set.warmup}
              onChange={(e) => change({ warmup: e.target.checked })}
            />
            Warm-up
          </label>
        </div>
      )}
    </>
  );
}

function Movement({
  exercise,
  index,
  history,
  update,
  remove,
}: {
  exercise: Exercise;
  index: number;
  history: Map<string, PastSets>;
  update: (exercise: Exercise) => void;
  remove: () => void;
}) {
  const { name, sets } = exercise;
  const last = history.get(exerciseKey(name));
  const [notes, setNotes] = useState<boolean>();
  const showNotes = notes ?? !!exercise.notes;
  function add() {
    const { reps, weight, bodyweight } = sets[sets.length - 1];
    update({ ...exercise, sets: [...sets, { reps, weight, bodyweight }] });
  }
  return (
    <section className="movement">
      <div className="movement-name">
        <input
          list="exercise-library"
          required
          maxLength={100}
          value={name}
          placeholder="Pick or type exercise"
          aria-label={"Exercise " + (index + 1)}
          onChange={(e) => update({ ...exercise, name: e.target.value })}
        />
        <button
          type="button"
          className="icon"
          aria-label={"Remove exercise " + (index + 1)}
          onClick={remove}
        >
          <Trash2 />
        </button>
      </div>
      {last && (
        <div className="previous-sets">
          <small>
            Last time · {dateText(last.start)} ·{" "}
            {last.sets.map(setText).join(", ")}
          </small>
          <button
            type="button"
            className="link"
            onClick={() => update({ ...exercise, sets: last.sets })}
          >
            Use sets
          </button>
        </div>
      )}
      <div className="lift-row lift-labels">
        <span>Set</span>
        <span>Reps</span>
        <span>kg</span>
        <abbr title="Bodyweight">BW</abbr>
      </div>
      {sets.map((set, i) => (
        <SetRow
          key={i}
          index={i}
          set={set}
          change={(patch) =>
            update({
              ...exercise,
              sets: sets.map((item, j) =>
                i === j ? { ...item, ...patch } : item,
              ),
            })
          }
          remove={
            sets.length > 1
              ? () =>
                  update({ ...exercise, sets: sets.filter((_, j) => i !== j) })
              : undefined
          }
        />
      ))}
      <div className="lift-actions">
        <button
          className="link"
          type="button"
          disabled={sets.length >= 100}
          onClick={add}
        >
          <Plus /> Add set
        </button>
        <button
          type="button"
          className="subtle"
          aria-expanded={showNotes}
          onClick={() => setNotes(!showNotes)}
        >
          Exercise notes
        </button>
      </div>
      {showNotes && (
        <textarea
          aria-label={"Notes for exercise " + (index + 1)}
          maxLength={1500}
          rows={2}
          value={exercise.notes ?? ""}
          onChange={(e) => update({ ...exercise, notes: e.target.value })}
        />
      )}
    </section>
  );
}

type Props = EditorRequest & {
  activities: Activity[];
  close: () => void;
  done: (id: string) => Promise<void>;
};
export default function StrengthEditor({
  target,
  copy,
  day,
  activities,
  close,
  done,
}: Props) {
  const [library, setLibrary] = useState<Library>();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [name, setName] = useState(
    target?.name || copy?.name || "Strength Training",
  );
  const [date, setDate] = useState(
    target?.start.slice(0, 10) ?? day ?? today(),
  );
  const [time, setTime] = useState(
    target?.start.slice(11, 16) ?? new Date().toTimeString().slice(0, 5),
  );
  const [minutes, setMinutes] = useState(
    target?.duration ? String(target.duration / 60) : "",
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false);
  const [template, setTemplate] = useState<Template>(),
    [templateName, setTemplateName] = useState(""),
    [message, setMessage] = useState("");
  const [choice, setChoice] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const garmin = target && target.origin !== "manual";
  const start = date + "T" + time;
  const matches = target ? [] : matchingRecordings(activities, date);
  const recording = matches.find((a) => a.id === choice);
  const attach = recording?.id;
  const historyStart = recording?.start ?? start;
  const exclude = target?.id ?? attach;
  const history = useMemo(
    () => previousSets(library?.workouts ?? [], historyStart, exclude),
    [library, historyStart, exclude],
  );
  const names = useMemo(() => exerciseNames(library), [library]);
  useEffect(() => {
    let stale = false;
    Promise.all([
      api<Library>("strength/library"),
      target ? api<{ exercises: Exercise[] }>("strength/" + target.id) : null,
    ])
      .then(([data, local]) => {
        if (stale) return;
        setLibrary(data);
        const initial =
          local?.exercises ??
          data.workouts.find((w) => w.id === copy?.id)?.exercises;
        setExercises(initial?.length ? initial : [emptyExercise()]);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [target, copy]);
  function dismiss() {
    if (!busy && (!dirty || confirm("Discard unsaved workout changes?")))
      close();
  }
  function reuse(item: Template | Library["workouts"][number]) {
    if (
      exercises.some((e) => e.name || e.sets.some((s) => s.reps)) &&
      !confirm("Replace the current exercise list?")
    )
      return;
    setTemplate("start" in item ? undefined : item);
    setTemplateName(item.name);
    setMessage("");
    setError("");
    if (!target) setName(item.name);
    setExercises(item.exercises);
    setDirty(true);
  }
  async function manageTemplate(action: "new" | "update" | "delete") {
    if (!library || busy) return;
    const endpoint =
      "strength/templates" + (action === "new" ? "" : "/" + template?.id);
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (action === "delete") {
        if (
          !confirm(
            "Delete this template? Saved workouts will stay in your history.",
          )
        )
          return;
        await api(endpoint, "DELETE");
        setLibrary({
          ...library,
          templates: library.templates.filter((t) => t.id !== template?.id),
        });
        setTemplate(undefined);
        setTemplateName("");
        setMessage("Template deleted");
      } else {
        const data = { name: templateName.trim(), exercises };
        const saved = await api<Template>(
          endpoint,
          action === "new" ? "POST" : "PUT",
          data,
        );
        setTemplate(saved);
        setLibrary({
          ...library,
          templates: [
            saved,
            ...library.templates.filter((t) => t.id !== saved.id),
          ],
        });
        setMessage("Template saved");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const id = target?.id || attach;
    const linked = garmin || attach;
    const body = linked
      ? { exercises }
      : { name, start, duration: Math.round(Number(minutes) * 60), exercises };
    setError("");
    setBusy(true);
    try {
      const result = await api<{ id: string }>(
        id ? "strength/" + id : "strength",
        id ? "PUT" : "POST",
        body,
      );
      await done(result.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function addExercise() {
    setDirty(true);
    setExercises([...exercises, emptyExercise()]);
    requestAnimationFrame(() =>
      form.current
        ?.querySelector<HTMLInputElement>(".movement:last-child input")
        ?.focus(),
    );
  }
  return (
    <Modal close={dismiss}>
      <form
        className="form strength-editor"
        ref={form}
        onSubmit={save}
        onChange={() => {
          setDirty(true);
          setMessage("");
        }}
      >
        <div>
          <p className="eyebrow">
            {target ? originLabel(target) : "Local workout"}
          </p>
          <h2>
            {garmin
              ? "Edit exercises"
              : target
                ? "Edit strength workout"
                : copy
                  ? "Duplicate workout"
                  : "Log strength"}
          </h2>
        </div>
        {!library ? (
          <p role={error ? "alert" : undefined}>
            {error || "Loading workouts…"}
          </p>
        ) : (
          <>
            <div className="formgrid reuse-row">
              <label>
                <span>
                  <Bookmark size={14} /> Templates
                </span>
                <select
                  aria-label="Use template"
                  value={template?.id ?? ""}
                  onChange={(e) => {
                    const t = library.templates.find(
                      (t) => t.id === Number(e.target.value),
                    );
                    if (t) reuse(t);
                  }}
                >
                  <option value="" disabled>
                    {library.templates.length ? "Use template" : "None yet"}
                  </option>
                  {library.templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>
                  <Copy size={14} /> Previous workouts
                </span>
                <select
                  aria-label="Copy workout"
                  value=""
                  onChange={(e) => {
                    const w = library.workouts.find(
                      (w) => w.id === e.target.value,
                    );
                    if (w) reuse(w);
                  }}
                >
                  <option value="" disabled>
                    {library.workouts.length ? "Copy workout" : "None yet"}
                  </option>
                  {library.workouts.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.start.slice(0, 10)} · {w.name} · {originLabel(w)} ·{" "}
                      {w.start.slice(11, 16)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {garmin ? (
              <div>
                <h3>
                  {target.name} · {dateText(target.start)} ·{" "}
                  {duration(target.duration)}
                </h3>
                <small>
                  Save a complete local set list for analysis. The original
                  Garmin recording stays available.
                </small>
              </div>
            ) : (
              <>
                {!attach && (
                  <label>
                    Workout name
                    <input
                      required
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}
                <div className="workout-time">
                  <label>
                    Date
                    <input
                      type="date"
                      required
                      min="1990-01-01"
                      max={today()}
                      value={date}
                      onChange={(e) => {
                        setDate(e.target.value);
                        setChoice("");
                      }}
                    />
                  </label>
                  {!attach && (
                    <>
                      <label>
                        Start time
                        <input
                          type="time"
                          required
                          value={time}
                          onChange={(e) => setTime(e.target.value)}
                        />
                      </label>
                      <label>
                        Minutes
                        <input
                          type="number"
                          min="0.01"
                          max="1440"
                          step="any"
                          inputMode="decimal"
                          required
                          value={minutes}
                          onChange={(e) => setMinutes(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                </div>
                {!!matches.length && (
                  <label>
                    Garmin recorded strength on this day
                    <select
                      required
                      value={attach || (choice === "separate" ? choice : "")}
                      onChange={(e) => setChoice(e.target.value)}
                    >
                      <option value="" disabled>
                        Choose a recording or log separately
                      </option>
                      {matches.map((a) => (
                        <option key={a.id} value={a.id}>
                          Add sets to {a.name} · {a.start.slice(11, 16)}
                        </option>
                      ))}
                      <option value="separate">Log a separate workout</option>
                    </select>
                    {attach && (
                      <small>
                        This list replaces the recorded sets in analysis. The
                        original recording stays available.
                      </small>
                    )}
                  </label>
                )}
              </>
            )}
            <datalist id="exercise-library">
              {names.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <div>
              <h3>Exercises</h3>
              <small>
                BW means bodyweight. Use the three dots for RPE, reps in reserve
                (RIR) or warm-up sets.
              </small>
              {exercises.map((exercise, i) => (
                <Movement
                  key={i}
                  exercise={exercise}
                  index={i}
                  history={history}
                  update={(value) => {
                    setExercises(
                      exercises.map((e, j) => (i === j ? value : e)),
                    );
                    setDirty(true);
                  }}
                  remove={() => {
                    setExercises(exercises.filter((_, j) => i !== j));
                    setDirty(true);
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              className="link self-start"
              onClick={addExercise}
              disabled={exercises.length >= 80}
            >
              <Plus /> Add exercise
            </button>
            <details className="template-tools">
              <summary>
                {template ? "Manage template" : "Save as template"}
              </summary>
              <label>
                Template name
                <input
                  maxLength={100}
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-3 mt-3">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy || !templateName.trim() || !exercises.length}
                  onClick={() => manageTemplate("new")}
                >
                  {template ? "Save as new" : "Save template"}
                </button>
                {template && (
                  <>
                    <button
                      type="button"
                      className="secondary"
                      disabled={
                        busy || !templateName.trim() || !exercises.length
                      }
                      onClick={() => manageTemplate("update")}
                    >
                      Update template
                    </button>
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => manageTemplate("delete")}
                    >
                      Delete template
                    </button>
                  </>
                )}
              </div>
              {message && <small role="status">{message}</small>}
            </details>
            {error && <p role="alert">{error}</p>}
            <div className="flex justify-end gap-3">
              <button type="button" className="secondary" onClick={dismiss}>
                Cancel
              </button>
              <button className="primary" disabled={busy || !exercises.length}>
                {garmin || attach ? "Save exercises" : "Save workout"}
              </button>
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}
