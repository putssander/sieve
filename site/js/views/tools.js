// Standalone tools: each one works on its own (a file in, a file out) and needs no Sieve project. Together they
// make a librarian-style pipeline: remove duplicates → set reviews aside → prioritised screening → citation search
// of the included papers and reviews → screen what that finds. Each page explains itself step by step.

import { h, clear, toast, pickFile, parseCsv, normDoi, cleanText, XLSX } from "../util.js";
import { card, btn, help, row, projectBar } from "../ui.js";
import { parseExport, toRis } from "../bibparse.js";
import { guessSource } from "../dedup.js";
import { loadTool, saveTool, deleteTool } from "../store.js";
import { stageIcon } from "../icons.js";
import * as dedupTool from "./tool-dedup.js";
import * as typesTool from "./tool-types.js";
import * as screenTool from "./tool-screen.js";
import * as citeTool from "./tool-citations.js";
import * as fulltextTool from "./tool-fulltexts.js";

export const TOOLS = [
  { id: "dedup", n: 1, icon: "records", label: "Remove duplicates", sub: "Bramer method, across databases", view: dedupTool,
    when: "You searched several databases (PubMed, Embase, Web of Science, CINAHL…) and have one export per database, or one EndNote export of everything.",
    get: "One file without duplicates (RIS) for EndNote, ASReview or the next tool, and a log of every removed duplicate with its reason." },
  { id: "types", n: 2, icon: "verify", label: "Set reviews aside", sub: "and errata, registrations, preprints", view: typesTool,
    when: "Your protocol screens reviews separately (to use them for snowballing), or removes errata and trial registrations before screening.",
    get: "Three files: records to screen, reviews (for one reviewer and for citation searching), and records set aside, with the counts for PRISMA." },
  { id: "screen", n: 3, icon: "screening", label: "Prioritised screening", sub: "active learning with SAFE stopping", view: screenTool,
    when: "You screen titles and abstracts and want the most likely relevant records first, with a defensible point to stop (as ASReview).",
    get: "Your decisions (CSV, and RIS of the relevant records), the stopping checks reached, and a file to compare with a second reviewer." },
  { id: "citations", n: 4, icon: "search", label: "Citation search", sub: "backward & forward (snowballing)", view: citeTool,
    when: "You have the included papers and relevant reviews and want their references and the papers citing them (as Citationchaser).",
    get: "The new records (RIS) not yet in your search results, ready to screen in tool 3, and the numbers for PRISMA." },
  { id: "fulltexts", n: 5, icon: "fulltext", label: "Full texts, together", sub: "the extension and you, paper by paper", view: fulltextTool, method: "fulltext",
    when: "You have the papers to read in full and many are behind a login or a \"confirm you are human\" check that no program may pass for you.",
    get: "The PDFs and their texts named after the DOI, a manifest of where each came from, and a RIS of the papers still missing (for interlibrary loan)." },
];

export async function render(m, ctx, id) {
  const tool = TOOLS.find(t => t.id === id);
  if (!tool) return renderHub(m);
  const bar = h("div", { class: "project-bar-slot" }, projectBar(null));   // a tool that writes into a project says which
  m.append(bar);
  m.append(h("header", { class: "page-head" },
    h("div", { class: "page-tools" }, h("a", { class: "btn ghost sm", href: "#/tools" }, "All tools"), h("a", { class: "btn ghost sm", href: `#/methods/${tool.method || "screening"}` }, "Method")),
    h("div", { class: "kicker" }, `Tool ${tool.n} of ${TOOLS.length} · works on its own`),
    h("h1", { class: "stage-heading" }, stageIcon(tool.icon), tool.label)));
  await tool.view.render(m, ctx, { ...helpers(tool), setProject: (p, note) => bar.replaceChildren(projectBar(p, note)) });
  const next = TOOLS[TOOLS.indexOf(tool) + 1];
  m.append(h("div", { class: "next" }, h("a", { class: "btn ghost", href: "#/tools" }, "← All tools"), next && h("a", { class: "btn", href: `#/tools/${next.id}` }, `Next tool: ${next.label} →`)));
}

