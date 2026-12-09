#!/usr/bin/env node
// Reproduces one review along Sieve's full route: broad search → title/abstract screening → full texts → full-text
// screening, against the review's own eligibility criteria, and compares the result with the review's included studies.
// Same prompts, schemas, full-text conversion and model calls as the app (site/js/prompts.js, llm.js, jats.js).
//
//   node tools/reproduce-full.mjs <review-id> --backend local --base-url http://localhost:18000/v1 --model gemma4-12b [--context 8192]
//   node tools/reproduce-full.mjs <review-id> --backend openai --model gpt-6.1-terra          (key from .env OPENAI_KEY)
//        [--stage tiab|ft|all] [--concurrency 6] [--tag nuc] [--limit 200]
//
// Input:  docs/reproduction/reviews/<id>.json, section full_route (query, period, criteria, stage rules).
// Output: docs/reproduction/runs/<id>/full-<tag>/  records.jsonl (titles/abstracts, local only), tiab.jsonl and ft.jsonl
//         (every AI answer with token use; resumable), texts/ (full texts, local only), comparison.json
//         docs/reproduction/<id>.full-<tag>.md   the report: recall per included study, extra candidates for a person to check
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { call } from "../site/js/llm.js";
import { SYSTEM_SCREEN, screeningPrompt, screeningSchema, sourceBlock, decisionFromCriteria } from "../site/js/prompts.js";
import { jatsToText, jatsHasBody } from "../site/js/jats.js";
import { hashKey } from "../site/js/hash.js";
import { periodClauses } from "../site/js/scan.js";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0];
if (!ID || ID.startsWith("--")) { console.error("usage: node tools/reproduce-full.mjs <review-id> [options] (see the header)"); process.exit(1); }
const BACKEND = opt("backend", "local"), MODEL = opt("model", BACKEND === "local" ? "gemma4-12b" : "gpt-6.1-terra");
const TAG = opt("tag", BACKEND === "local" ? "local" : "openai"), STAGE = opt("stage", "all");
const CONC = Number(opt("concurrency", BACKEND === "local" ? 6 : 4)), LIMIT = Number(opt("limit", 0));
// Prices per 1M tokens, standard tier (developers.openai.com/api/docs/pricing, checked 2026-12-07).
const PRICES = { "gpt-6.1-terra": { input: 1.0, cached: 0.05, output: 5.0 }, "gpt-6-luna": { input: 0.1, cached: 0.01, output: 0.5 }, "gpt-6.2-sol": { input: 2, cached: 0.1, output: 10 }, "gpt-6.2-astra": { input: 8, cached: 0.4, output: 40 } };
// --from <tag>: a second full-text reader. Takes the records, title/abstract decisions and full texts of another run of
// this review (no search, no title/abstract calls) and reads the full texts with this model; --follow keeps reading
// while that run is still going. --max-usd stops starting new calls once the run has cost that much.
const SRC = opt("from", ""), FOLLOW = args.includes("--follow"), MAX_USD = Number(opt("max-usd", 0));
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Request timeouts (AbortSignal.timeout) do not keep node running: with only a stalled download pending, node would exit
// silently with code 0. This interval keeps the process alive until the end, so the timeout fires and the retry runs.
const keepAlive = setInterval(() => {}, 30000);
process.on("exit", code => { if (code === 0 && !finished) console.error("stopped before the end without an error: rerun to continue (every answer is kept)"); });
let finished = false;

const review = JSON.parse(await readFile(`docs/reproduction/reviews/${ID}.json`, "utf8"));
const F = review.full_route;
if (!F) { console.error(`${ID}: no full_route section in the review file`); process.exit(2); }
const OUT = `docs/reproduction/runs/${ID}/full-${TAG}`, SRC_DIR = SRC ? `docs/reproduction/runs/${ID}/full-${SRC}` : "";
const TEXTS = join(SRC_DIR || OUT, "texts");
await mkdir(TEXTS, { recursive: true }); await mkdir(OUT, { recursive: true });
if (SRC && !existsSync(join(SRC_DIR, "records.jsonl"))) { console.error(`--from ${SRC}: no records in ${SRC_DIR}`); process.exit(2); }
const log = async s => { console.log(s); await appendFile(join(OUT, "log.txt"), `${new Date().toISOString()} ${s}\n`); };

