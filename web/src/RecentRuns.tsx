import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { dateText, dist, duration, num, pace, type View } from "./model";
import { Blank } from "./components";
import { runHistory, spacing } from "./runData";
import "./swimming.css";

// Session length and spacing side by side. It adds no target or safe limit.
export function RecentRuns({ view, from }: { view: View; from: string }) {
  const [all, setAll] = useState(false);
  const runs = runHistory(view.activities, from);
  const shown = all ? runs : runs.slice(0, 8);
  const scale = Math.max(...shown.map(({ run }) => run.distance ?? 0), 1);
  return (
    <section className="panel recent-runs">
      <div className="section-title">
        <div>
          <h2>Recent runs</h2>
          <p>Distance and the days without a run before each one.</p>
        </div>
      </div>
      {!runs.length && <Blank>No runs in this period. Try a longer one.</Blank>}
      {shown.map(({ run, gap }) => (
        <button key={run.id} onClick={() => view.open([run])}>
          <span>
            <b>{dateText(run.start)}</b>
            <small>{spacing(gap)}</small>
          </span>
          <span className="run-bar">
            <i style={{ width: (100 * (run.distance ?? 0)) / scale + "%" }} />
            <b>{dist(run.distance)}</b>
          </span>
          <small>
            {[
              duration(run.duration),
              run.pace ? pace(run) : "Pace unknown",
              run.hr ? num(run.hr, " bpm") : "No heart rate",
            ].join(" · ")}
          </small>
          <ChevronRight />
        </button>
      ))}
      {runs.length > 8 && (
        <button className="link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${runs.length} runs`}
        </button>
      )}
    </section>
  );
}
