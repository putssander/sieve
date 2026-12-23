// Home: what Sieve supports, one thing at a time. Three tabs (review types, paper sources, shortcuts: quick scan and single tools); each
// tab is a short list to read at a glance, and the picture and the details show for the item you pick. So the page
// carries one illustration, not thirteen. The eight steps of a full review have their own section above this one.
import { h } from "../util.js";
import { REVIEW_TYPES, TYPE_PATHS } from "../review-plan.js";
import { illustration, pathStrip, pathLegend } from "../illustrations.js";
import { stageIcon } from "../icons.js";
import { typeChoiceSources } from "./review-start.js";

// In a row that scrolls sideways (narrow screens), bring the chosen tab or item into view. Only the row moves.
function keepInView(row, el) {
  const r = row.getBoundingClientRect(), e = el.getBoundingClientRect();
  if (e.left < r.left) row.scrollLeft -= r.left - e.left + 8;
  else if (e.right > r.right) row.scrollLeft += e.right - r.right + 8;
}

// One short line per review type for the list (the full sentence shows in the details).
const TYPE_LINES = { systematic: "Answer a defined question.", scoping: "Map the scope, concepts and gaps.", narrative: "Build understanding and context.",
  rapid: "A timely answer, streamlined.", umbrella: "Bring existing reviews together." };

const go = (label, href) => h("a", { class: "btn", href }, label, stageIcon("arrow"));

function groups(onType) {
  return [
    { id: "types", label: "Review types", foot: typeChoiceSources, items: Object.entries(REVIEW_TYPES).map(([key, t]) => ({
      key, art: key, title: t.label, line: TYPE_LINES[key] || t.short, tag: t.framework, strip: key, text: t.why, note: TYPE_PATHS[key].note,
      actions: () => [h("button", { type: "button", class: "btn", "data-use-type": key, onclick: () => onType?.(key) }, "Use this type for my question", stageIcon("arrow"))] })) },
    { id: "sources", label: "Paper sources", items: [
      { art: "live", title: "Live database search", line: "PubMed, from your search string.",
        text: "PubMed straight from your search string. The quick scan also searches Europe PMC and, optionally, ClinicalTrials.gov.",
        actions: () => [go("The search step", "#/guide/search")] },
      { art: "files", title: "Exports from any database", line: "RIS, PubMed, CSV or Excel.",
        text: "RIS, PubMed (MEDLINE), CSV or Excel from Embase, Web of Science, Scopus and others. Duplicates are linked, not deleted.",
        actions: () => [go("The records step", "#/guide/records")] },
      { art: "registers", title: "Trial registers", line: "WHO ICTRP exports.",
        text: "WHO ICTRP exports; registrations are linked to their papers by registration number.",
        actions: () => [go("The records step", "#/guide/records")] },
      { art: "fulltext", title: "Full texts", line: "Open access first, then your library.",
        text: "Open-access copies are found for you. Add your own PDFs, or let the browser extension fetch them through your library.",
        actions: () => [go("The full-text step", "#/guide/fulltext"), h("a", { href: "#/extension" }, "Browser extension")] },
    ] },
    { id: "ways", label: "Shortcuts", items: [
      { art: "scan", title: "Quick scan", line: "A cited answer in about an hour.", strip: "scan", note: TYPE_PATHS.scan.note,
        text: "A cited answer from open sources in about an hour; continue it as a full review in the same project. Auto mode runs every AI step and marks the draft unverified until you check it.",
        actions: () => [go("Method and limits", "#/methods/scan")] },
      { art: "tools", title: "Single tools", line: "One step, no project needed.",
        text: "Remove duplicates, set reviews aside, prioritise screening, search citations or collect full texts: each on its own, with standard files in and out.",
        actions: () => [go("Open the review tools", "#/tools")] },
    ] },
  ];
}

function detail(item) {
  return h("div", { class: "explore-detail-in" },
    h("div", { class: "il-frame" }, illustration(item.art)),
    h("div", { class: "explore-detail-text" },
      h("h3", {}, item.title, item.tag && h("span", { class: "framework-tag", title: "Question framework" }, item.tag)),
      h("p", {}, item.text),
      item.strip && h("div", { class: "explore-route" }, h("div", { class: "explore-route-head" }, h("span", { class: "small muted" }, "The eight steps"), pathLegend()), pathStrip(item.strip),
        item.note && h("p", { class: "small" }, item.note)),
      h("div", { class: "explore-actions" }, item.actions())));
}

// Returns the section and showType(key): open the review types tab on that type, in view (from the question card).
export function supportsBand({ onType } = {}) {
  const all = groups(onType);
  const picked = Object.fromEntries(all.map(g => [g.id, 0]));
  let tab = all[0].id;
  const tabs = {}, panes = {};

  const pick = {};
  function drawPane(g) {
    const host = h("div", { class: "explore-detail", "aria-live": "polite" }, detail(g.items[picked[g.id]]));
    const list = h("div", { class: "explore-list" }, g.items.map((item, i) => h("button", { type: "button", class: `explore-item${i === picked[g.id] ? " on" : ""}`,
      ...(item.key ? { "data-type-card": item.key } : {}), "aria-pressed": String(i === picked[g.id]), onclick: () => pick[g.id](i) },
      h("span", { class: "explore-item-text" }, h("strong", {}, item.title), h("small", {}, item.line)), stageIcon("chevron"))));
    pick[g.id] = i => {
      picked[g.id] = i;
      [...list.children].forEach((b, n) => { b.classList.toggle("on", n === i); b.setAttribute("aria-pressed", String(n === i)); });
      host.replaceChildren(detail(g.items[i]));
      keepInView(list, list.children[i]);
    };
    return [list, host, g.foot && h("div", { class: "explore-foot" }, g.foot())];
  }
  function show(id, focus = false) {
    tab = id;
    for (const g of all) {
      const on = g.id === id;
      tabs[g.id].classList.toggle("on", on); tabs[g.id].setAttribute("aria-selected", String(on)); tabs[g.id].tabIndex = on ? 0 : -1;
      panes[g.id].hidden = !on;
    }
    if (focus) tabs[id].focus({ preventScroll: true });
    if (bar.isConnected) keepInView(bar, tabs[id]);
  }
  const bar = h("div", { class: "step-tabs explore-tabs", role: "tablist", "aria-label": "What Sieve supports", onkeydown: e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = all.findIndex(g => g.id === tab);
    show(all[(i + step + all.length) % all.length].id, true);
  } }, all.map(g => (tabs[g.id] = h("button", { type: "button", role: "tab", id: `explore-tab-${g.id}`, "aria-controls": `explore-pane-${g.id}`, onclick: () => show(g.id) },
    g.label))));
  for (const g of all) panes[g.id] = h("div", { class: "explore-pane", role: "tabpanel", id: `explore-pane-${g.id}`, "aria-labelledby": `explore-tab-${g.id}` }, drawPane(g));
  show(tab);

  const el = h("section", { class: "supports", "aria-labelledby": "supports-title" },
    h("div", { class: "section-heading" }, h("div", {},
      h("h2", { id: "supports-title" }, "What Sieve supports"))),
    bar, all.map(g => panes[g.id]));
  function showType(key) {
    const i = all[0].items.findIndex(x => x.key === key);
    show("types"); if (i >= 0) pick.types(i);
    el.scrollIntoView({ behavior: globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    tabs.types.focus({ preventScroll: true });
  }
  return { el, showType };
}
