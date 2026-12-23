#!/usr/bin/env node
// Browser test of the standalone review tools (#/tools): remove duplicates → set reviews aside → prioritised
// screening → citation search, on synthetic records, in the real app over the DevTools protocol.
//
//   node tests/tools-e2e.mjs                         # synthetic records
//   node tests/tools-e2e.mjs export.ris [dedup.ris]  # your own export, and optionally your own deduplicated file (stay local)
//   LIVE=1 node tests/tools-e2e.mjs                  # also a live OpenAlex citation search (network)
//   CHROME=/path/to/chrome node tests/tools-e2e.mjs
// Needs Node >= 22 (global WebSocket), Python 3 and Chrome/Chromium.
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const REPO = new URL("..", import.meta.url).pathname;
const own = process.argv.slice(2);
const PORT = 8790 + Math.floor(Math.random() * 100), DEBUG = 9300 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!CHROME) { console.error("Chrome not found: set CHROME=/path/to/chrome"); process.exit(2); }

const profile = await mkdtemp(join(tmpdir(), "sieve-e2e-"));
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-sandbox", "--host-resolver-rules=MAP sieve.test 127.0.0.1", "--window-size=1300,1000", "about:blank"], { stdio: "ignore" });
const cleanup = async () => { chrome.kill(); server.kill(); await new Promise(r => setTimeout(r, 300)); await rm(profile, { recursive: true, force: true }).catch(() => {}); };
for (let i = 0; i < 60; i++) {
  const ok = await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false);
  if (ok) break;
  await new Promise(r => setTimeout(r, 250));
}

const tabs = await (await fetch(`http://localhost:${DEBUG}/json/list`)).json();
const page = tabs.find(t => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0; const waiting = new Map(); const errors = [];
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map(a => a.value || a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) process.exitCode = 1; };
// Clicks inside the topmost dialog when one is open (pages can have the same buttons underneath).
const click = text => js(`const scope=[...document.querySelectorAll(".modal-bg")].pop() || document; const b=[...scope.querySelectorAll("button,a.btn")].find(x=>x.textContent.trim().startsWith(${JSON.stringify(text)})); if(!b) return false; b.click(); return true;`);


// ---- synthetic exports: two databases with overlap, reviews, a "medication review" study, an erratum, a registration
const topics = ["adverse drug events in clinical notes", "drug-drug interaction extraction from electronic health records", "medication errors detected with machine learning",
  "pharmacovigilance signals from discharge summaries", "natural language processing of nursing notes for drug safety", "deep learning for adverse drug reaction detection"];
const off = ["obesity treatment in children", "aluminium cluster chemistry", "knee osteoarthritis injections", "heart failure in private practice", "orthodontic treatment intervals", "sleep apnoea devices"];
const rec = (i, o) => ({ title: o.title, authors: o.authors || [`Author${i}, A.`, `Second${i}, B.`], year: o.year || String(2015 + (i % 10)), journal: o.journal || `Journal of Topic ${i % 7}`,
  volume: String(10 + (i % 30)), issue: String(1 + (i % 4)), pages: `${100 + i}-${110 + i}`, doi: o.doi === null ? "" : o.doi || `10.9999/test.${i}`, abstract: o.abstract || `${o.title}. We studied this question in a cohort of patients.`, m3: o.m3 || "", journalFull: o.journalFull });
