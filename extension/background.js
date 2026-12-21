// Sieve full texts: background. One paper at a time: an open-access copy first (Unpaywall), then the article
// through the library link (if set), then the publisher page, each opened in a tab of this browser so the person's own
// access applies. A page that wants the person (login, "are you human") is shown to them and the run waits.
if (typeof importScripts === "function" && !globalThis.SieveCore) importScripts("lib/core.js");
const B = globalThis.browser ?? globalThis.chrome;
const C = globalThis.SieveCore;

const settings = async () => ({ ...C.DEFAULTS, ...((await B.storage.local.get("settings")).settings || {}) });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let queue = Promise.resolve(), stopRequested = false, waitingFor = null, workTab = null, homeTab = null, skipRequested = false;
// phase: what the extension does now, for the page that asked (open access / opening / waiting for you / taking the PDF).
// waitFor/site/waitSince/waitLimit: while it waits for the person, what for (login or check), on which site, since when.
const state = { running: false, done: 0, total: 0, current: "", needs: "", log: [], phase: "", waitFor: "", site: "", waitSince: 0, waitLimit: 0,
  found: 0, failed: [], stopped: false, finishedAt: 0, savedTo: "" };     // the outcome so far, for clear feedback in the popup
const freshRun = total => ({ running: true, done: 0, total, log: [], needs: "", found: 0, failed: [], stopped: false, finishedAt: 0, savedTo: "", downloaded: "" });
const setPhase = (phase, extra = {}) => { Object.assign(state, { phase, ...extra }); broadcast(); };
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
// The toolbar badge and its tooltip follow what the extension does now: "3/12" (blue) while it works on paper 3 of 12,
// "you" (amber) only while a page waits for the person, "✓" (green) for a few seconds after PDFs came in, else empty.
const watchNeeds = new Map();                     // tabId → note, for the person's own tabs that wait for them
let flashUntil = 0;
function refreshBadge() {
  let text = "", color = "#2563eb", title = "Sieve full texts";
  const paper = `paper ${Math.min(state.done + 1, state.total)} of ${state.total}`, where = state.site ? ` (${state.site})` : "";
  if (state.phase === "waiting for you") {
    text = "you"; color = "#b45309";
    title = `Sieve waits for you: ${{ login: "log in", pdf: "click the PDF button" }[state.waitFor] || "pass the check"} in the open tab${where}`;
  } else if (state.running) {
    const n = `${Math.min(state.done + 1, state.total)}/${state.total}`;
    text = n.length <= 4 ? n : "…";
    title = `Sieve: ${paper}${state.phase ? `, ${state.phase}${where}` : ""}`;
  } else if (watchNeeds.size) {
    text = "you"; color = "#b45309"; title = [...watchNeeds.values()].at(-1).note;
  } else if (Date.now() < flashUntil) {
    text = "✓"; color = "#15803d"; title = state.total ? `Sieve: ${state.found} of ${state.total} PDFs found` : "Sieve: PDF taken";
  }
  try { B.action.setBadgeText({ text }); if (text) B.action.setBadgeBackgroundColor({ color }); B.action.setTitle({ title }); } catch { /* Firefox without action badge */ }
}
const flash = () => { flashUntil = Date.now() + 8000; refreshBadge(); setTimeout(refreshBadge, 8100); };
// Runs inside the person's article tab: a short note in the corner, so they see what Sieve did without opening anything.
function pageNote(text, ok) {
  const id = "sieve-ext-note"; document.getElementById(id)?.remove();
  const d = document.createElement("div"); d.id = id; d.textContent = text; d.setAttribute("role", "status");
  d.style.cssText = `position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:360px;padding:12px 16px;border-radius:10px;font:14px/1.4 system-ui,sans-serif;color:#fff;background:${ok ? "#15803d" : "#b45309"};box-shadow:0 6px 24px rgba(0,0,0,.25)`;
  document.documentElement.appendChild(d); setTimeout(() => d.remove(), ok ? 8000 : 15000);
}

function broadcast(extra = {}) {
  const msg = { ...state, log: state.log.slice(-50), ...extra, kind: "sieve-progress" };   // kind last: no field may overwrite it
  refreshBadge();
  B.runtime.sendMessage(msg).catch(() => {});                       // popup, if open
  B.tabs.query({}).then(tabs => tabs.forEach(t => B.tabs.sendMessage(t.id, msg).catch(() => {}))).catch(() => {});
}

async function hasAccess() {
  try { return await B.permissions.contains({ origins: ["<all_urls>"] }); } catch { return false; }
}

// ------------------------------------------------------------------ fetching bytes
async function fetchBytes(url, { credentials = "include", post = null } = {}) {
  try {
    const r = await fetch(url, { ...C.pdfRequest(post ? { post } : null, credentials), redirect: "follow", signal: AbortSignal.timeout(20000) });   // a slow site must not hold up the rest
    if (!r.ok) return { status: r.status };
    const bytes = new Uint8Array(await r.arrayBuffer());
    return { bytes, type: r.headers.get("content-type") || "", url: r.url };
  } catch (e) { return { error: String(e.message || e) }; }
}

