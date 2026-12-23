import { stepIntro, fromOtherTool } from "../disclosure.js";
import { termHelp } from "../explain.js";
import { h, pickFile, toast, pdfToText, slug, clear } from "../util.js";
import { readDocument } from "../docimport.js";
import { blocksToText } from "../docx.js";
import { pickDocument, importDialog, takePending } from "./docload.js";
import { card, btn, help, field, input, textarea, select, row, runPanel, modal, stepTabs, activeBackend, badge } from "../ui.js";
import { chatSite } from "../llm.js";
import { ASSIST_STEPS, ASSIST_MODES, ASSIST_METHODS, assistSchema, assistPrompt, modesFor, proposalsFor, applyProposals } from "../protocol-assist.js";
import { DECISIONS, SYSTEM_SEARCH, protocolSchema, protocolFromDocPrompt, rederiveScreening } from "../prompts.js";
import { FRAMEWORKS, changeFramework, applyReviewPlan } from "../review-plan.js";
import { protocolStarter } from "./review-start.js";

// Step 1 guides one thing at a time: on top the option to bring in a document from another tool, then ① the question,
// ② the review type, and only once the question exists ③ its parts and ④ the eligibility criteria.
// Parts that need earlier input show as a greyed "next" line until then.
export function render(m, ctx) {
  const p = ctx.project, pr = p.protocol;
  const save = () => ctx.save();
  let redrawProtocol = () => {};
  m.append(stepIntro("protocol", "The protocol drives everything after it: the search assistant uses the question and PICO, "
    + "and every screening prompt is built from the criteria below."));
  const pending = takePending(p.id);
  if (pending) setTimeout(() => importDialog(ctx, pending), 0);

  // From another tool: a protocol, ticket, PICO form or proposal fills in what it contains; otherwise start at ①.
  m.append(fromOtherTool("protocol", "Load your protocol, search ticket, PICO form or proposal (.docx, .pdf, .txt or an image): Sieve fills in what it finds and you check it.",
    btn("Load document…", () => loadDocument(ctx), "primary"), btn("Attach without filling in", () => attachDocument(ctx), "ghost")));
  if (pr.documents.length) m.append(documentsList(ctx));

  // Three tabs, opening on the first part not done yet: ① ② the question and the review type, ③ its parts, ④ the criteria.
  const partsDone = pr.framework === "Open" || (pr.elements || []).some(e => e.text?.trim());
  const first = !pr.question?.trim() || !(pr.review_type && (pr.type_chosen || pr.purpose)) ? "question" : !partsDone ? "parts" : !p.criteria.length ? "criteria" : "question";
  const T = stepTabs(`protocol-tab:${p.id}`, [["question", "Question & review type", 0], ["parts", "Parts of the question", 2], ["criteria", `Eligibility criteria${p.criteria.length ? ` (${p.criteria.length})` : ""}`, 3]], first);
  const paneQ = T.pane("question"), paneP = T.pane("parts"), paneC = T.pane("criteria");
  m.append(T.bar, paneQ, paneP, paneC);
  const next = (to, label) => h("div", { class: "row proto-next" }, h("span", { class: "spacer" }), btn(`Next: ${label} →`, () => { sessionStorage.setItem(`protocol-tab:${p.id}`, to); T.bar.querySelector(`[data-tab="${to}"]`)?.click(); scrollTo({ top: T.bar.getBoundingClientRect().top + scrollY - 80, behavior: "smooth" }); }, "ghost"));

  const gated = [];          // [section, placeholder, condition]
  const bars = [];           // the "ask the chat" bars, redrawn when the question changes
  const gate = () => { gated.forEach(([sec, ph, ok]) => { const on = ok(); sec.hidden = !on; ph.hidden = on; }); bars.forEach(f => f()); };
  const assist = step => { const host = h("div"); const draw = () => host.replaceChildren(assistBar(ctx, step)); bars.push(draw); draw(); return host; };
  const later = (n, title, why) => h("div", { class: "proto-later" }, h("span", { class: "proto-n" }, n), h("span", {}, h("strong", {}, title), ` · ${why}`));
  const hasQuestion = () => !!pr.question?.trim();

  paneQ.append(protocolStarter({ initial: { question: pr.question, purpose: pr.purpose, type: pr.review_type, framework: pr.framework, maintenance: pr.maintenance },
    onChange(draft, reason) {
      if (reason === "question") { pr.question = draft.question; delete pr.starter_example; save(); gate(); return; }
      if (draft.type === pr.review_type) draft.framework = pr.framework;   // same type confirmed: keep the framework set in ③
      applyReviewPlan(pr, draft); save(); redrawProtocol(); gate();
    } }).el, assist("type"), next("parts", "break the question into parts"));

  const protocolForm = h("div");
  const partsAssist = assist("parts");
  redrawProtocol = () => protocolForm.replaceChildren(
    partsAssist,
    help("A ", termHelp("framework", "question framework"), " breaks the question into parts; the search blocks and criteria build on them."),
    field("Framework", select(pr.framework, Object.keys(FRAMEWORKS), v => {
      changeFramework(pr, v);
      save(); redrawProtocol();
    })),
    h("div", { class: "grid2" }, pr.elements.map(e => field(`${e.key} · ${e.label}`, textarea(e.text, v => { e.text = v; save(); }, { rows: 2 })))),
    h("details", { class: "proto-optional" }, h("summary", {}, "Project name and notes (optional)"),
      field("Project name", input(p.name, v => { p.name = v; save(); })),
      field("Notes / open decisions", textarea(pr.notes, v => { pr.notes = v; save(); }, { rows: 2 }))));
  redrawProtocol();
  const partsCard = card(h("span", { class: "proto-title" }, h("span", { class: "proto-n", "data-check": "2" }, "3"), "Break the question into parts"), protocolForm);
  const partsLater = later("3", "Break the question into parts", "after you write the question");
  paneP.append(partsCard, partsLater, next("criteria", "eligibility criteria"));
  gated.push([partsCard, partsLater, hasQuestion]);

  const crit = h("div");
  function renderCriteria() {
    clear(crit);
    p.criteria.forEach((c, i) => crit.append(h("div", { class: "block include", style: { marginBottom: "8px" } },
      row(h("strong", {}, `${i + 1}.`), input(c.label, v => { c.label = v; save(); }, { style: { maxWidth: "320px" }, placeholder: "short label" }),
        h("code", { class: "muted" }, c.id),
        h("span", { class: "spacer" }),
        field("If it fails", select(c.fail_decision || "Exclude", DECISIONS.slice(1, 3), v => { c.fail_decision = v; save(); })),
        btn("↑", () => { if (i) { [p.criteria[i - 1], p.criteria[i]] = [p.criteria[i], p.criteria[i - 1]]; save(); renderCriteria(); } }, "ghost sm"),
        btn("✕", () => { p.criteria.splice(i, 1); save(); renderCriteria(); }, "ghost sm danger")),
      textarea(c.description, v => { c.description = v; save(); }, { rows: 2, placeholder: "What exactly must be true? Give examples of what does and does not count." }),
      h("label", { class: "check small", title: "Cochrane Handbook 4.6.3: at title/abstract, remove only obviously irrelevant records and be over-inclusive." },
        h("input", { type: "checkbox", checked: !!c.full_text_only, onchange: e => {
          if (e.target.checked) c.full_text_only = true; else delete c.full_text_only;
          const n = rederiveScreening(p); save();
          if (n) toast(`${n} title/abstract decision${n === 1 ? "" : "s"} changed (from the answers already given; no new model run)`);
        } }),
        " Judge at full text only", h("span", { class: "muted" }, ": an abstract rarely reports this (such as whether the data can be obtained), so at title/abstract it does not exclude")))));
    crit.append(row(btn("+ Add criterion", () => {
      const label = `Criterion ${p.criteria.length + 1}`;
      p.criteria.push({ id: uniqueId(p.criteria, label), label, description: "", fail_decision: "Exclude" });
      save(); renderCriteria();
    }, p.criteria.length ? "" : "primary")));
  }
  renderCriteria();
  const critCard = card(h("span", { class: "proto-title" }, h("span", { class: "proto-n", "data-check": "3" }, "4"), "Eligibility criteria: which studies belong in the review"),
    help("A record is included only if every criterion is met. Write each one so that a screener (human or model) can decide it from a title/abstract or full text. Say whether it is about the paper (its language, its type) or about the study (its data, its setting): \"the article is written in English\" is not misread as \"the clinical notes are in English\"."),
    assist("criteria"),
    crit,
    h("details", { class: "proto-optional" }, h("summary", {}, "Extra screening rules (optional, shown to the model as-is)"),
      textarea(p.screening_rules, v => { p.screening_rules = v; save(); }, { rows: 6, class: "code",
        placeholder: "- Clinical topic does not imply a clinical data source.\n- Reviews: exclude but save for snowballing." })));
  const critLater = later("4", "Eligibility criteria", "after you write the question");
  paneC.append(critCard, critLater);
  gated.push([critCard, critLater, () => hasQuestion() || p.criteria.length > 0]);
  gate();
  T.open();

}

