// Trial registers (MECIR C27: search trial registers for ongoing and unpublished studies).
//
// ClinicalTrials.gov: API v2, free, no key, CORS open (Access-Control-Allow-Origin: *, also on 400 errors),
//   so the browser calls it directly. Docs: https://clinicaltrials.gov/data-api/api
//   query.term is the "Other terms" box in Essie expression syntax:
//   https://clinicaltrials.gov/find-studies/constructing-complex-search-queries
//   - AND / OR / NOT in capitals, parentheses, "quoted phrases". Precedence: NOT > AND > OR.
//   - Default expansion is Relaxation: words are expanded with plurals, spelling variants and UMLS synonyms,
//     and unquoted words may be apart. A quoted phrase behaves like EXPANSION[Concept] (synonyms, kept together).
//   - There is NO truncation. "*" is read as punctuation and ignored: checked 2026-11-11 against the live API,
//     implement* = implement (5,376 studies), implementation = 14,518, implemen* = 0, nephrolog* = 0,
//     "machine learn*" = 3 (literal "machine learn"). So a truncated term is searched as its stem (plus the
//     plural/spelling variants Essie adds), and a stem that is not a word finds nothing: write the endings out.
//
// WHO ICTRP (https://trialsearch.who.int/): no free public API. The XML web service is for partners and
//   charged ("price upon request": https://www.who.int/clinical-trials-registry-platform/the-ictrp-search-portal/ictrp-search-portal-web-service),
//   and the portal is an ASP.NET form that cannot be prefilled by URL. Manual route:
//     1. open https://trialsearch.who.int/ (or AdvSearch.aspx for field searches), paste the query, Search;
//     2. note the date and the number of records (for PRISMA-S);
//     3. "Export results to XML" (accept the terms of use) and keep the file; import it in step 4 (parseIctrp
//        below). ICTRP also holds the ClinicalTrials.gov records: dedup.js links registrations by their number.
//   Syntax (https://www.who.int/tools/clinical-trials-registry-platform/the-ictrp-search-portal/search-tips):
//   AND / OR / NOT, parentheses, "phrases"; * truncation at the end of a word with at least 3 characters before
//   it (switches off synonym search). Long queries can time out: keep the ICTRP query short.
//
// Pure functions except ctgovSearch (fetch), so this runs in node tests.
import { parseTerm, blockTerms } from "./query.js";

export const CTGOV_API = "https://clinicaltrials.gov/api/v2/studies";
export const ICTRP_URL = "https://trialsearch.who.int/";
export const ICTRP_ADVANCED_URL = "https://trialsearch.who.int/AdvSearch.aspx";

// Only the fields ctgovToRecord uses (the response keeps the nested protocolSection shape).
export const CTGOV_FIELDS = ["NCTId", "BriefTitle", "OfficialTitle", "BriefSummary", "Condition", "Keyword", "InterventionType",
  "InterventionName", "StartDate", "LeadSponsorName", "StudyType", "OverallStatus", "Phase"];

// Fields that have a text meaning in a register. Everything else (dates, language, publication type,
// subsets) is a bibliographic limit and is left out.
const TEXT_FIELDS = new Set(["tiab", "ti", "ab", "tw", "tw:noexp", "all", "ot", "kw", "mesh", "mesh:noexp", "majr", "nm", "sh"]);
const RESERVED = /^(and|or|not|near|area|search|coverage|expansion|missing|all|range|distance|tilt)$/i;

