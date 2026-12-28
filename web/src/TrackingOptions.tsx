import { useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, ArrowDown, Plus, X } from "lucide-react";
import { api } from "./model";
import { Modal } from "./components";
import type { Preferences, Category } from "./monitoring";
import { useRecovery } from "./useRecovery";
import type { GoalMeasures } from "./overviewData";

type Props = { close: () => void; saved?: (data: Preferences) => void };
type Options = Preferences & {
  focus: Record<string, string>;
  suggestions: Record<string, string>;
  topics: Record<string, string>;
  measures: GoalMeasures;
  exercises: string[];
};
export function usePriorities(version = 0) {
  return useRecovery<Options>("preferences?editor=true", version);
}

export function TrackingOptions(props: Props) {
  const { data, error } = usePriorities();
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

function OptionsForm({ initial, close, saved }: Props & { initial: Options }) {
  const original = useMemo(
    () =>
      initial.goals.map((goal) => ({
        goal,
        area: Object.hasOwn(initial.focus, goal) ? initial.focus[goal] : "",
      })),
    [initial],
  );
  const [goals, setGoals] = useState(original);
  const [labels, setLabels] = useState<
    (Omit<Category, "id"> & { id?: number })[]
  >(initial.labels);
  const stored = initial.measures;
  const originalDistance = String(stored.swimDistance ?? ""),
    originalExercise = stored.strengthExercise ?? "";
  const [distance, setDistance] = useState(originalDistance),
    [exercise, setExercise] = useState(originalExercise);
  const exercises =
    originalExercise && !initial.exercises.includes(originalExercise)
      ? [originalExercise, ...initial.exercises]
      : initial.exercises;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  function dismiss() {
    const changed =
      goals !== original ||
      labels !== initial.labels ||
      distance !== originalDistance ||
      exercise !== originalExercise;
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
        goals: goals.map(({ goal }) => goal.trim()),
        focus: Object.fromEntries(
          goals
            .filter((g) => g.area)
            .map(({ goal, area }) => [goal.trim(), area]),
        ),
        labels,
        measures: {
          swimDistance: distance ? Number(distance) : null,
          strengthExercise: exercise || null,
        },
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
          <h3>Season focus</h3>
          <small>
            The first priority sets your season focus. Choose an analysis area
            for each goal or let the app suggest one from the text. Reorder
            goals to change the emphasis in Overview, Training review and
            Insights.
          </small>
          {goals.map(({ goal, area }, i) => (
            <div className="option-row priority-row" key={i}>
              <span>{i + 1}</span>
              <div>
                <textarea
                  rows={2}
                  required
                  maxLength={200}
                  value={goal}
                  aria-label={"Priority " + (i + 1)}
                  onChange={(e) =>
                    setGoals(
                      goals.map((g, j) =>
                        j === i ? { ...g, goal: e.target.value } : g,
                      ),
                    )
                  }
                />
                <select
                  aria-label={"Analysis area for priority " + (i + 1)}
                  value={area}
                  onChange={(e) =>
                    setGoals(
                      goals.map((g, j) =>
                        j === i ? { ...g, area: e.target.value } : g,
                      ),
                    )
                  }
                >
                  <option value="">
                    Automatic
                    {Object.hasOwn(initial.suggestions, goal)
                      ? " · " + initial.topics[initial.suggestions[goal]]
                      : " from goal text"}
                  </option>
                  {Object.entries(initial.topics).map(([key, title]) => (
                    <option key={key} value={key}>
                      {title}
                    </option>
                  ))}
                </select>
              </div>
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

            disabled={goals.length >= 31}
            onClick={() => setGoals([...goals, { goal: "", area: "" }])}
          >
            <Plus />
            Add priority
          </button>
        </div>
        <div>
          <h3>Optional measures</h3>
          <small>
            These only choose what is shown. They don’t score a goal.
          </small>
          <label>
            Continuous freestyle distance (m)
            <input
              type="number"
              min={50}
              max={20000}
              step={1}
              placeholder="No target"
              value={distance}
              onChange={(e) => setDistance(e.target.value)}
            />
          </label>
          <label>
            Strength exercise to follow
            <select
              value={exercise}
              onChange={(e) => setExercise(e.target.value)}
            >
              <option value="">Automatic · best covered</option>
              {exercises.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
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
        <div className="preferences-actions flex justify-end gap-3">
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
