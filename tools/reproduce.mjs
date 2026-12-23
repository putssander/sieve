#!/usr/bin/env node
// Reproduction run: one published review, replayed through Sieve's own interface in headless Chrome.
// From the home page it types the review's question, picks its purpose and review type, clicks "Quick scan first",
// sets the review's search period and runs auto mode with an OpenAI model. Then it compares the run with the review.
//
//   node tools/reproduce.mjs <review-id> [--model gpt-6.1-terra] [--concurrency 3] [--timeout-min 90] [--tag openai]
//   node tools/reproduce.mjs <review-id> --backend local --base-url http://nuc.local:11434/v1 --model gemma4:12b --tag nuc [--context 8192] [--cors-relay]
// --backend local uses Sieve's own route for any OpenAI-compatible server (Ollama, LM Studio, vLLM): nothing leaves
// your network except the database searches (PubMed, Europe PMC, open-access full texts). --tag keeps runs of the
// same review apart (runs/<review-id>/<tag>/, docs/reproduction/<review-id>.<tag>.md, repro-<review-id>-<tag>).
//
// Input:  docs/reproduction/reviews/<review-id>.json (question, period, included studies, conclusion; see README)
// Output: docs/reproduction/runs/<review-id>/
//           network.jsonl   every request and response of the page (API keys removed). Git-ignored: it holds
//                           abstracts, full texts and prompts with them.
//           project.json    the Sieve project after the run (git-ignored, same reason)
//           log.txt         the auto-mode log and page errors
//           comparison.json what was found, kept and cited per included study, cost, timing
//           recording.json  the run's IDs and AI answers (unchecked: not added to the public examples)
//         docs/reproduction/<review-id>.md                 the report
// The OpenAI key comes from OPENAI_KEY or OPENAI_API_KEY in the environment or in .env; it is never printed.
import { readFile, writeFile, mkdir, mkdtemp, rm, appendFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { periodClauses } from "../site/js/scan.js";

const args = process.argv.slice(2);
const ID = args.find(a => !a.startsWith("--"));
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
if (!ID) { console.error("usage: node tools/reproduce.mjs <review-id> [--model gpt-6.1-terra]"); process.exit(2); }
const BACKEND = opt("backend", "openai"), BASE_URL = opt("base-url", "http://localhost:11434/v1");
const MODEL = opt("model", BACKEND === "local" ? "gemma4:12b" : "gpt-6.1-terra"), CONC = Number(opt("concurrency", BACKEND === "local" ? 1 : 3));
const TIMEOUT = Number(opt("timeout-min", BACKEND === "local" ? 600 : 90)) * 60000, TAG = opt("tag", BACKEND === "local" ? "local" : "openai");
// USD per 1M tokens (standard tier, short context), checked on the provider's pricing page 2026-12-07.
const PRICES = { "gpt-6.1-terra": { input: 1.0, cached: 0.05, output: 5.0 }, "gpt-6-luna": { input: 0.1, cached: 0.01, output: 0.5 },
  "gpt-6.2-sol": { input: 2.0, cached: 0.1, output: 10.0 }, "gpt-6.1-sol": { input: 2.0, cached: 0.1, output: 10.0 } };

const REPO = new URL("..", import.meta.url).pathname;
const review = JSON.parse(await readFile(join(REPO, "docs/reproduction/reviews", `${ID}.json`), "utf8"));
const OUT = join(REPO, "docs/reproduction/runs", ID, TAG), RID = `${ID}-${TAG}`;
await mkdir(OUT, { recursive: true });
const env = existsSync(join(REPO, ".env")) ? Object.fromEntries((await readFile(join(REPO, ".env"), "utf8")).split(/\r?\n/)
  .map(l => l.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter(Boolean).map(m => [m[1], m[2]])) : {};
const KEY = process.env.OPENAI_KEY || process.env.OPENAI_API_KEY || env.OPENAI_KEY || env.OPENAI_API_KEY;
if (BACKEND === "openai" && !KEY) { console.error("No OpenAI key: set OPENAI_KEY in .env or the environment"); process.exit(2); }
let CONTEXT = 0;
if (BACKEND === "local") {   // fail early when the server is not reachable or lacks the model
  const m = await fetch(`${BASE_URL.replace(/\/$/, "")}/models`).then(r => r.json()).catch(e => ({ error: e.message }));
  if (m.error || !(m.data || []).some(x => x.id === MODEL)) { console.error(`local server ${BASE_URL}: ${m.error || `model ${MODEL} not found (has: ${(m.data || []).map(x => x.id).join(", ")})`}`); process.exit(2); }
  CONTEXT = Number(opt("context", 0)) || Number((m.data || []).find(x => x.id === MODEL)?.max_model_len) || 0;
  console.log(`local server ${BASE_URL}: ${MODEL}, context ${CONTEXT ? `${CONTEXT} tokens` : "unknown (pass --context for Ollama)"}`);
}

// A search date given as a month or year ("2016-02") means its last day. Counted by the date records were added to
// each database, so the run sees what the databases held on the review's search date (--period-basis published
// counts by publication date instead).
const endOf = d => { const s = String(d || ""); if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; if (/^\d{4}-\d{2}$/.test(s)) { const [y, m] = s.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); } return /^\d{4}$/.test(s) ? `${s}-12-31` : ""; };
const startOf = d => { const s = String(d || ""); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : /^\d{4}-\d{2}$/.test(s) ? `${s}-01` : /^\d{4}$/.test(s) ? `${s}-01-01` : ""; };
const period = { from: startOf(review.search?.period_from), to: endOf(review.search?.date_searched || review.search?.date_searched_assumed), basis: opt("period-basis", "added") === "published" ? "" : "added" };
const draft = { question: review.question_for_sieve, purpose: review.purpose || "answer", type: review.type };
console.log(`${ID}: ${draft.question}\n  ${draft.purpose} · ${draft.type} · period ${period.from || "start"} → ${period.to || "now"} · ${MODEL}`);

// ---------------------------------------------------------------- server, browser, network log
// --cors-relay: for a server started without CORS for this page (vLLM without --allowed-origins), forward the
// browser's calls through this process, which adds the CORS headers; the server itself is left untouched.
let AI_URL = BASE_URL;
if (BACKEND === "local" && process.argv.includes("--cors-relay")) {
  const target = new URL(BASE_URL.replace(/\/$/, ""));
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "GET, POST, OPTIONS" };
  const relay = createServer(async (req, res) => {
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    const body = []; for await (const c of req) body.push(c);
    try {
      const r = await fetch(`${target.origin}${req.url}`, { method: req.method, headers: { "content-type": req.headers["content-type"] || "application/json" }, body: req.method === "GET" ? undefined : Buffer.concat(body) });
      res.writeHead(r.status, { ...cors, "content-type": r.headers.get("content-type") || "application/json" });
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { res.writeHead(502, cors); res.end(JSON.stringify({ error: { message: `relay: ${e.message}` } })); }
  });
  const rp = 18100 + Math.floor(Math.random() * 90);
  await new Promise(ok => relay.listen(rp, "127.0.0.1", ok));
  relay.unref();
  AI_URL = `http://127.0.0.1:${rp}${target.pathname}`;
  console.log(`CORS relay ${AI_URL} → ${BASE_URL}`);
}
const PORT = 8600 + Math.floor(Math.random() * 90), DEBUG = 9600 + Math.floor(Math.random() * 90), BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
const profile = await mkdtemp(join(tmpdir(), "sieve-repro-"));
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1400,1000", "about:blank"], { stdio: "ignore" });
const finish = async code => { chrome.kill(); server.kill(); await new Promise(r => setTimeout(r, 400)); await rm(profile, { recursive: true, force: true }).catch(() => {}); process.exit(code); };
for (let i = 0; i < 80; i++) { if (await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false)) break; await new Promise(r => setTimeout(r, 250)); }
const page = (await (await fetch(`http://localhost:${DEBUG}/json/list`)).json()).find(t => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.addEventListener("open", r, { once: true }));
let seq = 0; const waiting = new Map(), errors = [], reqs = new Map();
const NETLOG = join(OUT, "network.jsonl"), LOG = join(OUT, "log.txt");
await writeFile(NETLOG, ""); await writeFile(LOG, `${new Date().toISOString()} ${ID} · ${MODEL}\n`);
const log = async line => { console.log(line); await appendFile(LOG, `${line}\n`); };
const SECRET = /^(authorization|x-api-key|cookie|openai-organization)$/i;
const clean = headers => Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, SECRET.test(k) ? "<removed>" : v]));
const scrub = s => (typeof s === "string" && KEY ? s.split(KEY).join("<removed>") : s);
const send = (method, params = {}) => new Promise(r => { const i = ++seq; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.addEventListener("message", async e => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
  const P = m.params || {};
  if (m.method === "Runtime.exceptionThrown") errors.push(P.exceptionDetails.exception?.description || P.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && P.type === "error") errors.push(P.args.map(a => a.value || a.description).join(" "));
  if (m.method === "Network.requestWillBeSent") {
    const u = P.request.url;
    if (u.startsWith(BASE) || u.startsWith("data:") || P.request.method === "OPTIONS") return;
    reqs.set(P.requestId, { t: new Date(P.wallTime * 1000).toISOString(), method: P.request.method, url: scrub(u), headers: clean(P.request.headers),
      body: scrub(P.request.postData), hasBody: !!P.request.hasPostData, start: P.timestamp });
  }
  if (m.method === "Network.responseReceived" && reqs.has(P.requestId)) Object.assign(reqs.get(P.requestId), { status: P.response.status, mime: P.response.mimeType });
  if ((m.method === "Network.loadingFinished" || m.method === "Network.loadingFailed") && reqs.has(P.requestId)) {
    const r = reqs.get(P.requestId); reqs.delete(P.requestId);
    r.ms = Math.round((P.timestamp - r.start) * 1000); delete r.start;
    if (m.method === "Network.loadingFailed") r.error = P.errorText;
    else {
      if (r.hasBody && !r.body) r.body = scrub((await send("Network.getRequestPostData", { requestId: P.requestId })).result?.postData);
      const b = (await send("Network.getResponseBody", { requestId: P.requestId })).result;
      if (b) r.response = b.base64Encoded ? `<binary ${Math.round(b.body.length * 0.75)} bytes>` : scrub(b.body);
    }
    delete r.hasBody;
    await appendFile(NETLOG, `${JSON.stringify(r)}\n`);
  }
});
const js = async (expr, timeout = 120000) => {
  const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, timeout });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result.result.value;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable", { maxPostDataSize: 4 * 1024 * 1024 });

