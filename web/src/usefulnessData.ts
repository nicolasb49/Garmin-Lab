// What the analyses can answer, and whether the answers were of any use.
// Everything here stays in the local database.

// How far an automatic question got. "none" means no eligible date at all, "waiting" too
// few paired dates or weeks, "inconclusive" enough data without a clear direction.
export type Stage =
  "none" | "waiting" | "inconclusive" | "emerging" | "supported";

export type Outcome = "changed" | "informed" | "unhelpful";
export type FeedbackSource = "insight" | "ask" | "explain" | "weekly";
// One rating per source, key and local day. Rating again replaces it.
export type Feedback = {
  source: FeedbackSource;
  key: string;
  title: string;
  outcome: Outcome;
  // Optional. The only free text kept, and only when it is saved on purpose.
  note: string;
};

// Response of GET /api/usefulness.
export type Usefulness = {
  // Automatic questions over 12 weeks ending on each date, oldest first, from today's log.
  history: {
    end: string;
    total: number;
    // Enough paired dates for an estimate, whatever it showed.
    ready: number;
    // Emerging or supported.
    reported: number;
  }[];
  questions: {
    key: string;
    title: string;
    topicLabel: string;
    // What a clear answer could help decide.
    decision: string;
    stage: Stage;
    n: number;
    minimum: number;
    // Paired dates in the latest 28 completed days, and how many 28 days would need.
    recent: number;
    needed: number;
    reason: string;
    hidden: boolean;
  }[];
  // Self-logged measures that waiting questions depend on, most questions first.
  limits: {
    key: string;
    name: string;
    days: number;
    of: number;
    questions: number;
  }[];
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
  // Newest first, at most 30, any date.
  feedback: (Feedback & { id: number; day: string })[];
};

type Automatic = Usefulness["questions"][number];

// "Ready" describes the data. It says nothing about finding a relationship.
export function answerable({ history }: Pick<Usefulness, "history">) {
  const now = history.at(-1);
  if (!now?.total) return "No automatic questions apply to your log yet.";
  const { ready, total, reported } = now;
  return (
    `${ready} of ${total} automatic questions ${ready === 1 ? "has" : "have"} enough data. ` +
    (!ready
      ? "The others are waiting for more paired dates."
      : !reported
        ? (ready === 1 ? "It shows" : "None of them shows") +
          (ready === 1 ? " no clear direction." : " a clear direction.")
        : `${reported} ${reported === 1 ? "shows" : "show"} a direction.`)
  );
}

// Waiting questions by share of the dates they need. Zero dates are never close.
export function closest(questions: Automatic[]) {
  return questions
    .filter((q) => q.stage === "waiting" && !q.hidden && q.n > 0)
    .sort((a, b) => b.n / b.minimum - a.n / a.minimum)
    .slice(0, 3);
}

// The current pace of logging, not a forecast.
export function pace({ recent, needed }: Pick<Automatic, "recent" | "needed">) {
  return recent >= needed
    ? `${recent} in the last 28 days, enough at this rate`
    : `${recent} in the last 28 days, ${needed} would be enough`;
}

// Opened on two days or fewer in 12 weeks. Undefined until 12 weeks are recorded, and
// while recording is off, because unrecorded days would look unused.
export function rarelyOpened({
  tracking,
  features,
}: Pick<Usefulness, "tracking" | "features">) {
  if (!tracking.enabled || tracking.days < tracking.required) return undefined;
  return features.filter((f) => f.days <= 2);
}
