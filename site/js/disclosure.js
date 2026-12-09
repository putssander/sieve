import { h } from "./util.js";
import { stageIcon } from "./icons.js";
import { STEP_WHY, stepTerms } from "./explain.js";
import { WORKFLOW } from "./workflow.js";
import { methodFor, ROUTES, STEP_CONTEXT, toolParts } from "./methods.js";
import { formatsFor } from "./views/formats.js";

// Native details keeps guidance keyboard accessible, with no script needed to open it.
export function disclosure(icon, title, hint, ...body) {
  return h("details", { class: "disclosure" },
    h("summary", {}, h("span", { class: "disclosure-icon" }, stageIcon(icon)),
      h("span", { class: "disclosure-label" }, h("strong", {}, title), hint && h("span", {}, hint)),
      stageIcon("chevron")),
    h("div", { class: "disclosure-body" }, ...body));
}

const intros = {
  protocol: "Write your question, choose the review type and its protocol, then decide which studies belong in your review.",
  search: "Build, test and save your search strategy.",
  records: "Import your search results and review duplicate matches.",
  verify: "Check that each record points to the right paper.",
  fulltext: "Find open copies, then add any remaining PDFs from your library.",
  screening: "Apply your criteria and record the decision for each paper.",
  extraction: "Capture study data and verify it against the source.",
  report: "Check your review counts and export your work.",
};

// A worked example says more than a paragraph: shown under the one-line intro of every step.
export function stepExample(id) {
  const ex = WORKFLOW.find(w => w.id === id)?.example;
  if (!ex) return null;
  const pairs = [];
  for (let i = 0; i < ex.length; i += 2) pairs.push([ex[i], ex[i + 1]]);
  return h("div", { class: "scan-example step-example" }, h("div", { class: "scan-example-k" }, "Example"),
    h("dl", {}, pairs.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])));
}

// The review type of the open project picks the route shown first in the "Official method" box (set by app.js).
let route = "systematic";
const ROUTE_OF = { systematic: "systematic", rapid: "rapid", scoping: "scoping", narrative: "systematic", umbrella: "systematic" };
export function setRoute(reviewType) { route = ROUTE_OF[reviewType] || "systematic"; }

// What the official guidance asks at this step, for this review type, with the comparison and sources one click away.
export function methodBox(id) {
  const m = methodFor(id);
  if (!m?.compare?.length) return null;
  const k = ROUTES.findIndex(r => r.id === route);
  const r = ROUTES[k];
  return h("aside", { class: "method-box", "aria-label": "Official method" },
    h("div", { class: "method-box-head" }, h("span", { class: "method-box-k" }, "Official method"),
      h("strong", {}, r.label), h("span", { class: "muted small" }, ` · ${r.basis.map(b => b.name).join(", ")}`)),
    h("ul", {}, m.compare.map(([label, ...cells]) => h("li", {}, h("strong", {}, `${label}: `), cells[k]))),
    h("details", { class: "method-compare" }, h("summary", {}, "Compare with the other routes"),
      h("div", { class: "table-wrap" }, h("table", { class: "compare" },
        h("thead", {}, h("tr", {}, h("th", {}, ""), ROUTES.map(x => h("th", { class: x.id === route ? "current" : "" }, x.label)))),
        h("tbody", {}, m.compare.map(([label, ...cells]) => h("tr", {}, h("th", {}, label), cells.map((c, i) => h("td", { class: ROUTES[i].id === route ? "current" : "" }, c)))))))),
    stepContext(id),
    h("a", { class: "small", href: `#/methods/${id}` }, "Guidance and sources for this step →"));
}

