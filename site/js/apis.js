// Free literature APIs that allow direct browser calls (CORS): PubMed E-utilities, Crossref,
// Europe PMC, Unpaywall. Plus the optional local helper (`python -m sieve serve`) for pages that
// block browsers (publisher HTML/PDF).

import { getSettings } from "./store.js";
import { sleep, cleanText, normDoi, htmlToText } from "./util.js";
import { jatsToText, jatsHasBody } from "./jats.js";

// ------------------------------------------------------------------ PubMed
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
let lastCall = 0;
let chain = Promise.resolve();

// NCBI allows 3 requests/s without a key, 10/s with one. All calls are serialised through one queue.
function throttled(fn) {
  const run = chain.then(async () => {
    const gap = getSettings().ncbiKey ? 110 : 360;
    const wait = lastCall + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

async function eutils(ep, params, { retries = 4 } = {}) {
  const s = getSettings();
  const p = new URLSearchParams({ db: "pubmed", tool: "sieve", ...params });   // params.db overrides (e.g. "pmc")
  if (s.ncbiKey) p.set("api_key", s.ncbiKey);
  if (s.email) p.set("email", s.email);
  for (let i = 0; ; i++) {
    try {
      const r = await throttled(() => fetch(EUTILS + ep, { method: "POST", body: p }));
      if (r.status === 429 || r.status >= 500) throw new Error(`PubMed HTTP ${r.status}`);
      if (!r.ok) throw new Error(`PubMed HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
      return params.retmode === "json" ? r.json() : r.text();
    } catch (e) {
      if (i >= retries) throw e;
      await sleep(1000 * (i + 1));
    }
  }
}

export async function pmCount(q) {
  const j = await eutils("esearch.fcgi", { term: q, retmode: "json", retmax: 0 });
  if (j.esearchresult?.ERROR) throw new Error(j.esearchresult.ERROR);
  return { count: Number(j.esearchresult.count), warnings: j.esearchresult.warninglist, translation: j.esearchresult.querytranslation };
}

export async function pmIds(q, retmax = 10000, retstart = 0, sort = "") {
  const j = await eutils("esearch.fcgi", { term: q, retmode: "json", retmax, retstart, ...(sort ? { sort } : {}) });
  return j.esearchresult.idlist || [];
}

// Which of these PMIDs does the query find?
export async function pmHits(q, pmids) {
  if (!pmids.length) return new Set();
  const ids = await pmIds(`(${q}) AND (${pmids.map(p => `${p}[pmid]`).join(" OR ")})`, pmids.length + 5);
  return new Set(ids);
}

// Europe PMC search (core metadata): used to find the published version of a preprint.
export async function europePmcSearch(query, pageSize = 5) {
  const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=${pageSize}&query=${encodeURIComponent(query)}`);
  if (!r.ok) throw new Error(`Europe PMC HTTP ${r.status}`);
  return (await r.json()).resultList?.result || [];
}

// Same search with the total hit count (for the evidence scan).
// Europe PMC is sometimes slow or briefly unavailable (HTTP 503, or no answer at all): each try has a time limit,
// and a failed try is repeated twice after a pause before the search gives up.
export async function europePmcPage(query, pageSize = 100, { tries = 3, timeoutMs = 45000 } = {}) {
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=${Math.min(1000, pageSize)}&query=${encodeURIComponent(query)}`;
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise(r => setTimeout(r, 4000 * i));
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok) { const j = await r.json(); return { count: Number(j.hitCount || 0), results: j.resultList?.result || [] }; }
      last = new Error(`Europe PMC HTTP ${r.status}`);
      if (r.status < 500 && r.status !== 429) throw last;     // a query error does not get better by asking again
    } catch (e) {
      last = e.name === "TimeoutError" ? new Error(`Europe PMC did not answer within ${timeoutMs / 1000} s`) : e;
      if (/HTTP 4\d\d/.test(last.message) && !/HTTP 429/.test(last.message)) throw last;
    }
  }
  throw new Error(`${last.message} (after ${tries} tries)`);
}

// PMID for a DOI ("" when PubMed does not have it, e.g. preprints).
export async function pmidForDoi(doi) {
  const ids = await pmIds(`"${String(doi).replace(/"/g, "")}"[aid]`, 2);
  return ids.length === 1 ? ids[0] : "";
}

export async function pmSummaries(pmids) {
  const out = {};
  for (let i = 0; i < pmids.length; i += 200) {
    const j = await eutils("esummary.fcgi", { id: pmids.slice(i, i + 200).join(","), retmode: "json" });
    for (const k of j.result?.uids || []) {
      const d = j.result[k];
      out[k] = { pmid: k, title: d.title, year: (d.pubdate || "").slice(0, 4), journal: d.source, first: (d.sortfirstauthor || d.authors?.[0]?.name || "") + ((d.authors?.length || 0) > 1 ? " et al." : ""),
        doi: (d.articleids || []).find(a => a.idtype === "doi")?.value || "" };
    }
  }
  return out;
}

// Full records incl. abstract, MeSH and keywords (PubMed XML).
export async function pmFetch(pmids, onProgress) {
  const recs = [];
  for (let i = 0; i < pmids.length; i += 200) {
    const xml = await eutils("efetch.fcgi", { id: pmids.slice(i, i + 200).join(","), retmode: "xml" });
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    for (const a of doc.querySelectorAll("PubmedArticle")) {
      const t = sel => cleanText(a.querySelector(sel)?.textContent);
      const abs = [...a.querySelectorAll("Abstract AbstractText")].map(n => (n.getAttribute("Label") ? n.getAttribute("Label") + ": " : "") + n.textContent).join(" ");
      recs.push({
        pmid: t("MedlineCitation > PMID"),
        title: t("ArticleTitle"),
        abstract: cleanText(abs),
        year: t("PubDate Year") || t("PubDate MedlineDate").slice(0, 4),
        journal: t("Journal > Title"),
        journal_abbr: t("Journal > ISOAbbreviation") || t("MedlineJournalInfo > MedlineTA"),
        issn: [...a.querySelectorAll("Journal > ISSN")].map(n => n.textContent).join("; "),
        volume: t("JournalIssue > Volume"), issue: t("JournalIssue > Issue"),
        pages: t("Pagination > MedlinePgn") || t('ELocationID[EIdType="pii"]'),
        authors: [...a.querySelectorAll("AuthorList Author")].map(au => `${au.querySelector("LastName")?.textContent || au.querySelector("CollectiveName")?.textContent || ""}, ${au.querySelector("Initials")?.textContent || ""}`).join("; "),
        doi: normDoi(a.querySelector('ArticleId[IdType="doi"]')?.textContent || ""),
        mesh: [...a.querySelectorAll("MeshHeading > DescriptorName")].map(n => n.textContent),
        keywords: [...a.querySelectorAll("KeywordList Keyword")].map(n => cleanText(n.textContent)),
        pubtypes: [...a.querySelectorAll("PublicationType")].map(n => n.textContent),
      });
    }
    onProgress?.(Math.min(i + 200, pmids.length), pmids.length);
  }
  return recs;
}

export async function doiToPmid(doi) {
  const ids = await pmIds(`${doi}[doi]`, 2);
  return ids.length === 1 ? ids[0] : "";
}

// ------------------------------------------------------------------ Crossref
// Crossref's limits (headers, checked 2026-12-08): without an email ("public pool") 5 requests a second and ONE at a
// time; with an email ("polite pool") 10 a second and three at a time. Too many → HTTP 429. A request that fails is
// retried with a pause, and an error is thrown when it keeps failing: a failed lookup must never read as "not found".
export const crossrefParallel = () => (getSettings().email ? 3 : 1);
async function crossrefGet(url) {
  let last = "";
  for (let i = 0; i < 4; i++) {
    if (i) await sleep(Math.min(8000, 1000 * 2 ** i));
    let r;
    try { r = await fetch(url); } catch (e) { last = e.message || "network error"; continue; }
    if (r.status === 429 || r.status >= 500) {
      last = `HTTP ${r.status}`;
      const wait = Number(r.headers.get("retry-after"));
      if (wait > 0) await sleep(Math.min(30, wait) * 1000);
      continue;
    }
    return r;
  }
  throw new Error(`Crossref did not answer (${last}); try again later`);
}
export async function crossref(doi) {
  const mail = getSettings().email;
  const r = await crossrefGet(`https://api.crossref.org/works/${encodeURIComponent(doi)}${mail ? `?mailto=${encodeURIComponent(mail)}` : ""}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Crossref HTTP ${r.status}`);
  return (await r.json()).message;
}

export async function crossrefByTitle(title) {
  const mail = getSettings().email;
  const u = `https://api.crossref.org/works?rows=3&query.bibliographic=${encodeURIComponent(title)}${mail ? `&mailto=${encodeURIComponent(mail)}` : ""}`;
  const r = await crossrefGet(u);
  if (!r.ok) throw new Error(`Crossref HTTP ${r.status}`);
  return (await r.json()).message.items || [];
}

// Is a DOI registered at all (Crossref, DataCite, mEDRA, ...)? The DOI handle API: responseCode 1 = registered,
// 100 = unknown. null when doi.org does not answer.
export async function doiRegistered(doi) {
  try {
    const r = await fetch(`https://doi.org/api/handles/${encodeURI(doi)}`);
    const j = await r.json().catch(() => null);
    return j?.responseCode === 1 ? true : j?.responseCode === 100 ? false : null;
  } catch { return null; }
}

export function crossrefYears(msg) {
  const ys = [];
  for (const k of ["published", "published-print", "published-online", "issued", "created"]) {
    const y = msg?.[k]?.["date-parts"]?.[0]?.[0];
    if (y && !ys.includes(y)) ys.push(y);
  }
  return ys;
}

// ------------------------------------------------------------------ open-access full text
// Europe PMC can take over a minute or briefly fail (HTTP 5xx, 429, no answer): a slow or failed try is repeated twice
// after a pause, as for the search (europePmcPage). Without this, one bad moment counted as "no open copy" (example
// scan, 2026-12-08: 3 of 5 open-access texts in one run, 5 of 5 in the next).
async function epmcGet(url, { tries = 3, timeoutMs = 120000 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise(r => setTimeout(r, 3000 * i));
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (r.ok || (r.status < 500 && r.status !== 429)) return r;
      last = r;
    } catch (e) { last = null; }
  }
  return last;     // the last failed response, or null when Europe PMC did not answer at all
}

export async function europePmcFullText(doi, pmid) {
  const q = doi ? `DOI:"${doi}"` : `EXT_ID:${pmid} AND SRC:MED`;
  const r = await epmcGet(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&query=${encodeURIComponent(q)}`);
  if (!r?.ok) return null;
  const hit = (await r.json()).resultList?.result?.[0];
  if (!hit?.pmcid || hit.isOpenAccess !== "Y") return { pmcid: hit?.pmcid || "", oa: false };
  const x = await epmcGet(`https://www.ebi.ac.uk/europepmc/webservices/rest/${hit.pmcid}/fullTextXML`);
  if (!x?.ok) return { pmcid: hit.pmcid, oa: true };
  const xml = await x.text();
  // Same conversion as the example builder (jats.js), so prompts are identical everywhere.
  return { pmcid: hit.pmcid, oa: true, text: jatsHasBody(xml) ? jatsToText(xml) : "", url: `https://europepmc.org/article/PMC/${hit.pmcid}`, license: hit.license || "" };
}

export async function unpaywall(doi) {
  const mail = getSettings().email || "srp@example.org";
  const r = await fetch(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(mail)}`);
  if (!r.ok) return null;
  const j = await r.json();
  const loc = j.best_oa_location;
  return { is_oa: j.is_oa, pdf: loc?.url_for_pdf || "", landing: loc?.url_for_landing_page || "", status: j.oa_status,
    locations: (j.oa_locations || []).map(l => ({ pdf: l.url_for_pdf || "", url: l.url || "", host: l.host_type || "", version: l.version || "" })) };
}

// PMC article text through NCBI E-utilities (allowed for author manuscripts and many PMC articles; CORS-enabled).
export async function pmcText(pmcid) {
  const xml = await eutils("efetch.fcgi", { db: "pmc", id: String(pmcid).replace(/^PMC/i, ""), retmode: "xml" });
  return jatsHasBody(xml) ? jatsToText(xml) : "";
}

// ------------------------------------------------------------------ local helper (python -m sieve serve)
// A public page (e.g. GitHub Pages) that contacts 127.0.0.1 makes Chrome ask permission to "access other
// apps and services on this device". So the public site only does that after the user opted in
// (button under Models & keys / Full text, which explains the prompt first). Served locally, no prompt.
export const isLocalPage = () => ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
export const localHelperAllowed = () => isLocalPage() || !!getSettings().localHelperOptIn;

export async function localHealth({ force = false } = {}) {
  if (!force && !localHelperAllowed()) return null;
  const base = localBase();
  try {
    const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(1500) });
    return r.ok ? r.json() : null;
  } catch { return null; }
}
function localBase() {
  // When the GUI itself is served by the helper, use the same origin.
  return isLocalPage() ? location.origin : getSettings().localUrl.replace(/\/$/, "");
}
export async function localFetch(url) {
  const r = await fetch(`${localBase()}/api/fetch?url=${encodeURIComponent(url)}`);
  if (!r.ok) throw new Error(`fetch via local helper: HTTP ${r.status}`);
  const type = r.headers.get("x-content-type") || r.headers.get("content-type") || "";
  if (type.includes("pdf")) return { pdf: await r.arrayBuffer(), url: r.headers.get("x-final-url") || url };
  return { text: htmlToText(await r.text()), url: r.headers.get("x-final-url") || url };
}
