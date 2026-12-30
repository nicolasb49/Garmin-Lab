import { useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import {
  type Category,
  type Moment,
  type Observation,
  type Preferences,
  intensity,
  levelLabel,
  moments,
  momentsFor,
  pair,
} from "./monitoring";
import { TrackingOptions } from "./TrackingOptions";
import { useRecovery } from "./useRecovery";

type Props = {
  items: Observation[];
  moment: Moment;
  choose: (moment: Moment) => void;
  update: (items: Observation[]) => void;
  onOptionsSaved?: () => void;
};

function SymptomRow({
  item,
  labels,
  open,
  change,
  remove,
}: {
  item: Observation;
  labels: Category[];
  open: boolean;
  change: (patch: Partial<Observation>) => void;
  remove: () => void;
}) {
  const [editing, setEditing] = useState(open);
  const name =
    labels.find((l) => l.id === item.region)?.name +
    " · " +
    labels.find((l) => l.id === item.symptom)?.name;
  const option = (kind: Category["kind"]) => (
    <label>
      {kind === "region" ? "Region" : "Symptom"}
      <select
        value={item[kind]}
        onChange={(e) => change({ [kind]: Number(e.target.value) })}
      >
        {labels
          .filter((l) => l.kind === kind && (l.active || item[kind] === l.id))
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
    <fieldset className="symptom-entry">
      <legend className="sr-only">{name}</legend>
      <div className="symptom-heading">
        <b>{name}</b>
        <small>
          {item.level !== null
            ? levelLabel(item.level)
            : item.id
              ? "Will be removed when you save"
              : "Not rated"}
        </small>
        <button
          type="button"
          className="icon"
          aria-label={"Details for " + name}
          aria-expanded={editing}
          onClick={() => setEditing(!editing)}
        >
          <Pencil />
        </button>
      </div>
      <div className="intensity-options">
        {intensity.map((text, n) => (
          <button
            key={n}
            type="button"
            title={text}
            aria-label={levelLabel(n)}
            aria-pressed={item.level === n}
            onClick={() => change({ level: item.level === n ? null : n })}
          >
            {n}
          </button>
        ))}
      </div>
      {!editing && item.notes && <small>{item.notes}</small>}
      {editing && (
        <>
          <div className="observation-fields">
            {option("region")}
            {option("symptom")}
            <label className="moment">
              When
              <select
                value={item.phase}
                onChange={(e) => change({ phase: e.target.value as Moment })}
              >
                {momentsFor([item]).map((phase) => (
                  <option key={phase} value={phase}>
                    {moments[phase]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2 items-center">
            <input
              maxLength={500}
              aria-label={"Note for " + name}
              placeholder="Optional observation"
              value={item.notes}
              onChange={(e) => change({ notes: e.target.value })}
            />
            <button
              type="button"
              className="icon"
              aria-label={"Remove " + name}
              onClick={remove}
            >
              <X />
            </button>
          </div>
        </>
      )}
    </fieldset>
  );
}

export function Symptoms({
  items,
  moment,
  choose,
  update,
  onOptionsSaved,
}: Props) {
  const { data, error } = useRecovery<Preferences>("preferences");
  const [options, setOptions] = useState<Preferences>();
  const [manage, setManage] = useState(false);
  const [added, setAdded] = useState<number>();
  const labels = (options ?? data)?.labels ?? [];
  const active = (kind: Category["kind"]) =>
    labels.filter((l) => l.kind === kind && l.active);
  const regions = active("region"),
    symptoms = active("symptom");
  const rated = (phase: Moment) =>
    items.filter((o) => o.phase === phase && o.level !== null).length;
  function add() {
    const taken = new Set(
      items.filter((o) => o.phase === moment).map((o) => pair(o)),
    );
    const choices = symptoms.flatMap((s) =>
      regions.map((r) => ({ region: r.id, symptom: s.id })),
    );
    const next = choices.find((o) => !taken.has(pair(o))) ?? choices[0];
    setAdded(items.length);
    update([...items, { ...next, level: null, notes: "", phase: moment }]);
  }
  return (
    <section className="symptom-editor">
      <div className="section-title">
        <h3>Symptoms</h3>
        <button className="link" type="button" onClick={() => setManage(true)}>
          Manage choices
        </button>
      </div>
      <small>
        Skip unassessed areas. Choose 0 only when you felt no symptoms.
      </small>
      <div className="moment-options" role="group" aria-label="When (optional)">
        {momentsFor(items).map((phase) => (
          <button
            key={phase}
            type="button"
            aria-pressed={moment === phase}
            onClick={() => choose(phase)}
          >
            {moments[phase]}
            {rated(phase) > 0 && (
              <span aria-label={rated(phase) + " rated"}>{rated(phase)}</span>
            )}
          </button>
        ))}
      </div>
      {data &&
        items.map(
          (o, i) =>
            o.phase === moment && (
              <SymptomRow
                key={o.id ?? "new-" + i}
                item={o}
                open={!o.id && i === added}
                labels={labels}
                change={(patch) => {
                  update(
                    items.map((entry, j) =>
                      j === i ? { ...entry, ...patch } : entry,
                    ),
                  );
                  if (patch.phase) choose(patch.phase);
                }}
                remove={() => update(items.filter((_, j) => i !== j))}
              />
            ),
        )}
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
        <TrackingOptions
          close={() => setManage(false)}
          saved={(data) => {
            setOptions(data);
            onOptionsSaved?.();
          }}
        />
      )}
    </section>
  );
}
