// A Chrome window this script controls, with Sieve (python -m sieve serve) and the Sieve browser extension loaded:
// shared by the end-to-end tests that run a whole project through the app (tools/reference-e2e.mjs).
// Branded Chrome loads an unpacked extension only over --remote-debugging-pipe with --enable-unsafe-extension-debugging,
// and Chrome 136+ needs a non-default --user-data-dir for remote debugging.
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const say = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

export async function startSieveChrome({ repo, profile, port = 8811, debug = 9811, modelServer = "", extension = true, chrome } = {}) {
  const CHROME = chrome || process.env.CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
  if (!CHROME) throw new Error("Chrome not found: set CHROME=/path/to/chrome");
  const BASE = `http://localhost:${port}`, EXT = join(repo, "extension");
  const keepAlive = setInterval(() => {}, 30000);
  await mkdir(join(profile, "Default"), { recursive: true });
  // A server left on the port (an earlier run stopped from outside) would answer instead of this one, with its own
  // settings (such as no model server): refuse to start.
  if (await fetch(`${BASE}/`).then(() => true, () => false)) throw new Error(`port ${port} is in use (a Sieve server from an earlier run?): stop it first, e.g. pkill -f "sieve serve --port ${port}"`);
  const server = spawn("python3", ["-m", "sieve", "serve", "--port", String(port), ...(modelServer ? ["--model-server", modelServer] : [])], { cwd: repo, stdio: "ignore" });
  const proc = spawn(CHROME, ["--remote-debugging-pipe", `--remote-debugging-port=${debug}`, "--enable-unsafe-extension-debugging",
    `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1400,1000", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
  const pipeOut = proc.stdio[3], pipeIn = proc.stdio[4];
  let buf = ""; const wait = new Map();
  pipeIn.on("data", d => { buf += d.toString(); let i; while ((i = buf.indexOf("\0")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } } });
  const pipeSend = (id, method, params) => new Promise(r => { wait.set(id, r); pipeOut.write(JSON.stringify({ id, method, params }) + "\0"); });
  // a Mac falls asleep while a long run waits: keep it awake as long as this process runs (not with the lid shut)
  if (process.platform === "darwin") spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true }).unref();
  const cleanup = async () => { clearInterval(keepAlive); proc.kill(); server.kill(); await sleep(300); };
  process.on("SIGINT", async () => { await cleanup(); process.exit(130); });
  process.on("SIGTERM", async () => { await cleanup(); process.exit(143); });   // stopped from outside: no server left behind
  // a script that ends on an error (or exits without cleanup) leaves no server or Chrome behind either
  process.on("exit", () => { try { proc.kill(); server.kill(); } catch {} });
  for (let i = 0; i < 80; i++) { if (await Promise.all([fetch(`http://localhost:${debug}/json/version`), fetch(`${BASE}/`)]).then(r => r.every(x => x.ok)).catch(() => false)) break; await sleep(250); }

  async function connect(wsUrl) {
    const ws = new WebSocket(wsUrl); await new Promise(r => ws.addEventListener("open", r, { once: true }));
    let id = 0; const waiting = new Map(), listeners = new Map();
    ws.addEventListener("message", e => { const m = JSON.parse(e.data);
      if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
      else if (m.method) for (const fn of listeners.get(m.method) || []) fn(m.params); });
    // events (such as Page.fileChooserOpened); returns a function that stops listening
    const on = (method, fn) => { const l = listeners.get(method) || []; listeners.set(method, [...l, fn]); return () => listeners.set(method, (listeners.get(method) || []).filter(x => x !== fn)); };
    // every call gets an answer within 120 s (a page that hangs, or a Mac that slept, must not stall the test)
    const send = (method, params = {}) => new Promise((r, no) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params }));
      setTimeout(() => { if (waiting.delete(i)) no(new Error(`${method}: no answer within 120 s`)); }, 120000); });
    const js = async expr => { const r = await send("Runtime.evaluate", { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
    await send("Runtime.enable"); await send("Page.enable").catch(() => {});
    return { ws, send, js, on };
  }

  let extId = "";
  if (extension) {
    extId = (await pipeSend(1, "Extensions.loadUnpacked", { path: EXT })).result?.id || "";
    await sleep(1500);
    if (!extId) { await cleanup(); throw new Error("the extension did not load"); }
    // A profile that had the extension before can keep running its old service worker: reload it from disk, then
    // check that the running code is the code in extension/background.js.
    const swTarget = async () => (await (await fetch(`http://localhost:${debug}/json/list`)).json()).find(t => t.type === "service_worker" && t.url.includes(extId));
    let sw = await swTarget();
    if (sw) { const c = await connect(sw.webSocketDebuggerUrl); await c.send("Runtime.evaluate", { expression: "chrome.runtime.reload()" }).catch(() => {}); c.ws.close(); }
    for (let i = 0; i < 20; i++) { await sleep(500); sw = await swTarget(); if (sw) break; }
    const c = sw && await connect(sw.webSocketDebuggerUrl);
    const running = c ? (await c.send("Runtime.evaluate", { expression: "getPaper.toString()", returnByValue: true })).result?.result?.value || "" : "";
    c?.ws.close();
    if (!running || !readFileSync(join(EXT, "background.js"), "utf8").includes(running)) { await cleanup(); throw new Error("the test Chrome runs an older copy of the extension than extension/background.js"); }
  }
  const pages = await (await fetch(`http://localhost:${debug}/json/list`)).json();
  const tab = await connect(pages.find(t => t.type === "page").webSocketDebuggerUrl);
  // no cached copy of the app: the test runs the code on disk
  await tab.send("Network.enable").catch(() => {}); await tab.send("Network.setCacheDisabled", { cacheDisabled: true }).catch(() => {});
  const go = async (url, wait = 1800) => { await tab.send("Page.navigate", { url }); await sleep(wait); };
  // click the first visible button whose text matches (as a person can: not one in a hidden tab); confirm() answers OK
  const click = async (re, within = "document") => tab.js(`window.confirm = () => true; window.alert = () => {};
    const b = [...${within}.querySelectorAll("button")].find(b => !b.disabled && b.getClientRects().length && ${re}.test(b.textContent.trim().replace(/\\s+/g, " "))); if (b) b.click(); return b ? b.textContent.trim().replace(/\\s+/g, " ") : ""`);
  // a button that opens a file chooser: the files are given to it as a person would pick them (no upload through the
  // debugging connection, so large exports work). prompt() answers with its default.
  const chooseFile = async (re, paths) => {
    await tab.send("Page.setInterceptFileChooserDialog", { enabled: true });
    let off; const opened = new Promise(res => { off = tab.on("Page.fileChooserOpened", res); });
    // a file chooser opens only on a user's click: the click is sent as one (userGesture)
    const r = await tab.send("Runtime.evaluate", { userGesture: true, returnByValue: true, expression: `(() => { window.prompt = (m, d) => d ?? "";
      const b = [...document.querySelectorAll("button")].find(b => !b.disabled && b.getClientRects().length && ${re}.test(b.textContent.trim().replace(/\\s+/g, " "))); if (b) b.click(); return b ? b.textContent.trim().replace(/\\s+/g, " ") : "" })()` });
    const b = r.result?.result?.value || "";
    const ev = b ? await Promise.race([opened, sleep(15000).then(() => null)]) : null;
    off();
    if (ev) await tab.send("DOM.setFileInputFiles", { files: [].concat(paths), backendNodeId: ev.backendNodeId });
    await tab.send("Page.setInterceptFileChooserDialog", { enabled: false });
    return ev ? b : "";
  };
  const mainText = n => tab.js(`return (document.querySelector("main")?.innerText || "").slice(0, ${n || 2000})`);
  return { BASE, extId, tab, go, click, chooseFile, mainText, connect, cleanup };
}