// Runs inside the article tab: the page's own address, title, PDF link and whether it wants the person.
function inspect() {
  const C = globalThis.SieveCore;
  const html = document.documentElement ? document.documentElement.outerHTML : "";
  // the live links and buttons, with what they say (icon buttons say it in aria-label or title)
  const links = [...document.querySelectorAll("a[href], [data-href], [data-url], [data-pdf-url], [data-download-url], button[formaction]")].slice(0, 4000).map(a => ({
    href: a.getAttribute("href") || a.dataset.href || a.dataset.url || a.dataset.pdfUrl || a.dataset.downloadUrl || a.getAttribute("formaction") || "",
    text: `${a.textContent || ""} ${a.getAttribute("aria-label") || ""} ${a.getAttribute("title") || ""}`.replace(/\s+/g, " ").trim().slice(0, 300) }));
  return { url: location.href, title: document.title, contentType: document.contentType, pdf: C.findPdfLink(html, location.href, links), needs: C.needsPerson(html, document.title, (document.body?.innerText || "").slice(0, 20000)), doi: C.findDoi(html) };
}
// Runs inside the article tab: downloads the PDF with the page's own cookies (same site), as base64.
// pdf: the link findPdfLink gave ({ url, post? }); a form's PDF is asked for with the same POST the button sends.
async function fetchInTab(pdf) {
  try {
    const C = globalThis.SieveCore;
    const p = typeof pdf === "string" ? { url: pdf } : pdf;
    const r = await fetch(p.url, { ...C.pdfRequest(p), signal: AbortSignal.timeout(12000) });
    const bytes = new Uint8Array(await r.arrayBuffer());
    return C.isPdfBytes(bytes) ? { base64: C.toBase64(bytes), url: r.url } : { notPdf: true, type: r.headers.get("content-type") || "" };
  } catch (e) { return { error: String(e.message || e) }; }
}

