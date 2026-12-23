#!/usr/bin/env node
// Browser test of the Sieve full-texts extension (extension/) in Chrome, against a local stand-in publisher:
// an article page with a citation_pdf_url, a PDF that needs a library-proxy cookie, a "Just a moment" check page,
// and a library proxy. Covers: the bridge on a Sieve page, the library link from the settings, waiting for the
// person at a check page, the toolbar list saving to Downloads, and step 5 of a project collecting a full text.
//
//   node tests/extension-e2e.mjs        # needs Python 3 and Google Chrome / Chromium; no internet except pdf.js for step 5
import { mkdtemp, rm, readdir, mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const REPO = new URL("..", import.meta.url).pathname;
const EXT = join(REPO, "extension");
const PORT = 8890 + Math.floor(Math.random() * 50), PUB = 8950 + Math.floor(Math.random() * 40), DEBUG = 9500 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`, PUBLISHER = `http://127.0.0.1:${PUB}`;
const CHROME = process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(existsSync);
if (!CHROME) { console.error("Chrome not found: set CHROME=/path/to/chrome"); process.exit(2); }

// ---- a minimal PDF with one line of text
function makePdf(text) {
  const esc = s => s.replace(/[()\\]/g, "\\$&");
  const stream = `BT /F1 11 Tf 40 760 Td (${esc(text)}) Tj ET`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n", offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
const TITLE = "Detecting adverse drug events in clinical notes with transformers";
const pdf = makePdf(`${TITLE}. Journal of Test Informatics 2024. Abstract: we detect adverse drug events in notes. `.repeat(3));

// ---- the stand-in publisher and library proxy
const page = (title, body) => `<!doctype html><html><head><title>${title}</title>${body.head || ""}</head><body>${body.body || ""}</body></html>`;
const pub = createServer((req, res) => {
  const u = new URL(req.url, PUBLISHER), cookie = req.headers.cookie || "";
  if (u.pathname === "/proxy") { res.writeHead(302, { location: u.searchParams.get("url"), "set-cookie": "libraryaccess=1; Path=/" }); return res.end(); }
  if (u.pathname === "/article/1") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { head: '<meta name="citation_pdf_url" content="/pdf/1.pdf">', body: `<h1>${TITLE}</h1>` })); }
  if (u.pathname === "/article/3") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><a href="/pdf/3.pdf">Download PDF</a>` })); }
  // a check that a person passes (here: a cookie the test sets, as the check's own page would), then the article
  if (u.pathname === "/article/4") { res.writeHead(/passed=1/.test(cookie) ? 200 : 403, { "content-type": "text/html" }); return res.end(/passed=1/.test(cookie)
    ? page(TITLE, { head: '<meta name="citation_pdf_url" content="/pdf/1.pdf">', body: `<h1>${TITLE}</h1>` }) : page("Just a moment...", { body: "<p>Checking your browser</p>" })); }
  // after the check: a normal article page that still carries Cloudflare's script and a sign-in box in its header
  if (u.pathname === "/article/5") { res.writeHead(/passed5=1/.test(cookie) ? 200 : 403, { "content-type": "text/html" }); return res.end(/passed5=1/.test(cookie)
    ? page(TITLE, { head: '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>', body: `<header><form><input name="u"><input type="password" name="p"><button>Sign in</button></form></header><h1>${TITLE}</h1><p>${"Abstract: adverse drug events in notes. ".repeat(60)}</p><a href="/pdf/1.pdf">PDF</a>` })
    : page("Just a moment...", { body: "<p>Checking your browser</p>" })); }
  // articles that declare their DOI (citation_doi), for the person's own tabs; 7 first shows a check
  if (u.pathname === "/article/6") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { head: '<meta name="citation_doi" content="10.5555/sieve.watch6"><meta name="citation_pdf_url" content="/pdf/1.pdf">', body: `<h1>${TITLE}</h1>` })); }
  if (u.pathname === "/article/7") { res.writeHead(/passed7=1/.test(cookie) ? 200 : 403, { "content-type": "text/html" }); return res.end(/passed7=1/.test(cookie)
    ? page(TITLE, { head: '<meta name="citation_doi" content="10.5555/sieve.watch7"><meta name="citation_pdf_url" content="/pdf/1.pdf">', body: `<h1>${TITLE}</h1>` }) : page("Just a moment...", { head: '<meta name="citation_doi" content="10.5555/sieve.watch7">', body: "<p>Checking your browser</p>" })); }
  if (u.pathname === "/article/2") { res.writeHead(403, { "content-type": "text/html" }); return res.end(page("Just a moment...", { body: "<p>Checking your browser</p>" })); }
  // a Download PDF button that posts a form (as IOS Press does), an icon link whose words are in aria-label, a link a
  // script adds late, and a page without any PDF link (the person clicks the site's own button)
  if (u.pathname === "/article/8") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><form action="/Download/Pdf" method="post"><input type="hidden" name="id" value="8"/><div class="button getpdf">Download PDF</div></form>` })); }
  if (u.pathname === "/Download/Pdf" && req.method === "POST") { let b = ""; req.on("data", d => { b += d; }); req.on("end", () => { if (/id=8/.test(b)) { res.writeHead(200, { "content-type": "application/pdf", "content-disposition": "attachment; filename=x.pdf" }); res.end(pdf); } else { res.writeHead(400); res.end(); } }); return; }
  if (u.pathname === "/article/9") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><a href="/doi/epdf/9" aria-label="Download PDF"><svg viewBox="0 0 24 24" width="16" height="16">${'<path d="M12 2L2 7l10 5 10-5-10-5z"/>'.repeat(12)}</svg></a>` })); }
  if (u.pathname === "/doi/epdf/9") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }
  if (u.pathname === "/article/10") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><script>setTimeout(() => document.body.insertAdjacentHTML("beforeend", '<a href="/pdf/1.pdf">PDF</a>'), 4000)</script>` })); }
  if (u.pathname === "/article/11") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><p>Read online</p>` })); }
  // a reader page (Atypon /doi/epdf/), whose PDF is at /doi/pdf/<DOI>
  if (u.pathname === "/doi/epdf/10.5555/reader14") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><div id="reader">pages render here</div>` })); }
  if (u.pathname === "/doi/pdf/10.5555/reader14") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }
  // a PDF only as a download (attachment), behind a button without the word PDF
  if (u.pathname === "/article/12") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><a id="get" href="/files/12">Get this article</a>` })); }
  if (u.pathname === "/files/12") { res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": "attachment; filename=article-12.pdf" }); return res.end(pdf); }
  // an Ovid-style address: the DOI with words after it, no DOI tag on the page
  if (u.pathname.startsWith("/jnls/x/pdf/10.5555/sieve.watch13")) { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><a href="/pdf/1.pdf">Download PDF</a>` })); }
  // ScienceDirect-like: the PDF link (/pdfft) works only when the tab opens it (a page's fetch is refused), and
  // redirects to a signed address elsewhere that anyone can read; and a page whose "Read" button opens the PDF in a new tab
  if (u.pathname === "/article/16") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><a href="/science/pii/16/pdfft?md5=x" target="_blank" aria-label="View PDF. Opens in a new window.">View PDF</a>` })); }
  if (u.pathname === "/science/pii/16/pdfft") {
    if (req.headers["sec-fetch-dest"] !== "document") { res.writeHead(403, { "content-type": "text/html" }); return res.end(page("There was a problem providing the content you requested", { body: "<p>Please open it in your browser</p>" })); }
    res.writeHead(302, { location: "/s3/main.pdf?X-Amz-Expires=300&pii=16" }); return res.end();
  }
  if (u.pathname === "/s3/main.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }
  if (u.pathname === "/article/17") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page(TITLE, { body: `<h1>${TITLE}</h1><button id="read" onclick="window.open('/s3/main.pdf?X-Amz-Expires=300&pii=17')">Read this article</button>` })); }
  if (u.pathname === "/assets/311978/main.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }   // no DOI in the address (ScienceDirect)
  if (u.pathname === "/pdf/1.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }
  if (u.pathname === "/pdf/3.pdf") {
    if (!/libraryaccess=1/.test(cookie)) { res.writeHead(403, { "content-type": "text/html" }); return res.end(page("No access", { body: "Log in via your library" })); }
    res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf);
  }
  res.writeHead(404); res.end();
}).listen(PUB);

const profile = await mkdtemp(join(tmpdir(), "sieve-ext-e2e-")), downloads = join(profile, "dl");
// extension downloads go to the profile's download folder (not the page download behaviour): set it before start
await mkdir(join(profile, "Default"), { recursive: true });
await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true } }));
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
// Branded Chrome ignores --load-extension; the supported way for tests is Extensions.loadUnpacked over the DevTools pipe.
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-pipe", `--remote-debugging-port=${DEBUG}`, "--enable-unsafe-extension-debugging", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-sandbox", "--window-size=1300,1000", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const pipeOut = chrome.stdio[3], pipeIn = chrome.stdio[4];
let pipeBuf = ""; const pipeWait = new Map();
pipeIn.on("data", d => { pipeBuf += d.toString(); let i; while ((i = pipeBuf.indexOf("\0")) >= 0) { const m = JSON.parse(pipeBuf.slice(0, i)); pipeBuf = pipeBuf.slice(i + 1); if (m.id && pipeWait.has(m.id)) { pipeWait.get(m.id)(m); pipeWait.delete(m.id); } } });
const pipeSend = (id, method, params) => new Promise(r => { pipeWait.set(id, r); pipeOut.write(JSON.stringify({ id, method, params }) + "\0"); });
const cleanup = async () => { chrome.kill(); server.kill(); pub.close(); await new Promise(r => setTimeout(r, 300)); await rm(profile, { recursive: true, force: true }).catch(() => {}); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 60; i++) { if (await Promise.all([fetch(`http://localhost:${DEBUG}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false)) break; await sleep(250); }
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) process.exitCode = 1; };

