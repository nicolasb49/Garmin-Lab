import { useEffect, useState } from "react";
import { ArrowRight, CalendarRange } from "lucide-react";
import { api, dateText, today, stamp, plus } from "./model";
import { useLocalData } from "./useRecovery";
import { Answer, type Report } from "./Answer";

type Archive = {
  latest: string;
  dates: string[];
  report: Report | null;
  busy: boolean;
};
export function Weekly() {
  const [date, select] = useState(""),
    [version, refresh] = useState(0),
    [expanded, expand] = useState(false),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState("");
  const { data, error } = useLocalData<Archive>(
    "analyst/weeks" + (date ? "?end=" + date : ""),
    today() + "-" + version,
  );
  const end = date || data?.latest;
  useEffect(() => {
    if (!data || date || data.report || (version > 12 && !data.busy)) return;
    const t = setTimeout(() => refresh((n) => n + 1), data.busy ? 3000 : 6000);
    return () => clearTimeout(t);
  }, [data, date, version]);
  async function generate() {
    setFailure("");
    setBusy(true);
    try {
      await api("analyst/weeks", "POST", { end });
      refresh((v) => v + 1);
      expand(true);
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (error) return <p role="alert">{error}</p>;
  if (!data || !end) return null;
  const r = data.report;
  const working = busy || data.busy;
  const heading = plus(end, -6);
  return (
    <section className="panel weekly-review">
      <div className="section-title">
        <h2>
          <CalendarRange size={19} />
          Weekly review
        </h2>
        <select
          aria-label="Weekly archive"
          value={date}
          disabled={working}
          onChange={(e) => {
            select(e.target.value);
            expand(true);
            setFailure("");
          }}
        >
          <option value="">Latest completed week</option>
          {data.dates
            .filter((d) => d !== data.latest)
            .map((d) => (
              <option key={d} value={d}>
                Through {dateText(d, { dateStyle: "medium" })}
              </option>
            ))}
        </select>
      </div>
      <small>
        {dateText(heading)} – {dateText(end, { dateStyle: "medium" })}
        {r?.created ? " · Saved " + stamp(r.created) : ""}
      </small>
      {!expanded && r && (
        <p>
          {r.answer ? (
            r.answer.paragraphs[0].text
          ) : r.comments[0] ? (
            <>
              <strong>AI interpretation · </strong>
              {r.comments[0].interpretation}
            </>
          ) : (
            r.facts.find((f) => f.title === "All training")?.text ||
            r.facts[0]?.text
          )}
        </p>
      )}
      {expanded && r && <Answer report={r} />}
      {working && <p role="status">Preparing your review…</p>}
      {failure && <p role="alert">{failure}</p>}
      <div className="weekly-actions">
        {r && (
          <button
            className="link"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? "Collapse" : "Read weekly review"} <ArrowRight />
          </button>
        )}
        {(!r || expanded) && (
          <button disabled={working} className="secondary" onClick={generate}>
            {r ? "Refresh saved review" : "Prepare review"}
          </button>
        )}
        <a className="link" href="#review">
          28-day review
        </a>
      </div>
    </section>
  );
}
