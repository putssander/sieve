// The search log: one row per database or register searched, with what PRISMA-S asks to report for each
// (Rethlefsen et al. 2021): the database and its platform (item 1), the strategy as run (8), limits (9), search
// filters (10), the date of the last search (13) and the number of records (15). Rows are derived from the imports
// and the quick-scan search; the person fills in or corrects the rest. Pure functions (node-tested).

const today = () => new Date().toISOString().slice(0, 10);

// "PubMed 2026-11-10" / "Europe PMC (scan)" / "MEDLINE (Ovid)" → database name, and the date when the tag has one.
export function parseSource(src) {
  let s = String(src || "").trim();
  const date = (s.match(/\b(\d{4}-\d{2}-\d{2})\b/) || [])[1] || "";
  s = s.replace(/\s*\((scan|example search)\)\s*$/i, "").replace(/\s*\b\d{4}-\d{2}-\d{2}\b\s*/, " ").replace(/\s+/g, " ").trim();
  return { db: s || "?", date };
}

// The usual platform (interface) for a database name; the person confirms or changes it (PRISMA-S item 1).
const PLATFORMS = [
  [/ovid/i, "Ovid"], [/ebsco|cinahl/i, "EBSCOhost"], [/proquest/i, "ProQuest"], [/embase\.com/i, "Embase.com (Elsevier)"],
  [/^pubmed|pubmed$/i, "PubMed (NLM)"], [/europe ?pmc/i, "Europe PMC (EMBL-EBI)"], [/web of science|wos/i, "Web of Science Core Collection (Clarivate)"],
  [/scopus/i, "Scopus (Elsevier)"], [/central|cochrane/i, "Cochrane Library (Wiley)"], [/clinicaltrials/i, "ClinicalTrials.gov (NLM), API v2"],
  [/ictrp|who/i, "WHO ICTRP search portal"], [/psyc ?info/i, "APA PsycNet"], [/acm/i, "ACM Digital Library"], [/ieee/i, "IEEE Xplore"],
  [/google scholar/i, "Google Scholar"], [/openalex/i, "OpenAlex (OurResearch), API"], [/pmid list/i, "PubMed (NLM), PMIDs supplied"],
];
export const guessPlatform = db => (PLATFORMS.find(([re]) => re.test(db)) || [, ""])[1];
export const isRegister = db => /clinicaltrials|ictrp|registry|register|euctr|isrctn|anzctr/i.test(db);
export const logKey = db => String(db).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Rows for the log. project.search.log[key] holds what the person entered; derived values fill the gaps.
export function searchLog(project) {
  const rows = new Map();
  const add = (db, patch) => {
    const k = logKey(db);
    const cur = rows.get(k) || { key: k, db, n: 0, dates: new Set(), queries: [] };
    if (patch.n) cur.n += patch.n;
    if (patch.date) cur.dates.add(patch.date);
    if (patch.query) cur.queries.push(patch.query);
    if (patch.found !== undefined && cur.found === undefined) cur.found = patch.found;
    if (patch.limits && !cur.limits) cur.limits = patch.limits;
    rows.set(k, cur);
  };
  for (const r of project.records || []) { const { db, date } = parseSource(r.source); add(db, { n: 1, date }); }
  const s = project.scan?.search;
  if (s?.pubmed) add("PubMed", { date: s.date, query: s.pubmed.query, found: s.pubmed.count, limits: `the ${s.pubmed.fetched} most relevant records kept (PubMed Best Match)` });
  if (s?.europepmc) add("Europe PMC", { date: s.date, query: s.europepmc.query, found: s.europepmc.count, limits: `the ${s.europepmc.fetched} most relevant records kept` });
  if (s?.registers) add("ClinicalTrials.gov", { date: s.date, query: s.registers.query, found: s.registers.count, limits: `the first ${s.registers.fetched} studies kept` });
  for (const [k, v] of Object.entries(project.search?.log || {})) if (!rows.has(k) && v?.db) add(v.db, {});
  return [...rows.values()].map(r => {
    const own = project.search?.log?.[r.key] || {};
    const dates = [...r.dates].sort();
    return {
      key: r.key, db: own.db || r.db, register: isRegister(own.db || r.db),
      platform: own.platform ?? guessPlatform(r.db), platformGuessed: own.platform === undefined,
      date: own.date || dates[dates.length - 1] || "", coverage: own.coverage || "",
      limits: own.limits ?? r.limits ?? "", filters: own.filters || "",
      found: own.found ?? r.found ?? (r.n || ""), imported: r.n, query: own.query || r.queries[r.queries.length - 1] || "", notes: own.notes || "",
    };
  });
}

// What is still missing per row, for the PRISMA-S checklist and the hint under the table.
export function logGaps(rows) {
  const miss = (f, ok = v => String(v ?? "").trim() !== "") => rows.filter(r => !ok(r[f])).map(r => r.db);
  return { platform: miss("platform"), confirmed: rows.filter(r => r.platformGuessed).map(r => r.db), date: miss("date"), limits: miss("limits"), found: miss("found") };
}

export function setLogField(project, key, db, field, value) {
  const log = (project.search.log ||= {});
  log[key] = { ...(log[key] || {}), db, [field]: value, edited: today() };
}

export function searchLogMarkdown(rows) {
  const esc = v => String(v ?? "").replace(/\|/g, "/").replace(/\n/g, " ");
  return ["| Database or register | Platform | Coverage | Date searched | Limits and restrictions | Search filters | Records found | Records imported |", "|---|---|---|---|---|---|---|---|",
    ...rows.map(r => `| ${esc(r.db)} | ${esc(r.platform)} | ${esc(r.coverage)} | ${esc(r.date)} | ${esc(r.limits) || "not recorded"} | ${esc(r.filters) || "not recorded"} | ${esc(r.found)} | ${r.imported} |`)].join("\n");
}
