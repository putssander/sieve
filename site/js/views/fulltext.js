import { stepIntro, fromOtherTool } from "../disclosure.js";
import { h, toast, fmt, pickFile, pdfToText, download, toCsv, pool, clear, esc } from "../util.js";
import { card, btn, help, row, table, progress, badge, modal, select, textarea, field, needsFirst } from "../ui.js";
import { europePmcFullText, unpaywall, localHealth, localFetch, localHelperAllowed, pmcText } from "../apis.js";
import { matchPdf, isPdf } from "../pdfmatch.js";
import { isPreprintDoi } from "../preprint.js";
import { toRis } from "../bibparse.js";
import { connectLocalHelper } from "./settings.js";
import { getText, putText, setFulltext, textRids } from "../store.js";
import { active } from "./records.js";
import { consensus } from "./screening.js";
import { extensionVersion, extensionPaper, extensionStop, extensionContinue, onExtensionProgress, base64ToBuffer, extensionWatch, onExtensionWatch, extensionOutdated } from "../extension.js";
import { getSettings, loadTool, saveTool } from "../store.js";
import { accessCheck } from "./tool-fulltexts.js";

const MIN_CHARS = 1500;

// Keep one full-text entry at once: in the project this run started with, in the project open now (the
// person may have gone back and reopened it, which loads a new copy) and in the saved project.
async function keepMeta(ctx, p, rid, meta) {
  p.fulltext[rid] = meta;
  const cur = ctx.project;
  if (cur === p) return ctx.save();   // still open: the usual (delayed) save of this project
  if (cur && cur.id === p.id) cur.fulltext[rid] = meta;
  await setFulltext(p.id, rid, meta);
}
async function keepText(ctx, p, rid, text, meta) {
  await putText(p.id, rid, text);
  await keepMeta(ctx, p, rid, { ...meta, chars: text.length, failed: text.length < 200 });
}

// Texts that are stored but not listed in the project (lost by an earlier version when the page was left while
// PDFs were still being read): list them again.
async function relinkTexts(p) {
  const rids = new Set(p.records.map(r => r.rid));
  let n = 0;
  for (const rid of await textRids(p.id)) {
    const f = p.fulltext[rid];
    if (!rids.has(rid) || (f && !(f.failed && f.method === "not-found"))) continue;
    const text = await getText(p.id, rid);
    if (text.length < 200) continue;
    p.fulltext[rid] = { ...(f || {}), method: "pdf-local", source_url: "recovered", chars: text.length, failed: false };
    n++;
  }
  return n;
}