// A ticket, protocol, PICO form or proposal fills in what it already contains; the assistant drafts the rest from the
// same text. Loading is offered at the top of the step (fromOtherTool); loaded documents are listed under it.
async function loadDocument(ctx) {
  try {
    const a = await pickDocument();
    if (a) importDialog(ctx, a);
  } catch (e) { toast(e.message, "err"); }
}
async function attachDocument(ctx) {
  const pr = ctx.project.protocol;
  const f = await pickFile(".docx,.pdf,.txt,.md");
  if (!f) return;
  try {
    const text = blocksToText(await readDocument(f.name, await f.arrayBuffer(), { pdfToText }));
    pr.documents.push({ name: f.name, kind: "attached", text });
    ctx.save(); ctx.rerender();
  } catch (e) { toast(e.message, "err"); }
}
function documentsList(ctx) {
  const pr = ctx.project.protocol;
  return h("section", { class: "card start-doc" },
    h("h3", {}, `Your documents (${pr.documents.length})`),
    help("Sieve filled in what it found (question, PICO elements, known articles → step 2, search tables → step 2). The assistant can draft the rest of the protocol from a document."),
    pr.documents.map((d, i) => h("details", { class: "block", style: { marginTop: "8px" } },
      h("summary", {}, h("strong", {}, d.name), " ", h("span", { class: "badge" }, d.kind || "document"), ` · ${Math.round(d.text.length / 100) / 10}k characters`),
      h("pre", {}, d.text.slice(0, 6000)),
      row(btn("Draft protocol from this document", () => draftFromDoc(ctx, d), "primary"),
        btn("Remove", () => { pr.documents.splice(i, 1); ctx.save(); ctx.rerender(); }, "danger sm")))));
}

