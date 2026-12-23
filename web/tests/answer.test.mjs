import test from "node:test";
import assert from "node:assert/strict";
import { groupSources } from "../src/answerData.ts";
const facts = ["F1", "F2", "F3", "F4"].map((id) => ({ id }));

test("brick filters and pace stay visible alongside the cited evidence", () => {
  const { top, all } = groupSources({
    focus: { topic: "bricks" },
    facts,
    comments: [{ source: "F4" }, { source: "F2" }],
  });
  assert.deepEqual(top, [facts[0], facts[1], facts[3]]);
  assert.deepEqual(all, [facts[2]]);
});

test("unavailable and unrecognized model replies retain all measured sources", () => {
  for (const comments of [[], [{ source: "missing" }]]) {
    const { top, all } = groupSources({
      focus: { topic: "performance" },
      facts,
      comments,
    });
    assert.deepEqual(top, facts.slice(0, 3));
    assert.deepEqual([...top, ...all], facts);
  }
});

import { citedSources } from "../src/answerData.ts";
test("references follow paragraph order and keep all underlying sources", () => {
  const answer = { paragraphs: [{ source: "F3" }, { source: "F1" }] };
  assert.deepEqual(citedSources({ facts, answer }), [
    facts[2],
    facts[0],
    facts[1],
    facts[3],
  ]);
  assert.deepEqual(citedSources({ facts }), facts);
});
