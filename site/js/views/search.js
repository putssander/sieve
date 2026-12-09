import { stepIntro, fromOtherTool } from "../disclosure.js";
import { termHelp } from "../explain.js";
// Step 2: build the search string as concept blocks and tune it against PubMed:
// counts, recall on a validation set and a hold-out set, why articles are missed,
// per-term contribution, MeSH of known articles, a precision sample, versions and translations.

import { h, clear, toast, copy, fmt, pct, wilson, today, slug, sleep } from "../util.js";
import { card, btn, help, field, input, textarea, select, row, table, runPanel, modal, progress, badge, laterLine } from "../ui.js";
import { pmQuery, pmBlock, blockTerms, toOvid, toWos, toCochrane, diffBlocks } from "../query.js";
import { epmcQuery } from "../scan.js";
import { knownArticles } from "../dedup.js";
import { pmCount, pmHits, pmSummaries, pmFetch, pmIds, europePmcPage } from "../apis.js";
import { strategiesCard } from "./strategies.js";
import { parseStrategyText, translateStrategy, formatTranslation } from "../strategy.js";
import { SYSTEM_SEARCH, searchFromProtocolPrompt, searchBlocksSchema, suggestTermsPrompt, suggestSchema, titleJudgePrompt, titleJudgeSchema } from "../prompts.js";

export function render(m, ctx) {
  const p = ctx.project, S = p.search;
  m.append(stepIntro("search", "Build the string as concept blocks (terms within a block are OR-ed, include blocks are AND-ed, exclude blocks are removed with NOT). "
    + "Test changes in PubMed to improve coverage and understand your screening workload. Finding all your known papers does not guarantee that you have found every relevant study."));

  // Tabs: one part of the search at a time. Each tab with a check carries the same yellow/green mark as the
  // "Done when" list; clicking an item in that list opens its tab.
  const tabKey = `search-tab:${p.id}`;
  const hasQuery = () => !!pmQuery(S.blocks) || S.strategies?.length > 0;
  const first = !S.blocks.length && !S.validation.length && !S.holdout.length && !S.strategies?.length ? "known"
    : !hasQuery() ? "build" : !S.last ? "test" : !S.versions.length ? "versions" : "test";
  let tab = sessionStorage.getItem(tabKey) || first;
  const TABS = [["known", ["Known papers ", h("span", { class: "known-count" }, `(${S.validation.length + S.holdout.length})`)]], ["build", "Build", 0], ["test", "Test in PubMed", 1],
    ["versions", `Versions${S.versions.length ? ` (${S.versions.length})` : ""}`, 2], ["databases", "Other databases"], ["checks", "More checks"]];
  const panes = {}, buttons = {};
  const bar = h("div", { class: "step-tabs", role: "tablist" }, TABS.map(([id, label, check], i) => (buttons[id] = h("button", { role: "tab", "data-tab": id, onclick: () => show(id) },
    check !== undefined ? h("span", { class: "check-mark", "data-check": String(check), "aria-hidden": "true" }) : h("span", { class: "step-tab-n" }, String(i + 1)), label))));
  function show(id) {
    tab = panes[id] ? id : "build"; sessionStorage.setItem(tabKey, tab);
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== tab;
    for (const [k, el] of Object.entries(buttons)) { el.classList.toggle("on", k === tab); el.setAttribute("aria-selected", String(k === tab)); }
  }
  const pane = id => (panes[id] = h("div", { class: "step-pane", "data-tab-pane": id, role: "tabpanel" }));

  // ---------------------------------------------------------------- from another tool: a strategy written for a database
  const useStrategies = S.strategies?.length > 0 || S.start === "strategy";
  m.append(fromOtherTool("search", "Have a search strategy written for a database, e.g. a librarian's Ovid MEDLINE or Embase strategy? Load or paste it: Sieve reads it, translates it for other databases and can turn it into PubMed blocks.",
    !useStrategies && btn("Load a database strategy", () => { S.start = "strategy"; sessionStorage.setItem(tabKey, "build"); ctx.save(); ctx.rerender(); }, "primary")));
  m.append(bar);

  // ---------------------------------------------------------------- 1 known papers (before building: every test checks them)
  m.appendChild(pane("known")).append(knownCard(ctx));

  // ---------------------------------------------------------------- 2 build: concept blocks and/or database strategies
  const build = m.appendChild(pane("build"));
  const blocksEl = h("div", { class: "blocks" });
  const drawBlocks = () => {
    clear(blocksEl);
    S.blocks.forEach((b, i) => blocksEl.append(blockEditor(ctx, b, i, drawBlocks)));
    gateTest();
  };
  const strategies = useStrategies ? strategiesCard(ctx) : null;
  const blocksCard = card(termHelp("blocks", "Concept blocks (PubMed)"),
    row(btn("+ Include block", () => { S.blocks.push({ id: uid(S.blocks, "block"), label: "New concept", role: "include", terms: [] }); ctx.save(); drawBlocks(); }),
      btn("+ Exclude block", () => { S.blocks.push({ id: uid(S.blocks, "excl"), label: "Exclude: …", role: "exclude", terms: [] }); ctx.save(); drawBlocks(); }),
      h("span", { class: "spacer" }),
      btn("Draft blocks from protocol", () => draftBlocks(ctx), S.blocks.length ? "" : "primary")),
    help("One term per line in PubMed syntax: ", h("code", {}, '"machine learning"[tiab]'), " · ", h("code", {}, "Artificial Intelligence[Mesh]"), " · ", h("code", {}, "implement*[ti]"),
      " · proximity: ", h("code", {}, "NEAR/4(AI | machine learning ; implemented | deployed)[tiab]"), ". Lines starting with # are ignored (handy to switch a term off)."),
    blocksEl);
  if (strategies && !S.blocks.length) build.append(strategies, blocksCard); else build.append(blocksCard, ...(strategies ? [strategies] : []));

  // ---------------------------------------------------------------- 3 test: once the blocks have terms (updates while you type)
  const test = m.appendChild(pane("test"));
  const testEl = h("div");
  const testCard = card("Test in PubMed", testEl);
  const testLater = laterLine("Test in PubMed", "after the blocks in Build have terms (a database strategy: turn it into PubMed blocks first)");
  function gateTest() { const on = !!pmQuery(S.blocks); testCard.hidden = !on; testLater.hidden = on; }
  blocksEl.addEventListener("input", () => gateTest());
  drawTest(testEl, ctx);
  test.append(testCard, testLater);
  drawBlocks();

  // ---------------------------------------------------------------- 4 versions
  const versions = m.appendChild(pane("versions"));
  if (S.versions.length) versions.append(versionsCard(ctx));
  else if (S.last) versions.append(card("Versions", help("Save the search you just tested as a version. Each version keeps the string, the date and how many known papers it found, so you can report how the search changed."),
    row(btn("Save the last test as a version", () => saveVersion(ctx), "primary"))));
  else versions.append(laterLine("Versions", "after the first test in PubMed"));

  // ---------------------------------------------------------------- 5 other databases: translations, where to run them, how to check them
  m.appendChild(pane("databases")).append(pmQuery(S.blocks) ? translationsCard(ctx)
    : laterLine("Translations for other databases", useStrategies ? "for a database strategy: see its translations under Build" : "after the first terms in the blocks"));

  // ---------------------------------------------------------------- 6 more checks: after the first test
  const more = m.appendChild(pane("checks"));
  if (!S.last) more.append(laterLine("Term diagnostics, MeSH and precision sample", "after the first test in PubMed"));
  else {
    const diag = h("div");
    more.append(card("Term diagnostics",
      help("For each term: records it brings in (within the rest of the query), records ONLY this term brings in (its unique contribution, i.e. what you lose by removing it), "
        + "and known relevant articles that depend on it. A term that finds none of your known papers may still find other relevant studies: inspect its results before removing it."),
      row(field("Block", select("", [["", "choose a block…"], ...S.blocks.filter(b => b.enabled !== false).map(b => [b.id, b.label])], v => v && termDiagnostics(ctx, v, diag)))),
      diag));
    if (S.validation.length + S.holdout.length) more.append(meshCard(ctx));
    more.append(sampleCard(ctx));
  }
  show(tab);
}

