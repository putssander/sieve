// "How Sieve compares": every step of a review, per tool, for Sieve and the tools reviewers are most often told to
// use (Covidence and EPPI-Reviewer are what Cochrane provides; Rayyan, DistillerSR, ASReview LAB and JBI SUMARI are
// widely used). Each cell of another tool comes from that tool's own help pages, pricing page or product notes
// (SOURCES below), checked on CHECKED; "?" means the pages did not say. Then where Sieve is stronger and weaker, and
// the steps Sieve does not cover yet (GAPS in methods.js, the same list as on the methods page).
import { h } from "../util.js";
import { help } from "../ui.js";
import { GAPS } from "../methods.js";

export const CHECKED = "2026-12-08";

export const TOOLS = [
  { id: "sieve", name: "Sieve" },
  { id: "cov", name: "Covidence", url: "https://www.covidence.org" },
  { id: "ray", name: "Rayyan", url: "https://www.rayyan.ai" },
  { id: "eppi", name: "EPPI-Reviewer", url: "https://eppi.ioe.ac.uk/cms/er4/" },
  { id: "dist", name: "DistillerSR", url: "https://www.distillersr.com" },
  { id: "asr", name: "ASReview LAB", url: "https://asreview.nl" },
  { id: "jbi", name: "JBI SUMARI", url: "https://sumari.jbi.global" },
];

// [mark, note]; mark: y = yes, p = partly, n = no, ? = not documented in the pages checked.
const Y = n => ["y", n || ""], P = n => ["p", n || ""], N = n => ["n", n || ""], U = n => ["?", n || ""];

