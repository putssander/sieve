import { stepIntro, fromOtherTool } from "../disclosure.js";
import { criteriaFlowCard } from "./flow.js";
import { termHelp } from "../explain.js";
// Step 6: screening. Any number of model runs (copy-paste, API, local/Colab, imported) next to
// the human decision. Disagreements are sorted to the top, every evidence quote is checked
// against the source text, and agreement statistics show how far a model can be trusted.

import { showEvidence } from "./evidence.js";
import { highlightHtml } from "../evidence.js";
import { h, clear, toast, fmt, kappa, quoteInSource, quotedFragments, XLSX, esc, pickFile, normDoi, normTitle } from "../util.js";
import { card, btn, help, row, table, modal, badge, select, textarea, runPanel, field, needsFirst, laterLine, drawer, stepTabs } from "../ui.js";
import { DECISIONS, SYSTEM_SCREEN, SYSTEM_SCREEN_EVIDENCE, screeningPrompt, screeningSchema, screeningBatchSchema, sourceBlock, decisionFromCriteria, normalizeScreening, canonDecision, stageRunId } from "../prompts.js";
import { getText } from "../store.js";
import { active } from "./records.js";
import { peopleCard } from "./teamwork.js";
import { isBlindCopy } from "../team.js";
import { keywordsEditor, keywordHits, markKeywords, labelEditor, labelChips, allLabels, filterBar, applyFilters, filtersActive, bulkBar, ORDERS, getOrder, setOrder,
  relevanceScores, nextByRelevance, stopPanel, bindKeys, SHORTCUTS, exportRis, parseRayyanNote, keywordsOf, toggleLabel } from "./workbench.js";

export const isInclude = d => (d === "Include" ? true : d && d.startsWith("Exclude") ? false : null);
const dclass = d => (d === "Include" ? "d-Include" : d === DECISIONS[2] ? "d-snowball" : d === "Exclude" ? "d-Exclude" : "d-Unclear");
export const dbadge = d => (d ? h("span", { class: `badge ${dclass(d)}` }, d === DECISIONS[2] ? "Exclude · snowball" : d) : h("span", { class: "muted" }, "–"));

const normDecision = canonDecision;

// Final decision of one stage for downstream steps: the human decision wins; otherwise the model runs of that stage
// (title/abstract for "human", full text for "human_ft") that all agree. Runs of the other stage do not count: a
// full-text Exclude must not turn a title/abstract Include into "Unclear".
export function consensus(p, rid, layer = "human") {
  const hum = p.screening[layer]?.[rid]?.decision;
  if (hum) return hum;
  const stage = layer === "human_ft" ? "ft" : "ta";
  const ds = Object.values(p.screening.runs).filter(r => (r.stage || "ta") === stage).map(r => r.results?.[rid]).filter(x => x && !x._error).map(x => x.decision);
  if (!ds.length) return null;
  const inc = [...new Set(ds.map(isInclude))];
  return inc.length === 1 ? (inc[0] === true ? "Include" : inc[0] === false ? "Exclude" : "Unclear") : "Unclear";
}

function priority(p, rid, runs, layer) {
  const res = runs.map(r => p.screening.runs[r].results?.[rid]).filter(Boolean);
  const inc = res.filter(x => !x._error).map(x => isInclude(x.decision)).filter(x => x !== null);
  const human = isInclude(p.screening[layer]?.[rid]?.decision);
  if (new Set(inc).size > 1) return "DISAGREE-MODELS";
  if (human !== null && inc.length && inc.some(x => x !== human)) return "DISAGREE-HUMAN";
  if (p.resolve[rid]?.flags?.length) return "FLAGGED";
  if (res.some(x => x.needs_human_review || x._error)) return "REVIEW";
  return "ok";
}
const PRIO_ORDER = { "DISAGREE-MODELS": 0, "DISAGREE-HUMAN": 1, FLAGGED: 2, REVIEW: 3, ok: 4 };

