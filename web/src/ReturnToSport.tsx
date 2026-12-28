import { ArrowRight } from "lucide-react";
import { dateText, label, type View } from "./model";
import { description, formatValue } from "./ProgressUI";
import type { SportReturn } from "./overviewData";
import { useLocalData } from "./useRecovery";

const phases = [
  ["before", "Before the break", "before"],
  ["first", "First weeks back", "first weeks"],
  ["recent", "Latest weeks", "latest weeks"],
] as const;

// Name every value that exists. A missing window is left out, never estimated.
function measured(r: SportReturn) {
  return phases.flatMap(([key, , name]) => {
    const w = r[key];
    return w ? [formatValue(w.value, r.unit ?? "") + " " + name] : [];
  });
}

export function ReturnLine({ item }: { item: SportReturn }) {
  const values = measured(item);
  const { metric, event, condition } = item;
  // The return can use a different benchmark from the comparison above it.
  const name =
    metric && event && condition != null
      ? description({ metric, event, condition }, item.sport) + " "
      : "";
  return (
    <small>
      Back since {dateText(item.day)} after {item.gap} days without a session
      {values.length > 1 && " · " + name + values.join(" → ")}
    </small>
  );
}

export function ReturnToSport({
  sport,
  activities,
}: {
  sport: string;
  activities: View["activities"];
}) {
  const { data } = useLocalData<SportReturn | null>(
    "progress/return?sport=" + sport,
    activities,
  );
  if (!data) return null;
  const { metric, event, condition, unit } = data;
  const benchmark = metric && event && condition != null;
  return (
    <section className="panel return-to-sport">
      <div className="section-title">
        <div>
          <h2>Return to {label(sport).toLowerCase()}</h2>
          <p>
            {data.gap} days without a recorded session between{" "}
            {dateText(data.last)} and {dateText(data.day)}
          </p>
        </div>
        <a className="link" href={data.link}>
          Compare on timeline <ArrowRight />
        </a>
      </div>
      {benchmark ? (
        <>
          <p>
            <b>{description({ metric, event, condition }, sport)}</b>
            {sport !== "strength" && " · " + condition}
          </p>
          <div className="return-phases">
            {phases.map(([key, name]) => {
              const w = data[key];
              return (
                <div key={key}>
                  <span>{name}</span>
                  {w ? (
                    <>
                      <strong>{formatValue(w.value, unit ?? "")}</strong>
                      <small>
                        {dateText(w.from)} – {dateText(w.to)} · {w.days}{" "}
                        matching {w.days === 1 ? "day" : "days"}
                      </small>
                    </>
                  ) : (
                    <small>
                      {key === "recent"
                        ? "Not enough later matching days yet"
                        : "Too few matching days"}
                    </small>
                  )}
                </div>
              );
            })}
          </div>
          <small>
            Medians of the same benchmark. Effort, heat and terrain can differ
            between these weeks.
          </small>
        </>
      ) : (
        <p>
          No benchmark has enough matching days before and after the break, so
          there is nothing to compare yet.
        </p>
      )}
    </section>
  );
}
