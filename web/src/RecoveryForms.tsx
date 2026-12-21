import { useState, type FormEvent } from "react";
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
function CheckInForm({
  initial,
  day,
  update,
  close,
  saved,
}: Editor & {
  initial: CheckIn;
  day: string;
  update: (data: CheckIn) => void;
}) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  function change(patch: Partial<CheckIn>) {
    const next = { ...form, ...patch };
    setForm(next);
    update(next);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("recovery/check-ins/" + day, "PUT", form);
      saved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="form check-in" onSubmit={submit}>
      {(["wellbeing", "fatigue"] as const).map((key) => (
        <fieldset key={key}>
          <legend>
            {key === "wellbeing" ? "Physical wellbeing" : "Fatigue"}
          </legend>
          <div className="rating-options">
            {(key === "wellbeing" ? wellbeing : fatigue).map((text, i) => (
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
            ))}
          </div>
        </fieldset>
      ))}
      <Symptoms
        items={form.observations}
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
      {error && <p role="alert">{error}</p>}
      <div className="flex items-center justify-end gap-3 flex-wrap">
        <button type="button" onClick={close} className="secondary">
          Cancel
        </button>
        <button disabled={busy} className="primary">
          Save check-in
        </button>
      </div>
    </form>
  );
}

export function DailyEditor({
  initialDay,
  close,
  saved,
}: Editor & { initialDay: string }) {
  const [day, setDay] = useState(initialDay);
  const { data, error } = useRecovery<CheckIn>("check-ins/" + day);
  const [dirty, setDirty] = useState(false);
  const dismiss = () => {
    if (!dirty || discard()) close();
  };
  return (
    <Modal close={dismiss}>
      <div className="check-in-heading">
        <h2>Daily check-in</h2>
        <input
          type="date"
          aria-label="Check-in date"
          {...dateLimits}
          max={today()}
          value={day}
          onChange={(e) => {
            if (
              e.target.value &&
              e.target.validity.valid &&
              (!dirty || discard())
            ) {
              setDay(e.target.value);
              setDirty(false);
            }
          }}
        />
      </div>
      <small>Everything is optional. Tap a rating again to clear it.</small>
      {data ? (
        <CheckInForm
          key={day}
          initial={data}
          day={day}
          close={dismiss}
          update={(next) =>
            setDirty(JSON.stringify(next) !== JSON.stringify(data))
          }
          saved={saved}
        />
      ) : (
        <p role={error ? "alert" : undefined}>{error || "Loading check-in…"}</p>
      )}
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