// a page that keeps reloading (a looping human check) can leave a script waiting for ever: at most 15 seconds
const within = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} took longer than ${ms / 1000} s`)), ms))]);
async function run(tabId, func, args = []) {
  await within(B.scripting.executeScript({ target: { tabId }, files: ["lib/core.js"] }), 15000, "the page");
  const [res] = await within(B.scripting.executeScript({ target: { tabId }, func, args }), 15000, "the page");
  return res?.result;
}

async function openInTab(url, { active = false } = {}) {
  if (workTab) { try { await B.tabs.update(workTab, { url, ...(active ? { active: true } : {}) }); } catch { workTab = null; } }
  if (!workTab) workTab = (await B.tabs.create({ url, active })).id;
  const tabId = workTab;
  // wait until loaded (extension API calls keep the Chrome service worker awake)
  for (let i = 0; i < 90; i++) {
    await sleep(500);
    const t = await B.tabs.get(tabId).catch(() => null);
    if (!t) { workTab = null; return null; }
    if (t.status === "complete" && i > 2) break;
  }
  await sleep(1500);
  return tabId;
}

// The person deals with a login or check in the tab; the run waits. It goes on by itself as soon as the tab shows the
// article (the check or login is gone, or a PDF is there), or when the person clicks Continue; it gives up after
// `limit` seconds (5 minutes, or 15 when the person opened the paper themselves).
// A PDF the extension cannot read where it is (Chrome's PDF viewer cannot be scripted; the extension's own request may
// lack the site's cookies or its check): asked for from a page of the same site, as that site's own page would. If no
// such page is open, the site's home page opens in the background for a moment and closes again.
async function fetchSameSite(pdf) {
  const p = typeof pdf === "string" ? { url: pdf } : pdf;
  let origin; try { origin = new URL(p.url).origin; } catch { return null; }
  if (!/^https?:/.test(origin)) return null;
  const tabs = await B.tabs.query({ url: `${origin}/*` }).catch(() => []);
  for (const t of tabs) {
    const r = await run(t.id, fetchInTab, [p]).catch(() => null);
    if (r?.base64) return r;
    if (r?.notPdf) return null;                                                   // the site answers, but not with a PDF
  }
  if (p.url.startsWith("blob:")) return null;
  const t = await B.tabs.create({ url: `${origin}/`, active: false }).catch(() => null);
  if (!t) return null;
  try {
    for (let i = 0; i < 30; i++) { await sleep(500); const x = await B.tabs.get(t.id).catch(() => null); if (!x) return null; if (x.status === "complete" && i > 1) break; }
    const r = await run(t.id, fetchInTab, [p]).catch(() => null);
    return r?.base64 ? r : null;
  } finally { B.tabs.remove(t.id).catch(() => {}); }
}

// While Sieve waits for the person: is the PDF there now (a PDF link on the page, or the tab shows the PDF)? Then it is
// taken at once, so the person never has to say they are done. tried: when each address was last tried (every 10 s).
async function takeFromTab(tabId, t, info, tried) {
  const due = u => u && Date.now() - (tried.get(u) || 0) > 10000 && tried.set(u, Date.now());
  if (info?.pdf && due(info.pdf.url)) {
    const r = await run(tabId, fetchInTab, [info.pdf]).catch(() => null);
    if (r?.base64) return { base64: r.base64, url: r.url };
  }
  const viewer = info?.contentType === "application/pdf" || info?.error;
  if (viewer && due(t.url)) {
    const first = !tried.has(`log ${t.url}`); tried.set(`log ${t.url}`, 1);
    const b = await fetchBytes(t.url);
    if (b.bytes && C.isPdfBytes(b.bytes)) return { bytes: b.bytes, url: b.url };
    const r = await fetchSameSite(t.url);
    if (r) return { base64: r.base64, url: r.url };
    // say once per address what came back, so a PDF that is open but not taken can be explained
    if (first) state.log.push(`  a PDF is open (${hostOf(t.url)}), but fetching it gave ${b.status ? `HTTP ${b.status}` : b.error || (b.bytes ? `no PDF (${b.type || "unknown type"})` : "nothing")}`);
  }
  return null;
}

// what: "login", "check", or "pdf" (Sieve found no PDF it could take; the person clicks the page's PDF button).
const passed = (info, what) => info && !info.error && what !== "pdf" && !info.needs;
let downloadGot = null;                          // a PDF taken while Sieve waited for the person (from the tab or a download)
const NEEDS = {
  login: t => `Log in to your library or the publisher in the open tab (${t}). Sieve goes on by itself once the article is shown.`,
  check: t => `The site asks you to confirm in the open tab (${t}). Do that; Sieve goes on by itself once the article is shown.`,
  pdf: t => `Sieve sees no PDF it can take in the open tab (${t}). Click the page's PDF or Download button there; Sieve takes the PDF when it opens or downloads.`,
};
const CHECK_TITLE = /^(just a moment|attention required|one more step)|security check|are you a robot|verify you are|checking your browser|captcha/i;
async function waitForPerson(tabId, what, title, limit = 300, found = false) {
  state.needs = what === "pdf" && found
    ? `Sieve found the PDF link in the open tab (${title}) but could not take the PDF by itself. Click the page's View PDF or Download button there: Sieve takes the PDF when it opens (also in a new tab) or downloads.`
    : (NEEDS[what] || NEEDS.check)(title);
  downloadGot = null;
  await B.tabs.update(tabId, { active: true }).catch(() => {});
  const tab = await B.tabs.get(tabId).catch(() => null);
  if (tab) await B.windows.update(tab.windowId, { focused: true }).catch(() => {});
  skipRequested = false; state.askedPerson = true;
  setPhase("waiting for you", { waitFor: what, pdfFound: !!found, site: hostOf(tab?.url || ""), waitSince: Date.now(), waitLimit: limit });
  const tried = new Map(), since = Date.now(), before = new Set((await B.tabs.query({}).catch(() => [])).map(t => t.id));
  // a human check (Cloudflare and others) can restart when a script runs in its page: while the tab still shows the
  // check (same address and title, or a check-like title), Sieve only reads the tab's address and title
  const checkUrl = tab?.url || "", checkTitle = tab?.title || "";
  const stillCheck = t => what === "check" && (CHECK_TITLE.test(t.title || "") || (t.url === checkUrl && (t.title || "") === checkTitle));
  const resumed = await new Promise(resolve => {
    waitingFor = resolve;
    const tick = async (n) => {
      if (!waitingFor || stopRequested) return resolve(!stopRequested && !waitingFor);
      if (downloadGot) { waitingFor = null; return resolve(true); }                // a download of theirs was taken
      if (n > limit || Date.now() - since > limit * 1000) { waitingFor = null; return resolve(false); }   // by the clock too: a slow tick does not stretch the wait
      const t = await B.tabs.get(tabId).catch(() => null);
      if (!t) { waitingFor = null; return resolve(false); }                       // the person closed the tab
      // every 2 seconds, once the page has loaded: is the PDF there (take it), or the article (go on)?
      if (n % 2 === 0 && t.status === "complete" && !stillCheck(t)) {
        const info = t.url && /\.pdf($|\?)/i.test(t.url) ? { contentType: "application/pdf" } : await run(tabId, inspect).catch(e => ({ error: String(e.message || e) }));
        let got = waitingFor ? await takeFromTab(tabId, t, info, tried) : null;
        // a PDF the person opened from this page in a new tab ("View PDF" opens one at ScienceDirect and others)
        if (!got && waitingFor) {
          // opened from this tab, or any tab opened while Sieve waits (a link with rel="noopener" can leave no opener)
          const kids = (await B.tabs.query({}).catch(() => [])).filter(k => k.id !== tabId && (k.openerTabId === tabId || !before.has(k.id)) && k.status === "complete" && /^https?:/i.test(k.url || ""));
          for (const k of kids) {
            const ki = /\.pdf($|\?)/i.test(k.url) ? { contentType: "application/pdf" } : await run(k.id, inspect).catch(e => ({ error: String(e.message || e) }));
            got = await takeFromTab(k.id, k, ki, tried);
            if (got) break;
          }
        }
        if (got && waitingFor) { downloadGot = got; waitingFor = null; state.log.push(`  PDF in the tab: taken after ${Math.round((Date.now() - since) / 1000)} s (${hostOf(got.url || "")})`); return resolve(true); }
        if (waitingFor && passed(info, what)) { waitingFor = null; state.log.push("  access in the tab: going on by itself"); return resolve(true); }
      }
      setTimeout(() => tick(n + 1), 1000);
    };
    tick(0);
  });
  waitingFor = null; state.needs = "";
  setPhase(resumed ? "taking the PDF" : skipRequested ? "skipped" : "gave up waiting", { waitFor: "", waitSince: 0, waitLimit: 0 });
  if (resumed) await sleep(1500);                                                   // let the article page settle
  return resumed;
}

// ask: the person is asked at most once per paper (a second route usually ends at the same check).
async function viaTab(url, ask, { attended = false } = {}) {
  setPhase("opening the article", { site: hostOf(url) });
  const tabId = await openInTab(url, { active: attended });
  const opened = await B.tabs.get(tabId).catch(() => null);
  if (opened) setPhase("looking for the PDF", { site: hostOf(opened.url) });
  if (!tabId) return { error: "the tab was closed" };
  let info = await run(tabId, inspect).catch(e => ({ error: String(e.message || e) }));
  // Chrome's PDF viewer cannot be scripted: the tab already shows the PDF
  if (info?.error) {
    const t = await B.tabs.get(tabId); const r = await fetchBytes(t.url);
    if (r.bytes && C.isPdfBytes(r.bytes)) return { bytes: r.bytes, url: r.url };
    const ss = await fetchSameSite(t.url);
    return ss ? { base64: ss.base64, url: ss.url } : { error: "the PDF is open, but the extension could not read it: save it and drag it onto the paper's row" };
  }
  if (info.contentType === "application/pdf") { const r = await fetchBytes(info.url); if (r.bytes && C.isPdfBytes(r.bytes)) return { bytes: r.bytes, url: r.url }; }
  if (info.needs && !info.pdf) {
    if (ask.done) return { error: `the page asks for a ${info.needs === "login" ? "login" : "check"} again` };
    ask.done = true;
    if (!(await waitForPerson(tabId, info.needs, info.title, attended ? 900 : 300))) return { error: skipRequested ? "skipped by you" : "stopped at a login or check" };
    if (downloadGot) { const d = downloadGot; downloadGot = null; return d; }
    info = await run(tabId, inspect).catch(() => info);
    if (info.contentType === "application/pdf" || info.error) { const t = await B.tabs.get(tabId).catch(() => null); const r = t ? await fetchBytes(t.url) : {}; if (r.bytes && C.isPdfBytes(r.bytes)) return { bytes: r.bytes, url: r.url }; }
  }
  if (!info.pdf && !info.needs) { await sleep(3000); info = await run(tabId, inspect).catch(() => info); }     // pages that add their links late
  // The person sees the page and clicks its PDF or Download button; the PDF that opens (in this tab or a new one) or
  // downloads is taken. Only after every automatic try, and once per paper.
  const personPdf = async (found) => {
    ask.pdf = true;
    const cur = await B.tabs.get(tabId).catch(() => null);
    if (cur && info.url && cur.url !== info.url) await openInTab(info.url, { active: true });        // back to the article page
    if (!(await waitForPerson(tabId, "pdf", info.title, 600, found))) return { error: skipRequested ? "skipped by you" : found ? "the PDF link did not give a PDF" : "no PDF link on the page", page: info.url };
    if (downloadGot) { const d = downloadGot; downloadGot = null; return d; }
    const t = await B.tabs.get(tabId).catch(() => null);                                             // "I have the PDF": one more try
    const again = t ? await run(tabId, inspect).catch(e => ({ error: String(e.message || e) })) : null;
    const got = t ? await takeFromTab(tabId, t, again, new Map()) : null;
    return got || { error: "the PDF is open, but the extension could not read it: save it and drag it onto the paper's row", page: t?.url || info.url };
  };
  if (!info.pdf) return attended && !ask.pdf ? personPdf(false) : { error: "no PDF link on the page", page: info.url };
  // 1) with the page's own cookies, from inside the tab; 2) from the extension; 3) open the PDF link in the tab itself
  // (ScienceDirect: /pdfft redirects to a signed address on pdf.sciencedirectassets.com, which then reads without login)
  setPhase("taking the PDF", { site: hostOf(info.pdf.url) });
  const inTab = await run(tabId, fetchInTab, [info.pdf]).catch(() => null);
  if (inTab?.base64) return { base64: inTab.base64, url: inTab.url };
  const direct = await fetchBytes(info.pdf.url, { post: info.pdf.post });
  if (direct.bytes && C.isPdfBytes(direct.bytes)) return { bytes: direct.bytes, url: direct.url };
  if (!info.pdf.post) {                                // a form cannot be opened as a link
    await openInTab(info.pdf.url);
    const t = await B.tabs.get(tabId).catch(() => null);
    const second = t ? await run(tabId, inspect).catch(e => ({ error: String(e.message || e) })) : null;
    const taken = t ? await takeFromTab(tabId, t, second || { error: "viewer" }, new Map()) : null;
    if (taken) return taken;
    if (second?.needs && !ask.done) {
      ask.done = true;
      if (!(await waitForPerson(tabId, second.needs, second.title, attended ? 900 : 300))) return { error: skipRequested ? "skipped by you" : "stopped at a login or check" };
      if (downloadGot) { const d = downloadGot; downloadGot = null; return d; }
      const t2 = await B.tabs.get(tabId).catch(() => null);
      const third = t2 ? await run(tabId, inspect).catch(e => ({ error: String(e.message || e) })) : null;
      const again = t2 ? await takeFromTab(tabId, t2, third || { error: "viewer" }, new Map()) : null;
      if (again) return again;
    }
  }
  return attended && !ask.pdf ? personPdf(true) : { error: info.pdf.post ? "the PDF button did not give a PDF" : "the PDF link did not give a PDF", page: info.pdf.url };
}

// One paper: { doi, url, title, email?, attended?, skipOpenAccess? } → { ok, base64, source, url } or { ok: false, error, tried }.
// attended: the person asked for this one paper and is at the screen: its tab opens in front and the wait is longer.
async function getPaper(job) {
  const s = await settings();
  const doi = C.normDoi(job.doi), tried = [];
  const email = s.email || job.email || "";
  const openInTabLater = [];
  state.askedPerson = false; skipRequested = false;                                  // a Skip counts for one paper only
  if (s.openAccess && doi && email && !job.skipOpenAccess) {
    setPhase("looking for an open-access copy", { site: "unpaywall.org" });
    const r = await fetchBytes(`https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`, { credentials: "omit" });
    let locs = [];
    try { locs = C.unpaywallLocations(JSON.parse(new TextDecoder().decode(r.bytes || new Uint8Array()))); } catch { /* none */ }
    var pdfs = locs.map(l => l.url);
    for (const l of locs) {
      const u = l.url;
      const b = await fetchBytes(u, { credentials: "omit" });
      if (b.bytes && C.isPdfBytes(b.bytes)) return { ok: true, base64: C.toBase64(b.bytes), source: "open access", version: l.version, url: b.url };
      // the "PDF" link led to the article page (IOS Press does this): its own PDF link or Download PDF button, once
      if (b.bytes && /html/i.test(b.type)) {
        const pdf = C.findPdfLink(new TextDecoder().decode(b.bytes), b.url);
        const c = pdf ? await fetchBytes(pdf.url, { credentials: "omit", post: pdf.post }) : {};
        if (c.bytes && C.isPdfBytes(c.bytes)) return { ok: true, base64: C.toBase64(c.bytes), source: "open access", version: l.version, url: c.url };
      }
      tried.push(`open access copy: ${b.status || b.error || "not a PDF"}`);
      openInTabLater.push(l);                     // a check in front of it (medRxiv, bioRxiv): try again in a tab
    }
    if (!pdfs.length) tried.push("open access: none known");
  }
  if (!(await hasAccess())) return { ok: false, error: "The extension may not open article pages yet: click the Sieve icon and \"Allow\".", tried, permission: true };
  const article = job.url || (doi ? `https://doi.org/${doi}` : "");
  if (!article) return { ok: false, error: "no DOI or link", tried };
  const routes = [];
  // an open copy that the background could not fetch (often a "confirm you are human" page): in a tab, the published
  // or accepted version before the library and publisher, a preprint after them (the published version comes first)
  for (const l of openInTabLater.filter(l => l.version !== "submittedVersion").slice(0, 1)) routes.push(["open access", l.url, l.version]);
  if (s.library && s.prefix) routes.push(["library", C.libraryUrl(s.prefix, article, doi)]);
  if (s.publisher) routes.push(["publisher", article]);
  for (const l of openInTabLater.filter(l => l.version === "submittedVersion").slice(0, 1)) routes.push(["open access", l.url, l.version]);
  const ask = { done: false, pdf: false };
  for (const [source, url, version] of routes) {
    if (stopRequested || skipRequested) break;
    const r = await viaTab(url, ask, { attended: !!job.attended });
    if (r.base64 || r.bytes) return { ok: true, base64: r.base64 || C.toBase64(r.bytes), source, version: version || "", url: r.url };
    tried.push(`${source}${version === "submittedVersion" ? " (preprint)" : ""}: ${r.error}`);
  }
  return { ok: false, error: tried.at(-1) || "not found", tried };
}