function uid(list, base) { let i = list.length + 1; while (list.some(b => b.id === `${base}${i}`)) i++; return `${base}${i}`; }

function blockEditor(ctx, b, i, redraw) {
  const S = ctx.project.search;
  const countEl = h("span", { class: "badge" }, S.last?.blockCounts?.[b.id] !== undefined ? fmt(S.last.blockCounts[b.id]) : "–");
  return h("div", { class: `block ${b.role || "include"} ${b.enabled === false ? "off" : ""}` },
    row(input(b.label, v => { b.label = v; ctx.save(); }, { style: { fontWeight: 600, flex: 1 } }), countEl),
    row(select(b.role || "include", [["include", "include (AND)"], ["exclude", "exclude (NOT)"]], v => { b.role = v; ctx.save(); redraw(); }),
      h("label", { class: "check" }, h("input", { type: "checkbox", checked: b.enabled !== false, onchange: e => { b.enabled = e.target.checked; ctx.save(); redraw(); } }), "on"),
      h("span", { class: "muted small" }, `${blockTerms(b).length} terms`),
      h("span", { class: "spacer" }),
      btn("✕", () => { if (confirm(`Remove block '${b.label}'?`)) { S.blocks.splice(i, 1); ctx.save(); redraw(); } }, "ghost sm danger")),
    h("div", { class: "terms" }, textarea(b.terms.join("\n"), v => { b.terms = v.split("\n"); ctx.save(); }, { spellcheck: false })),
    b.note && h("p", { class: "muted small" }, b.note));
}

