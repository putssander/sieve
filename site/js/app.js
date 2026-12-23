// App shell: hash router, step sidebar, project load/save.

import { h, clear, toast } from "./util.js";
import { loadProject, saveProject, listProjects } from "./store.js";
import * as home from "./views/home.js";
import * as settings from "./views/settings.js";
import * as protocol from "./views/protocol.js";
import * as search from "./views/search.js";
import * as records from "./views/records.js";
import * as verify from "./views/verify.js";
import * as fulltext from "./views/fulltext.js";
import * as screening from "./views/screening.js";
import { pmQuery } from "./query.js";
import { robDone } from "./views/rob.js";
import { reportFindings } from "./views/report.js";
import * as extraction from "./views/extraction.js";
import * as report from "./views/report.js";
import * as scan from "./views/scan.js";
import { pageHelpButton } from "./views/pagehelp.js";
import { getVersion, versionText } from "./version.js";
import * as guide from "./views/guide.js";
import * as methods from "./views/methods.js";
import * as tools from "./views/tools.js";
import * as formats from "./views/formats.js";
import * as compare from "./views/compare.js";
import * as testsView from "./views/tests.js";
import * as extInstall from "./views/extension-install.js";
import { stageIcon } from "./icons.js";
import { stepDef } from "./workflow.js";
import { setRoute } from "./disclosure.js";
import { sieveLogo } from "./brand.js";
import { blindCopyBanner } from "./views/team.js";
import { projectBar } from "./ui.js";
import { extensionVersion, extensionName, extensionOutdated, extensionUpdate, onExtensionHello, EXTENSION_NEEDS } from "./extension.js";

// The quick scan sits beside the eight steps and writes into the same project fields.
export const SCAN = { id: "scan", n: 0, label: "Quick scan", sub: "question → cited answer", view: scan };

export const STEPS = [
  { id: "protocol", n: 1, label: "Protocol", sub: "question, purpose, criteria", view: protocol },
  { id: "search", n: 2, label: "Search", sub: "build & tune the string", view: search },
  { id: "records", n: 3, label: "Records", sub: "import & deduplicate", view: records },
  { id: "verify", n: 4, label: "Verify", sub: "DOI, title, year checks", view: verify },
  { id: "fulltext", n: 5, label: "Full text", sub: "open access, PDFs", view: fulltext },
  { id: "screening", n: 6, label: "Screening", sub: "criteria, models, humans", view: screening },
  { id: "extraction", n: 7, label: "Extraction", sub: "form, evidence, tables", view: extraction },
  { id: "report", n: 8, label: "Report", sub: "PRISMA, export", view: report },
];