// DevTools connection to one target
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r, { once: true }));
  let id = 0; const waiting = new Map(), errors = [];
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async expr => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result?.result?.value; };
  await send("Runtime.enable"); await send("Page.enable").catch(() => {});
  return { ws, send, js, errors };
}
const targets = async () => (await fetch(`http://localhost:${DEBUG}/json/list`)).json();
const extId = (await pipeSend(1, "Extensions.loadUnpacked", { path: EXT })).result?.id || "";
await sleep(1500);
check(!!extId, `extension loaded (${extId || "not found"})`);
if (!extId) { await cleanup(); process.exit(1); }

const tab = await connect((await targets()).find(t => t.type === "page").webSocketDebuggerUrl);
// pdf.js comes from cdnjs; serve it through Node so the test does not depend on the browser's own network
const cdn = new Map();
tab.ws.addEventListener("message", async e => {
  const m = JSON.parse(e.data);
  if (m.method !== "Fetch.requestPaused") return;
  const url = m.params.request.url;
  try {
    if (!cdn.has(url)) { const r = await fetch(url); cdn.set(url, { status: r.status, type: r.headers.get("content-type") || "application/javascript", body: Buffer.from(await r.arrayBuffer()).toString("base64") }); }
    const c = cdn.get(url);
    tab.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: c.status, body: c.body,
      responseHeaders: [{ name: "content-type", value: c.type }, { name: "access-control-allow-origin", value: "*" }] });
  } catch { tab.send("Fetch.continueRequest", { requestId: m.params.requestId }); }
});
await tab.send("Fetch.enable", { patterns: [{ urlPattern: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/*" }] });
const browserWs = await connect((await (await fetch(`http://localhost:${DEBUG}/json/version`)).json()).webSocketDebuggerUrl);
// (no Browser.setDownloadBehavior: it overrides the file names extensions give; the profile's folder is set above)

// ---- settings page: library access link → the stand-in proxy
await tab.send("Page.navigate", { url: `chrome-extension://${extId}/options.html` }); await sleep(800);
await tab.js(`document.getElementById("prefix").value = ${JSON.stringify(`${PUBLISHER}/proxy?url=`)}; document.getElementById("delay").value = "5"; document.getElementById("save").click(); return true`);
await sleep(400);
check(/allowed/.test(await tab.js(`return document.getElementById("accessState").textContent`)), "settings: access to article pages allowed (Chrome grants it at install)");

// ---- a Sieve page talks to the extension
await tab.send("Page.navigate", { url: `${BASE}/#/tools` }); await sleep(1500);
const ver = await tab.js(`return document.documentElement.dataset.sieveExtension || ""`);
check(ver === JSON.parse(readFileSync(join(EXT, "manifest.json"), "utf8")).version, `Sieve page sees the extension (version ${ver})`);
const one = await tab.js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/1`)}, title: "t1" }, { total: 1, last: true }); return { ok: r.ok, source: r.source, pdf: r.base64 ? atob(r.base64).slice(0, 5) : "", error: r.error }`);
check(one.ok && one.pdf === "%PDF-", `article with citation_pdf_url → PDF via ${one.source} (${one.error || "ok"})`);
const three = await tab.js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/3`)}, title: "t3" }, { total: 1, last: true }); return { ok: r.ok, source: r.source, error: r.error }`);
check(three.ok && three.source === "library", `PDF that needs library access → through the library link (${three.source || three.error})`);

// ---- a check page: the run waits for the person, Continue resumes
await tab.js(`const x = await import("/js/extension.js"); window.__needs = ""; x.onExtensionProgress(s => { if (s.needs) window.__needs = s.needs; }); window.__res = x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/2`)}, title: "t2" }, { total: 1, last: true }).then(r => (window.__done = r)); return true`);
let needs = "";
for (let i = 0; i < 40 && !needs; i++) { await sleep(500); needs = await tab.js(`return window.__needs`); }
check(/confirm|Log in/i.test(needs), `a "Just a moment" page stops the run and asks the person (${needs.slice(0, 60)}…)`);
await tab.js(`const x = await import("/js/extension.js"); await x.extensionContinue(); return true`);
let done = null;
for (let i = 0; i < 60 && !done; i++) { await sleep(500); done = await tab.js(`return window.__done || null`); }
check(done && !done.ok, `after Continue the paper is reported as not found (${done?.error})`);

// ---- PDFs that are harder to see: a form button, an icon link, a link added late
const getVia = n => tab.js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(PUBLISHER)} + "/article/${n}", title: "t${n}" }, { total: 1, last: true }); return { ok: r.ok, pdf: r.base64 ? atob(r.base64).slice(0, 5) : "", error: r.error }`);
const r8 = await getVia(8);
check(r8.ok && r8.pdf === "%PDF-", `a Download PDF button that posts a form (IOS Press) gives the PDF (${r8.error || "ok"})`);
const r9 = await getVia(9);
check(r9.ok && r9.pdf === "%PDF-", `an icon link whose words are in aria-label ("Download PDF") gives the PDF (${r9.error || "ok"})`);
const r10 = await getVia(10);
check(r10.ok && r10.pdf === "%PDF-", `a PDF link that the page's script adds late is found on a second look (${r10.error || "ok"})`);

const r14 = await tab.js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/doi/epdf/10.5555/reader14`)}, title: "t14" }, { total: 1, last: true }); return { ok: r.ok, error: r.error }`);
check(r14.ok, `a reader page (/doi/epdf/) gives the PDF from the journal's /doi/pdf/ address (${r14.error || "ok"})`);

const r16 = await tab.js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/16`)}, title: "t16", attended: true }, { total: 1, last: true }); return { ok: r.ok, error: r.error }`);
check(r16.ok, `a PDF link that only works when the tab opens it, redirecting elsewhere (ScienceDirect /pdfft), is taken automatically, without asking the person (${r16.error || "ok"})`);
await tab.js(`const x = await import("/js/extension.js"); window.__wf17 = ""; x.onExtensionProgress(s => { if (s.waitFor) window.__wf17 = s.waitFor; }); window.__d17 = null; x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/17`)}, title: "t17", attended: true }, { total: 1, last: true }).then(r => (window.__d17 = r)); return true`);
let wf17 = "";
for (let i = 0; i < 40 && wf17 !== "pdf"; i++) { await sleep(500); wf17 = await tab.js(`return window.__wf17`); }
const t17 = (await targets()).find(t => t.type === "page" && /article\/17/.test(t.url));
if (t17) { const c = await connect(t17.webSocketDebuggerUrl); await c.send("Runtime.evaluate", { expression: `document.getElementById("read").click()`, userGesture: true }); c.ws.close(); }
let d17 = null;
for (let i = 0; i < 40 && !d17; i++) { await sleep(500); d17 = await tab.js(`return window.__d17`); }
check(wf17 === "pdf" && d17?.ok, `the PDF the person opens in a new tab from the article ("View PDF" in a new window) is taken while Sieve waits (${d17?.error || (d17?.ok ? "ok" : "no answer")})`);

// ---- attended, the PDF only comes as a download when the person clicks: the download is taken
await tab.js(`const x = await import("/js/extension.js"); window.__wf12 = ""; x.onExtensionProgress(s => { if (s.waitFor) window.__wf12 = s.waitFor; }); window.__d12 = null; x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/12`)}, title: "t12", attended: true }, { total: 1, last: true }).then(r => (window.__d12 = r)); return true`);
let wf12 = "";
for (let i = 0; i < 40 && wf12 !== "pdf"; i++) { await sleep(500); wf12 = await tab.js(`return window.__wf12`); }
const t12 = (await targets()).find(t => t.type === "page" && /article\/12/.test(t.url));
if (t12) { const c = await connect(t12.webSocketDebuggerUrl); await c.js(`document.getElementById("get").click(); return true`).catch(() => {}); c.ws.close(); }
let d12 = null;
for (let i = 0; i < 40 && !d12; i++) { await sleep(500); d12 = await tab.js(`return window.__d12`); }
check(d12?.ok && atob(d12.base64 || "").startsWith("%PDF-"), `the PDF the person downloads with the site's button is taken, without saying they are done (${d12?.error || (d12?.ok ? "ok" : "no answer")})`);

// ---- no PDF link at all, attended: the person's turn to click the PDF button; badge "you"; the PDF that opens is taken
const popNew = await browserWs.send("Target.createTarget", { url: `chrome-extension://${extId}/popup.html` });
await sleep(800);
const popT = (await targets()).find(t => t.id === popNew.result?.targetId) || (await targets()).find(t => /popup\.html/.test(t.url));
const popC = popT ? await connect(popT.webSocketDebuggerUrl) : null;
await tab.js(`const x = await import("/js/extension.js"); window.__wf = ""; x.onExtensionProgress(s => { if (s.waitFor) window.__wf = s.waitFor; }); window.__d11 = null; x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/11`)}, title: "t11", attended: true }, { total: 1, last: true }).then(r => (window.__d11 = r)); return true`);
let wf = "";
for (let i = 0; i < 40 && !wf; i++) { await sleep(500); wf = await tab.js(`return window.__wf`); }
const badgeTurn = popC ? await popC.js(`return [await chrome.action.getBadgeText({}), await chrome.action.getTitle({})]`) : ["", ""];
check(wf === "pdf" && badgeTurn[0] === "you" && /click the PDF button/.test(badgeTurn[1]), `no PDF link on the page: the person's turn to click the PDF button, badge "you" with the reason (${wf} · ${badgeTurn.join(" · ")})`);
const t11 = (await targets()).find(t => t.type === "page" && /article\/11/.test(t.url));
if (t11) { const c = await connect(t11.webSocketDebuggerUrl); await c.js(`location.href = "/pdf/1.pdf"; return true`).catch(() => {}); c.ws.close(); }
let d11 = null;
for (let i = 0; i < 40 && !d11; i++) { await sleep(500); d11 = await tab.js(`return window.__d11`); }
check(d11?.ok && d11.base64 && atob(d11.base64).startsWith("%PDF-"), `the PDF the person opens is taken (${d11?.error || (d11?.ok ? "ok" : "no answer")})`);
await sleep(300);
const badgeAfter = popC ? await popC.js(`return await chrome.action.getBadgeText({})`) : "?";
check(badgeAfter !== "you", `after the paper the badge no longer says "you" (${JSON.stringify(badgeAfter)})`);
popC?.ws.close();

// ---- toolbar list: PDFs saved to Downloads/sieve-pdfs
await tab.send("Page.navigate", { url: `chrome-extension://${extId}/popup.html` }); await sleep(800);
await tab.js(`await chrome.runtime.sendMessage({ type: "list", jobs: [{ url: ${JSON.stringify(`${PUBLISHER}/article/1`)}, title: "List paper one" }], save: true }); return true`);
let files = [];
for (let i = 0; i < 60 && !files.length; i++) { await sleep(500); files = await readdir(join(downloads, "sieve-pdfs")).catch(() => []); }
if (!files.length) console.log("   popup log:", JSON.stringify(await tab.js(`return (await chrome.runtime.sendMessage({ type: "status" })).log`)),
  JSON.stringify(await tab.js(`return (await chrome.downloads.search({})).map(d => [d.filename, d.state, d.error, d.url.slice(0, 40)])`)));
check(files.some(f => f.endsWith(".pdf")), `toolbar list saves the PDF in Downloads/sieve-pdfs (${files.join(", ")})`);
// The popup says what came out of it: found, where it is saved; and a paper that fails is listed with a plain reason.
await sleep(800);
const pop = await tab.js(`return { state: document.getElementById("state").innerText, start: document.getElementById("start").disabled, stop: document.getElementById("stop").disabled, routes: document.getElementById("routes").innerText }`);
check(/Finished: 1 of 1 PDF found/.test(pop.state) && /saved in Downloads\/sieve-pdfs/.test(pop.state) && !pop.start && pop.stop && /Routes:/.test(pop.routes),
  `popup: outcome with the number found and where it is saved, buttons enabled correctly (${JSON.stringify(pop)})`);
await tab.js(`await chrome.runtime.sendMessage({ type: "list", jobs: [{ url: ${JSON.stringify(`${PUBLISHER}/no-such-article`)}, title: "Missing paper" }], save: true }); return true`);
let fail = "";
for (let i = 0; i < 60 && !/Finished/.test(fail); i++) { await sleep(500); fail = await tab.js(`return document.getElementById("state").innerText + " || " + document.getElementById("result").innerText`); }
check(/Finished: 0 of 1/.test(fail) && /1 not found/.test(fail) && /Missing paper/.test(fail), `popup: a paper not found is listed with a reason in plain words (${fail.replace(/\n/g, " ").slice(0, 300)})`);

// ---- step 5 of a project: the extension collects the missing full text
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1200);
await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("Extension test");
  p.records = [{ rid: "1", title: ${JSON.stringify(TITLE)}, link: ${JSON.stringify(`${PUBLISHER}/article/1`)}, year: "2024", source: "test" }];
  await s.saveProject(p); window.__pid = p.id; location.hash = "#/p/" + p.id + "/fulltext"; return true`);
await sleep(2000);
const way2 = await tab.js(`window.confirm = () => true; const b = [...document.querySelectorAll(".ft-way button")].find(b => b.textContent.startsWith("Get them together")); if (b) b.click(); return !!b`);
await sleep(1500);
check(way2 && /#\/tools\/fulltexts/.test(await tab.js(`return location.hash`)), "step 5, way 2 (the browser extension) opens the guided Full texts page with the missing papers");
await tab.js(`const b = [...document.querySelectorAll("button")].find(b => b.textContent === "Start"); if (b) b.click(); return !!b`);
let ft = null;
for (let i = 0; i < 80 && !ft; i++) { await sleep(500); ft = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(window.__pid); return p.fulltext["1"] || null`); }
check(ft && /^extension-/.test(ft.method) && ft.chars > 100, `step 5: the full text collected there is stored in the project (${ft?.method}, ${ft?.chars} characters)`);

// ---- "Missing full texts" list, Get: the person passes the check in the tab; the extension notices and takes the PDF
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1200);
await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("By hand test");
  p.records = [{ rid: "1", title: ${JSON.stringify(TITLE)}, link: ${JSON.stringify(`${PUBLISHER}/article/4`)}, year: "2024", source: "test" }];
  await s.saveProject(p); window.__pid = p.id; location.hash = "#/p/" + p.id + "/fulltext"; return true`);
await sleep(2000);
const got = await tab.js(`const b = [...document.querySelectorAll("button")].find(b => b.textContent === "Get"); if (b) b.click(); return !!b`);
check(got, `"Missing full texts" list has a Get button per paper when the extension is installed`);
let checkTab = null;
for (let i = 0; i < 40 && !checkTab; i++) { await sleep(500); checkTab = (await targets()).find(t => t.type === "page" && /article\/4/.test(t.url)); }
check(!!checkTab, "Get opens the paper in a tab, which shows the check");
if (checkTab) {
  await sleep(2500);
  const person = await connect(checkTab.webSocketDebuggerUrl);
  await person.js(`document.cookie = "passed=1; path=/"; location.reload(); return true`).catch(() => {});   // the person passes the check
  person.ws.close();
}
let kept = null;
for (let i = 0; i < 60 && !kept; i++) { await sleep(500); kept = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(window.__pid); return p.fulltext["1"] || null`); }
check(kept && /^extension-/.test(kept.method) && kept.chars > 100, `after the check, without Continue, the PDF is kept for that paper (${kept?.method || "nothing"}, ${kept?.chars || 0} characters)`);

// ---- tool 5, from step 5: "Get them together", Start, the person's turn on the page, both PDFs into the project
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1200);
await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("Together test");
  p.records = [{ rid: "1", title: ${JSON.stringify(TITLE)}, link: ${JSON.stringify(`${PUBLISHER}/article/1`)}, year: "2024", source: "test", journal: "Journal of Test Informatics" },
               { rid: "2", title: ${JSON.stringify(TITLE)}, link: ${JSON.stringify(`${PUBLISHER}/article/5`)}, year: "2024", source: "test", journal: "Journal of Test Informatics" }];
  await s.saveProject(p); window.__pid = p.id; location.hash = "#/p/" + p.id + "/fulltext"; return true`);
await sleep(2000);
const handed = await tab.js(`const b = [...document.querySelectorAll("button")].find(b => b.textContent.startsWith("Get them together with the extension")); if (b) b.click(); return !!b`);
await sleep(1500);
check(handed && /#\/tools\/fulltexts/.test(await tab.js(`return location.hash`)) && /Papers from your project/.test(await tab.js(`return document.querySelector("main").innerText`)),
  "step 5 hands its missing papers to the guided Full texts page (tool 5)");
await tab.js(`const x = await import("/js/extension.js"); window.__prog = []; x.onExtensionProgress(s => window.__prog.push([s.phase, s.waitFor, (s.needs || "").slice(0, 30)])); const b = [...document.querySelectorAll("button")].find(b => b.textContent === "Start"); b.click(); return true`);
let turn = "";
for (let i = 0; i < 60 && !/Your turn/.test(turn); i++) { await sleep(500); turn = await tab.js(`return document.querySelector(".ft-coach")?.innerText || ""`); }
check(/Your turn: confirm you are human on 127\.0\.0\.1/.test(turn) && /Show me the tab/.test(turn) && /Waiting \d+:\d\d of 15:00/.test(turn), `the page says it is the person's turn, where, and for how long (${turn.split("\n").slice(1, 2).join("")})`);
const pills = await tab.js(`return { rows: document.querySelectorAll("tr .pill.journal").length, text: document.querySelector("tr .pill.journal")?.textContent || "", sort: !!document.querySelector('select[aria-label="Sort by"]'), heads: document.querySelectorAll(".ft-group").length }`);
check(pills.rows === 2 && pills.text === "Journal of Test Informatics" && pills.sort && !pills.heads, `each paper shows its journal as a pill, one table, sortable (${JSON.stringify(pills)})`);
check(/I'm done: go on/.test(turn), "while it is the person's turn the page has an I'm done button (and Skip on the row)");
const curRow = await tab.js(`return document.querySelector("tr.ft-current")?.innerText.replace(/\\s+/g, " ") || ""`);
check(/your turn: check/.test(curRow) && /127\.0\.0\.1/.test(curRow) && /\bSkip\b/.test(curRow) && !/\bSkip\b/.test(turn), `the row of the paper it works on is highlighted, says what happens and has its Skip button (${curRow.slice(-70)})`);
if (!/Your turn/.test(turn)) console.log("   progress seen by the page:", JSON.stringify(await tab.js(`return window.__prog.slice(-12)`)));
const t5 = (await targets()).find(t => t.type === "page" && /article\/5/.test(t.url));
if (t5) { const person = await connect(t5.webSocketDebuggerUrl); await person.js(`document.cookie = "passed5=1; path=/"; location.reload(); return true`).catch(() => {}); person.ws.close(); }
let together = null;
for (let i = 0; i < 80; i++) { await sleep(500); together = await tab.js(`const s = await import("/js/store.js"); const p = await s.loadProject(window.__pid); return [p.fulltext["1"]?.method || "", p.fulltext["2"]?.method || ""]`); if (together.every(Boolean)) break; }
check(together.every(m => /^extension-/.test(m)), `both PDFs went into the project, the second after the person's check (${together.join(", ")})`);
await sleep(1500);
const coachDone = await tab.js(`return document.querySelector(".ft-coach")?.innerText || ""`);
check(/every paper has a full text/.test(coachDone) && /Everything \(zip\)/.test(await tab.js(`return document.querySelector("main").innerText`)), "the page says it is done and offers the zip with PDFs, texts and manifest");
const copies = await readdir(join(downloads, "sieve-pdfs")).catch(() => []);
check(copies.length >= 2, `a copy of each PDF went to Downloads/sieve-pdfs (${copies.length} files)`);

// ---- a prepared list as a link: the page opens with the papers loaded, nothing to paste
const linkIds = [`${PUBLISHER}/article/4`, `${PUBLISHER}/article/5`].join(",");
await tab.send("Page.navigate", { url: `${BASE}/#/tools/fulltexts?ids=${encodeURIComponent(linkIds)}` }); await sleep(1500);
let linkedText = "";
for (let i = 0; i < 20 && !/2 papers/.test(linkedText); i++) { await sleep(300); linkedText = await tab.js(`return document.querySelector("main").innerText`); }
check(/Add the papers/.test(linkedText) && /\b2 papers\b/.test(linkedText) && /Copy a link to this list/.test(linkedText) && (await tab.js(`return location.hash`)) === "#/tools/fulltexts",
  "a link with ?ids= opens tool 5 with the papers loaded (no pasting), as a list of its own, and the address is cleaned so a reload adds nothing");

const linkPid = await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("Linked project");
  p.records = [{ rid: "7", pmid: "90000007", title: "Linked paper", link: ${JSON.stringify(`${PUBLISHER}/article/4`)} }, { rid: "8", pmid: "90000008", title: "Other paper" }];
  await s.saveProject(p); return p.id`);
await tab.send("Page.navigate", { url: `${BASE}/#/tools/fulltexts?project=${linkPid}&ids=90000007,99999999` }); await sleep(1500);
let projText = "";
for (let i = 0; i < 20 && !/Linked project/.test(projText); i++) { await sleep(300); projText = await tab.js(`return document.querySelector("main").innerText`); }
const linkedRecs = await tab.js(`const s = await import("/js/store.js"); const t = await s.loadTool("fulltexts"); return (t?.records || []).map(r => r.rid).join(",")`);
check(/Papers from your project “Linked project”/.test(projText) && linkedRecs === "7" && /not in “Linked project”/.test(await tab.js(`return document.body.innerText`)),
  `a link with &project= takes those records of that project (${linkedRecs}), so the PDFs go into the project, and says which ids are not in it`);

// ---- the person's own tabs: tool 5 lists papers; the person opens one themselves and the extension takes its PDF
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1000);
await tab.js(`const s = await import("/js/store.js"); await s.saveTool("fulltexts", { records: [{ doi: "10.5555/sieve.watch6", title: ${JSON.stringify(TITLE)} }, { doi: "10.5555/sieve.watch7", title: ${JSON.stringify(TITLE)} }, { doi: "10.5555/sieve.watch13", title: ${JSON.stringify(TITLE)} }, { doi: "10.5555/sieve.watch15", title: ${JSON.stringify(TITLE)} }], files: [], results: {}, project: null, savePdfs: false }); return true`);
await tab.send("Page.navigate", { url: `${BASE}/#/tools/fulltexts` }); await sleep(2000);
const idle = await tab.js(`return document.querySelector(".ft-coach")?.innerText || ""`);
check(/open (any of these|the) papers yourself/i.test(idle), "tool 5 tells the person they can open the papers themselves");
const toolState = () => tab.js(`const s = await import("/js/store.js"); const t = await s.loadTool("fulltexts"); return Object.fromEntries(Object.entries(t?.results || {}).map(([k, v]) => [k, (v.status || "") + "/" + (v.source || "")]))`);
await browserWs.send("Target.createTarget", { url: `${PUBLISHER}/article/6` });
let own = {};
for (let i = 0; i < 40 && !/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch6"] || ""); i++) { await sleep(500); own = await toolState(); }
const coach6 = await tab.js(`return document.querySelector(".ft-coach")?.innerText || ""`);
const t6 = (await targets()).find(t => t.type === "page" && /article\/6/.test(t.url));
const note6 = t6 ? await (async () => { const c = await connect(t6.webSocketDebuggerUrl); const v = await c.js(`return document.getElementById("sieve-ext-note")?.textContent || ""`); c.ws.close(); return v; })() : "";
check(/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch6"] || "") && /Taken from your tab/.test(coach6) && /PDF (detected and )?taken/.test(note6),
  `a paper the person opens in a tab of their own is recognised by its DOI and its PDF taken; the page and the article tab both say so (${JSON.stringify(own)} · ${note6.slice(0, 40)})`);
await browserWs.send("Target.createTarget", { url: `${PUBLISHER}/article/7` });
let coach7 = "";
for (let i = 0; i < 30 && !/Your turn on/.test(coach7); i++) { await sleep(500); coach7 = await tab.js(`return document.querySelector(".ft-coach")?.innerText || ""`); }
check(/Your turn on 127\.0\.0\.1/.test(coach7), `behind a check, the page says it is the person's turn on that site (${coach7.split("\n")[0]})`);
const t7 = (await targets()).find(t => t.type === "page" && /article\/7/.test(t.url));
if (t7) { const c = await connect(t7.webSocketDebuggerUrl); await c.js(`document.cookie = "passed7=1; path=/"; location.reload(); return true`).catch(() => {}); c.ws.close(); }
for (let i = 0; i < 40 && !/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch7"] || ""); i++) { await sleep(500); own = await toolState(); }
check(/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch7"] || ""), `after the person passes the check in their own tab, the PDF is taken (${own["doi:10.5555/sieve.watch7"]})`);
await browserWs.send("Target.createTarget", { url: `${PUBLISHER}/jnls/x/pdf/10.5555/sieve.watch13~advances-reception-and-potential` });
for (let i = 0; i < 40 && !/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch13"] || ""); i++) { await sleep(500); own = await toolState(); }
await browserWs.send("Target.createTarget", { url: `${PUBLISHER}/assets/311978/main.pdf?pii=S0002817725004&X-Amz-Expires=299` });
for (let i = 0; i < 40 && !/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch15"] || ""); i++) { await sleep(500); own = await toolState(); }
check(/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch15"] || ""), `a PDF whose address names no DOI (ScienceDirect's main.pdf?pii=…) is recognised from the PDF itself and kept (${own["doi:10.5555/sieve.watch15"]})`);
check(/^(got|scanned)\/tab$/.test(own["doi:10.5555/sieve.watch13"] || ""), `an Ovid-style address with words after the DOI (…/10.5555/x~title-words) is recognised and its PDF taken (${own["doi:10.5555/sieve.watch13"]})`);

// ---- auto mode: a paper without an open copy is collected with the extension, unattended
await tab.send("Page.navigate", { url: `${BASE}/#/` }); await sleep(1200);
const autoRun = await tab.js(`const s = await import("/js/store.js"); const p = s.emptyProject("Auto mode test");
  p.records = [{ rid: "1", title: ${JSON.stringify(TITLE)}, link: ${JSON.stringify(`${PUBLISHER}/article/3`)}, year: "2024", source: "test" }];
  p.criteria = [{ id: "c1", label: "Adverse drug events", type: "include" }];
  p.search.blocks = [{ id: "b1", label: "ADE", terms: ["adverse drug event"] }];
  p.extraction.fields = [{ id: "f1", label: "Design" }];
  p.screening.human = { "1": { decision: "Include" } }; p.scan = {};
  await s.saveProject(p);
  const { runAuto } = await import("/js/views/auto.js");
  const log = []; const prog = { set() {} };
  const ctx = { project: p, save() {}, rerender() {}, go() {} };
  let err = "";
  try { await runAuto(ctx, { cache: null, log: m => log.push(m), prog, signal: new AbortController().signal }); } catch (e) { err = e.message; }
  return { log, err, ft: p.fulltext["1"] || null }`);
console.log("   auto mode log:", autoRun.log.join(" | ").slice(0, 400));
check(autoRun.ft && /^extension-library/.test(autoRun.ft.method) && autoRun.ft.chars > 100 && autoRun.log.some(l => /1 of 1 through the browser extension/.test(l)),
  `auto mode: the paper behind library access is collected with the extension (${autoRun.ft?.method}); then it stops at extraction, which needs a model (${autoRun.err.slice(0, 50)}…)`);

check(!tab.errors.length, `no page errors${tab.errors.length ? ": " + tab.errors.slice(0, 2).join(" / ") : ""}`);
tab.ws.close(); browserWs.ws.close(); await cleanup();
