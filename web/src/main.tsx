import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { RefreshCw, AlertCircle, Settings2 } from "lucide-react";
import "@fontsource-variable/inter";
import "./style.css";
import {
  api,
  type Plan,
  type Activity,
  type Status,
  type Log,
  today,
} from "./model";
import { Overview } from "./Overview";
import { Training, Builder } from "./Training";
import { Activities, Details } from "./Activities";
import { Performance } from "./Performance";
import { Settings } from "./Settings";

const pages = ["Overview", "Training", "Activities", "Performance", "Settings"];
function locationPage() {
  return (
    pages.find((p) => p.toLowerCase() === location.hash.slice(1)) ?? pages[0]
  );
}
function App() {
  const [page, setPage] = useState(locationPage),
    [log, setLog] = useState<Log>(),
    [status, setStatus] = useState<Status>(),
    [err, setErr] = useState("");
  const [plan, edit] = useState<Plan>(),
    [detail, open] = useState<Activity[]>();
  function go(p: string) {
    location.hash = p.toLowerCase();
  }
  async function reload() {
    setLog(await api<Log>("log"));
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
      setPage(locationPage());
      window.scrollTo(0, 0);
      edit(undefined);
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
  const view = log && { ...log, edit, open, go };
  return (
    <>
      <header>
        <div className="shell top">
          <a href="#overview" className="brand">
            <svg viewBox="0 0 42 32" width={37} height={30} aria-hidden="true">
              <path
                fill="currentColor"
                d="M1 28 16 4h8L9 28zm12 0L28 4l13 24H30l-4-7h4l-2.6-5L20 28z"
              />
            </svg>
            Garmin <span>Lab</span>
          </a>
          <nav>
            {pages.map((p) => (
              <a
                key={p}
                href={"#" + p.toLowerCase()}
                aria-current={page === p ? "page" : undefined}
              >
                {p}
              </a>
            ))}
          </nav>
          <div className="user">
            {status && (
              <button
                className="sync"
                onClick={() => go("Settings")}
                title={status.phase || "Sync details"}
              >
                {status.running ? (
                  <RefreshCw size={14} className="animate-spin" />
                ) : status.issues.length ? (
                  <AlertCircle color="#ff9669" size={15} />
                ) : (
                  <i className={status.success ? "ok" : ""} />
                )}{" "}
                {status.running
                  ? "Syncing"
                  : status.issues.length
                    ? "Sync issues"
                    : status.success
                      ? "Synced"
                      : status.configured
                        ? "Ready"
                        : "Connect"}
              </button>
            )}
            <button
              aria-label="Athlete profile"
              className="avatar"
              onClick={() => go("Settings")}
            >
              {log?.profile.name ? (
                log.profile.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((n) => n[0])
                  .join("")
                  .toUpperCase()
              ) : (
                <Settings2 size={17} />
              )}
            </button>
          </div>
        </div>
      </header>
      <main className="shell">
        {err && (
          <div role="alert" className="notice">
            {err}
          </div>
        )}
        {status && view ? (
          <>
            {page !== "Settings" &&
              (status.running || status.issues.length > 0) && (
                <button className="notice" onClick={() => go("Settings")}>
                  {status.running
                    ? status.phase +
                      " · " +
                      status.activities +
                      " activities imported"
                    : status.issues.length + " sync issues · View details"}
                </button>
              )}
            {page === "Overview" && <Overview {...view} status={status} />}
            {page === "Training" && <Training {...view} />}
            {page === "Activities" && <Activities {...view} />}
            {page === "Performance" && <Performance {...view} />}
            {page === "Settings" && (
              <Settings
                profile={view.profile}
                status={status}
                reload={reload}
                sync={sync}
              />
            )}
            {plan && (
              <Builder
                initial={plan}
                close={() => edit(undefined)}
                done={reload}
              />
            )}
            {detail && <Details rows={detail} close={() => open(undefined)} />}
          </>
        ) : (
          !err && <p className="py-12">Loading training log…</p>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
