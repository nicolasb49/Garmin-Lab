import test from "node:test";
import assert from "node:assert/strict";
import { rarelyOpened } from "../src/usefulnessData.ts";

test("no view is called unused before twelve recorded weeks", () => {
  const features = [
    { name: "Overview", days: 40 },
    { name: "Ask", days: 0 },
  ];
  const tracking = { enabled: true, days: 83, required: 84 };
  assert.equal(rarelyOpened({ tracking, features }), undefined);
  assert.equal(
    rarelyOpened({
      tracking: { enabled: false, days: 200, required: 84 },
      features,
    }),
    undefined,
  );
  assert.deepEqual(
    rarelyOpened({ tracking: { ...tracking, days: 84 }, features }).map(
      (f) => f.name,
    ),
    ["Ask"],
  );
});