function renderHub(m) {
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Standalone tools · no project needed"), h("h1", {}, "Review tools")));
  m.append(h("p", { class: "lead" }, "Five tools for the steps between the database search and the full texts of the included studies. ",
    "Each works on its own: bring a file, follow the numbered steps on the page, take a file away. ",
    "Use one, or all four in this order. Everything runs in this browser; your records are not uploaded."));
  m.append(h("div", { class: "tool-hub" }, TOOLS.map(t => h("a", { class: "tool-card", href: `#/tools/${t.id}` },
    h("div", { class: "tool-card-head" }, h("span", { class: "tool-num" }, t.n), stageIcon(t.icon), h("div", {}, h("b", {}, t.label), h("small", {}, t.sub))),
    h("p", {}, h("strong", {}, "Use it when: "), t.when),
    h("p", {}, h("strong", {}, "You get: "), t.get)))));
  m.append(card("A typical route (as in a SAFE-based protocol)",
    h("ol", { class: "tool-route" },
      h("li", {}, h("a", { href: "#/tools/dedup" }, "Remove duplicates"), " across all database exports (Bramer et al. 2016)."),
      h("li", {}, h("a", { href: "#/tools/types" }, "Set reviews aside"), ": one reviewer screens them; the relevant ones become seeds for the citation search."),
      h("li", {}, h("a", { href: "#/tools/screen" }, "Prioritised screening"), " of the rest by two reviewers independently: a light model until the SAFE stopping checks pass, then a second model."),
      h("li", {}, h("a", { href: "#/tools/citations" }, "Citation search"), " of the included papers and relevant reviews; screen the new records with tool 3."),
      h("li", {}, h("a", { href: "#/tools/fulltexts" }, "Full texts, together"), ": the extension collects the PDFs; you only log in or pass a check when a site asks.")),
    help("Every tool says which method it follows and what to write in your methods section. ",
      "Inside a Sieve project the same functions are part of steps 3 and 6.")));
}

// ------------------------------------------------------------------ shared helpers for the tool pages
function helpers(tool) {
  const key = tool.id;
  return {
    load: async () => (await loadTool(key)) || null,
    save: s => saveTool(key, s),
    reset: () => deleteTool(key),
    // Hands records to another tool (replaces that tool's input, after asking when it has work in it).
    async sendTo(target, records, from) {
      const cur = await loadTool(target);
      if (cur?.records?.length && !confirm(`The ${TOOLS.find(t => t.id === target).label} tool already holds ${cur.records.length} records. Replace them with these ${records.length}?`)) return;
      await saveTool(target, { records: records.map(stripState), files: [{ name: `from ${from}`, source: "", n: records.length }] });
      location.hash = `#/tools/${target}`;
    },
  };
}
const stripState = ({ duplicate_of, dup_rule, dup_manual, _filled, ...r }) => r;

// A numbered step on a tool page.
export function step(n, title, ...body) {
  return h("section", { class: "card tool-step" }, h("div", { class: "tool-step-head" }, h("span", { class: "tool-num" }, n), h("h3", {}, title)), ...body);
}
export const howTo = (...items) => h("ol", { class: "tool-howto" }, items.map(i => h("li", {}, i)));

