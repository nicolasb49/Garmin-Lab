import { useEffect, useState, type FormEvent } from "react";
import { NotebookPen, Check } from "lucide-react";
import { Symptoms } from "./Symptoms";
import type { Observation } from "./monitoring";
import { api, type Activity } from "./model";

type Entry = {
  observations?: Observation[];
  notes: string;
  rpe: number | null;
  feedback: string;
  tags: string[];
};

type Props = {
  expanded?: boolean;
  activity: Activity;
  changed: (dirty: boolean) => void;
};
function JournalForm({ activity, changed, expanded }: Props) {
  const id = activity.id;
  const [entry, setEntry] = useState<Entry>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  const url = "activities/" + id + "/journal";
  useEffect(() => {
    let stale = false;
    api<Entry>(url)
      .then((data) => {
        if (!stale) setEntry(data);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [url]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const tags = String(data.get("tags"))
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    setError("");
    setBusy(true);
    try {
      const result = await api<Entry>(url, "PUT", {
        observations: entry?.observations,
        notes: data.get("notes"),
        feedback: data.get("feedback"),
        rpe: Number(data.get("rpe")) || null,
        tags: [...new Set(tags)],
      });
      setEntry(result);
      changed(false);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!entry)
    return (
      <p role={error ? "alert" : undefined}>{error || "Loading journal…"}</p>
    );
  return (
    <form
      className="form"
      onSubmit={save}
      onChange={() => {
        setSaved(false);
        changed(true);
      }}
    >
      <div className="grid gap-2">
        <label htmlFor={"notes-" + id}>Training notes</label>
        <textarea
          id={"notes-" + id}
          name="notes"
          maxLength={8000}
          rows={3}
          defaultValue={entry.notes}
          placeholder="What did you work on?"
        />
      </div>
      <div className="journal-row">
        <label>
          Session RPE (1–10)
          <input
            name="rpe"
            type="number"
            inputMode="decimal"
            min="1"
            max="10"
            step="any"
            defaultValue={entry.rpe ?? ""}
          />
        </label>
        <label>
          Session feedback
          <input
            name="feedback"
            maxLength={1000}
            defaultValue={entry.feedback}
            placeholder="How did it feel?"
          />
        </label>
      </div>
      <label>
        Tags, separated by commas
        <input
          name="tags"
          defaultValue={entry.tags.join(", ")}
          placeholder="Morning, outdoors"
        />
      </label>
      <details className="journal-symptoms" open={expanded}>
        <summary>
          Symptoms before, during & after
          {entry.observations?.length ? " · " + entry.observations.length : ""}
        </summary>
        <Symptoms
          activity={activity}
          items={entry.observations ?? []}
          update={(observations) => {
            setEntry({ ...entry, observations });
            changed(true);
            setSaved(false);
          }}
        />
      </details>
      {error && <p role="alert">{error}</p>}
      <div className="flex items-center gap-3">
        <button className="primary" disabled={busy}>
          Save journal
        </button>
        {saved ? (
          <span className="flex items-center gap-1" role="status">
            <Check size={16} />
            Saved locally
          </span>
        ) : (
          <small>Optional · Stored on this device</small>
        )}
      </div>
    </form>
  );
}

export function Journal(props: Props) {
  const [opened, setOpened] = useState(!!props.expanded);
  return (
    <details
      className="journal"
      open={props.expanded}
      onToggle={(e) => {
        if (e.currentTarget.open) setOpened(true);
      }}
    >
      <summary>
        <NotebookPen size={16} /> Training journal
      </summary>
      {opened && <JournalForm {...props} />}
    </details>
  );
}
