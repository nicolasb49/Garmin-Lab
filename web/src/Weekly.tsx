import { useEffect, useState } from "react";
import { BookOpen, ChevronDown, RefreshCw } from "lucide-react";
import { api, plus, stamp } from "./model";
import { useLocalData } from "./useRecovery";
import { Answer, type Report } from "./Answer";
import { FeedbackRow } from "./FeedbackRow";
import { recordUse } from "./recordUse";
import { type WeekSummary, weeklyRequest } from "./weekData";

// The archive is indexed by completed Sundays. On the current week, only use
// its date list so the latest saved report never appears beside live totals.
type Archive = {
  latest: string;
  dates: string[];
  report: Report | null;
  busy: boolean;
};

export function useWeeklyArchive(selected: string, today: string) {
  const [version, setVersion] = useState(0);
  const [dates, setDates] = useState<string[]>([]);
  const end = selected && plus(selected, 6);
  const { data, error } = useLocalData<Archive>(
    "analyst/weeks" + (end ? "?end=" + end : ""),
    today + "-" + version,
  );
  function reload() {
    setVersion((n) => n + 1);
  }
  useEffect(() => {
    if (!data) return;
    // Keep archived weeks in the picker while loading another week.
    setDates(data.dates);
    const pending =
      (!end || end === data.latest) && !data.report && version < 12;
    if (!data.busy && !pending) return;
    const t = setTimeout(reload, data.busy ? 3000 : 6000);
    return () => clearTimeout(t);
  }, [data, end, version]);
  return { dates, data, error, reload };
}

export function WeeklyInterpretation({
  summary,
  logVersion,
  archive,
}: {
  summary: WeekSummary;
  logVersion: symbol;
  archive: ReturnType<typeof useWeeklyArchive>;
}) {
  const [expanded, expand] = useState(false);
  const [generated, setGenerated] = useState<{
    report: Report;
    logVersion: symbol;
  }>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const { data, error, reload } = archive;
  const { current, isCurrent } = summary;
  // Only saved reviews are snapshots. A sync may finish during a live request.
  const stale = isCurrent && generated && generated.logVersion !== logVersion;
  const report = generated?.report ?? (isCurrent ? undefined : data?.report);
  const preparing = !isCurrent && data?.busy;

  async function generate() {
    setFailure("");
    setBusy(true);
    const { path, body } = weeklyRequest(summary);
    try {
      const report = await api<Report>(path, "POST", body);
      setGenerated({ report, logVersion });
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(false);
      if (!isCurrent) reload();
    }
  }

  if (!isCurrent && error && !report)
    return (
      <p role="alert">
        {error}{" "}
        <button className="link" onClick={reload}>
          Retry review
        </button>
      </p>
    );
  if (!isCurrent && !data && !report)
    return <p role="status">Checking saved review…</p>;
  if (!current.covered && (isCurrent || !report)) return null;
  if (preparing && !report && !busy)
    return (
      <p role="status">
        Checking for a saved review while the analyst is busy…
      </p>
    );

  return (
    <div className="week-interpretation">
      <button
        className="week-toggle"
        aria-expanded={expanded}
        onClick={() => {
          expand(!expanded);
          if (!expanded) recordUse("weekly");
          if (!expanded && (!report || stale) && !busy) generate();
        }}
      >
        <BookOpen size={17} />
        {isCurrent || report
          ? "Weekly interpretation"
          : "Prepare weekly review"}
        <span>
          {isCurrent
            ? "Week so far"
            : report?.created && "Saved " + stamp(report.created)}
        </span>
        <ChevronDown size={17} />
      </button>
      {expanded && (
        <div className="week-reading">
          {busy && <p role="status">Preparing your interpretation…</p>}
          {failure && (
            <p role="alert">
              {failure}{" "}
              <button
                className="link"
                disabled={busy || preparing}
                onClick={generate}
              >
                Retry
              </button>
            </p>
          )}
          {stale && !busy && !failure && (
            <p role="status">
              The training log has been updated. Refresh the interpretation to
              include the latest records.
            </p>
          )}
          {report && !stale && (
            <>
              <Answer report={report} />
              <FeedbackRow
                source="weekly"
                keyName={report.focus.end ?? "week"}
                title={
                  "Week " +
                  (report.focus.start ?? "") +
                  " – " +
                  report.focus.end
                }
                de={report.answer?.language === "de"}
              />
            </>
          )}
          {report && !!current.covered && !failure && (
            <button
              className="link week-refresh"
              disabled={busy || preparing}
              onClick={generate}
            >
              <RefreshCw />
              {isCurrent ? "Update interpretation" : "Refresh saved review"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