// One PubMed-style term → register syntax, or "" when it has no register meaning.
// mode "ctgov": strip * (Essie has no truncation); mode "ictrp": keep * at the end of single words (≥3 chars).
function regTerm(t, mode, warn) {
  const word = (w, quoted = false) => {
    let x = String(w).replace(/"/g, "").trim();
    if (!x) return "";
    if (/[*?]/.test(x)) {
      const multi = /\s/.test(x);
      if (mode === "ctgov" || multi || !/^[^*?]{3,}\*$/.test(x)) {
        const stem = x.replace(/[*?]/g, "");
        warn.trunc.add(`${x} → ${stem}`);
        x = stem;
        if (!x) return "";
      }
      if (/[*?]/.test(x)) return x;   // ICTRP: truncated single word
    }
    return quoted || /[\s-]/.test(x) || RESERVED.test(x) ? `"${x}"` : x;
  };
  if (t.kind === "near") {
    const side = s => (s.length > 1 ? `(${s.map(w => word(w)).filter(Boolean).join(" OR ")})` : word(s[0]));
    warn.add("Proximity (NEAR) has no register equivalent: written as AND of the two word groups (broader).");
    return `(${side(t.left)} AND ${side(t.right)})`;
  }
  if (t.kind === "raw" && !/\[/.test(t.src)) {
    // No field tags: a plain word, phrase or small Boolean expression, searched as written.
    const m = t.src.match(/^"([^"]+)"$|^([^\s()"]+)$/);
    if (m) return word(m[1] ?? m[2], !!m[1]);
    const text = t.src.replace(/"[^"]*"|[^\s()"]+/g, tok => (/^(AND|OR|NOT)$/i.test(tok) ? tok.toUpperCase() : tok.startsWith('"') ? word(tok, true) : word(tok)));
    return /\s/.test(text) && !/^\(.*\)$/.test(text) ? `(${text})` : text;
  }
  if (t.kind === "raw") {
    let kept = 0;
    let text = t.src.replace(/("([^"]+)"|[^\s()"[\]]+)\s*\[([^\]]+)\]/g, m => {
      const r = regTerm(parseTerm(m), mode, warn);
      if (r) kept++;
      return r;
    });
    if (!kept) return "";
    for (let i = 0; i < 5; i++) text = text.replace(/\(\s*\)/g, "").replace(/\b(AND|OR|NOT)\s+(?=\)|$|\b(AND|OR|NOT)\b)/g, "").replace(/\(\s*(AND|OR|NOT)\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s{2,}/g, " ").trim();
    warn.add(`Complex line translated token by token, check by hand: ${t.src.slice(0, 80)}`);
    if (/^\([^()\s]+\)$|^\("[^"]*"\)$/.test(text)) text = text.slice(1, -1);
    return /\s(AND|OR|NOT)\s/.test(text) && !/^\(.*\)$/.test(text) ? `(${text})` : text;
  }
  const f = String(t.field).replace(/:~\d+$/, "");
  if (!TEXT_FIELDS.has(f)) { warn.limits.add(t.src); return ""; }
  if (f.startsWith("mesh") || f === "majr" || f === "sh") { warn.mesh.add(t.text); return word(t.text, true); }
  if (/:~\d+$/.test(t.field)) return `(${t.text.split(/\s+/).map(w => word(w)).filter(Boolean).join(" AND ")})`;
  return word(t.text, t.quoted);
}

function registerQuery(blocks, mode) {
  const warn = new Set();
  warn.trunc = new Set(); warn.mesh = new Set(); warn.limits = new Set();
  const active = blocks.filter(b => b.enabled !== false);
  const inc = active.filter(b => b.role !== "exclude")
    .map(b => [...new Set(blockTerms(b).map(l => regTerm(parseTerm(l), mode, warn)).filter(Boolean))])
    .filter(parts => parts.length).map(parts => (parts.length > 1 ? `(${parts.join(" OR ")})` : parts[0]));
  const notes = [...warn];
  if (active.some(b => b.role === "exclude")) notes.push("Exclusion blocks (publication types, animals, …) are left out: they are bibliographic filters that do not fit register records.");
  if (warn.limits.size) notes.push(`Left out (limits and fields without a register meaning): ${[...warn.limits].slice(0, 8).join(", ")}${warn.limits.size > 8 ? " …" : ""}.`);
  if (warn.mesh.size) notes.push(`MeSH headings searched as phrases: ${[...warn.mesh].slice(0, 8).join(", ")}${warn.mesh.size > 8 ? " …" : ""}.`);
  if (warn.trunc.size) {
    notes.push(mode === "ctgov"
      ? `ClinicalTrials.gov has no truncation (* is ignored): searched as the stem, which only adds plurals and spelling variants. Write the other endings out where they matter: ${[...warn.trunc].join("; ")}.`
      : `ICTRP truncates only at the end of a single word with at least 3 characters before *; changed: ${[...warn.trunc].join("; ")}.`);
  }
  return { term: inc.join(" AND "), warnings: notes };
}

// ------------------------------------------------------------------ ClinicalTrials.gov
// Sieve blocks → { term, warnings } for query.term.
export function ctgovTranslate(blocks) {
  return registerQuery(blocks, "ctgov");
}

export function ctgovQuery(blocks) {
  return registerQuery(blocks, "ctgov").term;
}