export const STEPS = [
  { stage: "Plan", id: "protocol", step: "Protocol: question, criteria, review type", tests: ["review-plan\\.test", "e2e.*protocol:", "plan prompt names the framework", "applyScanPlan"], std: "PRISMA-P · Handbook ch. 2–3",
    c: { sieve: Y("from the review type, with its protocol standard"), cov: N("written in RevMan"), ray: U(), eppi: U(), dist: U(), asr: N(), jbi: Y("protocol builder") } },
  { stage: "Search", id: "search", step: "Build and test the search string", tests: ["PubMed concept blocks", "recall per database", "search period", "e2e.*search: tabs", "e2e.*proposed block applied", "Europe PMC gets hyphenated"], std: "Handbook ch. 4 · PRESS",
    c: { sieve: Y("concept blocks tested in PubMed: counts, known-paper recall, term diagnostics, versions"), cov: N("import only"), ray: P("ResearchPilot, institutional plans"),
      eppi: P("searches OpenAlex"), dist: P("LitConnect imports from databases"), asr: N(), jbi: U() } },
  { stage: "Search", id: "translate", step: "Translate for other databases", tests: ["strategy\\.test", "Cochrane Library", "ClinicalTrials\\.gov query", "WHO ICTRP: portal", "translation prompt", "e2e.*tab (MEDLINE|Embase|WoS|PsycInfo|ACM)", "e2e.*other databases tab"], std: "Handbook ch. 4 · PRISMA-S",
    c: { sieve: Y("Ovid MEDLINE, Embase, WoS, PsycInfo, Cochrane, ACM, Europe PMC (tested live)"), cov: N(), ray: U(), eppi: U(), dist: U(), asr: N(), jbi: U() } },
  { stage: "Records", id: "import", step: "Import records", tests: ["RIS export reads back", "exports: RIS keeps", "WHO ICTRP: (the XML|CSV)", "database guessed", "OpenAlex works become records", "reads paragraphs and tables", "Rayyan notes", "e2e.*real records from two sources"], std: "",
    c: { sieve: Y("RIS, .nbib, CSV, Excel, PMID lists, ICTRP"), cov: Y("RIS, CSV, PubMed XML"), ray: Y("RIS, ENW, BIB, CSV, NBIB, XML, CIW"), eppi: Y("RIS, PubMed"), dist: Y(), asr: Y("CSV, RIS, XLSX"), jbi: Y("RIS, EndNote XML") } },
  { stage: "Records", id: "dedup", step: "Remove duplicates", tests: ["dedup\\.test", "dedup:", "dedup across databases", "near duplicates", "trial registrations with different numbers", "e2e.*records: (near-duplicate|Bramer)"], std: "Bramer et al. 2016",
    c: { sieve: Y("Bramer's field combinations; uncertain pairs shown to you"), cov: Y("automatic, manual override"), ray: Y("auto-resolve on paid plans"), eppi: Y("fuzzy matching"), dist: Y(), asr: P("exact duplicates only"), jbi: Y("since April 2026") } },
  { stage: "Screening", id: "blind", step: "Two people screen independently (blind)", tests: ["second reviewer", "teamplan\\.test", "e2e.*blind"], std: "MECIR C39",
    c: { sieve: Y("blind copies or Excel sheets; team plans divide the records"), cov: Y(), ray: Y("blind mode"), eppi: Y(), dist: Y(), asr: P("one screener per project"), jbi: P("blinding not documented") } },
  { stage: "Screening", id: "kappa", step: "Conflicts and agreement (κ)", tests: ["Cohen's kappa", "κ", "status, κ per pair"], std: "",
    c: { sieve: Y("κ per pair; consensus recorded"), cov: P("κ only from exported data"), ray: P("conflict filter; κ not documented"), eppi: P("reconcile; κ not documented"), dist: Y("Kappa report"), asr: N(), jbi: P("κ not documented") } },
  { stage: "Screening", id: "ml", step: "Machine-learning order (active learning)", tests: ["prioritise\\.test.*(TF-IDF|Naive Bayes|bigrams|SVM|balance|simulation|ELAS)", "most likely relevant first"], std: "van de Schoot 2021",
    c: { sieve: Y("ASReview's models (1.x, ELAS u4/u5, h3–h5, l3); step 6 re-ranks after every decision"), cov: Y("“most relevant” sort"), ray: Y("relevance predictions"), eppi: Y("priority screening"), dist: Y("AI Re-Rank"), asr: Y("active learning"), jbi: N() } },
  { stage: "Screening", id: "rct", step: "Mark possible RCTs", tests: ["possible RCT"], std: "Cochrane HSSS (2008)",
    c: { sieve: Y("filter with the Cochrane search filter; a published rule"), cov: Y("RCT classifier"), ray: U(), eppi: U(), dist: U(), asr: N(), jbi: N() } },
  { stage: "Screening", id: "stop", step: "Stopping rule", tests: ["SAFE"], std: "SAFE (Boetje 2024)",
    c: { sieve: Y("SAFE checks in step 6; both phases in Review tools → 3"), cov: U(), ray: U(), eppi: P("progress graph and guidance"), dist: U(), asr: P("irrelevant-in-a-row threshold"), jbi: N() } },
  { stage: "Screening", id: "llm", step: "Generative AI (LLM) help", tests: ["page prompt", "page answers become reviewable", "example answer was made with exactly the prompt", "evidence quotes are found", "example runs are in the project", "copy-paste route", "every recorded quote", "no human decision, check, judgement"], std: "RAISE",
    c: { sieve: Y("per criterion, with a quote checked in the text; you decide every record"), cov: Y("highlight and extraction suggestions; you verify"), ray: Y("ResearchPilot suggestions; by plan"),
      eppi: Y("“robot coding”; check the output"), dist: Y("also a fully automated option"), asr: N(), jbi: N() } },
  { stage: "Full text", id: "fulltext", step: "Find open-access full texts", tests: ["fulltext-e2e\\.mjs", "JATS full text", "preprints are recognised", "full texts fit the prompt budget", "Unpaywall answers"], std: "",
    c: { sieve: Y("PMC, Europe PMC and Unpaywall, for all included records at once"), cov: Y("open-access upload (Unpaywall)"), ray: N("you upload PDFs"), eppi: P("via Zotero"), dist: Y("DOI, Unpaywall, PMC"), asr: N(), jbi: U() } },
  { stage: "Full text", id: "extension", step: "Collect subscription PDFs with your own access", tests: ["extension\\.test", "extension-e2e\\.mjs", "the PDF link on an article page", "library access link", "downloaded PDFs are matched", "manifest works in Chrome and Firefox"], std: "",
    link: ["Sieve browser extension", "#/extension"],
    c: { sieve: Y("browser extension: your library link, campus or VPN; one paper at a time, stops for log-ins and checks; PDFs matched to the records by content"),
      cov: P("bulk import via a reference manager"), ray: P("matches PDFs you upload"), eppi: P("via Zotero"), dist: P("RightFind on higher tiers"), asr: N(), jbi: U() } },
  { stage: "Full text", id: "ftreasons", step: "Full-text screening with reasons", tests: ["criteriaFlow", "full-text screening goes into", "e2e.*inclusion/exclusion"], std: "PRISMA 2020 item 16",
    c: { sieve: Y("reason required, per criterion"), cov: Y(), ray: Y(), eppi: Y(), dist: Y(), asr: N("title/abstract only"), jbi: Y() } },
  { stage: "Extraction", id: "form", step: "Own extraction form", tests: ["extraction runs are checked", "bibliographic fields come from the record", "e2e.*example extraction"], std: "MECIR C43",
    c: { sieve: Y("your Excel sheet becomes the form; AI proposes each value with a quote"), cov: Y(), ray: Y(), eppi: Y("coding tools"), dist: Y(), asr: P("tags only"), jbi: Y() } },
  { stage: "Extraction", id: "dualext", step: "Two people extract, then consensus", tests: ["second reviewer: blind copy, decisions file", "extraction runs are checked: completeness, verified quotes, core-only, agreement"], std: "MECIR C45–C46",
    c: { sieve: Y("compared field by field"), cov: Y(), ray: Y(), eppi: Y(), dist: Y(), asr: N(), jbi: P("for appraisal; extraction not documented") } },
  { stage: "Appraisal", id: "rob", step: "Risk of bias with a validated tool", tests: ["risk of bias", "QUADAS-3", "ROBINS-I", "PROBAST", "RoB 1", "Newcastle-Ottawa"], std: "MECIR C52–C53",
    c: { sieve: Y("RoB 2, RoB 1, ROBINS-I (+ V2 draft), QUADAS-2/3, PROBAST+AI, NOS, JBI qualitative"), cov: P("RoB 1 template; no RoB 2"), ray: P("NOS, MMAT, ROBINS-I by plan"),
      eppi: P("build it as a coding tool"), dist: P("Cochrane RoB templates"), asr: N(), jbi: Y("JBI checklists") } },
  { stage: "Synthesis", id: "meta", step: "Meta-analysis", tests: ["meta\\.test", "e2e.*meta-analysis"], std: "Handbook ch. 10",
    c: { sieve: Y("RR, OR, RD, MD, SMD, generic; REML or DL, Hartung-Knapp, prediction interval; forest plot"), cov: N("export to RevMan"), ray: U(), eppi: Y("fixed and random effects"), dist: N("export"), asr: N(), jbi: Y("forest plots") } },
  { stage: "Synthesis", id: "swim", step: "Synthesis without meta-analysis / qualitative", tests: [], std: "Handbook ch. 12 · SWiM",
    c: { sieve: P("summary tables per field; draft summary; no thematic synthesis"), cov: U(), ray: U(), eppi: Y("thematic, framework"), dist: U(), asr: N(), jbi: Y("meta-aggregation") } },
  { stage: "Synthesis", id: "grade", step: "Certainty: GRADE / CERQual", tests: ["certainty"], std: "MECIR C74–C75",
    c: { sieve: Y("per outcome, a reason per concern, second person verifies; SoF table"), cov: N("GRADEpro"), ray: U(), eppi: U(), dist: U(), asr: N(), jbi: U() } },
  { stage: "Report", id: "prisma", step: "PRISMA flow diagram", tests: ["reporting checklists", "PRISMA", "criteriaFlow"], std: "PRISMA 2020",
    c: { sieve: Y("plus PRISMA 2020/ScR/S checklists and the search appendix"), cov: Y(), ray: Y("paid plans"), eppi: P("older EPPI-Reviewer 4 only"), dist: Y(), asr: N(), jbi: Y("since April 2026") } },
  { stage: "Report", id: "aiuse", step: "AI use statement", tests: ["disclosure", "auto mode: the manuscript", "AI use"], std: "RAISE",
    c: { sieve: Y("built from the stored runs"), cov: U(), ray: U(), eppi: U(), dist: U(), asr: N(), jbi: N() } },
];

