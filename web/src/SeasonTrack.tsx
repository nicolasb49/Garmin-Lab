import { Flag } from "lucide-react";
import type { View } from "./model";
import type { Progress } from "./progress";
import { spanLabel } from "./Reading";

export function SeasonTrack({
  view,
  breaks,
  from,
  to,
  inspect,
}: {
  view: Pick<View, "plans" | "edit">;
  breaks: Progress["breaks"];
  from: string;
  to: string;
  inspect?: (day: string) => void;
}) {
  const halfDay = 43200000;
  const first = Date.parse(from) - (inspect ? halfDay : 0);
  const width = Date.parse(to) + (inspect ? halfDay : 0) - first;
  const x = (day: string, edge = 0) =>
    Math.min(
      100,
      Math.max(0, (100 * (Date.parse(day) + edge * halfDay - first)) / width),
    );
  const span = (start: string, end: string) => ({
    marginLeft: x(start, -1) + "%",
    width: x(end, 1) - x(start, -1) + "%",
  });
  const plans = view.plans.filter(
    (p) => p.kind !== "workout" && p.day <= to && (p.end || p.day) >= from,
  );
  const blocks = plans.filter((p) => p.kind === "block");
  const races = plans.filter((p) => p.kind === "race");
  const gaps = breaks.filter((p) => p.from <= to && p.to >= from);
  if (!plans.length && !gaps.length) return null;
  // Give overlapping training blocks separate lanes.
  const ends: string[] = [];
  return (
    <div className="season-track">
      {!!blocks.length && (
        <div className="season-blocks">
          {blocks.map((p) => {
            let row = ends.findIndex((day) => day < p.day);
            if (row < 0) row = ends.length;
            ends[row] = p.end || p.day;
            const title =
              p.title + " · " + spanLabel({ from: p.day, to: p.end || p.day });
            return (
              <button
                key={p.id}
                title={title}
                aria-label={title}
                onClick={() => view.edit(p)}
                style={{
                  gridRow: row + 1,
                  gridColumn: 1,
                  ...span(p.day, p.end || p.day),
                }}
              >
                {p.title}
              </button>
            );
          })}
        </div>
      )}
      {!!gaps.length && (
        <div className="season-gaps">
          {gaps.map((g) => {
            const title = "No sessions recorded · " + spanLabel(g);
            return (
              <span
                key={g.from}
                title={title}
                aria-label={title}
                style={{ left: 0, ...span(g.from, g.to) }}
              />
            );
          })}
        </div>
      )}
      {!!races.length && (
        <div className="season-races">
          {races.map((p) => (
            <button
              key={p.id}
              style={{ left: x(p.day) + "%" }}
              onClick={() => view.edit(p)}
              title={p.title + " · " + p.day}
              aria-label={p.title + " · " + p.day}
            >
              <Flag size={14} />
            </button>
          ))}
        </div>
      )}
      <details>
        <summary>
          Season events · {plans.length} planned · {gaps.length} training{" "}
          {gaps.length === 1 ? "gap" : "gaps"}
        </summary>
        {plans.map((p) => (
          <button key={p.id} onClick={() => view.edit(p)} className="link">
            {p.title} · {spanLabel({ from: p.day, to: p.end || p.day })}
          </button>
        ))}
        {gaps.map((g) =>
          inspect ? (
            <button
              className="link"
              key={g.from}
              onClick={() => inspect(g.from < from ? from : g.from)}
            >
              No sessions · {spanLabel(g)}
            </button>
          ) : (
            <small key={g.from}>No sessions · {spanLabel(g)}</small>
          ),
        )}
        {!!gaps.length && (
          <small>
            Grey bars mark at least three observed days without a recorded
            session in any sport.
          </small>
        )}
      </details>
    </div>
  );
}