// One page of studies with the total count. `pageToken` continues a previous page (nextPageToken).
export async function ctgovSearch(term, pageSize = 100, { pageToken = "", fields = CTGOV_FIELDS } = {}) {
  const p = new URLSearchParams({ "query.term": term, pageSize: String(Math.max(1, Math.min(1000, pageSize))), countTotal: "true", format: "json" });
  if (fields?.length) p.set("fields", fields.join(","));
  if (pageToken) p.set("pageToken", pageToken);
  const r = await fetch(`${CTGOV_API}?${p}`);
  // A query the parser cannot read gives HTTP 400 with a plain-text reason ("Error parsing query …").
  if (!r.ok) throw new Error(`ClinicalTrials.gov HTTP ${r.status}${r.status === 400 ? `: ${(await r.text()).slice(0, 200)}` : ""}`);
  const j = await r.json();
  return { count: Number(j.totalCount ?? 0), results: j.studies || [], nextPageToken: j.nextPageToken || "" };
}

export const ctgovLink = nct => `https://clinicaltrials.gov/study/${nct}`;

// A v2 study → a Sieve record. `source` is set by the caller.
export function ctgovToRecord(study) {
  const ps = study?.protocolSection || {};
  const id = ps.identificationModule || {}, st = ps.statusModule || {}, cond = ps.conditionsModule || {};
  const nct = id.nctId || "";
  const conditions = cond.conditions || [];
  const interventions = (ps.armsInterventionsModule?.interventions || []).map(i => (i.type ? `${i.name} (${i.type.toLowerCase().replace(/_/g, " ")})` : i.name)).filter(Boolean);
  const line = [conditions.length && `Conditions: ${conditions.join("; ")}.`, interventions.length && `Interventions: ${interventions.join("; ")}.`].filter(Boolean).join(" ");
  return {
    rid: nct, nct_id: nct, pmid: "", doi: "",
    title: String(id.briefTitle || id.officialTitle || "").trim(),
    abstract: [String(ps.descriptionModule?.briefSummary || "").trim(), line].filter(Boolean).join("\n\n"),
    year: String(st.startDateStruct?.date || "").slice(0, 4),
    authors: ps.sponsorCollaboratorsModule?.leadSponsor?.name || "",
    journal: "ClinicalTrials.gov registration",
    keywords: cond.keywords || [],
    link: nct ? ctgovLink(nct) : "",
    study_type: ps.designModule?.studyType || "",
    overall_status: st.overallStatus || "",
    is_register: true,
  };
}

// ------------------------------------------------------------------ WHO ICTRP
// No public API (see the top of this file): the portal URL plus a query to paste, and the steps.
export function ictrpSearchUrl(blocks) {
  const { term, warnings } = registerQuery(blocks, "ictrp");
  return {
    url: ICTRP_URL,
    advancedUrl: ICTRP_ADVANCED_URL,
    query: term,
    warnings,
    steps: [
      `Open ${ICTRP_URL} and paste the query into the search box (the portal cannot be prefilled by a link).`,
      "Record the date and the number of records found.",
      "Use \"Export results to XML\" (accept the terms of use) and keep the file with the search records; the CSV export works too, but some of its rows can break.",
      "Import the file in step 4 (Records → WHO ICTRP export): duplicates of ClinicalTrials.gov and between registers are linked by their registration numbers.",
    ],
  };
}

// ------------------------------------------------------------------ WHO ICTRP export importer
// The search portal exports the results as XML ("Export results to XML": <Trials_downloaded_from_ICTRP> with one
// <Trial> per trial) or as CSV ("Export to CSV", 58 columns). Both have one row per trial; records the portal
// bridged under a "+" are left out, but the same trial can still come as separate rows from several registers
// (e.g. NCT and EUCTR; EUCTR per member state). Element names checked 2026-11-11 against real exports. Quirks:
// every value ends with whitespace, line breaks arrive as "<br>" (after XML decoding), dates differ per field and
// register (Date_registration3 is yyyymmdd everywhere), and some CSV rows overflow their 58 columns (an unescaped
// quote from mis-encoded text): those rows are skipped and reported, so use the XML export when it matters.
const ICTRP_CSV = { TrialID: "TrialID", "Public title": "Public_title", "Scientific title": "Scientific_title", Acronym: "Acronym", "Primary sponsor": "Primary_sponsor",
  "Date registration": "Date_registration", "Date registration3": "Date_registration3", "Source Register": "Source_Register", "web address": "web_address",
  "Recruitment Status": "Recruitment_Status", "Study type": "Study_type", "Study design": "Study_design", Phase: "Phase", Countries: "Countries",
  "Inclusion Criteria": "Inclusion_Criteria", Condition: "Condition", Intervention: "Intervention", "Primary outcome": "Primary_outcome",
  "Secondary outcome": "Secondary_outcome", "Secondary ID": "Secondary_ID", "Target size": "Target_size", "Date enrollement": "Date_enrollement",
  "Prospective registration": "Prospective_registration", "results yes no": "results_yes_no", "results url link": "results_url_link" };
