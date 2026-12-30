import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Activity, Check } from "lucide-react";
import { Modal } from "./components";
import { api, today } from "./model";
import {
  type CheckIn,
  type Complaint,
  type Moment,
  type Rehab,
  fatigue,
  wellbeing,
  interventions,
  symptomChanges,
  withUsual,
} from "./monitoring";
import { useRecovery } from "./useRecovery";
import { Symptoms } from "./Symptoms";

type Editor = { close: () => void; saved: () => void };
const discard = () => confirm("Discard unsaved changes?");
const dateLimits = { min: "1990-01-01" };

type Resource = "check-ins" | "symptoms";
const body = (form: CheckIn, saved: CheckIn) => ({
  ...form,
  ...symptomChanges(form.observations, saved.observations),
});

// "symptoms" edits a day's ratings alone and leaves the rest of its check-in as it is.
export function useCheckIn(
  initialDay: string,
  onSaved: () => void,
  resource: Resource = "check-ins",
  initialMoment?: Moment,
) {
  const [day, setDay] = useState(initialDay);
  const path = resource + "/" + day;
  const { data, error } = useRecovery<CheckIn>(path);
  const [options, setOptions] = useState(0);
  const usual = useRecovery<Complaint[]>("usual-symptoms/" + day, options);
  const [chosen, setMoment] = useState(initialMoment);
  const [saved, setSaved] = useState<CheckIn>();
  const [draft, setDraft] = useState<CheckIn>();
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const original = saved ?? data;
  const moment = chosen ?? original?.observations[0]?.phase ?? "daily";
  const current = draft ?? original;
  // Without the suggestions the form still works, with rows added by hand.
  const form = current &&
    (usual.data || usual.error) && {
      ...current,
      observations: withUsual(current.observations, usual.data ?? [], moment),
    };
  const dirty =
    !!draft &&
    !!original &&
    (JSON.stringify(body(draft, original)) !==
      JSON.stringify(body(original, original)) ||
      draft.observations.some((o) => o.level === null && o.notes));

  function reset() {
    setDraft(undefined);
    setFailure("");
  }
  const canLeave = useCallback(
    () => !busy && (!dirty || discard()),
    [busy, dirty],
  );
  function select(next: string) {
    if (day === next) return true;
    if (!canLeave()) return false;
    reset();
    setSaved(undefined);
    setMoment(initialMoment);
    setDay(next);
    return true;
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || !original || !dirty || busy) return;
    if (draft.observations.some((o) => !o.id && o.level === null && o.notes)) {
      setFailure(
        "Choose 0–10 for each symptom with a note, or clear the note.",
      );
      return;
    }
    const changes = body(draft, original);
    const gone = changes.removed.length;
    if (
      gone &&
      !confirm(`Remove ${gone} saved symptom rating${gone > 1 ? "s" : ""}?`)
    )
      return;
    setBusy(true);
    setFailure("");
    try {
      // The response includes permanent IDs for observations added in this save.
      setSaved(await api<CheckIn>("recovery/" + path, "PUT", changes));
      reset();
      onSaved();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return {
    day,
    select,
    form,
    setDraft,
    moment,
    setMoment,
    optionsSaved: () => setOptions((n) => n + 1),
    saved,
    dirty,
    busy,
    error,
    failure,
    submit,
    reset,
    canLeave,
  };
}

type CheckInEditor = ReturnType<typeof useCheckIn>;

function SymptomFields({
  editor,
  onOptionsSaved,
}: {
  editor: CheckInEditor;
  onOptionsSaved?: () => void;
}) {
  const { form, moment, setMoment, setDraft } = editor;
  if (!form) return null;
  return (
    <Symptoms
      items={form.observations}
      moment={moment}
      choose={setMoment}
      onOptionsSaved={() => {
        editor.optionsSaved();
        onOptionsSaved?.();
      }}
      update={(observations) => setDraft({ ...form, observations })}
    />
  );
}

function SaveActions({
  editor,
  close,
  label,
}: {
  editor: CheckInEditor;
  close?: () => void;
  label: string;
}) {
  const { dirty, busy, failure } = editor;
  return (
    <>
      {failure && <p role="alert">{failure}</p>}
      <div className="check-in-actions flex items-center justify-end gap-3 flex-wrap">
        {editor.saved && !dirty && (
          <span className="flex items-center gap-1" role="status">
            <Check size={14} /> <small>Saved locally</small>
          </span>
        )}
        {(close || dirty) && (
          <button
            type="button"
            onClick={close ?? editor.reset}
            className="secondary"
          >
            Cancel
          </button>
        )}
        <button disabled={!dirty || busy} className="primary">
          {label}
        </button>
      </div>
    </>
  );
}

function WorkoutSymptomForm({
  day,
  changed,
  onSaved,
}: {
  day: string;
  changed: (dirty: boolean) => void;
  onSaved: () => void;
}) {
  const editor = useCheckIn(day, onSaved, "symptoms", "after");
  const { form, dirty, busy, error } = editor;
  useEffect(() => changed(dirty), [dirty]);
  if (!form)
    return (
      <p role={error ? "alert" : undefined}>{error || "Loading symptoms…"}</p>
    );
  return (
    <form onSubmit={editor.submit}>
      <fieldset className="form check-in" disabled={busy}>
        <SymptomFields editor={editor} />
        <SaveActions editor={editor} label="Save symptoms" />
      </fieldset>
    </form>
  );
}

// Ratings belong to the day. The workout only opens the form at the right moment.
export function WorkoutSymptoms(
  props: Parameters<typeof WorkoutSymptomForm>[0],
) {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="journal"
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
      }}
    >
      <summary>
        <Activity size={16} /> Symptoms that day
      </summary>
      {opened && <WorkoutSymptomForm {...props} />}
    </details>
  );
}

