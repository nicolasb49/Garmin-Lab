import { useConversation } from "./Conversation";
import { createContext, useContext, useRef } from "react";
import { ArrowUpRight, ChartNoAxesCombined } from "lucide-react";
import { type View, dateText } from "./model";
import {
  citedSources,
  groupSources,
  type Source,
  type Report,
} from "./answerData";
export type { Report, Focus } from "./answerData";
import { FeedbackRow } from "./FeedbackRow";
import { feedbackKey } from "./feedback";
import "./analyst.css";

export const EvidenceContext = createContext<Pick<
  View,
  "activities" | "open"
> | null>(null);
function SourceDetail({ fact, de }: { fact: Source; de: boolean }) {
  const view = useContext(EvidenceContext);
  const rows = view?.activities.filter((a) => fact.ids.includes(a.id)) ?? [];
  return (
    <div className="source-detail">
      <a href={fact.link} className="link">
        {de ? "Daten ansehen" : "Explore data"} <ArrowUpRight />
      </a>
      {!!rows.length && (
        <details>
          <summary>
            {de ? "Einheiten" : "Sessions"} · {rows.length}
          </summary>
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
  source,
  question,
}: {
  report: Report;
  ask?: (question: string) => void;
  source?: "ask" | "explain";
  question?: string;
}) {
  const chat = useConversation();
  const details = useRef<HTMLDetailsElement>(null);
  const a = r.answer;
  const de = a?.language === "de";
  function showSource(source: string) {
    if (!details.current) return;
    details.current.open = true;
    const point = Array.from(details.current.querySelectorAll("article")).find(
      (el) => el.dataset.source === source,
    );
    point?.focus({ preventScroll: true });
    point?.scrollIntoView({ block: "nearest" });
  }
  const { top, all } = groupSources(r);
  function entry(f: Source) {
    const c = r.comments.find((c) => c.source === f.id);
    return (
      <article
        className="analyst-point"
        key={f.id}
        tabIndex={-1}
        data-source={f.id}
      >
        <small>
          {f.id} ·{" "}
          {de
            ? (
                {
                  insufficient: "Zu wenig Daten",
                  observed: "Beobachtung",
                  consistent: "Übereinstimmend",
                  exploratory: "Erster Hinweis",
                } as Record<string, string>
              )[f.level] || f.level
            : f.level === "insufficient"
              ? "Insufficient evidence"
              : f.level}
        </small>
        <h3>{f.title}</h3>
        <p>{f.text}</p>
        {!a && c && (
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
        <SourceDetail fact={f} de={de} />
      </article>
    );
  }
  return (
    <div className="analyst-answer" lang={a?.language}>
      {a && (
        <div className="plain-answer">
          {a.paragraphs.map(({ text, source }) => (
            <p key={source}>
              {text}{" "}
              <button
                type="button"
                className="source-ref"
                onClick={() => showSource(source)}
                aria-label={
                  (de ? "Messwerte anzeigen · " : "Show measurements · ") +
                  source
                }
              >
                {source}
              </button>
            </p>
          ))}
        </div>
      )}
      <small>
        <span className="answer-date">{r.focus.start}</span> –{" "}
        <span className="answer-date">{r.focus.end}</span>
        {r.focus.previous &&
        [
          "performance",
          "training",
          "overview",
          "weekly",
          "recovery",
          "goals",
        ].includes(r.focus.topic)
          ? (de
              ? " · Vergleich ab "
              : " · Compared with the same length from ") + r.focus.previous
          : ""}
      </small>
      {r.notice && (
        <small className="answer-notice" role="status">
          {r.notice}
        </small>
      )}
      {a ? (
        <>
          <details ref={details} className="answer-evidence">
            <summary>
              <ChartNoAxesCombined size={16} />{" "}
              {de ? "Messwerte und Einheiten" : "Measurements and sessions"} ·{" "}
              {r.facts.length}
            </summary>
            {citedSources(r).map(entry)}
          </details>
          {a.followup && (
            <button
              className="link answer-next"
              disabled={chat.working}
              onClick={() =>
                ask ? ask(a.followup) : chat.continueFrom(r, a.followup)
              }
            >
              <ArrowUpRight size={16} />
              {a.followup}
            </button>
          )}
        </>
      ) : (
        top.map(entry)
      )}
      {!a && !!all.length && (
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
          {de ? "Dazu eine Frage stellen" : "Ask about this"} <ArrowUpRight />
        </button>
      )}
      {a && r.model ? (
        <small>
          {de ? "Auswahl durch" : "Selected by"} {r.model} ·{" "}
          {de ? "Werte lokal berechnet" : "Values calculated locally"}
        </small>
      ) : (
        r.model && (
          <small>
            Local {r.model} · Interpretations can be wrong. Check the linked
            measurements. These comparisons cannot establish causes.
          </small>
        )
      )}
      {source && (
        <FeedbackRow
          source={source}
          keyName={feedbackKey(r.focus)}
          title={r.facts[0]?.title || r.focus.topic}
          question={question}
          de={de}
        />
      )}
    </div>
  );
}