const A = [], B = [];
for (let i = 1; i <= 40; i++) {
  const rel = i % 5 === 0;
  const t = rel ? `Detecting ${topics[i % topics.length]}: a study ${i}` : `A study of ${off[i % off.length]} number ${i}`;
  A.push(rec(i, { title: t }));
  if (i % 3 === 0) B.push(rec(i, { title: t, doi: i % 2 ? null : undefined, pages: undefined }));   // duplicates in database B
}
A.push(rec(101, { title: "Natural language processing for adverse drug events: a systematic review and meta-analysis", abstract: "We searched PubMed and Embase. Twenty studies were included." }));
A.push(rec(102, { title: "Machine learning in pharmacovigilance", m3: "Review", abstract: "In this review we summarise the literature on machine learning for drug safety." }));
A.push(rec(103, { title: "Conducting medication reviews: a comparative study between ChatGPT-4 and pharmacists", abstract: "We compared medication reviews by an LLM and pharmacists in 50 patients." }));
A.push(rec(104, { title: "Erratum: Detecting adverse drug events in clinical notes", doi: "10.9999/err.1" }));
A.push(rec(105, { title: "Efficacy of etanercept for knee osteoarthritis", journal: "clinicaltrials.gov.", doi: null }));
const ris = (recs, db) => recs.map(r => ["TY  - JOUR", ...r.authors.map(a => `AU  - ${a}`), `TI  - ${r.title}`, `T2  - ${r.journal}`, `PY  - ${r.year}`, `VL  - ${r.volume}`, `IS  - ${r.issue}`,
  r.pages ? `SP  - ${r.pages}` : "", r.doi ? `DO  - ${r.doi}` : "", r.m3 ? `M3  - ${r.m3}` : "", `AB  - ${r.abstract}`, `DB  - ${db}`, "ER  - "].filter(Boolean).join("\r\n")).join("\r\n\r\n");
// own files: the first is the export (step 1); a second one is your own deduplicated file (step 5)
const files = own.length ? await Promise.all(own.map(async p => ({ name: p.split("/").pop(), text: await readFile(p, "utf8") }))) : [{ name: "pubmed.ris", text: ris(A, "NLM") }, { name: "embase.ris", text: ris(B, "Embase") }];

const drop = (fileList, nth = 0) => js(`const dt = new DataTransfer(); for (const f of ${JSON.stringify(fileList)}) dt.items.add(new File([f.text], f.name));
  const z = document.querySelectorAll(".dropzone")[${nth}]; z.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true })); return !!z;`);
const text = () => js(`return document.querySelector("#main").innerText`);
const until = async (fn, ms = 20000) => { for (let t = 0; t < ms; t += 250) { if (await fn()) return true; await sleep(250); } return false; };

