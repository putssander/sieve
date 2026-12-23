// Citation searching ("snowballing"): backward (the reference lists of the seed papers) and forward (papers that cite
// them), as Citationchaser does (Haddaway, Grainger & Gray, Res Synth Methods 2022;13:533-545, doi:10.1002/jrsm.1563),
// but from OpenAlex, which is open, needs no token and can be queried from the browser. Europe PMC adds references and
// citations for PubMed-indexed seeds. Results become ordinary records (deduplicated against what you already have).
//
// OpenAlex: https://docs.openalex.org. Without a key an IP gets a small free daily budget (enough for a few hundred
// seed papers); a free API key (settings) raises it. Europe PMC: /rest/{MED|PMC}/{id}/references and /citations.

import { normDoi } from "./util.js";

const OA = "https://api.openalex.org";
const SELECT = "id,doi,title,display_name,publication_year,type,ids,authorships,primary_location,biblio,abstract_inverted_index,referenced_works,cited_by_count";

async function getJson(url, { key = "", fetchImpl = fetch, retries = 3 } = {}) {
  const u = key ? `${url}${url.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}` : url;
  for (let i = 0; ; i++) {
    const r = await fetchImpl(u);
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && i < retries) { await new Promise(res => setTimeout(res, 1000 * 2 ** i)); continue; }
    throw new Error(`${new URL(url).hostname}: HTTP ${r.status}${r.status === 429 ? " (daily limit reached: add a free OpenAlex API key in Models & keys, or try tomorrow)" : ""}`);
  }
}

// OpenAlex stores abstracts as an inverted index (word -> positions).
export function abstractFromIndex(inv) {
  if (!inv) return "";
  const words = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
  return words.filter(Boolean).join(" ");
}

