// Ask a chat (copy-paste ChatGPT, or a model with a key) to help with step 1, one part at a time:
// ① the review type and framework, ② the parts of the question, ③ the eligibility criteria.
// Three modes per part: "draft" (propose everything), "missing" (only what is still empty) and "reflect" (comment on
// what you wrote, with a suggestion where it can be better). The answer comes back as a list of proposals; the person
// accepts or skips each one (proposalsFor → apply). Nothing changes without a click. Pure: no DOM, testable in Node.
import { FRAMEWORKS, REVIEW_TYPES, TYPE_PROTOCOLS, TYPE_PURPOSE, applyReviewPlan } from "./review-plan.js";

export const ASSIST_STEPS = {
  type: { label: "Review type", what: "the review type and question framework" },
  parts: { label: "Parts of the question", what: "the parts of the question" },
  criteria: { label: "Eligibility criteria", what: "the eligibility criteria" },
};
export const ASSIST_MODES = {
  draft: { label: "Draft it", hint: "a full proposal" },
  missing: { label: "Fill in what is missing", hint: "only the empty parts; what you wrote stays" },
  reflect: { label: "Reflect on mine", hint: "comments on what you wrote, with suggestions" },
};

// The official sources a person checks the proposal against (shown in the review screen).
export const ASSIST_METHODS = {
  type: [["Right Review: which review type fits your question", "https://rightreview.knowledgetranslation.net/"],
    ["Sutton et al. 2019, a typology of reviews", "https://doi.org/10.1111/hir.12276"]],
  parts: [["Cochrane Handbook ch. 2–3: the question and its PICO", "https://training.cochrane.org/handbook/current/chapter-03"],
    ["JBI scoping review guidance (PCC), Peters et al. 2020", "https://doi.org/10.11124/JBIES-20-00167"]],
  criteria: [["Cochrane Handbook ch. 3: criteria for including studies", "https://training.cochrane.org/handbook/current/chapter-03"]],
};

const str = description => ({ type: "string", description });
const obj = properties => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = items => ({ type: "array", items });
const VERDICT = { type: "string", enum: ["keep", "change", "add", "remove"], description: "keep = fine as it is; change = a better text; add = new; remove = drop it" };

export const assistSchema = {
  type: obj({
    review_type: { type: "string", enum: Object.keys(REVIEW_TYPES) }, framework: { type: "string", enum: Object.keys(FRAMEWORKS) },
    verdict: { type: "string", enum: ["keep", "change"], description: "reflect mode: keep = the current choice fits; otherwise change" },
    reason: str("why this type and framework fit the question, 2-3 sentences"),
    runner_up: { type: "string", enum: ["", ...Object.keys(REVIEW_TYPES)] }, runner_up_reason: str("when the runner-up would be the better choice"),
    questions: arr(str("a question the researcher should answer to settle the choice")),
  }),
  parts: obj({
    items: arr(obj({ key: str("the framework letter, e.g. P"), verdict: VERDICT, text: str("the proposed text (empty for keep/remove)"), reason: str("one sentence") })),
    notes: str("anything the researcher should decide"),
  }),
  criteria: obj({
    items: arr(obj({ id: str("the id of an existing criterion; empty for a new one"), verdict: VERDICT, label: str("short label"),
      description: str("what must be true, decidable from a title/abstract, with examples of what does and does not count"),
      fail_decision: { type: "string", enum: ["Exclude", "Exclude, but save for snowballing"] }, reason: str("one sentence") })),
    notes: str("anything the researcher should decide"),
  }),
};

// What is still missing in a part (for the "missing" mode and to decide which buttons make sense).
export function assistState(project) {
  const pr = project.protocol, els = pr.elements || [];
  return {
    question: !!pr.question?.trim(),
    type: !!(pr.review_type && (pr.type_chosen || pr.purpose)),
    partsFilled: els.filter(e => e.text?.trim()).length, partsEmpty: els.filter(e => !e.text?.trim()).length,
    criteria: project.criteria.length, criteriaEmpty: project.criteria.filter(c => !c.description?.trim()).length,
  };
}
// The modes that make sense for a part now: draft when nothing is there, missing when it is partly filled, reflect when
// there is something to reflect on.
export function modesFor(step, project) {
  const s = assistState(project);
  if (!s.question) return [];
  if (step === "type") return s.type ? ["reflect", "draft"] : ["draft"];
  if (step === "parts") return !(project.protocol.elements || []).length ? ["draft"] : s.partsFilled === 0 ? ["draft"] : s.partsEmpty ? ["missing", "reflect", "draft"] : ["reflect", "draft"];
  return s.criteria === 0 ? ["draft"] : ["missing", "reflect", "draft"];
}

