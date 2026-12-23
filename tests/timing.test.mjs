// The time planner on the guide page: measured rates, one step after the other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateReview, formatMinutes, RATES } from "../site/js/timing.js";

test("a review's model-server time follows the measured rates", () => {
  const e = estimateReview({ records: 11000, keptShare: 0.1, included: 60, items: 45, citations: false });
  const by = Object.fromEntries(e.steps.map(s => [s.id, s.min]));
  assert.equal(Math.round(by.tiab), Math.round(11000 / RATES.tiab));          // 500 min: the largest part
  assert.equal(by.library, null);                                             // your time, not the server's
  assert.equal(Math.round(by.extract), 20);                                   // 60 papers, 45 items: 3 a minute
  assert.ok(e.totalMin > by.tiab && e.totalMin < by.tiab * 1.5);
  assert.ok(estimateReview({ records: 11000, keptShare: 0.1, included: 60, citations: true }).totalMin > e.totalMin, "a citation search adds time");
  assert.equal(formatMinutes(500), "8 h 20 min");
  assert.equal(formatMinutes(0.3), "< 1 min");
  assert.equal(formatMinutes(119.7), "2 h 00 min");
});