// ---------------------------------------------------------------- the model route, as a person sets it in Models & keys
await send("Page.navigate", { url: `${BASE}/#/settings` }); await sleep(1500);
await js(BACKEND === "local"
  ? `const S = await import("/js/store.js"); const s = S.getSettings();
    s.backends = s.backends.filter(x => x.id !== "repro-local");
    s.backends.push({ id: "repro-local", label: "Local server", kind: "compatible", baseUrl: ${JSON.stringify(AI_URL)}, model: ${JSON.stringify(MODEL)}, apiKey: "", concurrency: ${CONC}, contextTokens: ${CONTEXT} });
    s.activeBackend = "repro-local"; S.setSettings(s); return true;`
  : `const S = await import("/js/store.js"); const s = S.getSettings();
    const b = s.backends.find(x => x.kind === "openai"); Object.assign(b, { apiKey: ${JSON.stringify(KEY)}, model: ${JSON.stringify(MODEL)}, modelChosen: true, concurrency: ${CONC} });
    s.activeBackend = b.id; S.setSettings(s); return true;`);

// ---------------------------------------------------------------- home: question, purpose, type, quick scan
await send("Page.navigate", { url: `${BASE}/#/` }); await sleep(2000);
const startHash = await js(`
  const wait = async (sel, n = 40) => { for (let i = 0; i < n; i++) { const el = document.querySelector(sel); if (el) return el; await new Promise(r => setTimeout(r, 250)); } throw new Error("not found: " + sel); };
  document.querySelector('.example-control[aria-pressed="true"]')?.click();          // pause the rotating examples
  const q = await wait(".question-first textarea");
  q.focus(); q.value = ${JSON.stringify(draft.question)}; q.dispatchEvent(new Event("input", { bubbles: true }));
  (await wait('[data-purpose="${draft.purpose}"]')).click();
  await new Promise(r => setTimeout(r, 300));
  (await wait('[data-type-card="${draft.type}"]')).click();                         // the review type: its details under "What Sieve supports" …
  (await wait('[data-use-type="${draft.type}"]')).click();                          // … and "Use this type for my question"
  await new Promise(r => setTimeout(r, 500));
  const scan = [...document.querySelectorAll(".review-start-actions button")].find(b => /Quick scan first/.test(b.textContent));
  if (!scan) throw new Error("no 'Quick scan first' button");
  scan.click();
  for (let i = 0; i < 40 && !/\\/scan$/.test(location.hash); i++) await new Promise(r => setTimeout(r, 250));
  return location.hash;`);