const typesText = () => Object.entries(REVIEW_TYPES).map(([k, t]) => `- ${k} (${t.label}): ${t.short} ${t.why} Protocol: ${TYPE_PROTOCOLS[k]?.protocol?.name || "none"}. Usual framework: ${t.framework}.`).join("\n");
const frameworksText = () => Object.entries(FRAMEWORKS).map(([k, els]) => `- ${k}: ${els.length ? els.map(([key, l]) => `${key} = ${l}`).join(", ") : "no fixed parts"}`).join("\n");
const partsText = pr => (pr.elements || []).map(e => `- ${e.key} (${e.label}): ${e.text?.trim() || "(empty)"}`).join("\n") || "(none yet)";
const criteriaText = project => project.criteria.map(c => `- id ${c.id} · ${c.label}: ${c.description?.trim() || "(no description)"} [if not met: ${c.fail_decision || "Exclude"}]`).join("\n") || "(none yet)";

const MODE_RULES = {
  draft: "Propose a complete version of this part.",
  missing: "Only fill in what is missing (marked (empty), or not covered yet). Leave everything the researcher wrote as it is: do not return items for it.",
  reflect: "Reflect on what the researcher wrote, as a critical colleague would: for every item say keep, change (with a better text), remove, or add what is missing, each with a one-sentence reason. Be specific; do not rewrite what is fine.",
};

// The prompt for one part in one mode, with the current state of the protocol.
export function assistPrompt(project, step, mode) {
  const pr = project.protocol, t = REVIEW_TYPES[pr.review_type];
  const head = `You help a researcher write the protocol of a literature review, one part at a time. The researcher decides; you propose, briefly and with reasons. Follow the official methods (Cochrane Handbook, JBI Manual, PRISMA-P).

Review question: ${pr.question?.trim() || "(not written yet)"}
${pr.maintenance && pr.maintenance !== "one-off" ? `This is ${pr.maintenance === "living" ? "a living review" : "an update of an existing review"}.\n` : ""}`;
  const state = [`Review type: ${t ? t.label : "(not chosen)"}${pr.type_chosen ? "" : " (default, not chosen yet)"}`, `Framework: ${pr.framework || "(none)"}`,
    `Parts of the question:\n${partsText(pr)}`, `Eligibility criteria:\n${criteriaText(project)}`].join("\n");
  let task;
  if (step === "type") task = `Part: the review type and the question framework.
The review types:\n${typesText()}\nThe frameworks:\n${frameworksText()}
${mode === "reflect" ? `Does the chosen type (${t?.label || "none"}) and framework (${pr.framework}) fit the question? verdict keep if so; otherwise change and give the better type and framework.` : "Choose the type and framework that fit this question best."}
Give the runner-up type and when it would be better (empty if none), and up to three questions the researcher should answer to settle the choice.
Return JSON {"review_type", "framework", "verdict", "reason", "runner_up", "runner_up_reason", "questions"}.`;
  else if (step === "parts") task = `Part: the parts of the question in the ${pr.framework} framework (${(FRAMEWORKS[pr.framework] || []).map(([k, l]) => `${k} = ${l}`).join(", ") || "free parts"}).
Each part is one short phrase or sentence that the search blocks and eligibility criteria can build on: who, what, compared with what, which outcomes or context. Use the framework letters as key.
${MODE_RULES[mode]}
Return JSON {"items": [{"key", "verdict", "text", "reason"}], "notes"}.`;
  else task = `Part: the eligibility criteria. A record is included only if every criterion is met, so write each one as a condition that must be true, decidable by a screener (human or model) from a title/abstract, with examples of what does and does not count. Base them on the parts of the question and the review type (e.g. study designs, population, intervention or concept, outcomes, language, years). Use "Exclude, but save for snowballing" for criteria that keep reviews out but worth mining for references.
${MODE_RULES[mode]}${mode === "missing" ? " A criterion with (no description) is missing its description: return it as change with the same id." : ""}
For existing criteria use their id; for new ones leave id empty.
Return JSON {"items": [{"id", "verdict", "label", "description", "fail_decision", "reason"}], "notes"}.`;
  return `${head}\nThe protocol so far:\n${state}\n\n${task}`;
}

