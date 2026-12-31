import { painStep } from "./monitoring";

// An unrated date keeps an empty outline, distinct from a recorded zero.
export function PainCell({
  level,
  title,
}: {
  level: number | null;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={
        "pain-cell " + (level == null ? "unrated" : "pain-" + painStep(level))
      }
    >
      {level}
    </span>
  );
}
