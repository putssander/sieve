// Step 1 help from a chat, one part at a time: which modes are offered, what the prompt contains, and that only the
// proposals the person ticks are applied ("missing" never touches what the person wrote).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject } from "../site/js/store.js";
import { applyReviewPlan } from "../site/js/review-plan.js";
import { modesFor, assistPrompt, assistSchema, proposalsFor, applyProposals } from "../site/js/protocol-assist.js";

const project = () => {
  const p = emptyProject("LLM screening");
  applyReviewPlan(p.protocol, { question: "How accurate are LLMs at title/abstract screening compared with humans?", purpose: "answer", type: "systematic" });
  return p;
};

test("modes: nothing without a question; draft first, then missing and reflect once there is something", () => {
  const p = emptyProject("x");
  assert.deepEqual(modesFor("type", p), []);
  const q = project();
  assert.deepEqual(modesFor("type", q), ["reflect", "draft"]);
  assert.deepEqual(modesFor("parts", q), ["draft"]);
  q.protocol.elements[0].text = "Systematic reviews";
  assert.deepEqual(modesFor("parts", q), ["missing", "reflect", "draft"]);
  q.protocol.elements.forEach(e => { e.text = "filled"; });
  assert.deepEqual(modesFor("parts", q), ["reflect", "draft"]);
  assert.deepEqual(modesFor("criteria", q), ["draft"]);
});

test("the prompt carries the question, the state and the mode's rule; the schema is strict", () => {
  const p = project();
  p.protocol.elements[0].text = "Systematic reviews in medicine";
  const pr = assistPrompt(p, "parts", "missing");
  assert.match(pr, /How accurate are LLMs/);
  assert.match(pr, /Systematic reviews in medicine/);
  assert.match(pr, /\(empty\)/);
  assert.match(pr, /Only fill in what is missing/);
  assert.match(assistPrompt(p, "type", "reflect"), /Does the chosen type \(Systematic review\)/);
  assert.match(assistPrompt(p, "criteria", "reflect"), /critical colleague/);
  for (const s of Object.values(assistSchema)) assert.equal(s.additionalProperties, false);
});

test("parts: missing mode skips what the person wrote; only ticked proposals are applied", () => {
  const p = project();
  p.protocol.elements[0].text = "Mine";
  const json = { items: [{ key: "P", verdict: "change", text: "Theirs", reason: "" }, { key: "I", verdict: "add", text: "Large language models", reason: "r" },
    { key: "O", verdict: "add", text: "Sensitivity and specificity", reason: "r" }, { key: "X", verdict: "add", text: "no such part", reason: "" }], notes: "" };
  const { items } = proposalsFor(p, "parts", "missing", json);
  assert.deepEqual(items.map(i => i.key), ["I", "O"]);
  items[1].on = false;
  assert.equal(applyProposals(p, "parts", "missing", items, { id: "chatgpt" }), 1);
  const el = k => p.protocol.elements.find(e => e.key === k).text;
  assert.equal(el("P"), "Mine");
  assert.equal(el("I"), "Large language models");
  assert.equal(el("O"), "");
  assert.deepEqual(p.protocol.assist.map(a => [a.step, a.mode, a.proposed, a.accepted]), [["parts", "missing", 2, 1]]);
});

test("criteria: reflect keeps, changes, removes and adds by id", () => {
  const p = project();
  p.criteria.push({ id: "llm", label: "LLM", description: "Uses an LLM", fail_decision: "Exclude" }, { id: "year", label: "Year", description: "After 2020", fail_decision: "Exclude" },
    { id: "lang", label: "Language", description: "English", fail_decision: "Exclude" });
  const json = { items: [
    { id: "llm", verdict: "keep", label: "LLM", description: "", fail_decision: "Exclude", reason: "clear" },
    { id: "year", verdict: "change", label: "Year", description: "Published 2018 or later (transformer models)", fail_decision: "Exclude", reason: "r" },
    { id: "lang", verdict: "remove", label: "", description: "", fail_decision: "Exclude", reason: "language bias" },
    { id: "", verdict: "add", label: "Compared with humans", description: "Reports agreement with human screening", fail_decision: "Exclude", reason: "r" },
    { id: "nope", verdict: "remove", label: "", description: "", fail_decision: "Exclude", reason: "" }], notes: "Consider study design." };
  const { items, notes } = proposalsFor(p, "criteria", "reflect", json);
  assert.equal(notes, "Consider study design.");
  assert.deepEqual(items.map(i => [i.verdict, i.on]), [["keep", false], ["change", true], ["remove", true], ["add", true]]);
  assert.equal(applyProposals(p, "criteria", "reflect", items), 3);
  assert.deepEqual(p.criteria.map(c => c.id), ["llm", "year", "compared_with_humans"]);
  assert.match(p.criteria[1].description, /2018/);
});

test("type: a change applies the type and its framework as the person's choice", () => {
  const p = project();
  const { items, notes } = proposalsFor(p, "type", "reflect", { review_type: "scoping", framework: "PCC", verdict: "change", reason: "maps a field",
    runner_up: "systematic", runner_up_reason: "if you want pooled accuracy", questions: ["Do you want one pooled estimate?"] });
  assert.equal(items[0].verdict, "change");
  assert.match(notes, /Runner-up: Systematic review/);
  applyProposals(p, "type", "reflect", items);
  assert.equal(p.protocol.review_type, "scoping");
  assert.equal(p.protocol.framework, "PCC");
  assert.equal(p.protocol.type_chosen, true);
  const keep = proposalsFor(p, "type", "reflect", { review_type: "scoping", framework: "PCC", verdict: "keep", reason: "fits", runner_up: "", runner_up_reason: "", questions: [] });
  assert.equal(keep.items[0].verdict, "keep");
});
