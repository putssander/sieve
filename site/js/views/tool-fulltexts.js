// Tool 5: full texts, together with the person. The Sieve browser extension opens each paper in this browser; when a
// site wants a login or a "confirm you are human" check, the page says so and the person does it in that tab; the
// extension sees the article appear and takes the PDF itself. Each PDF is read, checked against the paper and kept;
// a copy goes to Downloads (named after the DOI). Out: PDFs, texts and a manifest (zip / CSV), or straight into a
// Sieve project when the list came from step 5. Works on its own: a RIS/CSV file or pasted DOIs/PMIDs in.
import { h, clear, toast, download, fmt, toCsv, today, normDoi, pdfToText, pickFile } from "../util.js";
import { btn, help, row, table, badge, select } from "../ui.js";
import { pmSummaries, crossref } from "../apis.js";
import { matchPdf, isPdf } from "../pdfmatch.js";
import { getText, putText, setFulltext, deleteProject, getSettings, loadProject, importProject } from "../store.js";
import { extensionOutdated, extensionVersion, extensionStatus, extensionPaper, extensionStop, extensionSkip, extensionFocus, extensionAccess, extensionContinue, onExtensionProgress, base64ToBuffer, extensionWatch, onExtensionWatch, onExtensionHello } from "../extension.js";
import { zip } from "../zip.js";
import { step, howTo, readRecordFiles, dropZone, risFile, startOver } from "./tools.js";

const STORE = "tool-fulltexts";                 // texts and PDFs of this tool, in the browser's text store
const MIN_CHARS = 1500;
const fresh = () => ({ records: [], files: [], results: {}, project: null, savePdfs: true });
const keyOf = r => r.rid ? `r${r.rid}` : r.doi ? `doi:${r.doi}` : r.pmid ? `pmid:${r.pmid}` : `url:${r.url}`;
export const pdfName = r => `${(r.doi ? r.doi.replace(/[^a-z0-9.]+/gi, "_") : r.pmid ? `pmid_${r.pmid}` : String(r.title || "paper").slice(0, 60).replace(/[^a-z0-9]+/gi, "_")) || "paper"}`;
// Who publishes a journal, from the DOI prefix: one login per publisher, and some are always free.
const PUBLISHERS = { "10.1016": "Elsevier", "10.1007": "Springer", "10.1002": "Wiley", "10.1111": "Wiley", "10.1080": "Taylor & Francis", "10.1177": "SAGE",
  "10.1093": "Oxford", "10.1001": "JAMA Network", "10.1056": "NEJM", "10.1136": "BMJ", "10.1038": "Nature", "10.1161": "AHA", "10.1152": "Am Physiol Soc",
  "10.1097": "Wolters Kluwer", "10.4103": "Wolters Kluwer (Medknow)", "10.1017": "Cambridge", "10.1021": "ACS", "10.1126": "Science", "10.3233": "IOS Press",
  "10.1055": "Thieme", "10.1159": "Karger", "10.1089": "Mary Ann Liebert", "10.1145": "ACM", "10.1109": "IEEE", "10.1371": "PLOS", "10.3389": "Frontiers",
  "10.1186": "BioMed Central", "10.3390": "MDPI", "10.2196": "JMIR", "10.1155": "Hindawi", "10.7717": "PeerJ", "10.1101": "bioRxiv/medRxiv", "10.48550": "arXiv" };
const OPEN_PUBLISHERS = new Set(["PLOS", "Frontiers", "BioMed Central", "MDPI", "JMIR", "Hindawi", "PeerJ", "bioRxiv/medRxiv", "arXiv"]);
export const publisherOf = doi => PUBLISHERS[String(doi || "").split("/")[0]] || "";

// Why a paper was not obtained, in a few plain words and what to do (the full reason is in the tooltip).
export function plainReason(err = "") {
  const e = String(err);
  if (/only a preview/.test(e)) return "only a preview came: no access from here (VPN or library)";
  if (/does not seem to be this paper/.test(e)) return "a PDF came, but of another paper";
  if (/did not give a PDF|PDF button did not give/.test(e)) return "the PDF link gave a web page: no access from here? (VPN)";
  if (/no PDF link/.test(e)) return "no PDF on the article page: no access from here? (VPN)";
  if (/could not read it/.test(e)) return "PDF open but not readable: drag it onto this row";
  if (/stopped at a login or check|asks for a (login|check) again/.test(e)) return "a login or check was not finished";
  if (/skipped/.test(e)) return "skipped by you";
  if (/unreadable PDF/.test(e)) return "the PDF could not be read";
  if (/tab was closed/.test(e)) return "the tab was closed";
  if (/may not open article pages/.test(e)) return "allow the extension first (click its icon)";
  if (/no answer/.test(e)) return "no answer from the extension";
  if (/no DOI or link/.test(e)) return "no DOI or link to open";
  return e.replace(/^(publisher|library|open access): /, "").slice(0, 60) || "not found";
}

const SORTS = [["journal", "journal (A–Z)"], ["status", "status (to do first)"], ["title", "title"], ["year", "year (newest first)"], ["added", "order added"]];
const SOURCE = { "open access": "open-access copy", library: "your library", publisher: "the publisher's page", hand: "added by you", tab: "your own tab" };