// What "done" means per step, as a checklist: shown in the task box of the step (yellow ring → green ✓ per item) and
// summed up in the menu (green ✓ all done, yellow ✓ some, yellow ring none). "Done" only when the step's work is
// complete for every record it applies to, so a green mark can be trusted.
function checks(p, id) {
  const n = o => Object.keys(o || {}).length;
  const kept = p.records.filter(r => !r.duplicate_of), pr = p.protocol, S = p.search;
  const ok = (label, done) => ({ label, done: !!done, some: !!done });
  const frac = (label, got, all) => ({ label: all ? `${label}: ${got} of ${all}` : label, done: all > 0 && got >= all, some: got > 0, count: all ? `${got}/${all}` : "" });
  const decided = (layer, r) => !!p.screening[layer]?.[r.rid]?.decision;
  switch (id) {
    case "protocol": return [ok("Question written", pr.question?.trim()), ok("Review type chosen", pr.review_type && (pr.type_chosen || pr.purpose)),
      ok("Question broken into parts", pr.framework === "Open" || (pr.elements || []).some(e => e.text?.trim())), ok("Eligibility criteria written", p.criteria.length)];
    case "search": return [ok("Search built (PubMed blocks or a database strategy)", pmQuery(S.blocks) || S.strategies?.length), ok("Tested in PubMed", S.last), ok("Saved as a version", S.versions.length)];
    case "records": return [ok("Search results imported", kept.length)];
    case "verify": return [frac("Records checked against Crossref", kept.filter(r => p.resolve[r.rid] && !p.resolve[r.rid].flags?.includes("lookup_failed")).length, kept.length)];
    case "fulltext": {
      const ta = kept.filter(r => ["Include", "Unclear"].includes(screening.consensus(p, r.rid)));
      const has = r => p.fulltext[r.rid] && !p.fulltext[r.rid].failed;
      return ta.length ? [frac("Full texts of the records kept at title/abstract", ta.filter(has).length, ta.length)]
        : [frac("Full texts (screen titles and abstracts first to need fewer)", kept.filter(has).length, kept.length)];
    }
    case "screening": {
      const out = [frac("Titles and abstracts decided by you", kept.filter(r => decided("human", r)).length, kept.length)];
      const ftRecs = kept.filter(r => [true, null].includes(screening.isInclude(screening.consensus(p, r.rid))) && decided("human", r));
      if (ftRecs.length) out.push(frac("Full texts decided by you", ftRecs.filter(r => decided("human_ft", r)).length, ftRecs.length));
      return out;
    }
    case "extraction": {
      const inc = kept.filter(r => { const ft = screening.consensus(p, r.rid, "human_ft"); return (ft || screening.consensus(p, r.rid)) === "Include"; });
      return [ok("Form has fields", p.extraction.fields.length), frac("Values checked for each included study", inc.filter(r => n(p.extraction.human?.[r.rid])).length, inc.length),
        frac("Risk of bias judged per study", inc.filter(r => robDone(p, [r])).length, inc.length)];
    }
    case "report": return [ok("Records counted in the flow diagram", kept.length), ok("Findings listed", reportFindings(p).length)];
    default: return [];
  }
}
function status(p, id) {
  const cs = checks(p, id), todo = cs.filter(c => !c.done).map(c => c.label);
  const open = cs.find(c => c.count && !c.done) || (id === "records" && current?.records.length ? { count: `${p.records.filter(r => !r.duplicate_of).length}` } : null);
  return { state: cs.length && cs.every(c => c.done) ? "done" : cs.some(c => c.some) ? "part" : "todo", count: open?.count || "",
    title: todo.length ? `still to do: ${todo.join("; ")}` : "all done" };
}
// The checklist in the task box of the open step; redrawn on every save, so items turn green while you work.
function renderChecks() {
  const box = main()?.querySelector(".step-task");
  if (!box || !current || !openStep) return;
  const cs = checks(current, openStep);
  box.querySelector(".step-checks")?.remove();
  if (!cs.length) return;
  // Section titles that belong to a check get a mark (yellow ring → green ✓), matched on how the title starts.
  const ft = sessionStorage.getItem("screen-stage") === "ft" ? 1 : 0;
  for (const [start, i] of (CHECK_TITLES[openStep] || []).map(([t, i]) => [t, i === "stage" ? ft : i]))
    for (const h3 of main().querySelectorAll(".card > h3"))
      if (!h3.querySelector(".check-mark, .proto-n") && h3.textContent.trim().startsWith(start)) h3.prepend(h("span", { class: "check-mark", "data-check": String(i), "aria-hidden": "true" }));
  // Everything that matches a check (data-check = its index) turns green with it.
  main().querySelectorAll("[data-check]").forEach(el => el.classList.toggle("done", !!cs[Number(el.dataset.check)]?.done));
  box.append(h("ul", { class: "step-checks", "aria-label": "Done when" }, h("li", { class: "step-checks-k" }, "Done when"),
    cs.map((c, i) => {
      const mark = h("span", { class: `step-mark ${c.done ? "done" : c.some ? "part" : "todo"}`, "aria-hidden": "true" }, c.done || c.some ? "✓" : "");
      // Each item leads to its part of the page (opening its tab first), when the page shows that part.
      const go = checkTarget(i);
      return h("li", { class: c.done ? "done" : "" }, go ? h("button", { type: "button", class: "step-check-go", onclick: () => goToCheck(i) }, mark, c.label) : [mark, c.label]);
    })));
}