export async function render(m, ctx) {
  const p = ctx.project;
  const sc = p.screening;
  sc.human_ft ||= {};
  // In a second reviewer's blind copy the task decides the stage and the records (the first reviewer's title/abstract
  // decisions are not in the copy, so the full-text list comes from the task).
  const task = isBlindCopy(p) ? p.team.origin.tasks || {} : null;
  const taskStage = task ? (task.screening_ft?.length && !task.screening?.length ? "ft" : task.screening?.length && !task.screening_ft?.length ? "ta" : null) : null;
  let stage = taskStage || sessionStorage.getItem("screen-stage") || "ta";
  const layer = stage === "ft" ? "human_ft" : "human";
  const recs = task && stage === "ft" && task.screening_ft?.length ? active(p).filter(r => task.screening_ft.includes(r.rid))
    : task && stage === "ta" && task.screening?.length ? active(p).filter(r => task.screening.includes(r.rid))
    : active(p).filter(r => stage === "ta" || [true, null].includes(isInclude(consensus(p, r.rid))));
  const texts = {};
  await Promise.all(recs.filter(r => p.fulltext[r.rid] && !p.fulltext[r.rid].failed).map(async r => (texts[r.rid] = await getText(p.id, r.rid))));
  const runs = Object.keys(sc.runs);

  m.append(stepIntro("screening", "Screen with as many routes as you like (a chat such as ChatGPT, Claude, Gemini or DeepSeek by copy-paste, an API model, a local model) and compare them with your own decisions. "
    + "Work from the top of the table: model–model and model–human disagreements first."));

  m.append(fromOtherTool("screening", "Screened (part of) these records in ASReview, Rayyan or Covidence? Import their export: a CSV or Excel file with a decision column (ASReview label, Rayyan notes), or a file of only included or only excluded records (e.g. Covidence). Records are matched by DOI, PMID or title; your own decisions are kept.",
    active(p).length > 0 && btn(`Import ${stage === "ft" ? "full-text" : "title/abstract"} decisions…`, () => importDecisions(ctx, layer), "primary")));
  if (!active(p).length) { m.append(needsFirst("There are no records to screen yet: import your search results in step 3 first.", `#/p/${p.id}/records`, "Go to step 3: Records")); return; }
  if (!p.criteria.length) { m.append(needsFirst("Screening needs eligibility criteria: write them in step 1 first.", `#/p/${p.id}/protocol`, "Go to step 1: Protocol")); return; }
  // Full-text screening comes after title/abstract screening: its button is offered once there are decisions.
  const taDone = Object.keys(sc.human || {}).length > 0 || runs.some(id => (sc.runs[id].stage || "ta") === "ta");
  m.append(h("div", { class: "screen-stage" }, h("span", { class: "muted small" }, "Stage"),
    row(btn("Title / abstract", () => { sessionStorage.setItem("screen-stage", "ta"); ctx.rerender(); }, stage === "ta" ? "on" : ""),
      taDone || stage === "ft" ? btn("Full text", () => { sessionStorage.setItem("screen-stage", "ft"); ctx.rerender(); }, stage === "ft" ? "on" : "")
        : h("span", { class: "muted small" }, "Full text: after title/abstract decisions"),
      h("span", { class: "muted small" }, stage === "ta" ? `${recs.length} unique records` : `${recs.length} records included or unclear after title/abstract`))));

  // ---------------------------------------------------------------- run (optional; placed after your decisions)
  let modelCard = null;
  if (p.criteria.length) {
    let scope = "unscreened";
    const host = h("div");
    // A quote and reason per criterion: by default at full text (few papers, every decision checked), optional at title/abstract
    const evidence = stage === "ft" ? sc.evidence?.ft !== false : !!sc.evidence?.ta;
    const evidenceBox = h("label", { class: "check small" }, h("input", { type: "checkbox", checked: evidence,
      onchange: e => { sc.evidence = { ...(sc.evidence || {}), [stage]: e.target.checked }; ctx.save(); ctx.rerender(); } }),
      " Quote and reason per criterion", h("span", { class: "muted" }, stage === "ft" ? " (recommended at full text)" : " (slower: about two to three times the output per record)"));
    // At full text the model only gets papers with a text: a record without one is "not retrieved" (PRISMA 2020), not
    // assessed, and judging it from its abstract against all criteria would exclude it on what an abstract leaves out.
    const hasText = r => p.fulltext[r.rid] && !p.fulltext[r.rid].failed;
    const pool = stage === "ft" ? recs.filter(hasText) : recs;
    const noText = recs.length - pool.length;
    // At title/abstract a record without an abstract is judged on its title alone, which mostly gives "Unclear".
    const noAbstract = stage === "ta" ? recs.filter(r => !r.abstract).length : 0;
    const build = () => {
      const pick = scope === "all" ? pool : scope === "disagree" ? pool.filter(r => priority(p, r.rid, runs, layer) !== "ok")
        : pool.filter(r => !runs.some(id => sc.runs[id].results?.[r.rid] && !sc.runs[id].results[r.rid]._error && (sc.runs[id].stage || "ta") === stage));   // an answer that failed is tried again
      clear(host).append(runPanel({
        title: `screening-${stage}`, system: evidence ? SYSTEM_SCREEN_EVIDENCE : SYSTEM_SCREEN, attachHint: stage === "ft",
        items: pick.map(r => ({ id: r.rid, label: `${r.rid} ${r.title.slice(0, 40)}` })),
        build: (items, opt = {}) => {
          const src = items.map(it => { const r = p.records.find(x => x.rid === it.id); return { source: sourceBlock(r, stage === "ft" && !opt.attachments ? texts[r.rid] : "") }; });
          return { prompt: screeningPrompt(p, src, { ...opt, evidence }), schema: items.length > 1 ? screeningBatchSchema(p, { evidence }) : screeningSchema(p, { evidence }), name: "screening" };
        },
        save: (id, json, run) => {
          // A run's name comes from the model route, so the same model at the other stage would land in the
          // title/abstract run and replace its answers: each stage gets its own run (found in the Modi 2024 reproduction).
          const rid = stageRunId(sc.runs, run.id, stage);
          const R = (sc.runs[rid] ||= { label: run.label, model: run.model, backend: run.backend, date: run.date, stage, results: {} });
          if (!json._error) json = normalizeScreening(p, json);
          const d = json._error ? null : decisionFromCriteria(p, json, { stage });
          R.results[id] = json._error ? json : { ...json, decision: normDecision(d.decision), ...(d.changed && { model_decision: d.changed }), ...(d.unsupported && { unsupported_no: d.unsupported }), ...(d.deferred && { deferred: d.deferred }) };
        },
        checkpoint: () => ctx.save(),
        done: () => { ctx.save(); },
      }));
      host.append(row(btn("Refresh table", () => ctx.rerender(), "ghost")));
    };
    modelCard = h("section", { class: "card model-card" },
      h("h3", {}, "Screen with a model"), help("Optional: the AI as an independent second reviewer. You still decide every record; its suggestion shows next to the record."),
      row(field("Which records", select(scope, [["unscreened", "not yet screened at this stage"], ["disagree", "disagreements / flagged / needs review"], ["all", "all"]], v => { scope = v; build(); })), evidenceBox),
      noText ? h("p", { class: "small warn-text" }, `${noText} of the ${recs.length} records have no full text yet and are left out of the model run: `,
        h("a", { href: `#/p/${p.id}/fulltext` }, "find them in step 5"), ", or decide them yourself.") : null,
      noAbstract ? h("p", { class: "small warn-text" }, `${noAbstract} of the ${recs.length} records have no abstract: the model sees only the title and will mostly answer Unclear. `,
        h("a", { href: `#/p/${p.id}/records` }, "Fetch missing abstracts in step 3"), " first.") : null,
      host);
    build();
  }

  // ---------------------------------------------------------------- your decisions: workbench (search, filters, order, bulk)
  const order = getOrder();
  const rel = order === "relevance" ? relevanceScores(p, recs, layer) : null;
  const sorters = {
    priority: (a, b) => PRIO_ORDER[a.prio] - PRIO_ORDER[b.prio] || a.r.rid.localeCompare(b.r.rid, undefined, { numeric: true }),
    relevance: (a, b) => (rel ? (rel.get(b.r.rid) - rel.get(a.r.rid)) : 0) || a.r.rid.localeCompare(b.r.rid, undefined, { numeric: true }),
    id: (a, b) => a.r.rid.localeCompare(b.r.rid, undefined, { numeric: true }),
    year: (a, b) => (Number(b.r.year) || 0) - (Number(a.r.year) || 0),
  };
  const rows = recs.map(r => ({ r, prio: priority(p, r.rid, runs, layer) })).sort(sorters[order] || sorters.priority);
  const counts = rows.reduce((o, x) => ((o[x.prio] = (o[x.prio] || 0) + 1), o), {});
  let filter = sessionStorage.getItem("screen-filter") || "";
  // Full-text exclusions need a reason (PRISMA 2020 flow diagram); list the ones still without one.
  const noReason = x => stage === "ft" && isInclude(sc[layer][x.r.rid]?.decision) === false && !(sc[layer][x.r.rid].reason || "").trim();
  const nNoReason = rows.filter(noReason).length;
  if (filter === "NOREASON" && !nNoReason) filter = "";
  // With a team plan for this stage: by default only your share of the records.
  const plan = !task && p.team?.plans?.[stage === "ft" ? "screening_ft" : "screening"];
  const myShare = plan && plan.members.includes("you") ? new Set(plan.assign.you) : null;
  const onlyMine = () => myShare && sessionStorage.getItem("screen-mine") !== "all";
  const shown = () => applyFilters(p, rows, layer).filter(x => (!onlyMine() || myShare.has(x.r.rid)) && (!filter || (filter === "NOREASON" ? noReason(x) : x.prio === filter)));
  const hasKw = () => keywordsOf(p).include.length + keywordsOf(p).exclude.length > 0;
  const tableHost = h("div"), bulkHost = h("div"), countEl = h("span", { class: "muted small" });
  const drawTable = () => {
    const list = shown();
    countEl.textContent = filtersActive() || filter ? `${list.length} of ${rows.length} shown` : "";
    clear(bulkHost).append(bulkBar(ctx, list, layer, stage, () => ctx.rerender()));
    clear(tableHost).append(table([
      { label: "ID", render: x => x.r.rid },
      { label: "Title", cls: "title", render: x => markKeywords(h("span", {}, x.r.title), p) },
      ...(hasKw() ? [{ label: "Keywords", render: x => { const k = keywordHits(p, `${x.r.title} ${x.r.abstract || ""}`);
        return h("span", { class: "kw-count" }, k.inc ? h("span", { class: "kw-inc-n", title: "inclusion keywords" }, `+${k.inc}`) : "", k.exc ? h("span", { class: "kw-exc-n", title: "exclusion keywords" }, ` −${k.exc}`) : ""); } }] : []),
      { label: "You", render: x => dbadge(sc[layer][x.r.rid]?.decision) },
      ...(allLabels(p).length ? [{ label: "Labels", render: x => labelChips(p, x.r.rid) }] : []),
      ...(stage === "ft" ? [{ label: "Reason", render: x => noReason(x) ? badge("reason missing", "err") : h("span", { class: "small" }, sc[layer][x.r.rid]?.reason || "") }] : []),
      ...runs.map(id => ({ label: id, title: sc.runs[id].label, render: x => {
        const res = sc.runs[id].results?.[x.r.rid];
        if (!res) return h("span", { class: "muted" }, "–");
        if (res._error) return badge("error", "err");
        const bad = quotesOk(res, x.r, texts[x.r.rid], p) === false;
        return h("span", {}, dbadge(res.decision), res.needs_human_review ? " ⚑" : "", bad ? h("span", { class: "err-text", title: "a quote was not found in the source text" }, " ❝✗") : "");
      } })),
      ...(runs.length ? [{ label: "Priority", render: x => (x.prio === "ok" ? h("span", { class: "muted" }, "ok") : badge(x.prio.toLowerCase(), x.prio.startsWith("DISAGREE") ? "err" : "warn")) }] : []),
    ], list, { onRow: x => openRecord(x.r, list.map(y => y.r)), rowClass: x => `prio-${x.prio}`, limit: 300, empty: "No records match these filters." }));
  };
  // The record view walks through the list shown; in "most likely relevant first" it re-ranks after every decision.
  const openRecord = (r, list) => detail(ctx, r, list, layer, texts, stage,
    getOrder() === "relevance" ? { next: () => nextByRelevance(p, recs, layer)[0] || null } : {});
  const undecided = rows.filter(x => !sc[layer][x.r.rid]?.decision && (!onlyMine() || myShare.has(x.r.rid)));
  const firstUp = () => (getOrder() === "relevance" ? nextByRelevance(p, recs, layer)[0] : undecided[0]?.r);
  drawTable();
  const kwDetails = h("details", { class: "wb-keywords", ...(hasKw() ? {} : {}) },
    h("summary", {}, h("strong", {}, "Keywords to highlight"), h("span", { class: "muted small" }, hasKw() ? ` · ${keywordsOf(p).include.length} green, ${keywordsOf(p).exclude.length} red` : " · optional: words that suggest inclusion or exclusion, highlighted while you read")),
    keywordsEditor(ctx, () => drawTable()));
  const decisionsCard = (card(`Your decisions · ${rows.length - undecided.length} of ${rows.length}`,
    undecided.length ? row(btn(`Screen the next record (${undecided.length} to go)`, () => { const r = firstUp(); if (r) openRecord(r, shown().map(y => y.r)); }, "primary"),
      h("span", { class: "muted small" }, "or click any row below · keys: ", SHORTCUTS.map(([k, l]) => h("span", {}, h("kbd", {}, k), ` ${l} `)))) : h("p", { class: "badge ok" }, "Every record at this stage has your decision."),
    h("div", { class: "wb-order" }, h("span", { class: "muted small" }, "Order"), select(order, ORDERS, v => { setOrder(v); ctx.rerender(); }, { "aria-label": "Order of the records" }),
      order === "relevance" ? h("span", { class: "muted small" }, rel ? "learned from your include and exclude decisions so far (TF-IDF + Naive Bayes, as ASReview); it sets the order only" : "needs at least one Include and one Exclude at this stage; until then by ID") : null),
    order === "relevance" && stage !== "ft" ? stopPanel(ctx, recs, layer) : null,
    myShare ? row(h("span", { class: "muted small" }, "Team plan:"),
      btn(`Only my share (${myShare.size})`, () => { sessionStorage.setItem("screen-mine", "mine"); ctx.rerender(); }, onlyMine() ? "on sm" : "sm"),
      btn(`All ${rows.length} records`, () => { sessionStorage.setItem("screen-mine", "all"); ctx.rerender(); }, onlyMine() ? "sm" : "on sm")) : null,
    filterBar(p, reset => { if (reset) ctx.rerender(); else drawTable(); }),
    runs.length || nNoReason ? row(...[["", `all ${rows.length}`], ...Object.keys(PRIO_ORDER).filter(k => counts[k] && runs.length).map(k => [k, `${k.toLowerCase()} ${counts[k]}`]),
      ...(nNoReason ? [["NOREASON", `exclusions without reason ${nNoReason}`]] : [])].map(([k, l]) =>
      btn(l, () => { filter = k; sessionStorage.setItem("screen-filter", k); drawTable(); }, filter === k ? "on sm" : "sm"))) : null,
    bulkHost,
    kwDetails,
    row(countEl),
    tableHost,
    runs.length ? help("⚑ = the model asks for human review · ❝✗ = an evidence quote does not occur in the title/abstract/full text (possible hallucination). Click a row to decide.") : null,
    row(h("span", { class: "spacer" }), btn("Export Excel", () => exportXlsx(p, rows, runs, layer), "ghost sm"),
      btn("Export RIS (for Rayyan, EndNote, Zotero)", () => exportRis(p, recs, layer, stage), "ghost sm"))));

  const flowCard = stage === "ta" ? criteriaFlowCard(p, recs) : null;
  const secondTasks = { screening: stage === "ta" ? recs.map(r => r.rid) : [], screening_ft: stage === "ft" ? recs.map(r => r.rid) : [], page: "screening" };
  const secondOpts = { title: "Second reviewer", intro: "Two people decide on eligibility independently (MECIR C39; JBI Manual 10.2.6; rapid reviews: at least a 20% sample, rec. 9). Make a blind copy for your colleague: the same records and criteria, without your decisions or model runs. Their decisions come back here with κ and a consensus step." };
  // Working with others: one second reviewer, or a team that divides the records (from the start).
  const people = peopleCard(ctx, { kind: stage === "ft" ? "screening_ft" : "screening", rids: recs.map(r => r.rid), page: "screening", secondTasks, secondOpts });
  // Tabs: your decisions first (the task), then the AI as second reviewer, how the two compare, and working with others.
  const T = stepTabs(`screening-tab:${p.id}`, [["decide", `Your decisions (${rows.length - undecided.length}/${rows.length})`, stage === "ft" ? 1 : 0],
    ["ai", `Screen with AI${runs.length ? ` (${runs.length} run${runs.length === 1 ? "" : "s"})` : ""}`], ["compare", "Compare with AI"], ["team", "Team & second reviewer"]], "decide");
  const paneD = T.pane("decide"), paneA = T.pane("ai"), paneC = T.pane("compare"), paneT = T.pane("team");
  paneD.append(decisionsCard);
  paneA.append(modelCard || help("Write the eligibility criteria in step 1 first: the AI screens against them."));
  paneC.append(...(runs.length ? [metricsCard(p, recs, runs, layer)] : [help("No AI run yet at this stage: once the AI has screened (tab Screen with AI), its decisions are compared with yours here, with κ, sensitivity and missed includes.")]),
    ...(flowCard ? [flowCard] : []));
  paneT.append(people || help("Working with others is set up in the team settings of this project."));
  m.append(T.bar, paneD, paneA, paneC, paneT);
  T.open();
}

