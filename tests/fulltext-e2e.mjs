#!/usr/bin/env node
// Browser test of step 5 (full texts) and the full-text exclusion reasons, in the real app:
//  - PDFs added through the real file chooser stay linked to their records when the person goes back to the
//    project list and reopens the project while the PDFs are still being read;
//  - a text stored without its project entry (lost by an earlier version) is listed again;
//  - "Add PDF for this record" saves at once;
//  - a full-text exclusion needs a reason, and the flow diagram lists the reasons with their counts.
//
//   node tests/fulltext-e2e.mjs        (CHROME=/path/to/chrome to choose the browser)
// Needs Node >= 22 (global WebSocket), Python 3 and Chrome/Chromium.
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const REPO = new URL("..", import.meta.url).pathname;
const PORT = 8790 + Math.floor(Math.random() * 100), DEBUG = 9300 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`;
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!CHROME) { console.error("Chrome not found: set CHROME=/path/to/chrome"); process.exit(2); }

// A small, valid one-page PDF with a text layer.
function makePdf(lines) {
  const esc = s => s.replace(/[\\()]/g, m => `\\${m}`);
  const stream = `BT /F1 10 Tf 40 800 Td 12 TL ${lines.map(l => `(${esc(l)}) Tj T*`).join(" ")} ET`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const offs = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const N = 24;   // enough PDFs that reading them takes longer than going back and reopening the project
const recs = Array.from({ length: N }, (_, i) => {
  const k = String(i + 1).padStart(3, "0");
  return { rid: String(i + 1), title: `Peer writing groups for doctoral students: evaluation ${k}`, doi: `10.5555/sieve.ft${k}x`, year: 2020, abstract: "Writing groups." };
});
const dir = await mkdtemp(join(tmpdir(), "sieve-ft-"));
const pdfDir = join(dir, "pdfs"); await mkdir(pdfDir);
const body = Array.from({ length: 50 }, (_, i) => `Line ${i + 1}: doctoral students met weekly in a peer writing group and reported on their writing confidence.`);
const files = [];
for (const r of recs.slice(0, N - 1)) {   // the last record gets its PDF through "Add PDF for this record"
  const f = join(pdfDir, `paper-${r.rid}.pdf`);
  await writeFile(f, makePdf([r.title, `https://doi.org/${r.doi}`, ...body]));
  files.push(f);
}
const single = join(pdfDir, "single.pdf");
await writeFile(single, makePdf([recs[N - 1].title, `https://doi.org/${recs[N - 1].doi}`, ...body]));

const profile = join(dir, "profile");
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-sandbox", "--window-size=1300,1000", "about:blank"], { stdio: "ignore" });
const cleanup = async () => { chrome.kill(); server.kill(); await new Promise(r => setTimeout(r, 300)); await rm(dir, { recursive: true, force: true }).catch(() => {}); };
for (let i = 0; i < 60; i++) {
  const ok = await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false);
  if (ok) break;
  await new Promise(r => setTimeout(r, 250));
}

const tabs = await (await fetch(`http://localhost:${DEBUG}/json/list`)).json();
const ws = new WebSocket(tabs.find(t => t.type === "page").webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0; const waiting = new Map(); const errors = []; let chooser = null;
ws.addEventListener("message", e => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === "Page.fileChooserOpened") chooser = m.params;
  if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map(a => a.value || a.description).join(" "));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async expr => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) process.exitCode = 1; };
