import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText } from "lucide-react";
import { plus, today } from "./model";
import type { History } from "./monitoring";
import { useRecovery } from "./useRecovery";
import { CheckInForm, useCheckIn } from "./RecoveryForms";
import { CheckInRows } from "./ObservationHistory";

export function CheckInPage({ initialDay }: { initialDay: string }) {
  const now = today();
  const panel = useRef<HTMLElement>(null);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((n) => n + 1);
  const editor = useCheckIn(initialDay, refresh);
  const { dirty, busy, canLeave } = editor;
  const { data: history, error } = useRecovery<History>(
    "history?start=" + plus(now, -27) + "&end=" + now,
    revision,
  );

  // The sidebar and the links beside the heading both leave this editor.
  useEffect(() => {
    if (!dirty && !busy) return;
    function guard(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element &&
        event.target.closest<HTMLAnchorElement>('a[href^="#"]');
      if (link && link.hash !== location.hash && !canLeave())
        event.preventDefault();
    }
    document.addEventListener("click", guard);
    return () => document.removeEventListener("click", guard);
  }, [busy, dirty, canLeave]);

  return (
    <>
      <div className="pagehead">
        <h1>Daily check-in</h1>
        <div className="actions flex-wrap">
          <a className="link" href="#recovery">
            Recovery trends <ArrowRight />
          </a>
          <a
            className="secondary"
            href={editor.day === now ? "#physio" : "#physio?end=" + editor.day}
          >
            <FileText /> Physio-Bericht
          </a>
        </div>
      </div>
      <div className="dashboard items-start">
        <section className="panel" ref={panel}>
          <CheckInForm editor={editor} onOptionsSaved={refresh} />
        </section>
        <section className="panel recent-check-ins">
          <div className="section-title">
            <h2>Recent check-ins</h2>
            <span>Last 28 days</span>
          </div>
          {error && <p role="alert">{error}</p>}
          {history && !history.days.length && (
            <p>No check-ins in the last 28 days.</p>
          )}
          {history && (
            <CheckInRows
              history={history}
              current={editor.day}
              editDay={(day) => {
                if (editor.select(day))
                  panel.current?.scrollIntoView({ block: "nearest" });
              }}
            />
          )}
        </section>
      </div>
    </>
  );
}
