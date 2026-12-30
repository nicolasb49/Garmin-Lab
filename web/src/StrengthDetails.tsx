import { useState, useEffect } from "react";
import { Copy, Pencil, Plus } from "lucide-react";
import { api, setText, type View, type Activity } from "./model";
import { type Exercise, matchingRecordings } from "./strength";

export type LocalActions = Pick<View, "logStrength" | "activities"> & {
  done: (id?: string) => Promise<void>;
};
export function StrengthDetails({
  activity,
  activities,
  logStrength,
  done,
  journalDirty,
}: LocalActions & { activity: Activity; journalDirty: boolean }) {
  const [exercises, setExercises] = useState<Exercise[]>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const local = activity.origin !== "garmin";
  const manual = activity.origin === "manual";
  const matches = manual
    ? matchingRecordings(activities, activity.start.slice(0, 10))
    : [];
  useEffect(() => {
    let stale = false;
    setError("");
    api<{ exercises: Exercise[] }>("strength/" + activity.id)
      .then((data) => {
        if (!stale) setExercises(data.exercises);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      });
    return () => {
      stale = true;
    };
  }, [activity]);
  async function change(garmin?: Activity) {
    const prompt = garmin
      ? "Use this Garmin recording’s time and name? Your sets and journal will move to the recording and the manual session will be removed."
      : manual
        ? "Delete this manual workout and its journal?"
        : "Remove your local exercise entries and restore the original Garmin data? The journal will stay.";
    if (!confirm(prompt)) return;
    setBusy(true);
    setError("");
    try {
      const path = "strength/" + activity.id;
      if (garmin) await api(path + "/link/" + garmin.id, "POST");
      else await api(path, "DELETE");
      await done(garmin?.id ?? (manual ? undefined : activity.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="workout-detail">
      <div className="section-title">
        <h3>{local ? "Local exercises" : "Garmin exercises"}</h3>
        <div className="flex items-center gap-4">
          {!!exercises?.length && (
            <button
              className="link"
              disabled={busy || journalDirty}
              onClick={() => logStrength({ copy: activity })}
            >
              <Copy />
              Duplicate
            </button>
          )}
          <button
            className="secondary"
            disabled={busy || journalDirty}
            onClick={() => logStrength({ target: activity })}
          >
            {local ? (
              <>
                <Pencil /> Edit workout
              </>
            ) : (
              <>
                <Plus />
                Log exercises
              </>
            )}
          </button>
        </div>
      </div>
      {exercises?.length === 0 && (
        <p>
          {activity.needsSets
            ? "Garmin saved a single incomplete set. This workout counts towards time and frequency. Add the exercises to include sets, reps and volume."
            : "Add your exercises here to keep one session with Garmin’s time and heart rate."}
        </p>
      )}
      {exercises?.map((e, i) => (
        <div className="exercise-summary" key={i}>
          <b>{e.name || "Unidentified exercise"}</b>
          <span>{e.sets.map(setText).join("  /  ")}</span>
          {e.notes && <p>{e.notes}</p>}
        </div>
      ))}
      {!!matches.length && (
        <div className="link-workout">
          <p>
            Same workout? Link your sets to a Garmin recording to count it once.
          </p>
          {matches.map((a) => (
            <button
              key={a.id}
              className="link"
              disabled={busy || journalDirty}
              onClick={() => change(a)}
            >
              Link to {a.name} · {a.start.slice(11, 16)}
            </button>
          ))}
        </div>
      )}
      {local && (
        <button
          className="danger mt-4"
          disabled={busy || journalDirty}
          onClick={() => change()}
        >
          {manual ? "Delete workout" : "Restore Garmin sets"}
        </button>
      )}
      {journalDirty && (
        <small>
          Save your journal and symptom changes before changing workouts.
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