function enqueue(job) {
  const p = queue.then(async () => {
    if (stopRequested) return { ok: false, error: "stopped" };
    state.current = job.title || job.doi || job.url || ""; state.downloaded = ""; broadcast();
    const res = await getPaper(job).catch(e => ({ ok: false, error: String(e.message || e) }));
    state.done++; state.log.push(`${res.ok ? "✓" : "✗"} ${state.current.slice(0, 80)}: ${res.ok ? res.source : res.error}`);
    if (res.ok) state.found++; else if (res.error !== "stopped") state.failed.push({ doi: job.doi || "", url: job.url || "", title: job.title || job.doi || job.url || "", error: res.error || "not found" });
    broadcast();
    const s = await settings();
    if (!stopRequested && !job.attended) await sleep(Math.max(5, s.delay) * 1000 * (0.75 + Math.random() * 0.5));   // a pause between papers (the person paces attended ones)
    return res;
  });
  queue = p.catch(() => {});
  return p;
}

// A PDF the person downloads (the site's Download button) while Sieve waits for them, or from a tab of their own with a
// paper on the list: the same address is read again, from the extension or from a page of that site. Sieve's own saves
// (data:, blob: of the extension) are left alone. If it cannot be read, the Sieve page is told the file's name, to drag
// it onto the paper's row.
B.downloads?.onCreated?.addListener(async item => {
  const url = item.finalUrl || item.url || "";
  if (!/^(https?:|blob:https?:)/i.test(url)) return;
  const own = !waitingFor && [...watchNeeds.entries()].at(-1);
  if (!waitingFor && !own) return;
  const tabId = waitingFor ? workTab : own[0];
  let got = null;
  if (/^https?:/i.test(url)) { const r = await fetchBytes(url); if (r.bytes && C.isPdfBytes(r.bytes)) got = { base64: C.toBase64(r.bytes), url: r.url }; }
  if (!got && tabId) { const r = await run(tabId, fetchInTab, [{ url }]).catch(() => null); if (r?.base64) got = r; }
  if (!got) got = await fetchSameSite(url);
  if (got) {
    state.log.push("  PDF downloaded by you: taken");
    if (waitingFor) downloadGot = got;
    else if (own) await deliverWatch(own[0], own[1].item, own[1].site, got, true);
    return;
  }
  // not readable: tell the Sieve page where the file is, once Chrome knows its name
  let name = "";
  for (let i = 0; i < 60 && !name; i++) { await sleep(1000); const [d] = await B.downloads.search({ id: item.id }).catch(() => []); if (d?.state === "complete") name = (d.filename || "").split(/[\\/]/).pop(); if (d?.state === "interrupted") return; }
  if (!name || !/\.pdf$/i.test(name)) return;
  if (waitingFor) { state.downloaded = name; broadcast(); }
  else if (own) {
    const w = await getWatch();
    if (w) B.tabs.sendMessage(w.tabId, { kind: "sieve-watch", key: own[1].item.key, doi: own[1].item.doi, title: own[1].item.title, site: own[1].site, status: "downloaded", file: name }).catch(() => {});
  }
});

