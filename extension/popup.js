const B = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
const C = { normDoi: raw => { const s = String(raw || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, ""); const m = s.match(/10\.\d{4,9}\/\S+/); return m ? m[0].replace(/[.,;)]+$/, "") : ""; } };
const el = (tag, attrs = {}, ...kids) => { const e = Object.assign(document.createElement(tag), attrs); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
const dois = () => [...new Set($("dois").value.split(/[\s,;]+/).map(C.normDoi).filter(Boolean))];

// Why a paper was not found, in plain words (the log keeps the technical reason).
function plain(err = "") {
  const e = String(err);
  if (/stopped at a login or check|asks for a (login|check) again/.test(e)) return "waited for a login or check in the tab, which was not completed";
  if (/skipped by you/.test(e)) return "skipped by you";
  if (/no PDF link/.test(e)) return "the article page shows no PDF link (often: no access through your library)";
  if (/did not give a PDF/.test(e)) return "the PDF link gave a web page instead of a PDF (often: no access)";
  if (/open access: none known/.test(e)) return "no open-access copy known, and no other route is switched on in Settings";
  if (/tab was closed/.test(e)) return "the tab was closed";
  if (/may not open article pages/.test(e)) return "Sieve may not open article pages yet: click Allow above";
  if (/no DOI or link/.test(e)) return "no DOI or link";
  return e || "not found";
}
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

let last = null, next = null;
function show(st) {
  last = st;
  // the next paper the Sieve page still needs (only the status answer carries it; progress messages do not)
  if ("next" in st) next = st.next;
  $("nextBox").hidden = !next || !!st.running;
  if (next) { $("nextN").textContent = `${next.n} paper${next.n === 1 ? "" : "s"}`; $("nextTitle").textContent = `${next.item.title || next.item.doi} (${next.at} of ${next.n})`; }
  const box = $("state");
  box.className = "state";
  $("start").disabled = !!st.running; $("stop").disabled = !st.running;
  $("needs").hidden = !st.needs; $("needsText").textContent = st.needs || "";
  $("countdown").textContent = st.waitSince && st.waitLimit ? `Sieve waits ${mmss(st.waitSince + st.waitLimit * 1000 - Date.now())} more, then goes on to the next paper.` : "";
  const log = st.log || [];
  $("logBox").hidden = !log.length;
  $("log").replaceChildren(...log.slice(-30).map(t => el("li", { textContent: t })));
  $("result").replaceChildren();
  if (st.running) {
    box.classList.add("busy");
    box.replaceChildren(
      el("p", {}, el("b", { textContent: `Paper ${Math.min(st.done + 1, st.total)} of ${st.total}` }), ` · ${st.found || 0} PDF${st.found === 1 ? "" : "s"} so far`),
      el("div", { className: "bar" }, el("div", { className: "fill", style: `width:${Math.round(100 * st.done / Math.max(1, st.total))}%` })),
      st.current ? el("p", { className: "small", textContent: st.current.slice(0, 110) }) : null,
      st.phase ? el("p", { className: "muted small", textContent: `Now: ${st.phase}${st.site ? ` (${st.site})` : ""}` }) : null);
    return;
  }
  if (!st.total) { box.replaceChildren(el("p", { className: "muted", textContent: "Ready: paste DOIs below and press “Get the PDFs”." })); return; }
  // Finished (or stopped): the outcome, not just the count of papers handled.
  const found = st.found || 0, failed = st.failed || [];
  box.classList.add(found === st.total ? "ok" : found ? "part" : "bad");
  box.replaceChildren(
    el("p", {}, el("b", { textContent: st.stopped ? `Stopped by you after ${st.done} of ${st.total} papers.` : `Finished: ${found} of ${st.total} PDF${st.total === 1 ? "" : "s"} found.` })),
    found && st.savedTo ? el("p", { className: "small", textContent: `${st.stopped ? `${found} PDF${found === 1 ? "" : "s"} ` : "They are "}saved in Downloads/${st.savedTo}.` }) : null,
    !found ? el("p", { className: "small", textContent: "No PDF found. The reasons are listed below; check Settings (library link, email for open access)." }) : null);
  if (failed.length) {
    const list = failed.map(f => f.doi).filter(Boolean);
    $("result").append(el("div", { className: "note" },
      el("p", {}, el("b", { textContent: `${failed.length} not found:` })),
      el("ul", { className: "small fails" }, ...failed.slice(0, 20).map(f => el("li", {}, el("span", { textContent: f.title.slice(0, 90) }), el("br"), el("span", { className: "muted", textContent: plain(f.error) })))),
      failed.length > 20 ? el("p", { className: "muted small", textContent: `and ${failed.length - 20} more (Details below).` }) : null,
      list.length ? el("div", { className: "row" },
        el("button", { textContent: `Copy their ${list.length} DOIs`, onclick: async e => { await navigator.clipboard.writeText(list.join("\n")); e.target.textContent = "Copied ✓"; } }),
        el("button", { textContent: "Try these again", onclick: () => { $("dois").value = list.join("\n"); countDois(); } })) : null));
  }
}
function countDois() { const n = dois().length; $("doiCount").textContent = $("dois").value.trim() ? (n ? `${n} DOI${n === 1 ? "" : "s"} found` : "No DOI found in this text (a DOI starts with 10.)") : ""; }

async function refresh() {
  const st = await B.runtime.sendMessage({ type: "status" });
  $("access").hidden = st.access; show(st);
  const s = (await B.storage.local.get("settings")).settings || {};
  $("folder").textContent = s.folder || "sieve-pdfs";
  const c = st.configured || {};
  $("routes").textContent = `Routes: open access ${c.openAccess ? "✓" : "✗ (needs your email in Settings)"} · library ${c.library ? "✓" : "✗ (no link set)"} · publisher pages ${c.publisher ? "✓" : "✗"}`;
}
$("dois").addEventListener("input", countDois);
$("allow").onclick = async () => { await B.permissions.request({ origins: ["<all_urls>"] }); refresh(); };
$("start").onclick = async () => {
  const list = dois();
  if (!list.length) { $("doiCount").textContent = "Paste at least one DOI first (a DOI starts with 10.)."; $("dois").focus(); return; }
  const st = await B.runtime.sendMessage({ type: "status" });
  if (!st.access) { $("access").hidden = false; return; }
  $("start").disabled = true;
  await B.runtime.sendMessage({ type: "list", jobs: list.map(doi => ({ doi, title: doi })), save: true });
  refresh();
};
$("stop").onclick = () => B.runtime.sendMessage({ type: "stop" });
$("continue").onclick = () => B.runtime.sendMessage({ type: "continue" });
$("skip").onclick = () => B.runtime.sendMessage({ type: "skip" });
$("openNext").onclick = async () => { const r = await B.runtime.sendMessage({ type: "open-next" }); if (!r?.ok) refresh(); };
$("settings").onclick = e => { e.preventDefault(); B.runtime.openOptionsPage(); };
B.runtime.onMessage.addListener(m => { if (m && m.kind === "sieve-progress") show(m); });
setInterval(() => { if (last?.waitSince) show(last); }, 1000);   // the countdown while Sieve waits for you
refresh();
{ const m = B.runtime.getManifest(); $("version").textContent = m.version_name || m.version; }
