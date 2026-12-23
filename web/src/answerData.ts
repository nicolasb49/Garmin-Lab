export type Focus = {
  topic: string;
  sport?: string;
  start?: string;
  previous?: string;
  end?: string;
  [key: string]: unknown;
};
export type Source = {
  id: string;
  title: string;
  text: string;
  level: string;
  link: string;
  ids: string[];
};
export type Report = {
  focus: Focus;
  facts: Source[];
  notice: string;
  comments: { source: string; interpretation: string; followup: string }[];
  model: string | null;
  created?: string;
  answer?: {
    language: "de" | "en";
    paragraphs: { source: string; text: string }[];
    followup: string;
  };
};

/** Keep the original question's measurements visible even if Qwen discusses other evidence. */
export function groupSources({ focus, facts, comments }: Report) {
  const primary = focus.topic === "bricks" ? 2 : 1;
  const ids = new Set(comments.map((c) => c.source));
  const lead = facts.slice(0, primary);
  const discussed = facts.slice(primary).filter((f) => ids.has(f.id));
  const top =
    discussed.length || lead.some((f) => ids.has(f.id))
      ? [...lead, ...discussed]
      : facts.slice(0, 3);
  return { top, all: facts.filter((f) => !top.includes(f)) };
}

/** A new report has a paragraph per cited source. Old snapshots keep their original layout. */
export function citedSources(r: Report) {
  const cited = new Set(r.answer?.paragraphs.map((p) => p.source));
  const ordered = [...cited].flatMap((id) =>
    r.facts.filter((f) => f.id === id),
  );
  return [...ordered, ...r.facts.filter((f) => !cited.has(f.id))];
}