export function openAlexToRecord(w) {
  const b = w.biblio || {};
  const pages = b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}-${b.last_page}` : b.first_page) : "";
  const src = w.primary_location?.source || {};
  return {
    title: w.display_name || w.title || "",
    abstract: abstractFromIndex(w.abstract_inverted_index),
    authors: (w.authorships || []).map(a => { const n = a.author?.display_name || ""; const p = n.split(" "); return p.length > 1 ? `${p.at(-1)}, ${p.slice(0, -1).join(" ")}` : n; }).join("; "),
    year: w.publication_year ? String(w.publication_year) : "",
    journal: src.display_name || "", issn: (src.issn || []).join("; "),
    volume: b.volume || "", issue: b.issue || "", pages,
    doi: w.doi ? normDoi(w.doi) : "", pmid: String(w.ids?.pmid || "").replace(/\D/g, ""),
    openalex: String(w.id || "").replace("https://openalex.org/", ""), doctype: w.type || "", cited_by: w.cited_by_count ?? null,
  };
}

const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

// Seeds: records with a DOI (or PMID). Returns OpenAlex works for those found, and the seeds not found.
export async function resolveSeeds(seeds, opts = {}) {
  const found = new Map(), missing = [];
  const byDoi = seeds.filter(s => s.doi), byPmid = seeds.filter(s => !s.doi && s.pmid);
  for (const c of chunk(byDoi, 50)) {
    const j = await getJson(`${OA}/works?filter=doi:${c.map(s => `https://doi.org/${normDoi(s.doi)}`).join("|")}&per_page=100&select=${SELECT}`, opts);
    for (const w of j.results || []) found.set(normDoi(w.doi || ""), w);
    opts.onProgress?.(`seeds: ${found.size} found`);
  }
  for (const c of chunk(byPmid, 50)) {
    const j = await getJson(`${OA}/works?filter=pmid:${c.map(s => s.pmid).join("|")}&per_page=100&select=${SELECT}`, opts);
    for (const w of j.results || []) found.set(`pmid:${String(w.ids?.pmid || "").replace(/\D/g, "")}`, w);
  }
  const works = [];
  for (const s of seeds) {
    const w = (s.doi && found.get(normDoi(s.doi))) || (s.pmid && found.get(`pmid:${s.pmid}`));
    if (w) works.push({ seed: s, work: w }); else missing.push(s);
  }
  return { works, missing };
}

// Backward: every reference of every seed (OpenAlex ids, fetched in batches of 50).
// out: the list to add to (kept by the caller when a later request fails).
export async function backward(seedWorks, opts = {}, out = []) {
  const ids = [...new Set(seedWorks.flatMap(({ work }) => (work.referenced_works || []).map(u => u.replace("https://openalex.org/", ""))))];
  for (const [i, c] of chunk(ids, 50).entries()) {
    const j = await getJson(`${OA}/works?filter=openalex:${c.join("|")}&per_page=100&select=${SELECT}`, opts);
    out.push(...(j.results || []));
    opts.onProgress?.(`backward: ${Math.min((i + 1) * 50, ids.length)} of ${ids.length} references`);
  }
  return out;
}

// Forward: every work that cites a seed (pages of 100; maxPerSeed guards against very highly cited seeds).
// state.seedsDone: how many seeds are complete (for a search that stops partway).
export async function forward(seedWorks, { maxPerSeed = 2000, state = {}, ...opts } = {}, out = []) {
  state.seedsDone = 0;
  for (const [k, { work }] of seedWorks.entries()) {
    const before = out.length;
    const id = String(work.id).replace("https://openalex.org/", "");
    for (let page = 1; page <= Math.ceil(maxPerSeed / 100); page++) {
      let j;
      try { j = await getJson(`${OA}/works?filter=cites:${id}&per_page=100&page=${page}&select=${SELECT}`, opts); }
      catch (e) { out.length = before; throw e; }   // a seed counts only when all its citing papers are in
      out.push(...(j.results || []));
      if ((j.results || []).length < 100) break;
    }
    state.seedsDone = k + 1;
    opts.onProgress?.(`forward: seed ${k + 1} of ${seedWorks.length}`);
  }
  return out;
}

// Europe PMC references and citations for seeds with a PMID (or PMCID).
export async function europePmcChase(seeds, { direction = "both", fetchImpl = fetch, onProgress } = {}, out = []) {
  for (const [k, s] of seeds.entries()) {
    const src = s.pmid ? ["MED", s.pmid] : s.pmcid ? ["PMC", s.pmcid] : null;
    if (!src) continue;
    for (const dir of direction === "both" ? ["references", "citations"] : [direction]) {
      for (let page = 1; page <= 20; page++) {
        const j = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/${src[0]}/${src[1]}/${dir}?format=json&pageSize=1000&page=${page}`, { fetchImpl });
        const list = j.referenceList?.reference || j.citationList?.citation || [];
        for (const x of list) out.push({ direction: dir === "references" ? "backward" : "forward", seed: s,
          record: { title: x.title || "", authors: x.authorString || "", year: String(x.pubYear || ""), journal: x.journalAbbreviation || x.journalTitle || "",
            volume: x.volume || "", issue: x.issue || "", pages: x.pageInfo || "", doi: x.doi ? normDoi(x.doi) : "", pmid: x.source === "MED" ? String(x.id || "") : "",
            ...(x.source && x.id && { europepmc_id: `${x.source}:${x.id}` }) } });
        if (list.length < 1000) break;
      }
    }
    onProgress?.(`Europe PMC: seed ${k + 1} of ${seeds.length}`);
  }
  return out;
}

