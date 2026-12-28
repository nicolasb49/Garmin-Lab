import test from "node:test";
import assert from "node:assert/strict";
import {
  footballSummary,
  leadEvidence,
  ratedDays,
  ratingLabel,
  symptomSummary,
  trainingSummary,
} from "../src/overviewData.ts";

const block = (time, sessions = 3) => ({ time, sessions });
const training = (previous, current, drivers = []) => ({
  previous: block(previous),
  current: block(current),
  change: {
    previous,
    current,
    delta: previous == null || current == null ? null : current - previous,
  },
  drivers,
});

test("name the size of a training change and the sports behind it", () => {
  assert.equal(
    trainingSummary(training(32700, 50520, ["swimming", "strength"])),
    "14h 02m of training in the last 14 days, 4h 57m more than in the 14 before. Swimming and strength account for most of the change.",
  );
  assert.match(
    trainingSummary(training(7200, 3600, ["running"])),
    /1h 00m less .* Running accounts for most/,
  );
  assert.match(trainingSummary(training(3600, 3620)), /the same as/);
});

test("missing measurements never become a change or a rest period", () => {
  assert.match(trainingSummary(training(null, 3600)), /cannot be compared/);
  const empty = { ...training(null, null), drivers: [] };
  empty.previous = empty.current = block(null, 0);
  assert.match(trainingSummary(empty), /No training recorded/);
  assert.match(trainingSummary(training(0, 0)), /No training recorded/);
});

test("an unrated date is not a symptom-free date", () => {
  const history = [
    { day: "2026-01-01", level: null },
    { day: "2026-01-02", level: 0 },
    { day: "2026-01-03", level: 2 },
  ];
  const other = [{ day: "2026-01-02", level: 4 }];
  const symptoms = [{ history }, { history: other }];
  assert.equal(ratedDays(symptoms), 2);
  assert.match(symptomSummary(symptoms), /2 of the last 14 days/);
  assert.equal(symptomSummary([]), "No symptom ratings in the last 14 days.");
});

test("a missing rating is never shown as symptom-free", () => {
  assert.equal(ratingLabel(0), "0/10");
  assert.equal(ratingLabel(null), "Not rated");
  assert.equal(ratingLabel(null, true), "Still to come");
  assert.equal(ratingLabel(3, true), "3/10");
});

test("football reports participation and says when there is none", () => {
  assert.equal(
    footballSummary({ sessions: 0, last: null }),
    "No football sessions recorded.",
  );
  assert.match(
    footballSummary({ sessions: 0, last: "2026-01-02" }),
    /^No football sessions in the last 12 weeks · last on 2 Jan 2026$/,
  );
  assert.match(
    footballSummary({ sessions: 1, last: "2026-01-02" }),
    /^1 football session in/,
  );
});

test("the focus uses the top priority and skips a sport without a comparison", () => {
  const sport = (sport, delta) => ({
    kind: "sport",
    sport,
    highlight: delta === undefined ? null : { delta },
  });
  const progress = (...evidence) => [{ goals: ["A"], evidence }];
  assert.equal(
    leadEvidence(progress(sport("cycling"), sport("running", 0))).sport,
    "running",
  );
  assert.equal(leadEvidence(progress(sport("cycling"))).sport, "cycling");
  assert.equal(
    leadEvidence([{ goals: [], evidence: [sport("running", 1)] }]),
    undefined,
  );
  assert.equal(leadEvidence([]), undefined);
});