// Everything the model was shown: metadata, abstract and full text.
// Everything a model was shown for this record, including the labelled metadata lines of the prompt
// ("YEAR: 2018", "AUTHORS: …"), so quotes copied from those lines verify too.
export const sourceText = (p, r, text) => [r.title, r.year, r.authors, r.journal, r.doi, r.link, p.resolve?.[r.rid]?.resolved_url, r.affiliation,
  r.year && `YEAR: ${r.year}`, r.authors && `AUTHORS: ${r.authors}`, r.journal && `JOURNAL: ${r.journal}`, r.doi && `DOI: ${r.doi}`, r.affiliation && `FIRST AUTHOR AFFILIATION: ${r.affiliation}`,
  r.abstract, text].filter(Boolean).join(" ");

// The quotes of one answer: one per criterion (evidence), or, in answers without it, the exclusion and inclusion quotes.
const answerQuotes = (p, id, res) => res.evidence
  ? Object.entries(res.evidence).filter(([, e]) => e.quote).map(([cid, e]) => ({ key: `${id}|${cid}`, quote: e.quote,
    label: `${id} · ${res.criteria?.[cid] || ""} · ${p.criteria.find(c => c.id === cid)?.label || cid}` }))
  : [...(res.failed_criteria || []).filter(f => f.evidence_quote).map(f => ({ key: `${id}|${f.criterion}`, quote: f.evidence_quote, label: `${id} · exclusion · ${p.criteria.find(c => c.id === f.criterion)?.label || f.criterion}` })),
     ...quotedFragments(res.eligibility_evidence).map(q => ({ key: `${id}|evidence`, quote: q, label: `${id} · ${res.decision === "Include" ? "inclusion" : "evidence"}` }))];