// Chrome can ignore the file name given with a data: download; this hook sets it (Firefox uses a blob URL instead).
const pendingNames = new Map();
if (B.downloads?.onDeterminingFilename) B.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const name = pendingNames.get(item.url);
  if (!name) return;                                     // not ours: Chrome decides as usual
  pendingNames.delete(item.url);
  suggest({ filename: name, conflictAction: "uniquify" });
});

async function saveToDownloads(res, job) {
  const s = await settings();
  const name = `${s.folder || "sieve-pdfs"}/${C.fileName(C.normDoi(job.doi), job.title)}`;
  let url;
  if (typeof URL.createObjectURL === "function" && typeof Blob === "function" && !globalThis.ServiceWorkerGlobalScope) {
    const bin = atob(res.base64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  } else { url = `data:application/pdf;base64,${res.base64}`; pendingNames.set(url, name); }
  await B.downloads.download({ url, filename: name, conflictAction: "uniquify", saveAs: false });
  return name;
}

async function runList(jobs, { save = true } = {}) {
  stopRequested = false;
  Object.assign(state, freshRun(jobs.length), { savedTo: save ? (await settings()).folder || "sieve-pdfs" : "" });
  broadcast();
  const results = [];
  for (const job of jobs) {
    if (stopRequested) break;
    const res = await enqueue(job);
    if (res.ok && save) await saveToDownloads(res, job).catch(e => { state.log.push(`  could not save: ${e.message}`); });
    results.push({ ...job, ok: res.ok, source: res.source, error: res.error });
    if (res.permission) break;
  }
  state.running = false; state.current = ""; state.phase = ""; state.finishedAt = Date.now(); if (state.found) flashUntil = Date.now() + 8000; setTimeout(refreshBadge, 8100);
  if (workTab) { B.tabs.remove(workTab).catch(() => {}); workTab = null; }
  broadcast({ finished: true, results: results.map(r => ({ doi: r.doi, title: r.title, ok: r.ok, source: r.source, error: r.error })) });
  return results;
}

// Access check: does this browser, from where it is now (university network, VPN, or at home), get the PDF of a
// subscription article? A closed Springer article (Kohonen 1982, Biological Cybernetics) is opened in a background tab:
// with access its PDF link gives a PDF, without access the article page. The tab closes again; nothing is saved.
const ACCESS_TEST = { doi: "10.1007/BF00337288", title: "Kohonen 1982, Biological Cybernetics (subscription journal)" };
async function accessTest() {
  if (state.running) return { result: "busy" };
  if (!(await hasAccess())) return { result: "permission" };
  const s = await settings();
  let tab = null;
  try {
    tab = await B.tabs.create({ url: `https://doi.org/${ACCESS_TEST.doi}`, active: false });
    for (let i = 0; i < 40; i++) { await sleep(500); const t = await B.tabs.get(tab.id).catch(() => null); if (!t) return { result: "error", error: "the tab was closed" }; if (t.status === "complete" && i > 2) break; }
    await sleep(1000);
    const info = await run(tab.id, inspect).catch(e => ({ error: String(e.message || e) }));
    const site = hostOf((await B.tabs.get(tab.id).catch(() => null))?.url || "");
    if (info?.error) return { result: "error", error: info.error, site };
    if (info.needs) return { result: info.needs === "check" ? "check" : "login", site };
    if (!info.pdf) return { result: "no", site, test: ACCESS_TEST.title };
    const got = await run(tab.id, fetchInTab, [info.pdf]).catch(() => null);
    return { result: got?.base64 ? "yes" : "no", site, test: ACCESS_TEST.title, library: !!(s.library && s.prefix) };
  } finally { if (tab) B.tabs.remove(tab.id).catch(() => {}); }
}

B.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || typeof m !== "object") return;
  if (m.type === "access") { accessTest().then(reply, e => reply({ result: "error", error: String(e.message || e) })); return true; }
  if (m.type === "stop") { stopRequested = true; if (state.running) state.stopped = true; if (waitingFor) { const w = waitingFor; waitingFor = null; w(false); } reply({ ok: true }); return; }
  if (m.type === "skip") { skipRequested = true; if (waitingFor) { const w = waitingFor; waitingFor = null; w(false); } reply({ ok: true }); return; }
  if (m.type === "focus") { (async () => { if (!workTab) return reply({ ok: false }); await B.tabs.update(workTab, { active: true }).catch(() => {}); const t = await B.tabs.get(workTab).catch(() => null); if (t) await B.windows.update(t.windowId, { focused: true }).catch(() => {}); reply({ ok: !!t }); })(); return true; }
  if (m.type === "continue") { if (waitingFor) { const w = waitingFor; waitingFor = null; w(true); } reply({ ok: true }); return; }
  if (m.type === "status") { Promise.all([settings(), hasAccess(), watchNext()]).then(([s, access, next]) => reply({ ...state, access, next, configured: { openAccess: s.openAccess && !!s.email, library: s.library && !!s.prefix, publisher: s.publisher }, version: B.runtime.getManifest().version })); return true; }
  // From the menu: open the next paper the Sieve page still needs, in one tab of its own (the same tab each time).
  if (m.type === "open-next") {
    (async () => {
      const next = await watchNext();
      if (!next) return reply({ ok: false });
      const { nextTab } = await store.get("nextTab");
      const url = `https://doi.org/${next.item.doi}`;
      let tab = nextTab ? await B.tabs.update(nextTab, { url, active: true }).catch(() => null) : null;
      if (!tab) tab = await B.tabs.create({ url, active: true });
      await store.set({ nextTab: tab.id, watchCursor: next.item.key, watchCursorAt: next.at - 1 });
      await setTabDoi(tab.id, next.item.doi);                                       // so the tab is picked up as this paper
      reply({ ok: true, ...next });
    })();
    return true;
  }
  // From a Sieve page: the papers it still needs (or [] to stop). Tabs the person opens with one of them are picked up.
  if (m.type === "watch") {
    const items = (m.items || []).map(x => ({ key: String(x.key), doi: C.normDoi(x.doi), title: String(x.title || "").slice(0, 300) })).filter(x => x.doi);
    if (!items.length && watchNeeds.size) { watchNeeds.clear(); refreshBadge(); }
    (items.length && sender?.tab?.id ? store.set({ watch: { tabId: sender.tab.id, items, save: !!m.save } }) : store.remove("watch")).then(() => reply({ ok: true, watching: items.length }));
    return true;
  }
  if (m.type === "list") { runList(m.jobs || [], { save: m.save !== false }); reply({ ok: true, started: (m.jobs || []).length }); return; }
  // From a Sieve page: one paper, the PDF comes back to the page (nothing is saved to disk).
  // job.save: also keep a copy in Downloads/<folder> (named after the DOI), for Zotero, EndNote or another tool.
  // After a paper for which the person had to act, the Sieve page comes back to the front with the result.
  if (m.type === "paper") {
    if (sender?.tab?.id) homeTab = sender.tab.id;
    if (!state.running) { stopRequested = false; Object.assign(state, freshRun(m.total || 1)); }
    enqueue(m.job).then(async res => {
      if (res.ok && m.job?.save) { await saveToDownloads(res, m.job).then(name => { res.saved = name; }, e => { res.saveError = String(e.message || e); }); }
      if (state.askedPerson && homeTab) { await B.tabs.update(homeTab, { active: true }).catch(() => {}); const t = await B.tabs.get(homeTab).catch(() => null); if (t) await B.windows.update(t.windowId, { focused: true }).catch(() => {}); }
      setPhase("", { site: "" });
      if (m.last || stopRequested) { state.running = false; state.phase = ""; state.finishedAt = Date.now(); if (state.found) { flashUntil = Date.now() + 8000; setTimeout(refreshBadge, 8100); } if (workTab) { B.tabs.remove(workTab).catch(() => {}); workTab = null; } broadcast({ finished: true }); }
      reply(res);
    });
    return true;
  }
});

