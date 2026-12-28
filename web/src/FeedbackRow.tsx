import { type FormEvent, useEffect, useRef, useState } from "react";
import { api } from "./model";
import { initialNote } from "./feedback";
import type { Feedback, FeedbackSource, Outcome } from "./usefulnessData";
import "./feedback.css";

const labels = (de: boolean): [Outcome, string][] => [
  ["changed", de ? "Hat etwas geändert" : "Changed what I did"],
  ["informed", de ? "Gut zu wissen" : "Good to know"],
  ["unhelpful", de ? "Nicht hilfreich" : "Not useful"],
];

const notePrompt = (outcome: Outcome, de: boolean) =>
  outcome === "changed"
    ? de
      ? "Was hast du geändert?"
      : "What did you change?"
    : de
      ? "Was wolltest du wissen?"
      : "What did you want to know?";

export function FeedbackRow({
  source,
  keyName,
  title,
  question,
  de = false,
}: {
  source: FeedbackSource;
  keyName: string;
  title: string;
  question?: string;
  de?: boolean;
}) {
  const [selected, setSelected] = useState<Outcome | null>(null);
  const [note, setNote] = useState("");
  const [noteSaved, setNoteSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);

  useEffect(() => {
    generation.current++;
    setSelected(null);
    setNote("");
    setNoteSaved(false);
    setSaving(false);
    setError("");
  }, [source, keyName]);

  async function submit(outcome: Outcome, text: string, withNote: boolean) {
    const id = ++generation.current;
    setSaving(true);
    setError("");
    try {
      const body: Feedback = {
        source,
        key: keyName,
        title: title.slice(0, 300),
        outcome,
        note: text.slice(0, 500),
      };
      await api("usefulness/feedback", "POST", body);
      if (id !== generation.current) return;
      setSelected(outcome);
      if (withNote) {
        setNoteSaved(true);
      } else {
        setNoteSaved(false);
        setNote(initialNote(outcome, question));
      }
    } catch (e) {
      if (id !== generation.current) return;
      setError((e as Error).message || "Request failed");
    } finally {
      if (id === generation.current) setSaving(false);
    }
  }

  function saveNote(e: FormEvent) {
    e.preventDefault();
    if (!selected || selected === "informed" || saving) return;
    const trimmed = note.trim();
    if (!trimmed) return;
    void submit(selected, trimmed, true);
  }

  const prompt =
    selected && selected !== "informed" ? notePrompt(selected, de) : "";

  return (
    <div className="feedback-row">
      <div className="feedback-bar">
        <span className="feedback-label">
          {de ? "Hat das geholfen?" : "Did this help?"}
        </span>
        <div className="feedback-options">
          {labels(de).map(([outcome, text]) => (
            <button
              key={outcome}
              type="button"
              className="feedback-choice"
              aria-pressed={selected === outcome}
              disabled={saving}
              onClick={() => void submit(outcome, "", false)}
            >
              {text}
            </button>
          ))}
        </div>
      </div>
      {prompt && (
        <form className="feedback-note" onSubmit={saveNote}>
          <input
            type="text"
            maxLength={500}
            aria-label={prompt}
            placeholder={prompt}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setNoteSaved(false);
            }}
          />
          <button
            type="submit"
            className="secondary"
            disabled={saving || !note.trim()}
          >
            {de ? "Speichern" : "Save"}
          </button>
        </form>
      )}
      {noteSaved && (
        <small className="feedback-status" role="status">
          {de ? "Gespeichert" : "Saved"}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