function uniqueId(list, label) {
  let id = slug(label).replace(/-/g, "_"), n = 2;
  while (list.some(c => c.id === id)) id = `${slug(label).replace(/-/g, "_")}_${n++}`;
  return id;
}

function draftFromDoc(ctx, doc) {
  const p = ctx.project;
  let close;
  const task = {
    title: "protocol", system: SYSTEM_SEARCH, batchable: false, runName: "protocol-draft",
    items: [{ id: "protocol", label: doc.name }],
    build: () => ({ prompt: protocolFromDocPrompt(doc.text), schema: protocolSchema, name: "protocol" }),
    save: (_, json) => {
      if (json._error) { toast(json._error, "err"); return; }
      close?.();
      reviewDraft(ctx, json);
    },
    done: () => {},
  };
  close = modal(`Draft protocol from ${doc.name}`, runPanel(task), { wide: true });
}

function reviewDraft(ctx, d) {
  const p = ctx.project;
  const body = h("div", {},
    h("p", {}, h("strong", {}, "Question: "), d.question),
    h("ul", {}, (d.elements || []).map(e => h("li", {}, h("strong", {}, `${e.key} · ${e.label}: `), e.text))),
    h("ol", {}, (d.criteria || []).map(c => h("li", {}, h("strong", {}, c.label), ` — ${c.description}`))),
    d.notes && help(d.notes),
    row(btn("Replace question + elements", () => {
      p.protocol.question = d.question || p.protocol.question;
      if (d.elements?.length) p.protocol.elements = d.elements;
      ctx.save(); close(); ctx.rerender();
    }, "primary"),
    btn("Add the criteria", () => {
      for (const c of d.criteria || []) p.criteria.push({ id: uniqueId(p.criteria, c.label), label: c.label, description: c.description, fail_decision: "Exclude" });
      ctx.save(); close(); ctx.rerender();
    })));
  const close = modal("Review the draft before applying it", body, { wide: true });
}

// ---------------------------------------------------------------- ask the chat, one part at a time
// A bar per part: draft it, fill in only what is missing, or reflect on what you wrote. The answer is reviewed item by
// item (accept or skip) before anything changes; the next part follows (step by step).
const NEXT_STEP = { type: ["parts", "the parts of the question"], parts: ["criteria", "the eligibility criteria"], criteria: null };
function chatName() { const b = activeBackend(); return b.kind === "manual" ? chatSite(b).label : (b.model || b.label); }

