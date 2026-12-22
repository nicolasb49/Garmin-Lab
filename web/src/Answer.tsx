import { useConversation } from "./Conversation";
import { createContext, useContext } from "react";
import { ArrowUpRight } from "lucide-react";
import { type View, dateText } from "./model";
import { groupSources, type Source, type Report } from "./answerData";
export type { Report, Focus } from "./answerData";
import "./analyst.css";

export const EvidenceContext = createContext<Pick<
  View,
  "activities" | "open"
> | null>(null);
function SourceDetail({ fact }: { fact: Source }) {
  const view = useContext(EvidenceContext);
  const rows = view?.activities.filter((a) => fact.ids.includes(a.id)) ?? [];
  return (
    <div className="source-detail">
      <a href={fact.link} className="link">
        Explore data <ArrowUpRight />
      </a>
      {!!rows.length && (
        <details>
          <summary>Sessions · {rows.length}</summary>
          {rows.map((a) => (
            <button key={a.id} className="link" onClick={() => view?.open([a])}>
              {dateText(a.start, { dateStyle: "medium" })} · {a.name}
            </button>
          ))}
        </details>
      )}
    </div>
  );
}
export function Answer({
  report: r,
  ask,
}: {
  report: Report;
  ask?: (question: string) => void;
}) {
  const chat = useConversation();
  const { top, all } = groupSources(r);
  function entry(f: Source) {
    const c = r.comments.find((c) => c.source === f.id);
    return (
      <article className="analyst-point" key={f.id}>
        <small>
          {f.id} ·{" "}
          {f.level === "insufficient" ? "Insufficient evidence" : f.level}
        </small>
        <h3>{f.title}</h3>
        <p>{f.text}</p>
        {c && (
          <div className="interpretation">
            <strong>AI interpretation</strong>
            <p>{c.interpretation}</p>
            {c.followup && (
              <button
                className="link"
                disabled={chat.working}
                onClick={() =>
                  ask ? ask(c.followup) : chat.continueFrom(r, c.followup)
                }
              >
                {c.followup}
              </button>
            )}
          </div>
        )}
        <SourceDetail fact={f} />
      </article>
    );
  }
  return (
    <div className="analyst-answer">
      <small>
        {r.focus.start} – {r.focus.end}
        {r.focus.previous &&
        [
          "performance",
          "training",
          "overview",
          "weekly",
          "recovery",
          "goals",
        ].includes(r.focus.topic)
          ? " · Compared with the same length from " + r.focus.previous
          : ""}
      </small>
      {r.notice && <p role="status">{r.notice}</p>}
      {top.map(entry)}
      {!!all.length && (
        <details>
          <summary>More evidence · {all.length}</summary>
          {all.map(entry)}
        </details>
      )}
      {!ask && (
        <button
          className="link"
          disabled={chat.working}
          onClick={() => chat.continueFrom(r)}
        >
          Ask about this <ArrowUpRight />
        </button>
      )}
      {r.model && (
        <small>
          Local {r.model} · Interpretations can be wrong. Check the linked
          measurements. These comparisons cannot establish causes.
        </small>
      )}
    </div>
  );
}
