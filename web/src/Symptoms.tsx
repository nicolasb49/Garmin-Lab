import { useState } from "react";
import { Plus, X } from "lucide-react";
import { today, type Activity } from "./model";
import {
  type Category,
  type Observation,
  type Preferences,
  phases,
  intensity,
  levelLabel,
  phaseLabel,
} from "./monitoring";
import { TrackingOptions } from "./TrackingOptions";
import { useRecovery } from "./useRecovery";

type Props = {
  items: Observation[];
  update: (items: Observation[]) => void;
  activity?: Activity;
};
const nowLocal = () => today() + "T" + new Date().toTimeString().slice(0, 5);

export function Symptoms({ items, update, activity }: Props) {
  const { data, error } = useRecovery<Preferences>("preferences");
  const [options, setOptions] = useState<Preferences>();
  const [manage, setManage] = useState(false);
  const labels = (options ?? data)?.labels ?? [];
  const active = (kind: Category["kind"]) =>
    labels.filter((l) => l.kind === kind && l.active);
  const regions = active("region"),
    symptoms = active("symptom");
  const last = items.at(-1);
  function add() {
    const region = regions.find((l) => l.id === last?.region) ?? regions[0];
    const symptom = symptoms.find((l) => l.id === last?.symptom) ?? symptoms[0];
    const phase = activity
      ? last?.phase === "before"
        ? "during"
        : last?.phase === "during"
          ? "after"
          : last
            ? "delayed"
            : "before"
      : "daily";
    update([
      ...items,
      {
        region: region.id,
        symptom: symptom.id,
        phase,
        level: null,
        notes: "",
        observed_at: phase === "delayed" ? nowLocal() : null,
      },
    ]);
  }
  return (
    <section className="symptom-editor">
      <div className="section-title">
        <h3>{activity ? "Activity symptoms" : "Symptoms"}</h3>
        <button className="link" type="button" onClick={() => setManage(true)}>
          Manage choices
        </button>
      </div>
      <small>
        {activity
          ? "Choose when you noticed it. Use Delayed for a later observation."
          : "Skip unassessed areas. Choose 0 only when you felt no symptoms."}
      </small>
      {items.map((o, i) => {
        function change(patch: Partial<Observation>) {
          update(
            items.map((entry, j) => (j === i ? { ...entry, ...patch } : entry)),
          );
        }
        const option = (kind: Category["kind"]) => (
          <label>
            {kind === "region" ? "Region" : "Symptom"}
            <select
              required
              value={o[kind]}
              onChange={(e) => change({ [kind]: Number(e.target.value) })}
            >
              {labels
                .filter(
                  (l) => l.kind === kind && (l.active || o[kind] === l.id),
                )
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.active ? "" : " (inactive)"}
                  </option>
                ))}
            </select>
          </label>
        );
        return (
          <div key={o.id ?? "new-" + i} className="symptom-entry">
            <div className="observation-fields">
              {option("region")}
              {option("symptom")}
              {activity && (
                <label>
                  Timing
                  <select
                    value={o.phase}
                    onChange={(e) => {
                      const phase = e.target.value as Observation["phase"];
                      change({
                        phase,
                        observed_at: phase === "delayed" ? nowLocal() : null,
                      });
                    }}
                  >
                    {Object.entries(phases)
                      .filter(([k]) => k !== "daily")
                      .map(([k, name]) => (
                        <option value={k} key={k}>
                          {name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label className="intensity">
                Intensity
                <select
                  required
                  value={o.level ?? ""}
                  onChange={(e) =>
                    change({
                      level:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                >
                  <option value="">Select 0–10</option>
                  {intensity.map((_, n) => (
                    <option key={n} value={n}>
                      {levelLabel(n)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {o.phase === "delayed" && (
              <label>
                Observed at
                <input
                  required
                  type="datetime-local"
                  value={o.observed_at?.slice(0, 16) ?? ""}
                  max={nowLocal()}
                  onChange={(e) => change({ observed_at: e.target.value })}
                />
                <small>
                  {phaseLabel(o, activity?.start)} · local time since activity
                  start
                </small>
              </label>
            )}
            <div className="flex gap-2 items-center">
              <input
                maxLength={500}
                aria-label={"Observation note " + (i + 1)}
                placeholder="Optional observation"
                value={o.notes}
                onChange={(e) => change({ notes: e.target.value })}
              />
              <button
                type="button"
                className="icon"
                aria-label={"Remove observation " + (i + 1)}
                onClick={() => update(items.filter((_, j) => i !== j))}
              >
                <X />
              </button>
            </div>
          </div>
        );
      })}
      {error && <p role="alert">{error}</p>}
      {data && (!regions.length || !symptoms.length) && (
        <small>Activate a region and symptom in Manage choices.</small>
      )}
      <button
        type="button"
        className="link mt-3"
        disabled={!regions.length || !symptoms.length || items.length >= 100}
        onClick={add}
      >
        <Plus />
        Add symptom
      </button>
      {manage && (
        <TrackingOptions close={() => setManage(false)} saved={setOptions} />
      )}
    </section>
  );
}
