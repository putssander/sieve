// Home: what Sieve supports, at a glance. Review types (with how each walks the same eight steps), ways to work, and
// where papers come from. Each card has an illustration so the differences are visible before reading.
import { h } from "../util.js";
import { REVIEW_TYPES, TYPE_PATHS } from "../review-plan.js";
import { illustration, pathStrip, pathLegend } from "../illustrations.js";
import { pickScanExample } from "./example.js";

const EXTENSION_DOC = "https://github.com/putssander/sieve/blob/main/docs/browser-extension.md";

function infoCard({ art, title, text, href, onclick, extra, strip }) {
  const link = onclick ? h("button", { type: "button", class: "card-link", onclick }, title) : h("a", { class: "card-link", href }, title);
  return h("div", { class: "info-card" }, h("div", { class: "il-frame" }, illustration(art)), h("h4", {}, link), h("p", {}, text), strip, extra);
}

export function supportsBand(ctx, { onType } = {}) {
  const types = Object.entries(REVIEW_TYPES).map(([key, t]) => h("div", { class: "type-card", "data-type-card": key },
    h("div", { class: "il-frame" }, illustration(key)),
    h("div", { class: "type-card-head" }, h("h4", {}, h("button", { type: "button", class: "card-link", title: `Compare: ${t.label}`, onclick: () => onType?.(key) }, t.label)),
      h("span", { class: "framework-tag" }, t.framework)),
    h("small", {}, t.short),
    pathStrip(key),
    h("small", { class: "path-note" }, TYPE_PATHS[key].note)));

  const ways = [
    { art: "full", title: "Full review", href: "#/guide/protocol", text: "Eight steps, every decision yours. For a review you will report and publish.", strip: pathStrip("systematic") },
    { art: "scan", title: "Quick scan", onclick: () => pickScanExample(ctx), text: "A cited answer from open sources in about an hour; continue it as a full review in the same project.", strip: pathStrip("scan") },
    { art: "auto", title: "Auto mode", href: "#/methods/scan", text: "Inside a quick scan: one button runs every AI step and writes a draft, marked unverified until you check it. Needs an API key or a local model." },
    { art: "tools", title: "Review tools", href: "#/tools", text: "Deduplicate, prioritise screening, set reviews aside or search citations: each on its own, no project needed." },
  ];
  const sources = [
    { art: "live", title: "Live database search", href: "#/guide/search", text: "PubMed straight from your search string. The quick scan also searches Europe PMC and, optionally, ClinicalTrials.gov." },
    { art: "files", title: "Exports from any database", href: "#/guide/records", text: "RIS, PubMed (MEDLINE), CSV or Excel from Embase, Web of Science, Scopus and others. Duplicates are linked, not deleted." },
    { art: "registers", title: "Trial registers", href: "#/guide/records", text: "WHO ICTRP exports; registrations are linked to their papers by registration number." },
    { art: "fulltext", title: "Full texts", href: "#/guide/fulltext", text: "Open-access copies are found for you. Add your own PDFs, or let the browser extension fetch them through your library.",
      extra: h("a", { class: "small", href: EXTENSION_DOC, target: "_blank", rel: "noopener" }, "Browser extension (Chrome, Edge, Firefox) ↗") },
  ];

  return h("section", { class: "supports", "aria-labelledby": "supports-title" },
    h("div", { class: "section-heading" }, h("div", {},
      h("h2", { id: "supports-title" }, "Five review types, the same eight steps"),
      h("p", { class: "muted" }, "What differs per type is how much each step asks of you: in full, lighter or optional. The background of every step shows the official method for your type.")),
      pathLegend()),
    h("div", { class: "type-cards" }, types),
    h("div", { class: "supports-pair" },
      h("div", {}, h("h3", {}, "Ways to work"), h("div", { class: "info-cards" }, ways.map(infoCard))),
      h("div", {}, h("h3", {}, "Where papers come from"), h("div", { class: "info-cards" }, sources.map(infoCard)))));
}
