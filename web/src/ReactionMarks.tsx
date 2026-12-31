import { ArrowDown, ArrowUp, Equal } from "lucide-react";
import type { Reaction } from "./overviewData";
import "./reaction.css";

const outcomes = [
  ["worse", ArrowUp],
  ["same", Equal],
  ["better", ArrowDown],
] as const;

// One square per day while they fit, then shares of one bar. Text always repeats the counts.
export function ReactionMarks({
  limit,
  ...counts
}: Pick<Reaction, "worse" | "same" | "better"> & { limit: number }) {
  const bar = counts.worse + counts.same + counts.better > limit;
  return (
    <span className={"reaction-marks" + (bar ? " bar" : "")} aria-hidden="true">
      {outcomes.flatMap(([key, Icon]) =>
        bar
          ? counts[key] > 0 && (
              <i key={key} className={key} style={{ flexGrow: counts[key] }} />
            )
          : Array.from({ length: counts[key] }, (_, i) => (
              <i key={key + i} className={key}>
                <Icon />
              </i>
            )),
      )}
    </span>
  );
}
