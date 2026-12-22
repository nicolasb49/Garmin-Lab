import test from "node:test";
import assert from "node:assert/strict";
import { brickFocus, eventFocus } from "../src/chartFocus.ts";
import { defaults } from "../src/brickData.ts";
test("explanations retain selected days, zero limits and missing filters", () => {
  const f = brickFocus(
    { ...defaults, transition: ["0", "5"], intensity: ["75", "85"] },
    true,
    "2025-01-01",
    "2025-04-04",
    "abc",
  );
  assert.deepEqual(f.filters.duration, [null, null]);
  assert.deepEqual(f.filters.transition, [0, 5]);
  assert.equal(f.start, "2025-01-01");
  assert.equal(f.filters.run, "abc");
  assert.ok(f.filters.temperature);
});
test("timeline explanations retain exact matching conditions and scope", () => {
  const group = ["pace", "5 km", "Road & trail", "pace"];
  const q = eventFocus(
    "#timeline/running?scope=sport&from=2025-04-04&group=" +
      encodeURIComponent(JSON.stringify(group)),
  );
  assert.deepEqual(q.benchmark, group);
  assert.equal(q.sport, "running");
  assert.equal(q.all_sports, false);
});
