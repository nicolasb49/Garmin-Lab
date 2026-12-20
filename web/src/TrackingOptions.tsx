import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ArrowDown, Plus, X } from "lucide-react";
import { api } from "./model";
import { Modal } from "./components";
import type { Preferences, Category } from "./monitoring";
import { useRecovery } from "./useRecovery";

type Props = { close: () => void; saved?: (data: Preferences) => void };
export function TrackingOptions(props: Props) {
  const { data, error } = useRecovery<Preferences>("preferences");
  // The chooser can open inside a symptom form or check-in. Keep forms separate.
  return createPortal(
    data ? (
      <OptionsForm {...props} initial={data} />
    ) : (
      <Modal close={props.close}>
        <p>{error || "Loading preferences…"}</p>
      </Modal>
    ),
    document.body,
  );
}

function OptionsForm({
  initial,
  close,
  saved,
}: Props & { initial: Preferences }) {
  const [goals, setGoals] = useState(initial.goals);
  const [labels, setLabels] = useState<
    (Omit<Category, "id"> & { id?: number })[]
  >(initial.labels);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  function dismiss() {
    const changed = goals !== initial.goals || labels !== initial.labels;
    if (!busy && (!changed || confirm("Discard changes to tracking options?")))
      close();
  }
  function move(i: number, by: number) {
    const next = [...goals];
    next.splice(i + by, 0, ...next.splice(i, 1));
    setGoals(next);
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const result = await api<Preferences>("recovery/preferences", "PUT", {
        goals,
        labels,
      });
      saved?.(result);
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal close={dismiss}>
      <form
        className="form tracking-options"
        onSubmit={submit}
        onChange={(e) => e.stopPropagation()}
      >
        <h2>Training priorities & tracking</h2>
        <div>
          <h3>Training priorities</h3>
          <small>
            Your first priority appears in Recovery. Reorder as your goals
            change.
          </small>
          {goals.map((goal, i) => (
            <div className="option-row" key={i}>
              <span>{i + 1}</span>
              <textarea
                rows={2}
                required
                maxLength={180}
                value={goal}
                aria-label={"Priority " + (i + 1)}
                onChange={(e) =>
                  setGoals(goals.map((g, j) => (j === i ? e.target.value : g)))
                }
              />
              <button
                type="button"
                className="icon"

                aria-label={"Move priority " + (i + 1) + " up"}
                disabled={!i}
                onClick={() => move(i, -1)}
              >
                <ArrowUp />
              </button>
              <button
                type="button"
                className="icon"

                aria-label={"Move priority " + (i + 1) + " down"}
                disabled={i === goals.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                type="button"
                className="icon"

                aria-label={"Remove priority " + (i + 1)}
                onClick={() => setGoals(goals.filter((_, j) => j !== i))}
              >
                <X />
              </button>
            </div>
          ))}
          <button
            className="link mt-3"
            type="button"

            disabled={goals.length >= 30}
            onClick={() => setGoals([...goals, ""])}
          >
            <Plus />
            Add priority
          </button>
        </div>
        <small>
          Renaming updates the label throughout your history. Switch off Active
          to hide a choice from new entries.
        </small>
        {(["region", "symptom"] as const).map((kind) => (
          <div key={kind}>
            <h3>{kind === "region" ? "Body regions" : "Symptoms"}</h3>
            {labels.map(
              (item, i) =>
                item.kind === kind && (
                  <div key={i} className="option-row">
                    <input
                      required
                      aria-label={
                        (kind === "region" ? "Region" : "Symptom") +
                        " name " +
                        (i + 1)
                      }
                      maxLength={60}
                      value={item.name}
                      onChange={(e) =>
                        setLabels(
                          labels.map((l, j) =>
                            j === i ? { ...l, name: e.target.value } : l,
                          ),
                        )
                      }
                    />
                    {item.id ? (
                      <label>
                        <input
                          type="checkbox"
                          aria-label={"Active " + item.name}
                          checked={item.active}
                          onChange={(e) =>
                            setLabels(
                              labels.map((l, j) =>
                                j === i
                                  ? { ...l, active: e.target.checked }
                                  : l,
                              ),
                            )
                          }
                        />
                        Active
                      </label>
                    ) : (
                      <button
                        className="icon"
                        type="button"
                        aria-label={"Remove new " + kind}
                        onClick={() =>
                          setLabels(labels.filter((_, j) => j !== i))
                        }
                      >
                        <X />
                      </button>
                    )}
                  </div>
                ),
            )}
            <button
              className="link mt-3"
              type="button"

              disabled={labels.length >= 200}
              onClick={() =>
                setLabels([...labels, { name: "", active: true, kind }])
              }
            >
              <Plus />
              Add {kind}
            </button>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" className="secondary" onClick={dismiss}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            Save preferences
          </button>
        </div>
      </form>
    </Modal>
  );
}
