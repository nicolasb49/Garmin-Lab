import type { Focus } from "./answerData.ts";
import type { Feedback, Outcome } from "./usefulnessData.ts";

export function feedbackKey(focus: Focus) {
  const event =
    typeof focus.event === "string"
      ? focus.event.trim()
      : focus.event == null
        ? ""
        : String(focus.event).trim();
  const parts = [
    focus.topic || "",
    focus.sport || "",
    focus.start || "",
    focus.end || "",
  ];
  if (event) parts.push(event);
  // Two exercises or two relationships over the same dates are different answers.
  for (const detail of [focus.benchmark, focus.query])
    if (detail) parts.push(JSON.stringify(detail));
  return parts.join("|").slice(0, 500);
}

export function initialNote(outcome: Outcome, question?: string) {
  return outcome === "unhelpful" ? (question ?? "").trim().slice(0, 500) : "";
}

// Saved only by an explicit choice. The question is the note, as with any other rating.
export function unanswered(question: string): Feedback {
  const text = question.trim().slice(0, 480);
  return {
    source: "ask",
    key: "unanswered|" + text,
    title: "Question Ask could not answer",
    outcome: "unhelpful",
    note: text,
  };
}