export async function render(m, ctx) {
  const p = ctx.project;
  const relinked = await relinkTexts(p);
  if (relinked) { ctx.save(); toast(`${relinked} full text${relinked === 1 ? "" : "s"} added earlier ${relinked === 1 ? "was" : "were"} listed again`); }
  m.append(stepIntro("fulltext", "Full texts are needed for full-text screening (step 6, second stage), data extraction (step 7) and the evidence highlighting; title/abstract screening does not need them. "
    + "Sieve first collects every open copy it can reach; the rest you download in your browser (library access) and add as PDFs or a whole folder. Texts stay in this browser."));
  const barProg = progress();
  m.append(fromOtherTool("fulltext", "Have the PDFs already, e.g. in EndNote's or Zotero's storage folder? Add the folder: each PDF is matched to its record by the DOI or title inside it (file names do not matter).",
    active(p).length > 0 && btn("Add a folder of PDFs…", () => addPdfs(ctx, true, barProg), "primary"), active(p).length > 0 && btn("Add PDFs…", () => addPdfs(ctx, false, barProg))), barProg.el);
  if (!active(p).length) { m.append(needsFirst("There are no records yet: import your search results in step 3 first.", `#/p/${p.id}/records`, "Go to step 3: Records")); return; }
  const screened = Object.keys(p.screening.human || {}).length > 0 || Object.keys(p.screening.runs || {}).length > 0;
  const banner = h("div", { class: "ft-banner", "aria-live": "polite" });   // what the extension just did with a tab of yours
  m.append(banner);
  let scope = sessionStorage.getItem("ft-scope") || "tainc";
  const scoped = () => {
    const recs = active(p);
    if (scope === "all") return recs;
    return recs.filter(r => { const c = consensus(p, r.rid); return c === "Include" || c === "Unclear" || c === null; });
  };
  const recs = scoped();
  const got = recs.filter(r => p.fulltext[r.rid] && !p.fulltext[r.rid].failed && (p.fulltext[r.rid].chars || 0) >= MIN_CHARS);
  const health = await localHealth();
  const prog = progress();
  const missingN = recs.length - got.length, missingRecs = recs.filter(r => !got.includes(r));
  // Three ways, in the order to use them; each says in one line what it does.
  const way = (n, title, desc, ...actions) => h("li", { class: "ft-way" }, h("span", { class: "ft-way-n" }, n),
    h("div", { class: "ft-way-text" }, h("strong", {}, title), h("span", { class: "muted small" }, ...desc)), h("div", { class: "ft-way-do" }, ...actions));
  m.append(card("Retrieve",
    h("div", { class: "ft-summary" },
      h("div", { class: "stats" }, h("div", { class: "stat" }, h("b", {}, `${got.length}/${recs.length}`), h("span", {}, "with full text")),
        missingN ? h("div", { class: "stat" }, h("b", {}, fmt(missingN)), h("span", {}, h("a", { href: "#missing-fulltexts", onclick: e => { e.preventDefault(); document.getElementById("missing-fulltexts")?.scrollIntoView({ behavior: "smooth" }); } }, "missing ↓"))) : null),
      // The choice of records only matters once titles and abstracts are screened; before that every record counts.
      screened ? h("label", { class: "ft-scope small" }, h("span", { class: "muted" }, "Papers: "), select(scope, [["tainc", "included or unclear after title/abstract screening"], ["all", "all unique records"]], v => { sessionStorage.setItem("ft-scope", v); ctx.rerender(); }, { "aria-label": "Papers" }))
        : h("span", { class: "muted small" }, "All records count until you screen titles and abstracts (step 6).")),
    missingN ? h("ol", { class: "ft-ways" },
      way(1, "Find them automatically", ["Europe PMC, PubMed Central, arXiv and Unpaywall", health ? ", and publisher pages via the local helper" : "", "."],
        btn(`Find ${fmt(missingN)} automatically`, () => fetchAuto(ctx, missingRecs, prog, health), "primary"),
        !health && !localHelperAllowed() ? btn("Also publisher pages…", () => connectLocalHelper(ctx), "ghost sm") : null),
      extensionVersion()
        ? way(2, "With the browser extension", ["Your library access in this browser, one paper at a time: you only log in or pass a check. Best on the university network or VPN."],
            btn(`Get them together (${fmt(missingN)}) →`, () => getTogether(p, missingRecs)))
        : way(2, "With the browser extension", ["Install the ", h("a", { href: "#/extension" }, "Sieve browser extension"), " (Chrome, Firefox): it collects them through your library access."]),
      way(3, "With Zotero", ["Import the file in Zotero, select the papers, right-click → ", h("b", {}, "Find Full Text"),
          " (before Zotero 7: Find Available PDF). On the university network or VPN. Then add Zotero's storage folder in 4 (on a Mac usually ~/Zotero/storage)."],
        btn(`Export ${fmt(missingN)} for Zotero (RIS)`, () => download(`${p.name || p.id} · missing full texts.ris`.replace(/[\\/:*?"<>|]/g, "-"), toRis(missingRecs), "application/x-research-info-systems"), "ghost")),
      way(4, "Add PDFs you downloaded", ["File names do not matter: each PDF is matched by the DOI or title inside it."],
        btn("Add PDFs…", () => addPdfs(ctx, false, prog), "ghost"), btn("Add a folder…", () => addPdfs(ctx, true, prog), "ghost")))
      : h("p", {}, badge("✓ every paper has a full text", "ok"), " ", btn("Add more PDFs…", () => addPdfs(ctx, false, prog), "ghost sm")),
    missingN ? zoteroOrExtension() : null,
    prog.el));
  const manual = recs.filter(r => !got.includes(r));
  if (manual.length) m.append(manualCard(ctx, manual));
  watchTabs(ctx, manual, banner);

  m.append(h("details", { class: "card status-card" }, h("summary", {}, h("strong", {}, `Status per record (${fmt(recs.length)})`), h("span", { class: "muted small" }, " · click a record to paste its text or add its PDF")), table([
    { label: "ID", render: r => r.rid },
    { label: "Title", cls: "title", render: r => r.title },
    { label: "Text", render: r => { const f = p.fulltext[r.rid]; return !f ? h("span", { class: "muted" }, "–") : f.failed ? badge(f.method || "failed", "err") : badge(`${f.method} · ${fmt(f.chars)} chars`, (f.chars || 0) >= MIN_CHARS ? "ok" : "warn"); } },
    { label: "Open access", render: r => { const f = p.fulltext[r.rid]; return f?.oa_pdf ? h("a", { href: f.oa_pdf, target: "_blank" }, "PDF ↗") : f?.oa_landing ? h("a", { href: f.oa_landing, target: "_blank" }, "page ↗") : ""; } },
  ], recs, { onRow: r => editText(ctx, r) })));
}

// When to use Zotero, when the extension: they reach different papers, and using both gets the most.
function zoteroOrExtension() {
  const li = (...c) => h("li", {}, ...c);
  return h("details", { class: "ft-zotero muted small" }, h("summary", {}, "Zotero or the extension?"),
    h("ul", {},
      li(h("b", {}, "Zotero's Find Full Text"), " tries the publisher's page for each DOI or link, then open copies (Unpaywall). It gets a paywalled PDF only through the network's own access (on campus or the university VPN), not through a library login page or proxy, and it stops at a login or a human check. Quick for many papers at once; publishers may block it when it asks for many in a row. ",
        h("a", { href: "https://www.zotero.org/blog/improved-pdf-retrieval-with-unpaywall-integration/", target: "_blank", rel: "noopener" }, "Zotero blog ↗")),
      li(h("b", {}, "The browser extension"), " works in your own browser: you log in or pass a human check when a site asks, and you click a page's PDF button when it hides the PDF. Slower, but it reaches papers Zotero cannot."),
      li(h("b", {}, "Both"), ": run Find Full Text first, add Zotero's storage folder here, then get the rest with the extension. Sieve checks every PDF against its record, so a wrong PDF from either route is caught.")));
}

// With the browser extension: one paper at a time; each PDF is read and checked against the record like an added PDF.
// Shared by step 5 (in a dialog) and auto mode (in its log). onNeeds(message|"") reports a login or check page.
export async function collectWithExtension(ctx, recs, prog, { onNeeds = () => {}, onResult = () => {}, stopped = () => false } = {}) {
  const p = ctx.project, email = getSettings().email || "";
  const log = [];
  const off = onExtensionProgress(st => onNeeds(st.needs || "", st.current || ""));
  let n = 0;
  const note = (r, msg) => { log.push([r.rid, r.title, msg]); onResult(r, msg); };
  try {
    for (const [i, r] of recs.entries()) {
      if (stopped()) break;
      prog.set(i, recs.length, r.title.slice(0, 60));
      const res = await extensionPaper({ doi: r.doi, url: r.doi ? "" : r.link, title: r.title, email }, { total: recs.length, last: i === recs.length - 1 });
      const kept = await keepExtensionPdf(ctx, p, r, res);
      note(r, kept.msg);
      if (res?.permission) break;
      if (kept.ok) { n++; ctx.save(); }
    }
  } finally { off(); onNeeds(""); prog.set(recs.length, recs.length, ""); }
  return { n, log };
}

// The person's own tabs: while step 5 is open, the extension watches for the missing papers (by DOI) and sends the PDF
// of one the person opens; it is checked and kept like any other, and the page says so at the top.
let stopWatching = null;
// The row of a paper the person has open in a tab of their own: highlighted (and scrolled to) while it is still to get.
function markSeen(rid, on) {
  document.querySelectorAll("tr.ft-seen").forEach(x => x.classList.remove("ft-seen"));
  const tr = document.querySelector(`#missing-fulltexts [data-rid="${CSS.escape(String(rid))}"]`)?.closest("tr");
  if (tr && on) { tr.classList.add("ft-seen"); tr.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
}
const LAST = "ft-watch-last";
function watchTabs(ctx, missing, banner) {
  stopWatching?.();
  const p = ctx.project, ext = extensionVersion();
  const say = (kind, head, body) => { banner.className = `ft-banner ft-coach${kind === "turn" ? " turn" : kind === "ok" ? " ok" : ""}`; banner.replaceChildren(h("b", {}, head), body ? h("p", {}, body) : ""); };
  if (!ext) return;
  if (extensionOutdated()) return say("turn", `Your Sieve extension is out of date (${ext})`, "Open chrome://extensions, click reload ↻ on “Sieve full texts”, then reload this page. Until then papers you open yourself are not picked up.");
  const last = JSON.parse(sessionStorage.getItem(LAST) || "null");
  if (last && last.pid === p.id && Date.now() - last.at < 10 * 60 * 1000) say(last.kind, last.head, last.body);
  else if (missing.length) say("", `Watching your tabs for the ${missing.filter(r => r.doi).length} missing papers`, "Open any of them yourself (PMC (free), publisher, your library) in this browser: as soon as the PDF shows, Sieve takes it and this page says so here.");
  const remember = (kind, head, body) => { sessionStorage.setItem(LAST, JSON.stringify({ pid: p.id, kind, head, body, at: Date.now() })); say(kind, head, body); };
  extensionWatch(missing.filter(r => r.doi).map(r => ({ key: r.rid, doi: r.doi, title: r.title })), true);
  const off = onExtensionWatch(async msg => {
    if (msg.status === "pdf-unknown") {             // a PDF tab without a DOI in its address: which missing paper is it?
      let text = "";
      try { text = (await pdfToText(base64ToBuffer(msg.base64))).text; } catch { return; }
      const hit = matchPdf("", text.slice(0, 8000), missing);
      const r = hit.rid && p.records.find(x => x.rid === hit.rid);
      if (!r) return;
      const kept = await keepExtensionPdf(ctx, p, r, { ok: true, base64: msg.base64, source: "tab", url: msg.url });
      if (!kept.ok) return;
      ctx.save();
      remember("ok", `✓ PDF recognised and kept: record ${r.rid}`, `“${r.title.slice(0, 100)}” from ${msg.site} (recognised by ${hit.why}). It is now in the project, and the list below is updated.`);
      toast(`✓ PDF kept: ${r.title.slice(0, 70)}`, "ok");
      ctx.rerender();
      return;
    }
    const r = p.records.find(x => x.rid === msg.key);
    if (!r) return;
    markSeen(r.rid, msg.status !== "got");
    const t = `“${r.title.slice(0, 100)}”`;
    if (msg.status === "got") {
      say("", "PDF detected: reading and checking it…", `${t} from ${msg.site}.`);
      const kept = await keepExtensionPdf(ctx, p, r, { ok: true, base64: msg.base64, source: "tab", url: msg.url });
      if (kept.ok) {
        ctx.save();
        remember("ok", `✓ PDF detected and kept: record ${r.rid}`, `${t} from ${msg.site}${msg.saved ? `; a copy is in Downloads/${msg.saved}` : ""}. It is now in the project, and the list below is updated.`);
        toast(`✓ PDF kept: ${r.title.slice(0, 70)}`, "ok");
        ctx.rerender();
      } else remember("turn", "That PDF is not this paper", `${t}: ${kept.msg.replace(/^✗ /, "")}`);
    } else {
      const what = msg.status === "your-turn" ? (msg.needs === "login" ? "log in in that tab" : "pass the check in that tab")
        : msg.status === "open-pdf" ? "click the PDF button on that page"
        : msg.status === "pdf-blocked" ? "the PDF is open in your tab, but the site does not let Sieve take it. Save it with the viewer's download button, then use Add PDFs… above (Sieve finds the paper from the PDF itself)"
        : "this page shows no PDF: log in (your library's link) or open the PDF";
      remember("turn", `✋ Your turn on ${msg.site}`, `${t}: ${what}${msg.status === "pdf-blocked" ? "." : ". Sieve takes the PDF as soon as it shows."}`);
    }
  });
  const leave = () => { if (!new RegExp(`^#/p/${p.id}/fulltext`).test(location.hash)) { stopWatching?.(); extensionWatch([]); } };
  addEventListener("hashchange", leave);
  stopWatching = () => { off(); removeEventListener("hashchange", leave); stopWatching = null; };
}

// One answer of the extension: read the PDF, check that it is this paper, keep the text for this record.
async function keepExtensionPdf(ctx, p, r, res) {
  if (!res?.ok) return { ok: false, msg: `✗ ${res?.error || "no answer"}` };
  let text = "", pages = 0;
  try { ({ text, pages } = await pdfToText(base64ToBuffer(res.base64))); } catch (e) { return { ok: false, msg: `✗ unreadable PDF (${e.message})` }; }
  const m = matchPdf("", text.slice(0, 8000), [r]);
  if (!m.rid && (pages <= 2 || text.length < MIN_CHARS)) return { ok: false, msg: `✗ only a preview or first page came, not the article: no access from here (connect to the university network or VPN, or use your library link)` };
  if (!m.rid) return { ok: false, msg: `✗ the PDF found does not seem to be this paper (${m.why}): check ${res.url}` };
  const preprint = res.version === "submittedVersion";
  await keepText(ctx, p, r.rid, text, { method: `extension-${res.source}${preprint ? " (preprint)" : ""}`, source_url: res.url, ...(preprint ? { preprint: true } : {}) });
  return { ok: true, msg: `✓ ${res.source}${preprint ? " · a PREPRINT, not the published version" : ""}${text.length < 200 ? " · no text layer (scanned): needs OCR" : ""}` };
}

// One paper from the "by hand" list, with the person at the screen: the extension opens it in a tab in front; the
// person logs in or passes the check there; the extension notices the article and takes the PDF; it is kept for this record.
async function getOneWithExtension(ctx, r, el) {
  const p = ctx.project;
  el.disabled = true; el.textContent = "in the tab that opened…";
  const tr = el.closest("tr"); tr?.classList.add("ft-current");                   // the row of the paper it works on
  try {
  const res = await extensionPaper({ doi: r.doi, url: r.doi ? "" : r.link, title: r.title, email: getSettings().email || "", attended: true, skipOpenAccess: true }, { total: 1, last: true });
  const kept = await keepExtensionPdf(ctx, p, r, res);
  if (kept.ok) { ctx.save(); toast(`Full text kept for record ${r.rid}`); ctx.rerender(); return; }
  el.disabled = false; el.textContent = "Get";
  toast(`${r.rid}: ${kept.msg.replace(/^✗ /, "")}`, "err");
  } finally { tr?.classList.remove("ft-current"); }
}


// PDFs or a whole folder: matched by content (record ID in the name is checked against the DOI/title).
async function addPdfs(ctx, folder, prog) {
  const p = ctx.project;
  const files = folder ? await pickFolder() : await pickFile(".pdf", true);
  if (!files?.length) return;
  const recs = active(p);
  const log = [];
  let n = 0;
  const pdfs = files.filter(x => /\.pdf$/i.test(x.name));
  for (const [i, f] of pdfs.entries()) {
    prog?.set(i, pdfs.length, `reading ${f.name.slice(0, 60)} · ${n} added`);
    const buf = await f.arrayBuffer();
    if (!isPdf(buf)) { log.push([f.name, "✗ not a PDF: a web page was saved; download it again via the PDF button"]); continue; }
    let text = "";
    try { text = (await pdfToText(buf)).text; } catch (e) { log.push([f.name, `✗ unreadable PDF (${e.message})`]); continue; }
    const m = matchPdf(f.name, text.slice(0, 8000), recs);
    if (!m.rid) { log.push([f.name, `✗ ${m.why}`]); continue; }
    const r = recs.find(x => x.rid === m.rid);
    await keepText(ctx, p, r.rid, text, { method: text.length < 200 ? "pdf-scanned" : "pdf-local", source_url: f.name });
    log.push([f.name, `✓ #${r.rid} ${r.title.slice(0, 60)} (${m.why})${text.length < 200 ? " · no text layer (scanned): needs OCR" : ""}`]);
    n++;
  }
  prog?.set(pdfs.length, pdfs.length, `${n} added`);
  ctx.save();
  ctx.rerender();   // redraw first: a redraw closes open dialogs
  modal(`${n} of ${files.length} PDFs added`, h("div", {}, table([{ label: "File", render: x => x[0] }, { label: "Result", render: x => x[1] }], log, { limit: 500 })), { wide: true });
}

function pickFolder() {
  return new Promise(resolve => {
    const inp = h("input", { type: "file", webkitdirectory: true, multiple: true });
    inp.addEventListener("change", () => resolve([...inp.files]));
    inp.click();
  });
}

// Every open route a browser can reach, in order; the local helper adds publisher pages and PDFs on hosts without CORS.
export async function fetchAuto(ctx, recs, prog, helper) {
  const p = ctx.project;
  let n = 0;
  const save = async (r, text, method, url) => {
    await putText(p.id, r.rid, text);
    await keepMeta(ctx, p, r.rid, { ...(p.fulltext[r.rid] || {}), method, source_url: url || "", chars: text.length, failed: false });
    n++;
  };
  const pdfFrom = async url => {
    let buf = null;
    try { const res = await fetch(url); if (res.ok) buf = await res.arrayBuffer(); } catch { /* no CORS: try the helper */ }
    if ((!buf || !isPdf(buf)) && helper) { const res = await localFetch(url).catch(() => null); if (res?.pdf) buf = res.pdf; else if (res?.text?.length > MIN_CHARS) return res.text; }
    return buf && isPdf(buf) ? (await pdfToText(buf)).text : "";
  };
  await pool(recs, 3, async r => {
    if (!r.doi && !r.pmid && !r.pmcid) return;
    const e = await europePmcFullText(r.doi, r.pmid).catch(() => null);
    if (e?.text?.length > MIN_CHARS) return save(r, e.text, "europepmc-oa", e.url);
    const pmcid = r.pmcid || e?.pmcid;
    if (pmcid) { const t = await pmcText(pmcid).catch(() => ""); if (t.length > MIN_CHARS) return save(r, t, "pmc", `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`); }
    const u = r.doi ? await unpaywall(r.doi).catch(() => null) : null;
    const urls = [];
    if (isPreprintDoi(r.doi) === "arXiv") urls.push(`https://arxiv.org/pdf/${r.doi.split(/arxiv\./i)[1]}`);
    for (const l of u?.locations || []) if (l.pdf) urls.push(l.pdf.replace(/^http:/, "https:"));
    for (const url of [...new Set(urls)]) {
      const t = await pdfFrom(url).catch(() => "");
      if (t.length > MIN_CHARS) return save(r, t, /arxiv/.test(url) ? "arxiv-pdf" : "oa-pdf", url);
    }
    if (helper) {
      const url = p.resolve[r.rid]?.resolved_url || (r.doi ? `https://doi.org/${r.doi}` : r.link);
      const res = url ? await localFetch(url).catch(() => null) : null;
      const t = res?.pdf ? (await pdfToText(res.pdf)).text : res?.text || "";
      if (t.length > MIN_CHARS) return save(r, t, res.pdf ? "publisher-pdf" : "publisher-html", res.url);
    }
    await keepMeta(ctx, p, r.rid, { ...(p.fulltext[r.rid] || {}), method: "not-found", failed: true, pmcid: pmcid || "",
      oa_pdf: u?.pdf || "", oa_landing: u?.landing || "", oa_status: u?.status || (u ? "closed" : ""), is_oa: !!u?.is_oa || !!pmcid });
  }, (d, t) => prog.set(d, t, `· ${n} texts`));
  ctx.save(); toast(`${n} full texts found automatically`); ctx.rerender();
}

// What is left: open each in the browser (library access), save the PDF, add the folder. Most likely included first:
// the title/abstract decision orders the list, and a choice narrows it (and what goes to the Full texts page).
const TA_RANK = { Include: 0, Unclear: 1 };
function manualCard(ctx, all) {
  const p = ctx.project;
  const ta = r => consensus(p, r.rid);
  const ref = new Set((p.reproduction?.included || []).flatMap(s => [s.pmid && `pmid:${s.pmid}`, s.doi && `doi:${String(s.doi).toLowerCase()}`]).filter(Boolean));
  const inRef = r => ref.has(`pmid:${r.pmid}`) || (r.doi && ref.has(`doi:${r.doi.toLowerCase()}`));
  const groups = [
    ...(ref.size ? [["review", "the review's included studies (reproduction check)", all.filter(inRef)]] : []),
    ["include", "included at title/abstract", all.filter(r => ta(r) === "Include")],
    ["unclear", "unclear at title/abstract", all.filter(r => ta(r) === "Unclear")],
    ["all", "all, most likely included first", all],
  ].filter(([k, , list]) => k === "all" || list.length);
  let show = sessionStorage.getItem(`ft-manual:${p.id}`) || (ref.size ? "review" : "all");
  if (!groups.some(([k]) => k === show)) show = "all";
  const recs = [...groups.find(([k]) => k === show)[2]].sort((a, b) => (TA_RANK[ta(a)] ?? 2) - (TA_RANK[ta(b)] ?? 2));
  const links = r => {
    const f = p.fulltext[r.rid] || {};
    const pmcid = r.pmcid || f.pmcid;
    return [pmcid && ["PMC (free)", `https://pmc.ncbi.nlm.nih.gov/articles/${pmcid}/`], f.oa_pdf && ["open PDF", f.oa_pdf], r.doi && ["publisher", `https://doi.org/${r.doi}`], !r.doi && r.link && ["link", r.link]].filter(Boolean);
  };
  const access = r => { const f = p.fulltext[r.rid] || {}; return f.is_oa || r.pmcid ? "free" : f.oa_status === "closed" ? "subscription" : f.method ? "subscription?" : "not searched yet"; };
  const el = card(`Missing full texts (${all.length})`,
    groups.length > 1 ? row(h("label", { class: "ft-scope small" }, h("span", { class: "muted" }, "Show: "), select(show, groups.map(([k, label, list]) => [k, `${label} (${list.length})`]), v => { sessionStorage.setItem(`ft-manual:${p.id}`, v); ctx.rerender(); }, { "aria-label": "Show" }))) : null,
    h("div", { class: "ft-network" }, h("span", {}, h("strong", {}, "Subscription papers need the university network or VPN"), h("span", { class: "muted" }, " (or your library link in the extension's settings).")),
      extensionVersion() ? accessCheck() : null),
    extensionVersion()
      ? row(btn(`Get ${recs.length === all.length ? "them" : "these"} together with the extension (${recs.length}) →`, () => getTogether(p, recs), "primary"),
          h("span", { class: "muted small" }, "or click Get on one paper below"))
      : help("Open each paper in your browser, download the PDF and add it with Add PDFs… above (or Add PDF on its row)."),
    row(h("span", { class: "muted small" }, "Or by hand:"), btn("Download list (HTML page)", () => download(`${p.id}-download-list.html`, manualHtml(p, recs, links, access), "text/html"), "ghost sm"),
      btn("Worklist (CSV)", () => worklist(ctx, recs), "ghost sm"),
      btn("Open the first 5 in tabs", () => recs.slice(0, 5).forEach(r => { const l = links(r)[0]; if (l) window.open(l[1], "_blank", "noopener"); }), "ghost sm")),
    table([
      { label: "#", render: r => h("span", { "data-rid": r.rid }, r.rid) },
      { label: "Paper", cls: "title", render: r => h("span", {}, `${r.title} (${r.year || "–"})`, inRef(r) ? h("span", {}, " ", badge("in the review", "info")) : null) },
      { label: "Title/abstract", render: r => { const d = ta(r); return d ? badge(d, d === "Include" ? "ok" : d === "Unclear" ? "warn" : "") : h("span", { class: "muted" }, "–"); } },
      { label: "Access", render: r => badge(access(r), access(r) === "free" ? "ok" : "warn") },
      { label: "Links", render: r => h("span", {}, links(r).map(([n, u], i) => [i ? " · " : "", h("a", { href: u, target: "_blank", rel: "noopener" }, n)])) },
      ...(extensionVersion() ? [{ label: "Extension", render: r => { const b = btn("Get", () => getOneWithExtension(ctx, r, b), "sm"); return b; } }] : []),
      { label: "Save as", render: r => h("code", {}, `${r.rid}.pdf`) },
    ], recs, { limit: 500 }));
  el.id = "missing-fulltexts";
  return el;
}

// Hand the missing papers to the guided Full texts page (tool 5), whose PDFs come straight into this project.
async function getTogether(p, recs) {
  const cur = await loadTool("fulltexts");
  if (cur?.records?.length && !cur.project && !confirm(`The Full texts tool holds ${cur.records.length} other papers. Replace them with these ${recs.length}?`)) return;
  await saveTool("fulltexts", { records: recs.map(r => ({ rid: r.rid, doi: r.doi || "", pmid: r.pmid || "", url: r.doi ? "" : (p.resolve[r.rid]?.resolved_url || r.link || ""), title: r.title, year: r.year || "", journal: r.journal || "" })),
    files: [], results: {}, project: { id: p.id, name: p.name }, savePdfs: true });
  location.hash = "#/tools/fulltexts";
}

function manualHtml(p, recs, links, access) {
  const rows = recs.map(r => `<tr><td>${esc(r.rid)}</td><td>${esc(r.title)} (${esc(r.year || "")})</td><td class="${access(r) === "free" ? "free" : "sub"}">${esc(access(r))}</td><td>${links(r).map(([n, u]) => `<a href="${esc(u)}" target="_blank">${esc(n)}</a>`).join(" · ")}</td><td><code>${esc(r.rid)}.pdf</code></td></tr>`).join("\n");
  return `<!doctype html><meta charset="utf-8"><title>Download list · ${esc(p.name)}</title><style>body{font:14px system-ui;margin:24px;max-width:1100px}td,th{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}code{background:#eee;padding:1px 4px}.free{color:#1a7f37}.sub{color:#9a6700}</style>
<h2>Download by hand: ${recs.length} papers</h2><p>Open each paper, download the PDF and save it in one folder (the suggested name helps, but is not required). Then in Sieve, step 5 Full text: <b>Add a folder…</b></p>
<table><tr><th>#</th><th>Paper</th><th>Access</th><th>Links</th><th>Save as</th></tr>${rows}</table>`;
}

function worklist(ctx, recs) {
  const p = ctx.project;
  download(`${p.id}-missing-fulltext.csv`, toCsv(recs.map(r => ({ record_id: r.rid, title: r.title, doi: r.doi, url: p.resolve[r.rid]?.resolved_url || r.link || (r.doi ? `https://doi.org/${r.doi}` : ""),
    oa_pdf: p.fulltext[r.rid]?.oa_pdf || "", save_as: `${r.rid}.pdf` }))), "text/csv");
}

async function editText(ctx, r) {
  const p = ctx.project;
  const cur = await getText(p.id, r.rid);
  const ta = textarea(cur, () => {}, { rows: 18, class: "code", placeholder: "Paste the full text (or the methods/results sections) here" });
  const body = h("div", {}, help(`${r.title}`), ta, row(btn("Save text", async () => {
    await keepText(ctx, p, r.rid, ta.value, { method: "pasted" });
    ctx.save(); close(); ctx.rerender();
  }, "primary"), btn("Add PDF for this record", async () => {
    const f = await pickFile(".pdf");
    if (!f) return;
    const buf = await f.arrayBuffer();
    if (!isPdf(buf)) { toast("Not a PDF: a web page was saved; download it again via the PDF button", "err"); return; }
    let text = "";
    try { text = (await pdfToText(buf)).text; } catch (e) { toast(`Unreadable PDF (${e.message})`, "err"); return; }
    ta.value = text;
    // Saved at once: closing the dialog or leaving the page must not lose the added PDF.
    await keepText(ctx, p, r.rid, text, { method: text.length < 200 ? "pdf-scanned" : "pdf-local", source_url: f.name });
    ctx.save();
    toast(text.length < 200 ? "PDF saved, but it has no text layer (scanned): needs OCR" : "PDF saved for this record");
  })));
  const close = modal(`Full text · record ${r.rid}`, body, { wide: true });
}