export const PRACTICAL = [
  ["Price", { sieve: "free", cov: "$339 per review per year; free for Cochrane reviews", ray: "free (3 reviews); paid from $4.99 per seat per month",
    eppi: "£10 per user per month; free for Cochrane authors", dist: "from $19.95 per month (students); quote for companies", asr: "free, open source", jbi: "US$130 per person per year" }],
  ["Where your data is", { sieve: "in your browser; AI calls go only to the model you choose (or a local one)", cov: "vendor cloud", ray: "vendor cloud",
    eppi: "UCL servers", dist: "vendor cloud", asr: "your computer or own server", jbi: "vendor cloud" }],
  ["Working together", { sieve: "by files and copies (Excel or Sieve); no shared live project", cov: "shared online review", ray: "shared online review",
    eppi: "shared online review", dist: "shared online review", asr: "server mode with logins", jbi: "shared online review" }],
  ["Standing", { sieve: "new (2026), work in progress; a reproduction study is under way", cov: "Cochrane's main screening and extraction tool",
    ray: "widely used (Ouzzani 2016)", eppi: "Cochrane: diagnostic, prognostic, qualitative reviews", dist: "used for regulatory work (21 CFR Part 11)",
    asr: "widely used for prioritised screening (van de Schoot 2021)", jbi: "JBI's own tool" }],
];

