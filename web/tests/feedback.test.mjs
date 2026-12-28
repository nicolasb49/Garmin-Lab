import test from "node:test";
import assert from "node:assert/strict";
import { feedbackKey, initialNote, unanswered } from "../src/feedback.ts";

test("feedbackKey is stable across equivalent focuses and includes event when present", () => {
  const base = {
    topic: "performance",
    sport: "running",
    start: "2026-01-01",
    end: "2026-03-01",
  };
  assert.equal(
    feedbackKey(base),
    feedbackKey({
      end: "2026-03-01",
      start: "2026-01-01",
      sport: "running",
      topic: "performance",
      previous: "2025-11-01",
    }),
  );
  assert.equal(feedbackKey({ ...base, event: "" }), feedbackKey(base));
  assert.equal(feedbackKey({ ...base, event: "   " }), feedbackKey(base));
  assert.notEqual(feedbackKey({ ...base, event: "10 km" }), feedbackKey(base));
  assert.equal(
    feedbackKey({ ...base, event: "10 km" }),
    feedbackKey({ ...base, event: " 10 km " }),
  );
});

test("feedbackKey handles missing optional fields and clamps to 500 characters", () => {
  const shortKey = feedbackKey({ topic: "weekly" });
  assert.equal(shortKey, "weekly|||");
  const longEvent = "x".repeat(600);
  const longKey = feedbackKey({
    topic: "performance",
    sport: "swimming",
    start: "2026-01-01",
    end: "2026-03-01",
    event: longEvent,
  });
  assert.equal(longKey.length, 500);
});

test("answers over the same dates stay apart by exercise and relationship", () => {
  const base = { topic: "performance", sport: "strength" };
  const press = { ...base, benchmark: ["load", "Leg press", "12 reps", "kg"] };
  const raise = { ...base, benchmark: ["load", "Calf raise", "12 reps", "kg"] };
  assert.notEqual(feedbackKey(press), feedbackKey(raise));
  assert.equal(
    feedbackKey({ ...base, benchmark: null, query: null }),
    feedbackKey(base),
  );
  assert.notEqual(
    feedbackKey({ ...base, query: { x: "hrv" } }),
    feedbackKey(base),
  );
});

test("an unanswered question fits the limits and keeps its text in the note", () => {
  const saved = unanswered("  " + "q".repeat(600));
  assert.equal(saved.outcome, "unhelpful");
  assert.ok(saved.key.length <= 500 && saved.note.length <= 500);
  assert.equal(unanswered(" Why? ").note, "Why?");
  assert.ok(!unanswered("Why?").title.includes("Why?"));
});

test("initialNote prefills question only for unhelpful and caps at 500 characters", () => {
  assert.equal(initialNote("changed", "Why did pace drop?"), "");
  assert.equal(initialNote("informed", "Why did pace drop?"), "");
  assert.equal(
    initialNote("unhelpful", "Why did pace drop?"),
    "Why did pace drop?",
  );
  assert.equal(initialNote("unhelpful"), "");
  assert.equal(initialNote("unhelpful", "q".repeat(600)).length, 500);
});