// Turn the answer into proposals the person can accept one by one: [{kind, label, current, proposed, reason, verdict, on, apply}].
// on = ticked by default (changes and additions; in reflect mode "keep" items are comments only).
export function proposalsFor(project, step, mode, json) {
  const pr = project.protocol, out = [];
  if (!json || typeof json !== "object") return { items: out, notes: "" };
  if (step === "type") {
    const type = REVIEW_TYPES[json.review_type] ? json.review_type : null, fw = FRAMEWORKS[json.framework] ? json.framework : null;
    const same = type === pr.review_type && fw === pr.framework && pr.type_chosen;
    if (type) out.push({ kind: "type", label: "Review type and framework", current: REVIEW_TYPES[pr.review_type] ? `${REVIEW_TYPES[pr.review_type].label} · ${pr.framework}${pr.type_chosen ? "" : " (default)"}` : "",
      proposed: `${REVIEW_TYPES[type].label} · ${fw || REVIEW_TYPES[type].framework}`, reason: json.reason || "", verdict: same || json.verdict === "keep" && mode === "reflect" ? "keep" : "change",
      on: !same && !(mode === "reflect" && json.verdict === "keep"), value: { type, framework: fw || REVIEW_TYPES[type].framework } });
    const extra = [json.runner_up && REVIEW_TYPES[json.runner_up] ? `Runner-up: ${REVIEW_TYPES[json.runner_up].label}. ${json.runner_up_reason || ""}` : "",
      ...(json.questions || []).filter(Boolean).map(q => `To settle: ${q}`)].filter(Boolean).join("\n");
    return { items: out, notes: extra };
  }
  if (step === "parts") {
    const els = pr.elements || [];
    for (const it of json.items || []) {
      const e = els.find(x => x.key.toLowerCase() === String(it.key || "").toLowerCase());
      if (!e) continue;                                     // a part this framework does not have
      if (mode === "missing" && e.text?.trim()) continue;   // what the person wrote stays
      const verdict = it.verdict === "keep" || (it.text || "").trim() === (e.text || "").trim() ? "keep" : it.verdict === "remove" ? "remove" : e.text?.trim() ? "change" : "add";
      out.push({ kind: "part", key: e.key, label: `${e.key} · ${e.label}`, current: e.text || "", proposed: verdict === "remove" ? "" : it.text || "", reason: it.reason || "", verdict, on: verdict !== "keep" });
    }
    return { items: out, notes: json.notes || "" };
  }
  for (const it of json.items || []) {
    const c = it.id ? project.criteria.find(x => x.id === it.id) : null;
    if (mode === "missing" && c && c.description?.trim()) continue;
    const verdict = c ? (it.verdict === "remove" ? "remove" : it.verdict === "keep" ? "keep" : "change") : it.verdict === "remove" || it.verdict === "keep" ? null : "add";
    if (!verdict) continue;                                 // keep/remove of a criterion that does not exist
    const fmt = x => x ? `${x.label}: ${x.description || "(no description)"}${x.fail_decision && x.fail_decision !== "Exclude" ? ` [${x.fail_decision}]` : ""}` : "";
    out.push({ kind: "criterion", id: c?.id || "", label: c ? c.label : it.label || "New criterion", current: fmt(c),
      proposed: verdict === "remove" ? "" : fmt({ label: it.label || c?.label, description: it.description, fail_decision: it.fail_decision }),
      reason: it.reason || "", verdict, on: verdict !== "keep", value: { label: it.label || c?.label || "Criterion", description: it.description || "", fail_decision: it.fail_decision === "Exclude, but save for snowballing" ? it.fail_decision : "Exclude" } });
  }
  return { items: out, notes: json.notes || "" };
}

const uid = (list, label) => {
  const base = String(label || "criterion").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "criterion";
  let id = base, n = 2;
  while (list.some(c => c.id === id)) id = `${base}_${n++}`;
  return id;
};

// Apply the ticked proposals; returns how many changed. Records the help in protocol.assist for the methods section.
export function applyProposals(project, step, mode, items, run = {}) {
  const pr = project.protocol;
  let n = 0;
  for (const it of items.filter(x => x.on && x.verdict !== "keep")) {
    if (it.kind === "type") {
      const purpose = pr.maintenance && pr.maintenance !== "one-off" ? "update" : TYPE_PURPOSE[it.value.type];
      applyReviewPlan(pr, { question: pr.question, purpose, type: it.value.type, framework: it.value.framework, maintenance: pr.maintenance });
      n++;
    } else if (it.kind === "part") {
      const e = (pr.elements || []).find(x => x.key === it.key);
      if (e) { e.text = it.verdict === "remove" ? "" : it.proposed; n++; }
    } else if (it.kind === "criterion") {
      const i = project.criteria.findIndex(c => c.id === it.id);
      if (it.verdict === "remove" && i >= 0) { project.criteria.splice(i, 1); n++; }
      else if (it.verdict === "change" && i >= 0) { Object.assign(project.criteria[i], it.value); n++; }
      else if (it.verdict === "add") { project.criteria.push({ id: uid(project.criteria, it.value.label), ...it.value }); n++; }
    }
  }
  (pr.assist ||= []).push({ step, mode, run: run.id || "", model: run.model || "", date: new Date().toISOString().slice(0, 10),
    proposed: items.filter(x => x.verdict !== "keep").length, accepted: n });
  return n;
}