const click = text => js(`const scope=[...document.querySelectorAll(".modal-bg")].pop() || document; const b=[...scope.querySelectorAll("button,a.btn")].find(x=>x.textContent.trim().startsWith(${JSON.stringify(text)})); if(!b) return false; b.click(); return true;`);
const chooseFiles = async (button, paths) => {
  chooser = null;
  await click(button);
  for (let i = 0; i < 40 && !chooser; i++) await sleep(100);
  if (!chooser) return false;
  await send("DOM.setFileInputFiles", { files: paths, backendNodeId: chooser.backendNodeId });
  return true;
};
const saved = (pid, rid) => js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(pid)}); return p.fulltext[${JSON.stringify(rid)}] || null;`);

try {
  await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
  await send("Network.enable"); await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Page.setInterceptFileChooserDialog", { enabled: true });
  await send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1500);

  // A project with records included at title/abstract, two criteria, and one text that lost its entry.
  const pid = await js(`
    const s = await import("/js/store.js");
    const p = s.emptyProject("Full-text test");
    p.records = ${JSON.stringify(recs)};
    p.criteria = [{ id: "students", label: "Research students", description: "" }, { id: "group", label: "Peer writing group", description: "" }];
    for (const r of p.records) p.screening.human[r.rid] = { decision: "Include", by: "you" };
    await s.saveProject(p);
    await s.putText(p.id, "lost", "x");   // not a record: must not be listed
    return p.id;`);

  // 1. PDFs added, then back to the project list and the project reopened while they are still being read.
  await js(`location.hash = "#/p/${pid}/fulltext"`); await sleep(1500);
  check(await chooseFiles("Add PDFs…", files), "full text: the file chooser opens for 'Add PDFs'");
  await sleep(150);
  await js(`location.hash = "#/"`); await sleep(150);
  // Reopened on another step: step 5 would list stored texts again by itself, which would hide a lost save.
  await js(`location.hash = "#/p/${pid}/records"`);
  for (let i = 0; i < 100; i++) { if (await js(`return !!document.querySelector(".modal-bg") && /PDFs added/.test(document.querySelector(".modal-bg").innerText)`)) break; await sleep(200); }
  await sleep(800);
  await js(`location.hash = "#/"`); await sleep(500);   // the records page saves the open project too: let it
  const after = await js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(pid)}); return Object.keys(p.fulltext).length;`);
  check(after === N - 1, `full text: all ${N - 1} PDFs still linked after going back mid-upload (got ${after})`);
  await js(`location.hash = "#/"`); await sleep(500);
  await js(`location.hash = "#/p/${pid}/fulltext"`); await sleep(1500);
  check(await js(`return document.querySelector(".stats .stat b")?.textContent`) === `${N - 1}/${N}`, `full text: page shows ${N - 1}/${N} with full text after reopening`);

  // 2. A stored text without its entry is listed again.
  await js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(pid)}); delete p.fulltext["1"]; delete p.fulltext["2"]; await s.saveProject(p);`);
  await js(`location.hash = "#/"`); await sleep(500);
  await js(`location.hash = "#/p/${pid}/fulltext"`); await sleep(1500);
  await sleep(600);
  const relinked = await saved(pid, "1");
  check(relinked?.chars > 1500 && !relinked.failed, "full text: a stored text that lost its entry is listed again");
  check(!(await saved(pid, "lost")), "full text: a stored text of no record is not listed");

  // 3. "Add PDF for this record" keeps the PDF without pressing Save text.
  await js(`[...document.querySelectorAll("tr.clickable")].find(tr => tr.firstElementChild?.textContent === "${N}")?.click()`); await sleep(500);
  check(await chooseFiles("Add PDF for this record", [single]), "full text: chooser opens in the record dialog");
  for (let i = 0; i < 40 && !(await saved(pid, String(N))); i++) await sleep(200);
  await js(`location.hash = "#/"`); await sleep(500);
  check((await saved(pid, String(N)))?.chars > 1500, "full text: a PDF added for one record is saved at once (dialog left without Save text)");

  // 4. Full-text exclusion needs a reason; the diagram lists reasons with counts.
  await js(`sessionStorage.setItem("screen-stage", "ft"); sessionStorage.removeItem("screen-filter"); location.hash = "#/p/${pid}/screening"`); await sleep(1500);
  await js(`[...document.querySelectorAll("tr.clickable")].find(tr => tr.firstElementChild?.textContent === "1")?.click()`); await sleep(500);
  await click("Exclude"); await sleep(300);
  const refused = await js(`const m = [...document.querySelectorAll(".modal-bg")].pop() || document.querySelector(".rec-decide"); return { modal: !!m, rows: document.querySelectorAll("tr.clickable").length, errs: m ? [...m.querySelectorAll(".err-text")].map(e => (e.hidden ? "hidden: " : "shown: ") + e.textContent.slice(0, 50)) : [], buttons: m ? [...m.querySelectorAll("button")].map(b => b.textContent.trim().slice(0, 20)).slice(0, 12) : [] }`);
  if (!refused.errs.some(e => e.startsWith("shown: Give the reason"))) console.log("   exclude without reason:", JSON.stringify(refused));
  check(refused.errs.some(e => e.startsWith("shown: Give the reason")), "screening (full text): Exclude without a reason is refused with a message");
  check(!(await js(`const s = await import("/js/store.js"); return (await s.loadProject(${JSON.stringify(pid)})).screening.human_ft?.["1"] || null`)), "screening (full text): no decision saved without a reason");
  check(await click("Not met: Peer writing group"), "screening (full text): reasons offered per criterion");
  await click("Exclude"); await sleep(800);
  const d1 = await js(`const s = await import("/js/store.js"); return (await s.loadProject(${JSON.stringify(pid)})).screening.human_ft?.["1"] || null`);
  check(d1?.decision === "Exclude" && d1.reason === "Not met: Peer writing group", "screening (full text): exclusion saved with the picked reason");
  // An exclusion from before reasons were required.
  await js(`const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(pid)}); p.screening.human_ft["2"] = { decision: "Exclude", reason: "" }; await s.saveProject(p);`);
  await js(`location.hash = "#/"`); await sleep(400);
  await js(`location.hash = "#/p/${pid}/screening"`); await sleep(1500);
  check(await js(`return [...document.querySelectorAll("button")].some(b => b.textContent.startsWith("exclusions without reason 1"))`), "screening (full text): filter for exclusions without a reason");
  check(await js(`return document.body.innerText.includes("reason missing")`), "screening (full text): 'reason missing' shown in the table");
  await js(`location.hash = "#/p/${pid}/report"`); await sleep(1500);
  const svg = await js(`return document.querySelector(".prisma svg")?.textContent || ""`);
  check(svg.includes("Reports excluded: n = 2") && svg.includes("Not met: Peer writing group: n = 1") && svg.includes("reason not recorded: n = 1"), "report: flow diagram lists each reason with its count");
  check(await js(`return document.body.innerText.includes("1 of 2 full-text exclusions have no reason")`), "report: warns about exclusions without a reason");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.slice(0, 3).join(" | ")}` : ""}`);
} finally {
  await cleanup();
}
// An open DevTools connection can keep node running after the browser is gone: end explicitly.
process.exit(process.exitCode ?? 0);
