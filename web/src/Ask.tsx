import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Send,
  MessageCircle,
  SlidersHorizontal,
} from "lucide-react";
import { today, sports, sportName } from "./model";
import { Answer } from "./Answer";
import { useConversation } from "./Conversation";
import { askScope } from "./routes";
const headings: Record<string, string> = {
  before: "What preceded your strongest efforts",
  sessions: "Matching sessions",
  goals: "Training priorities",
  return: "Return after a break",
  insight: "Relationships between measurements",
  bricks: "Bike-to-run comparisons",
  weekly: "Weekly review",
  ftp: "Estimated FTP",
};
const german: Record<string, string> = {
  running: "Laufen",
  swimming: "Schwimmen",
  strength: "Krafttraining",
  cycling: "Radfahren",
  before: "Vor deinen stärksten Einheiten",
  sessions: "Passende Einheiten",
  goals: "Trainingsziele",
  return: "Wiedereinstieg",
  insight: "Zusammenhänge",
  bricks: "Koppeltraining",
  weekly: "Wochenrückblick",
  ftp: "Geschätzte FTP",
  performance: "Leistung",
  recovery: "Erholung",
  training: "Training",
  overview: "Überblick",
  chart: "Verlauf",
  volume: "Umfang",
  symptoms: "Beschwerden",
};
const questions = [
  ["Performance", "How has my running changed since returning from a break?"],
  ["Training mix", "How does my training align with my priorities?"],
  [
    "Recovery",
    "How did sleep and overnight HRV change in the last four weeks?",
  ],
  ["Triathlon", "How do I run after 90 minutes of cycling at 80% FTP?"],
  ["Session history", "What happened before my strongest swims?"],
  ["Strength", "How does lower-body strength training relate to running pace?"],
];
export default function Ask({ query }: { query?: string }) {
  const scope = askScope(query);
  const { turns, working, context, draft, write, reset, send } =
    useConversation();
  const [sport, choose] = useState(scope.sport ?? "auto"),
    [start, from] = useState(scope.start ?? ""),
    [end, through] = useState(scope.end ?? "");
  const form = useRef<HTMLFormElement>(null);
  const latest = useRef<HTMLElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (turns.length) latest.current?.scrollIntoView({ block: "start" });
  }, [turns.length, working]);
  function fill(s: string) {
    write(s);
    form.current?.scrollIntoView({ block: "center" });
    input.current?.focus({ preventScroll: true });
  }
  function clear() {
    reset();
    choose("auto");
    from("");
    through("");
  }
  return (
    <div className="progress-workspace ask-page">
      <div className="pagehead">
        <div>
          <h1>Ask Garmin Lab</h1>
          <p>Explore your own training history</p>
        </div>
        <div className="brick-actions">
          <a className="link" href="#settings">
            Local AI settings
          </a>
          {!!turns.length && (
            <button className="secondary" disabled={working} onClick={clear}>
              New conversation
            </button>
          )}
        </div>
      </div>
      {!turns.length && (
        <section className="panel ask-prompts">
          <h2>Start with a question</h2>
          <div>
            {questions.map(([label, text]) => (
              <button key={label} onClick={() => fill(text)}>
                <small>
                  {label}
                  <ArrowUpRight size={15} />
                </small>
                {text}
              </button>
            ))}
          </div>
        </section>
      )}
      {turns.map((t, i) => (
        <section
          className="ask-turn"
          key={i}
          ref={i === turns.length - 1 ? latest : undefined}
        >
          <h3>
            <MessageCircle size={18} />
            {t.question}
          </h3>
          <div className="panel">
            {t.error ? (
              <p role="alert">
                {t.error}{" "}
                <button className="link" onClick={() => fill(t.question)}>
                  Edit question
                </button>
              </p>
            ) : t.answer ? (
              <>
                <strong>
                  {t.answer.answer?.language === "de"
                    ? [
                        german[t.answer.focus.sport || ""],
                        german[t.answer.focus.topic],
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    : [
                        t.answer.focus.sport && sportName(t.answer.focus.sport),
                        headings[t.answer.focus.topic] ??
                          t.answer.focus.topic.replace(/^./, (x) =>
                            x.toUpperCase(),
                          ),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </strong>
                <Answer report={t.answer} ask={fill} />
              </>
            ) : (
              <p role="status">
                Finding the relevant measurements and checking the evidence…
              </p>
            )}
          </div>
        </section>
      ))}
      <form
        ref={form}
        className="panel ask-compose"
        onSubmit={(e) => {
          e.preventDefault();
          send(draft, {
            sport: sport === "auto" ? undefined : sport,
            start: start || undefined,
            end: end || undefined,
          });
        }}
      >
        <label htmlFor="question">
          {turns.length ? "Ask a follow-up" : "Your question"}
        </label>
        {context && (
          <small>
            Current context · {context.sport || "All sports"} · {context.start}{" "}
            – {context.end}
          </small>
        )}
        <textarea
          id="question"
          maxLength={600}
          rows={3}
          value={draft}
          ref={input}
          placeholder="What changed in my swimming over the last 12 weeks?"
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              form.current?.requestSubmit();
            }
          }}
        />
        <div className="ask-tools">
          <details open={!!(scope.sport || scope.start || scope.end)}>
            <summary>
              <SlidersHorizontal size={15} /> Refine dates and sport
            </summary>
            <div>
              <label>
                Sport
                <select value={sport} onChange={(e) => choose(e.target.value)}>
                  <option value="auto">From question</option>
                  <option value="">All sports</option>
                  {sports.map((s) => (
                    <option key={s} value={s}>
                      {sportName(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                From
                <input
                  type="date"
                  min="1990-01-01"
                  max={end || today()}
                  value={start}
                  onChange={(e) => from(e.target.value)}
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  min={start || "1990-01-01"}
                  max={today()}
                  value={end}
                  onChange={(e) => through(e.target.value)}
                />
              </label>
            </div>
          </details>
          <button
            className="primary"
            type="submit"
            disabled={!draft.trim() || working}
          >
            <Send /> {working ? "Checking…" : "Ask"}
          </button>
        </div>
        <small>
          Private to this Mac. The last few questions help select the analysis.
          Refreshing clears the conversation. Verify interpretations against the
          sources.
        </small>
      </form>
    </div>
  );
}