export const ICTRP_CSV_COLUMNS = 58;

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = s => String(s ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e.toLowerCase()] ?? m));
// Values: entities decoded, <br> to line breaks, other tags removed, whitespace trimmed per line.
export const ictrpClean = s => decode(s).replace(/\r/g, "").replace(/<br\s*\/?\s*>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, "")
  .split("\n").map(l => l.replace(/[ \t ]+/g, " ").trim()).filter(Boolean).join("\n").trim();

export const ictrpLink = id => `https://trialsearch.who.int/Trial2.aspx?TrialID=${encodeURIComponent(id)}`;

// Registration numbers in a TrialID or a free-text Secondary_ID ("NIL", local codes are ignored), normalised so the
// same trial matches across registers: EUCTR2013-005551-32-CZ, 2013-005551-32 and CTIS2023-503294-37-00 → EU:….
const ID_RES = [
  [/\bNCT\d{8}\b/gi, m => m.toUpperCase()],
  [/\b(?:EUCTR|CTIS)?(\d{4}-\d{6}-\d{2})(?:-\d{2}|-[A-Z]{2,3})?\b/gi, (m, n) => `EU:${n}`],
  [/\bISRCTN\d{8}\b/gi, m => m.toUpperCase()],
  [/\bACTRN\d{14}\b/gi, m => m.toUpperCase()],
  [/\bChiCTR[-A-Z0-9]{6,}\b/gi, m => m.toUpperCase()],
  [/\bDRKS\d{8}\b/gi, m => m.toUpperCase()],
  [/\bCTRI\/\d{4}\/\d{2,3}\/\d{4,}\b/gi, m => m.toUpperCase()],
  [/\bJPRN-[A-Za-z]+\d+\b/gi, m => m.toUpperCase()],
  [/\bjRCT[a-z]?\d{6,}\b/gi, m => m.toUpperCase()],
  [/\bIRCT\d+N\d+\b/gi, m => m.toUpperCase()],
  [/\bKCT\d{7}\b/gi, m => m.toUpperCase()],
  [/\bTCTR\d{11}\b/gi, m => m.toUpperCase()],
  [/\bPACTR\d{15,}\b/gi, m => m.toUpperCase()],
  [/\bNL-OMON\d+\b/gi, m => m.toUpperCase()],
  [/\bRBR-[a-z0-9]{6,}\b/gi, m => m.toLowerCase()],
  [/\bSLCTR\/\d{4}\/\d{3}\b/gi, m => m.toUpperCase()],
  [/\bLBCTR\d{10}\b/gi, m => m.toUpperCase()],
  [/\bITMCTR\d+\b/gi, m => m.toUpperCase()],
];
// The registration numbers of a register record (its own, then those it lists as secondary IDs).
export const registrationKeys = r => [...new Set([...(r.trial_ids || trialIds(r.trial_id || r.nct_id || "")), ...(r.secondary_ids || [])])];
const prefix = k => k.replace(/[\d/:-].*$/, "");

// Two register records are the same trial when they share a registration number. When both carry their own,
// different number from the same register (two NCT numbers that list the same EudraCT number), a person checks.
export function sameTrial(a, b) {
  const own = r => r.trial_ids || trialIds(r.trial_id || r.nct_id || "");
  const oa = own(a), ob = own(b);
  return oa.some(x => ob.some(y => prefix(x) === prefix(y) && x !== y)) && !oa.some(x => ob.includes(x)) ? ["review", "two registrations from the same register share a secondary number"] : "auto";
}

export function trialIds(text) {
  const out = new Set();
  for (const [re, fn] of ID_RES) for (const m of String(text || "").matchAll(re)) out.add(fn(...m));
  return [...out];
}