const PID = startHash.match(/#\/p\/([^/]+)\/scan/)?.[1];
if (!PID) { await log(`did not reach the scan page (${startHash})`); await finish(1); }
await log(`project ${PID}: question typed on the home page, purpose ${draft.purpose}, type ${draft.type}, quick scan opened`);

// ---------------------------------------------------------------- scan page: search period and auto mode
// The period fields sit in the auto-mode card (before the run) and in the search stage; both store p.scan.period.
for (const [k, v] of Object.entries(period)) {
  if (!v) continue;
  await js(`for (let i = 0; i < 40 && !document.querySelector('.auto-card [data-period="${k}"]'); i++) await new Promise(r => setTimeout(r, 250));
    const card = document.querySelector(".auto-card"); card.open = true;
    const el = card.querySelector('[data-period="${k}"]'); if (!el) throw new Error("no period field ${k} in the auto-mode card");
    el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event("change", { bubbles: true })); return true;`);
  await sleep(800);
}
const reviewType = await js(`const S = await import("/js/store.js"); const p = await S.loadProject(${JSON.stringify(PID)}); return [p.protocol.review_type, p.protocol.purpose, p.protocol.question, JSON.stringify(p.scan.period)];`);
await log(`saved on the project: type ${reviewType[0]}, purpose ${reviewType[1]}, period ${reviewType[3]}`);
await js(`const card = document.querySelector(".auto-card"); card.open = true;
  const b = [...card.querySelectorAll("button")].find(x => /Run auto mode/.test(x.textContent)); if (!b) throw new Error("no Run auto mode button"); b.click(); return true;`);
await log("auto mode started");

const t0 = Date.now(); let seen = 0, idle = 0, state;
for (;;) {
  await sleep(10000);
  state = await js(`const S = await import("/js/store.js"); const p = await S.loadProject(${JSON.stringify(PID)});
    const lines = [...document.querySelectorAll(".auto-log > div")].map(d => d.textContent).reverse();
    const running = [...document.querySelectorAll(".auto-card button")].some(b => /^Stop$/.test(b.textContent.trim()) && !b.disabled);
    return { finished: p.auto?.finished || null, autoError: p.auto?.error?.message || null, calls: p.auto?.recording?.calls?.length || 0, records: p.records.length, lines, running, hash: location.hash };`).catch(e => ({ error: e.message }));
  if (state.error) { await log(`(poll: ${state.error})`); continue; }
  if (state.lines.length < seen) seen = 0;                       // the card was drawn again: its log starts over
  for (const l of state.lines.slice(seen)) await log(`  · ${l}`);
  seen = state.lines.length;
  idle = state.running ? 0 : idle + 1;
  if (state.finished && !state.running) break;
  if (idle >= 3) { await log(`auto mode is no longer running and did not finish${state.autoError ? `: ${state.autoError}` : ""}`); if (state.autoError) errors.push(`auto mode: ${state.autoError}`); break; }
  if (Date.now() - t0 > TIMEOUT) { await log("timeout: stopping auto mode"); await js(`[...document.querySelectorAll(".auto-card button")].find(b => /^Stop$/.test(b.textContent.trim()))?.click(); return true;`); break; }
}
const minutes = (Date.now() - t0) / 60000;
await log(`auto mode ${state.finished ? "finished" : "stopped"} after ${minutes.toFixed(1)} min · ${state.calls} AI calls · ${state.records} records`);
for (const e of errors) await log(`page error: ${e}`);

// ---------------------------------------------------------------- results, recording, comparison (in the page, with the app's own functions)
// The project first, so a fault in the comparison below never loses the run.
await writeFile(join(OUT, "project.json"), await js(`const S = await import("/js/store.js"); return S.exportProject(await S.loadProject(${JSON.stringify(PID)}));`, 300000));
let res;
try { res = await js(`
  const S = await import("/js/store.js"), V = await import("/js/views/scan.js"), R = await import("/js/views/records.js"), A = await import("/js/auto.js"), SC = await import("/js/scan.js");
  const p = await S.loadProject(${JSON.stringify(PID)});
  const ref = ${JSON.stringify(review.included || [])};
  const norm = t => String(t || "").toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const sel = V.scanSelected(p), selIds = new Set(sel.map(r => r.rid));
  const hasText = rid => p.fulltext[rid] && !p.fulltext[rid].failed;
  const cited = new Set((p.scan.summary?.findings || []).flatMap(f => (f.paper_ids || []).map(String)));
  const rows = ref.map(s => {
    const r = p.records.find(x => (s.pmid && x.pmid === String(s.pmid)) || (s.doi && x.doi && x.doi.toLowerCase() === String(s.doi).toLowerCase()) || (norm(s.title).length > 20 && norm(x.title) === norm(s.title)));
    const main = r?.duplicate_of ? p.records.find(x => x.rid === r.duplicate_of) || r : r;
    const ai = main ? V.aiTA(p, main) : null;
    return { ...s, found: !!main, rid: main?.rid || null, source: main?.source || null, ai_decision: ai?.decision || null,
      ai_failed: (ai?.failed_criteria || []).map(f => f.criterion), kept: !!main && selIds.has(main.rid), full_text: !!main && hasText(main.rid), cited: !!main && cited.has(main.rid) };
  });
  const stats = { records: R.active(p).length, included: sel.length, texts: sel.filter(r => hasText(r.rid)).length };
  const recording = A.recordingFile(p, { id: "repro-${RID}", name: ${JSON.stringify(`Reproduction · ${review.type} (${review.era}) · ${MODEL}`)}, stats });
  const q = SC.scanQueries(p);
  return { rows, stats, recording, queries: q, criteria: p.criteria.map(c => ({ id: c.id, label: c.label, description: c.description })),
    blocks: p.search.blocks.map(b => ({ label: b.label, terms: b.terms })), search: p.scan.search ? { date: p.scan.search.date, pubmed: { count: p.scan.search.pubmed.count, fetched: p.scan.search.pubmed.fetched }, europepmc: { count: p.scan.search.europepmc.count, fetched: p.scan.search.europepmc.fetched } } : null,
    summary: p.scan.summary ? { answer: p.scan.summary.answer, findings: p.scan.summary.findings, agreement: p.scan.summary.agreement, gaps: p.scan.summary.gaps } : null,
    limits: SC.scanLimits(p, V.facts(p, await V.loadTexts(p, sel))), finished: p.auto?.finished || null,
  };`, 300000); }
catch (e) { await log(`comparison failed: ${e.message} (the project is saved in runs/${ID}/${TAG}/project.json)`); await finish(1); }

// Why a missed study was missed: outside the period, not matched by the PubMed query, or matched but below the cap.
const eutil = async term => { const u = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=0&tool=sieve-reproduction&term=${encodeURIComponent(term)}`;
  for (let i = 0; i < 3; i++) { try { const j = await (await fetch(u)).json(); return Number(j.esearchresult.count); } catch { await sleep(1500); } } return null; };
for (const r of res.rows.filter(x => !x.found)) {
  if (!r.pmid) { r.why = "no PMID: not checked in PubMed"; continue; }
  await sleep(400);
  const pc = periodClauses(period);
  const inPeriod = pc ? await eutil(`${r.pmid}[uid] AND ${pc.pubmed}`) : null;
  await sleep(400);
  const matched = res.queries.pq ? await eutil(`(${res.queries.pq}) AND ${r.pmid}[uid]`) : null;
  r.why = matched ? `matched the PubMed query but ranked below the first ${res.search?.pubmed.fetched ?? "?"} records` : inPeriod === 0 ? "outside the search period in PubMed" : "not matched by the PubMed query";
}

const u = res.recording?.usage || { calls: 0, input: 0, cached: 0, output: 0, reasoning: 0, by: {} };
const price = BACKEND === "local" ? { input: 0, cached: 0, output: 0 } : PRICES[MODEL];
const cost = price ? ((u.input - u.cached) * price.input + u.cached * price.cached + u.output * price.output) / 1e6 : null;
const n = res.rows.length, found = res.rows.filter(r => r.found).length, kept = res.rows.filter(r => r.kept).length;
const texts = res.rows.filter(r => r.full_text).length, citedN = res.rows.filter(r => r.cited).length;
const comparison = { id: ID, tag: TAG, backend: BACKEND, base_url: BACKEND === "local" ? BASE_URL : null, cors_relay: AI_URL !== BASE_URL, context_tokens: CONTEXT || null, model: MODEL, date: new Date().toISOString().slice(0, 10), minutes: Number(minutes.toFixed(1)), period, draft,
  finished: res.finished, errors, usage: u, cost_usd: cost === null ? null : Number(cost.toFixed(4)), search: res.search, queries: res.queries, stats: res.stats,
  recall: { reference: n, found, kept, full_text: texts, cited: citedN }, rows: res.rows, criteria: res.criteria, blocks: res.blocks, summary: res.summary };
await writeFile(join(OUT, "comparison.json"), JSON.stringify(comparison, null, 1));

// The recording (IDs and AI answers) stays with the run: these are unchecked AI decisions, so they are not added to the
// public examples on the site (site/examples/scans), which only hold examples a person has checked.
if (res.recording) await writeFile(join(OUT, "recording.json"), JSON.stringify(res.recording));

// ---------------------------------------------------------------- report
const pct = (a, b) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "–");
const md = `# Reproduction: ${review.citation}

Sieve quick scan with auto mode, ${MODEL} (${BACKEND === "local" ? `local server ${BASE_URL}${AI_URL !== BASE_URL ? ", through the harness CORS relay" : ""}` : "OpenAI API"}), run ${comparison.date}. **Unverified pilot data: no person has checked the AI's decisions.**

| | |
|---|---|
| Review | ${review.type}, ${review.era}${review.doi ? ` · https://doi.org/${review.doi}` : ""} |
| Question typed on the home page | ${draft.question} |
| Purpose · type | ${draft.purpose} · ${draft.type} |
| Search period (the review's) | ${periodClauses(period)?.label || "none"}${period.basis === "added" ? " (end: PubMed [crdt], Europe PMC FIRST_IDATE; start: publication date)" : ""} |
| Records screened | ${res.stats.records} (PubMed ${res.search?.pubmed.fetched ?? "–"} of ${res.search?.pubmed.count ?? "–"}, Europe PMC ${res.search?.europepmc.fetched ?? "–"} of ${res.search?.europepmc.count ?? "–"}) |
| Kept after AI screening | ${res.stats.included} |
| Run | ${comparison.minutes} min · ${u.calls} AI calls${u.trimmed ? ` (${u.trimmed} with the full text shortened to fit a ${CONTEXT}-token context)` : ""} · ${u.input.toLocaleString()} input (${u.cached.toLocaleString()} cached) · ${u.output.toLocaleString()} output tokens · ${cost === null ? "cost unknown" : `$${cost.toFixed(2)}`} |
| Finished | ${res.finished ? "yes" : "no"}${errors.length ? ` · ${errors.length} page errors (see log.txt)` : ""} |

## The review's included studies

| Stage | Of ${n} included in the review |
|---|---|
| Found by the search | ${pct(found, n)} |
| Kept by AI screening | ${pct(kept, n)} |
| Open-access full text | ${pct(texts, n)} |
| Cited in the scan's answer | ${pct(citedN, n)} |

| Study | Found | AI screening | Full text | Cited | Why missed |
|---|---|---|---|---|---|
${res.rows.map(r => `| ${r.first_author || "?"} ${r.year || ""}${r.pmid ? ` (PMID ${r.pmid})` : ""} | ${r.found ? "yes" : "no"} | ${r.ai_decision ? `${r.ai_decision}${r.ai_failed.length ? `: failed ${r.ai_failed.join(", ")}` : ""}` : "–"} | ${r.full_text ? "yes" : "–"} | ${r.cited ? "yes" : "–"} | ${r.why || ""} |`).join("\n")}

## Conclusions side by side

**Review** (${review.main_conclusion?.location || ""}): ${review.main_conclusion?.quote || "–"}

**Sieve scan**: ${res.summary?.answer || "– (no summary)"}

Agreement (to be judged by a person): ☐ agrees ☐ partly ☐ disagrees ☐ cannot tell

## Search

PubMed: \`${res.queries.pq}\`

Europe PMC: \`${res.queries.eq}\`

Criteria the AI planned: ${res.criteria.map(c => `**${c.label}** (${c.description})`).join("; ")}

## Files

* Network log with every request and response: \`docs/reproduction/runs/${ID}/${TAG}/network.jsonl\` (local only)
* Replay in the browser: home page → *See an example scan* → *${res.recording?.name || ""}*
`;
await writeFile(join(REPO, "docs/reproduction", `${ID}.${TAG}.md`), md);
await log(`recall: found ${found}/${n}, kept ${kept}/${n}, full text ${texts}/${n}, cited ${citedN}/${n} · cost ${cost === null ? "?" : `$${cost.toFixed(2)}`}`);
await log(`report: docs/reproduction/${ID}.${TAG}.md`);
await finish(0);