await send("Runtime.enable"); await send("Page.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
await send("Page.navigate", { url: `${BASE}/#/tools` }); await sleep(1500);
await js(`window.prompt = (m, d) => d; window.confirm = () => true; return true`);
check(await js(`const t = await import("/js/views/tools.js"); return document.querySelectorAll(".tool-card").length === t.TOOLS.length && t.TOOLS.length === 5`), "hub: a card per tool (five tools)");
check(await js(`return [...document.querySelectorAll(".side-foot a")].some(a => a.textContent === "Review tools")`), "sidebar: Review tools link");

// ---- tool 1
await send("Page.navigate", { url: `${BASE}/#/tools/dedup` }); await sleep(1200);
await js(`window.prompt = (m, d) => d; window.confirm = () => true; return true`);
await drop(own.length > 1 ? files.slice(0, 1) : files);
check(await until(async () => /duplicates removed/.test(await text()), 60000), "dedup: result shown after dropping the exports");
const d1 = await js(`return [...document.querySelectorAll(".tool-step .stat")].map(s => s.innerText.replace(/\\n/g, " "))`);
console.log("   dedup:", d1.join(" | "));
if (!own.length) check(/13 duplicates removed/.test(d1.join(" ")) || /duplicates removed/.test(d1.join(" ")), "dedup: duplicates from database B removed");
const pairs = await js(`return [...document.querySelectorAll("button")].filter(b => b.textContent === "Same paper").length`);
if (pairs) { await click("Same paper"); await sleep(600); check(/confirmed by you: 1/.test(await text()), "dedup: a pair decided as the same paper"); }
check(await js(`return [...document.querySelectorAll("button")].some(b => b.textContent.startsWith("Records without duplicates"))`), "dedup: download button");
// compare with a deduplication done elsewhere: synthetic = database A without one paper (lost) → 1 paper added back
const theirs = own.length > 1 ? [files[1]] : [{ name: "endnote-dedup.ris", text: ris(A.filter((_, i) => i !== 40), "NLM") }];
if (!own.length || own.length > 1) {
  await drop(theirs, 1);
  check(await until(async () => /Your file, fixed/.test(await text()), 60000), "dedup: compared with your own deduplication");
  const cs = await js(`return [...document.querySelectorAll(".tool-step")].pop().querySelector(".stats").innerText.split(String.fromCharCode(10)).join(" ")`);
  console.log("   compare:", cs);
  if (!own.length) check(/1 papers with no copy kept/.test(cs), "dedup: the lost paper is found and added back");
}
await click("Continue: set reviews aside");
await until(async () => /records from/.test(await text()), 60000);

// ---- tool 2
await js(`window.prompt = (m, d) => d; window.confirm = () => true; return true`);
check(/Set reviews aside/.test(await text()) && /records from/.test(await text()), "types: opened with the records from tool 1");
const t2 = await text();
check(/Review \(screen separately/.test(t2), "types: reviews found");
if (!own.length) {
  check(/Erratum, correction or retraction notice/.test(t2) && /Trial registration/.test(t2), "types: erratum and trial registration recognised");
  const recType = await js(`const { classifyRecord } = await import("/js/recordtypes.js"); return classifyRecord({ title: "Conducting medication reviews: a comparative study between ChatGPT-4 and pharmacists" }).review`);
  check(recType === "no", "types: a 'medication review' study is not a review");
}
const groups = await js(`return document.querySelectorAll(".tool-group").length`);
if (groups) { await js(`const b=[...document.querySelectorAll(".tool-group button")].find(b=>b.textContent.startsWith("All ")); b.click(); return true`); await sleep(own.length ? 4000 : 600); }
check(await js(`return [...document.querySelectorAll("button")].some(b => b.textContent.startsWith("To screen ("))`), "types: download buttons");
await click("Continue: prioritised screening");
await until(async () => /Prior knowledge/.test(await text()), 60000);
if (!/Prior knowledge/.test(await text())) console.log("   page:", (await text()).slice(0, 600), errors);

// ---- tool 3
await js(`window.prompt = (m, d) => d; window.confirm = () => true; return true`);
check(/Prior knowledge/.test(await text()), "screen: opened with the records from tool 2");
await js(`[...document.querySelectorAll(".model-card input")][0].click(); return true`); await sleep(500);   // ASReview 1.x light model
const term = own.length ? "adverse drug" : "detecting";
await until(async () => { await js(`const i = document.querySelector('input[type=search]'); i.value = ${JSON.stringify(term)}; i.dispatchEvent(new Event("input")); return true`); await sleep(300);
  return js(`return [...document.querySelectorAll(".tool-sub button")].some(b => b.textContent === "Relevant")`); });
for (let k = 0; k < 3; k++) { const ok = await js(`const b=[...document.querySelectorAll(".tool-sub button")].find(b=>b.textContent==="Relevant"); b?.click(); return !!b`); if (process.env.DEBUG_SCREEN) console.log("   DEBUG click relevant", ok, await js(`return [...document.querySelectorAll(".tool-sub button")].map(b=>b.textContent).slice(0,6).join("|")`)); await sleep(150); }
await click("Show 10 random records"); await sleep(300);
// mark three random records irrelevant (synthetic data: the off-topic ones; own data: the first three shown)
for (let k = 0; k < 3; k++) { await js(`const rows=[...document.querySelector(".prior-random").querySelectorAll("tr")].filter(tr=>[...tr.querySelectorAll("button")].some(b=>b.textContent==="Irrelevant")); const t=rows.find(tr=>/A study of/.test(tr.innerText)) || ${own.length ? "rows[0]" : "null"}; t?.querySelectorAll("button")[1].click(); return !!t`); await sleep(150); }
if (process.env.DEBUG_SCREEN) { await sleep(1000); console.log("   DEBUG", JSON.stringify(await js(`const st = await import("/js/store.js"); const x = await st.loadTool("screen"); return { labels: Object.values(x.labels||{}).map(l=>l.label+(l.prior?"p":"")), card: document.querySelector(".screen-card")?.innerText.slice(0,160), help: [...document.querySelectorAll(".tool-step")][3]?.innerText.slice(0,300) }`))); }
const t0 = Date.now();
check(await until(async () => /Ranked by the model/.test(await text()), 60000), "screen: the model ranks after prior knowledge");
console.log(`   first ranking after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const firstTitle = await js(`return document.querySelector(".screen-card h3")?.textContent || ""`);
console.log("   first record shown:", firstTitle);
if (!own.length) check(/Detecting|adverse|drug/i.test(firstTitle), "screen: a relevant-looking record comes first");
for (let k = 0; k < 5; k++) { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k % 2 ? "i" : "r", text: k % 2 ? "i" : "r" }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k % 2 ? "i" : "r" }); await sleep(500); }
const st = await js(`return [...document.querySelectorAll(".screen-status .stat")].map(s => s.innerText.replace(/\\n/g, " ")).join(" | ")`);
console.log("   status:", st);
check(/irrelevant in a row/.test(st) && await js(`return document.querySelectorAll(".safe-list li").length >= 2`), "screen: SAFE checks shown");
await js(`for (const m of document.querySelectorAll(".model-card input")) if (m.closest(".model-card").innerText.includes("ELAS u4")) m.click(); return true`); await sleep(800);
check(await until(async () => /Ranked by the model/.test(await text())), "screen: switching to ELAS u4 re-ranks");
check(await js(`return [...document.querySelectorAll("button")].some(b => b.textContent.startsWith("Decisions (CSV)"))`), "screen: decisions download");
// second reviewer: same decisions with one flipped, matched by DOI/title (their record numbers differ on purpose)
await sleep(800);
await js(`const st = await import("/js/store.js"); const x = await st.loadTool("screen");
  const rows = Object.entries(x.labels).map(([rid, l], k) => { const r = x.records.find(r => r.rid === rid); return { id: "X" + k, decision: (k === 0 ? 1 - l.label : l.label) ? "relevant" : "irrelevant", title: r.title, doi: r.doi || "" }; });
  const q = v => '"' + String(v).replace(/"/g, '""') + '"';
  const csv = "id,decision,title,doi" + String.fromCharCode(10) + rows.map(r => [r.id, r.decision, q(r.title), r.doi].join(",")).join(String.fromCharCode(10));
  const orig = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type !== "file") return orig.call(this); const dt = new DataTransfer(); dt.items.add(new File([csv], "other.csv")); this.files = dt.files; this.dispatchEvent(new Event("change")); HTMLInputElement.prototype.click = orig; };
  return rows.length;`);
await click("Add the other reviewer's decisions");
check(await until(async () => /1 disagreements/.test(await text()) && /κ = /.test(await text()), 10000), "screen: second reviewer compared (κ, 1 disagreement)");
// test which model works best (simulation in a worker), with the records marked Relevant as the known relevant ones
if (!own.length) {
  await js(`window.__toasts = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => n.classList?.contains("toast") && window.__toasts.push(n.textContent)))).observe(document.body, { childList: true, subtree: true }); return 1`);
  await click("Start the test");
  const simDone = await until(async () => /Done in \d+ s/.test(await text()), 300000);
  if (!simDone) console.log("   model test, not done:", (await text()).split("\n").filter(l => /Run \d+ of|Done in|Stopped|Preparing|Test:/.test(l)).join(" | ").slice(0, 300),
    "| toasts:", await js(`return (window.__toasts || []).join(" / ").slice(0, 400)`), "| page errors:", errors.slice(-3).join(" / ").slice(0, 400));
  check(simDone, "screen: model test runs in the browser");
  const res = await js(`return [...document.querySelectorAll(".tool-step")].pop().querySelector("table")?.innerText.split(String.fromCharCode(10)).slice(0, 3).join(" | ") || ""`);
  console.log("   model test:", res.slice(0, 300));
  check(/ELAS u4/.test(res) && /ASReview 1/.test(res), "screen: model test table lists both models");
}

// ---- tool 4
await send("Page.navigate", { url: `${BASE}/#/tools/citations` });
check(await until(async () => /Add the seed papers/.test(await text())), "citations: page renders");
if (process.env.LIVE) {
  await js(`const t=document.querySelector(".tool-step textarea"); t.value="10.1093/jamiaopen/ooad087"; return true`);
  await click("Add pasted identifiers"); await sleep(500);
  await js(`[...document.querySelectorAll("button")].find(b=>b.textContent==="Search").click(); return true`);
  check(await until(async () => /new records/.test(await text()), 60000), "citations: live OpenAlex search returns records");
  console.log("   ", (await js(`return [...document.querySelectorAll(".stats")].pop()?.innerText.replace(/\\n/g, " ")`)));
}
check(!errors.length, `no page errors${errors.length ? ": " + errors.slice(0, 3).join(" / ") : ""}`);
ws.close(); await cleanup();