// What the page says while the extension works: one line per phase, and the person's turn in full.
export function coachText(st, paper) {
  const site = st.site ? ` on ${st.site}` : "";
  if (st.phase === "waiting for you") return {
    turn: true,
    head: st.waitFor === "login" ? `Your turn: log in${site}` : st.waitFor === "pdf" ? `Your turn: click the PDF button${site}` : `Your turn: confirm you are human${site}`,
    body: st.waitFor === "login"
      ? "Log in with your university or library account in the tab that opened. Sieve sees the article appear and takes the PDF itself; you do not need to download anything."
      : st.waitFor === "pdf" && st.pdfFound
        ? "Sieve found the PDF link but could not take the PDF by itself. Click the page's View PDF or Download button in the tab that opened: Sieve takes the PDF as soon as it opens (also in a new tab) or downloads."
      : st.waitFor === "pdf"
        ? "Sieve sees no PDF link it can use on this page. Click the page's PDF or Download PDF button in the tab that opened: Sieve takes the PDF as soon as it opens or downloads. No PDF button? Then there is no access from here: connect to the university network or VPN, or skip this paper."
        : "Tick the box or solve the check in the tab that opened. Sieve sees the article appear and takes the PDF itself; you do not need to download anything.",
  };
  const line = { "looking for an open-access copy": "Looking for a free, legal copy (Unpaywall)…", "opening the article": `Opening the article${site}…`,
    "looking for the PDF": `Looking for the PDF${site}…`, "taking the PDF": "Thanks, the article is there: taking the PDF…" }[st.phase];
  return { turn: false, head: paper ? `Paper ${st.done + 1 > st.total ? st.total : st.done + 1} of ${st.total}` : "", body: line || "" };
}

// What the extension does now, in two or three words, for the row of the paper it works on.
export const rowPhase = st => st.phase === "waiting for you" ? (st.waitFor === "login" ? "your turn: log in" : st.waitFor === "pdf" ? "your turn: click PDF" : "your turn: check")
  : ({ "looking for an open-access copy": "free copy?", "opening the article": "opening…", "looking for the PDF": "looking for the PDF…", "taking the PDF": "taking the PDF…" }[st.phase] || "working…");

// "Can I get subscription papers from here?": the extension opens a subscription article in a background tab and
// says whether its PDF comes. Publishers recognise a university by its network: on campus, or through the VPN.
export function accessCheck() {
  const out = h("span", { class: "ft-access" });
  const say = (ok, head, tip = "") => { clear(out); out.append(badge(ok === true ? "✓" : ok === false ? "✗" : "…", ok === true ? "ok" : ok === false ? "warn" : "info"), " ", h("strong", {}, head), tip ? h("span", { class: "muted small" }, ` ${tip}`) : null, " ", btn("Check again", run, "ghost sm")); };
  const run = async () => {
    clear(out); out.append(badge("…", "info"), " Checking your access (a subscription article opens in a background tab and closes again)…");
    const r = await extensionAccess().catch(() => null);
    const res = r?.result;
    if (res === "yes") say(true, "You have access to subscription papers from here.", "This browser is on the university network or VPN, or logged in to the library: Sieve can take the PDFs.");
    else if (res === "no") say(false, "No subscription access from here.", "Connect to the university network (on campus) or the university VPN, then check again. Or set your library's access link in the extension's settings. Open-access papers work anyway.");
    else if (res === "login") say(false, `${r.site || "The publisher"} asks you to log in.`, "Connect to the university VPN, or log in through your library when Sieve asks during the run.");
    else if (res === "check") say(false, `${r.site || "The publisher"} shows an "are you human" check.`, "Normal for some sites: during the run you pass it in the tab.");
    else if (res === "busy") say(null, "The extension is busy with papers.", "Check when it is done.");
    else if (res === "permission") say(false, "The extension may not open article pages yet.", "Click the Sieve icon in the toolbar and Allow.");
    else say(false, "Could not check.", r?.error ? `(${r.error})` : "Update the extension (0.3.0 or newer: chrome://extensions → reload ↻) and reload this page.");
  };
  out.append(btn("Check my access to subscription papers", run, "sm"), h("span", { class: "muted small" }, " (on the university network or VPN?)"));
  return out;
}

