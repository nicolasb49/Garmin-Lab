import { createContext, useContext, useState, type ReactNode } from "react";
import { api } from "./model";
import type { Report, Focus } from "./Answer";

type Turn = {
  question: string;
  answer?: Report;
  error?: string;
  link?: string;
  unmatched?: boolean;
};
type Scope = { sport?: string; start?: string; end?: string };
type Conversation = {
  turns: Turn[];
  working: boolean;
  context?: Focus;
  draft: string;
  write: (text: string) => void;
  reset: () => void;
  send: (text: string, scope: Scope) => void;
  continueFrom: (r: Report, text?: string) => void;
};
const State = createContext<Conversation | null>(null);
export const useConversation = () => useContext(State)!;
export function ConversationProvider({ children }: { children: ReactNode }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [working, setWorking] = useState(false);
  const [context, focus] = useState<Focus>();
  const [draft, write] = useState("");
  function reset() {
    if (!working) {
      setTurns([]);
      focus(undefined);
      write("");
    }
  }
  function continueFrom(r: Report, text = "") {
    if (working) return;
    setTurns([{ question: "Selected analysis", answer: r }]);
    focus(r.focus);
    write(text);
    location.hash = "ask";
  }
  async function send(text: string, scope: Scope) {
    const question = text.trim();
    if (!question || working) return;
    const history = turns
      .filter((t) => t.answer)
      .slice(-3)
      .map((t) => t.question);
    const prior = turns.slice(-19);
    setWorking(true);
    write("");
    setTurns([...prior, { question }]);
    try {
      const r = await api<Report & { clarify?: string; link?: string }>(
        "analyst/ask",
        "POST",
        { question, follow: context, history, ...scope },
      );
      if (r.clarify) {
        setTurns([
          ...prior,
          { question, error: r.clarify, link: r.link, unmatched: true },
        ]);
        return;
      }
      focus(r.focus);
      setTurns([...prior, { question, answer: r }]);
    } catch (e) {
      setTurns([...prior, { question, error: (e as Error).message }]);
    } finally {
      setWorking(false);
    }
  }
  return (
    <State.Provider
      value={{
        turns,
        working,
        context,
        draft,
        write,
        reset,
        send,
        continueFrom,
      }}
    >
      {children}
    </State.Provider>
  );
}
