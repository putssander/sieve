#!/usr/bin/env node
// The Sieve full-texts extension in Firefox (WebDriver BiDi): installed as a temporary add-on, the same stand-in
// publisher as tests/extension-e2e.mjs. Covers the bridge on a Sieve page, the library link, the toolbar list saving
// to Downloads, and that Firefox asks for (and gets) access to article pages.
//
//   node tests/extension-firefox-e2e.mjs      # needs Python 3 and Firefox 128+ (FIREFOX=/path/to/firefox)
import { mkdtemp, rm, readdir, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync } from "node:fs";

const REPO = new URL("..", import.meta.url).pathname;
const EXT = join(REPO, "extension");
const PORT = 8790 + Math.floor(Math.random() * 50), PUB = 8850 + Math.floor(Math.random() * 40), BIDI = 9600 + Math.floor(Math.random() * 100);
const BASE = `http://localhost:${PORT}`, PUBLISHER = `http://127.0.0.1:${PUB}`;
const FIREFOX = process.env.FIREFOX || ["/Applications/Firefox.app/Contents/MacOS/firefox", "/usr/bin/firefox"].find(existsSync);
if (!FIREFOX) { console.error("Firefox not found: set FIREFOX=/path/to/firefox"); process.exit(2); }
const UUID = "5ee5ee5e-0000-4000-8000-000000000001", EXT_ID = "sieve-fulltexts@sanderputs.com";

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
  if (u.pathname === "/article/2") { res.writeHead(403, { "content-type": "text/html" }); return res.end(page("Just a moment...", { body: "<p>Checking your browser</p>" })); }
  if (u.pathname === "/pdf/1.pdf") { res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf); }
  if (u.pathname === "/pdf/3.pdf") {
    if (!/libraryaccess=1/.test(cookie)) { res.writeHead(403, { "content-type": "text/html" }); return res.end(page("No access", { body: "Log in via your library" })); }
    res.writeHead(200, { "content-type": "application/pdf" }); return res.end(pdf);
  }
  res.writeHead(404); res.end();
}).listen(PUB);

const profile = await mkdtemp(join(tmpdir(), "sieve-ff-e2e-")), downloads = join(profile, "dl");
await mkdir(downloads, { recursive: true });
await writeFile(join(profile, "user.js"), [
  `user_pref("extensions.webextensions.uuids", ${JSON.stringify(JSON.stringify({ [EXT_ID]: UUID }))});`,
  `user_pref("extensions.webextOptionalPermissionPrompts", false);`,          // the test cannot click Firefox's permission prompt
  `user_pref("browser.download.folderList", 2);`, `user_pref("browser.download.dir", ${JSON.stringify(downloads)});`, `user_pref("browser.download.useDownloadDir", true);`,
].join("\n"));
const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT)], { cwd: REPO, stdio: "ignore" });
// system access: lets the test script the extension's own pages (settings, toolbar popup)
const ff = spawn(FIREFOX, ["--headless", `--remote-debugging-port=${BIDI}`, "-profile", profile, "-no-remote"], { stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" } });
let ready = false; ff.stderr.on("data", d => { if (/WebDriver BiDi listening/.test(String(d))) ready = true; });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 80 && !(ready && await fetch(`${BASE}/`).then(r => r.ok).catch(() => false)); i++) await sleep(250);
const cleanup = async () => { ff.kill(); server.kill(); pub.close(); await sleep(500); await rm(profile, { recursive: true, force: true }).catch(() => {}); };
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) process.exitCode = 1; };

const ws = new WebSocket(`ws://127.0.0.1:${BIDI}/session`); await new Promise(r => ws.addEventListener("open", r, { once: true }));
let id = 0; const waiting = new Map(), errors = [];
ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === "log.entryAdded" && m.params.level === "error" && m.params.type === "javascript") errors.push(m.params.text); });
const send = (method, params = {}, ms = 30000) => new Promise(r => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (waiting.has(i)) { waiting.delete(i); r({ type: "error", error: "timeout", message: `${method} did not answer in ${ms / 1000} s` }); } }, ms); });
const step = msg => process.env.DEBUG_FF && console.log(`   … ${msg}`);
await send("session.new", { capabilities: {} });
await send("session.subscribe", { events: ["log.entryAdded"] });
const inst = await send("webExtension.install", { extensionData: { type: "path", path: EXT } });
check(inst.result?.extension === EXT_ID, `extension installed in Firefox (${inst.result?.extension || JSON.stringify(inst.error || inst)})`);
const ctxId = (await send("browsingContext.getTree", {})).result.contexts[0].context;
const go = async url => { await send("browsingContext.navigate", { context: ctxId, url, wait: "complete" }); await sleep(600); };
const js = async (expr, userActivation = false) => {
  const r = await send("script.evaluate", { expression: `(async () => { ${expr} })()`, target: { context: ctxId }, awaitPromise: true, userActivation, resultOwnership: "none", serializationOptions: { maxObjectDepth: 4 } });
  if (r.result?.type === "exception") throw new Error(r.result.exceptionDetails.text);
  const v = r.result?.result; const de = x => x?.type === "object" ? Object.fromEntries(x.value.map(([k, val]) => [k, de(val)])) : x?.type === "array" ? x.value.map(de) : x?.value;
  return de(v);
};

// settings page: library link, and access to article pages
step("open the settings page"); await go(`moz-extension://${UUID}/options.html`); step("settings page open");
await js(`document.getElementById("prefix").value = ${JSON.stringify(`${PUBLISHER}/proxy?url=`)}; document.getElementById("delay").value = "5"; document.getElementById("save").click(); return true`);
step("saved"); let access = await js(`return document.getElementById("accessState").textContent`); step(`access: ${access}`);
if (!/^allowed/.test(access)) { await js(`document.getElementById("allow").click(); return true`, true); await sleep(800); access = await js(`return document.getElementById("accessState").textContent`); }
check(/^allowed/.test(access), `access to article pages allowed (${access})`);

await go(`${BASE}/#/tools`); await sleep(800);
check(await js(`return document.documentElement.dataset.sieveExtension || ""`) === "0.1.0", "Sieve page sees the extension");
const one = await js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/1`)}, title: "t1" }, { total: 1, last: true }); return { ok: r.ok, source: r.source || "", pdf: r.base64 ? atob(r.base64).slice(0, 5) : "", error: r.error || "" }`);
check(one.ok && one.pdf === "%PDF-", `article with citation_pdf_url → PDF via ${one.source} ${one.error}`);
const three = await js(`const x = await import("/js/extension.js"); const r = await x.extensionPaper({ url: ${JSON.stringify(`${PUBLISHER}/article/3`)}, title: "t3" }, { total: 1, last: true }); return { ok: r.ok, source: r.source || "", error: r.error || "" }`);
check(three.ok && three.source === "library", `PDF that needs library access → through the library link (${three.source || three.error})`);

await go(`moz-extension://${UUID}/popup.html`);
await js(`await browser.runtime.sendMessage({ type: "list", jobs: [{ url: ${JSON.stringify(`${PUBLISHER}/article/1`)}, title: "List paper one" }], save: true }); return true`);
let files = [];
for (let i = 0; i < 60 && !files.length; i++) { await sleep(500); files = await readdir(join(downloads, "sieve-pdfs")).catch(() => []); }
check(files.some(f => f.endsWith(".pdf")), `toolbar list saves the PDF in Downloads/sieve-pdfs (${files.join(", ")})`);
check(!errors.length, `no script errors${errors.length ? ": " + errors.slice(0, 2).join(" / ") : ""}`);
ws.close(); await cleanup();