export const DIFFERENT = {
  better: [
    "Every AI judgement comes with a quote that Sieve finds word for word in the paper, and you make every decision: there is no fully automated mode.",
    "Each step shows the official rule it follows (MECIR, Cochrane rapid review guidance, JBI) and a “Done when” list that tells you whether your project meets it.",
    "The search is built and tested here: recall on your known papers, what each term adds, versions, and translations for seven databases. The other tools start from imported records or a single search source.",
    "Free, nothing to install, and nothing uploaded: the project stays in your browser and you choose the model, from ChatGPT copy-paste to a model on your own computer.",
    "Full texts behind a paywall: the Sieve browser extension collects the PDFs with your own library access, in your own browser, one paper at a time, and waits for you at log-ins and human checks instead of getting around them. The other tools expect you to upload the PDFs or go through a reference manager.",
    "Each step works on its own with standard files (RIS, Excel, CSV), so you can use one step next to Covidence, Rayyan or ASReview.",
    "More risk-of-bias tools built in than the others list (RoB 2, ROBINS-I including the V2 draft, QUADAS-3, PROBAST+AI, Newcastle-Ottawa, JBI qualitative).",
  ],
  weaker: [
    "No subgroup analyses, funnel plots, thematic synthesis or meta-aggregation yet: EPPI-Reviewer, JBI SUMARI and RevMan Web do (some of) these.",
    "New and not yet validated in published studies; Covidence and EPPI-Reviewer are provided by Cochrane, and editors and supervisors know them.",
    "Working together goes by exchanging files, not a shared online project with logins.",
    "The project lives in one browser: download the project file to back it up or move it (clearing the browser's data removes it).",
    "No helpdesk or training: help comes from the pages themselves and the methods guide.",
  ],
};

export const COCHRANE = [
  ["Covidence", "the main screening and data extraction tool for intervention reviews; free once the review is linked to Cochrane"],
  ["EPPI-Reviewer", "for diagnostic test accuracy, prognostic and qualitative reviews; free for Cochrane authors"],
  ["RevMan Web", "writing, meta-analysis and RoB 2; free for Cochrane reviews"],
  ["GRADEpro GDT", "summary of findings tables"],
];