// Read more, widely used software and how Sieve compares, and what goes in and out: one compact table.
function stepContext(id) {
  const c = STEP_CONTEXT[id], f = formatsFor(id);
  if (!c) return null;
  const link = s => h("a", { href: s.url, target: "_blank", rel: "noopener", title: s.cite || s.name }, s.name);
  const chips = list => h("span", { class: "fmt-list" }, list.map(t => h("span", { class: "fmt" }, t)));
  const uniq = list => [...new Set(list)];
  const rows = [
    ["Read more", h("span", {}, [...c.read, ...c.pubs].map((s, i) => [i ? " · " : "", link(s)]))],
    ["Widely used", h("span", {}, c.tools.map(([name, what, src], i) => [i ? " · " : "", toolParts(name).map((t, j) => [j ? ", " : "", toolLink(t, true)]),
      h("span", { class: "muted" }, ` (${what}`, src ? [", ", link({ ...src, name: "paper" })] : "", ")")]))],
    ["Sieve", c.sieve],
    f.length ? ["Import", chips(uniq(f.flatMap(r => r[2])).length ? uniq(f.flatMap(r => r[2])) : ["made in Sieve"])] : null,
    f.length ? ["Export", chips(uniq(f.flatMap(r => r[3])))] : null,
    f.length ? ["Works with", uniq(f.flatMap(r => r[4])).join(" · ")] : null,
  ].filter(Boolean);
  return h("div", { class: "step-context" }, h("table", { class: "step-context-table" },
    h("tbody", {}, rows.map(([k, v]) => h("tr", {}, h("th", { scope: "row" }, k), h("td", {}, v))))),
    h("a", { class: "small", href: "#/formats" }, "All formats and integrations →"));
}

// The lead line stays; the example, the official method and the why sit behind one ⓘ, closed unless the person opened
// it before (remembered in this browser), so the page starts with what to do.
const MORE_KEY = "sieve:step-more";
export function stepIntro(id, ...body) {
  let open = false;
  try { open = localStorage.getItem(MORE_KEY) === "1"; } catch { /* storage blocked */ }
  const more = h("details", { class: "step-more", ...(open ? { open: "" } : {}) },
    h("summary", { title: "Example, official method and why this step" }, h("span", { class: "step-more-i", "aria-hidden": "true" }, "i"), "Background: example, official method, why this step"),
    h("div", { class: "step-more-body" }, stepExample(id), methodBox(id),
      h("p", { class: "step-why" }, h("strong", {}, "Why we do this. "), STEP_WHY[id]),
      h("p", {}, ...body), stepTerms(id)));
  more.addEventListener("toggle", () => { try { localStorage.setItem(MORE_KEY, more.open ? "1" : "0"); } catch { /* storage blocked */ } });
  // On top: the task and how to do it. The background (example, method, why) is folded and moved to the bottom of
  // the page once the step has rendered (app.js), so the page starts with what you do.
  const how = WORKFLOW.find(w => w.id === id)?.you;
  return h("div", { class: "step-intro" },
    h("div", { class: "step-task" }, h("span", { class: "step-task-k" }, "Your task"), h("p", { class: "lead" }, intros[id]),
      how && h("p", { class: "step-task-how" }, h("strong", {}, "How: "), how)), more);
}

// Top of every step, under the task: bring the work in from the tool you used so far, and which tools this step
// stands in for (the "Widely used" list of the step's method box). Buttons are the step's own import actions.
export function fromOtherTool(id, text, ...actions) {
  const tools = (STEP_CONTEXT[id]?.tools || []).flatMap(t => toolParts(t[0]));
  const acts = actions.flat().filter(Boolean);
  return h("section", { class: "from-tool" },
    h("div", { class: "from-tool-main" },
      h("span", { class: "from-tool-k" }, acts.length ? "Coming from another tool?" : "Used another tool so far?"),
      text && h("p", { class: "from-tool-text" }, text),
      tools.length ? h("p", { class: "from-tool-replaces" }, h("strong", {}, "This step does what these do: "),
        tools.map((t, i) => [i ? " · " : "", toolLink(t)])) : null),
    acts.length ? h("div", { class: "from-tool-actions" }, acts) : null);
}

// A tool's name, linked to its homepage when known (new tab).
function toolLink(t, strong = false) {
  return t.url ? h("a", { href: t.url, target: "_blank", rel: "noopener", class: strong ? "tool-link strong" : "tool-link" }, t.text, " ↗") : strong ? h("strong", {}, t.text) : t.text;
}