// One record per trial row, as for the other imports (is_register marks it for the PRISMA flow).
export function ictrpToRecord(t) {
  const v = k => ictrpClean(t[k]);
  const id = v("TrialID");
  const d3 = v("Date_registration3").replace(/\D/g, "");
  const registered = /^\d{8}$/.test(d3) ? `${d3.slice(0, 4)}-${d3.slice(4, 6)}-${d3.slice(6, 8)}` : "";
  const year = registered.slice(0, 4) || (v("Date_registration").match(/\b(19|20)\d{2}\b/) || [""])[0];
  const list = k => v(k).split(/\s*;\s*|\n/).filter(Boolean).join("; ");
  const lines = [
    v("Scientific_title") && v("Scientific_title") !== v("Public_title") ? `Scientific title: ${v("Scientific_title")}` : "",
    v("Condition") && `Conditions: ${list("Condition")}.`, v("Intervention") && `Interventions: ${list("Intervention")}.`,
    v("Primary_outcome") && `Primary outcome: ${list("Primary_outcome")}.`,
    [v("Study_type"), v("Study_design"), v("Phase") && v("Phase") !== "N/A" ? `phase ${v("Phase").replace(/^phase\s*/i, "")}` : ""].filter(Boolean).join("; "),
    v("Countries") && `Countries: ${list("Countries")}.`, v("Target_size") && `Target size: ${v("Target_size")}.`,
    v("Inclusion_Criteria") && `Inclusion criteria: ${v("Inclusion_Criteria").replace(/^inclusion criteria:?\s*/i, "").slice(0, 1500)}`,
  ].filter(Boolean);
  const own = trialIds(id), sec = trialIds(v("Secondary_ID")).filter(x => !own.includes(x));
  return {
    rid: id, trial_id: id, nct_id: /^NCT\d{8}$/i.test(id) ? id.toUpperCase() : "", trial_ids: own, secondary_ids: sec,
    secondary_id_text: v("Secondary_ID"), pmid: "", doi: "",
    title: v("Public_title") || v("Scientific_title"), abstract: lines.join("\n"), year,
    authors: v("Primary_sponsor"), journal: `${v("Source_Register") || "Trial register"} registration (via WHO ICTRP)`,
    link: v("web_address") || (id ? ictrpLink(id) : ""), ictrp_link: id ? ictrpLink(id) : "",
    study_type: v("Study_type"), overall_status: v("Recruitment_Status"), registered, register: v("Source_Register"),
    prospective: v("Prospective_registration") || (v("Retrospective_flag") ? (/^(yes|true|1)$/i.test(v("Retrospective_flag")) ? "No" : "Yes") : ""),
    results: v("results_yes_no"), is_register: true,
  };
}

// RFC-4180 rows (quoted fields may hold commas, quotes and line breaks).
function csvRows(text) {
  const rows = [];
  let row = [], f = "", q = false;
  const s = String(text).replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}

// → { records, format: "xml" | "csv", skipped: [{ line, reason }], duplicates: n } (duplicate TrialIDs in the file dropped).
export function parseIctrp(text) {
  const src = String(text || "");
  let trials = [], format, skipped = [];
  if (/<Trials_downloaded_from_ICTRP|<Trial>/i.test(src)) {
    format = "xml";
    for (const m of src.matchAll(/<Trial>([\s\S]*?)<\/Trial>/gi)) {
      const t = {};
      for (const e of m[1].matchAll(/<([A-Za-z_][\w]*)\s*(\/>|>([\s\S]*?)<\/\1\s*>)/g)) t[e[1]] = e[3] ?? "";
      trials.push(t);
    }
  } else {
    format = "csv";
    const rows = csvRows(src);
    const head = (rows.shift() || []).map(x => x.trim());
    if (!head.includes("TrialID") || !head.includes("Public title")) throw new Error("not a WHO ICTRP export (expects the XML export, or the CSV export with the columns TrialID and Public title)");
    rows.forEach((r, i) => {
      if (r.length !== head.length) { skipped.push({ line: i + 2, id: r[0], reason: `${r.length} columns instead of ${head.length} (broken quoting in the export)` }); return; }
      const t = {};
      head.forEach((hd, k) => { if (ICTRP_CSV[hd]) t[ICTRP_CSV[hd]] = r[k]; });
      trials.push(t);
    });
  }
  if (!trials.length && format === "xml") throw new Error("no <Trial> elements found in this XML file");
  const seen = new Set(), records = [];
  let duplicates = 0;
  for (const t of trials) {
    const r = ictrpToRecord(t);
    if (!r.trial_id) { skipped.push({ reason: "no TrialID" }); continue; }
    const k = r.trial_id.toUpperCase();
    if (seen.has(k)) { duplicates++; continue; }
    seen.add(k); records.push(r);
  }
  return { records, format, skipped, duplicates };
}
