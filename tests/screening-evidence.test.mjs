// Screening with a quote and reason per criterion (full text): the schema, the prompt, and the conversion to the form
// the rest of Sieve reads (criteria {id: answer}, failed_criteria, eligibility_evidence, checks).
import test from "node:test";
import assert from "node:assert/strict";
import { screeningSchema, screeningPrompt, normalizeScreening, decisionFromCriteria, rederiveScreening, forgetTitleOnly } from "../site/js/prompts.js";

const p = { protocol: { question: "Q?" }, criteria: [{ id: "ai", label: "Uses AI", description: "d" }, { id: "data", label: "Clinical data", description: "d" }] };

test("evidence schema: per criterion quote, then reason, then answer; no separate quote fields", () => {
  const s = screeningSchema(p, { evidence: true });
  assert.deepEqual(Object.keys(s.properties.criteria.properties.ai.properties), ["quote", "reason", "answer"]);
  assert.ok(!("failed_criteria" in s.properties) && !("eligibility_evidence" in s.properties) && !("checks" in s.properties));
  assert.deepEqual(Object.keys(s.properties).slice(0, 3), ["id", "criteria", "decision"]);
});

test("without evidence the schema and prompt are as before", () => {
  assert.deepEqual(Object.keys(screeningSchema(p).properties).slice(0, 4), ["id", "checks", "criteria", "failed_criteria"]);
  assert.equal(screeningPrompt(p, [{ source: "X" }]), screeningPrompt(p, [{ source: "X" }], { evidence: false }));
  assert.match(screeningPrompt(p, [{ source: "X" }], { evidence: true }), /each \{quote, reason, answer\}/);
});

test("an answer with evidence is also written in the flat form", () => {
  const a = normalizeScreening(p, { id: "r1", decision: "Exclude", criteria: {
    ai: { quote: "we fine-tuned BioBERT", reason: "a transformer model", answer: "Yes" },
    data: { quote: "", reason: "no clinical data mentioned", answer: "Unclear" } } });
  assert.deepEqual(a.criteria, { ai: "Yes", data: "Unclear" });
  assert.deepEqual(a.evidence.ai, { quote: "we fine-tuned BioBERT", reason: "a transformer model" });
  assert.equal(a.failed_criteria.length, 1);
  assert.equal(a.failed_criteria[0].criterion, "data");
  assert.match(a.failed_criteria[0].evidence_quote, /^No direct quote/);
  assert.equal(a.eligibility_evidence, "");
  assert.match(a.checks, /\[ai\] a transformer model: Yes/);
  assert.equal(decisionFromCriteria(p, a).decision, "Unclear");
});

test("all Yes: inclusion evidence from the quotes; the decision follows the criteria", () => {
  const raw = { decision: "Exclude", criteria: { ai: { quote: "a deep learning model", reason: "AI", answer: "Yes" }, data: { quote: "discharge summaries", reason: "EHR text", answer: "Yes" } } };
  const a = normalizeScreening(p, raw);
  assert.equal(a.eligibility_evidence, "Uses AI: “a deep learning model”; Clinical data: “discharge summaries”");
  assert.deepEqual(decisionFromCriteria(p, raw), { decision: "Include", changed: "Exclude" });   // straight from the model's answer too
});

test("answers in the older form pass through unchanged", () => {
  const old = { criteria: { ai: "Yes", data: "No" }, failed_criteria: [{ criterion: "data", evidence_quote: "q", interpretation: "i" }] };
  assert.equal(normalizeScreening(p, old), old);
});

test("quote check: PDF ligatures and soft hyphens match the plain letters a model writes", async () => {
  const { quoteInSource } = await import("../site/js/util.js");
  assert.equal(quoteInSource("ADER identified as current", "that ADER identiﬁed as current and"), true);
  assert.equal(quoteInSource("the workflow of", "in the work\u00adﬂow of the ward"), true);
  assert.equal(quoteInSource("not in the paper", "that ADER identiﬁed as current"), false);
});

test("consensus per stage: full-text runs do not change the title/abstract decision; they decide inclusion and count in the flow", async () => {
  const { consensus } = await import("../site/js/views/screening.js");
  const { included } = await import("../site/js/views/extraction.js");
  const { counts } = await import("../site/js/views/flow.js");
  const p = { records: [{ rid: "1" }, { rid: "2" }, { rid: "3" }], criteria: [], fulltext: { 1: { chars: 9000 }, 2: { chars: 9000 } }, resolve: {}, extraction: { fields: [] },
    screening: { human: {}, human_ft: {}, runs: {
      ta: { stage: "ta", results: { 1: { decision: "Include" }, 2: { decision: "Include" }, 3: { decision: "Exclude" } } },
      ft: { stage: "ft", results: { 1: { decision: "Exclude", primary_exclusion_reason: "social media data" }, 2: { decision: "Include" } } } } } };
  assert.equal(consensus(p, "1"), "Include");             // was "Unclear" when the full-text run counted here
  assert.equal(consensus(p, "1", "human_ft"), "Exclude");
  assert.deepEqual(included(p).map(r => r.rid), ["2"]);
  const c = counts(p);
  assert.equal(c.taExcluded, 1); assert.equal(c.ftExcluded, 1); assert.equal(c.included, 1);
  assert.deepEqual(c.reasons, { "social media data (model, not checked)": 1 });
  p.screening.human_ft["1"] = { decision: "Include" };     // a person's decision wins
  assert.deepEqual(included(p).map(r => r.rid), ["1", "2"]);
});