function quotesOk(res, r, text, p) {
  const src = sourceText(p, r, text);
  const qs = answerQuotes(p, "", res).map(q => q.quote).filter(q => q && !/^No direct quote/i.test(q));
  const checks = qs.map(q => quoteInSource(q, src)).filter(x => x !== null);
  return checks.length ? checks.every(Boolean) : null;
}

// Inclusion and exclusion evidence of all runs for one record, highlighted in the paper.
function screeningEvidence(p, r, texts, runs, focusKey) {
  const qs = runs.flatMap(id => answerQuotes(p, id, p.screening.runs[id].results[r.rid] || {}));
  showEvidence(r, texts[r.rid], qs, { focus: Math.max(0, qs.findIndex(q => q.key === focusKey)), title: `${r.rid} · screening evidence` });
}

function detail(ctx, r, order, layer, texts, stage, nav = {}) {
  const p = ctx.project, sc = p.screening;
  const runs = Object.keys(sc.runs).filter(id => sc.runs[id].results?.[r.rid]);
  const src = sourceText(p, r, texts[r.rid]);
  const hum = sc[layer][r.rid] || {};
  const reason = textarea(hum.reason || "", () => {}, { rows: 1, placeholder: stage === "ft" ? "reason (required for exclusions at full-text stage)" : "reason or note (optional)" });
  // PRISMA 2020 (item 16a, flow diagram): every full-text exclusion is reported with its reason. Short, reusable
  // reasons (one per criterion) keep the counts per reason in the diagram meaningful.
  const crit = p.criteria;
  const failed = runs.flatMap(id => (sc.runs[id].results[r.rid].failed_criteria || []).map(f => f.criterion));
  const reasonOptions = [...new Set([...failed, ...crit.map(c => c.id)])].map(id => crit.find(c => c.id === id)).filter(Boolean)
    .map(c => ({ text: `Not met: ${c.label}`, model: failed.includes(c.id) }));
  const reasonError = h("p", { class: "err-text small", hidden: true }, "Give the reason for this exclusion: it is reported in the flow diagram (PRISMA 2020). Pick one below or type your own.");
  const reasonPicks = reasonOptions.length ? h("div", { class: "row", style: { flexWrap: "wrap", gap: "4px", margin: "4px 0" } },
    reasonOptions.map(o => btn(o.text, () => { reason.value = o.text; reasonError.hidden = true; }, o.model ? "ghost sm on" : "ghost sm"))) : null;
  const decide = d => {
    if (stage === "ft" && isInclude(d) === false && !reason.value.trim()) { reasonError.hidden = false; reason.focus(); return; }
    sc[layer][r.rid] = { decision: d, reason: reason.value.trim(), by: "you", date: new Date().toISOString().slice(0, 10), at: Date.now(), stage };
    ctx.save();
    const next = nav.next ? nav.next(r) : order[order.indexOf(r) + 1];
    if (next) detail(ctx, next, order, layer, texts, stage, nav); else close();
  };
  const go = step => { const o = order[order.indexOf(r) + step]; if (o) detail(ctx, o, order, layer, texts, stage, nav); };
  // Exclusion quotes marked in the abstract/full text (robust to PDF line breaks); click a quote for the full view.
  const labels = labelEditor(ctx, r.rid);
  const highlight = text => highlightHtml(text, runs.flatMap(id => answerQuotes(p, id, sc.runs[id].results[r.rid]))).html;
  // The panel: what the paper is, any warning, the abstract, the AI's suggestion; your decision always in view below.
  const pos = order.indexOf(r);
  const flags = p.resolve[r.rid]?.flags || [];
  const FLAG = { doi_not_found: "the DOI was not found", retracted: "retracted", year_mismatch: "the year differs from the publisher's", title_mismatch: "the title differs from the publisher's", erratum: "an erratum or correction", duplicate: "possibly a duplicate" };
  const aiBlock = runs.length ? h("section", { class: "rec-ai" }, h("h4", {}, "AI suggestion", runs.length > 1 ? ` (${runs.length} runs)` : ""),
    h("div", { class: "tablewrap" }, h("table", { class: "rec-ai-table" },
      h("thead", {}, h("tr", {}, h("th", {}, "Criterion"), runs.map(id => h("th", { title: sc.runs[id].label }, id)))),
      h("tbody", {},
        h("tr", {}, h("td", {}, h("strong", {}, "Decision")), runs.map(id => { const res = sc.runs[id].results[r.rid];
          return h("td", {}, dbadge(res.decision), res.model_decision ? h("div", { class: "small muted", title: "The decision follows from the criteria by the stated rule; the model's own decision field said otherwise." }, `the model said: ${res.model_decision}`) : null); })),
        crit.map(c => h("tr", {}, h("td", { title: c.description }, c.label), runs.map(id => {
          const res = sc.runs[id].results[r.rid], v = res.criteria?.[c.id], ev = res.evidence?.[c.id];
          const ok = ev?.quote ? quoteInSource(ev.quote, src) : null;
          return h("td", {}, v ? badge(v, v === "Yes" ? "ok" : v === "No" ? "err" : "warn") : "–",
            res.unsupported_no?.includes(c.id) ? h("div", { class: "small warn-text", title: "A No needs a quote from the source; without one it counts as Unclear, so you decide." }, "no quote: counts as Unclear") : null,
            res.deferred?.includes(c.id) ? h("div", { class: "small muted", title: "You marked this criterion as judged at full text only: at title/abstract it does not count for the decision." }, "judged at full text") : null,
            ev ? h("div", { class: "rec-ai-ev small" },
              ev.quote ? h("a", { href: "#", title: "show in the paper", onclick: e => { e.preventDefault(); screeningEvidence(p, r, texts, runs, `${id}|${c.id}`); } }, `“${ev.quote}”`)
                : h("span", { class: "muted" }, "no passage quoted"),
              ok === true ? h("span", { class: "hit", title: "quote found in source" }, " ✓") : ok === false ? h("span", { class: "miss", title: "quote NOT found in source" }, " ✗ not in source") : null,
              ev.reason ? h("div", { class: "muted" }, ev.reason) : null) : null);
        })))))),
    runs.map(id => {
      const res = sc.runs[id].results[r.rid];
      const notes = [(res.evidence ? [] : res.failed_criteria || []).map(f => { const ok = quoteInSource(f.evidence_quote, src);
          return h("p", { class: "small" }, h("b", {}, `${crit.find(c => c.id === f.criterion)?.label || f.criterion}: `),
            h("a", { href: "#", title: "show in the paper", onclick: e => { e.preventDefault(); screeningEvidence(p, r, texts, runs, `${id}|${f.criterion}`); } }, `“${f.evidence_quote}”`), " ",
            ok === true ? h("span", { class: "hit", title: "quote found in source" }, "✓") : ok === false ? h("span", { class: "miss", title: "quote NOT found in source" }, "✗ not in source") : "",
            h("br"), h("span", { class: "muted" }, f.interpretation)); }),
        !res.evidence && res.eligibility_evidence && h("p", { class: "small" }, res.eligibility_evidence, " ",
          quotedFragments(res.eligibility_evidence).length ? h("a", { href: "#", onclick: e => { e.preventDefault(); screeningEvidence(p, r, texts, runs, `${id}|evidence`); } }, "show in the paper") : ""),
        res.screening_note && h("p", { class: "small muted" }, res.screening_note)].flat().filter(Boolean);
      return res._error || notes.length ? h("div", { class: "rec-ai-run" }, runs.length > 1 ? h("strong", { class: "small" }, id) : null, res._error && h("p", { class: "err-text small" }, res._error), ...notes) : null;
    })) : h("p", { class: "muted small rec-ai-none" }, "No AI suggestion for this record: decide from the abstract, or let the AI screen first (tab Screen with AI).");
  const content = h("div", { class: "rec" },
    h("p", { class: "rec-meta" }, [r.authors, r.year, r.journal].filter(Boolean).join(" · "),
      r.doi ? h("span", {}, " · ", h("a", { href: `https://doi.org/${r.doi}`, target: "_blank", rel: "noopener" }, r.doi)) : null),
    flags.length ? h("p", { class: "rec-flags" }, ...flags.map(f => badge(`⚠ ${FLAG[f] || f.replace(/_/g, " ")}`, "warn")), " ",
      h("a", { class: "small", href: `#/p/${p.id}/verify` }, "check in step 4")) : null,
    h("h4", {}, "Abstract"),
    markKeywords(h("div", { class: "abstract rec-abstract", html: highlight(r.abstract || "(no abstract)") }), p),
    texts[r.rid] && h("details", { class: "rec-full" }, h("summary", {}, `Full text (${fmt(texts[r.rid].length)} characters)`), h("div", { class: "small", html: highlight(texts[r.rid].slice(0, 40000)) })),
    aiBlock,
    h("div", { class: "detail-labels" }, h("span", { class: "muted small" }, "Labels "), labels));
  const DCLS = { Include: "rec-inc", Exclude: "rec-exc", Unclear: "rec-unc" };
  const footer = h("div", { class: "rec-decide" },
    h("div", { class: "rec-buttons" }, ...[...DECISIONS.filter(d => DCLS[d]), ...DECISIONS.filter(d => !DCLS[d])].map(d => DCLS[d]
      ? btn(h("span", {}, d, h("kbd", {}, d[0])), () => decide(d), `${DCLS[d]}${hum.decision === d ? " on" : ""}`)
      : btn(d.replace("Exclude, but save", "Exclude, save"), () => decide(d), `ghost sm rec-more${hum.decision === d ? " on" : ""}`))),
    reason, reasonError, reasonPicks,
    h("p", { class: "muted small rec-hint" }, hum.decision ? `Your decision: ${hum.decision}. ` : "", "Choosing saves and opens the next record."));
  const title = markKeywords(h("span", {}, r.title), p);
  const D = drawer({ onClose: () => ctx.rerender() });
  const close = () => D.close();
  D.set({ title, content, footer, controls: [
    btn("←", () => go(-1), "ghost sm"), h("span", { class: "muted small rec-pos" }, `${pos + 1} of ${order.length}`), btn("→", () => go(1), "ghost sm"),
    h("span", { class: "muted small" }, `record ${r.rid}`)] });
  markRow(r.rid);
  bindKeys(content, { i: () => decide("Include"), e: () => decide("Exclude"), u: () => decide("Unclear"), m: () => decide("Unclear"),
    ArrowRight: () => go(1), ArrowLeft: () => go(-1), l: () => content.querySelector(".label-add")?.focus() });
}

