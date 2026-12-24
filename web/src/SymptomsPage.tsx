import { useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, FileText, Pencil } from "lucide-react";
import { api, dateText, plus, today } from "./model";
import {
  type History,
  type Observation,
  pairName,
  levelLabel,
} from "./monitoring";
import { useRecovery } from "./useRecovery";
import { Symptoms } from "./Symptoms";

export function SymptomsPage() {
  const now = today();
  const editor = useRef<HTMLElement>(null);
  const [day, setDay] = useState(today);
  const [revision, refresh] = useState(0);
  const history = useRecovery<History>(
    "history?start=" + plus(now, -27) + "&end=" + now,
    revision,
  );
  const path = "symptoms/" + day;
  const { data, error } = useRecovery<Observation[]>(path);
  const [saved, setSaved] = useState<Observation[]>();
  const [draft, setDraft] = useState<Observation[]>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const items = draft ?? saved ?? data;
  function select(date: string) {
    if (busy) return;
    if (day !== date && draft && !confirm("Discard unsaved changes?")) return;
    editor.current?.scrollIntoView({ block: "nearest" });
    if (day === date) return;
    setDay(date);
    setDraft(undefined);
    setSaved(undefined);
    setFailure("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setFailure("");
    try {
      setSaved(await api<Observation[]>("recovery/" + path, "PUT", draft));
      setDraft(undefined);
      refresh((n) => n + 1);
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const recent = history.data?.observations ?? [];
  const dates = [...new Set(recent.map((o) => o.observed_day))];
  const labels = history.data?.preferences.labels ?? [];
  return (
    <>
      <div className="pagehead">
        <h1>Symptoms</h1>
        <div className="actions flex-wrap">
          <a className="link" href="#recovery">
            Recovery trends <ArrowRight />
          </a>
          <a
            className="secondary"
            href={day === now ? "#physio" : "#physio?end=" + day}
            onClick={(event) => {
              if (busy || (draft && !confirm("Discard unsaved changes?")))
                event.preventDefault();
            }}
          >
            <FileText /> Physio-Bericht
          </a>
        </div>
      </div>
      <div className="dashboard items-start">
        <section className="panel" ref={editor}>
          <div className="section-title">
            <h2>Daily update</h2>
            <div className="review-range">
              {day !== now && (
                <button className="link" onClick={() => select(now)}>
                  Today
                </button>
              )}
              <input
                type="date"
                aria-label="Symptom date"
                min="1990-01-01"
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
          {items ? (
            <form className="form check-in" onSubmit={submit}>
              <fieldset disabled={busy}>
                <Symptoms
                  items={items}
                  update={setDraft}
                  onOptionsSaved={() => refresh((n) => n + 1)}
                />
              </fieldset>
              {failure && <p role="alert">{failure}</p>}
              <div className="flex items-center gap-3 flex-wrap">
                <button className="primary" disabled={!draft || busy}>
                  Save symptoms
                </button>
                {draft && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => {
                      setDraft(undefined);
                      setFailure("");
                    }}
                  >
                    Cancel
                  </button>
                )}
                {saved && !draft && (
                  <span className="flex items-center gap-1" role="status">
                    <Check size={14} /> <small>Saved locally</small>
                  </span>
                )}
              </div>
            </form>
          ) : (
            <p role={error ? "alert" : undefined}>
              {error || "Loading symptoms…"}
            </p>
          )}
        </section>
        <section className="panel">
          <div className="section-title">
            <h2>Recent entries</h2>
            <span>Last 28 days</span>
          </div>
          {history.error && <p role="alert">{history.error}</p>}
          {history.data && !dates.length && (
            <p>No symptoms recorded in the last 28 days.</p>
          )}
          {dates.map((date) => (
            <button
              key={date}
              className="history-row"
              onClick={() => select(date)}
              aria-current={date === day ? "date" : undefined}
            >
              <b>
                {date === now
                  ? "Today"
                  : dateText(date, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                    })}
              </b>
              <span>
                {recent
                  .filter((o) => o.observed_day === date)
                  .map((o) => (
                    <small key={o.id}>
                      {pairName(o, labels)} · {levelLabel(o.level)}
                    </small>
                  ))}
              </span>
              <Pencil size={15} />
            </button>
          ))}
        </section>
      </div>
    </>
  );
}
