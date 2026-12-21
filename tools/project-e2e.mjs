#!/usr/bin/env node
// End-to-end test of Sieve on a real project, in a Chrome window this script controls, with the Sieve browser
// extension loaded. Stages, run one at a time (the network you need differs per stage):
//
//   fulltext    step 5 → the guided Full texts page → Start: the extension gets every paper (open access, your library
//               access, the publisher's page). When a page asks for a login or a human check, do it in the Chrome
//               window: the extension goes on by itself. Nothing is got around.
//   zotero      writes zotero-import.ris (the same papers, tag sieve-e2e) for Zotero's "Find Full Text", or, with
//               --read, reads the PDFs Zotero found through its local API (Zotero running, Settings → Advanced →
//               "Allow other applications on this computer to communicate with Zotero").
//   extraction  step 7 → Extract with AI → Run, with a model behind `sieve serve --model-server` (e.g. vLLM on a GPU
//               box). Texts: the ones known before the test (--known-texts), so every paper is extracted.
//   report      compares everything: per paper which route got a text and whether it is that paper; per extraction
//               item the agreement with an earlier run of the project (--compare-run).
//
//   node tools/project-e2e.mjs <project.json> --out <dir> --stage fulltext|zotero|extraction|report
//        [--profile <dir>] [--port 8811] [--known-texts <dir>] [--compare-run claude-A] [--read]
//        [--model-server http://localhost:18000] [--model gemma4-12b] [--context 32768] [--concurrency 4]
//        [--limit 5] (a pilot on the first 5 included papers) [--network "university VPN"] (noted in the log)
//
// The project file is not changed: the test works on a copy (id + "-e2e") in its own Chrome profile (--profile; keep it
// to keep your library login). Output (--out) holds full texts: keep it out of public repositories.
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { spawn, execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const FILE = args[0], STAGE = opt("stage", ""), OUT = resolve(opt("out", ""));
if (!FILE || FILE.startsWith("--") || !STAGE || !opt("out")) { console.error("usage: node tools/project-e2e.mjs <project.json> --out <dir> --stage fulltext|zotero|extraction|report (see the header)"); process.exit(1); }
const REPO = new URL("..", import.meta.url).pathname, EXT = join(REPO, "extension");
const PORT = Number(opt("port", 8811)), DEBUG = 9811, BASE = `http://localhost:${PORT}`;
const PROFILE = resolve(opt("profile", join(OUT, "chrome-profile")));
const KNOWN = opt("known-texts", "") && resolve(opt("known-texts"));
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => new Date().toISOString().slice(11, 19);
const say = (...a) => console.log(`[${now()}]`, ...a);
await mkdir(OUT, { recursive: true });

const src = JSON.parse(await readFile(FILE, "utf8"));
const LIMIT = Number(opt("limit", 0));      // a pilot: only the first N included papers (its own test copy)
const PID = `${src.id}-e2e${LIMIT ? `-${LIMIT}` : ""}`;
let included = src.records.filter(r => !r.duplicate_of && ["Include", "Unclear"].includes((src.screening?.human_ft?.[r.rid] || src.screening?.human?.[r.rid])?.decision));
if (LIMIT) { included = included.slice(0, LIMIT); const keep = new Set(included.map(r => r.rid)); src.records = src.records.filter(r => keep.has(r.rid)); }
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const isPaper = (r, text) => {   // is this text that paper? DOI or the start of the title in the first pages
  const head = String(text || "").slice(0, 12000), low = head.toLowerCase();
  if (r.doi && low.includes(String(r.doi).toLowerCase())) return "doi";
  const t = norm(r.title).split(" ").slice(0, 8).join(" ");
  return t.length > 15 && norm(head).includes(t) ? "title" : "";
};

// Agreement of an extraction run with an earlier run in the project file, per item (both filled in).
function agreementWith(run, cmpId) {
  const cmp = cmpId && src.extraction?.runs?.[cmpId];
  const val = x => (x && typeof x === "object" && "value" in x ? x.value : x);
  // Numbers: the first number of each value ("83.18% (Task 2 …)" = "0.8318"; "88.1" = "0.881"), when both start with one.
  const firstNum = v => { const m = String(v).trim().match(/^[~≈]?\s*(-?\d+(?:[.,]\d+)?)\s*%?/); return m ? Number(m[1].replace(",", ".")) : NaN; };
  const same = (a, b) => { const na = firstNum(a), nb = firstNum(b);
    if (!isNaN(na) && !isNaN(nb)) return Math.abs((na > 1 ? na / 100 : na) - (nb > 1 ? nb / 100 : nb)) <= 0.005;
    return norm(a) === norm(b); };
  const filled = v => v !== undefined && v !== null && String(v).trim() !== "" && !/^(nr|na|n\/a|not reported)$/i.test(String(v).trim());
  if (!run || !cmp) return null;
  return src.extraction.fields.map(f => { let n = 0, agree = 0;
      for (const rid of Object.keys(run.results || {})) { const a = val(run.results[rid]?.fields?.[f.id]), b = val(cmp.results?.[rid]?.fields?.[f.id]);
        if (filled(a) && filled(b)) { n++; if (same(a, b)) agree++; } }
      return { id: f.id, label: f.label, n, agree }; }).filter(a => a.n);
}

// ------------------------------------------------------------------ zotero (no Chrome needed)
if (STAGE === "zotero") {
  if (!args.includes("--read")) {
    const ris = included.map(r => ["TY  - JOUR", `TI  - ${r.title}`, ...(String(r.authors || "").split(/;\s*|,\s*(?=[A-Z][a-z]+ [A-Z])/).filter(Boolean).slice(0, 20).map(a => `AU  - ${a.trim()}`)),
      `PY  - ${r.year || ""}`, r.journal ? `JO  - ${r.journal}` : "", r.doi ? `DO  - ${r.doi}` : "", r.pmid ? `AN  - ${r.pmid}` : "", "KW  - sieve-e2e", `N1  - Sieve record ${r.rid}`, "ER  - "].filter(Boolean).join("\n")).join("\n\n");
    await writeFile(join(OUT, "zotero-import.ris"), ris + "\n");
    say(`wrote ${join(OUT, "zotero-import.ris")} (${included.length} papers, tag sieve-e2e)`);
    say("In Zotero: File → Import… → this file (into a new collection) → select all items → right-click → Find Full Text. Then run this stage again with --read.");
    process.exit(0);
  }
  const Z = "http://localhost:23119/api/users/0";
  const zget = async (path, json = true) => { const r = await fetch(`${Z}${path}`, { redirect: "manual" }); if (r.status === 403) throw new Error("Zotero's local API answered 403: switch on Settings → Advanced → “Allow other applications on this computer to communicate with Zotero”"); if (!r.ok) throw new Error(`Zotero ${path}: HTTP ${r.status}`); return json ? r.json() : r.text(); };
  const items = [];
  for (let start = 0; ; start += 100) { const page = await zget(`/items/top?tag=sieve-e2e&limit=100&start=${start}&format=json`); items.push(...page); if (page.length < 100) break; }
  say(`${items.length} Zotero items with tag sieve-e2e`);
  const byDoi = new Map(included.filter(r => r.doi).map(r => [String(r.doi).toLowerCase(), r]));
  const log = [];
  await mkdir(join(OUT, "zotero-texts"), { recursive: true });
  for (const it of items) {
    const r = byDoi.get(String(it.data.DOI || "").toLowerCase()) || included.find(x => norm(x.title) === norm(it.data.title));
    if (!r) { log.push({ key: it.key, title: it.data.title, matched: false }); continue; }
    const kids = await zget(`/items/${it.key}/children?format=json`);
    const pdf = kids.find(k => k.data.itemType === "attachment" && k.data.contentType === "application/pdf");
    let text = "", path = "";
    if (pdf) {
      path = decodeURIComponent(String(await zget(`/items/${pdf.key}/file/view/url`, false)).trim().replace(/^file:\/\//, ""));
      try { text = execFileSync("pdftotext", ["-layout", path, "-"], { maxBuffer: 64 << 20 }).toString(); } catch { text = ""; }
      if (text) await writeFile(join(OUT, "zotero-texts", `${r.rid}.txt`), text);
    }
    log.push({ rid: r.rid, doi: r.doi, got: text.length >= 4000, chars: text.length, is_paper: text ? isPaper(r, text) : "", has_pdf: !!pdf });
  }
  await writeFile(join(OUT, "zotero-log.json"), JSON.stringify({ date: new Date().toISOString(), items: log }, null, 1));
  say(`Zotero: ${log.filter(x => x.got).length} of ${included.length} papers with a readable PDF; log in zotero-log.json`);
  process.exit(0);
}

// ------------------------------------------------------------------ report (no Chrome needed)
if (STAGE === "report") {
  const readJson = async f => JSON.parse(await readFile(join(OUT, f), "utf8").catch(() => "null"));
  const ft = await readJson("fulltext-log.json"), zo = await readJson("zotero-log.json"), ex = await readJson("extraction-log.json");
  const lines = [`# End-to-end test: ${src.name}`, "", `Test copy \`${PID}\` of \`${FILE.split("/").pop()}\`, ${included.length} included papers. Written ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.`, ""];
  if (ft || zo) {
    const F = new Map((ft?.papers || []).map(x => [x.rid, x])), Zm = new Map((zo?.items || []).filter(x => x.rid).map(x => [x.rid, x]));
    const known = KNOWN ? new Set((await readdir(KNOWN)).map(f => f.replace(/\.txt$/, ""))) : new Set();
    const both = included.filter(r => F.get(r.rid)?.got && Zm.get(r.rid)?.got).length;
    lines.push("## Full texts", "", "| | Papers |", "|---|---|",
      `| Extension (${ft?.network || "network not noted"}) | ${(ft?.papers || []).filter(x => x.got).length} of ${included.length} |`,
      `| Zotero, Find Full Text | ${zo ? `${zo.items.filter(x => x.got).length} of ${included.length}` : "not run"} |`,
      `| Both | ${both} |`, `| Neither | ${included.filter(r => !F.get(r.rid)?.got && !Zm.get(r.rid)?.got).length} |`,
      `| Known before the test | ${included.filter(r => known.has(r.rid)).length} |`, "",
      "| ID | Paper | Extension | Zotero | Known before |", "|---|---|---|---|---|",
      ...included.map(r => { const f = F.get(r.rid), z = Zm.get(r.rid);
        const cell = x => !x ? "–" : x.got ? `✓ ${x.method || ""}${x.is_paper ? "" : " ⚠ not this paper?"}` : x.status || "✗";
        return `| ${r.rid} | ${String(r.title).slice(0, 70)} (${r.year || ""}) | ${cell(f)} | ${cell(z)} | ${known.has(r.rid) ? "✓" : "–"} |`; }), "");
    if (ft?.needs_person?.length) lines.push(`Pages that asked for a person: ${ft.needs_person.length}.`, "");
  }
  if (ex && opt("compare-run") && existsSync(join(OUT, "extraction-run.json"))) {   // recomputed: the comparison may have been improved since the run
    ex.compare_run = opt("compare-run"); ex.agreement = agreementWith(JSON.parse(readFileSync(join(OUT, "extraction-run.json"), "utf8")), ex.compare_run);
  }
  if (ex) {
    lines.push("## Extraction", "", `${ex.model} via ${ex.backend}, ${ex.papers} papers, ${ex.minutes} min, ${ex.errors} errors.`, "");
    if (ex.agreement) {
      lines.push(`Agreement with run \`${ex.compare_run}\` (same item, both filled in; numbers: the first number of each value, equal within 0.005; text: equal ignoring case and punctuation, so a different wording counts as a disagreement):`, "",
        "| Item | Compared | Agree |", "|---|---|---|", ...ex.agreement.map(a => `| ${a.label} | ${a.n} | ${a.n ? Math.round(100 * a.agree / a.n) + "%" : "–"} |`), "");
    }
  }
  lines.push("Unverified: these are the results of programs. A person checks the texts and every extracted value.");
  await writeFile(join(OUT, "report.md"), lines.join("\n") + "\n");
  say(`report: ${join(OUT, "report.md")}`);
  process.exit(0);
}

// ------------------------------------------------------------------ Chrome stages: Sieve, Chrome with the extension
if (!CHROME) { console.error("Chrome not found: set CHROME=/path/to/chrome"); process.exit(2); }
const keepAlive = setInterval(() => {}, 30000);
await mkdir(join(PROFILE, "Default"), { recursive: true });
const serveArgs = ["-m", "sieve", "serve", "--port", String(PORT), ...(opt("model-server") ? ["--model-server", opt("model-server")] : [])];
const server = spawn("python3", serveArgs, { cwd: REPO, stdio: "ignore" });
const chrome = spawn(CHROME, ["--remote-debugging-pipe", `--remote-debugging-port=${DEBUG}`, "--enable-unsafe-extension-debugging",
  `--user-data-dir=${PROFILE}`, "--no-first-run", "--window-size=1400,1000", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pipeOut = chrome.stdio[3], pipeIn = chrome.stdio[4];
let pipeBuf = ""; const pipeWait = new Map();
pipeIn.on("data", d => { pipeBuf += d.toString(); let i; while ((i = pipeBuf.indexOf("\0")) >= 0) { const m = JSON.parse(pipeBuf.slice(0, i)); pipeBuf = pipeBuf.slice(i + 1); if (m.id && pipeWait.has(m.id)) { pipeWait.get(m.id)(m); pipeWait.delete(m.id); } } });
const pipeSend = (id, method, params) => new Promise(r => { pipeWait.set(id, r); pipeOut.write(JSON.stringify({ id, method, params }) + "\0"); });
// a Mac on battery falls asleep while the test waits: keep it awake as long as this script runs (not with the lid shut)
if (process.platform === "darwin") spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true }).unref();
const cleanup = async () => { clearInterval(keepAlive); chrome.kill(); server.kill(); await sleep(300); };
process.on("SIGINT", async () => { await cleanup(); process.exit(130); });
for (let i = 0; i < 80; i++) { if (await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false)) break; await sleep(250); }

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r, { once: true }));
  let id = 0; const waiting = new Map();
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
  // every call gets an answer within 60 s (a page that hangs, or a Mac that slept, must not stall the test)
  const send = (method, params = {}) => new Promise((r, no) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (waiting.delete(i)) no(new Error(`${method}: no answer within 60 s`)); }, 60000); });
  const js = async expr => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  await send("Runtime.enable"); await send("Page.enable").catch(() => {});
  return { ws, send, js };
}
const extId = (await pipeSend(1, "Extensions.loadUnpacked", { path: EXT })).result?.id || "";
await sleep(1500);
if (!extId) { console.error("the extension did not load"); await cleanup(); process.exit(1); }
// A profile that had the extension before can keep running its old service worker: reload it from disk, then check
// that the running code is the code in extension/background.js.
{
  const swTarget = async () => (await (await fetch(`http://localhost:${DEBUG}/json/list`)).json()).find(t => t.type === "service_worker" && t.url.includes(extId));
  let sw = await swTarget();
  if (sw) { const c = await connect(sw.webSocketDebuggerUrl); await c.send("Runtime.evaluate", { expression: "chrome.runtime.reload()" }).catch(() => {}); c.ws.close(); }
  for (let i = 0; i < 20; i++) { await sleep(500); sw = await swTarget(); if (sw) break; }
  const disk = readFileSync(join(EXT, "background.js"), "utf8");
  const c = sw && await connect(sw.webSocketDebuggerUrl);
  const running = c ? (await c.send("Runtime.evaluate", { expression: "getPaper.toString()", returnByValue: true })).result?.result?.value || "" : "";
  c?.ws.close();
  if (!running || !disk.includes(running)) { console.error("the test Chrome runs an older copy of the extension than extension/background.js"); await cleanup(); process.exit(1); }
}
const pages = await (await fetch(`http://localhost:${DEBUG}/json/list`)).json();
const tab = await connect(pages.find(t => t.type === "page").webSocketDebuggerUrl);
const go = async (url, wait = 1800) => { await tab.send("Page.navigate", { url }); await sleep(wait); };
say(`Chrome open with the Sieve extension ${extId}; profile ${PROFILE}`);

