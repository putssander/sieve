// Fetching a whole search from Europe PMC and OpenAlex (step 3, Records), next to PubMed. Both APIs are open and allow
// browser requests (Access-Control-Allow-Origin: *, checked 2026-12-22).
//
// Europe PMC REST: cursorMark paging, up to 1000 per page (https://europepmc.org/RestfulWebService).
// OpenAlex (https://help.openalex.org, read 2026-12-22): search.title_and_abstract takes AND, OR, NOT in capitals,
// parentheses and "quoted phrases"; it stems words, and a wildcard is only allowed on the unstemmed (.exact) search, so
// truncation (infect*) is searched as the stemmed word. per_page at most 100. Without a key: a daily budget of $0.10 per
// network, search calls cost $1 per 1,000, so about 100 pages (10,000 records) a day; page × per_page may not exceed
// 10,000, and cursor paging past the first page needs a (free) key. A search string over 1,500 characters is refused.
import { parseTerm, blockTerms } from "./query.js";
import { epmcQuery, epmcToRecord, periodClauses } from "./scan.js";
import { openAlexToRecord } from "./citations.js";

// ------------------------------------------------------------------ Europe PMC
// The search string of step 2 for Europe PMC, all sources (MEDLINE, PMC, preprints, Agricola, …), within the period.
export function europePmcSearchString(blocks, period) {
  const q = epmcQuery(blocks, { sources: "" });
  if (!q) return "";
  const pc = periodClauses(period);
  return pc ? `(${q}) AND ${pc.europepmc}` : q;
}

