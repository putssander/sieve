// Screening workbench: Rayyan notes round trip, keyword matching, filters, relevance order.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRayyanNote, rayyanNote, keywordHits, applyFilters, nextByRelevance, toggleLabel, labelsOf, stopStatus } from "../site/js/views/workbench.js";
import { parseRis } from "../site/js/bibparse.js";

const proj = () => ({ screening: { human: {}, labels: {}, keywords: { include: ["radiolog*", "machine learning"], exclude: ["mice"] } } });

test("Rayyan notes: decision, labels and reasons are read; disagreement is a conflict", () => {
  const n = parseRayyanNote('RAYYAN-INCLUSION: {"Ann"=>"Excluded", "Bob"=>"Excluded"} | RAYYAN-LABELS: animal,review | RAYYAN-EXCLUSION-REASONS: wrong population');
  assert.deepEqual(n, { decision: "Exclude", labels: ["animal", "review"], reasons: "wrong population", conflict: false });
  assert.equal(parseRayyanNote('RAYYAN-INCLUSION: {"Ann"=>"Included", "Bob"=>"Excluded"}').conflict, true);
  assert.equal(parseRayyanNote('RAYYAN-INCLUSION: {"Ann"=>"Maybe"}').decision, "Unclear");
});

test("Sieve writes Rayyan-style notes that read back the same (via RIS N1)", () => {
  const p = proj();
  p.screening.human.r1 = { decision: "Exclude", reason: "Not met: population" };
  toggleLabel(p, "r1", "animal", true);
  const note = rayyanNote(p, "r1", "human");
  assert.match(note, /^RAYYAN-INCLUSION: \{"Sieve"=>"Excluded"\} \| RAYYAN-LABELS: animal \| RAYYAN-EXCLUSION-REASONS: Not met: population$/);
  const [rec] = parseRis(`TY  - JOUR\nTI  - A title\nN1  - ${note}\nER  - \n`);
  assert.deepEqual(parseRayyanNote(rec.notes), { decision: "Exclude", labels: ["animal"], reasons: "Not met: population", conflict: false });
  toggleLabel(p, "r1", "animal");
  assert.deepEqual(labelsOf(p, "r1"), []);
});

test("keywords: whole words, trailing wildcard, phrases across spaces", () => {
  const p = proj();
  assert.deepEqual(keywordHits(p, "Radiologists used machine  learning in mice; teleradiology"), { inc: 2, exc: 1 });
  assert.deepEqual(keywordHits(p, "nothing here"), { inc: 0, exc: 0 });
});

test("filters: text, decision, label, keywords and years", () => {
  const p = proj();
  const rows = [{ r: { rid: "1", title: "Radiology AI", year: "2020" } }, { r: { rid: "2", title: "Mice study", year: "2015" } }, { r: { rid: "3", title: "Other", year: "" } }];
  p.screening.human["2"] = { decision: "Exclude" };
  toggleLabel(p, "3", "check", true);
  const ids = f => applyFilters(p, rows, "human", f).map(x => x.r.rid).join();
  assert.equal(ids({ q: "radiology" }), "1");
  assert.equal(ids({ decision: "none" }), "1,3");
  assert.equal(ids({ decision: "Exclude" }), "2");
  assert.equal(ids({ label: "check" }), "3");
  assert.equal(ids({ kw: "exc" }), "2");
  assert.equal(ids({ kw: "none" }), "3");
  assert.equal(ids({ from: "2018" }), "1");
});

test("most likely relevant first: learns from includes and excludes, undecided only", () => {
  const p = proj();
  const recs = [
    { rid: "a", title: "deep learning radiology images", abstract: "" }, { rid: "b", title: "mouse liver enzymes", abstract: "" },
    { rid: "c", title: "radiology deep learning detection", abstract: "" }, { rid: "d", title: "liver enzymes in mice", abstract: "" },
  ];
  assert.deepEqual(nextByRelevance(p, recs, "human").map(r => r.rid), ["a", "b", "c", "d"]); // no model yet: list order
  p.screening.human.a = { decision: "Include" }; p.screening.human.b = { decision: "Exclude" };
  assert.deepEqual(nextByRelevance(p, recs, "human").map(r => r.rid), ["c", "d"]);
});

test("Newcastle-Ottawa: cohort and case-control, 8 items, up to 9 stars, overall by the reviewers", async () => {
  const { ROB_TOOLS, robComplete, nosStars } = await import("../site/js/rob.js");
  for (const id of ["nosCohort", "nosCaseControl"]) {
    const t = ROB_TOOLS[id];
    assert.equal(t.domains.length, 8);
    assert.equal(t.domains.filter(d => d.levels).length, 1, "only comparability can give two stars");
    const all = Object.fromEntries(t.domains.map(d => [d.id, d.levels ? "star2" : "star"]));
    assert.equal(nosStars(all), 9);
    assert.equal(robComplete(t, { domains: all }), false, "the overall is the reviewers' call");
    assert.equal(robComplete(t, { domains: all, overall: "good" }), true);
  }
});

test("when to stop (SAFE): only decisions made one by one count in the run; known papers must be included", () => {
  const recs = Array.from({ length: 200 }, (_, i) => ({ rid: String(i + 1), pmid: String(1000 + i), title: `t${i}` }));
  const p = { search: { validation: [{ pmid: "1000" }] }, screening: { human: {}, safe: { consecutive: 5, minPct: 10 } } };
  recs.slice(0, 15).forEach((r, i) => { p.screening.human[r.rid] = { decision: "Exclude", bulk: "x" }; });          // earlier, no time
  p.screening.human["1"] = { decision: "Include", at: 1 };
  recs.slice(15, 19).forEach((r, i) => { p.screening.human[r.rid] = { decision: "Exclude", at: 10 + i }; });
  let st = stopStatus(p, recs, "human");
  assert.equal(st.run, 4); assert.equal(st.stop, false);
  p.screening.human["20"] = { decision: "Exclude", at: 50 };
  p.screening.human["21"] = { decision: "Unclear", at: 51 };                                                       // does not count
  st = stopStatus(p, recs, "human");
  assert.equal(st.run, 5); assert.equal(st.screened, 20); assert.equal(st.stop, true);
  p.screening.human["1"] = { decision: "Exclude", at: 1 };                                                          // known paper excluded
  assert.equal(stopStatus(p, recs, "human").stop, false);
});

test("possible RCT (Cochrane HSSS) and RoB 1", async () => {
  const { rctSignal } = await import("../site/js/recordtypes.js");
  const { ROB_TOOLS } = await import("../site/js/rob.js");
  assert.equal(rctSignal({ title: "Effect of X", pubtypes: ["Journal Article", "Randomized Controlled Trial"] }).hit, true);
  assert.equal(rctSignal({ title: "Effect of X", abstract: "Patients were randomised to X or placebo." }).hit, true);
  assert.equal(rctSignal({ title: "A pragmatic trial of X" }).hit, true);
  assert.equal(rctSignal({ title: "Cohort study of X", abstract: "We followed 300 patients." }).hit, false);
  const t = ROB_TOOLS.rob1;
  assert.equal(t.domains.length, 7);
  assert.equal(t.overall({ a: "low", b: "low" }), "low");
  assert.equal(t.overall({ a: "low", b: "unclear" }), "unclear");
  assert.equal(t.overall({ a: "unclear", b: "high" }), "high");
});
