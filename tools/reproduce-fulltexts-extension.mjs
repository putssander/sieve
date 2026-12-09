#!/usr/bin/env node
// Collects the full texts that no script may download (free to read on the publisher's site, no open licence) the way a
// Sieve user does: a Sieve project, step 5, "Get the rest with the Sieve browser extension", in a real Chrome window with
// the extension (extension/) loaded. Unattended: when a page asks for a login or a human check, the extension waits for a
// person; this script waits --wait-check seconds, then clicks Continue (the paper is reported as not found) and records
// "needs a person". It never tries to get around such a check.
//
//   node tools/reproduce-fulltexts-extension.mjs <review-id> --from nuc [--only included|all] [--headless] [--wait-check 120]
//
// Reads docs/reproduction/runs/<id>/full-<from>/ (records, title/abstract decisions, texts/) and writes each collected
// text to texts/<pmid>.txt there (source "extension"), plus extension-log.json with what happened per paper.
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0], FROM = opt("from", "nuc"), ONLY = opt("only", "included"), WAIT = Number(opt("wait-check", 120)) * 1000;
if (!ID || ID.startsWith("--")) { console.error("usage: node tools/reproduce-fulltexts-extension.mjs <review-id> --from <tag>"); process.exit(1); }
const REPO = new URL("..", import.meta.url).pathname, EXT = join(REPO, "extension");
const RUN = join(REPO, `docs/reproduction/runs/${ID}/full-${FROM}`), TEXTS = join(RUN, "texts");
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!CHROME) { console.error("Chrome not found: set CHROME=/path/to/chrome"); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keepAlive = setInterval(() => {}, 30000);

// ---- which papers: kept at title/abstract, no full text yet
const review = JSON.parse(await readFile(join(REPO, `docs/reproduction/reviews/${ID}.json`), "utf8"));
const records = (await readFile(join(RUN, "records.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
const tiab = new Map((await readFile(join(RUN, "tiab.jsonl"), "utf8").catch(() => "")).split("\n").filter(Boolean).map(JSON.parse).map(a => [a.rid, a]));
const included = new Set(review.included.map(s => String(s.pmid)));
const papers = records.filter(r => (ONLY === "all" ? ["Include", "Unclear"].includes(tiab.get(r.rid)?.decision) : included.has(r.pmid)) && !existsSync(join(TEXTS, `${r.rid}.txt`)) && r.doi);
console.log(`${papers.length} papers without a full text (${ONLY === "all" ? "all kept papers" : "the review's included studies"}), through the extension`);
if (!papers.length) process.exit(0);

// ---- Sieve, and Chrome with the extension (Extensions.loadUnpacked over the DevTools pipe: branded Chrome ignores --load-extension)
const PORT = 8900 + Math.floor(Math.random() * 80), DEBUG = 9700 + Math.floor(Math.random() * 90), BASE = `http://localhost:${PORT}`;
const profile = await mkdtemp(join(tmpdir(), "sieve-ext-"));
await mkdir(join(profile, "Default"), { recursive: true });
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
const chrome = spawn(CHROME, [...(args.includes("--headless") ? ["--headless=new"] : []), "--remote-debugging-pipe", `--remote-debugging-port=${DEBUG}`,
  "--enable-unsafe-extension-debugging", `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1300,1000", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pipeOut = chrome.stdio[3], pipeIn = chrome.stdio[4];
let pipeBuf = ""; const pipeWait = new Map();
pipeIn.on("data", d => { pipeBuf += d.toString(); let i; while ((i = pipeBuf.indexOf("\0")) >= 0) { const m = JSON.parse(pipeBuf.slice(0, i)); pipeBuf = pipeBuf.slice(i + 1); if (m.id && pipeWait.has(m.id)) { pipeWait.get(m.id)(m); pipeWait.delete(m.id); } } });
const pipeSend = (id, method, params) => new Promise(r => { pipeWait.set(id, r); pipeOut.write(JSON.stringify({ id, method, params }) + "\0"); });
const cleanup = async () => { clearInterval(keepAlive); chrome.kill(); server.kill(); await sleep(300); await rm(profile, { recursive: true, force: true }).catch(() => {}); };
for (let i = 0; i < 80; i++) { if (await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false)) break; await sleep(250); }

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r, { once: true }));
  let id = 0; const waiting = new Map();
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async expr => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  await send("Runtime.enable"); await send("Page.enable").catch(() => {});
  return { ws, send, js };
}
const extId = (await pipeSend(1, "Extensions.loadUnpacked", { path: EXT })).result?.id || "";
await sleep(1500);
if (!extId) { console.error("the extension did not load"); await cleanup(); process.exit(1); }
const tab = await connect((await (await fetch(`http://localhost:${DEBUG}/json/list`)).json()).find(t => t.type === "page").webSocketDebuggerUrl);
console.log(`extension ${extId} loaded; Chrome ${args.includes("--headless") ? "headless" : "window open"}`);

// settings: open-access copy and the publisher's page, no library link (these papers are free to read), default pause
await tab.send("Page.navigate", { url: `chrome-extension://${extId}/options.html` }); await sleep(900);
await tab.js(`const e = document.getElementById("email"); if (e) e.value = "srp@example.org"; document.getElementById("prefix").value = ""; document.getElementById("save").click(); return true`);
await sleep(400);

// ---- step 5 of a Sieve project, as a user does it
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1500);
await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("Reproduction ${ID}: full texts through the extension");
  p.records = ${JSON.stringify(papers.map(r => ({ rid: r.rid, title: r.title, doi: r.doi, pmid: r.pmid, year: r.year, journal: r.journal, authors: r.authors, abstract: r.abstract, source: "pubmed" })))};
  p.screening.human = Object.fromEntries(p.records.map(r => [r.rid, { decision: "Include" }]));
  await s.saveProject(p); window.__pid = p.id; location.hash = "#/p/" + p.id + "/fulltext"; return true`);
await sleep(2500);
// open-access copies first (Sieve's own button), then the extension for the rest
const clickText = async re => tab.js(`window.confirm = () => true; const b = [...document.querySelectorAll("button")].find(b => ${re}.test(b.textContent)); if (b) b.click(); return b ? b.textContent : ""`);
const started = await clickText("/^Get the rest with the Sieve browser extension/");
if (!started) { console.error("no 'Get the rest with the Sieve browser extension' button in step 5"); console.log(await tab.js(`return document.querySelector("main")?.innerText.slice(0, 800)`)); await cleanup(); process.exit(1); }
await tab.js(`const x = await import("/js/extension.js"); window.__needs = []; x.onExtensionProgress(s => { if (s.needs) window.__needs.push({ at: Date.now(), needs: s.needs, title: s.title || "" }); }); return true`);

const t0 = Date.now(); let lastNeed = 0, title = "", needLog = [];
for (;;) {
  await sleep(3000);
  title = await tab.js(`return [...document.querySelectorAll(".modal h3")].map(x => x.textContent).join(" | ")`).catch(() => "");
  if (/collected|stopped|finished/i.test(title) && !/of \d+ …|fetching/i.test(title)) break;
  const needs = await tab.js(`return window.__needs`).catch(() => []);
  if (needs.length > lastNeed) {             // a page wants a person: wait, then give up on this paper (Continue)
    const n = needs[needs.length - 1]; lastNeed = needs.length; needLog.push(n);
    console.log(`  needs a person: ${n.needs.slice(0, 90)} · waiting ${WAIT / 1000}s`);
    await sleep(WAIT);
    await tab.js(`const x = await import("/js/extension.js"); await x.extensionContinue(); return true`).catch(() => {});
  }
  if (Date.now() - t0 > (papers.length * 3 + 10) * 60000) { console.log("  time limit reached"); break; }
}
console.log(`step 5: ${title}`);
await sleep(1500);
const got = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(window.__pid); const out = {}; for (const [k, v] of Object.entries(p.fulltext || {})) out[k] = { method: v.method, chars: v.chars, text: v.failed ? "" : await s.getText(p.id, k) }; return out`);
const out = [];
for (const r of papers) {
  const g = got[r.rid];
  if (g?.text && g.text.length >= 4000) { await writeFile(join(TEXTS, `${r.rid}.txt`), g.text); }
  out.push({ pmid: r.pmid, doi: r.doi, title: r.title, got: !!(g?.text && g.text.length >= 4000), method: g?.method || "", chars: g?.chars || 0 });
}
await writeFile(join(RUN, "extension-log.json"), JSON.stringify({ date: new Date().toISOString(), papers: out, needs_person: needLog, modal: title }, null, 1));
for (const o of out) console.log(`  ${o.got ? "✓" : "✗"} ${o.pmid} ${o.method || "not collected"} ${o.chars || ""} · ${o.title.slice(0, 60)}`);
console.log(`${out.filter(o => o.got).length} of ${out.length} full texts collected through the extension; ${needLog.length} pages asked for a person`);
tab.ws.close(); await cleanup();