// ------------------------------------------------------------------ watching the person's own tabs
// While a Sieve page lists papers still to get (message "watch"), a tab in which the person opens one of them is picked
// up: by the DOI link they opened (doi.org), the page's DOI tag (citation_doi) or the DOI in the address. When the
// article shows a PDF link, or is the PDF, the extension takes it and sends it to that Sieve page. A login or check on
// the page is left to the person; the PDF is taken once the article shows. Kept in session storage, because the
// service worker sleeps between events.
const store = B.storage.session || B.storage.local;
const getWatch = async () => (await store.get("watch")).watch || null;
// The paper after the one opened last from the menu (papers already taken have left the list): { item, n, at }
async function watchNext() {
  const w = await getWatch(), items = w?.items || [];
  if (!items.length) return null;
  const { watchCursor, watchCursorAt = -1 } = await store.get(["watchCursor", "watchCursorAt"]);
  const was = items.findIndex(x => x.key === watchCursor);
  // still listed: the one after it; taken meanwhile: the one that moved up into its place
  const i = (was >= 0 ? was + 1 : Math.max(0, watchCursorAt)) % items.length;
  return { item: items[i], n: items.length, at: i + 1 };
}
const tabDoi = async tabId => ((await store.get("tabDois")).tabDois || {})[tabId] || "";
async function setTabDoi(tabId, doi) {
  const all = (await store.get("tabDois")).tabDois || {};
  if (doi) all[tabId] = doi; else delete all[tabId];
  await store.set({ tabDois: all });
}
const doiFromUrl = C.doiFromUrl;
const sameDoi = C.sameDoi;
const watchBusy = new Set(), watchRetried = new Set(), pdfSent = new Set();

