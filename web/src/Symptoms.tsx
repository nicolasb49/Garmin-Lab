import { useState } from "react";
import { Pencil, Plus, X } from "lucide-react";
import {
  type Category,
  type Complaint,
  type Moment,
  type Observation,
  type Preferences,
  aroundTraining,
  byComplaint,
  dayLevel,
  intensity,
  painStep,
  levelLabel,
  moments,
  pair,
} from "./monitoring";
import { TrackingOptions } from "./TrackingOptions";
import { useRecovery } from "./useRecovery";

type Props = {
  items: Observation[];
  // Opened from a workout: ask about before and after, not about the day.
  workout?: boolean;
  update: (items: Observation[]) => void;
  onOptionsSaved?: () => void;
};
type Change = (item: Observation, patch: Partial<Observation>) => void;
const around: Moment[] = ["before", "after"];

function Scale({
  name,
  label,
  item,
  onChange,
}: {
  name: string;
  label?: string;
  item?: Observation;
  onChange: (level: number | null) => void;
}) {
  const level = item?.level ?? null;
  return (
    <div role="group" aria-label={[name, label].filter(Boolean).join(" · ")}>
      {label && (
        <small className="scale-label">
          <b>{label}</b>{" "}
          {level !== null
            ? levelLabel(level)
            : item?.id && "Will be removed when you save"}
        </small>
      )}
      <div className="intensity-options">
        {intensity.map((text, n) => (
          <button
            key={n}
            type="button"
            title={text}
            aria-label={levelLabel(n)}
            aria-pressed={level === n}
            className={level === n ? "pain-" + painStep(n) : undefined}
            onClick={() => onChange(level === n ? null : n)}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function LabelSelect({
  kind,
  value,
  labels,
  onChange,
}: {
  kind: Category["kind"];
  value: number;
  labels: Category[];
  onChange: (id: number) => void;
}) {
  return (
    <label>
      {kind === "region" ? "Region" : "Symptom"}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {labels
          .filter((l) => l.kind === kind && (l.active || value === l.id))
          .map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {l.active ? "" : " (inactive)"}
            </option>
          ))}
      </select>
    </label>
  );
}

// Everything recorded for one complaint on this day, each rating with its own ID.
function ComplaintRow({
  items,
  labels,
  workout,
  change,
  add,
  remove,
}: {
  items: Observation[];
  labels: Category[];
  workout?: boolean;
  change: Change;
  add: (item: Observation) => void;
  remove: (item: Observation) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(!!workout);
  const { region, symptom } = items[0];
  const name = [region, symptom]
    .map((id) => labels.find((l) => l.id === id)?.name)
    .join(" · ");
  const recorded = items.filter((o) => o.id || o.level !== null);
  const days = items.filter((o) => o.phase === "daily");
  const extra = items.filter((o) => o.phase !== "daily");
  const summary = aroundTraining(extra);
  const day = dayLevel(days);
  const cleared = days.some((o) => o.id && o.level === null);
  // Older entries can hold several ratings for one moment. Show every one of them.
  const phases = (Object.keys(moments) as Moment[]).filter(
    (phase) =>
      phase !== "daily" &&
      (around.includes(phase) || extra.some((o) => o.phase === phase)),
  );
  const scales = open && (
    <div className="training-scales">
      {phases.flatMap((phase) => {
        const rated = extra.filter((o) => o.phase === phase);
        if (!rated.length)
          return (
            <Scale
              key={phase}
              name={name}
              label={moments[phase]}
              onChange={(level) =>
                add({ region, symptom, level, notes: "", phase })
              }
            />
          );
        return rated.map((o, i) => (
          <Scale
            key={i ? phase + i : phase}
            name={name}
            label={moments[phase]}
            item={o}
            onChange={(level) => change(o, { level })}
          />
        ));
      })}
    </div>
  );
  return (
    <fieldset className="symptom-entry">
      <legend className="sr-only">{name}</legend>
      <div className="symptom-heading">
        <b>{name}</b>
        <small>
          {workout && "Day · "}
          {day !== null
            ? levelLabel(day)
            : cleared
              ? "Will be removed when you save"
              : "Not rated"}
        </small>
        {recorded.length > 0 && (
          <button
            type="button"
            className="icon"
            aria-label={"Details for " + name}
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            <Pencil />
          </button>
        )}
      </div>
      {!workout &&
        days.map((o, i) => (
          <Scale
            key={i}
            name={name}
            item={o}
            onChange={(level) => change(o, { level })}
          />
        ))}
      {scales}
      {!open && (
        <button
          type="button"
          className="link training-toggle"
          aria-label={
            (summary ? "Edit " + summary : "Add before or after training") +
            " for " +
            name
          }
          onClick={() => setOpen(true)}
        >
          {summary ? <Pencil /> : <Plus />}
          {summary || "Before / after training"}
        </button>
      )}
      {!editing &&
        recorded.map((o, i) => o.notes && <small key={i}>{o.notes}</small>)}
      {editing &&
        recorded.map((o, i) => (
          <div key={i} className="observation-details">
            <div className="observation-fields">
              {(["region", "symptom"] as const).map((kind) => (
                <LabelSelect
                  key={kind}
                  kind={kind}
                  value={o[kind]}
                  labels={labels}
                  onChange={(id) => change(o, { [kind]: id })}
                />
              ))}
              <label className="moment">
                When
                <select
                  value={o.phase}
                  onChange={(e) =>
                    change(o, { phase: e.target.value as Moment })
                  }
                >
                  {(Object.keys(moments) as Moment[])
                    .filter((phase) =>
                      ["daily", ...around, o.phase].includes(phase),
                    )
                    .map((phase) => (
                      <option key={phase} value={phase}>
                        {moments[phase]}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div className="flex gap-2 items-center">
              <b>{o.level ?? "–"}/10</b>
              <input
                maxLength={500}
                aria-label={`Note for ${name}, ${moments[o.phase]}`}
                placeholder="Optional observation"
                value={o.notes}
                onChange={(e) => change(o, { notes: e.target.value })}
              />
              <button
                type="button"
                className="icon"
                aria-label={`Remove ${name}, ${moments[o.phase]}`}
                onClick={() => remove(o)}
              >
                <X />
              </button>
            </div>
          </div>
        ))}
    </fieldset>
  );
}

function AddSymptom({
  labels,
  taken,
  add,
}: {
  labels: Category[];
  taken: Set<string>;
  add: (complaint: Complaint) => void;
}) {
  const active = (kind: Category["kind"]) =>
    labels.filter((l) => l.kind === kind && l.active);
  const free = active("symptom")
    .flatMap((s) =>
      active("region").map((r) => ({ region: r.id, symptom: s.id })),
    )
    .find((o) => !taken.has(pair(o)));
  const [chosen, choose] = useState<Complaint>();
  if (!active("region").length || !active("symptom").length)
    return <small>Activate a region and symptom in Manage choices.</small>;
  if (!chosen)
    return (
      <button
        type="button"
        className="link mt-3"
        disabled={!free}
        onClick={() => choose(free)}
      >
        <Plus />
        Add symptom
      </button>
    );
  const listed = taken.has(pair(chosen));
  return (
    <div className="symptom-entry">
      <div className="observation-fields">
        {(["region", "symptom"] as const).map((kind) => (
          <LabelSelect
            key={kind}
            kind={kind}
            value={chosen[kind]}
            labels={labels}
            onChange={(id) => choose({ ...chosen, [kind]: id })}
          />
        ))}
        <button
          type="button"
          className="secondary moment"
          disabled={listed}
          onClick={() => {
            add(chosen);
            choose(undefined);
          }}
        >
          {listed ? "Already listed" : "Add"}
        </button>
      </div>
    </div>
  );
}

export function Symptoms({ items, workout, update, onOptionsSaved }: Props) {
  const { data, error } = useRecovery<Preferences>("preferences");
  const [options, setOptions] = useState<Preferences>();
  const [manage, setManage] = useState(false);
  const labels = (options ?? data)?.labels ?? [];
  const groups = byComplaint(items);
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
      {data &&
        groups.map((group) => (
          <ComplaintRow
            key={pair(group[0])}
            items={group}
            labels={labels}
            workout={workout}
            change={(item, patch) =>
              update(items.map((o) => (o === item ? { ...o, ...patch } : o)))
            }
            add={(item) => update([...items, item])}
            remove={(item) => update(items.filter((o) => o !== item))}
          />
        ))}
      {error && <p role="alert">{error}</p>}
      {data && items.length < 100 && (
        <AddSymptom
          labels={labels}
          taken={new Set(items.map(pair))}
          add={(complaint) =>
            update([
              ...items,
              { ...complaint, level: null, notes: "", phase: "daily" },
            ])
          }
        />
      )}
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