// Reads RIS / MEDLINE (.nbib) / CSV / Excel files into records. CSV columns: title, abstract, authors, year,
// journal, doi, pmid, and optionally a label (label, included, label_included, asreview_label: 1/0).
export async function readRecordFiles(files, { askSource = false } = {}) {
  const out = [], info = [];
  for (const f of files) {
    let recs;
    if (/\.(csv|tsv|xlsx?)$/i.test(f.name)) {
      let rows;
      if (/\.xlsx?$/i.test(f.name)) { const X = await XLSX(); const wb = X.read(await f.arrayBuffer()); rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" }); }
      else rows = parseCsv(await f.text());
      const pick = (r, ...ks) => { for (const k of ks) { const hit = Object.keys(r).find(c => c.toLowerCase().trim() === k); if (hit && r[hit] !== "") return String(r[hit]); } return ""; };
      recs = rows.map(r => {
        // A decision made in another tool: ASReview (label / asreview_label / included), a "decision" column, or
        // Rayyan's notes column ("RAYYAN-INCLUSION: {"Name"=>"Included"}"; Maybe counts as no decision).
        const rayyan = (pick(r, "notes", "note").match(/RAYYAN-INCLUSION:\s*\{[^}]*=>\s*"(Included|Excluded|Maybe)"/i) || [])[1] || "";
        const lab = pick(r, "label", "included", "label_included", "asreview_label", "relevant", "decision") || rayyan;
        return { title: pick(r, "title", "primary_title", "ti"), abstract: pick(r, "abstract", "ab"), authors: pick(r, "authors", "author", "au"), year: pick(r, "year", "publication_year", "py"),
          journal: pick(r, "journal", "journal_name", "secondary_title", "t2"), doi: pick(r, "doi"), pmid: pick(r, "pmid"), url: pick(r, "url", "link"), volume: pick(r, "volume"), issue: pick(r, "issue"), pages: pick(r, "pages"),
          label: /^(1|true|yes|include|included|relevant)$/i.test(lab) ? 1 : /^(0|false|no|exclude|excluded|irrelevant)$/i.test(lab) ? 0 : undefined,
          ...(/RAYYAN-/.test(pick(r, "notes", "note")) && { notes: pick(r, "notes", "note") }) };
      }).filter(r => r.title || r.abstract);
    } else {
      const text = await f.text();
      recs = parseExport(text);
      // An EndNote export of several databases carries the database per record (DB); otherwise one source per file.
      const fileSource = guessSource(f.name, text);
      for (const r of recs) r.source = sourceOf(r) || fileSource;
      if (askSource && new Set(recs.map(r => r.source)).size === 1) {
        const s = prompt(`Which database is "${f.name}" from? (for the counts per database)`, fileSource);
        if (s) for (const r of recs) r.source = s;
      }
    }
    if (!recs.length) throw new Error(`${f.name}: no records found (expects RIS "TY  - … ER  -", MEDLINE "PMID- …", or a CSV with a title column)`);
    info.push({ name: f.name, n: recs.length, source: [...new Set(recs.map(r => r.source).filter(Boolean))].join(", ") });
    out.push(...recs);
  }
  return { records: out.map(r => ({ ...r, title: cleanText(r.title), abstract: cleanText(r.abstract), doi: normDoi(r.doi || "") })), files: info };
}

// The database of one record in a combined export (EndNote keeps DB/DP; Web of Science accession numbers start WOS:).
function sourceOf(r) {
  const db = String(r.database || "");
  if (/^WOS:/.test(r.accession || "")) return "Web of Science";
  if (/embase/i.test(db)) return "Embase";
  if (/cinahl|ebsco/i.test(db)) return "CINAHL";
  if (/^nlm$|pubmed|medline/i.test(db)) return "PubMed/MEDLINE";
  if (/psyc/i.test(db)) return "PsycInfo";
  if (/scopus/i.test(db)) return "Scopus";
  if (/ovid/i.test(db)) return "Ovid";
  return "";
}

// File drop zone + button.
export function dropZone(label, onFiles, { accept = ".ris,.txt,.nbib,.csv,.tsv,.xlsx", multiple = true } = {}) {
  const zone = h("div", { class: "dropzone", tabindex: "0", role: "button", "aria-label": label },
    h("strong", {}, label), h("span", { class: "muted small" }, "Drop files here, or click to choose · RIS (EndNote, Zotero, Ovid, Embase, Web of Science, Scopus, CINAHL), PubMed .nbib, CSV/Excel"));
  const choose = async () => { const f = await pickFile(accept, multiple); if (f && (!multiple || f.length)) onFiles(multiple ? f : [f]); };
  zone.onclick = choose;
  zone.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } };
  zone.ondragover = e => { e.preventDefault(); zone.classList.add("over"); };
  zone.ondragleave = () => zone.classList.remove("over");
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove("over"); onFiles([...e.dataTransfer.files]); };
  return zone;
}

export const risFile = (records, notes) => new Blob([toRis(records, { notes })], { type: "application/x-research-info-systems" });
export const recLine = r => [r.authors && String(r.authors).split(";")[0], r.year, r.journal, r.volume && `${r.volume}${r.issue ? `(${r.issue})` : ""}`, r.pages && `p. ${r.pages}`, r.source, r.doi].filter(Boolean).join(" · ");
export function startOver(tools, after) {
  return btn("Start over", async () => { if (confirm("Remove the records and decisions in this tool from this browser? Download what you need first.")) { await tools.reset(); after(); } }, "ghost sm danger");
}
export { clear, toast, row, btn, help, card };