export async function render(m, ctx, tools) {
  let s = { ...fresh(), ...((await tools.load()) || {}) };
  // A prepared list: #/tools/fulltexts?ids=DOI,PMID,…&name=… (written by other tools, e.g. the reproduction scripts)
  const q = new URLSearchParams(location.hash.split("?")[1] || "");
  const linked = (q.get("ids") || "").split(/[\s,;]+/).filter(Boolean);
  // &project=<id>: the papers are records of that project, and what is obtained goes straight into it (as from step 5)
  // &import=demo/<file>.json: a project file served next to Sieve (local only), opened once if this browser lacks it
  let linkedProject = linked.length && q.get("project") ? await loadProject(q.get("project")) : null;
  const src = q.get("import") || "";
  if (linked.length && q.get("project") && !linkedProject && /^demo\/[\w.-]+\.json$/.test(src)) {
    try {
      const r = await fetch(src, { cache: "no-store" });
      if (!r.ok) throw new Error(`${src}: ${r.status}`);
      const obj = await r.json();
      if (obj.id === q.get("project")) { linkedProject = await importProject(obj); toast(`Opened the project “${linkedProject.name}” in this browser (Projects page)`); }
    } catch (e) { toast(`Could not open the project file (${e.message}): is Sieve running locally with python3 -m sieve serve?`, "err"); }
  }
  if (linked.length) {
    history.replaceState(null, "", location.pathname + location.search + "#/tools/fulltexts");    // a reload does not add them again
    if (s.project || linkedProject) s = fresh();   // a project's list already wrote its texts into the project
    if (q.get("project") && !linkedProject) toast(`Project “${q.get("project")}” is not in this browser: open its project file first (Projects page → Import project file). The papers are loaded as a list of their own.`, "err");
  }
  const host = h("div");
  m.append(h("p", { class: "lead" }, "Get the full texts that no program may download for you: the extension opens each paper in this browser, ",
    "you log in or pass a check when a site asks, and the extension takes the PDF as soon as the article is shown. ",
    "You get the PDFs, their texts and a manifest, ready for Sieve, Zotero, EndNote, NVivo or any other tool."), host);
  const save = () => tools.save(s);
  // A PDF dragged onto a paper's row (from Downloads or the browser's download bubble) is kept for that paper.
  const rowOf = e => { const tr = e.target.closest?.("tr"); return tr?.querySelector("[data-ftkey]") ? tr : null; };
  host.addEventListener("dragover", e => { const tr = rowOf(e); if (!tr) return; e.preventDefault(); host.querySelectorAll("tr.ft-drop").forEach(x => x !== tr && x.classList.remove("ft-drop")); tr.classList.add("ft-drop"); });
  host.addEventListener("dragleave", e => { const tr = rowOf(e); if (tr && !tr.contains(e.relatedTarget)) tr.classList.remove("ft-drop"); });
  host.addEventListener("drop", e => {
    const tr = rowOf(e); if (!tr) return;
    e.preventDefault(); tr.classList.remove("ft-drop");
    const f = [...(e.dataTransfer?.files || [])].find(x => /\.pdf$/i.test(x.name) || x.type === "application/pdf");
    if (!f) return toast("Drop a PDF file here", "warn");
    const r = s.records.find(x => keyOf(x) === tr.querySelector("[data-ftkey]").dataset.ftkey);
    if (r) addByHand(r, f).catch(err => toast(err.message, "err"));
  });
  let running = false, stopped = false, live = { phase: "" }, current = null, offProgress = null, timer = null;
  let seen = null, lastWatch = "", lastScrolled = "";
  let sortBy = sessionStorage.getItem("ft-sort") || "journal";
  const STATUS_ORDER = { working: 0, "to do": 1, "not found": 2, skipped: 3, scanned: 4, got: 5 };
  const journalKey = r => ((r.journal || "").trim() || `~${publisherOf(r.doi) || "~"}`).toLowerCase();
  const SORT_FNS = {
    journal: (a, b) => journalKey(a).localeCompare(journalKey(b)) || String(a.title).localeCompare(String(b.title)),
    status: (a, b) => (STATUS_ORDER[s.results[keyOf(a)]?.status || "to do"] ?? 1) - (STATUS_ORDER[s.results[keyOf(b)]?.status || "to do"] ?? 1) || journalKey(a).localeCompare(journalKey(b)),
    title: (a, b) => String(a.title).localeCompare(String(b.title)),
    year: (a, b) => String(b.year || "").localeCompare(String(a.year || "")) || journalKey(a).localeCompare(journalKey(b)),
    added: () => 0,
  };
  const sorted = list => [...list].sort(SORT_FNS[sortBy] || SORT_FNS.journal);                 // seen: a paper the person opened in a tab of their own

  // ---- the person's own tabs: the extension watches for the papers still to get and sends their PDFs here
  const todoWithDoi = () => s.records.filter(r => r.doi && !["got", "scanned"].includes(s.results[keyOf(r)]?.status));
  function syncWatch() {
    if (!extensionVersion()) return;
    const items = todoWithDoi().map(r => ({ key: keyOf(r), doi: r.doi, title: r.title }));
    const sig = JSON.stringify([items.map(x => x.key), s.savePdfs]);
    if (sig === lastWatch) return;
    lastWatch = sig; extensionWatch(items, s.savePdfs);
  }
  const offWatch = onExtensionWatch(async m => {
    if (m.status === "pdf-unknown") {              // a PDF tab without a DOI in its address: which paper is it?
      const todo = todoWithDoi().concat(s.records.filter(r => !r.doi && !["got", "scanned"].includes(s.results[keyOf(r)]?.status)));
      let text = "";
      try { text = (await pdfToText(base64ToBuffer(m.base64))).text; } catch { return; }
      const hit = matchPdf("", text.slice(0, 8000), todo.map(r => ({ ...r, rid: keyOf(r) })));
      const r = hit.rid && s.records.find(x => keyOf(x) === hit.rid);
      if (!r) return;
      const kept = await keepPdf(r, base64ToBuffer(m.base64), { source: "tab", url: m.url });
      if (!kept.ok) return;
      seen = { r, site: m.site, status: "got" }; await save(); draw();
      toast(`✓ PDF in your tab recognised (${hit.why}) and kept: ${r.title.slice(0, 70)}`, "ok"); flashTitle();
      return;
    }
    const r = s.records.find(x => keyOf(x) === m.key);
    if (!r) return;
    if (m.status === "got") {
      seen = { r, site: m.site, status: "taking" }; draw();
      const kept = await keepPdf(r, base64ToBuffer(m.base64), { source: "tab", url: m.url, saved: m.saved || "" });
      if (!kept.ok) { s.results[keyOf(r)] = { status: "not found", error: kept.error, at: new Date().toISOString() }; seen = { r, site: m.site, status: "wrong" }; lastWatch = ""; }
      else seen = { r, site: m.site, status: "got" };
      await save(); draw();
      toast(kept.ok ? `✓ PDF taken from your tab (${m.site}): ${r.title.slice(0, 70)}` : kept.error, kept.ok ? "ok" : "err");
      if (kept.ok) flashTitle();
    } else { seen = { r, site: m.site, status: m.status, needs: m.needs, file: m.file || "" }; draw(); }
  });
  const offHello = onExtensionHello(() => { lastWatch = ""; draw(); });   // installed after this page loaded
  const leave = () => { if (location.hash.split("?")[0] !== "#/tools/fulltexts") { extensionWatch([]); offWatch(); offHello(); removeEventListener("hashchange", leave); } };
  addEventListener("hashchange", leave);
  function flashTitle() {                          // a sign in the tab bar while the person is in another tab
    const t = document.title; if (/^✓ /.test(t)) return;
    document.title = `✓ ${t}`; setTimeout(() => { document.title = t; }, 8000);
  }

  // ---- one paper: ask the extension (attended), read and check the PDF, keep it
  async function getOne(r) {
    const k = keyOf(r);
    current = r; s.results[k] = { ...(s.results[k] || {}), status: "working", error: "" }; draw();
    const res = await extensionPaper({ doi: r.doi, url: r.doi ? "" : r.url, title: r.title, email: getSettings().email || "", attended: true, save: s.savePdfs }, { total: 1, last: true });
    current = null;
    if (!res?.ok && ["got", "scanned"].includes(s.results[k]?.status)) { await save(); return { ok: true, source: s.results[k].source }; }   // added by hand meanwhile
    if (!res?.ok) { s.results[k] = { status: /skipped/.test(res?.error || "") ? "skipped" : "not found", error: res?.error || "no answer from the extension", at: new Date().toISOString() }; await save(); return res; }
    const kept = await keepPdf(r, base64ToBuffer(res.base64), { source: res.source, url: res.url, saved: res.saved || "", version: res.version || "" });
    if (!kept.ok) s.results[k] = { status: "not found", error: kept.error, at: new Date().toISOString() };
    await save();
    return res;
  }

  async function keepPdf(r, buf, { source, url = "", saved = "", version = "" }) {
    const k = keyOf(r);
    let text = "", pages = 0;
    const bytes = new Uint8Array(buf.slice(0));      // pdf.js takes the buffer it reads: keep a copy of the PDF first
    try { ({ text, pages } = await pdfToText(buf)); } catch (e) { return { ok: false, error: `unreadable PDF (${e.message})` }; }
    const m = matchPdf("", text.slice(0, 8000), [{ ...r, rid: k }]);
    const realTitle = r.title && r.title !== r.doi && !/^PMID /.test(r.title);
    // Without access some publishers (Annals/ACP and others) hand out a first-page preview: short, often no text layer.
    if (!m.rid && realTitle && (pages <= 2 || text.length < MIN_CHARS)) return { ok: false, error: `only a preview or first page came, not the article: no access from here${url ? ` (${url})` : ""}` };
    if (!m.rid && realTitle) return { ok: false, error: `the PDF does not seem to be this paper (${m.why})${url ? `: ${url}` : ""}` };
    await putText(STORE, `pdf:${k}`, bytes);
    await putText(STORE, k, text);
    s.results[k] = { status: text.length >= MIN_CHARS ? "got" : "scanned", source, version, url, saved, pages, chars: text.length, checked: m.rid ? m.why : "not checked (no title known)", at: new Date().toISOString() };
    if (s.project && r.rid) {                        // straight into the project's step 5
      await putText(s.project.id, r.rid, text);
      await setFulltext(s.project.id, r.rid, { method: source === "hand" ? "pdf-local" : `extension-${source}${version === "submittedVersion" ? " (preprint)" : ""}`, source_url: url, ...(version === "submittedVersion" ? { preprint: true } : {}), chars: text.length, failed: text.length < 200 });
    }
    return { ok: true };
  }

  async function runAll() {
    if (running) return;
    const todo = sorted(s.records).filter(r => !["got", "scanned"].includes(s.results[keyOf(r)]?.status));
    if (!todo.length) return toast("Every paper has a full text");
    running = true; stopped = false; draw();
    for (const r of todo) { if (stopped) break; await getOne(r); draw(); }
    running = false; draw();
    const got = s.records.filter(r => s.results[keyOf(r)]?.status === "got").length;
    toast(`${got} of ${s.records.length} full texts`);
  }

  async function addByHand(r, dropped = null) {
    const f = dropped || await pickFile(".pdf");
    if (!f) return;
    const buf = await f.arrayBuffer();
    if (!isPdf(buf)) return toast("Not a PDF: the browser saved a web page; use the PDF button on the article page", "err");
    const kept = await keepPdf(r, buf, { source: "hand", url: f.name });
    if (!kept.ok) return toast(kept.error, "err");
    await save(); draw(); toast("PDF kept for this paper");
    if (current && keyOf(current) === keyOf(r)) extensionSkip();     // the extension was still at it: this paper is done
  }

  // ---- add papers
  async function addPasted(text) {
    const lines = text.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
    const add = [], pmids = [];
    for (const x of lines) {
      const d = normDoi(x);
      if (/^10\./.test(d)) add.push({ doi: d, title: d });
      else if (/^https?:\/\//i.test(x)) add.push({ url: x, title: x });
      else if (/^\D{0,6}\d{5,9}$/.test(x)) pmids.push(x.match(/\d{5,9}/)[0]);
    }
    if (pmids.length) {                              // PMIDs: DOI and title from PubMed
      const sum = await pmSummaries(pmids).catch(() => ({}));
      for (const p of pmids) { const d = sum[p]; add.push(d ? { pmid: p, doi: normDoi(d.doi || ""), title: d.title || `PMID ${p}`, year: d.year, journal: d.journal } : { pmid: p, title: `PMID ${p}`, url: `https://pubmed.ncbi.nlm.nih.gov/${p}/` }); }
    }
    for (const r of add.filter(r => r.doi && r.title === r.doi).slice(0, 50)) {     // DOIs: the title, to check each PDF
      const c = await crossref(r.doi).catch(() => null);
      if (c) Object.assign(r, { title: (c.title || [r.doi])[0], year: String(c.issued?.["date-parts"]?.[0]?.[0] || ""), journal: (c["container-title"] || [""])[0] });
    }
    merge(add, { name: "pasted", n: add.length });
  }
  const listLink = () => `${location.origin}${location.pathname}#/tools/fulltexts?ids=${encodeURIComponent(s.records.map(r => r.doi || r.pmid || r.url).join(","))}`;
  function merge(recs, file) {
    const have = new Set(s.records.map(keyOf));
    const neu = recs.map(r => ({ rid: r.rid, doi: normDoi(r.doi || ""), pmid: r.pmid || "", url: r.url || r.link || "", title: r.title || r.doi || r.url, year: r.year || "", journal: r.journal || "", authors: r.authors || "" }))
      .filter(r => (r.doi || r.url || r.pmid) && !have.has(keyOf(r)));
    s.records.push(...neu); s.files.push(file); save(); draw();
    toast(`${neu.length} papers added${recs.length > neu.length ? ` (${recs.length - neu.length} without a DOI or link, or already in the list)` : ""}`);
  }

  // ---- downloads
  async function bundle(withPdfs) {
    const files = [], rows = manifest();
    for (const row of rows) {
      const k = row.key;
      if (!["got", "scanned"].includes(row.status)) continue;
      files.push({ name: row.text_file, data: await getText(STORE, k) });
      if (withPdfs) { const pdf = await getText(STORE, `pdf:${k}`); if (pdf && pdf.length) files.push({ name: row.pdf_file, data: pdf }); else row.pdf_file = ""; }
    }
    files.unshift({ name: "manifest.csv", data: toCsv(rows.map(({ key, ...x }) => withPdfs ? x : { ...x, pdf_file: "" })) }, { name: "README.txt", data: readme(withPdfs) });
    download(`full-texts-${today()}.zip`, zip(files), "application/zip");
  }
  const manifest = () => s.records.map(r => {
    const x = s.results[keyOf(r)] || {}, has = ["got", "scanned"].includes(x.status), name = pdfName(r);
    return { key: keyOf(r), record_id: r.rid || "", doi: r.doi, pmid: r.pmid, title: r.title, year: r.year, status: x.status || "to do", source: SOURCE[x.source] || x.source || "", version: { submittedVersion: "preprint", acceptedVersion: "accepted manuscript", publishedVersion: "published" }[x.version] || "", source_url: x.url || "",
      checked: x.checked || "", pages: x.pages || "", characters: x.chars || "", pdf_file: has ? `pdfs/${name}.pdf` : "", text_file: has ? `texts/${name}.txt` : "", obtained_at: x.at || "", note: x.error || "" };
  });
  const readme = withPdfs => `Full texts collected with Sieve (tool 5), ${today()}.
manifest.csv: one row per paper (DOI, PMID, status, where the PDF came from, pages, characters, file names).
texts/: the text of each PDF (UTF-8), named after the DOI.${withPdfs ? "\npdfs/: the PDFs, named after the DOI." : ""}
In Sieve: step 5 Full text -> Add a folder (PDFs). Zotero / EndNote: import the PDFs and use "retrieve metadata" / match by DOI.
PDFs are often copyrighted: share them only within your review team.\n`;

  // ---- drawing
  function draw() {
    clear(host);
    tools.setProject?.(s.project ? { ...s.project, step: "fulltext" } : null,
      s.project ? "every PDF you get here goes straight into its step 5" : "this list is not part of a project; the PDFs stay in this tool (and Downloads, if chosen)");
    const recs = s.records, R = r => s.results[keyOf(r)] || {};
    const n = st => recs.filter(r => (R(r).status || "to do") === st).length;

    // step 1
    const pasted = h("textarea", { rows: 4, placeholder: "10.1093/cid/ciaa242\n32167524\nhttps://doi.org/10.1001/jama.2020.4326" });
    host.append(step(1, s.project ? `Papers from your project “${s.project.name}”` : "Add the papers",
      s.project
        ? help(`${fmt(recs.length)} paper${recs.length === 1 ? "" : "s"} of your project without a full text yet. What you get here goes straight into the project (step 5). `, h("a", { href: `#/p/${s.project.id}/fulltext` }, "Back to step 5"))
        : [howTo("Add a RIS or CSV file (EndNote, Zotero, Rayyan, ASReview, Sieve's worklist), or paste DOIs, PMIDs or links, one per line.",
            "Papers with a DOI work best: the extension finds the article, and Sieve checks that each PDF is that paper."),
          dropZone("Add papers (RIS / CSV)", async files => { try { const r = await readRecordFiles(files); merge(r.records, ...r.files); } catch (e) { toast(e.message, "err"); } }),
          row(pasted, btn("Add", () => addPasted(pasted.value).catch(e => toast(e.message, "err")), "sm"))],
      recs.length ? row(h("span", { class: "muted small" }, `${fmt(recs.length)} paper${recs.length === 1 ? "" : "s"}`),
        s.project ? null : btn("Copy a link to this list", () => navigator.clipboard.writeText(listLink()).then(() => toast("Link copied: it opens this page with these papers, in any browser with Sieve"), () => toast(listLink())), "sm secondary"),
        startOver({ ...tools, reset: async () => { await tools.reset(); await deleteProject(STORE); } }, () => { s = fresh(); draw(); })) : null));

    // step 2
    const ext = extensionVersion();
    const checks = h("div", { class: "ft-checks" });
    host.append(step(2, "Check the browser extension", checks));
    const line = (ok, what, fix) => h("div", { class: "ft-check" }, badge(ok ? "✓" : "!", ok ? "ok" : "warn"), h("span", {}, what), fix ? h("span", { class: "muted small" }, fix) : null);
    if (!ext) checks.append(line(false, "The Sieve browser extension is not installed in this browser.",
      h("span", {}, " Install it (Chrome, Edge, Firefox): ", h("a", { href: "#/extension" }, "how"), ", then reload this page.")));
    else extensionStatus().then(st => {
      checks.append(extensionOutdated() ? line(false, `Extension ${ext} is out of date.`, " Open chrome://extensions, click reload ↻ on “Sieve full texts”, then reload this page; papers you open yourself are picked up from version 0.2.0.") : line(true, `Extension ${ext} installed.`),
        line(!!st?.access, st?.access ? "It may open article pages." : "It may not open article pages yet.", st?.access ? "" : " Click the Sieve icon in the toolbar and Allow."),
        h("div", { class: "ft-check ft-network" }, badge("i", "info"), h("span", {}, h("strong", {}, "Be on the university network, or connect to the university VPN, before you start. "),
          "Publishers recognise your university's subscriptions by the network you are on; at home without the VPN you mostly get open-access papers only.")),
        h("div", { class: "ft-check" }, accessCheck()),
        line(!!st?.configured?.library, st?.configured?.library ? "Your library's access link is set: subscriptions go through your library." : "No library access link.",
          st?.configured?.library ? "" : " Off campus without the VPN: set it in the extension's settings (Sieve icon → Settings)."),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: s.savePdfs, onchange: e => { s.savePdfs = e.target.checked; save(); } }),
          " Also save each PDF in Downloads/sieve-pdfs (named after the DOI), for Zotero, EndNote or a shared folder"));
    }).catch(() => {});

    // step 3: together
    const got = n("got") + n("scanned"), left = recs.length - got;
    const coach = h("div", { class: "ft-coach", "aria-live": "polite" });
    const add = (...parts) => coach.append(...parts.filter(x => x !== null && x !== undefined && x !== false));   // append() would print "null"
    // where to go once the papers are in: back to the project (step 5), or on to full-text screening
    const whatNext = () => s.project
      ? row(btn(`Back to “${s.project.name}”: step 5 →`, () => { location.hash = `#/p/${s.project.id}/fulltext`; }, "primary"),
          !left ? btn("Next: full-text screening (step 6) →", () => { location.hash = `#/p/${s.project.id}/screening`; }) : null)
      : null;
    const drawCoach = () => {
      clear(coach);
      if (!running && !current) {
        coach.className = "ft-coach";
        if (!recs.length) { add(h("b", {}, "No papers yet"), h("p", {}, "Add them in step 1.")); return; }
        if (seen) {                                // a paper the person opened in a tab of their own
          const t = `“${seen.r.title.slice(0, 90)}”`;
          const say = { got: ["✓ Taken from your tab", `${t} from ${seen.site}: the PDF is kept${s.project ? " in your project" : ""}.`],
            taking: ["Taking the PDF from your tab…", `${t} from ${seen.site}.`],
            wrong: ["That PDF is not this paper", `${t}: the PDF in your tab on ${seen.site} has another title or DOI. Open the paper's own PDF.`],
            "your-turn": [`✋ Your turn on ${seen.site}`, `${t}: ${seen.needs === "login" ? "log in" : "confirm you are human"} in that tab; the PDF is taken as soon as the article shows.`],
            "pdf-blocked": [`✋ The PDF is open on ${seen.site}, but the site does not let the extension take it`, `${t}: save it with the viewer's download button: the extension takes it from the download (or drag the file onto its row).`],
            "open-pdf": [`✋ Your turn on ${seen.site}`, `${t}: click the PDF button on that page; the extension takes the PDF as soon as it shows.`],
            downloaded: [`✋ The PDF is in your Downloads: ${seen.file}`, `${t}: the extension could not read the download. Drag the file onto this paper's row below (or use Add PDF there).`],
            "no-pdf": [`Seen on ${seen.site}, no PDF yet`, `${t}: the page shows no PDF link. Log in (your library's link) or click the PDF button on the page; the extension takes it from there.`] }[seen.status];
          coach.className = `ft-coach${["your-turn", "no-pdf", "open-pdf", "pdf-blocked", "downloaded"].includes(seen.status) ? " turn" : ""}`;
          add(h("b", {}, say[0]), h("p", {}, say[1]));
          if (seen.status === "got" || seen.status === "wrong") add(h("p", { class: "muted small" }, left ? `${left} to go: open the next one (Open ↗ in its row, or “Open the next paper” in the extension's menu), or click Start.` : "Every paper has a full text."), left ? null : whatNext());
          return;
        }
        const tried = n("not found") + n("skipped") + n("wrong");
        if (!left) { add(h("b", {}, "Done: every paper has a full text"), h("p", {}, s.project ? `The texts are in your project “${s.project.name}”.` : "Take them away in step 4 below."), whatNext()); return; }
        if (tried) {                               // a run has ended, and some papers are still missing
          add(h("b", {}, `${got} of ${recs.length} have a full text; ${left} not yet`),
            h("p", {}, "For the ones not yet, any of these (in any order):"),
            h("ol", { class: "ft-next" },
              h("li", {}, h("b", {}, "Open them yourself: "), "Open ↗ in a paper's row, or ", h("b", {}, "Open the next paper"), " in the extension's menu (the Sieve icon in the toolbar). Log in or click the PDF button there: the extension takes the PDF and it shows up here."),
              h("li", {}, h("b", {}, "Try again: "), `Start with the ${left} left, after connecting to the university network or VPN.`),
              h("li", {}, h("b", {}, "Zotero: "), "Not obtained · RIS in step 4 → import in Zotero → Find Full Text; then add Zotero's storage folder in your project's step 5."),
              h("li", {}, h("b", {}, "Go on without them: "), s.project ? "what you have is already in your project." : "take what you have away in step 4.")),
            whatNext());
          return;
        }
        add(h("b", {}, `Ready: ${left} paper${left === 1 ? "" : "s"} to get`),
          h("p", {}, "Click Start. The extension opens each paper in a tab of this browser. When a site asks you to log in or to confirm you are human, this page tells you; you do it in that tab, and the extension takes the PDF by itself and comes back here."),
          ext ? h("p", { class: "muted small" }, "Or open the papers yourself (Open ↗ in a row, or “Open the next paper” in the extension's menu): the extension recognises each one and takes the PDF; it shows up here.") : null);
        return;
      }
      const c = coachText(live, current);
      coach.className = `ft-coach${c.turn ? " turn" : ""}`;
      const waited = live.waitSince ? Math.round((Date.now() - live.waitSince) / 1000) : 0;
      const mmss = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
      add(h("div", { class: "muted small" }, current ? `${c.turn ? "" : ""}${current.title.slice(0, 110)}` : ""),
        h("b", {}, c.turn ? `✋ ${c.head}` : c.body || "Working…"),
        c.turn ? h("p", {}, c.body) : null,
        c.turn ? h("div", { class: "muted small" }, `Waiting ${mmss(waited)} of ${mmss(live.waitLimit || 900)}; after that this paper is skipped.`) : null,
        live.downloaded ? h("p", {}, badge("Downloads", "info"), " ", h("strong", {}, live.downloaded), " is in your Downloads folder, but the extension could not read it: drag it onto this paper's row (or use Add PDF there).") : null,
        row(c.turn ? btn("Show me the tab", () => extensionFocus(), "primary") : null,
          c.turn ? btn(live.waitFor === "pdf" ? "I have the PDF open: take it" : "I'm done: go on", () => extensionContinue(), "sm") : null,
          running ? btn("Stop after this paper", () => { stopped = true; toast("Stopping after this paper"); }, "ghost sm") : null,
          btn("Stop now", () => { stopped = true; extensionStop(); }, "ghost sm danger")));
    };
    drawCoach();
    offProgress?.(); offProgress = onExtensionProgress(st => { live = st; drawCoach(); fillCur(); });
    clearInterval(timer); timer = setInterval(() => { if (live.phase === "waiting for you") drawCoach(); if (!document.body.contains(coach)) { clearInterval(timer); offProgress?.(); } }, 1000);

    let curCell = null;                            // the status of the paper the extension works on, kept live
    const fillCur = () => { if (!curCell) return; clear(curCell); const turn = live.phase === "waiting for you";
      curCell.append(badge(`${turn ? "✋" : "▶"} ${rowPhase(live)}`, turn ? "warn" : "info"), live.site ? h("span", { class: "muted small" }, ` ${live.site}`) : null);
      curCell.closest("tr")?.classList.toggle("turn", turn); };
    const status = r => {
      const x = R(r), st = x.status || "to do";
      if (current && keyOf(current) === keyOf(r)) { curCell = h("span", { class: "ft-now" }); fillCur(); return curCell; }
      if (seen && seen.r === r && ["your-turn", "no-pdf", "open-pdf", "pdf-blocked", "taking", "downloaded"].includes(seen.status)) return h("span", {}, badge(seen.status === "taking" ? "▶ taking the PDF…" : "✋ open in your tab", seen.status === "taking" ? "info" : "warn"), h("span", { class: "ft-reason" }, seen.site || ""));
      if (st === "got" && x.version === "submittedVersion") return h("span", { title: x.url || "" }, badge("✓ preprint", "warn"), h("span", { class: "ft-reason" }, "not the published version: check it against the journal article"));
      if (st === "got") return badge(`✓ ${SOURCE[x.source] || x.source}`, "ok");
      if (st === "scanned") return h("span", {}, badge("PDF without text", "warn"), h("span", { class: "ft-reason" }, "scanned: needs OCR"));
      if (st === "skipped" || st === "not found") return h("span", { title: x.error || "" }, badge(st === "skipped" ? "skipped" : "not found", st === "skipped" ? "warn" : "err"),
        h("span", { class: "ft-reason" }, plainReason(x.error || st)));
      return badge("to do");
    };
    const link = r => r.doi ? `https://doi.org/${r.doi}` : r.url;
    const actions = r => {
      const st = R(r).status, has = ["got", "scanned"].includes(st), now = current && keyOf(current) === keyOf(r);
      const open = link(r) ? h("a", { class: "btn ghost sm", href: link(r), target: "_blank", rel: "noopener", title: "Open the article in a new tab" }, "Open ↗") : h("span");
      if (now) return h("span", { class: "ft-actions" }, btn("Skip", () => extensionSkip(), "sm"), open, h("span"));   // the paper it works on now
      return h("span", { class: "ft-actions" },
        !has && ext ? btn(st ? "Try again" : "Get", async () => { if (running) return toast("Wait until the current paper is done", "warn"); running = true; await getOne(r); running = false; draw(); }, "sm") : h("span"),
        open,
        st !== "got" ? btn("Add PDF", () => addByHand(r), "ghost sm") : h("span"));
    };
    host.append(step(3, "Get the full texts, together",
      h("div", { class: "stats" }, stat(`${got}/${recs.length}`, "with full text"), stat(n("not found") + n("skipped"), "not yet"), stat(left, "to do")),
      coach,
      recs.length && left && ext ? row(btn(running ? "Working…" : got ? `Start with the ${left} left` : "Start", () => runAll(), "primary"), h("span", { class: "muted small" }, "one paper at a time; you can keep working in other tabs until it is your turn")) : null,
      recs.length ? row(h("label", { class: "field small" }, h("span", {}, "Sort by"),
          select(sortBy, SORTS.map(([k, l]) => [k, l]), v => { sortBy = v; sessionStorage.setItem("ft-sort", v); draw(); }, { "aria-label": "Sort by" })),
        h("span", { class: "muted small" }, "Papers of one journal (and publisher) usually need the same access: one login serves them all, and Start goes in this order. Drag a PDF onto a paper's row to add it.")) : null,
      recs.length ? h("div", { class: "ft-table" }, table([
        { label: "Paper", cls: "title", render: r => { const pub = publisherOf(r.doi);
          return h("span", { "data-ftkey": keyOf(r), class: "ft-paper" }, h("span", { class: "ft-title" }, r.title),
            h("span", { class: "ft-pills" }, r.journal ? h("span", { class: "pill journal", title: r.journal }, r.journal) : h("span", { class: "pill" }, "journal unknown"),
              pub ? h("span", { class: `pill ${OPEN_PUBLISHERS.has(pub) ? "open" : "pub"}`, title: OPEN_PUBLISHERS.has(pub) ? "Publisher (open access)" : "Publisher" }, pub) : null,
              h("span", { class: "ft-meta" }, [r.year, r.doi || r.pmid].filter(Boolean).join(" · ")))); } },
        { label: "Status", render: status },
        { label: "", render: actions },
      ], sorted(recs), { limit: 1000, rowClass: r => current && keyOf(current) === keyOf(r) ? "ft-current" : seen && seen.r === r && seen.status !== "got" ? "ft-seen" : "" })) : null));
    const seenRow = !current && host.querySelector("tr.ft-seen");
    if (seenRow && keyOf(seen.r) !== lastScrolled) { lastScrolled = keyOf(seen.r); seenRow.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    const cur = host.querySelector("tr.ft-current");
    if (cur) { fillCur(); if (keyOf(current) !== lastScrolled) { lastScrolled = keyOf(current); cur.scrollIntoView({ block: "nearest", behavior: "smooth" }); } }

    // step 4
    if (!got) return;
    const missing = recs.filter(r => !["got", "scanned"].includes(R(r).status));
    host.append(step(4, "Take the results away",
      row(btn(`Everything (zip): ${got} PDF${got === 1 ? "" : "s"}, texts, manifest`, () => bundle(true), "primary"), btn("Texts and manifest (zip)", () => bundle(false)),
        btn("Manifest (CSV)", () => download(`full-texts-manifest-${today()}.csv`, toCsv(manifest().map(({ key, ...x }) => x)), "text/csv"), "ghost"),
        missing.length ? btn(`Not obtained (${missing.length}) · RIS`, () => download(`full-texts-missing-${today()}.ris`, risFile(missing, [])), "ghost") : null),
      help("The zip has a folder of PDFs and one of texts, both named after the DOI, and manifest.csv with where each came from. ",
        s.savePdfs ? "The PDFs are also in Downloads/sieve-pdfs. " : "",
        s.project ? "The texts are already in your project (step 5). " : "In a Sieve project: step 5 → Add a folder. ",
        "The papers not obtained (RIS) can go to your library's interlibrary loan or to the authors.")));
  }
  const drawOnly = draw;
  draw = () => { drawOnly(); syncWatch(); };
  draw();
  if (linkedProject) {                             // match each id to the project's record (DOI or PMID)
    const norm = x => /^\d+$/.test(x) ? x : normDoi(x).toLowerCase(), want = new Set(linked.map(norm).filter(Boolean));
    const recs = linkedProject.records.filter(r => (r.doi && want.has(norm(r.doi))) || (r.pmid && want.has(String(r.pmid))));
    s.project = { id: linkedProject.id, name: linkedProject.name };
    merge(recs.map(r => ({ ...r, url: r.url || r.link || "" })), { name: linkedProject.name, n: recs.length });
    const found = new Set(recs.flatMap(r => [r.doi && norm(r.doi), r.pmid && String(r.pmid)]).filter(Boolean));
    const rest = linked.filter(x => !found.has(norm(x)));
    if (rest.length) toast(`${rest.length} of the linked papers are not in “${linkedProject.name}”: ${rest.slice(0, 3).join(", ")}${rest.length > 3 ? "…" : ""}`, "err");
  } else if (linked.length) addPasted(linked.join("\n")).catch(e => toast(e.message, "err"));
}

const stat = (b, l) => h("div", { class: "stat" }, h("b", {}, b), h("span", {}, l));
