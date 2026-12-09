// Integrations & formats: per step, what goes in, what comes out, which programs read it and which method or
// reporting standard it follows. One table; every format listed here is one Sieve really reads or writes.
import { h } from "../util.js";

const chip = t => h("span", { class: "fmt" }, t);
const chips = list => h("span", { class: "fmt-list" }, list.map(chip));

// [step, link, in, out, works with, standard]
export const ROWS = [
  ["Protocol", "#/guide/protocol", ["Word", "PDF", "text", "Markdown"], ["project file (JSON)"], ["Word"], []],
  ["Search", "#/guide/search", ["PubMed query", "Ovid strategy (text)"], ["database syntax (.md)", "search log (CSV)", "search appendix (.txt)"],
    ["MEDLINE (Ovid)", "Embase", "Web of Science", "PsycInfo", "Cochrane CENTRAL", "ACM"], ["PRISMA-S"]],
  ["Records", "#/guide/records", ["RIS", "MEDLINE .nbib", "CSV", "Excel", "PMID list", "WHO ICTRP XML/CSV"], ["CSV"],
    ["EndNote", "Zotero", "Ovid", "Embase", "Web of Science", "Scopus", "CINAHL", "PubMed"], []],
  ["Remove duplicates", "#/tools/dedup", ["RIS", ".nbib", "CSV", "Excel"], ["RIS", "removal log (CSV)"], ["EndNote", "ASReview", "Rayyan", "Covidence"], ["Bramer et al. 2016"]],
  ["Set reviews aside", "#/tools/types", ["RIS", "CSV"], ["RIS (to screen / reviews / set aside)", "CSV with reasons"], ["EndNote", "ASReview"], ["PRISMA 2020 counts"]],
  ["Screening", "#/tools/screen", ["RIS", "CSV (with ASReview labels)"], ["decisions (CSV)", "RIS of relevant", "ASReview CSV", "Excel"], ["ASReview LAB", "Rayyan", "Covidence", "Excel"], ["SAFE stopping", "ASReview models"]],
  ["Citation search", "#/tools/citations", ["RIS", "CSV", "DOIs / PMIDs"], ["RIS of new records", "CSV with status"], ["OpenAlex", "Europe PMC", "EndNote"], ["as Citationchaser"]],
  ["Full texts", "#/tools/fulltexts", ["RIS", "CSV", "DOIs / PMIDs", "link with ?ids=", "PDFs / a folder"], ["PDFs named by DOI", "texts (UTF-8)", "manifest.csv", "zip", "RIS of missing"],
    ["Zotero", "EndNote", "NVivo / ATLAS.ti", "interlibrary loan"], ["Unpaywall (open access first)"]],
  ["Second reviewer", "#/guide/screening", ["decisions (JSON)"], ["copy for a reviewer (JSON)", "agreement"], ["Sieve to Sieve"], ["Cohen's kappa"]],
  ["Extraction", "#/guide/extraction", ["Excel form (.xlsx)"], ["Excel (form layout)"], ["Excel", "R", "Stata", "SPSS"], []],
  ["Risk of bias", "#/guide/extraction", [], ["table (CSV)"], ["Excel"], ["RoB 2", "ROBINS-I", "QUADAS-2/3", "PROBAST+AI", "JBI"]],
  ["Certainty", "#/guide/extraction", [], ["summary of findings (Markdown)"], ["Word"], ["GRADE"]],
  ["Report", "#/guide/report", [], ["PRISMA flow (SVG)", "checklist (.md)", "manuscript (.md / Word)"], ["Word"], ["PRISMA 2020", "PRISMA-S", "PRISMA-ScR"]],
  ["Whole project", "#/", ["project file (JSON)"], ["project file (JSON)", "with full texts (optional)"], ["another browser", "a colleague"], []],
];

export function render(m) {
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Works with what you already use"), h("h1", {}, "Integrations & formats")));
  m.append(h("p", { class: "lead" }, "Every step takes a standard file in and gives one out, so you can use Sieve for one step and your own tools for the rest."));
  m.append(h("div", { class: "fmt-table-wrap" }, h("table", { class: "fmt-table" },
    h("thead", {}, h("tr", {}, ["Step", "In", "Out", "Works with", "Method / standard"].map(t => h("th", {}, t)))),
    h("tbody", {}, ROWS.map(([step, href, inn, out, apps, std]) => h("tr", {},
      h("th", { scope: "row" }, h("a", { href }, step)),
      h("td", {}, inn.length ? chips(inn) : h("span", { class: "muted" }, "made in Sieve")),
      h("td", {}, chips(out)),
      h("td", { class: "small" }, apps.join(" · ")),
      h("td", {}, std.length ? std.map(s => h("span", { class: "badge info" }, s)) : h("span", { class: "muted" }, "–"))))))));
  m.append(h("p", { class: "muted small" }, "Everything stays in this browser until you download it. Full texts and PDFs are never part of a project file unless you choose so (they are often copyrighted)."));
}

// The rows of this table that belong to a step of a project (for the ⓘ box on each step).
const STEP_ROWS = { protocol: ["Protocol"], search: ["Search"], records: ["Records", "Remove duplicates"], verify: ["Records"], fulltext: ["Full texts"],
  screening: ["Screening", "Second reviewer"], extraction: ["Extraction", "Risk of bias", "Certainty"], report: ["Report"] };
export const formatsFor = id => ROWS.filter(r => (STEP_ROWS[id] || []).includes(r[0]));