export async function europePmcAll(query, { max = 20000, onProgress = () => {}, fetchImpl = fetch } = {}) {
  const out = [];
  let cursor = "*", count = 0;
  for (;;) {
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=1000&cursorMark=${encodeURIComponent(cursor)}&query=${encodeURIComponent(query)}`;
    const j = await getJson(url, fetchImpl, "Europe PMC");
    count = Number(j.hitCount || 0);
    const res = j.resultList?.result || [];
    out.push(...res.map(epmcToRecord));
    onProgress(Math.min(out.length, max), Math.min(count, max));
    if (!res.length || !j.nextCursorMark || j.nextCursorMark === cursor || out.length >= Math.min(count, max)) break;
    cursor = j.nextCursorMark;
  }
  return { count, records: out.slice(0, max) };
}

// ------------------------------------------------------------------ OpenAlex
const BOOLEAN = /\b(AND|OR|NOT)\b/;
// One term of a block in OpenAlex's search syntax. Field tags fall away (OpenAlex searches title and abstract together),
// MeSH headings become their words (OpenAlex has no MeSH), truncation becomes the stemmed word. Returns null for terms
// with no OpenAlex equivalent (publication types, dates, raw syntax).
function oaTerm(t) {
  const words = s => String(s).replace(/["(),|:]/g, " ").replace(/[*?$]+/g, "").replace(/\s+/g, " ").trim();
  const phrase = s => { const w = words(s); return !w ? "" : /[\s-]/.test(w) ? `"${w}"` : w; };
  if (t.kind === "near") return `((${t.left.map(phrase).filter(Boolean).join(" OR ")}) AND (${t.right.map(phrase).filter(Boolean).join(" OR ")}))`;
  // A plain word or "phrase" without a field tag (PubMed: all fields) is searched in title and abstract.
  if (t.kind === "raw") return /^"?[\p{L}\p{N}][\p{L}\p{N}\s'*-]*"?$/u.test(t.src) && !BOOLEAN.test(t.src) ? phrase(t.src) || null : null;
  const f = String(t.field || "tiab").replace(/:~\d+$/, "");
  if (!["tiab", "tw", "all", "tw:noexp", "ti", "ab", "majr"].includes(f) && !f.startsWith("mesh")) return null;
  return phrase(t.text) || null;
}

export function openAlexSearchString(blocks) {
  const inc = blocks.filter(b => b.enabled !== false && b.role !== "exclude")
    .map(b => [...new Set(blockTerms(b).map(l => oaTerm(parseTerm(l))).filter(Boolean))])
    .filter(parts => parts.length).map(parts => `(${parts.join(" OR ")})`);
  const exc = blocks.filter(b => b.enabled !== false && b.role === "exclude")
    .map(b => [...new Set(blockTerms(b).map(l => oaTerm(parseTerm(l))).filter(Boolean))]).filter(p => p.length).map(p => `(${p.join(" OR ")})`);
  if (!inc.length) return "";
  return `${inc.join(" AND ")}${exc.length ? ` NOT (${exc.join(" OR ")})` : ""}`;
}

// The publication period of the search string: a [dp] term in an enabled block ("2015:2023[dp]",
// "2015/01/01:2023/12/31[dp]"), as OpenAlex takes it as a filter, not as a search word.
export function periodFromBlocks(blocks) {
  const dp = blocks.filter(b => b.enabled !== false && b.role !== "exclude").flatMap(b => blockTerms(b).map(parseTerm)).find(t => t.field === "dp");
  if (!dp) return null;
  const iso = (s, end) => { const p = String(s || "").trim().split(/[/-]/); if (!/^\d{4}$/.test(p[0] || "")) return "";
    return `${p[0]}-${(p[1] || (end ? "12" : "01")).padStart(2, "0")}-${(p[2] || (end ? (p[1] ? String(new Date(+p[0], +p[1], 0).getDate()) : "31") : "01")).padStart(2, "0")}`; };
  const [a, b] = String(dp.text).split(":");
  return { from: iso(a, false), to: iso(b ?? a, true) };
}

// What the translation leaves out or changes, for the search log and the person.
export function openAlexNotes(blocks) {
  const all = blocks.filter(b => b.enabled !== false).flatMap(b => blockTerms(b).map(parseTerm));
  const notes = [];
  if (all.some(t => /[*?$]/.test(t.text || ""))) notes.push("truncation searched as the stemmed word (OpenAlex stems; wildcards only on its unstemmed search)");
  if (all.some(t => String(t.field || "").startsWith("mesh") || t.field === "majr")) notes.push("MeSH headings searched as words in title and abstract (OpenAlex has no MeSH)");
  if (all.some(t => t.kind === "near")) notes.push("proximity (NEAR) searched as AND");
  if (all.some(t => t.field === "dp")) notes.push("publication period as a filter");
  if (all.some(t => (t.kind === "raw" && !/^"?[\p{L}\p{N}][\p{L}\p{N}\s'*-]*"?$/u.test(t.src)) || (t.field && t.field !== "dp" && !["tiab", "tw", "all", "tw:noexp", "ti", "ab", "majr"].includes(String(t.field).replace(/:~\d+$/, "")) && !String(t.field).startsWith("mesh")))) notes.push("publication types, languages and other PubMed-only fields left out");
  return notes;
}

export const openAlexFilter = (query, period) => [
  `title_and_abstract.search:${query}`,
  period?.from && `from_publication_date:${period.from}`, period?.to && `to_publication_date:${period.to}`,
  "type:!paratext", "type:!erratum", "type:!retraction", "type:!dataset",
].filter(Boolean).join(",");

const OA_SELECT = "id,doi,title,display_name,publication_year,type,ids,authorships,primary_location,biblio,abstract_inverted_index,cited_by_count";

export async function openAlexAll(query, { period, key = "", max = 10000, onProgress = () => {}, fetchImpl = fetch } = {}) {
  if (query.length > 1500) throw new Error(`OpenAlex refuses search strings over 1,500 characters (this one has ${query.length}): shorten the blocks, or search OpenAlex in parts`);
  if (!BOOLEAN.test(query) && /\b(and|or|not)\b/.test(query)) query = query.replace(/\b(and|or|not)\b/g, m => m.toUpperCase());
  const base = `https://api.openalex.org/works?filter=${encodeURIComponent(openAlexFilter(query, period))}&select=${OA_SELECT}&sort=publication_date:desc&per_page=100${key ? `&api_key=${encodeURIComponent(key)}` : ""}`;
  const out = [];
  let count = 0, cursor = "*";
  for (let page = 1; ; page++) {
    // Sorted on a stored field, so paging does not skip or repeat works. With a key: cursor paging (no 10,000 cap).
    const j = await getJson(key ? `${base}&cursor=${encodeURIComponent(cursor)}` : `${base}&page=${page}`, fetchImpl, "OpenAlex");
    count = Number(j.meta?.count || 0);
    out.push(...(j.results || []).map(w => ({ ...openAlexToRecord(w), rid: "" })));
    onProgress(Math.min(out.length, max), Math.min(count, max, key ? Infinity : 10000));
    if (!j.results?.length || out.length >= Math.min(count, max)) break;
    if (key) { if (!j.meta?.next_cursor) break; cursor = j.meta.next_cursor; }
    else if ((page + 1) * 100 > 10000) break;
  }
  return { count, records: out.slice(0, max), capped: !key && count > 10000 };
}

async function getJson(url, fetchImpl, name, tries = 4) {
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise(r => setTimeout(r, 2000 * 2 ** (i - 1)));
    let r;
    try { r = await fetchImpl(url, { signal: AbortSignal.timeout(60000) }); }
    catch (e) { last = new Error(`${name} did not answer (${e.name === "TimeoutError" ? "60 s" : e.message})`); continue; }
    if (r.ok) return r.json();
    let reason = "";
    try { const b = await r.json(); reason = b.error || b.message || b.reason || ""; } catch {}
    last = new Error(`${name}: HTTP ${r.status}${reason ? ` (${String(reason).slice(0, 200)})` : ""}${r.status === 429 && name === "OpenAlex" ? ": the free daily budget is used up; add a free OpenAlex API key (openalex.org/settings/api-key) in Models & keys, or try again tomorrow" : ""}`);
    if (r.status !== 429 && r.status < 500) break;     // a query error does not get better by asking again
  }
  throw last;
}
