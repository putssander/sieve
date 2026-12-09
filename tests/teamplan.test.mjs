// Dividing work among a team: plans, status, adopting agreed decisions, resolving conflicts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makePlan, planStatus, adoptAgreed, resolveConflict, assignees, YOU } from "../site/js/teamplan.js";
import { blindCopy } from "../site/js/team.js";

const rids = Array.from({ length: 30 }, (_, i) => `r${i + 1}`);
const project = () => ({ id: "p1", name: "P", records: rids.map(rid => ({ rid, title: rid })), fulltext: {}, screening: { runs: {}, human: {}, human_ft: {} }, extraction: { fields: [] }, team: {} });

test("split: every record once, loads even", () => {
  const pl = makePlan(rids, [YOU, "Anna", "Ben"], { mode: "split" });
  assert.deepEqual(Object.values(pl.assign).map(a => a.length), [10, 10, 10]);
  assert.equal(new Set(Object.values(pl.assign).flat()).size, 30);
});

test("double: every record twice by two different people; every pair shares records", () => {
  const pl = makePlan(rids, [YOU, "Anna", "Ben"], { mode: "double" });
  for (const rid of rids) { const w = assignees(pl, rid); assert.equal(w.length, 2); assert.notEqual(w[0], w[1]); }
  assert.deepEqual(Object.values(pl.assign).map(a => a.length), [20, 20, 20]);
  assert.throws(() => makePlan(rids, ["Anna"], { mode: "double" }), /at least two people/);
});

test("sample: 20% by two, the rest by one", () => {
  const pl = makePlan(rids, ["Anna", "Ben"], { mode: "sample", pct: 20 });
  assert.equal(rids.filter(rid => assignees(pl, rid).length === 2).length, 6);
  assert.equal(rids.filter(rid => assignees(pl, rid).length === 1).length, 24);
});

test("the same input gives the same plan (reproducible)", () => {
  assert.deepEqual(makePlan(rids, ["A", "B"], { mode: "double" }).assign, makePlan(rids, ["A", "B"], { mode: "double" }).assign);
});

test("status, κ per pair, adopting agreements and resolving a conflict", () => {
  const p = project();
  const pl = makePlan(rids.slice(0, 4), [YOU, "Anna"], { mode: "double" });
  p.team.plans = { screening: pl };
  p.team.reviewers = { Anna: { screening: { r1: { decision: "Include" }, r2: { decision: "Exclude" }, r3: { decision: "Include" } } } };
  const mine = { r1: "Include", r2: "Exclude", r3: "Exclude", r4: "Include" };
  for (const [rid, d] of Object.entries(mine)) p.screening.human[rid] = { decision: d };
  let st = planStatus(p, pl);
  assert.equal(st.waiting, 1);                       // r4: Anna has not decided
  assert.equal(st.conflict, 1);                      // r3
  assert.equal(st.agree, 2);                         // r1, r2
  assert.equal(st.pairK[0].n, 3);
  assert.equal(adoptAgreed(p, pl), 2);
  assert.ok(p.screening.human.r1.team_adopted);
  resolveConflict(p, pl, "r3", "Include");
  assert.equal(p.screening.human.r3.decision, "Include");
  assert.deepEqual(p.screening.human.r3.team_resolved.decisions, { you: "Exclude", Anna: "Include" });
  st = planStatus(p, pl);
  assert.equal(st.conflict, 0); assert.equal(st.agree, 0);
});

test("split between two teammates: their decision is adopted, never over yours", () => {
  const p = project();
  const pl = makePlan(["r1", "r2"], ["Anna", "Ben"], { mode: "split" });
  p.team.reviewers = { Anna: { screening: {} }, Ben: { screening: {} } };
  for (const m of ["Anna", "Ben"]) for (const rid of pl.assign[m]) p.team.reviewers[m].screening[rid] = { decision: "Exclude", reason: "Not met: design" };
  p.screening.human[pl.assign.Ben[0]] = { decision: "Include" };   // you decided this one yourself
  assert.equal(adoptAgreed(p, pl), 1);
  assert.equal(p.screening.human[pl.assign.Ben[0]].decision, "Include");
  assert.equal(p.screening.human[pl.assign.Anna[0]].decision, "Exclude");
  assert.equal(p.screening.human[pl.assign.Anna[0]].by, "Anna");
});

test("a team member's package holds only their records", () => {
  const p = project();
  const copy = blindCopy(p, "Anna", { screening: ["r1", "r2"] }, { only: ["r1", "r2"] });
  assert.deepEqual(copy.records.map(r => r.rid), ["r1", "r2"]);
  assert.equal(copy.team.origin.reviewer, "Anna");
});

test("Excel package: the reviewer's records with empty Decision/Reason, criteria, and lines Sieve reads back", async () => {
  const { packageSheets, decisionsFromSheet, normDecision } = await import("../site/js/teamsheet.js");
  const p = project(); p.criteria = [{ id: "c1", label: "Adults", description: "18 years or older" }];
  const { records, info } = packageSheets(p, "Anna", ["r1", "r2", "r3"], "screening");
  assert.deepEqual(records.map(r => r.ID), ["r1", "r2", "r3"]);
  assert.equal(records[0].Decision, "");
  assert.ok(info.some(r => r[0] === "Adults"));
  // Anna fills it in Excel, in her own words.
  records[0].Decision = "i"; records[1].Decision = "Excluded"; records[1].Reason = "children"; records[2].Decision = "perhaps";
  const res = decisionsFromSheet(records, info);
  assert.equal(res.file.reviewer, "Anna");
  assert.deepEqual(res.file.screening.r1.decision, "Include");
  assert.deepEqual(res.file.screening.r2, { ...res.file.screening.r2, decision: "Exclude", reason: "children" });
  assert.equal(res.unreadable[0].rid, "r3", "an unknown word is reported, not guessed");
  assert.equal(normDecision("U"), "Unclear"); assert.equal(normDecision(""), null);
  // Back into the project like a returned Sieve copy.
  const { mergeDecisions } = await import("../site/js/team.js");
  const q = project(); mergeDecisions(q, res.file);
  assert.equal(q.team.reviewers.Anna.screening.r2.decision, "Exclude");
});