// A PDF from the person's own tab goes to the Sieve page that listed the paper (and to Downloads if it asked).
async function deliverWatch(tabId, item, site, got, note) {
  const cur = await getWatch();                                                      // the list may have changed meanwhile
  if (!cur?.items?.some(x => x.key === item.key)) return;
  await store.set({ watch: { ...cur, items: cur.items.filter(x => x.key !== item.key) } });
  const saved = cur.save ? await saveToDownloads({ base64: got.base64 }, { doi: item.doi, title: item.title }).catch(() => "") : "";
  B.tabs.sendMessage(cur.tabId, { kind: "sieve-watch", key: item.key, doi: item.doi, title: item.title, site, status: "got", base64: got.base64, url: got.url, saved }).catch(() => {});
  // the PDF viewer cannot show a note: the badge and the Sieve tab do
  if (note) await B.scripting.executeScript({ target: { tabId }, func: pageNote, args: [`Sieve ✓ PDF detected and taken: it is in your Sieve tab${saved ? " and in Downloads" : ""}.`, true] }).catch(() => {});
  watchNeeds.delete(tabId); flash();
}

async function watchTab(tabId, tab, w) {
  if (waitingFor && workTab != null && tab.openerTabId === workTab) return;        // the run's wait takes this one
  if (watchBusy.has(tabId)) return;
  watchBusy.add(tabId);
  try {
    const pdfView = /\.pdf($|\?)/i.test(tab.url);
    const info = pdfView ? null : await run(tabId, inspect).catch(() => null);        // Chrome's PDF viewer cannot be scripted
    if (info?.doi) await setTabDoi(tabId, info.doi);
    const found = [info?.doi, await tabDoi(tabId), doiFromUrl(tab.url)].filter(Boolean);
    const item = w.items.find(x => found.some(f => sameDoi(f, x.doi)));
    if (!item) {
      // A PDF whose address names no DOI (ScienceDirect: pdf.sciencedirectassets.com/…/main.pdf?pii=…): the Sieve page
      // reads it and recognises the paper from its title or DOI on the first pages. Each PDF tab once.
      const isPdf = info?.contentType === "application/pdf" || (!info && /\.pdf($|[?#])|\/pdf/i.test(tab.url));
      const once = `${tabId} ${tab.url.split("?")[0]}`;
      if (!isPdf || pdfSent.has(once)) return;
      pdfSent.add(once);
      let got = null;
      const r = await fetchBytes(tab.url);
      if (r.bytes && C.isPdfBytes(r.bytes)) got = { base64: C.toBase64(r.bytes), url: r.url, size: r.bytes.length };
      else { const ss = await fetchSameSite(tab.url); if (ss) got = { ...ss, size: ss.base64.length * 0.75 }; }
      if (!got || got.size > 60e6) return;
      B.tabs.sendMessage(w.tabId, { kind: "sieve-watch", key: "", status: "pdf-unknown", site: hostOf(tab.url), base64: got.base64, url: tab.url.split("?")[0] }).catch(() => {});
      return;
    }
    const site = hostOf(tab.url);
    const tell = msg => B.tabs.sendMessage(w.tabId, { kind: "sieve-watch", key: item.key, doi: item.doi, title: item.title, site, ...msg }).catch(() => {});
    let got = null;
    if (!info || info.contentType === "application/pdf") {
      const r = await fetchBytes(tab.url);
      if (r.bytes && C.isPdfBytes(r.bytes)) got = { base64: C.toBase64(r.bytes), url: r.url };
      else got = await fetchSameSite(tab.url);
    } else if (info.pdf) {
      const r = await run(tabId, fetchInTab, [info.pdf]).catch(() => null);
      if (r?.base64) got = r;
      else { const d = await fetchBytes(info.pdf.url, { post: info.pdf.post }); if (d.bytes && C.isPdfBytes(d.bytes)) got = { base64: C.toBase64(d.bytes), url: d.url }; }
    }
    if (!got) {
      const status = !info || info.contentType === "application/pdf" ? "pdf-blocked" : info.needs ? "your-turn" : info.pdf ? "open-pdf" : "no-pdf";
      const note = { "your-turn": `Sieve: this paper is on your list. ${info?.needs === "login" ? "Log in" : "Pass the check"}; Sieve takes the PDF as soon as it shows.`,
        "open-pdf": "Sieve: this paper is on your list. Click the PDF button on this page; Sieve takes the PDF as soon as it shows.",
        "no-pdf": "Sieve: this paper is on your list, but this page shows no PDF. Log in (your library's link) or open the PDF.",
        "pdf-blocked": "Sieve: this paper is on your list. Save the PDF with the viewer's download button; Sieve takes it from the download." }[status];
      if (info && note) await B.scripting.executeScript({ target: { tabId }, func: pageNote, args: [note, false] }).catch(() => {});
      watchNeeds.set(tabId, { note: note.replace(/^Sieve: /, `Sieve (${site}): `), item, site }); refreshBadge();
      // pages that add their PDF link late (readers): one more look a few seconds later
      if (status !== "pdf-blocked" && !watchRetried.has(tabId)) { watchRetried.add(tabId); setTimeout(async () => { const t = await B.tabs.get(tabId).catch(() => null); const cur = await getWatch(); if (t && cur?.items?.length) watchTab(tabId, t, cur); }, 5000); }
      return tell({ status, needs: info?.needs || "" });
    }
    await deliverWatch(tabId, item, site, got, !!info);
  } finally { watchBusy.delete(tabId); }
}

// A tab opened from an article page ("View PDF" in a new tab) takes over that page's DOI: the PDF's own address often
// names none.
B.webNavigation?.onCreatedNavigationTarget?.addListener(async d => { const doi = await tabDoi(d.sourceTabId); if (doi) await setTabDoi(d.tabId, doi); });
B.tabs.onCreated.addListener(async t => { if (t.openerTabId == null) return; const doi = await tabDoi(t.openerTabId); if (doi && !(await tabDoi(t.id))) await setTabDoi(t.id, doi); });
B.webNavigation?.onBeforeNavigate.addListener(d => {               // a doi.org link redirects before the tab shows it
  if (d.frameId === 0 && /^https?:\/\/(dx\.)?doi\.org\//i.test(d.url)) setTabDoi(d.tabId, doiFromUrl(d.url));
});
B.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status === "loading") { watchRetried.delete(tabId); if (watchNeeds.delete(tabId)) refreshBadge(); }      // a new page: checked again once loaded
  if (info.url && /doi\.org\//i.test(info.url)) await setTabDoi(tabId, doiFromUrl(info.url));
  if (info.status !== "complete" || tabId === workTab || !/^https?:/i.test(tab?.url || "")) return;
  const w = await getWatch();
  if (!w?.items?.length || tabId === w.tabId) return;
  if (!(await hasAccess())) return;
  watchTab(tabId, tab, w);
});
B.tabs.onRemoved.addListener(async tabId => {
  if (watchNeeds.delete(tabId)) refreshBadge();
  await setTabDoi(tabId, "");
  const w = await getWatch();
  if (w?.tabId === tabId) await store.remove("watch");             // the Sieve page was closed: nobody to give PDFs to
});

// On install or update, Sieve tabs that are already open get the page bridge too (no reload needed).
async function bridgeOpenSieveTabs() {
  const tabs = await B.tabs.query({ url: B.runtime.getManifest().content_scripts[0].matches }).catch(() => []);
  for (const t of tabs) await B.scripting.executeScript({ target: { tabId: t.id }, files: ["content-sieve.js"] }).catch(() => {});
}
B.runtime.onInstalled.addListener(async d => { bridgeOpenSieveTabs(); if (d.reason === "install") B.runtime.openOptionsPage(); });