export const SOURCES = [
  ["Covidence", ["https://www.covidence.org/pricing", "https://support.covidence.org/help/how-does-covidence-detect-duplicates",
    "https://support.covidence.org/help/can-i-calculate-cohens-kappa-slash-inter-reviewer-reliability-within-covidence",
    "https://support.covidence.org/help/overview-of-all-automation-ai-features-available-in-covidence", "https://support.covidence.org/help/automatic-upload-of-open-access-full-texts",
    "https://support.covidence.org/help/overview-of-extraction-2", "https://support.covidence.org/help/create-and-publish-a-quality-assessment-template",
    "https://support.covidence.org/help/how-to-export-your-data-to-revman-web", "https://support.covidence.org/help/general-information-for-cochrane-authors",
    "https://support.covidence.org/help/prisma-flow-diagram"]],
  ["Rayyan", ["https://www.rayyan.ai/pricing", "https://www.rayyan.ai/data-extraction", "https://help.rayyan.ai/hc/en-us/articles/28790380408337",
    "https://help.rayyan.ai/hc/en-us/articles/4406426903825", "https://help.rayyan.ai/hc/en-us/articles/25316026225041", "https://help.rayyan.ai/hc/en-us/articles/36514418882577"]],
  ["EPPI-Reviewer", ["https://eppi.ioe.ac.uk/cms/er4/About/Features-ER4", "https://eppi.ioe.ac.uk/cms/er4/About/Fees", "https://eppi.ioe.ac.uk/cms/er/Help/OpenAlex-in-EPPI-Reviewer",
    "https://eppi.ioe.ac.uk/cms/er/Help/Automated-coding-using-LLMs", "https://eppi.ioe.ac.uk/cms/er/Help/Zotero-Integration",
    "https://eppi.ioe.ac.uk/CMS/Portals/35/Manuals/Stopping%20Criteria%20for%20Priority%20Screening.pdf", "https://eppi.ioe.ac.uk/cms/Portals/35/Manuals/PRISMA%20diagrams.pdf"]],
  ["DistillerSR", ["https://www.distillersr.com/products/distillersr-systematic-review-software", "https://info.distillersr.com/pricing/student-pricing",
    "https://www.distillersr.com/resources/blog/reviewer-calibration-are-we-on-the-same-page"]],
  ["ASReview LAB (version 3.1)", ["https://pypi.org/project/asreview/", "https://asreview.readthedocs.io/en/latest/lab/progress.html",
    "https://asreview.readthedocs.io/en/latest/server/authentication.html", "https://www.uu.nl/en/news/asreview-30-now-available"]],
  ["JBI SUMARI", ["https://jbi-global.atlassian.net/wiki/spaces/SKB/pages/3345151/Basics+of+JBI+SUMARI", "https://sumari.jbi.global/product-updates/april-2026"]],
  ["Cochrane", ["https://www.cochrane.org/learn/courses-and-resources/software", "https://revman.cochrane.org/info/pricing"]],
];

const MARK = { y: ["✓", "ok", "yes"], p: ["◐", "warn", "partly"], n: ["–", "no", "no"], "?": ["?", "unk", "not documented"] };

