// Screening workbench (step 6): what a screening tool such as Rayyan offers next to the decision itself.
// - keywords that suggest inclusion (green) or exclusion (red), highlighted in titles and abstracts;
// - labels on records (your own tags, e.g. "check with supervisor", "review article");
// - search and filters (text, decision, label, keyword hits, year);
// - bulk actions on the records shown (a decision for the undecided ones, a label for all), logged as bulk;
// - order: priority (disagreements first), most likely relevant first (learns from your decisions, as ASReview and
//   Rayyan's relevance ranking do; the order only, never a decision), record ID or year;
// - export as RIS with Rayyan-style notes, so decisions, labels and reasons carry over to Rayyan, EndNote or Zotero.
// Highlights and the order help you read faster; every decision stays yours (methods-first: a keyword hit is never
// a reason on its own).
import { h, clear, toast, normDoi } from "../util.js";
import { btn, help, row, select, input } from "../ui.js";
import { features, score, rankUnlabelled, safeStatus } from "../prioritise.js";
import { knownArticles } from "../dedup.js";
import { rctSignal } from "../recordtypes.js";
import { toRis } from "../bibparse.js";

// ------------------------------------------------------------------ keywords
export const keywordsOf = p => (p.screening.keywords ||= { include: [], exclude: [] });