// ------------------------------------------------------------------ test run
function drawTest(el, ctx) {
  const S = ctx.project.search;
  clear(el);
  const q = pmQuery(S.blocks);
  const prog = progress();
  el.append(row(btn("Run test", async e => {
    e.target.disabled = true;
    try { await runTest(ctx, prog); drawTest(el, ctx); }
    catch (err) { toast(`PubMed: ${err.message}`, "err"); e.target.disabled = false; }
  }, "primary"),
  btn("Save as version", () => saveVersion(ctx)),
  btn("Copy PubMed string", () => copy(q)),
  q.length < 7000 && h("a", { class: "btn", target: "_blank", rel: "noopener", href: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(q)}` }, "Open in PubMed ↗"),
  h("span", { class: "muted small" }, `${q.length.toLocaleString()} characters`)), prog.el);

  const L = S.last;
  if (!L) { el.append(help("Not tested yet. A test runs about 5 + number of blocks PubMed queries.")); return; }
  const stale = L.query !== q;
  el.append(h("div", { class: "stats" },
    stat(fmt(L.count), "records"),
    stat(`${L.validation.found.length}/${L.validation.total}`, "validation found"),
    L.holdout && stat(`${L.holdout.found.length}/${L.holdout.total}`, "hold-out found"),
    stat(L.date, stale ? "tested · string changed since" : "tested")));
  if (stale) el.append(h("p", { class: "badge warn" }, "The blocks changed after this test: run it again."));
  const missed = [...L.validation.missed.map(x => ({ ...x, set: "validation" })), ...(L.holdout?.missed || []).map(x => ({ ...x, set: "hold-out" }))];
  if (missed.length) {
    el.append(h("h4", {}, "Missed articles and why"),
      table([
        { label: "Set", render: r => badge(r.set, r.set === "validation" ? "err" : "warn") },
        { label: "PMID", render: r => h("a", { href: `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`, target: "_blank" }, r.pmid) },
        { label: "Title", cls: "title", render: r => r.title || "" },
        { label: "Fails block", render: r => r.fails.length ? r.fails.join(", ") : "–" },
        { label: "Removed by", render: r => r.removedBy?.length ? r.removedBy.join(", ") : "–" },
        { label: "In PubMed", render: r => (r.inPubmed === false ? badge("not indexed", "warn") : "yes") },
      ], missed),
      row(btn("Ask the assistant for terms that recover these", () => suggestTerms(ctx), "primary")));
  } else {
    el.append(h("p", { class: "hit" }, "✓ All validation and hold-out articles are found."), row(btn("Ask the assistant how to cut noise", () => suggestTerms(ctx))));
  }
}

const stat = (v, l) => h("div", { class: "stat" }, h("b", {}, v), h("span", {}, l));

async function runTest(ctx, prog) {
  const S = ctx.project.search;
  const blocks = S.blocks.filter(b => b.enabled !== false && blockTerms(b).length);
  const q = pmQuery(S.blocks);
  if (!q) throw new Error("no terms yet");
  const val = S.validation.map(v => v.pmid), ho = S.holdout.map(v => v.pmid);
  const steps = 1 + blocks.length + 2 + (val.length + ho.length ? 2 : 0);
  let done = 0; const tick = m => prog.set(++done, steps, m);
  const { count } = await pmCount(q); tick("total");
  const blockCounts = {};
  for (const b of blocks) { blockCounts[b.id] = (await pmCount(pmBlock(b))).count; tick(b.label); }
  const all = [...val, ...ho];
  const found = await pmHits(q, all); tick("recall");
  const inPubmed = all.length ? await pmHits("all[sb]", all) : new Set(); tick("indexed");
  const titles = S.validation.concat(S.holdout).reduce((o, v) => (o[v.pmid] = v.label, o), {});
  const missing = all.filter(x => !found.has(x));
  // Why is each missed article missed? Test it against each block separately.
  const why = {};
  if (missing.length) {
    for (const b of blocks) {
      const hit = await pmHits(pmBlock(b), missing);
      for (const x of missing) {
        why[x] ||= { fails: [], removedBy: [] };
        if (b.role === "exclude" ? hit.has(x) : !hit.has(x)) (b.role === "exclude" ? why[x].removedBy : why[x].fails).push(b.label);
      }
    }
  }
  tick("diagnosis");
  const pack = set => ({
    total: set.length,
    found: set.filter(x => found.has(x)),
    missed: set.filter(x => !found.has(x)).map(x => ({ pmid: x, title: titles[x], inPubmed: inPubmed.has(x), ...(why[x] || { fails: [], removedBy: [] }) })),
  });
  S.last = { date: today(), query: q, count, blockCounts, validation: pack(val), holdout: ho.length ? pack(ho) : null };
  ctx.save();
}

function saveVersion(ctx) {
  const S = ctx.project.search;
  const L = S.last, q = pmQuery(S.blocks);
  if (!L || L.query !== q) { toast("Run the test first so the version has counts", "warn"); return; }
  const name = prompt("Version name", `V${S.versions.length + 1}`);
  if (!name) return;
  S.versions.push({ name, date: L.date, count: L.count, recall: `${L.validation.found.length}/${L.validation.total}`,
    holdout: L.holdout ? `${L.holdout.found.length}/${L.holdout.total}` : "", missed: L.validation.missed.map(x => x.pmid),
    query: q, blocks: structuredClone(S.blocks), note: prompt("What changed? (optional)", "") || "" });
  ctx.save(); ctx.rerender();
}

// ------------------------------------------------------------------ validation / hold-out
// Papers you already know: find them by title, author and year, DOI or PMID (a PubMed search) instead of typing
// PMIDs. Each paper is either used while building the search (validation set) or kept aside to check it afterwards
// (hold-out set). A pasted list of PMIDs or DOIs still works, in the fold-out.
function knownCard(ctx) {
  const S = ctx.project.search;
  const all = () => [...S.validation.map(v => ["validation", v]), ...S.holdout.map(v => ["holdout", v])];
  const has = pmid => all().some(([, v]) => v.pmid === pmid);
  const add = (sum, set = "validation") => {
    if (has(sum.pmid)) return false;
    S[set].push({ pmid: sum.pmid, label: sum.title || "", title: sum.title || "", doi: sum.doi || "", year: sum.year || "", first: sum.first || "", journal: sum.journal || "" });
    return true;
  };
  const resEl = h("div", { class: "known-results" }), listEl = h("div", { class: "known-list" });
  const q = input("", () => {}, { type: "search", class: "known-q", "aria-label": "Find a paper in PubMed",
    placeholder: "Title words, author and year, DOI or PMID, e.g. Topol 2019 high-performance medicine",
    onkeydown: e => { if (e.key === "Enter") { e.preventDefault(); find(); } } });

  async function find() {
    const text = q.value.trim();
    if (!text) return;
    clear(resEl).append(h("p", { class: "muted small" }, "Searching PubMed…"));
    try {
      const doi = text.match(/10\.\d{4,9}\/\S+/)?.[0];
      const term = /^\d{5,9}$/.test(text) ? `${text}[pmid]` : doi ? `"${doi.replace(/[.,;]$/, "")}"[aid]` : text;
      const ids = await pmIds(term, 6, 0, "relevance");
      const sums = ids.length ? await pmSummaries(ids) : {};
      clear(resEl);
      if (!ids.length) { resEl.append(help("PubMed finds nothing for this. Try fewer words, the first author's surname and the year, or the DOI. Papers that are not in PubMed cannot be tested here; you can still check them in step 3 (Records).")); return; }
      resEl.append(h("ul", { class: "known-hits" }, ids.map(id => sums[id]).filter(Boolean).map(r => {
        const b = btn(has(r.pmid) ? "Added ✓" : "Add", () => { if (add(r)) { ctx.save(); drawList(); } b.textContent = "Added ✓"; b.disabled = true; }, has(r.pmid) ? "ghost" : "");
        b.disabled = has(r.pmid);
        return h("li", {}, paperLine(r), b);
      })));
    } catch (e) { clear(resEl).append(h("p", { class: "err-text" }, `PubMed: ${e.message}`)); }
  }

  function drawList() {
    clear(listEl);
    const items = all();
    document.querySelectorAll(".known-count").forEach(el => (el.textContent = `(${items.length})`));
    if (!items.length) { listEl.append(h("p", { class: "muted small" }, "No papers yet. Two to ten varied, clearly relevant papers are plenty to start with.")); return; }
    listEl.append(h("ul", { class: "known-items" }, items.map(([set, v]) => h("li", {},
      paperLine(v),
      select(set, [["validation", "Use while building"], ["holdout", "Keep aside to check"]], to => {
        S[set] = S[set].filter(x => x !== v); S[to].push(v); ctx.save(); drawList();
      }, { "aria-label": "How to use this paper" }),
      h("button", { class: "btn ghost sm", title: "Remove", "aria-label": "Remove", onclick: () => { S[set] = S[set].filter(x => x !== v); ctx.save(); drawList(); } }, "×")))),
      help(`${S.validation.length} used while building · ${S.holdout.length} kept aside. `, h("strong", {}, "Keep aside to check"),
        ": a few papers you do not look at while improving the search. If it finds them too, the search is not just tuned to the papers you used (", termHelp("overfitting", "overfitting"), ")."));
  }

  // Paste a list: PMIDs and DOIs, one per line or anywhere in a reference list.
  const ta = textarea("", () => {}, { rows: 5, class: "code", placeholder: "PMIDs or DOIs, one per line (a pasted reference list works too)" });
  const paste = h("details", { class: "known-paste" }, h("summary", {}, "Paste a list of PMIDs or DOIs instead"), ta,
    row(btn("Add all", async () => {
      const txt = ta.value;
      const dois = [...new Set((txt.match(/10\.\d{4,9}\/[^\s"<>]+/g) || []).map(d => d.replace(/[.,;)\]]+$/, "")))];
      const pmids = [...new Set(txt.replace(/10\.\d{4,9}\/[^\s"<>]+/g, " ").match(/\b\d{6,9}\b/g) || [])];
      try {
        for (const d of dois) { const id = (await pmIds(`"${d}"[aid]`, 1))[0]; if (id) pmids.push(id); }
        const sums = await pmSummaries([...new Set(pmids)]);
        const n = Object.values(sums).filter(r => add(r)).length;
        ctx.save(); ta.value = ""; drawList();
        toast(`${n} paper${n === 1 ? "" : "s"} added${dois.length + pmids.length > Object.keys(sums).length ? "; some were not found in PubMed" : ""}`);
      } catch (e) { toast(e.message, "err"); }
    })));

  drawList();
  return h("section", { class: "card known" },
    h("h3", {}, "Papers you already know"),
    help("Add relevant papers you already have, e.g. from your supervisor or a key review. Every test then shows whether the search finds them."),
    h("div", { class: "known-find" }, q, btn("Find", find, "primary")),
    resEl, listEl, paste);
}

function paperLine(r) {
  return h("div", { class: "known-paper" }, h("span", { class: "known-title" }, r.title || r.label || `PMID ${r.pmid}`),
    h("span", { class: "muted small" }, [r.first, r.journal, r.year, `PMID ${r.pmid}`].filter(Boolean).join(" · ")));
}

// ------------------------------------------------------------------ per-term diagnostics
async function termDiagnostics(ctx, blockId, el) {
  const S = ctx.project.search;
  const b = S.blocks.find(x => x.id === blockId);
  const terms = blockTerms(b);
  const val = S.validation.map(v => v.pmid);
  clear(el);
  const prog = progress();
  let stop = false;
  el.append(row(btn("Stop", () => { stop = true; }, "ghost")), prog.el, help(`${terms.length} terms × 3 queries ≈ ${Math.ceil(terms.length * 3 * 0.36)} s without an NCBI key.`));
  const rows = [];
  const tableHost = h("div");
  el.append(tableHost);
  const others = { ...Object.fromEntries([[b.id, null]]) };
  for (let i = 0; i < terms.length && !stop; i++) {
    const t = terms[i];
    const single = pmBlock({ terms: [t] });
    const rest = pmBlock(b, i);
    try {
      if (b.role === "exclude") {
        // What does this exclusion term remove from the include part, and does it remove validation articles?
        const inc = pmQuery(S.blocks.filter(x => x.role !== "exclude"));
        const hits = (await pmCount(`(${inc}) AND ${single}`)).count;
        const uniq = rest ? (await pmCount(`(${inc}) AND ${single} NOT ${rest}`)).count : hits;
        const v = await pmHits(`(${inc}) AND ${single}`, val);
        rows.push({ term: t, hits, uniq, vals: [...v], removes: true });
      } else {
        const base = pmQuery(S.blocks, { override: { [b.id]: single } });
        const hits = (await pmCount(base)).count;
        const uniq = rest ? (await pmCount(`(${base}) NOT ${rest}`)).count : hits;
        const v = await pmHits(base, val);
        rows.push({ term: t, hits, uniq, vals: [...v] });
      }
    } catch (e) { rows.push({ term: t, error: e.message, vals: [] }); }
    prog.set(i + 1, terms.length);
    // Validation articles found by exactly one term of this block depend on it.
    const counts = {};
    rows.forEach(r => r.vals.forEach(x => (counts[x] = (counts[x] || 0) + 1)));
    rows.forEach(r => (r.needed = r.vals.filter(x => counts[x] === 1)));
    clear(tableHost).append(table([
      { label: "Term", render: r => h("code", {}, r.term.length > 90 ? r.term.slice(0, 90) + "…" : r.term) },
      { label: b.role === "exclude" ? "Removes" : "Hits", cls: "num", render: r => r.error ? h("span", { class: "err-text" }, r.error) : fmt(r.hits) },
      { label: "Unique", cls: "num", title: "records that only this term contributes", render: r => fmt(r.uniq) },
      { label: b.role === "exclude" ? "Validation removed" : "Validation found", cls: "num", render: r => r.removes ? (r.vals.length ? h("span", { class: "miss" }, r.vals.length) : "0") : r.vals.length },
      { label: "Needed for", render: r => r.removes ? "" : r.needed.length ? h("span", { class: "hit" }, r.needed.join(", ")) : "" },
    ], [...rows].sort((a, c) => (c.uniq || 0) - (a.uniq || 0)), { limit: 500 }));
  }
}

// ------------------------------------------------------------------ MeSH analyser
function meshCard(ctx) {
  const S = ctx.project.search;
  const out = h("div");
  return card(termHelp("mesh", "MeSH & keywords of the validation set"),
    help("Find the topic labels and keywords used by your known papers, then compare them with your search terms."),
    row(btn("Analyse", async e => {
      e.target.disabled = true;
      try {
        const recs = await pmFetch([...S.validation, ...S.holdout].map(v => v.pmid));
        const all = S.blocks.flatMap(blockTerms).join(" ").toLowerCase();
        const tally = (key) => {
          const c = {};
          recs.forEach(r => new Set(r[key].map(x => x.trim())).forEach(x => (c[x] = (c[x] || 0) + 1)));
          return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 40).map(([term, n]) => ({ term, n, inString: all.includes(term.toLowerCase()) }));
        };
        clear(out).append(h("div", { class: "grid2" },
          h("div", {}, h("h4", {}, `MeSH headings (${recs.length} articles)`), table(meshCols, tally("mesh"))),
          h("div", {}, h("h4", {}, "Author keywords"), table(meshCols, tally("keywords")))));
      } catch (err) { toast(err.message, "err"); }
      e.target.disabled = false;
    })), out);
}
const meshCols = [
  { label: "Term", render: r => r.term },
  { label: "Articles", cls: "num", render: r => r.n },
  { label: "In string", render: r => (r.inString ? h("span", { class: "hit" }, "✓") : h("span", { class: "muted" }, "–")) },
];

// ------------------------------------------------------------------ precision sample
function sampleCard(ctx) {
  const S = ctx.project.search;
  const body = h("div");
  const draw = () => {
    clear(body);
    const sm = S.sample;
    body.append(row(field("Sample size", input(sm?.items.length || 50, () => {}, { type: "number", id: "sampleN", style: { maxWidth: "100px" } })),
      btn("Draw random sample", async e => {
        e.target.disabled = true;
        try {
          const q = pmQuery(S.blocks);
          const n = Number(document.getElementById("sampleN").value) || 50;
          const { count } = await pmCount(q);
          const ids = await pmIds(q, Math.min(count, 9999));
          const pick = [...ids].sort(() => Math.random() - 0.5).slice(0, n);
          const sums = await pmSummaries(pick);
          S.sample = { query: q, date: today(), count, biased: count > 9999, items: pick.map(id => ({ pmid: id, title: sums[id]?.title || "", year: sums[id]?.year || "", journal: sums[id]?.journal || "", human: "", model: "" })) };
          ctx.save(); draw();
        } catch (err) { toast(err.message, "err"); e.target.disabled = false; }
      }),
      sm && btn("Judge titles with the assistant", () => judgeTitles(ctx, draw))));
    if (!sm) { body.append(help("Draw random titles from the current result and judge them yes / maybe / no to estimate precision (the share of relevant records).")); return; }
    const judged = sm.items.filter(i => i.human || i.model);
    const yes = judged.filter(i => (i.human || i.model) === "yes").length, maybe = judged.filter(i => (i.human || i.model) === "maybe").length;
    const [lo] = wilson(yes, judged.length), [, hi] = wilson(yes + maybe, judged.length);
    body.append(h("div", { class: "stats" }, stat(`${judged.length}/${sm.items.length}`, "judged"), stat(yes, "yes"), stat(maybe, "maybe"),
      judged.length && stat(`${Math.round(lo * 100)}–${Math.round(hi * 100)}%`, "estimated precision (95% CI, yes … yes+maybe)"),
      judged.length && stat(`${fmt(Math.round(lo * sm.count))}–${fmt(Math.round(hi * sm.count))}`, `relevant of ${fmt(sm.count)} records`)));
    if (sm.biased) body.append(help("PubMed only returns the first 9,999 records (newest first), so this sample leans towards recent years."));
    body.append(table([
      { label: "Title", cls: "title", render: r => h("a", { href: `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`, target: "_blank" }, r.title) },
      { label: "Year", render: r => r.year },
      { label: "Model", render: r => r.model ? badge(r.model, r.model === "yes" ? "ok" : r.model === "maybe" ? "warn" : "") : "" },
      { label: "You", render: r => h("span", {}, ["yes", "maybe", "no"].map(v => btn(v, () => { r.human = r.human === v ? "" : v; ctx.save(); draw(); }, `sm ${r.human === v ? "on" : ""}`))) },
    ], sm.items, { limit: 100 }));
  };
  draw();
  return card(termHelp("precision", "Precision sample"), body);
}

function judgeTitles(ctx, redraw) {
  const p = ctx.project, sm = p.search.sample;
  const items = sm.items.map(i => ({ id: i.pmid, label: i.title.slice(0, 50) }));
  const close = modal("Judge sample titles", runPanel({
    title: "title-judge", system: SYSTEM_SEARCH, items, runName: "title-judge",
    build: its => ({ prompt: titleJudgePrompt(p, sm.items.filter(i => its.some(x => x.id === i.pmid))), schema: titleJudgeSchema, name: "titles" }),
    save: (id, json) => {
      // A single-item call returns {results:[...]}; a batch answer is split per id by the run panel.
      const list = json.results || [json];
      for (const r of list) { const it = sm.items.find(i => i.pmid === String(r.id ?? id)); if (it && r.judgement) it.model = r.judgement; }
    },
    done: () => { ctx.save(); redraw(); },
  }), { wide: true });
}

// ------------------------------------------------------------------ versions
function versionsCard(ctx) {
  const S = ctx.project.search;
  return card("Versions",
    help("Save a version after each tested change. This table is the audit trail for the methods section and for PRESS peer review."),
    table([
      { label: "Version", render: v => h("strong", {}, v.name) },
      { label: "Date", render: v => v.date },
      { label: "Records", cls: "num", render: v => fmt(v.count) },
      { label: "Validation", render: v => v.recall },
      { label: "Hold-out", render: v => v.holdout || "–" },
      { label: "Missed", render: v => (v.missed || []).join(", ") },
      { label: "Note", render: v => v.note || "" },
      { label: "", render: v => row(
        btn("Copy", e => { e.stopPropagation(); copy(v.query); }, "sm"),
        v.blocks && btn("Diff", e => { e.stopPropagation(); showDiff(v, S.blocks); }, "sm"),
        v.blocks && btn("Restore", e => { e.stopPropagation(); if (confirm(`Replace the current blocks with ${v.name}?`)) { S.blocks = structuredClone(v.blocks); ctx.save(); ctx.rerender(); } }, "sm"),
        btn("Recount", async e => { e.stopPropagation(); try { const { count } = await pmCount(v.query); toast(`${v.name}: ${fmt(count)} records today (was ${fmt(v.count)} on ${v.date})`); } catch (err) { toast(err.message, "err"); } }, "sm")) },
    ], S.versions, { empty: "No versions saved yet." }));
}

function showDiff(v, current) {
  const d = diffBlocks(v.blocks, current);
  modal(`Changes since ${v.name}`, d.length ? h("div", {}, d.map(x => h("div", { class: "block" }, h("strong", {}, x.label),
    x.added.map(t => h("div", { class: "hit mono" }, `+ ${t}`)), x.removed.map(t => h("div", { class: "miss mono" }, `− ${t}`)))))
    : h("p", {}, "No differences."), { wide: true });
}

// ------------------------------------------------------------------ translations
// Per database: the translated string, where to run it, and how to check it. Subscription databases (Ovid, Web of
// Science, EBSCO) need the user's own library login, so Sieve opens the search page and the user pastes the string;
// open databases with a public search link get the string filled in (Europe PMC, ACM DL), and Europe PMC is tested
// here directly: its hit count and which known papers it finds. The check for every database is the same: export
// the results, import them in step 4, and "Recall per database" shows which known papers each string missed.
const DBS = [
  { id: "medline", label: "Ovid MEDLINE", access: "subscription", url: "https://ovidsp.ovid.com/", how: "Log in through your library (many libraries have their own Ovid link), choose Ovid MEDLINE, open Advanced Search and paste one line at a time: the history builds up as #1, #2 …" },
  { id: "embase", label: "Embase (Ovid)", access: "subscription", url: "https://ovidsp.ovid.com/", how: "Log in through your library, choose Embase and paste one line at a time. Embase.com uses a different syntax: use the Ovid version or ask your librarian." },
  { id: "wos", label: "Web of Science", access: "subscription", url: "https://www.webofscience.com/wos/woscc/advanced-search", how: "Opens the Advanced Search of the Core Collection (log in through your library). Paste the lines one at a time; combine them in the search history with the #numbers shown." },
  { id: "psycinfo", label: "PsycInfo (EBSCO)", access: "subscription", url: "https://search.ebscohost.com/", how: "Log in through your library, choose APA PsycInfo, switch to Advanced Search and paste one line at a time; combine them under Search History." },
  { id: "cochrane", label: "Cochrane Library", access: "free to search", url: "https://www.cochranelibrary.com/advanced-search/search-manager", how: "Opens the Search Manager (searching is free; full reviews may need access). Add each line as a new row; the last line combines them." },
  { id: "acm", label: "ACM DL", access: "free to search", url: "https://dl.acm.org/search/advanced", fill: q => `https://dl.acm.org/action/doSearch?fillQuickSearch=false&target=advanced&expand=dl&AllField=${encodeURIComponent(q)}`, how: "Opens the ACM Digital Library with the whole string filled in. Check the field codes in Edit Search." },
  { id: "epmc", label: "Europe PMC", access: "open", url: "https://europepmc.org/advancesearch", fill: q => `https://europepmc.org/search?query=${encodeURIComponent(q)}`, how: "Opens Europe PMC with the string filled in, and can be tested right here (count and known papers)." },
];

function translationOf(S, id) {
  if (id === "wos") return { ...toWos(S.blocks), single: null };
  if (id === "medline" || id === "embase") return { ...toOvid(S.blocks, id), single: null };
  if (id === "cochrane") return { ...toCochrane(S.blocks), single: null };
  if (id === "epmc") {
    const q = epmcQuery(S.blocks, { sources: "" });
    const dropped = S.blocks.filter(b => b.enabled !== false && b.role === "exclude").length;
    return { text: q, single: q, warnings: [
      "Subject headings are searched as MESH:\"…\" OR TITLE_ABS:\"…\"; publication types and other PubMed-only fields have no safe equivalent and are left out.",
      ...(dropped ? [`${dropped} exclusion block${dropped === 1 ? "" : "s"} (NOT) left out: screen those records out instead.`] : []),
    ] };
  }
  return viaStrategy(S, id);
}

function translationsCard(ctx) {
  const S = ctx.project.search;
  const key = `tr-db:${ctx.project.id}`;
  const out = h("div");
  const pick = h("div", { class: "row" });
  const show = id => {
    sessionStorage.setItem(key, id);
    pick.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.db === id));
    const db = DBS.find(d => d.id === id);
    let r;
    try { r = translationOf(S, id); } catch (e) { clear(out).append(h("p", { class: "muted" }, `Could not translate: ${e.message}`)); return; }
    if (!r.text) { clear(out).append(h("p", { class: "muted" }, "Nothing to translate yet: add terms to the blocks first.")); return; }
    const single = r.single ?? null;
    const link = db.fill && single ? db.fill(single) : db.url;
    const testHost = h("div");
    const known = knownArticles(ctx.project);
    clear(out).append(
      h("ol", { class: "steps small" },
        h("li", {}, btn("Copy the string", () => copy(single || r.text), "sm"), " ", h("span", { class: "muted" }, single ? "(one string)" : "(line by line)")),
        h("li", {}, h("a", { class: "btn sm", href: link, target: "_blank", rel: "noopener" }, `Open ${db.label} ↗`), " ", badge(db.access, db.access === "subscription" ? "warn" : "ok"), " ", h("span", { class: "muted" }, db.how)),
        h("li", {}, "Run it and write down the count of every line (it goes in the search table of your report)."),
        h("li", {}, "Export all results (RIS) and import them in step 4. ", h("strong", {}, "Recall per database"), " there shows which of your ", known.length ? `${known.length} known papers` : "known papers", " this string found: that is the check of the translation.")),
      id === "epmc" ? row(btn("Test here: count and known papers", () => testEpmc(single, known, testHost), "primary sm")) : null, testHost,
      h("pre", {}, r.text),
      r.warnings?.length ? h("ul", { class: "small" }, r.warnings.map(w => h("li", { class: "muted" }, w))) : null);
  };
  DBS.forEach(d => { const b = btn(d.label, () => show(d.id), "sm"); b.dataset.db = d.id; pick.append(b); });
  const c = card("Translations for other databases",
    help("Generated from the blocks by rules that follow each platform's search help. They are not run in the subscription databases for you: run them there, record the counts, and let the known-paper check in step 4 tell you whether each string works. Field codes and subject headings differ, so adjust where the warnings say so."),
    pick, out,
    row(btn("→ as database strategy", () => {
      const st = parseStrategyText(toOvid(S.blocks, "medline").text, "From the PubMed blocks (Ovid MEDLINE)");
      (S.strategies ||= []).push({ ...st, id: `st-blocks-${Date.now().toString(36)}`, imported: today(), source: "concept blocks" });
      ctx.save(); ctx.rerender(); toast("Added under Database strategies: check it with the assistant there");
    }, "ghost sm"), h("span", { class: "muted small" }, "to edit the lines by hand, with the line-by-line translator")));
  show(sessionStorage.getItem(key) || "medline");
  return c;
}

// Europe PMC is open: run the translated string and see which known papers it finds (by PMID or DOI).
async function testEpmc(q, known, host) {
  clear(host).append(h("p", { class: "muted small" }, "Searching Europe PMC…"));
  try {
    const all = await europePmcPage(q, 1);
    const ids = known.filter(k => k.pmid || k.doi);
    let found = new Set();
    if (ids.length) {
      const idq = ids.map(k => (k.pmid ? `(EXT_ID:${k.pmid} AND SRC:MED)` : `DOI:"${k.doi}"`)).join(" OR ");
      const res = await europePmcPage(`(${q}) AND (${idq})`, ids.length + 5);
      const pm = new Set(res.results.map(x => x.pmid).filter(Boolean)), dois = new Set(res.results.map(x => String(x.doi || "").toLowerCase()).filter(Boolean));
      found = new Set(ids.filter(k => (k.pmid && pm.has(String(k.pmid))) || (k.doi && dois.has(k.doi.toLowerCase()))));
    }
    clear(host).append(
      h("p", {}, h("strong", {}, fmt(all.count)), " records in Europe PMC",
        ids.length ? [" · ", badge(`${found.size} of ${ids.length} known papers found`, found.size === ids.length ? "ok" : "warn")] : h("span", { class: "muted small" }, " · add known papers (tab 1) to check recall")),
      ids.length && found.size < ids.length ? h("ul", { class: "small" }, ids.filter(k => !found.has(k)).map(k => h("li", {}, "missed: ", k.title || k.doi || k.pmid, k.pmid ? h("span", { class: "muted" }, ` · PMID ${k.pmid}`) : ""))) : null,
      help("A missed paper may not be in Europe PMC at all, or the string misses it: search its PMID or title there to tell which."));
  } catch (e) { clear(host).append(h("p", { class: "muted small" }, `Europe PMC did not answer (${e.message}); try again later.`)); }
}

// PsycInfo and ACM go through the line-strategy translator: blocks → Ovid MEDLINE lines → target.
function viaStrategy(S, target) {
  const st = parseStrategyText(toOvid(S.blocks, "medline").text, "blocks");
  const r = translateStrategy(st, target, { headings: S.headingMap });
  return { text: `${formatTranslation(r)}\n\nAs one string:\n${r.single}`, warnings: r.warnings };
}

// ------------------------------------------------------------------ assistant tasks
function suggestTerms(ctx) {
  const p = ctx.project, S = p.search, L = S.last;
  let close;
  const run = async () => {
    const missed = [...(L?.validation.missed || []), ...(L?.holdout?.missed || [])];
    const recs = missed.length ? await pmFetch(missed.map(x => x.pmid)) : [];
    const info = missed.map(x => ({ ...x, ...(recs.find(r => r.pmid === x.pmid) || {}) }));
    const stats = L ? `${fmt(L.count)} records; validation ${L.validation.found.length}/${L.validation.total}` : "";
    close = modal("Term suggestions", runPanel({
      title: "search-suggest", system: SYSTEM_SEARCH, batchable: false, runName: "search-assistant",
      items: [{ id: "suggest", label: "search string" }],
      build: () => ({ prompt: suggestTermsPrompt(p, S.blocks, info, stats), schema: suggestSchema, name: "suggestions" }),
      save: (_, json) => { if (json._error) return toast(json._error, "err"); close(); showSuggestions(ctx, json); },
      done: () => {},
    }), { wide: true });
  };
  run().catch(e => toast(e.message, "err"));
}

function showSuggestions(ctx, json) {
  const S = ctx.project.search;
  const body = h("div", {}, json.notes && help(json.notes),
    table([
      { label: "", render: s => badge(s.action, s.action === "add" ? "ok" : "err") },
      { label: "Term", render: s => h("code", {}, s.term) },
      { label: "Block", render: s => s.block },
      { label: "Why", render: s => s.reason },
      { label: "", render: s => btn("Apply", e => {
        const b = S.blocks.find(x => x.label.toLowerCase() === String(s.block).toLowerCase()) || S.blocks.find(x => String(s.block).toLowerCase().includes(x.label.toLowerCase()));
        if (!b) return toast(`No block named '${s.block}'`, "err");
        if (s.action === "add") b.terms.push(s.term); else b.terms = b.terms.map(t => (t.trim() === s.term.trim() ? `# ${t}` : t));
        e.target.disabled = true; e.target.textContent = "applied"; ctx.save();
      }, "sm") },
    ], json.suggestions || []),
    help("Applied changes are not tested yet: close this window and press Run test."),
    row(btn("Close & re-render", () => { close(); ctx.rerender(); }, "primary")));
  const close = modal("Suggested changes", body, { wide: true });
}

function draftBlocks(ctx) {
  const p = ctx.project;
  if (!p.protocol.question) return toast("Write the review question in step 1 first", "warn");
  let close;
  close = modal("Draft concept blocks from the protocol", runPanel({
    title: "search-draft", system: SYSTEM_SEARCH, batchable: false, runName: "search-assistant",
    items: [{ id: "blocks", label: "protocol" }],
    build: () => ({ prompt: searchFromProtocolPrompt(p), schema: searchBlocksSchema, name: "blocks" }),
    save: (_, json) => {
      if (json._error) return toast(json._error, "err");
      const blocks = (json.blocks || []).map((b, i) => ({ id: `${slug(b.label).slice(0, 12)}${i}`, label: b.label, role: b.role, terms: b.terms }));
      if (!blocks.length) return toast("No blocks in the answer", "err");
      if (p.search.blocks.length && !confirm(`Replace the ${p.search.blocks.length} current blocks? (Cancel = append)`)) p.search.blocks.push(...blocks);
      else p.search.blocks = blocks;
      ctx.save(); close(); ctx.rerender();
      toast("Blocks drafted: test them in PubMed and refine");
    },
    done: () => {},
  }), { wide: true });
}