// The list row of the record open in the panel, highlighted and kept in view.
function markRow(rid) {
  document.querySelectorAll("tr.rec-open").forEach(x => x.classList.remove("rec-open"));
  const tr = [...document.querySelectorAll("main tbody tr")].find(t => t.firstElementChild?.textContent.trim() === String(rid));
  if (tr) { tr.classList.add("rec-open"); tr.scrollIntoView({ block: "nearest" }); }
}

function metricsCard(p, recs, runs, layer) {
  const sc = p.screening;
  const human = recs.map(r => isInclude(sc[layer][r.rid]?.decision));
  const nh = human.filter(x => x !== null).length;
  const rowsVsHuman = runs.map(id => {
    const mdl = recs.map(r => { const x = sc.runs[id].results?.[r.rid]; return x && !x._error ? isInclude(x.decision) : null; });
    const k = kappa(mdl, human);
    const pairs = mdl.map((x, i) => [x, human[i]]).filter(([a, b]) => a !== null && b !== null);
    const tp = pairs.filter(([a, b]) => a && b).length, fn = pairs.filter(([a, b]) => !a && b).length, tn = pairs.filter(([a, b]) => !a && !b).length, fp = pairs.filter(([a, b]) => a && !b).length;
    const decided = mdl.filter(x => x !== null).length;
    return { id, label: sc.runs[id].label, screened: Object.keys(sc.runs[id].results || {}).length, decided, unclear: mdl.filter((x, i) => x === null && sc.runs[id].results?.[recs[i].rid]).length,
      n: k.n, agree: k.agree, kappa: k.kappa, sens: tp + fn ? tp / (tp + fn) : null, spec: tn + fp ? tn / (tn + fp) : null, fn };
  });
  const f2 = x => (x === null || x === undefined ? "–" : x.toFixed(2));
  const pairRows = [];
  for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
    const a = recs.map(r => isInclude(sc.runs[runs[i]].results?.[r.rid]?.decision)), b = recs.map(r => isInclude(sc.runs[runs[j]].results?.[r.rid]?.decision));
    const k = kappa(a, b);
    pairRows.push({ pair: `${runs[i]} × ${runs[j]}`, ...k });
  }
  return card("Agreement",
    help(`Compared with your decisions on ${nh} records. Check papers the model excluded but you included: they could be missed if you relied on the model alone. The information buttons explain each score.`),
    table([
      { label: "Run", render: x => h("span", { title: x.label }, x.id, (sc.runs[x.id]?.prompts || []).length
        ? h("div", { class: "small" }, "prompts used: ", sc.runs[x.id].prompts.map((pr, i) => [i ? " · " : "", h("a", { href: pr.file, target: "_blank", rel: "noopener" }, `batch ${i + 1}`)])) : "") },
      { label: "Screened", cls: "num", render: x => x.screened },
      { label: "Unclear", cls: "num", render: x => x.unclear },
      { label: "Compared", cls: "num", render: x => x.n },
      { label: "Agreement", cls: "num", render: x => (x.agree === null ? "–" : `${Math.round(x.agree * 100)}%`) },
      { label: termHelp("kappa", "Cohen's κ"), cls: "num", render: x => f2(x.kappa) },
      { label: termHelp("sensitivity"), cls: "num", render: x => (x.sens === null ? "–" : h("span", { class: x.sens < 0.95 ? "miss" : "hit" }, `${Math.round(x.sens * 100)}%`)) },
      { label: termHelp("specificity"), cls: "num", render: x => (x.spec === null ? "–" : `${Math.round(x.spec * 100)}%`) },
      { label: "Missed includes", cls: "num", render: x => x.fn },
    ], rowsVsHuman, { empty: "No model runs yet." }),
    pairRows.length > 0 && table([{ label: "Model × model", render: x => x.pair }, { label: "Compared", cls: "num", render: x => x.n },
      { label: "Agreement", cls: "num", render: x => (x.agree === null ? "–" : `${Math.round(x.agree * 100)}%`) }, { label: termHelp("kappa", "κ"), cls: "num", render: x => f2(x.kappa) }], pairRows));
}

