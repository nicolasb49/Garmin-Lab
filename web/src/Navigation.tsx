import { useEffect } from "react";
import {
  AlertCircle,
  CalendarDays,
  ChartGantt,
  ChartNoAxesCombined,
  Cloud,
  CloudCheck,
  HeartPulse,
  LayoutDashboard,
  MessageCircle,
  RefreshCw,
  Settings as Cog,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { type Status, stamp } from "./model";
import type { Priority } from "./progress";
import {
  type AskScope,
  type Section,
  askLink,
  firstSport,
  sectionOf,
  sections,
  sectionTabs,
} from "./routes";
import { useRecovery } from "./useRecovery";

const entries: Record<Section, [name: string, Icon: LucideIcon]> = {
  overview: ["Overview", LayoutDashboard],
  timeline: ["Timeline", ChartGantt],
  performance: ["Performance", TrendingUp],
  recovery: ["Recovery", HeartPulse],
  training: ["Training", CalendarDays],
  insights: ["Insights", ChartNoAxesCombined],
};

export function Navigation({
  page,
  status,
}: {
  page: string;
  status?: Status;
}) {
  const current = sectionOf(page);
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
        {sections.map((id) => {
          const [name, Icon] = entries[id];
          return (
            <a
              key={id}
              href={"#" + id}
              aria-current={
                page === id ? "page" : current === id ? "true" : undefined
              }
            >
              <Icon />
              {name}
            </a>
          );
        })}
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

export function SectionTabs({
  page,
  through,
}: {
  page: string;
  through: string;
}) {
  const section = sectionOf(page);
  const tabs = section && sectionTabs[section];
  if (!tabs) return null;
  // A selected date stays with the check-in and the report it belongs to.
  const dated = ["check-in", "physio"];
  const query = through && dated.includes(page) ? "?end=" + through : "";
  return (
    <nav className="section-tabs" aria-label={entries[section][0]}>
      {tabs.map(([id, name]) => (
        <a
          key={id}
          href={"#" + id + (dated.includes(id) ? query : "")}
          aria-current={page === id ? "page" : undefined}
        >
          {name}
        </a>
      ))}
    </nav>
  );
}

export function PerformanceHome() {
  const { data, error } = useRecovery<{
    goals: string[];
    focus: Record<string, string>;
    suggestions: Record<string, string>;
  }>("preferences?editor=true");
  useEffect(() => {
    if (!data && !error) return;
    const priorities: Priority[] = (data?.goals ?? []).map((goal) => ({
      goal,
      area: data?.focus[goal] ?? data?.suggestions[goal] ?? "",
    }));
    // Replace the entry so that Back leaves the section.
    location.replace("#" + firstSport(priorities));
  }, [data, error]);
  return <p role="status">Opening your top sport…</p>;
}

export function AskLink(scope: AskScope) {
  return (
    <a className="link" href={askLink(scope)}>
      <MessageCircle size={15} /> Ask about this
    </a>
  );
}
