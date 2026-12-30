import { ConversationProvider } from "./Conversation";
import { EvidenceContext } from "./Answer";
import { defaultWeeks } from "./progress";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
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
} from "./model";
import { Navigation, PerformanceHome, SectionTabs } from "./Navigation";
import { useRecorded } from "./recordUse";
import { featureOf, parseRoute } from "./routes";

import { Training, Builder } from "./Training";
import { Activities, Details } from "./Activities";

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
function App() {
  const [{ page, tab, group, through, query, complaint }, setPage] = useState(
      () => parseRoute(location.hash),
    ),
    [log, setLog] = useState<Log>(),
    [status, setStatus] = useState<Status>(),
    [err, setErr] = useState("");
  useRecorded(featureOf({ page, tab }));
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
      setPage(parseRoute(location.hash));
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
          <SectionTabs page={page} through={through} />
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
                  {page === "performance" && <PerformanceHome />}
                  {page === "ask" && <Ask key={query} query={query} />}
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
                    <Insights
                      {...view}
                      tab={tab}
                      complaint={complaint}
                      inspecting={!!detail}
                    />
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