async function exportXlsx(p, rows, runs, layer) {
  const X = await XLSX();
  const data = rows.map(({ r, prio }) => {
    const o = { record_id: r.rid, year: r.year, title: r.title, doi: r.doi, resolved_url: p.resolve[r.rid]?.resolved_url || r.link || "",
      verify_flags: (p.resolve[r.rid]?.flags || []).join("; "), human_decision: p.screening[layer][r.rid]?.decision || "", human_reason: p.screening[layer][r.rid]?.reason || "" };
    for (const id of runs) {
      const x = p.screening.runs[id].results?.[r.rid] || {};
      o[`${id}_decision`] = x.decision || "";
      o[`${id}_reason`] = x.decision === "Include" ? x.eligibility_evidence || "" : (x.primary_exclusion_reason || (x.failed_criteria || []).map(f => f.criterion).join("; "));
      o[`${id}_needs_review`] = x.needs_human_review ? "yes" : "";
      for (const c of p.criteria) {
        o[`${id}_${c.id}`] = x.criteria?.[c.id] || "";
        if (x.evidence) { o[`${id}_${c.id}_quote`] = x.evidence[c.id]?.quote || ""; o[`${id}_${c.id}_reason`] = x.evidence[c.id]?.reason || ""; }
      }
    }
    o.review_priority = prio;
    return o;
  });
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(data), "screening");
  X.utils.book_append_sheet(wb, X.utils.json_to_sheet(p.criteria.map(c => ({ id: c.id, label: c.label, description: c.description, if_fails: c.fail_decision, judged_at: c.full_text_only ? "full text only" : "title/abstract and full text" }))), "criteria");
  X.writeFile(wb, `${p.id}-screening.xlsx`);
}