// The part of the page that belongs to check i: the first element marked data-check="i" outside the list itself.
function checkTarget(i) {
  return [...main().querySelectorAll(`[data-check="${i}"]`)].find(el => !el.closest(".step-checks"));
}
function goToCheck(i) {
  const tabBtn = [...main().querySelectorAll(`[data-tab] [data-check="${i}"]`)][0]?.closest("[data-tab]");
  if (tabBtn) tabBtn.click();
  const el = [...main().querySelectorAll(`[data-check="${i}"]`)].find(e => !e.closest(".step-checks") && !e.closest("[data-tab]") && e.offsetParent !== null);
  const target = el ? (el.closest("h3, h2")?.parentElement || el.closest(".card, section") || el) : (tabBtn?.closest(".step-tabs") || checkTarget(i));
  if (!target) return;
  const pane = tabBtn && main().querySelector(`[data-tab-pane="${tabBtn.dataset.tab}"]`);
  (el ? target : pane || target).scrollIntoView({ behavior: "smooth", block: "start" });
  const flash = el ? target : pane;
  if (flash) { flash.classList.remove("flash"); void flash.offsetWidth; flash.classList.add("flash"); }
}
// Which section titles carry which check of the step (index into checks(); "stage" = title/abstract or full text).
const CHECK_TITLES = {
  search: [["Concept blocks", 0], ["Database strategies", 0], ["Test in PubMed", 1], ["Versions", 2]],
  records: [["Records", 0]],
  verify: [["Run checks", 0], ["Results", 0]],
  fulltext: [["Retrieve", 0]],
  screening: [["Your decisions", "stage"]],
  extraction: [["Extraction form", 0], ["Verify", 1], ["Risk of bias", 2]],
  report: [["Study selection flow", 0], ["Outcomes and findings", 1]],
};
let openStep = null;

const MARK = { done: ["✓", "Done"], part: ["✓", "Started, not finished"], todo: ["", "To do"] };

let current = null;   // the open project
let saveTimer = null, pending = null;   // the delayed save and the project it is for
const main = () => document.getElementById("main");
const side = () => document.getElementById("side");

// One save at a time. Writing a large project can take longer than the delay between saves (18,000 records, 68 MB,
// in the Modi 2024 reproduction, where the page disappeared while "Find automatically" saved after every paper):
// overlapping saves each hold a copy of the project. A save asked for while one is written waits, and writes the
// newest state once that one is done.
let chain = Promise.resolve();
const waiting = new Map();   // project id -> its newest state, not yet being written
function write(project) {
  const queued = waiting.has(project.id);
  waiting.set(project.id, project);
  if (!queued) chain = chain.then(() => {
    const p = waiting.get(project.id); waiting.delete(project.id);
    return saveProject(p).catch(e => toast(`Save failed: ${e.message}`, "err"));
  });
  return chain;
}

// Run a delayed save now (before a project is loaded again, or before another project's save replaces it).
function flushSave() {
  clearTimeout(saveTimer); saveTimer = null;
  const project = pending; pending = null;
  return project ? write(project) : chain;
}

export const ctx = {
  get project() { return current; },
  save(now = false) {
    const project = current;
    if (!project) return Promise.resolve();
    if (pending && pending !== project) flushSave();
    clearTimeout(saveTimer);
    pending = project;
    if (now) return flushSave();
    saveTimer = setTimeout(flushSave, 400);
    renderSide();
    renderChecks();
  },
  rerender() { route(); },
  go(hash) { if (location.hash === hash) route(); else location.hash = hash; },
};