// Tests per feature: the rows' patterns matched against "file name" of each test in site/test-results.json
// (written by tools/test-report.mjs).
export const testsFor = (row, results) => {
  const re = (row.tests || []).map(x => new RegExp(x, "i"));
  return re.length && results ? results.tests.filter(t => re.some(r => r.test(`${t.file} ${t.name}`))) : [];
};
let resultsP = null;
export const loadResults = () => (resultsP ||= fetch("test-results.json", { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).catch(() => null));

export function render(m) {
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Choosing a tool"), h("h1", {}, "How Sieve compares"),
    h("p", { class: "lead" }, "Every step of a systematic review, and which of the most used tools supports it. "
      + "Use the table to see what you still need next to Sieve, or which step to take from Sieve into the tool you already use.")));
  m.append(h("p", { class: "cmp-legend small" }, ["y", "p", "n", "?"].map(k => h("span", {}, h("span", { class: `cmp-mark ${MARK[k][1]}` }, MARK[k][0]), ` ${MARK[k][2]} `)),
    h("span", { class: "muted" }, ` · other tools: from their own help and pricing pages, checked ${CHECKED}; features change, so check before you choose`)));

  const head = h("tr", {}, h("th", {}, "Step"), h("th", { class: "small" }, "Rule"), TOOLS.map(t => h("th", { class: t.id === "sieve" ? "cmp-sieve" : "" },
    t.url ? h("a", { href: t.url, target: "_blank", rel: "noopener" }, t.name) : t.name)));
  const body = [], testLinks = [];
  let stage = "";
  for (const s of STEPS) {
    if (s.stage !== stage) { stage = s.stage; body.push(h("tr", { class: "cmp-stage" }, h("th", { colspan: TOOLS.length + 2 }, stage))); }
    const testLink = h("a", { class: "cmp-tests", href: `#/tests/${s.id}` }, s.tests?.length ? "tests…" : "");
    testLinks.push([s, testLink]);
    body.push(h("tr", {}, h("th", { scope: "row" }, s.step, s.link ? h("div", {}, (s.link[1].startsWith("#") ? h("a", { class: "small", href: s.link[1] }, s.link[0]) : h("a", { class: "small", href: s.link[1], target: "_blank", rel: "noopener" }, `${s.link[0]} ↗`))) : null), h("td", { class: "muted small" }, s.std),
      TOOLS.map(t => { const [k, note] = s.c[t.id] || ["?", ""]; return h("td", { class: t.id === "sieve" ? "cmp-sieve" : "", title: note || MARK[k][2] },
        h("span", { class: `cmp-mark ${MARK[k][1]}`, "aria-label": MARK[k][2] }, MARK[k][0]), note ? h("div", { class: "cmp-note" }, note) : null, t.id === "sieve" ? testLink : null); })));
  }
  body.push(h("tr", { class: "cmp-stage" }, h("th", { colspan: TOOLS.length + 2 }, "In practice")));
  for (const [label, cells] of PRACTICAL) body.push(h("tr", {}, h("th", { scope: "row" }, label), h("td", {}),
    TOOLS.map(t => h("td", { class: `small ${t.id === "sieve" ? "cmp-sieve" : ""}` }, cells[t.id] || ""))));
  m.append(h("div", { class: "fmt-table-wrap cmp-wrap" }, h("table", { class: "fmt-table cmp-table" }, h("thead", {}, head), h("tbody", {}, body))));
  // Each Sieve cell links to the tests that check it, with their result from the last test run.
  const runLine = h("p", { class: "muted small" });
  m.insertBefore(runLine, m.querySelector(".cmp-wrap"));
  loadResults().then(R => {
    if (!R) { runLine.textContent = "No test results found (site/test-results.json): run node tools/test-report.mjs."; return; }
    runLine.replaceChildren("Sieve's marks link to the tests that check them: ", h("a", { href: "#/tests" }, `${R.totals.unit} unit tests and ${R.totals.browser} browser checks`),
      `, last run ${R.date} (${R.commit}).`);
    for (const [s, a] of testLinks) {
      const ts = testsFor(s, R), bad = ts.filter(t => !t.ok).length;
      if (!s.tests?.length) { a.textContent = ""; continue; }
      a.textContent = !ts.length ? "no test results" : bad ? `${bad} of ${ts.length} tests failing` : `${ts.length} test${ts.length === 1 ? "" : "s"} pass`;
      a.classList.add(!ts.length ? "none" : bad ? "bad" : "ok");
    }
  });

  m.append(h("div", { class: "cmp-two" },
    h("section", { class: "card" }, h("h3", {}, "Where Sieve does more"), h("ul", { class: "mlist" }, DIFFERENT.better.map(t => h("li", {}, t)))),
    h("section", { class: "card" }, h("h3", {}, "Where Sieve does less"), h("ul", { class: "mlist" }, DIFFERENT.weaker.map(t => h("li", {}, t))))));

  m.append(h("section", { class: "card" }, h("h3", {}, "Steps Sieve does not cover yet"),
    help("Do these by hand or in another tool, and report how. The same list is on the ", h("a", { href: "#/methods" }, "methods page"), ", in order of priority."),
    h("ol", {}, GAPS.map(g => h("li", {}, g)))));

  m.append(h("section", { class: "card" }, h("h3", {}, "What Cochrane provides"),
    h("ul", { class: "mlist" }, COCHRANE.map(([n, t]) => h("li", {}, h("strong", {}, n), `: ${t}`))),
    help("Sieve works next to these: screening decisions go out as RIS or Excel, extraction and meta-analysis data as Excel or CSV for R or for entering in RevMan Web.")));

  m.append(h("details", { class: "card" }, h("summary", {}, h("strong", {}, "Sources"), h("span", { class: "muted small" }, ` · each tool's own pages, checked ${CHECKED}`)),
    SOURCES.map(([n, urls]) => h("p", { class: "small" }, h("strong", {}, n), ": ", urls.map((u, i) => [i ? " · " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, u.replace(/^https:\/\/(www\.)?/, "").slice(0, 70))])))));
}
