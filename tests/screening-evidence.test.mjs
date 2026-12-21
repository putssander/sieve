// Screening with a quote and reason per criterion (full text): the schema, the prompt, and the conversion to the form
// the rest of Sieve reads (criteria {id: answer}, failed_criteria, eligibility_evidence, checks).
import test from "node:test";
import assert from "node:assert/strict";
import { screeningSchema, screeningPrompt, normalizeScreening, decisionFromCriteria } from "../site/js/prompts.js";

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