function renderSide() {
  const el = clear(side());
  const parts = location.hash.split("?")[0].split("/");
  el.append(h("a", { class: "brand", href: "#/", "aria-label": "Sieve home" }, sieveLogo(), h("span", {}, "sieve", h("span", { class: "brand-dot" }, "."))));
  const toggle = h("button", { type: "button", class: "navigation-toggle", "aria-expanded": "false", "aria-controls": "site-navigation", onclick: () => {
    const open = el.classList.toggle("menu-open");
    toggle.setAttribute("aria-expanded", String(open));
  } }, stageIcon("menu"), "Steps & help");
  const content = h("div", { class: "navigation-content", id: "site-navigation" });
  // Start page: the projects in this browser are one click away, in the top bar (shown there only; see app.css).
  const projectsCount = h("span", { class: "side-projects-n" });
  const projectsLink = h("a", { class: "side-projects", href: "#/projects", "aria-label": "Your projects" }, stageIcon("folder"), h("span", {}, "Your projects"), projectsCount);
  if (!parts[1]) listProjects().then(list => { if (list.length) projectsCount.textContent = String(list.length); }).catch(() => {});
  el.append(projectsLink, toggle, content);
  el.onkeydown = e => {
    if (e.key === "Escape" && el.classList.contains("menu-open")) {
      el.classList.remove("menu-open"); toggle.setAttribute("aria-expanded", "false"); toggle.focus();
    }
  };
  if (current && parts[1] === "p") {
    content.append(h("div", { class: "pname", title: `Project: ${current.name}` },
      h("div", { class: "pname-head" }, h("small", {}, "Project"), h("a", { href: "#/projects" }, "Switch")),
      h("a", { class: "pname-name", href: `#/p/${current.id}/protocol` }, current.name)));
    const done = !!current.scan?.summary;
    content.append(h("nav", { class: "steps-nav scan-nav", "aria-label": "Quick scan" }, h("a", { href: `#/p/${current.id}/scan`, class: parts[3] === "scan" ? "active" : "" },
      h("span", { class: `num ${done ? "done" : current.scan ? "part" : ""}` }, stageIcon("scan")),
      h("span", { class: "lbl" }, h("span", { class: "stage-name" }, SCAN.label), h("small", {}, SCAN.sub)))));
    const nav = h("nav", { class: "steps-nav" });
    for (const s of STEPS) {
      const st = status(current, s.id), [sym, word] = MARK[st.state];
      nav.append(h("a", { href: `#/p/${current.id}/${s.id}`, class: parts[3] === s.id ? "active" : "", title: `${s.label}: ${word.toLowerCase()}${st.title ? ` (${st.title})` : ""}` },
        h("span", { class: "num" }, s.n),
        h("span", { class: "lbl" }, h("span", { class: "stage-name" }, stageIcon(s.id), s.label), h("small", {}, s.sub)),
        st.count && h("span", { class: "count" }, st.count),
        h("span", { class: `step-mark ${st.state}`, role: "img", "aria-label": word }, sym)));
    }
    content.append(nav, h("div", { class: "step-legend", "aria-hidden": "true" },
      h("span", {}, h("span", { class: "step-mark done" }, "✓"), "done"), h("span", {}, h("span", { class: "step-mark part" }, "✓"), "started"), h("span", {}, h("span", { class: "step-mark todo" }), "to do")));
  } else {
    content.append(h("div", { class: "side-intro" }, "A workspace for literature research"),
      h("div", { class: "nav-caption" }, "Explore the workflow"));
    const nav = h("nav", { class: "steps-nav", "aria-label": "Explore the workflow" });
    // on a review tool's page, the workflow step it belongs to is marked too (full texts → step 5, …)
    const toolStep = parts[1] === "tools" ? TOOL_STEP[parts[2]] : "";
    for (const s of STEPS) nav.append(h("a", {
      href: `#/guide/${s.id}`, class: (parts[1] === "guide" && parts[2] === s.id) || toolStep === s.id ? "active" : "",
      "aria-current": parts[1] === "guide" && parts[2] === s.id ? "page" : undefined,
    }, h("span", { class: "num" }, s.n), h("span", { class: "lbl" }, h("span", { class: "stage-name" }, stageIcon(s.id), s.label), h("small", {}, s.sub))));
    content.append(nav);
  }
  content.append(h("div", { class: "side-foot" },
    h("a", { href: "#/projects", class: parts[1] === "projects" ? "active" : "" }, "Projects"),
    h("a", { href: "#/tools", class: parts[1] === "tools" ? "active" : "", "aria-current": parts[1] === "tools" ? "page" : undefined }, "Review tools"),
    h("a", { href: "#/formats", class: parts[1] === "formats" ? "active" : "" }, "Integrations & formats"),
    h("a", { href: "#/extension", class: parts[1] === "extension" ? "active" : "" }, "Browser extension"),
    h("a", { href: "#/compare", class: parts[1] === "compare" ? "active" : "" }, "How Sieve compares"),
    h("a", { href: "#/guide/protocol" }, "Workflow tour"),
    h("a", { href: "#/guide/options", class: parts[2] === "options" ? "active" : "" }, "AI, tokens & local tools"),
    h("a", { href: "#/methods", class: parts[1] === "methods" ? "active" : "" }, "Methods & guidance"),
    h("a", { href: "#/settings", class: parts[1] === "settings" ? "active" : "" }, "Models & keys")));
  // Which versions are running: this site, and the Sieve browser extension in this browser (or that it is missing).
  const verVal = h("span", { class: "v" }), extVal = h("span", { class: "v" });
  const ver = h("div", { class: "side-version", title: "The Sieve site: version, commit and when its files last changed" }, h("span", { class: "k" }, "Site"), verVal);
  const ext = h("div", { class: "side-version", title: "The Sieve browser extension in this browser (collects PDFs you can open)" }, h("span", { class: "k" }, "Browser extension"), extVal);
  content.append(ver, ext);
  let latestExt = "";
  getVersion().then(v => { verVal.textContent = versionText(v); latestExt = v.extension || ""; showExt(); });
  const howTo = "#/extension";
  const showExt = () => {
    const outdated = extensionVersion() && extensionOutdated();
    ext.className = `side-version${outdated ? " warn" : ""}`;
    if (!extensionVersion()) extVal.replaceChildren("not installed in this browser · ", h("a", { href: howTo }, "install"));
    else if (outdated) extVal.replaceChildren(`${extensionName()}: out of date (Sieve needs ${EXTENSION_NEEDS}) · `, h("a", { href: howTo }, "update"));
    else if (extensionUpdate(latestExt)) extVal.replaceChildren(`${extensionName()} · `, h("a", { href: howTo }, `${latestExt} available`));
    else extVal.replaceChildren(extensionName());
  };
  showExt(); offHello?.(); offHello = onExtensionHello(showExt);
}
let offHello = null;