// ---------------------------------------------------------------- the model route (as in Models & keys)
let backend;
if (BACKEND === "local") {
  const base = opt("base-url", "http://localhost:11434/v1").replace(/\/$/, "");
  const m = await fetch(`${base}/models`).then(r => r.json()).catch(e => ({ error: e.message }));
  const info = (m.data || []).find(x => x.id === MODEL);
  if (!info) { console.error(`local server ${base}: ${m.error || `model ${MODEL} not found`}`); process.exit(2); }
  backend = { id: "full-local", label: "Local server", kind: "compatible", baseUrl: base, model: MODEL, apiKey: "", contextTokens: Number(opt("context", 0)) || Number(info.max_model_len) || 0 };
} else {
  const env = existsSync(".env") ? await readFile(".env", "utf8") : "";
  const key = process.env.OPENAI_KEY || process.env.OPENAI_API_KEY || (env.match(/^OPENAI(?:_API)?_KEY\s*=\s*"?([^"\n]+)"?/m) || [])[1];
  if (!key) { console.error("no OpenAI key (OPENAI_KEY in .env)"); process.exit(2); }
  backend = { id: "full-openai", label: "OpenAI", kind: "openai", model: MODEL, apiKey: key.trim() };
}

// ---------------------------------------------------------------- 1 search (PubMed, E-utilities)
const E = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
const eget = async (path, params, tries = 4) => {
  const u = `${E}${path}?${new URLSearchParams({ tool: "sieve-reproduction", ...params })}`;
  for (let i = 1; ; i++) { try { const r = await fetch(u, { signal: AbortSignal.timeout(120000) }); if (r.ok) return r.text(); throw new Error(`HTTP ${r.status}`); } catch (e) { if (i >= tries) throw e; await sleep(2000 * i); } }
};
const decode = s => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const tag1 = (x, t) => decode((x.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "");
function parseArticle(x) {
  const pmid = tag1(x, "PMID");
  const abs = [...x.matchAll(/<AbstractText\b([^>]*)>([\s\S]*?)<\/AbstractText>/g)].map(m => { const l = (m[1].match(/Label="([^"]*)"/) || [])[1]; return `${l ? `${l}: ` : ""}${decode(m[2])}`; }).join(" ");
  const first = x.match(/<Author\b[^>]*>[\s\S]*?<LastName>([\s\S]*?)<\/LastName>[\s\S]*?(?:<Initials>([\s\S]*?)<\/Initials>)?/);
  return { rid: pmid, pmid, title: tag1(x, "ArticleTitle"), abstract: abs, year: (x.match(/<PubDate>[\s\S]*?<Year>(\d{4})/) || x.match(/<Year>(\d{4})/) || [])[1] || "",
    authors: first ? `${decode(first[1])} ${decode(first[2] || "")} et al.`.trim() : "", journal: tag1(x, "ISOAbbreviation") || tag1(x, "Title"),
    doi: (x.match(/<ArticleId IdType="doi">([^<]+)</) || [])[1] || "", pmcid: (x.match(/<ArticleId IdType="pmc">([^<]+)</) || [])[1] || "",
    lang: [...x.matchAll(/<Language>([^<]+)</g)].map(m => m[1]), pubtypes: [...x.matchAll(/<PublicationType\b[^>]*>([^<]+)</g)].map(m => m[1]) };
}
const pc = periodClauses(F.period);
const term = `(${F.pubmed_query})${pc ? ` AND ${pc.pubmed}` : ""}`;
const recFile = join(SRC_DIR || OUT, "records.jsonl");
let records;
if (existsSync(recFile)) records = (await readFile(recFile, "utf8")).split("\n").filter(Boolean).map(JSON.parse);
else {
  const s = JSON.parse(await eget("esearch.fcgi", { db: "pubmed", retmode: "json", usehistory: "y", retmax: "0", term })).esearchresult;
  await log(`search: ${s.count} PubMed records · ${term}`);
  records = [];
  for (let start = 0; start < Number(s.count); start += 200) {
    const xml = await eget("efetch.fcgi", { db: "pubmed", retmode: "xml", query_key: s.querykey, WebEnv: s.webenv, retstart: String(start), retmax: "200" });
    records.push(...[...xml.matchAll(/<PubmedArticle>[\s\S]*?<\/PubmedArticle>/g)].map(m => parseArticle(m[0])));
    await sleep(350);
  }
  await writeFile(recFile, records.map(r => JSON.stringify(r)).join("\n") + "\n");
}
await log(`records: ${records.length} (${recFile}, local only)`);

// ---------------------------------------------------------------- the project as Sieve holds it
const project = stageRules => ({ protocol: { question: review.question_for_sieve, review_type: review.type, purpose: review.purpose }, criteria: F.criteria, screening_rules: stageRules });
const usage = { calls: 0, input: 0, cached: 0, output: 0, trimmed: 0 };
const price = BACKEND === "local" ? { input: 0, cached: 0, output: 0 } : PRICES[MODEL];
if (BACKEND !== "local" && !price) { console.error(`no verified price for ${MODEL}: add it to PRICES first`); process.exit(2); }
const spent = () => ((usage.input - usage.cached) * price.input + usage.cached * price.cached + usage.output * price.output) / 1e6;
let budgetSaid = false;
const addUsage = (u = {}, trimmed) => { usage.calls++; usage.input += u.input_tokens ?? u.prompt_tokens ?? 0; usage.cached += u.input_tokens_details?.cached_tokens ?? u.prompt_tokens_details?.cached_tokens ?? 0; usage.output += u.output_tokens ?? u.completion_tokens ?? 0; if (trimmed) usage.trimmed++; };

async function screen(stage, recs, rules, textOf, onRow = () => {}) {
  const file = join(OUT, `${stage}.jsonl`);
  const done = new Map(existsSync(file) ? (await readFile(file, "utf8")).split("\n").filter(Boolean).map(JSON.parse).map(a => [a.key, a]) : []);
  const p = project(rules), schema = screeningSchema(p);
  const todo = [], out = new Map();
  for (const r of recs) {
    const text = textOf ? textOf(r) : "";
    const prompt = screeningPrompt(p, [{ source: sourceBlock(r, text, 40000) }]);
    // the context size is part of the key: a full text read in 8k tokens is a different input than one read in 32k
    const key = hashKey(`${stage}\n${MODEL}\n${stage === "ft" ? `ctx ${backend.contextTokens || "full"}\n` : ""}${SYSTEM_SCREEN}\n${JSON.stringify(schema)}\n${prompt}`);
    if (done.has(key)) { out.set(r.rid, done.get(key)); onRow(r, done.get(key)); } else todo.push({ r, prompt, key });
  }
  await log(`${stage}: ${recs.length} papers, ${out.size} answered earlier, ${todo.length} to screen with ${MODEL} (${CONC} at a time)`);
  let n = 0, errors = 0; const t0 = Date.now();
  const worker = async () => {
    for (let it; (it = todo.shift());) {
      if (MAX_USD && spent() >= MAX_USD) { if (!budgetSaid) { budgetSaid = true; await log(`budget of $${MAX_USD} reached ($${spent().toFixed(2)}): no new calls; rerun with a higher --max-usd to continue`); } todo.length = 0; break; }
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const t = Date.now();
          const a = await call(backend, { system: SYSTEM_SCREEN, prompt: it.prompt, schema, name: "screening" });
          addUsage(a.usage, a.trimmed);
          const d = decisionFromCriteria(p, a.json);
          const row = { key: it.key, rid: it.r.rid, stage, model: a.model || MODEL, ms: Date.now() - t, decision: d.decision, model_decision: d.changed, checks: a.json?.checks, criteria: a.json?.criteria, failed: a.json?.failed_criteria,
            reason: a.json?.primary_exclusion_reason, evidence: a.json?.eligibility_evidence, note: a.json?.screening_note, human: a.json?.needs_human_review, usage: a.usage, trimmed: a.trimmed || null };
          out.set(it.r.rid, row); await appendFile(file, JSON.stringify(row) + "\n"); onRow(it.r, row);
          break;
        } catch (e) { if (attempt === 3) { errors++; await log(`  ${stage} ${it.r.rid}: ${e.message}`); } else await sleep(3000 * attempt); }
      }
      if (++n % 100 === 0) await log(`  ${stage}: ${n}/${todo.length + n} · ${((Date.now() - t0) / n / 1000 * CONC).toFixed(1)} s per paper per lane`);
    }
  };
  await Promise.all(Array.from({ length: CONC }, worker));
  await log(`${stage}: done in ${((Date.now() - t0) / 60000).toFixed(1)} min · ${errors} errors`);
  return out;
}

// ---------------------------------------------------------------- 3 full texts (Europe PMC open access, then PMC), as the app does
// A paper with a PMC id (from PubMed) is read from NCBI first; Europe PMC finds the PMC id for the rest and serves its
// open-access XML. Only a lookup that worked and found nothing is remembered as "none": a timeout is retried next run.
const epmc = { fails: 0, pausedUntil: 0 };
async function fullText(r) {
  const f = join(TEXTS, `${r.rid}.txt`), miss = join(TEXTS, `${r.rid}.none`);
  if (existsSync(f)) return { text: await readFile(f, "utf8"), source: "cached" };
  if (existsSync(miss)) return { text: "", source: "none" };
  const pmc = async id => { const xml = await eget("efetch.fcgi", { db: "pmc", id: id.replace(/^PMC/i, ""), retmode: "xml" }); return jatsHasBody(xml) ? jatsToText(xml) : ""; };
  let text = "", source = "", failed = false;
  if (r.pmcid) { try { text = await pmc(r.pmcid); source = "pmc"; } catch { failed = true; } }
  if (!text && Date.now() < epmc.pausedUntil) failed = true;   // Europe PMC is not answering: retried on the next run
  else if (!text) {
    try {
      const q = r.doi ? `DOI:"${r.doi}"` : `EXT_ID:${r.pmid} AND SRC:MED`;
      const hit = (await (await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&query=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(45000) })).json()).resultList?.result?.[0];
      if (hit?.pmcid && hit.isOpenAccess === "Y") {
        const x = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/${hit.pmcid}/fullTextXML`, { signal: AbortSignal.timeout(45000) });
        if (x.ok) { const xml = await x.text(); if (jatsHasBody(xml)) { text = jatsToText(xml); source = "europepmc"; } }
      }
      if (!text && hit?.pmcid && hit.pmcid !== r.pmcid) { text = await pmc(hit.pmcid); source = "pmc"; }
      epmc.fails = 0;
    } catch {
      failed = true;
      if (++epmc.fails >= 3) { epmc.pausedUntil = Date.now() + 10 * 60000; epmc.fails = 0; log("  Europe PMC is not answering: skipped for 10 minutes (those papers are retried on the next run)"); }
    }
  }
  // A record without a body, or with only a few paragraphs (PMC sometimes serves the abstract alone), is not a full text.
  if (text.length >= 4000) { await writeFile(f, text); return { text, source }; }
  if (!failed) await writeFile(miss, "");
  return { text: "", source: failed ? "error" : "none" };
}
// ---------------------------------------------------------------- 2 title/abstract screening
const included = review.included.filter(s => s.pmid).map(s => ({ ...s, pmid: String(s.pmid) }));
const pool = LIMIT ? [...records.filter(r => included.some(s => s.pmid === r.pmid)), ...records.filter(r => !included.some(s => s.pmid === r.pmid)).slice(0, LIMIT)] : records;
let ft = new Map(), tiab, kept;
const texts = new Map(), fetchQ = [], fetchStats = { done: 0, failed: 0 };
let pumping = null;
const pump = async () => {
  for (let r; (r = fetchQ.shift());) {
    const t = await fullText(r);
    if (t.text) texts.set(r.rid, t.text); if (t.source === "error") fetchStats.failed++;
    if (++fetchStats.done % 100 === 0) await log(`  full texts: ${fetchStats.done} looked up, ${texts.size} found`);
    await sleep(120);
  }
  pumping = null;
};
const enqueue = r => { if (STAGE === "tiab") return; fetchQ.push(r); pumping ||= Promise.all([pump(), pump()]); };
const keepNow = d => d === "Include" || d === "Unclear", keep = keepNow;
if (SRC) {
  // Read what the other run has decided and fetched so far; with --follow, again every 2 minutes until it has finished
  // fetching (its log then has the "full texts: N of M" line).
  const srcDecisions = async () => new Map((await readFile(join(SRC_DIR, "tiab.jsonl"), "utf8").catch(() => "")).split("\n").filter(Boolean).map(JSON.parse).map(a => [a.rid, a]));
  await log(`second reader: ${MODEL} reads the full texts kept by run "${SRC}"${FOLLOW ? ", following it while it runs" : ""}${MAX_USD ? ` · budget $${MAX_USD}` : ""}`);
  for (;;) {
    const srcDone = /full texts: \d+ of \d+ kept/.test(await readFile(join(SRC_DIR, "log.txt"), "utf8").catch(() => ""));
    tiab = await srcDecisions();
    kept = pool.filter(r => keep(tiab.get(r.rid)?.decision));
    for (const r of kept) if (!texts.has(r.rid) && existsSync(join(TEXTS, `${r.rid}.txt`))) texts.set(r.rid, await readFile(join(TEXTS, `${r.rid}.txt`), "utf8"));
    ft = await screen("ft", kept.filter(r => texts.has(r.rid)), F.rules_ft, r => texts.get(r.rid));
    if (srcDone || !FOLLOW || budgetSaid) break;
    await sleep(120000);
  }
} else {
tiab = await screen("tiab", pool, F.rules_tiab, null, (r, row) => { if (keepNow(row.decision)) enqueue(r); });
kept = pool.filter(r => keep(tiab.get(r.rid)?.decision));
}
await log(`title/abstract: kept ${kept.length} of ${pool.length}; included studies kept ${included.filter(s => keep(tiab.get(s.pmid)?.decision)).length} of ${included.filter(s => tiab.has(s.pmid)).length} found`);

if (STAGE !== "tiab" && !SRC) {
  while (pumping || fetchQ.length) { await (pumping || sleep(200)); }
  await log(`full texts: ${texts.size} of ${kept.length} kept papers (PMC or Europe PMC open access)${fetchStats.failed ? ` · ${fetchStats.failed} lookups failed (network), retried on the next run` : ""}`);
  ft = await screen("ft", kept.filter(r => texts.has(r.rid)), F.rules_ft, r => texts.get(r.rid));
}

// ---------------------------------------------------------------- 4 comparison with the review
const inPool = new Set(pool.map(r => r.rid));
const rows = included.map(s => {
  const t = tiab.get(s.pmid), f = ft.get(s.pmid);
  return { study: `${s.first_author} ${s.year}`, pmid: s.pmid, found: inPool.has(s.pmid), tiab: t?.decision || "–", text: texts.has(s.pmid), ft: f?.decision || "–",
    failed: [...(f?.failed || t?.failed || [])].filter(x => (f || t).criteria?.[x.criterion] === "No").map(x => `${x.criterion}: “${x.evidence_quote}”`).join("; ") };
});
const extra = [...ft.values()].filter(a => a.decision === "Include" && !included.some(s => s.pmid === a.rid)).map(a => ({ ...a, rec: records.find(r => r.rid === a.rid) }));
const unclear = [...ft.values()].filter(a => a.decision === "Unclear" && !included.some(s => s.pmid === a.rid)).length;
const cost = spent();
const count = k => rows.filter(k).length, n = rows.length;
const comparison = { id: ID, tag: TAG, model: MODEL, backend: BACKEND, context_tokens: backend.contextTokens || null, date: new Date().toISOString().slice(0, 10), query: term,
  records: records.length, screened: pool.length, kept_tiab: kept.length, full_texts: texts.size, included_ft: [...ft.values()].filter(a => a.decision === "Include").length,
  recall: { found: count(r => r.found), tiab: count(r => keep(r.tiab)), text: count(r => r.text), ft: count(r => r.ft === "Include"), ft_or_unclear: count(r => keep(r.ft)), of: n },
  usage, cost_usd: cost === null ? null : Number(cost.toFixed(4)), rows, extra: extra.map(a => ({ pmid: a.rid, title: a.rec?.title, evidence: a.evidence })) };
await writeFile(join(OUT, "comparison.json"), JSON.stringify(comparison, null, 1));

const md = `# Full-route reproduction: ${review.citation}

Sieve's full route (broad search → AI title/abstract screening → open full texts → AI full-text screening) against the
review's own eligibility criteria, ${MODEL} (${BACKEND === "local" ? `local server${backend.contextTokens ? `, ${backend.contextTokens}-token context` : ""}` : "OpenAI API"}), run ${comparison.date}.
**Unverified: no person has checked the AI's decisions.**

| | |
|---|---|
| Search | PubMed, ${records.length} records${LIMIT ? ` (screened: the review's studies + ${LIMIT} others, a trial run)` : ""} · ${pc?.label || ""} |
| Kept at title/abstract | ${kept.length} |
| Open full texts | ${texts.size} of ${kept.length} |
| Included at full text | ${comparison.included_ft}${unclear ? ` (+ ${unclear} unclear, for a person)` : ""} |
| Run | ${usage.calls} AI calls${usage.trimmed ? ` (${usage.trimmed} with the full text shortened to fit the context)` : ""} · ${usage.input.toLocaleString()} input · ${usage.output.toLocaleString()} output tokens · ${cost === null ? "cost unknown" : `$${cost.toFixed(2)}`} |

## The review's included studies (${n} with a PMID)

| Stage | |
|---|---|
| In the search | ${comparison.recall.found}/${n} |
| Kept at title/abstract | ${comparison.recall.tiab}/${n} |
| Open full text | ${comparison.recall.text}/${n} |
| Included at full text | ${comparison.recall.ft}/${n} (Include or Unclear: ${comparison.recall.ft_or_unclear}/${n}) |

| Study | In search | Title/abstract | Full text | Full-text decision | Criteria judged not met |
|---|---|---|---|---|---|
${rows.map(r => `| ${r.study} (PMID ${r.pmid}) | ${r.found ? "yes" : "no"} | ${r.tiab} | ${r.text ? "yes" : "no"} | ${r.ft} | ${r.failed.replace(/\|/g, "/")} |`).join("\n")}

## Included by the AI but not by the review: candidates for a person to check

These meet the review's criteria according to the AI. Each is either an AI error or a study the review missed.

| PMID | Title | AI's evidence |
|---|---|---|
${extra.map(a => `| ${a.rid} | ${(a.rec?.title || "").replace(/\|/g, "/")} | ${(a.evidence || "").replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 400)} |`).join("\n") || "| – | none | |"}

## Protocol

Criteria (from the review's eligibility): ${F.criteria.map(c => `**${c.label}**: ${c.description}`).join(" · ")}

Title/abstract rule: ${F.rules_tiab}

Full-text rule: ${F.rules_ft}

Deviations from the review: ${(F.deviations || []).map(x => `\n* ${x}`).join("")}

Calibration of the criteria wording on a pilot sample: ${(F.calibration || ["none"]).map(x => `\n* ${x}`).join("")}

Files: \`${OUT}/\` (records and full texts local only; tiab.jsonl and ft.jsonl hold every AI answer).
`;
await writeFile(`docs/reproduction/${ID}.full-${TAG}.md`, md);
await log(`recall: search ${comparison.recall.found}/${n}, title/abstract ${comparison.recall.tiab}/${n}, full text ${comparison.recall.text}/${n}, included ${comparison.recall.ft}/${n} · extra candidates ${extra.length} · ${cost === null ? "" : `$${cost.toFixed(2)}`}`);
await log(`report: docs/reproduction/${ID}.full-${TAG}.md`);
finished = true; clearInterval(keepAlive);