// the test copy of the project (made once per profile; later stages use it)
await go(`${BASE}/#/`);
const made = await tab.js(`const s = await import("/js/store.js"); if (await s.loadProject(${JSON.stringify(PID)})) return false;
  const p = ${JSON.stringify({ ...src, id: PID, name: `${src.name} (end-to-end test)`, fulltext: {}, extraction: { ...src.extraction, runs: {}, human: {} } })};
  await s.importProject(p); return true`);
say(made ? `test copy ${PID} made (no full texts, no extraction runs)` : `test copy ${PID} already in this profile`);

if (STAGE === "fulltext") {
  // extension settings: open access needs an e-mail for Unpaywall (a neutral one), no library link (the network gives access)
  await go(`chrome-extension://${extId}/options.html`, 900);
  await tab.js(`const e = document.getElementById("email"); if (e && !e.value) e.value = "sieve-test@example.org"; const pfx = document.getElementById("prefix"); if (pfx) pfx.value = ""; document.getElementById("save").click(); return true`);
  await sleep(400);
  await go(`${BASE}/#/p/${PID}/fulltext`, 2500);
  const clickText = async re => tab.js(`window.confirm = () => true; const b = [...document.querySelectorAll("button")].find(b => ${re}.test(b.textContent.trim())); if (b) b.click(); return b ? b.textContent.trim() : ""`);
  if (!await clickText("/^Get them together \\(/")) { console.error("step 5 shows no 'Get them together' button:"); console.log(await tab.js(`return document.querySelector("main")?.innerText.slice(0, 1200)`)); await cleanup(); process.exit(1); }
  await sleep(2500);
  if (!await clickText("/^(Start|Start with the \\d+ left)$/")) { console.error("the Full texts page shows no Start button:"); console.log(await tab.js(`return document.querySelector("main")?.innerText.slice(0, 1500)`)); await cleanup(); process.exit(1); }
  say(`started: ${included.length} papers, one at a time. A page that wants a login or a human check comes to the front: do it there.`);
  const t0 = Date.now(); let last = "", quiet = 0, lastDone = -1;
  for (;;) {
    await sleep(5000);
    const st = await tab.js(`const s = await import("/js/store.js"); const t = await s.loadTool("fulltexts"); const R = Object.values(t?.results || {});
      const c = {}; for (const x of R) c[x.status] = (c[x.status] || 0) + 1; return { n: t?.records?.length || 0, c, page: document.querySelector(".ft-current, .ft-now")?.innerText?.slice(0, 160) || "" }`).catch(() => null);
    if (!st) continue;
    const done = Object.entries(st.c).filter(([k]) => !["working", "taking"].includes(k)).reduce((a, [, v]) => a + v, 0);
    const line = `${done}/${st.n} · ${Object.entries(st.c).map(([k, v]) => `${k} ${v}`).join(", ")}${st.page ? ` · ${st.page.replace(/\s+/g, " ")}` : ""}`;
    if (line !== last) { say(line); last = line; }
    quiet = done === lastDone ? quiet + 5 : 0; lastDone = done;
    const working = (st.c.working || 0) + (st.c.taking || 0);
    if (done >= st.n && !working) break;
    if (quiet > 30 * 60) { say("no progress for 30 minutes: stopping"); break; }
    if (Date.now() - t0 > (st.n * 4 + 15) * 60000) { say("time limit reached"); break; }
  }
  const res = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(PID)}); const t = await s.loadTool("fulltexts");
    const out = {}; for (const r of p.records) { const f = p.fulltext?.[r.rid]; out[r.rid] = { method: f?.method || "", chars: f?.chars || 0, text: f && !f.failed ? await s.getText(p.id, r.rid) : "",
      status: t?.results?.["r" + r.rid]?.status || "", error: t?.results?.["r" + r.rid]?.error || "" }; } return out`);
  await mkdir(join(OUT, "extension-texts"), { recursive: true });
  const papers = [];
  for (const r of included) {
    const g = res[r.rid] || {};
    const got = (g.text || "").length >= 4000;
    if (got) await writeFile(join(OUT, "extension-texts", `${r.rid}.txt`), g.text);
    papers.push({ rid: r.rid, doi: r.doi, got, method: g.method, chars: g.chars, status: g.status, error: g.error, is_paper: got ? isPaper(r, g.text) : "" });
  }
  await writeFile(join(OUT, "fulltext-log.json"), JSON.stringify({ date: new Date().toISOString(), network: opt("network", ""), papers, minutes: Math.round((Date.now() - t0) / 60000) }, null, 1));
  say(`extension: ${papers.filter(p => p.got).length} of ${included.length} papers with a full text (${papers.filter(p => p.got && !p.is_paper).length} not clearly that paper); log in fulltext-log.json`);
}

if (STAGE === "extraction") {
  if (!opt("model-server")) { console.error("--model-server is needed for extraction"); await cleanup(); process.exit(1); }
  const model = opt("model", "gemma4-12b");
  // the known texts, so every paper is extracted (the fulltext stage tests getting them)
  const texts = {};
  if (KNOWN) for (const r of included) { const f = join(KNOWN, `${r.rid}.txt`); if (existsSync(f)) texts[r.rid] = await readFile(f, "utf8"); }
  await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(PID)}); const T = ${JSON.stringify(texts)};
    for (const [rid, t] of Object.entries(T)) { await s.putText(p.id, rid, t); p.fulltext[rid] = { method: "known before the test", chars: t.length }; }
    const st = s.getSettings(); st.backends = (st.backends || []).filter(b => b.id !== "e2e-local");
    st.backends.push({ id: "e2e-local", label: "Local server (${model})", kind: "compatible", baseUrl: location.origin + "/llm/v1", model: ${JSON.stringify(model)}, apiKey: "",
      contextTokens: ${Number(opt("context", 32768))}, concurrency: ${Number(opt("concurrency", 4))}, modelChosen: true });
    st.activeBackend = "e2e-local"; s.setSettings(st); await s.saveProject(p); return Object.keys(T).length`).then(n => say(`${n} known texts put in the test copy; model ${model} through ${BASE}/llm/v1`));
  await tab.js(`sessionStorage.setItem("extraction-tab:${PID}", "extract"); return true`);
  await go(`${BASE}/#/p/${PID}/extraction`, 3000);
  const label = await tab.js(`const b = [...document.querySelectorAll("button")].find(b => /^Run \\d+ items? with /.test(b.textContent.trim())); if (b) b.click(); return b ? b.textContent.trim() : ""`);
  if (!label) { console.error("step 7 shows no 'Run … with …' button:"); console.log(await tab.js(`return document.querySelector("main")?.innerText.slice(0, 1500)`)); await cleanup(); process.exit(1); }
  const N = Number(label.match(/^Run (\d+)/)[1]);
  say(`${label}`);
  const t0 = Date.now(); let lastN = -1, quiet = 0, runId = "";
  for (;;) {
    await sleep(10000);
    const st = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(PID)}); const ids = Object.keys(p.extraction.runs);
      const id = ids[ids.length - 1] || ""; const log = document.querySelector(".log")?.innerText || "";
      return { id, n: id ? Object.keys(p.extraction.runs[id].results || {}).length : 0, errors: (log.match(/error|failed/gi) || []).length, running: [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Stop") }`).catch(() => null);
    if (!st) continue;
    runId = st.id;
    if (st.n !== lastN) { say(`extraction: ${st.n}/${N}${st.errors ? ` · ${st.errors} errors in the log` : ""}`); lastN = st.n; quiet = 0; } else quiet += 10;
    if (st.n >= N || (!st.running && Date.now() - t0 > 60000)) break;
    if (quiet > 20 * 60) { say("no progress for 20 minutes: stopping"); break; }
  }
  const run = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(PID)}); return p.extraction.runs[${JSON.stringify(runId)}] || null`);
  const errs = await tab.js(`return (document.querySelector(".log")?.innerText || "").split("\\n").filter(l => /error|failed/i.test(l)).slice(0, 30)`).catch(() => []);
  const cmpId = opt("compare-run", ""), agreement = agreementWith(run, cmpId);
  await writeFile(join(OUT, "extraction-run.json"), JSON.stringify(run, null, 1));
  await writeFile(join(OUT, "extraction-log.json"), JSON.stringify({ date: new Date().toISOString(), model, backend: "local server via sieve serve", papers: Object.keys(run?.results || {}).length,
    minutes: Math.round((Date.now() - t0) / 60000), errors: errs.length, error_lines: errs, compare_run: cmpId || null, agreement }, null, 1));
  say(`extraction: ${Object.keys(run?.results || {}).length} of ${N} papers; results in extraction-run.json`);
}

tab.ws.close(); await cleanup(); process.exit(0);