async function route() {
  openStep = null;
  home.cleanup();
  const parts = location.hash.replace(/^#/, "").split("?")[0].split("/"); // ["", "p", id, step]; "?ids=…" is for the page itself
  document.body.classList.toggle("is-home", !parts[1]);
  const m = clear(main());
  document.querySelectorAll(".modal-bg").forEach(x => x.remove());   // dialogs belong to the page they were opened on
  try {
    if (parts[1] === "p" && parts[2]) {
      if (!current || current.id !== parts[2]) {
        await flushSave();   // reopened quickly: load what was just changed, not the copy before it
        current = await loadProject(parts[2]);
        if (!current) { toast("Project not found", "err"); location.hash = "#/"; return; }
      }
      const step = parts[3] === "scan" ? SCAN : STEPS.find(s => s.id === parts[3]) || STEPS[0];
      renderSide();
      document.title = `${step.label} · ${current.name}`;
      m.append(projectBar(current, "", { narrowOnly: true }));   // on wide screens the sidebar names the project
      m.append(h("header", { class: "page-head" }, h("div", { class: "page-tools" },
        step !== SCAN && h("a", { class: "btn ghost sm", href: `#/guide/${step.id}` }, "What to expect"),
        h("a", { class: "btn ghost sm", href: `#/methods/${step.id}`, title: "accepted method for this step, with sources, and what Sieve does" }, "Method"), pageHelpButton(ctx, step.id)),
        h("div", { class: "kicker" }, step === SCAN ? "Evidence scan · AI-assisted" : `Step ${step.n} of ${STEPS.length}`), h("h1", { class: "stage-heading" }, stageIcon(step.id), step.label),
        stepDef(step.id) && h("p", { class: "stage-sub" }, stepDef(step.id).text),
        stepDef(step.id) && h("a", { class: "wiki-chip", href: stepDef(step.id).url, target: "_blank", rel: "noopener", title: "Opens Wikipedia in a new tab" },
          h("span", { class: "wiki-w", "aria-hidden": "true" }, "W"), `Wikipedia: ${stepDef(step.id).label}`, h("span", { "aria-hidden": "true" }, " ↗"))));
      setRoute(current.protocol.review_type);
      if (step !== SCAN) { const banner = blindCopyBanner(ctx); if (banner) m.append(banner); }
      openStep = step.id;
      await step.view.render(m, ctx);
      renderChecks();
      // The task stays on top; the background (example, method, why) goes to the bottom of the step.
      const more = m.querySelector(".step-intro > .step-more");
      if (more) m.append(more);
      const next = step === SCAN ? null : STEPS[STEPS.indexOf(step) + 1];
      if (next) m.append(h("div", { class: "next" }, h("a", { class: "btn", href: `#/p/${current.id}/${next.id}` }, `Next: ${next.label} →`)));
    } else if (parts[1] === "guide") {
      renderSide();
      document.title = "Explore the workflow · Sieve";
      if (parts[2] === "options") guide.renderOptions(m);
      else guide.render(m, ctx, parts[2]);
    } else if (parts[1] === "tools") {
      renderSide();
      const t = tools.TOOLS.find(x => x.id === parts[2]);
      document.title = `${t ? t.label : "Review tools"} · Sieve`;
      await tools.render(m, ctx, parts[2]);
    } else if (parts[1] === "projects") {
      current = null;
      renderSide();
      document.title = "Your projects · Sieve";
      await home.renderProjects(m, ctx);
    } else if (parts[1] === "tests") {
      renderSide();
      document.title = "Test results · Sieve";
      await testsView.render(m, parts[2]);
    } else if (parts[1] === "compare") {
      renderSide();
      document.title = "How Sieve compares · Sieve";
      compare.render(m);
    } else if (parts[1] === "extension") {
      renderSide();
      document.title = "Sieve browser extension · Sieve";
      await extInstall.render(m);
    } else if (parts[1] === "formats") {
      renderSide();
      document.title = "Integrations & formats · Sieve";
      formats.render(m);
    } else if (parts[1] === "methods") {
      renderSide();
      document.title = "Methods & guidance · Sieve";
      methods.render(m, parts[2]);
    } else if (parts[1] === "settings") {
      renderSide();
      document.title = "Models & keys";
      await settings.render(m, ctx);
    } else {
      current = null;
      renderSide();
      document.title = "Sieve";
      await home.render(m, ctx);
    }
  } catch (e) {
    console.error(e);
    m.append(h("div", { class: "card err" }, h("h3", {}, "Something went wrong"), h("pre", {}, String(e.stack || e))));
  }
  if (m.isConnected && m.childElementCount) pageFooter(m);
  window.scrollTo(0, 0);
}

// Footer on every page: the pages about Sieve itself (methods, comparison, formats, tests, AI and costs) on one line,
// reachable from any step without scrolling the sidebar; the working pages (tools, tour, models) are in the menu.
// Kept as the last element of the page even when a view adds content later.
const FOOT_LINKS = [["#/methods", "Methods"], ["#/compare", "Comparison"], ["#/formats", "Formats"], ["#/tests", "Test results"], ["#/guide/options", "AI & costs"]];
let footObserver = null;
function pageFooter(m) {
  const ver = h("span", { class: "muted" });
  getVersion().then(v => { ver.textContent = versionText(v); });
  const foot = h("footer", { class: "page-foot" }, h("nav", { "aria-label": "About Sieve" }, FOOT_LINKS.map(([href, label]) => h("a", { href }, label))), ver);
  m.append(foot);
  footObserver?.disconnect();
  footObserver = new MutationObserver(() => { if (foot.isConnected && m.lastElementChild !== foot) m.append(foot); });
  footObserver.observe(m, { childList: true });
}

export function setProject(p) { current = p; }
const TOOL_STEP = { dedup: "records", types: "verify", screen: "screening", citations: "search", fulltexts: "fulltext" };

window.addEventListener("hashchange", route);
document.addEventListener("pointerdown", e => {
  const el = side();
  if (el?.classList.contains("menu-open") && !el.contains(e.target)) {
    el.classList.remove("menu-open");
    el.querySelector(".navigation-toggle")?.setAttribute("aria-expanded", "false");
  }
});
window.addEventListener("beforeunload", () => { if (pending) flushSave(); });
route();
