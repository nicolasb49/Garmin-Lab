import { Explain } from "./Explain";
import { eventFocus } from "./chartFocus";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { type Activity, dateText } from "./model";
import { useLocalData } from "./useRecovery";
import { offset } from "./timelineData";
type Moment = {
  title: string;
  text: string;
  day: string;
  end: string;
  link: string;
  sport: string;
};
export function Moments({
  end,
  weeks,
  activities,
  sport,
  focused,
}: {
  end: string;
  weeks: string;
  activities: Activity[];
  sport: string;
  focused: boolean;
}) {
  const { data, error } = useLocalData<Moment[]>(
    "timeline/events?end=" + end + "&weeks=" + weeks,
    activities,
  );
  const [more, setMore] = useState(false);
  const question = (lanes: string) =>
    "#timeline/" +
    sport +
    "?" +
    new URLSearchParams({
      end,
      from: offset(end, -27),
      previous: offset(end, -55),
      lanes,
      scope: "sport",
    });
  const list = data ?? [];
  return (
    <details className="panel moments" open={!focused}>
      <summary>
        What changed?{" "}
        <span>{data ? list.length + " events" : "Explore your training"}</span>
      </summary>
      <div className="moment-prompts">
        <a className="link" href={question("performance,time,high")}>
          How has my {sport} changed?
        </a>
        <a className="link" href={question("high,time,hrv,sleep,resting")}>
          How did intensity and recovery change?
        </a>
        <a className="link" href="#insights">
          Which patterns repeat?
        </a>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p>Checking completed days…</p>
      ) : !list.length ? (
        <p>
          No changes met the coverage and size thresholds. Try a longer period
          or explore below.
        </p>
      ) : (
        <div className="moment-grid">
          {list.slice(0, more ? undefined : 3).map((e) => (
            <article key={e.link + e.title}>
              <small>
                {dateText(e.day, { dateStyle: "medium" })} ·{" "}
                {e.title.startsWith("Return")
                  ? "Return"
                  : e.sport && e.title.includes(" · ")
                    ? "4 weeks"
                    : "2 weeks"}
              </small>
              <h3>{e.title}</h3>
              <p>{e.text}</p>
              <a className="link" href={e.link}>
                Explore comparison <ArrowRight />
              </a>
              <Explain
                label="Ask AI"
                focus={{ ...eventFocus(e.link), event: e.title }}
              />
            </article>
          ))}
        </div>
      )}
      {list.length > 3 && (
        <button className="link" onClick={() => setMore(!more)}>
          {more ? "Show less" : "All " + list.length + " events"}
        </button>
      )}
      <small>
        Descriptive changes across completed days. Open a comparison to see its
        dates and supporting sessions.
      </small>
    </details>
  );
}