export function CheckInForm({
  editor,
  close,
  onOptionsSaved,
}: {
  editor: CheckInEditor;
  close?: () => void;
  onOptionsSaved?: () => void;
}) {
  const { day, select, form, busy, error } = editor;
  const now = today();
  function change(patch: Partial<CheckIn>) {
    if (form) editor.setDraft({ ...form, ...patch });
  }
  return (
    <>
      <div className="check-in-heading">
        <h2>
          {close ? "Daily check-in" : day === now ? "Today" : "Edit check-in"}
        </h2>
        <div className="review-range">
          {day !== now && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => select(now)}
            >
              Today
            </button>
          )}
          <input
            type="date"
            aria-label="Check-in date"
            {...dateLimits}
            max={now}
            value={day}
            disabled={busy}
            onChange={(e) => {
              if (e.target.value && e.target.validity.valid)
                select(e.target.value);
            }}
          />
        </div>
      </div>
      <small>Everything is optional. Tap a rating again to clear it.</small>
      {form ? (
        <form onSubmit={editor.submit}>
          <fieldset className="form check-in" disabled={busy}>
            {(["wellbeing", "fatigue"] as const).map((key) => (
              <fieldset key={key}>
                <legend>
                  {key === "wellbeing" ? "Physical wellbeing" : "Fatigue"}
                </legend>
                <div className="rating-options">
                  {(key === "wellbeing" ? wellbeing : fatigue).map(
                    (text, i) => (
                      <button
                        key={text}
                        type="button"
                        aria-pressed={form[key] === i + 1}
                        onClick={() =>
                          change({ [key]: form[key] === i + 1 ? null : i + 1 })
                        }
                      >
                        {text}
                      </button>
                    ),
                  )}
                </div>
              </fieldset>
            ))}
            <SymptomFields editor={editor} onOptionsSaved={onOptionsSaved} />
            <label>
              Notes
              <textarea
                maxLength={3000}
                placeholder="Anything else you noticed?"
                rows={2}
                value={form.notes}
                onChange={(e) => change({ notes: e.target.value })}
              />
            </label>
            <SaveActions editor={editor} close={close} label="Save check-in" />
          </fieldset>
        </form>
      ) : (
        <p role={error ? "alert" : undefined}>{error || "Loading check-in…"}</p>
      )}
    </>
  );
}

export function DailyEditor({
  initialDay,
  close,
  saved,
}: Editor & { initialDay: string }) {
  const editor = useCheckIn(initialDay, saved);
  function dismiss() {
    if (editor.canLeave()) close();
  }
  return (
    <Modal close={dismiss}>
      <CheckInForm editor={editor} close={dismiss} />
    </Modal>
  );
}

export function RehabEditor({
  initial,
  close,
  saved,
}: Editor & { initial: Rehab }) {
  const [form, setForm] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const endpoint = "recovery/rehab" + (initial.id ? "/" + initial.id : "");
  const dismiss = () => {
    if (form === initial || discard()) close();
  };
  async function save(remove = false) {
    if (remove && !confirm("Delete this rehab entry?")) return;
    setBusy(true);
    try {
      const { id, ...body } = form;
      await api(
        endpoint,
        remove ? "DELETE" : id ? "PUT" : "POST",
        remove ? undefined : body,
      );
      saved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal close={dismiss}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <h2>{initial.id ? "Edit rehab" : "Log rehab"}</h2>
        <label>
          Type
          <select
            value={form.kind}
            onChange={(e) =>
              setForm({ ...form, kind: e.target.value as Rehab["kind"] })
            }
          >
            {Object.entries(interventions).map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <div className="formgrid">
          <label>
            Date
            <input
              type="date"
              required
              {...dateLimits}
              max={today()}
              value={form.day}
              onChange={(e) => setForm({ ...form, day: e.target.value })}
            />
          </label>
          <label>
            Minutes (optional)
            <input
              type="number"
              min={1}
              max={1440}
              inputMode="numeric"
              value={form.minutes ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  minutes: e.target.value ? Number(e.target.value) : null,
                })
              }
            />
          </label>
        </div>
        <label>
          Notes and observations
          <textarea
            rows={4}
            maxLength={3000}
            value={form.notes}
            placeholder="Exercises, treatment or how you felt"
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        <small>Rehab entries are kept separate from training totals.</small>
        {error && <p role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3 justify-end">
          {initial.id && (
            <button
              type="button"
              className="danger mr-auto"
              disabled={busy}
              onClick={() => save(true)}
            >
              Delete entry
            </button>
          )}
          <button type="button" className="secondary" onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save rehab
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ExistingRehab({ id, ...actions }: Editor & { id: number }) {
  const { data, error } = useRecovery<Rehab>("rehab/" + id);
  return data ? (
    <RehabEditor initial={data} {...actions} />
  ) : (
    <Modal close={actions.close}>
      <p>{error || "Loading entry…"}</p>
    </Modal>
  );
}
