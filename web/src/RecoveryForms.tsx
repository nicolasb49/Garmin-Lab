import { useCallback, useState, type FormEvent } from "react";
import { CalendarCheck, Check } from "lucide-react";
import { Modal } from "./components";
import { api, today } from "./model";
import {
  type CheckIn,
  type Rehab,
  fatigue,
  wellbeing,
  interventions,
} from "./monitoring";
import { useRecovery } from "./useRecovery";
import { Symptoms } from "./Symptoms";

type Editor = { close: () => void; saved: () => void };
const discard = () => confirm("Discard unsaved changes?");
const dateLimits = { min: "1990-01-01" };

export function useCheckIn(initialDay: string, onSaved: () => void) {
  const [day, setDay] = useState(initialDay);
  const path = "check-ins/" + day;
  const { data, error } = useRecovery<CheckIn>(path);
  const [saved, setSaved] = useState<CheckIn>();
  const [draft, setDraft] = useState<CheckIn>();
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const original = saved ?? data;
  const form = draft ?? original;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(original);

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
    setDay(next);
    return true;
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft || !dirty || busy) return;
    setBusy(true);
    setFailure("");
    try {
      // The response includes permanent IDs for observations added in this save.
      setSaved(await api<CheckIn>("recovery/" + path, "PUT", draft));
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

export function CheckInForm({
  editor,
  close,
  onOptionsSaved,
}: {
  editor: ReturnType<typeof useCheckIn>;
  close?: () => void;
  onOptionsSaved?: () => void;
}) {
  const { day, select, form, dirty, busy, error, failure } = editor;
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
            <Symptoms
              items={form.observations}
              onOptionsSaved={onOptionsSaved}
              update={(observations) => change({ observations })}
            />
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
                Save check-in
              </button>
            </div>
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

export function QuickCheckIn({ refresh }: { refresh: () => void }) {
  const [open, setOpen] = useState(false),
    [saved, setSaved] = useState(false);
  return (
    <div className="quick-check">
      <button className="link" onClick={() => setOpen(true)}>
        <CalendarCheck />
        Daily check-in
      </button>
      {saved && (
        <small role="status">
          <Check size={14} /> Saved locally
        </small>
      )}
      {open && (
        <DailyEditor
          initialDay={today()}
          close={() => {
            setOpen(false);
            refresh();
          }}
          saved={() => {
            setOpen(false);
            setSaved(true);
            refresh();
          }}
        />
      )}
    </div>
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
