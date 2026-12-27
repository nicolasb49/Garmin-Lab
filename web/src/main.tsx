import { ConversationProvider } from "./Conversation";
import { EvidenceContext } from "./Answer";
import { defaultWeeks } from "./progress";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  RefreshCw,
  AlertCircle,
  Settings as Cog,
  LayoutDashboard,
  CalendarDays,
  FileText,
  HeartPulse,
  ChartNoAxesCombined,
  ChartGantt,
  MessageCircle,
  Activity as Pulse,
  CloudCheck,
  Cloud,
} from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import {
  api,
  type Plan,
  type Activity,
  type Status,
  type Log,
  today,
  sports,
  sportName,
  stamp,
} from "./model";

import { Training, Builder } from "./Training";
import { Activities, Details } from "./Activities";

import { SportIcon } from "./components";
import { Review } from "./Review";
import { RecoveryHistory } from "./Recovery";
import { CheckInPage } from "./CheckInPage";
import "./analysis.css";
import { Settings } from "./Settings";

import type { EditorRequest } from "./strength";
import "./local.css";
import "./progress.css";
import "./timeline.css";

const Overview = lazy(() => import("./Overview"));
const SportPage = lazy(() => import("./SportPage"));
const StrengthEditor = lazy(() => import("./StrengthEditor"));
const Ask = lazy(() => import("./Ask"));
const Insights = lazy(() => import("./Insights"));
const Timeline = lazy(() => import("./Timeline"));
const Bricks = lazy(() => import("./Bricks"));
const Physio = lazy(() => import("./Physio"));
const navigation = [
  ["overview", "Overview", LayoutDashboard],
  ["timeline", "Timeline", ChartGantt],
  ["insights", "Insights", ChartNoAxesCombined],
  ["ask", "Ask", MessageCircle],
  ["activities", "Activities", Pulse],
  ["training", "Calendar", CalendarDays],
  ["check-in", "Daily check-in", HeartPulse],
  ["physio", "Physio-Bericht", FileText],
] as const;
function readRoute() {
  const [path, query] = location.hash.slice(1).split("?");
  const [route, tab] = path.toLowerCase().split("/");
  // Keep old Performance and Symptoms bookmarks working.
  const name =
    route === "performance"
      ? "review"
      : route === "symptoms"
        ? "check-in"
        : route;
  const page = [
    ...navigation.map(([id]) => id),
    ...sports,
    "review",
    "bricks",
    "recovery",
    "settings",
  ].includes(name)
    ? name
    : "overview";
  const params = new URLSearchParams(query);
  const end = params.get("end") ?? "";
  const through =
    /^\d{4}-\d{2}-\d{2}$/.test(end) &&
    end >= "1990-01-01" &&
    end <= today() &&
    Number.isFinite(Date.parse(end))
      ? end
      : "";
  return { page, tab, query, group: params.get("group"), through };
}
function Navigation({ page, status }: { page: string; status?: Status }) {
  const current = ["review", "recovery"].includes(page) ? "overview" : page;
  const SyncIcon = status?.running
    ? RefreshCw
    : status?.issues.length
      ? AlertCircle
      : status?.success
        ? CloudCheck
        : Cloud;
  return (
    <header className="sidebar">
      <a href="#overview" className="brand">
        <svg viewBox="0 0 42 32" width={34} height={28} aria-hidden="true">
          <path
            fill="currentColor"
            d="M1 28 16 4h8L9 28zm12 0L28 4l13 24H30l-4-7h4l-2.6-5L20 28z"
          />
        </svg>
        Garmin Lab
      </a>
      <nav className="primary-nav" aria-label="Workspace">
        {navigation.map(([id, name, Icon]) => (
          <a
            key={id}
            href={"#" + id}
            aria-current={current === id ? "page" : undefined}
          >
            <Icon />
            {name}
          </a>
        ))}
      </nav>
      <nav className="sport-nav" aria-label="Sports">
        <span className="eyebrow">Sports</span>
        {sports.map((sport) => (
          <a
            key={sport}
            href={"#" + sport}
            aria-label={sportName(sport)}
            aria-current={current === sport ? "page" : undefined}
          >
            <SportIcon sport={sport} />
            {sport === "strength" ? "Strength" : sportName(sport)}
          </a>
        ))}
      </nav>
      <nav className="preferences" aria-label="Preferences">
        <a
          href="#settings"
          aria-label="Settings"
          aria-current={page === "settings" ? "page" : undefined}
        >
          <Cog />
          <span>Settings</span>
        </a>
      </nav>
      {status && (
        <a
          className="connection"
          href="#settings"
          aria-label="Garmin sync details"
          title={status.phase || stamp(status.success)}
        >
          <SyncIcon
            className={
              status.running
                ? "animate-spin"
                : status.issues.length
                  ? "warning"
                  : status.success
                    ? "connected"
                    : ""
            }
          />
          <span>
            <b>Garmin Connect</b>
            <small>
              {status.running
                ? "Syncing…"
                : status.issues.length
                  ? "Sync issues"
                  : !status.configured
                    ? "Connect account"
                    : status.success
                      ? "Synced " + stamp(status.success)
                      : "Ready to sync"}
            </small>
          </span>
        </a>
      )}
    </header>
  );
}
function App() {
  const [{ page, tab, group, through, query }, setPage] = useState(readRoute),
    [log, setLog] = useState<Log>(),
    [status, setStatus] = useState<Status>(),
    [err, setErr] = useState("");
  const [weeks, change] = useState(String(defaultWeeks));
  const [editor, logStrength] = useState<EditorRequest>();
  const [plan, edit] = useState<Plan>(),
    [detail, setDetail] = useState<Activity[]>();
  const [journal, showJournal] = useState(false);
  function open(rows?: Activity[], withJournal = false) {
    showJournal(withJournal);
    setDetail(rows);
  }
  function go(p: string) {
    location.hash = p.toLowerCase();
  }
  async function reload() {
    const data = await api<Log>("log");
    setLog(data);
  }
  async function workoutSaved(id?: string) {
    const data = await api<Log>("log");
    setLog(data);
    logStrength(undefined);
    const saved = data.activities.find((a) => a.id === id);
    open(saved ? [saved] : undefined);
  }
  async function sync() {
    try {
      await api("sync", "POST");
      setStatus(await api<Status>("status"));
      setErr("");
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  useEffect(() => {
    let stop = false,
      timer: number,
      last = "",
      date = today();
    function navigate() {
      setPage(readRoute());
      window.scrollTo(0, 0);
      edit(undefined);
      logStrength(undefined);
      open(undefined);
    }
    async function check() {
      let delay = 15000;
      try {
        const s = await api<Status>("status");
        if (stop) return;
        setStatus(s);
        delay = s.running ? 2000 : 15000;
        const key = [s.activities, s.days, s.finished, s.running].join(",");
        if (last !== key || date !== today()) {
          await reload();
          last = key;
          date = today();
        }
        setErr("");
      } catch (e) {
        setErr("Cannot reach Garmin Lab. Retrying…");
        delay = 4000;
      }
      if (!stop) timer = window.setTimeout(check, delay);
    }
    window.addEventListener("hashchange", navigate);
    check();
    return () => {
      stop = true;
      clearTimeout(timer);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);
  const view = log && { ...log, edit, open, go, logStrength };
  return (
    <>
      <Navigation page={page} status={status} />
      <main>
        <div className="shell">
          {err && (
            <div role="alert" className="notice">
              {err}
            </div>
          )}
          {status && view ? (
            <>
              {page !== "settings" &&
                (status.issues.length > 0 ||
                  (status.running && !view.activities.length)) && (
                  <button className="notice" onClick={() => go("Settings")}>
                    {status.running
                      ? status.phase +
                        " · " +
                        status.activities +
                        " activities imported"
                      : status.issues.length + " sync issues · View details"}
                  </button>
                )}
              <EvidenceContext.Provider value={view}>
                <Suspense fallback={<p>Loading analysis…</p>}>
                  {page === "overview" && (
                    <Overview
                      {...view}
                      status={status}
                      weeks={weeks}
                      change={change}
                    />
                  )}
                  {page === "training" && (
                    <Training key={tab} {...view} week={tab} />
                  )}
                  {page === "activities" && (
                    <Activities key={tab} {...view} initialSport={tab} />
                  )}
                  {page === "check-in" && (
                    <CheckInPage
                      key={through}
                      initialDay={through || today()}
                    />
                  )}
                  {page === "physio" && (
                    <Physio
                      key={through}
                      through={through}
                      activities={view.activities}
                    />
                  )}
                  {page === "review" && (
                    <Review key={through} {...view} through={through} />
                  )}
                  {page === "bricks" && <Bricks {...view} reload={reload} />}
                  {page === "ask" && <Ask />}
                  {page === "timeline" && (
                    <Timeline
                      key={[tab, query].join("/")}
                      query={query ?? ""}
                      {...view}
                      through={through}
                      initialSport={tab}
                      group={group}
                      weeks={weeks}
                      change={change}
                    />
                  )}
                  {page === "insights" && (
                    <Insights {...view} tab={tab} inspecting={!!detail} />
                  )}
                  {page === "recovery" && <RecoveryHistory {...view} />}
                  {sports.includes(page) && (
                    <SportPage
                      reload={reload}
                      key={page}
                      {...view}
                      sport={page}
                      tab={tab}
                      weeks={weeks}
                      change={change}
                    />
                  )}
                  {page === "settings" && (
                    <Settings
                      profile={view.profile}
                      status={status}
                      reload={reload}
                      sync={sync}
                    />
                  )}
                </Suspense>
              </EvidenceContext.Provider>
              {plan && (
                <Builder
                  initial={plan}
                  close={() => edit(undefined)}
                  done={reload}
                />
              )}
              {detail && (
                <Details
                  key={detail.map((a) => a.id).join("/")}
                  rows={detail}
                  journal={journal}
                  close={() => open(undefined)}
                  reload={reload}
                  activities={view.activities}
                  logStrength={logStrength}
                  done={workoutSaved}
                />
              )}
              {editor && (
                <Suspense fallback={<p>Loading workout…</p>}>
                  <StrengthEditor
                    {...editor}
                    activities={view.activities}
                    close={() => logStrength(undefined)}
                    done={workoutSaved}
                  />
                </Suspense>
              )}
            </>
          ) : (
            !err && <p className="py-12">Loading training log…</p>
          )}
        </div>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <ConversationProvider>
    <App />
  </ConversationProvider>,
);
