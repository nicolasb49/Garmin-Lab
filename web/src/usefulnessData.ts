export type Outcome = "changed" | "informed" | "unhelpful";
// One rating per source, key and local day. Rating again replaces it.
type Feedback = {
  source: "insight" | "ask" | "explain" | "weekly";
  key: string;
  title: string;
  outcome: Outcome;
  // Optional. The only free text kept, and only when it is saved on purpose.
  note: string;
};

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

// Response of GET /api/usefulness.
export type Usefulness = {
  settings: { minimum: number; coverage: number };
  hidden: { key: string; title: string }[];
  // Null while recording is off and nothing is stored.
  tracking: {
    enabled: boolean;
    since: string | null;
    // Completed days since recording began, and the days needed before judging a feature.
    days: number;
    required: number;
  };
  // Days on which a view was opened during the last 84, most used first. Never-opened
  // views are included with zero.
  features: { key: string; name: string; days: number; last: string | null }[];
  ask: {
    // Counts over the last 84 days. Questions themselves are not stored.
    answered: number;
    insufficient: number;
    unmatched: number;
    failed: number;
  };
  // Totals per outcome over the last 84 days.
  outcomes: Record<Outcome, number>;
  // Newest first, any date.
  feedback: (Feedback & { id: number; day: string })[];
};

// Opened on two days or fewer in 12 weeks. Undefined until 12 weeks are recorded, and
// while recording is off, because unrecorded days would look unused.
export function rarelyOpened({
  tracking,
  features,
}: Pick<Usefulness, "tracking" | "features">) {
  if (!tracking.enabled || tracking.days < tracking.required) return undefined;
  return features.filter((f) => f.days <= 2);
}
