import test from "node:test";
import assert from "node:assert/strict";
import {
  askLink,
  askScope,
  featureOf,
  firstSport,
  parseRoute,
  sectionOf,
  sections,
  sectionTabs,
} from "../src/routes.ts";

test("every page has one section and existing bookmarks still open", () => {
  const tabs = Object.values(sectionTabs).flat();
  assert.equal(new Set(tabs.map(([id]) => id)).size, tabs.length);
  for (const [id] of tabs) assert.equal(parseRoute("#" + id).page, id);
  for (const id of sections) assert.equal(sectionOf(id), id);
  assert.equal(sectionOf("bricks"), "performance");
  assert.equal(sectionOf("physio"), "recovery");
  assert.equal(sectionOf("review"), "training");
  assert.equal(sectionOf("ask"), "insights");
  assert.equal(sectionOf("settings"), undefined);
  assert.equal(parseRoute("#ask").page, "ask");
  assert.equal(parseRoute("#settings").page, "settings");
  assert.equal(parseRoute("#symptoms").page, "check-in");
  assert.equal(parseRoute("").page, "overview");
  assert.equal(parseRoute("#unknown").page, "overview");
});

test("Insights accepts complaint links and old settings bookmarks", () => {
  const route = parseRoute("#insights?complaint=2-5");
  assert.equal(route.page, "insights");
  assert.equal(route.complaint, "2-5");
  assert.equal(parseRoute("#insights/settings").page, "settings");
  assert.equal(parseRoute("#insights/usefulness").page, "settings");
});

test("old Performance links with a date open Training review", () => {
  assert.equal(parseRoute("#performance").page, "performance");
  const old = parseRoute("#performance?end=2026-01-04");
  assert.equal(old.page, "review");
  assert.equal(old.through, "2026-01-04");
});

test("routes keep tabs and reject impossible or future dates", () => {
  const route = parseRoute("#Swimming/Progress?group=x&end=2999-01-01");
  assert.equal(route.page, "swimming");
  assert.equal(route.tab, "progress");
  assert.equal(route.group, "x");
  assert.equal(route.through, "");
  assert.equal(parseRoute("#review?end=2026-13-01").through, "");
});

test("Performance opens the highest sport-specific priority", () => {
  const p = (...areas) => areas.map((area) => ({ goal: area, area }));
  assert.equal(firstSport(p("health", "strength", "swimming")), "strength");
  assert.equal(
    ["cycling", "running"].includes(firstSport(p("endurance", "swimming"))),
    true,
  );
  assert.equal(typeof firstSport([]), "string");
});

test("Ask receives the dates and sport of the analysis it came from", () => {
  const scope = { sport: "running", start: "2026-01-01", end: "2026-02-01" };
  const link = askLink(scope);
  const { page, query } = parseRoute(link);
  assert.equal(page, "ask");
  assert.deepEqual(askScope(query), scope);
  assert.equal(askLink({}), "#ask");
  const none = { sport: undefined, start: undefined, end: undefined };
  assert.deepEqual(askScope(), none);
  assert.deepEqual(
    askScope("sport=chess&start=2026-02-01&end=2026-01-01"),
    none,
  );
});

test("only views with content of their own are counted", () => {
  const f = (hash) => featureOf(parseRoute(hash));
  assert.equal(f("#swimming/progress"), "swimming");
  assert.equal(f("#insights"), "insights");
  assert.equal(f("#insights/explore"), "insights/explore");
  assert.equal(f("#insights/usefulness"), undefined);
  assert.equal(f("#performance"), undefined);
  assert.equal(f("#settings"), undefined);
});