test("a No without a quote counts as Unclear for the decision; the model's answer is kept", () => {
  const p = { criteria: [{ id: "lang", label: "English" }, { id: "data", label: "Dataset available" }] };
  // the classic answer: the placeholder quote means the model found nothing in the source
  const classic = { decision: "Exclude", criteria: { lang: "Yes", data: "No" },
    failed_criteria: [{ criterion: "data", evidence_quote: "No direct quote available in provided source material.", interpretation: "not stated" }] };
  assert.deepEqual(decisionFromCriteria(p, classic), { decision: "Unclear", changed: "Exclude", unsupported: ["data"] });
  // with a quote the No stands
  const quoted = { ...classic, failed_criteria: [{ criterion: "data", evidence_quote: "data cannot be shared", interpretation: "confidential" }] };
  assert.deepEqual(decisionFromCriteria(p, quoted), { decision: "Exclude", changed: null });
  // evidence per criterion: an empty quote with No
  const ev = { decision: "Exclude", criteria: { lang: { quote: "We studied", reason: "English", answer: "Yes" }, data: { quote: "", reason: "not reported", answer: "No" } } };
  assert.equal(decisionFromCriteria(p, ev).decision, "Unclear");
  // a second No that is quoted still excludes
  const two = { decision: "Exclude", criteria: { lang: { quote: "Wir untersuchten", reason: "German", answer: "No" }, data: { quote: "", reason: "", answer: "No" } } };
  assert.deepEqual(decisionFromCriteria(p, two), { decision: "Exclude", changed: null, unsupported: ["data"] });
  // older answers without any quote field keep their No
  assert.equal(decisionFromCriteria(p, { decision: "Exclude", criteria: { lang: "Yes", data: "No" } }).decision, "Exclude");
});

test("a criterion judged at full text only does not count at title/abstract; marking it re-derives stored decisions", () => {
  const p = { criteria: [{ id: "lang", label: "English" }, { id: "data", label: "Dataset available", full_text_only: true }] };
  const quotedNo = { decision: "Exclude", criteria: { lang: "Yes", data: "No" },
    failed_criteria: [{ criterion: "data", evidence_quote: "records from four hospitals", interpretation: "confidential" }] };
  assert.deepEqual(decisionFromCriteria(p, quotedNo, { stage: "ta" }), { decision: "Include", changed: "Exclude", deferred: ["data"] });
  assert.equal(decisionFromCriteria(p, quotedNo, { stage: "ft" }).decision, "Exclude");   // at full text it counts
  assert.equal(decisionFromCriteria(p, quotedNo).decision, "Exclude");                    // no stage given: all criteria count
  assert.equal(decisionFromCriteria(p, { decision: "Exclude", criteria: { lang: "No", data: "Yes" } }, { stage: "ta" }).decision, "Exclude");
  // stored answers, the mark set afterwards: no new model calls, the model's own decision kept when it differs
  const q = { criteria: [{ id: "lang", label: "English" }, { id: "data", label: "Dataset available" }],
    screening: { runs: { a: { stage: "ta", results: { 1: { ...quotedNo }, 2: { decision: "Include", criteria: { lang: "Yes", data: "Yes" } }, 3: { _error: "x" } } },
                         f: { stage: "ft", results: { 1: { ...quotedNo } } } } } };
  q.criteria[1].full_text_only = true;
  assert.equal(rederiveScreening(q), 1);
  assert.deepEqual(q.screening.runs.a.results[1].decision, "Include");
  assert.equal(q.screening.runs.a.results[1].model_decision, "Exclude");
  assert.deepEqual(q.screening.runs.a.results[1].deferred, ["data"]);
  assert.equal(q.screening.runs.f.results[1].decision, "Exclude");                        // full-text runs untouched
  delete q.criteria[1].full_text_only;                                                     // and back
  assert.equal(rederiveScreening(q), 1);
  assert.equal(q.screening.runs.a.results[1].decision, "Exclude");
  assert.equal(q.screening.runs.a.results[1].model_decision, undefined);
  assert.equal(q.screening.runs.a.results[1].deferred, undefined);
});

test("the same model at full text gets its own run, never the title/abstract one", async () => {
  const { stageRunId } = await import("../site/js/prompts.js");
  const runs = { "gemma4-12b": { stage: "ta", results: {} } };
  assert.equal(stageRunId(runs, "gemma4-12b", "ta"), "gemma4-12b");      // resuming the same stage: same run
  assert.equal(stageRunId(runs, "gemma4-12b", "ft"), "gemma4-12b-ft");
  assert.equal(stageRunId(runs, "other", "ft"), "other");
  assert.equal(stageRunId({ x: { results: {} } }, "x", "ft"), "x-ft");     // older runs without a stage are title/abstract
});

test("answers given on the title alone are removed once the abstract arrives; full-text answers stay", () => {
  const q = { screening: { runs: {
    m: { stage: "ta", results: { a: { decision: "Unclear" }, b: { decision: "Exclude" } } },
    "m-ft": { stage: "ft", results: { a: { decision: "Include" } } } } } };
  assert.equal(forgetTitleOnly(q, ["a"]), 1);
  assert.deepEqual(Object.keys(q.screening.runs.m.results), ["b"]);
  assert.deepEqual(Object.keys(q.screening.runs["m-ft"].results), ["a"]);
});
