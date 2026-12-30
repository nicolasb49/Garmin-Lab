import { sports, today } from "./model.ts";
import { orderedSports, type Priority } from "./progress.ts";

// Six places to start. A section with tabs lists the pages it contains.
export const sections = [
  "overview",
  "timeline",
  "performance",
  "recovery",
  "training",
  "insights",
] as const;
export type Section = (typeof sections)[number];

export const sectionTabs: Partial<
  Record<Section, readonly (readonly [page: string, name: string])[]>
> = {
  performance: [
    ["swimming", "Swimming"],
    ["cycling", "Cycling"],
    ["running", "Running"],
    ["strength", "Strength"],
    ["bricks", "Bricks"],
  ],
  recovery: [
    ["recovery", "Trends"],
    ["check-in", "Daily check-in"],
    ["physio", "Physio-Bericht"],
  ],
  training: [
    ["training", "Calendar"],
    ["activities", "Activities"],
    ["review", "Training review"],
  ],
};

// Settings belongs to no section.
export function sectionOf(page: string): Section | undefined {
  // Ask opens from an analysis and has no entry of its own.
  if (page === "ask") return "insights";
  return sections.find(
    (s) => s === page || sectionTabs[s]?.some(([id]) => id === page),
  );
}

const pages = new Set<string>([
  ...sections,
  ...Object.values(sectionTabs).flatMap((tabs) => tabs.map(([id]) => id)),
  "ask",
  "settings",
]);

const validDay = (day: string | null) =>
  day &&
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  day >= "1990-01-01" &&
  day <= today() &&
  Number.isFinite(Date.parse(day))
    ? day
    : "";

export function parseRoute(hash: string) {
  const [path, query] = hash.replace(/^#/, "").split("?");
  const [route, tab] = path.toLowerCase().split("/");
  const params = new URLSearchParams(query);
  // Bookmarks from earlier versions. Performance with a date was Training review.
  const name =
    route === "insights" && (tab === "settings" || tab === "usefulness")
      ? "settings"
      : route === "symptoms"
        ? "check-in"
        : route === "performance" && params.has("end")
          ? "review"
          : route;
  return {
    page: pages.has(name) ? name : "overview",
    tab,
    query,
    group: params.get("group"),
    complaint: params.get("complaint") ?? undefined,
    through: validDay(params.get("end")),
  };
}

// Performance opens the sport of the highest sport-specific priority.
export function firstSport(priorities: Priority[]) {
  return orderedSports(sports, priorities)[0];
}

// The name under which an opened view is counted. Settings and redirects are not.
export function featureOf({ page, tab }: { page: string; tab?: string }) {
  if (page === "insights" && tab === "explore") return "insights/explore";
  if (
    ["settings", "performance"].includes(page) ||
    (page === "insights" && tab)
  )
    return undefined;
  return page;
}

export type AskScope = { sport?: string; start?: string; end?: string };
export function askLink({ sport, start, end }: AskScope) {
  const params = new URLSearchParams();
  if (sport) params.set("sport", sport);
  if (start) params.set("start", start);
  if (end) params.set("end", end);
  return "#ask" + (params.size ? "?" + params : "");
}
export function askScope(query = ""): AskScope {
  const params = new URLSearchParams(query);
  const sport = params.get("sport") ?? "";
  const start = validDay(params.get("start")),
    end = validDay(params.get("end"));
  const reversed = start && end && start > end;
  return {
    sport: sports.includes(sport) ? sport : undefined,
    start: (!reversed && start) || undefined,
    end: (!reversed && end) || undefined,
  };
}