// One keyword: a word or phrase; a trailing * matches any ending (radiolog* → radiology, radiologist).
function kwRegex(list) {
  const parts = list.map(k => k.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
    .map(k => k.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\p{L}\\p{N}-]*").replace(/\s+/g, "\\s+"));
  return parts.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.join("|")})(?![\\p{L}\\p{N}])`, "giu") : null;
}

// Which keywords a text contains: { inc: n, exc: n }.
export function keywordHits(p, text) {
  const kw = keywordsOf(p), t = String(text || "");
  const count = re => (re ? (t.match(re) || []).length : 0);
  return { inc: count(kwRegex(kw.include)), exc: count(kwRegex(kw.exclude)) };
}

// Wraps keyword matches in an element's text nodes (works on any rendered HTML, e.g. with evidence marks).
export function markKeywords(el, p) {
  const kw = keywordsOf(p);
  const inc = kwRegex(kw.include), exc = kwRegex(kw.exclude);
  if (!inc && !exc) return el;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest("mark.kw")) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue, hits = [];
    for (const [re, cls] of [[inc, "kw-inc"], [exc, "kw-exc"]]) if (re) for (const m of text.matchAll(re)) hits.push([m.index, m.index + m[0].length, cls]);
    if (!hits.length) continue;
    hits.sort((a, b) => a[0] - b[0]);
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const [s, e, cls] of hits) {
      if (s < at) continue;
      frag.append(text.slice(at, s), h("mark", { class: `kw ${cls}`, title: cls === "kw-inc" ? "keyword suggesting inclusion" : "keyword suggesting exclusion" }, text.slice(s, e)));
      at = e;
    }
    frag.append(text.slice(at));
    node.replaceWith(frag);
  }
  return el;
}

// Plain keywords from the search blocks: field tags, quotes, MeSH qualifiers and proximity syntax removed.
function termsFromBlocks(p, role) {
  const out = new Set();
  for (const b of p.search?.blocks || []) {
    if (b.enabled === false || (b.role || "include") !== role) continue;
    for (const raw of b.terms || []) {
      const t = String(raw).trim();
      if (!t || t.startsWith("#") || /NEAR\/|\bAND\b|\bOR\b|\bNOT\b/.test(t)) continue;
      const clean = t.replace(/\[[^\]]*\]/g, "").replace(/["()]/g, "").replace(/\/\w+$/, "").trim().toLowerCase();
      if (clean.length > 2 && clean.split(/\s+/).length <= 4) out.add(clean);
    }
  }
  return [...out];
}

export function keywordsEditor(ctx, onChange) {
  const p = ctx.project, kw = keywordsOf(p);
  const box = (key, label, cls, hint) => {
    const ta = h("textarea", { rows: 3, class: `kw-list ${cls}`, placeholder: hint, oninput: () => { kw[key] = ta.value.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean); ctx.save(); onChange(); } }, kw[key].join("\n"));
    return h("label", { class: "kw-box" }, h("span", { class: `kw-label ${cls}` }, label), ta);
  };
  const fromSearch = termsFromBlocks(p, "include"), exclSearch = termsFromBlocks(p, "exclude");
  const host = h("div", { class: "grid2" },
    box("include", "Suggest inclusion (green)", "kw-inc", "one per line, e.g. radiolog*\nmachine learning"),
    box("exclude", "Suggest exclusion (red)", "kw-exc", "one per line, e.g. mice\ncase report"));
  const wrap = h("div", {}, host,
    row(fromSearch.length + exclSearch.length ? btn(`Use the terms of your search (${fromSearch.length + exclSearch.length})`, () => {
      kw.include = [...new Set([...kw.include, ...fromSearch])]; kw.exclude = [...new Set([...kw.exclude, ...exclSearch])];
      ctx.save(); const fresh = keywordsEditor(ctx, onChange); wrap.replaceWith(fresh); onChange();
    }, "ghost sm") : null,
      h("span", { class: "muted small" }, "A trailing * matches any ending. Highlights help you read; they never decide.")));
  return wrap;
}

// ------------------------------------------------------------------ labels
export const labelsOf = (p, rid) => (p.screening.labels ||= {})[rid] || [];
export const allLabels = p => [...new Set(Object.values(p.screening.labels || {}).flat())].sort((a, b) => a.localeCompare(b));
export function toggleLabel(p, rid, label, on) {
  const L = (p.screening.labels ||= {});
  const cur = new Set(L[rid] || []);
  if (on ?? !cur.has(label)) cur.add(label); else cur.delete(label);
  if (cur.size) L[rid] = [...cur]; else delete L[rid];
}

// Label chips for one record: toggle a known label, or type a new one.
export function labelEditor(ctx, rid, onChange = () => {}) {
  const p = ctx.project, host = h("div", { class: "label-editor" });
  const draw = () => {
    const mine = new Set(labelsOf(p, rid));
    const add = h("input", { class: "label-add", placeholder: "+ label (Enter)", "aria-label": "Add a label",
      onkeydown: e => { if (e.key === "Enter" && add.value.trim()) { e.preventDefault(); toggleLabel(p, rid, add.value.trim(), true); ctx.save(); draw(); onChange(); add.focus(); } } });
    clear(host).append(...allLabels(p).map(l => h("button", { type: "button", class: `label-chip ${mine.has(l) ? "on" : ""}`, "aria-pressed": String(mine.has(l)),
      onclick: () => { toggleLabel(p, rid, l); ctx.save(); draw(); onChange(); } }, l)), add);
  };
  draw();
  return host;
}
export const labelChips = (p, rid) => h("span", { class: "label-chips" }, labelsOf(p, rid).map(l => h("span", { class: "label-chip on sm" }, l)));

// ------------------------------------------------------------------ filters
const FKEY = "screen-wb";
export const getFilters = () => { try { return JSON.parse(sessionStorage.getItem(FKEY) || "{}"); } catch { return {}; } };
const setFilters = f => sessionStorage.setItem(FKEY, JSON.stringify(f));

export function applyFilters(p, rows, layer, f = getFilters()) {
  const q = (f.q || "").trim().toLowerCase();
  return rows.filter(({ r }) => {
    const d = p.screening[layer]?.[r.rid]?.decision || "";
    if (q && !`${r.title} ${r.abstract || ""} ${r.authors || ""} ${r.journal || ""} ${r.rid} ${r.doi || ""}`.toLowerCase().includes(q)) return false;
    if (f.decision === "none" && d) return false;
    if (f.decision && f.decision !== "none" && (f.decision === "Exclude" ? !d.startsWith("Exclude") : d !== f.decision)) return false;
    if (f.label === "(none)" && labelsOf(p, r.rid).length) return false;
    if (f.label && f.label !== "(none)" && !labelsOf(p, r.rid).includes(f.label)) return false;
    if (f.kw) {
      const k = keywordHits(p, `${r.title} ${r.abstract || ""}`);
      if (f.kw === "inc" && !k.inc) return false;
      if (f.kw === "exc" && !k.exc) return false;
      if (f.kw === "none" && (k.inc || k.exc)) return false;
    }
    if (f.design === "rct" && !rctSignal(r).hit) return false;
    if (f.design === "notrct" && rctSignal(r).hit) return false;
    const y = Number(r.year) || 0;
    if (f.from && (!y || y < Number(f.from))) return false;
    if (f.to && (!y || y > Number(f.to))) return false;
    return true;
  });
}
export const filtersActive = (f = getFilters()) => !!(f.q || f.decision || f.label || f.kw || f.design || f.from || f.to);
export function describeFilters(f = getFilters()) {
  return [f.q && `text "${f.q}"`, f.decision && `decision ${f.decision === "none" ? "none yet" : f.decision}`, f.label && `label ${f.label}`,
    f.kw && { inc: "inclusion keywords", exc: "exclusion keywords", none: "no keywords" }[f.kw], f.design && (f.design === "rct" ? "possible RCTs" : "not flagged as RCT"), f.from && `from ${f.from}`, f.to && `to ${f.to}`].filter(Boolean).join(", ");
}

export function filterBar(p, onChange) {
  const f = getFilters();
  const set = (k, v) => { f[k] = v; setFilters(f); onChange(); };
  const kw = keywordsOf(p), labels = allLabels(p);
  let t;
  return h("div", { class: "wb-filters" },
    input(f.q || "", v => { clearTimeout(t); t = setTimeout(() => set("q", v), 200); }, { type: "search", class: "wb-q", placeholder: "Search title, abstract, authors, journal", "aria-label": "Search the records" }),
    select(f.decision || "", [["", "any decision"], ["none", "not decided yet"], ["Include", "Include"], ["Exclude", "Exclude"], ["Unclear", "Unclear (maybe)"]], v => set("decision", v), { "aria-label": "Decision" }),
    labels.length ? select(f.label || "", [["", "any label"], ...labels.map(l => [l, l]), ["(none)", "no label"]], v => set("label", v), { "aria-label": "Label" }) : null,
    kw.include.length + kw.exclude.length ? select(f.kw || "", [["", "any keywords"], ["inc", "has inclusion keywords"], ["exc", "has exclusion keywords"], ["none", "no keywords"]], v => set("kw", v), { "aria-label": "Keywords" }) : null,
    select(f.design || "", [["", "any design"], ["rct", "possible RCTs (Cochrane filter)"], ["notrct", "not flagged as RCT"]], v => set("design", v),
      { "aria-label": "Study design", title: "Cochrane Highly Sensitive Search Strategy (PubMed, 2008): RCT publication types, randomized, placebo or randomly in title/abstract, trial in the title" }),
    input(f.from || "", v => set("from", v), { type: "number", class: "wb-year", placeholder: "from year", "aria-label": "From year" }),
    input(f.to || "", v => set("to", v), { type: "number", class: "wb-year", placeholder: "to year", "aria-label": "To year" }),
    filtersActive(f) ? btn("Clear filters", () => { setFilters({}); onChange(true); }, "ghost sm") : null);
}

// ------------------------------------------------------------------ order
export const ORDERS = [["priority", "Priority: disagreements first"], ["relevance", "Most likely relevant first"], ["id", "Record ID"], ["year", "Newest first"]];
export const getOrder = () => sessionStorage.getItem("screen-order") || "priority";
export const setOrder = v => sessionStorage.setItem("screen-order", v);

// Relevance scores from your decisions so far (TF-IDF + Naive Bayes, the ASReview 1.x default). Needs at least one
// include and one exclude at this stage; returns null otherwise. Unclear counts as not yet labelled.
export function relevanceScores(p, recs, layer) {
  const labels = new Map();
  recs.forEach((r, i) => {
    const d = p.screening[layer]?.[r.rid]?.decision;
    if (d === "Include") labels.set(i, 1); else if (d && d.startsWith("Exclude")) labels.set(i, 0);
  });
  if (![...labels.values()].includes(1) || ![...labels.values()].includes(0)) return null;
  const s = score(features(recs, "asreview1"), labels, "asreview1");
  return s && new Map(recs.map((r, i) => [r.rid, s[i]]));
}

// The undecided records of this stage, most likely relevant first (re-ranked after every decision).
export function nextByRelevance(p, recs, layer) {
  const labels = new Map();
  recs.forEach((r, i) => { const d = p.screening[layer]?.[r.rid]?.decision; if (d) labels.set(i, d === "Include" ? 1 : d.startsWith("Exclude") ? 0 : 2); });
  const train = new Map([...labels].filter(([, v]) => v !== 2));
  let scores = null;
  try { if ([...train.values()].includes(1) && [...train.values()].includes(0)) scores = score(features(recs, "asreview1"), train, "asreview1"); } catch { scores = null; }
  return rankUnlabelled(scores, labels, recs.length).map(i => recs[i]);
}

// ------------------------------------------------------------------ when to stop (SAFE)
// With "most likely relevant first", relevant records come early and the tail is mostly irrelevant, so screening can
// stop on a rule decided beforehand instead of at the last record: the SAFE procedure (Boetje & van de Schoot, Syst
// Rev 2024), as used with ASReview. The run of irrelevant records counts only decisions made one by one in this order
// (they carry a time); earlier, imported or bulk decisions count as screened but not in the run. The person decides
// whether to stop; nothing is excluded automatically.
export function screenHistory(p, recs, layer) {
  const ds = recs.map(r => p.screening[layer]?.[r.rid]).filter(d => d?.decision && d.decision !== "Unclear");
  const timed = ds.filter(d => d.at).sort((a, b) => a.at - b.at);
  return { history: timed.map(d => (d.decision === "Include" ? 1 : 0)), earlier: ds.length - timed.length };
}

export function stopStatus(p, recs, layer) {
  const cfg = { consecutive: 50, minPct: 10, ...(p.screening.safe || {}) };
  const { history, earlier } = screenHistory(p, recs, layer);
  const byPmid = new Map(recs.filter(r => r.pmid).map(r => [String(r.pmid), r])), byDoi = new Map(recs.filter(r => r.doi).map(r => [normDoi(r.doi), r]));
  const key = knownArticles(p).map(k => byPmid.get(String(k.pmid || "")) || (k.doi && byDoi.get(normDoi(k.doi)))).filter(Boolean);
  const keyFound = key.filter(r => p.screening[layer]?.[r.rid]?.decision === "Include").length;
  const st = safeStatus(history, recs.length, { consecutive: cfg.consecutive, minPct: cfg.minPct, keyPapersFound: keyFound === key.length, priorsScreened: earlier });
  const k = st.conditions.find(c => c.id === "key");
  k.text = key.length ? `all known papers in this set included (${keyFound} of ${key.length})` : "all known papers included (none listed in step 2)";
  return { ...st, cfg };
}

export function stopPanel(ctx, recs, layer) {
  const p = ctx.project, st = stopStatus(p, recs, layer);
  const num = (v, set) => h("input", { type: "number", min: 1, value: v, style: { width: "72px" }, onchange: e => { set(Math.max(1, Number(e.target.value) || v)); ctx.save(); ctx.rerender(); } });
  const left = recs.length - st.screened;
  return h("details", { class: "wb-stop", ...(st.screened ? { open: "" } : {}) },
    h("summary", {}, h("strong", {}, "When to stop"), " ", st.stop ? h("span", { class: "badge ok" }, "rule met: you may stop") : h("span", { class: "muted small" }, `· SAFE rule: ${st.run} of ${st.cfg.consecutive} irrelevant in a row, ${st.pct.toFixed(0)}% of ${st.cfg.minPct}% screened`)),
    h("ul", { class: "wb-stop-list small" }, st.conditions.map(c => h("li", { class: c.ok ? "ok" : "" }, c.ok ? "✓ " : "○ ", c.text))),
    st.stop ? help(`You may stop screening: write down the rule, the date and that ${left} records were not screened (PRISMA 2020: records screened with active learning, the rest not screened). `,
      "The SAFE procedure then checks a random sample of the rest and continues with a second model until 400 irrelevant in a row; ", h("a", { href: "#/tools/screen" }, "the prioritised screening tool"), " runs that in full.") : null,
    row(h("label", { class: "small" }, "Stop after ", num(st.cfg.consecutive, v => { (p.screening.safe ||= {}).consecutive = v; }), " irrelevant in a row"),
      h("label", { class: "small" }, "and at least ", num(st.cfg.minPct, v => { (p.screening.safe ||= {}).minPct = v; }), " % screened")),
    help("Decide the rule before you start and put it in the protocol (SAFE, Boetje & van de Schoot, Syst Rev 2024: 50 in a row and 10% in phase 1). Only records you decide one by one in this order count in the run; Unclear does not count."));
}

// ------------------------------------------------------------------ bulk actions
export function bulkBar(ctx, shownRows, layer, stage, after) {
  const p = ctx.project;
  if (!filtersActive()) return h("p", { class: "muted small wb-bulk-hint" }, "Bulk actions: filter first (e.g. a search or a keyword), then act on the records shown.");
  const undecided = shownRows.filter(({ r }) => !p.screening[layer]?.[r.rid]?.decision);
  let decision = "", label = "";
  return h("div", { class: "wb-bulk" },
    h("strong", {}, `${shownRows.length} shown:`),
    select("", [["", "decide the undecided as…"], ["Include", "Include"], ["Exclude", "Exclude"], ["Unclear", "Unclear (maybe)"]], v => { decision = v; }, { "aria-label": "Bulk decision" }),
    btn(`Apply to ${undecided.length} undecided`, () => {
      if (!decision || !undecided.length) return toast(decision ? "Every record shown already has your decision." : "Choose a decision first.", "warn");
      if (stage === "ft" && decision === "Exclude") return toast("Full-text exclusions need a reason per record: decide them one by one.", "warn");
      const why = describeFilters();
      if (!confirm(`${decision} ${undecided.length} records (filter: ${why})? This is logged as a bulk decision. Records you already decided are not changed.`)) return;
      const date = new Date().toISOString().slice(0, 10);
      for (const { r } of undecided) p.screening[layer][r.rid] = { decision, reason: `bulk: ${why}`, by: "you", bulk: why, date, stage };
      ctx.save(); toast(`${undecided.length} records: ${decision} (bulk, logged)`); after();
    }, "sm"),
    h("span", { class: "wb-sep" }),
    input("", v => { label = v.trim(); }, { class: "wb-label", placeholder: "label", list: "wb-labels", "aria-label": "Label for the records shown" }),
    h("datalist", { id: "wb-labels" }, allLabels(p).map(l => h("option", { value: l }))),
    btn(`Label all ${shownRows.length}`, () => {
      if (!label) return toast("Type a label first.", "warn");
      shownRows.forEach(({ r }) => toggleLabel(p, r.rid, label, true));
      ctx.save(); toast(`Label "${label}" added to ${shownRows.length} records`); after();
    }, "sm"));
}

// ------------------------------------------------------------------ keyboard shortcuts in the record view
export const SHORTCUTS = [["I", "Include"], ["E", "Exclude"], ["U", "Unclear (maybe)"], ["→", "next"], ["←", "previous"], ["L", "label"]];
export function bindKeys(host, handlers) {
  const on = e => {
    if (!document.body.contains(host)) { document.removeEventListener("keydown", on); return; }
    if (/input|textarea|select/i.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (handlers[k]) { e.preventDefault(); handlers[k](); }
  };
  document.addEventListener("keydown", on);
}

// ------------------------------------------------------------------ export (RIS with Rayyan-style notes)
// Rayyan writes decisions, labels and reasons into the notes field:
//   RAYYAN-INCLUSION: {"Name"=>"Included"} | RAYYAN-LABELS: a,b | RAYYAN-EXCLUSION-REASONS: reason
// Sieve writes the same, so the file can be read back by Rayyan, by Sieve, and kept in EndNote or Zotero.
const RAYYAN = { Include: "Included", Exclude: "Excluded", Unclear: "Maybe" };
export function rayyanNote(p, rid, layer) {
  const d = p.screening[layer]?.[rid] || {};
  const dec = d.decision ? RAYYAN[d.decision] || (d.decision.startsWith("Exclude") ? "Excluded" : "Maybe") : "";
  return [dec && `RAYYAN-INCLUSION: {"Sieve"=>"${dec}"}`, labelsOf(p, rid).length && `RAYYAN-LABELS: ${labelsOf(p, rid).join(",")}`,
    dec === "Excluded" && d.reason && `RAYYAN-EXCLUSION-REASONS: ${d.reason.replace(/\|/g, "/")}`].filter(Boolean).join(" | ");
}
export function exportRis(p, recs, layer, stage) {
  const rows = recs.map(r => ({ ...r, sieve_screening: rayyanNote(p, r.rid, layer) }));
  const ris = toRis(rows, { notes: ["sieve_screening"] }).replace(/N1  - sieve_screening: /g, "N1  - ");
  const a = h("a", { href: URL.createObjectURL(new Blob([ris], { type: "application/x-research-info-systems" })), download: `${p.id}-screening-${stage}.ris` });
  document.body.append(a); a.click(); a.remove();
  toast(`${recs.length} records exported (RIS with decisions, labels and reasons)`);
}

// Rayyan's notes → { decision, labels, reasons } (used when importing decisions).
export function parseRayyanNote(note) {
  const s = String(note || "");
  const inc = (s.match(/RAYYAN-INCLUSION:\s*\{([^}]*)\}/i) || [])[1] || "";
  const votes = [...inc.matchAll(/=>\s*"(Included|Excluded|Maybe)"/gi)].map(m => m[1].toLowerCase());
  const decision = !votes.length ? null : votes.every(v => v === "included") ? "Include" : votes.every(v => v === "excluded") ? "Exclude" : votes.includes("maybe") && !votes.some(v => v !== "maybe") ? "Unclear" : null;
  const labels = ((s.match(/RAYYAN-LABELS:\s*([^|]*)/i) || [])[1] || "").split(",").map(x => x.trim()).filter(Boolean);
  const reasons = ((s.match(/RAYYAN-EXCLUSION-REASONS:\s*([^|]*)/i) || [])[1] || "").trim();
  return { decision, labels, reasons, conflict: votes.length > 1 && !decision };
}
