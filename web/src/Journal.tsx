import { useEffect, useState, type FormEvent } from "react";
import { NotebookPen, Check } from "lucide-react";
import { api, clock, type Activity } from "./model";
import { useLocalData } from "./useRecovery";

type Entry = {
  notes: string;
  rpe: number | null;
  feedback: string;
  tags: string[];
  skipSwimPace?: number[];
};

type Props = {
  activity: Activity;
  changed: (dirty: boolean) => void;
  refresh: () => Promise<void>;
  initiallyOpen?: boolean;
};

type SwimSet = { set: number; offset: number; event: string; value: number };

function SwimExclusions({
  id,
  skipped,
  update,
}: {
  id: string;
  skipped: number[];
  update: (offsets: number[]) => void;
}) {
  const { data: sets, error } = useLocalData<SwimSet[]>(
    "activities/" + id + "/swim-sets",
  );
  if (error) return <p role="alert">{error}</p>;
  if (!sets) return <small>Checking pool sets…</small>;
  if (!sets.length && !skipped.length) return null;
  const all = sets.every((s) => skipped.includes(s.offset));
  return (
    <fieldset className="swim-exclusions">
      <legend>Swim pace trends</legend>
      <small>
        Skip easy swims or sets with fins in pace comparisons, CSS and Insights.
        Training volume and longest sets stay unchanged.
      </small>
      <label>
        <input
          type="checkbox"
          checked={all}
          onChange={() => update(all ? [] : sets.map((s) => s.offset))}
        />
        Exclude the whole swim
      </label>
      {sets.length > 0 && (
        <details>
          <summary>
            Choose individual sets · {skipped.length} of {sets.length} excluded
          </summary>
          <div className="swim-set-list">
            {sets.map((s) => (
              <label key={s.offset}>
                <input
                  type="checkbox"
                  checked={skipped.includes(s.offset)}
                  onChange={(e) =>
                    update(
                      e.target.checked
                        ? [...skipped, s.offset]
                        : skipped.filter((offset) => offset !== s.offset),
                    )
                  }
                />
                <span>
                  Set {s.set} · {s.event}
                </span>
                <span>{clock(s.value)} /100 m</span>
                <small>Start {clock(s.offset)}</small>
              </label>
            ))}
          </div>
        </details>
      )}
    </fieldset>
  );
}

function JournalForm({ activity, changed, refresh }: Props) {
  const id = activity.id;
  const [entry, setEntry] = useState<Entry>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false),
    [skipped, setSkipped] = useState<number[]>([]);
  const url = "activities/" + id + "/journal";
  useEffect(() => {
    let stale = false;
    api<Entry>(url)
      .then((data) => {
        if (!stale) {
          setEntry(data);
          setSkipped(data.skipSwimPace ?? []);
        }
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
        notes: data.get("notes"),
        feedback: data.get("feedback"),
        rpe: Number(data.get("rpe")) || null,
        tags: [...new Set(tags)],
        skipSwimPace: skipped.length ? skipped : undefined,
      });
      setEntry(result);
      changed(false);
      setSaved(true);
      await refresh();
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
      {activity.sport === "swimming" && activity.swimSource === "lengths" && (
        <SwimExclusions id={id} skipped={skipped} update={setSkipped} />
      )}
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
  const [opened, setOpened] = useState(!!props.initiallyOpen);
  return (
    <details
      className="journal"
      open={props.initiallyOpen || undefined}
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