// Decisions made in another screening tool (ASReview, Rayyan, Covidence) → your decisions at this stage, for the records
// that match by DOI, PMID or title. A decision you already made here is never overwritten.
async function importDecisions(ctx, layer) {
  const p = ctx.project;
  const f = await pickFile(".csv,.tsv,.xlsx,.xls,.ris,.txt,.nbib");
  if (!f) return;
  try {
    const { readRecordFiles } = await import("./tools.js");
    const { records } = await readRecordFiles([f]);
    let fixed = null;
    // Rayyan's notes carry the decision, labels and exclusion reasons (RIS N1 or the CSV notes column).
    for (const x of records) if (x.notes) { const n = parseRayyanNote(x.notes); x.rayyan = n; if (x.label === undefined && n.decision) x.label = n.decision === "Include" ? 1 : n.decision === "Exclude" ? 0 : undefined; }
    if (!records.some(r => r.label === 0 || r.label === 1 || r.rayyan?.labels.length)) {
      const a = prompt(`"${f.name}" has no decision column. Are all ${records.length} records in it included or excluded? Type include or exclude.`, "include");
      if (!a) return;
      fixed = /^ex/i.test(a.trim()) ? "Exclude" : /^in/i.test(a.trim()) ? "Include" : null;
      if (!fixed) { toast("Type include or exclude.", "err"); return; }
    }
    const byDoi = new Map(), byPmid = new Map(), byTitle = new Map();
    for (const r of active(p)) {
      if (r.doi) byDoi.set(normDoi(r.doi).toLowerCase(), r);
      if (r.pmid) byPmid.set(String(r.pmid), r);
      if (r.title) byTitle.set(normTitle(r.title), r);
    }
    const sc = p.screening, out = (sc[layer] ||= {});
    let set = 0, kept = 0, unmatched = 0, undecided = 0, labelled = 0, conflicts = 0;
    for (const x of records) {
      const decision = fixed || (x.label === 1 ? "Include" : x.label === 0 ? "Exclude" : null);
      const r = (x.doi && byDoi.get(normDoi(x.doi).toLowerCase())) || (x.pmid && byPmid.get(String(x.pmid))) || (x.title && byTitle.get(normTitle(x.title)));
      if (r && x.rayyan?.labels.length) { x.rayyan.labels.forEach(l => toggleLabel(p, r.rid, l, true)); labelled++; }
      if (x.rayyan?.conflict) conflicts++;
      if (!decision) { undecided++; continue; }
      if (!r) { unmatched++; continue; }
      if (out[r.rid]?.decision) { kept++; continue; }
      out[r.rid] = { decision, reason: decision === "Exclude" ? x.rayyan?.reasons || "" : "", note: `imported from ${f.name}`, imported: f.name, date: new Date().toISOString().slice(0, 10) };
      set++;
    }
    ctx.save(); ctx.rerender();
    toast(`${set} decisions imported from ${f.name}${kept ? ` · ${kept} kept (you had decided them here)` : ""}${unmatched ? ` · ${unmatched} not in this project` : ""}${undecided ? ` · ${undecided} without a decision${conflicts ? ` (${conflicts} with a conflict between reviewers: resolve it there or here)` : ""}` : ""}${labelled ? ` · labels on ${labelled}` : ""}`, set ? "ok" : "warn");
  } catch (e) { toast(e.message, "err"); }
}
