type Measure = {
  name: string;
  unit: string;
  source: string;
  sport: string;
  earlier: boolean;
  scope: boolean;
  window: boolean;
};
export type Query = {
  x: string;
  y: string;
  lag: number;
  sport: string;
  partner: string;
  window: string;
  condition: string;
  temperature: boolean;
  tag: string;
};
export type Settings = {
  minimum: number;
  coverage: number;
  focus: Record<string, string>;
};
export type Question = {
  index: number;
  title: string;
  xName: string;
  yName: string;
  xUnit: string;
  yUnit: string;
  query: Query;
  match: string;
  timing: string;
  binary: boolean;
  topic: string;
  topicLabel: string;
  status: "consistent" | "exploratory" | "insufficient";
  n: number;
  eligible: number;
  weeks: number;
  reason: string;
  coverage: number;
  low?: number;
  high?: number;
  effect?: number;
  interval?: number[];
  groups?: number[];
  halves?: (number | null)[];
  impact?: number;
  medians?: number[];
  standardized?: number;
  family: number;
  manual: boolean;
  minimum: number;
  requiredCoverage: number;
  controls: string[];
  omitted: string[];
  removed: Record<string, number>;
};
export type Row = {
  day: string;
  from: string;
  x: number;
  y: number;
  ids: string[];
  cov: Record<string, number | null>;
};
type Period = { start: string; end: string; revision: string; method: string };
export type Result = Omit<Question, "index"> &
  Period & { definitions: string[]; limitations: string[]; rows: Row[] };
export type Overview = Period & {
  questions: Question[];
  top: number[];
  predictors: Record<string, Measure>;
  outcomes: Record<string, Measure>;
  matches: Record<string, string[]>;
  sports: string[];
  tags: string[];
  goals: string[];
  order: string[];
  settings: Settings;
  topics: Record<string, string>;
};
export const evidence = {
  consistent: "More consistent",
  exploratory: "Exploratory",
  insufficient: "Insufficient evidence",
};
export const outdoor = (y: string) =>
  ["run", "runEff", "ride", "rideEff"].includes(y);
export const baseQuery: Query = {
  x: "hrv",
  y: "swim",
  lag: 0,
  sport: "",
  partner: "",
  window: "",
  condition: "",
  temperature: false,
  tag: "",
};

// Start with paired observations in the first relevant area, regardless of effect size.
export function initialQuery(data: Overview) {
  if (!data.goals.length) return baseQuery;
  for (const topic of data.order) {
    const candidate = data.questions
      .filter((q) => q.topic === topic && q.n > 0)
      .sort((a, b) => b.n - a.n)[0];
    if (candidate) return candidate.query;
  }
  return (
    data.questions.find((q) => q.topic === data.order[0])?.query ?? baseQuery
  );
}

export function outcomes(data: Overview, x: string) {
  return Object.entries(data.outcomes).filter(
    ([key, m]) =>
      key !== x &&
      !(
        key.startsWith("change:") && key.replace("change:", "symptom:") === x
      ) &&
      (!data.predictors[x].window || m.sport),
  );
}
export function minLag(q: Query, data: Overview) {
  return data.predictors[q.x].earlier ||
    (q.x === "hrvDelta" && q.y === "hrv") ||
    (["sleep", "score"].includes(q.x) && ["sleep", "score"].includes(q.y))
    ? 1
    : 0;
}

// A changed measure, date range or log must never leave a hidden filter in the request.
export function normalize(data: Overview, input: Query): Query {
  const q = { ...input };
  if (!Object.hasOwn(data.predictors, q.x)) q.x = baseQuery.x;
  const x = data.predictors[q.x];
  const choices = outcomes(data, q.x);
  if (!choices.some(([key]) => key === q.y)) q.y = choices[0][0];
  const performance = !!data.outcomes[q.y].sport;
  q.window = x.window ? q.window || "0-24" : "";
  q.lag = x.window ? 0 : Math.max(q.lag, minLag(q, data));
  if (!x.scope) q.sport = "";
  if (["distance", "mix"].includes(q.x) && !q.sport)
    q.sport = data.sports[0] ?? "running";
  if (q.x !== "mix") q.partner = "";
  else if (!q.partner || q.partner === q.sport)
    q.partner =
      data.sports.find((s) => s !== q.sport) ??
      (q.sport === "strength" ? "running" : "strength");
  if (!performance || !data.matches[q.y]?.includes(q.condition))
    q.condition = "";
  if (!performance || !data.tags.includes(q.tag)) q.tag = "";
  if (!outdoor(q.y)) q.temperature = false;
  return q;
}