// Europe PMC's reference and citation lists carry no abstracts, and without one title/abstract screening can only say
// Unclear (found in the Modi 2024 reproduction: 2,450 records, 1,400 Unclear). Records without an abstract are completed
// from Europe PMC's search (resultType=core), by Europe PMC id or PMID, 100 per request. Returns how many got one.
export async function fillAbstracts(records, { fetchImpl = fetch, onProgress } = {}) {
  const idOf = r => r.europepmc_id || (r.pmid ? `MED:${r.pmid}` : "");
  const todo = records.filter(r => !r.abstract && idOf(r));
  let filled = 0;
  for (const [i, part] of chunk(todo, 100).entries()) {
    const bySrc = {};
    for (const r of part) { const [src, id] = idOf(r).split(":"); (bySrc[src] ||= []).push(id); }
    const q = Object.entries(bySrc).map(([src, ids]) => `((${ids.map(id => `EXT_ID:${id}`).join(" OR ")}) AND SRC:${src})`).join(" OR ");
    const j = await getJson(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=1000&query=${encodeURIComponent(q)}`, { fetchImpl });
    const got = new Map((j.resultList?.result || []).map(x => [`${x.source}:${x.id}`, x]));
    for (const r of part) {
      const x = got.get(idOf(r));
      if (!x) continue;
      const a = String(x.abstractText || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (a) { r.abstract = a; filled++; }
      if (!r.doi && x.doi) r.doi = normDoi(x.doi);
      if (!r.pmcid && x.pmcid) r.pmcid = x.pmcid;
    }
    const done = Math.min((i + 1) * 100, todo.length);
    onProgress?.(`Europe PMC abstracts: ${done} of ${todo.length}`, done, todo.length);
  }
  return filled;
}

// The whole citation search: resolve seeds, backward and/or forward, merge, mark what is already known.
// known: records you already have (the search results), matched by DOI, PMID or OpenAlex id.
export async function citationSearch(seeds, { direction = "both", known = [], europePmc = false, ...opts } = {}) {
  const incomplete = [];
  // OpenAlex refusing the seeds (its daily limit) does not stop a Europe PMC search, which needs no key.
  let works = [], missing = [];
  try { ({ works, missing } = await resolveSeeds(seeds, opts)); }
  catch (e) { if (!europePmc) throw e; incomplete.push({ part: "openalex", error: String(e.message || e) }); }
  const seen = new Map();
  const add = (rec, dir, seedTitle) => {
    const k = rec.doi ? `doi:${rec.doi}` : rec.pmid ? `pmid:${rec.pmid}` : rec.openalex ? `oa:${rec.openalex}` : `t:${rec.title.toLowerCase()}`;
    const cur = seen.get(k);
    if (cur) { cur.via.add(dir); cur.seeds.add(seedTitle); return; }
    seen.set(k, { ...rec, via: new Set([dir]), seeds: new Set([seedTitle]) });
  };
  // A request that fails partway (such as OpenAlex's daily limit without a key) keeps what was found so far, and says
  // where it stopped: "incomplete" lists each part that did not finish. Found in the Modi 2024 reproduction (228 seeds).
  const openAlex = !incomplete.length;   // false: OpenAlex refused the seeds, only Europe PMC below
  if (openAlex && direction !== "forward") { const got = [];
    try { await backward(works, opts, got); } catch (e) { incomplete.push({ part: "backward", error: String(e.message || e), found: got.length }); }
    for (const w of got) add(openAlexToRecord(w), "backward", ""); }
  if (openAlex && direction !== "backward") {
    if (incomplete.length) incomplete.push({ part: "forward", error: "not started", seedsDone: 0, seeds: works.length });
    else { const got = [], state = {};
      try { await forward(works, { ...opts, state }, got); } catch (e) { incomplete.push({ part: "forward", error: String(e.message || e), seedsDone: state.seedsDone, seeds: works.length }); }
      for (const w of got) add(openAlexToRecord(w), "forward", ""); }
  }
  if (europePmc) { const got = [];
    try { await europePmcChase(seeds, { direction, ...opts }, got); } catch (e) { incomplete.push({ part: "europepmc", error: String(e.message || e), found: got.length }); }
    for (const x of got) add(x.record, x.direction, x.seed.title || ""); }
  const kd = new Set(known.map(r => normDoi(r.doi || "")).filter(Boolean)), kp = new Set(known.map(r => String(r.pmid || "")).filter(Boolean));
  const seedKeys = new Set(seeds.flatMap(s => [s.doi && normDoi(s.doi), s.pmid && String(s.pmid)]).filter(Boolean));
  const records = [...seen.values()].map(r => ({ ...r, via: [...r.via].join(" + "),
    status: (r.doi && seedKeys.has(r.doi)) || (r.pmid && seedKeys.has(r.pmid)) ? "seed" : (r.doi && kd.has(r.doi)) || (r.pmid && kp.has(r.pmid)) ? "already in your records" : "new" }));
  // Not part of the search itself: a failure here leaves records without an abstract, which step 3 can still fetch.
  let abstractsError = "";
  if (europePmc) try { await fillAbstracts(records.filter(r => r.status === "new"), opts); }
  catch (e) { abstractsError = String(e.message || e); }
  return { seedsFound: works.length, missing, records, ...(incomplete.length && { incomplete }), ...(abstractsError && { abstractsError }) };
}
