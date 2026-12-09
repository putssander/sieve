// Fitting prompts into a small context window (local servers with 4k–8k tokens).
import test from "node:test";
import assert from "node:assert/strict";
import { fitToContext } from "../site/js/llm.js";
import { sourceBlock } from "../site/js/prompts.js";
import { usageTotals } from "../site/js/auto.js";

const rec = { rid: "r1", title: "A trial", abstract: "Short abstract." };
const longText = Array.from({ length: 400 }, (_, i) => `Paragraph ${i}: the outcome was ${i % 7}.${i} % in the intervention arm with sensitivity ${i}.`).join("\n\n");
const schema = { type: "object", properties: { a: { type: "string" } } };

test("unknown context: the prompt is sent unchanged", () => {
  const prompt = `Extract.\n${sourceBlock(rec, longText, 30000)}\nReturn JSON.`;
  const f = fitToContext({ kind: "compatible" }, "sys", prompt, schema);
  assert.equal(f.prompt, prompt);
  assert.equal(f.maxTokens, 4000);
  assert.equal(f.trimmed, null);
});

test("8k context: only the excerpt is shortened, the rest of the prompt stays", () => {
  const prompt = `Extract these fields.\n${sourceBlock(rec, longText, 30000)}\n\nReturn JSON {"a"}.`;
  const f = fitToContext({ kind: "compatible", contextTokens: 8192 }, "sys", prompt, schema);
  assert.ok(f.trimmed && f.trimmed.to < f.trimmed.from && f.trimmed.context === 8192);
  assert.ok(f.prompt.startsWith("Extract these fields.\nPAPER_ID: r1"));
  assert.ok(f.prompt.endsWith('Return JSON {"a"}.'));
  assert.ok(f.prompt.length / 3 + f.maxTokens <= 8192, "prompt plus answer fit");
  assert.ok(f.maxTokens >= 1024);
});

test("a prompt that fits is left alone and the answer room is capped by the context", () => {
  const prompt = `Screen.\n${sourceBlock(rec)}`;
  const f = fitToContext({ kind: "compatible", contextTokens: 4096 }, "sys", prompt, schema);
  assert.equal(f.prompt, prompt);
  assert.equal(f.trimmed, null);
  assert.ok(f.maxTokens <= 4000 && f.maxTokens > 256);
});

test("too long without a full text to shorten: a clear error", () => {
  const prompt = "x".repeat(20000);
  assert.throws(() => fitToContext({ kind: "compatible", contextTokens: 4096 }, "sys", prompt, schema), /does not fit the model's context of 4096/);
});

test("usage totals count shortened calls", () => {
  const t = usageTotals([{ name: "extraction", input: 10, trimmed: { context: 8192, from: 30000, to: 9000 } }, { name: "screening", input: 5 }]);
  assert.equal(t.trimmed, 1);
});

test("the screening decision follows the criteria, and facts come before judgements", async () => {
  const { decisionFromCriteria, screeningSchema } = await import("../site/js/prompts.js");
  const p = { criteria: [{ id: "design" }, { id: "outcome" }] };
  assert.deepEqual(decisionFromCriteria(p, { decision: "Exclude", criteria: { design: "Yes", outcome: "Unclear" } }), { decision: "Unclear", changed: "Exclude" });
  assert.deepEqual(decisionFromCriteria(p, { decision: "Include", criteria: { design: "Yes", outcome: "Yes" } }), { decision: "Include", changed: null });
  assert.equal(decisionFromCriteria(p, { decision: "Unclear", criteria: { design: "No", outcome: "Yes" } }).decision, "Exclude");
  const snow = { criteria: [{ id: "design", fail_decision: "Exclude, but save for snowballing" }] };
  assert.equal(decisionFromCriteria(snow, { decision: "Exclude", criteria: { design: "No" } }).decision, "Exclude, but save for snowballing");
  assert.deepEqual(Object.keys(screeningSchema(p).properties).slice(0, 5), ["id", "checks", "criteria", "failed_criteria", "decision"]);
});