function assistBar(ctx, step) {
  const p = ctx.project, modes = modesFor(step, p);
  if (!modes.length) return h("div");
  return h("div", { class: "assist-bar", "data-assist": step },
    h("span", { class: "assist-label" }, "✦ Ask ", chatName(), ":"),
    ...modes.map((m, i) => { const b = btn(ASSIST_MODES[m].label, () => askAssist(ctx, step, m), i === 0 ? "sm" : "ghost sm"); b.title = ASSIST_MODES[m].hint; b.dataset.mode = m; return b; }),
    h("span", { class: "muted small" }, "it proposes, you accept or skip each item"));
}

function askAssist(ctx, step, mode) {
  const p = ctx.project;
  let close;
  const task = {
    title: `protocol-${step}`, system: "You are an experienced systematic-review methodologist helping a researcher write a review protocol. Return ONLY JSON matching the requested schema.",
    batchable: false, runName: `protocol-${step}`,
    items: [{ id: step, label: ASSIST_STEPS[step].label }],
    build: () => ({ prompt: assistPrompt(p, step, mode), schema: assistSchema[step], name: `protocol_${step}` }),
    save: (_, json, run) => {
      if (json?._error) { toast(json._error, "err"); return; }
      close?.();
      reviewProposals(ctx, step, mode, json, run || {});
    },
    done: () => {},
  };
  close = modal(`${ASSIST_MODES[mode].label}: ${ASSIST_STEPS[step].what}`, h("div", {},
    help(`This sends your question and the protocol so far to ${chatName()}. Nothing changes in Sieve until you accept the proposals.`),
    runPanel(task)), { wide: true });
}

function reviewProposals(ctx, step, mode, json, run) {
  const p = ctx.project;
  const { items, notes } = proposalsFor(p, step, mode, json);
  const VERB = { keep: ["fine as it is", "ok"], change: ["change", "warn"], add: ["add", ""], remove: ["remove", "err"] };
  const list = h("div", { class: "assist-list" }, items.length ? items.map(it => h("label", { class: `assist-item assist-${it.verdict}` },
    it.verdict === "keep" ? h("span", { class: "assist-tick" }, "✓") : h("input", { type: "checkbox", checked: it.on, onchange: e => { it.on = e.target.checked; count(); } }),
    h("div", {},
      h("div", {}, h("strong", {}, it.label), " ", badge(VERB[it.verdict][0], VERB[it.verdict][1])),
      it.verdict !== "add" && it.current && it.verdict !== "keep" ? h("div", { class: "assist-was small" }, it.current) : null,
      it.verdict === "keep" ? h("div", { class: "small" }, it.current) : it.proposed ? h("div", { class: "assist-new" }, it.proposed) : null,
      it.reason ? h("div", { class: "muted small" }, it.reason) : null))) : help("The answer has no proposals for this part."));
  const applyBtn = btn("", () => {
    const n = applyProposals(p, step, mode, items, run);
    ctx.save(); closeIt();
    const nx = NEXT_STEP[step];
    toast(`${n} change${n === 1 ? "" : "s"} applied${nx ? `. Next: ${nx[1]}` : ""}`, "ok");
    if (nx && n) sessionStorage.setItem(`protocol-tab:${p.id}`, nx[0]);
    ctx.rerender();
  }, "primary");
  const count = () => { const n = items.filter(x => x.on && x.verdict !== "keep").length; applyBtn.textContent = n ? `Apply ${n} ticked` : "Nothing ticked: close"; };
  count();
  const closeIt = modal("Check the proposals: you decide", h("div", { class: "assist-review" },
    h("p", { class: "small muted" }, `${ASSIST_STEPS[step].label} · ${ASSIST_MODES[mode].label.toLowerCase()} · from ${run.model || run.id || chatName()}. Untick what you do not want; you can edit everything afterwards.`),
    list,
    notes ? h("div", { class: "assist-notes" }, h("strong", {}, "Also consider"), h("p", { class: "small" }, notes)) : null,
    h("p", { class: "small muted" }, "Check against the method: ", ...ASSIST_METHODS[step].flatMap(([t, u], i) => [i ? " · " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, `${t} ↗`)])),
    row(h("span", { class: "spacer" }), btn("Cancel", () => closeIt(), "ghost"), applyBtn)), { wide: true });
}
