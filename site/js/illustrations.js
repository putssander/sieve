// Small explanatory illustrations: review types, ways to work and where papers come from. One visual vocabulary
// throughout: grey dots are studies, purple marks what counts, dashed lines are gaps or links. Colours come from the
// theme (CSS classes in app.css), so light and dark mode both work. Decorative: the text beside each one carries
// the meaning, so they are hidden from screen readers.
import { h } from "./util.js";
import { TYPE_PATHS, PATH_STEPS } from "./review-plan.js";

const dot = (x, y, cls = "dot", r = 2.6) => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`;
const dots = (list, cls, r) => list.map(([x, y]) => dot(x, y, cls, r)).join("");
const paper = (x, y, w = 12, ht = 16, cls = "paper") => `<rect class="${cls}" x="${x - w / 2}" y="${y - ht / 2}" width="${w}" height="${ht}" rx="2"/>`
  + `<path class="rule thin" d="M${x - w / 2 + 3} ${y - 2}h${w - 6}M${x - w / 2 + 3} ${y + 2.5}h${w - 8}"/>`;
function arrow(x1, y1, x2, y2, cls = "acc") {
  const a = Math.atan2(y2 - y1, x2 - x1), s = 5;
  const p = t => `${(x2 - s * Math.cos(a + t)).toFixed(1)} ${(y2 - s * Math.sin(a + t)).toFixed(1)}`;
  return `<path class="${cls}" d="M${x1} ${y1}L${x2} ${y2}M${p(.5)}L${x2} ${y2}L${p(-.5)}"/>`;
}
// The eight steps as a winding route, shared by "full review" and "quick scan".
const NODES = [[16, 66], [34, 46], [52, 62], [70, 42], [88, 58], [106, 38], [124, 54], [144, 36]];
const route = (faint = false) => `<polyline class="${faint ? "faint dash" : "acc soft-line"}" points="${NODES.map(p => p.join(" ")).join(" ")}"/>`
  + NODES.map(([x, y], i) => `<circle class="${faint ? "node faint-node" : i === 7 ? "node end" : "node"}" cx="${x}" cy="${y}" r="7"/>`
    + `<text class="num${faint ? " muted" : i === 7 ? " inv" : ""}" x="${x}" y="${y + .5}">${i + 1}</text>`).join("");

// Pseudo-random but fixed scatter, so a "cloud of records" looks natural and identical on every render.
const cloud = (x0, y0, cols, rows, dx, dy) => Array.from({ length: cols * rows }, (_, i) => {
  const c = i % cols, r = Math.floor(i / cols), j = Math.sin(i * 12.9898) * 43758.5453;
  return [x0 + c * dx + ((j - Math.floor(j)) - .5) * 5, y0 + r * dy + ((j * 7 - Math.floor(j * 7)) - .5) * 5];
});

const ART = {
  // Search everything, apply agreed rules, a precise answer from the studies that qualify.
  systematic: dots(cloud(14, 18, 4, 5, 9, 15), "dot")
    + `<path class="soft" d="M54 12L102 40V56L54 84Z"/>`
    + dots([[62, 30], [63, 50], [62, 68], [74, 40], [75, 58]], "dot") + dots([[88, 45], [93, 52]], "hit")
    + arrow(104, 48, 116, 48)
    + `<circle class="target" cx="136" cy="48" r="17"/><circle class="acc" cx="136" cy="48" r="10.5"/>` + dot(136, 48, "hit", 4.5),
  // What exists and where: clusters of studies on a map, and a gap no one has studied yet.
  scoping: `<rect class="frame" x="10" y="10" width="140" height="76" rx="8"/><path class="grid" d="M56.7 10V86M103.3 10V86M10 35.3H150M10 60.6H150"/>`
    + dots([[28, 22], [36, 19], [32, 29], [41, 27], [24, 31], [45, 20], [37, 35]], "hit")
    + dots([[115, 63], [124, 59], [129, 70], [118, 73], [133, 63], [124, 77]], "hit")
    + dots([[77, 20], [86, 26], [80, 30], [131, 25], [137, 30], [30, 68], [38, 73]], "dot")
    + `<circle class="gap" cx="80" cy="66" r="13"/><text class="txt big" x="80" y="66.5">?</text>`,
  // A thread through chosen works: the author selects and connects, without an exhaustive search.
  narrative: [[20, 18], [103, 21], [60, 80], [134, 74]].map(([x, y]) => paper(x, y, 12, 16, "paper dim")).join("")
    + `<path class="acc thick" d="M12 70C34 20 54 20 62 44S96 78 110 46S136 22 150 30"/>`
    + dot(12, 70, "hit", 3.5) + dot(150, 30, "hit", 3.5)
    + [[42, 29], [84, 66], [130, 23]].map(([x, y]) => paper(x, y, 13, 17, "paper picked")).join("") + paper(62, 44, 13, 17, "paper picked"),
  // The systematic funnel, shortened, against the clock: fewer sources, streamlined steps, decided in advance.
  rapid: `<path class="faint" d="M8 32H26M4 46H28M10 60H26"/>`
    + `<path class="soft" d="M34 18L84 40V56L34 78Z"/>` + dots([[44, 33], [46, 60], [56, 46]], "dot") + dot(72, 48, "hit")
    + arrow(86, 48, 98, 48)
    + `<rect class="soft" x="122" y="18" width="8" height="6" rx="2"/><circle class="target" cx="126" cy="50" r="22"/>`
    + `<path class="wedge" d="M126 50V32A18 18 0 0 1 144 50Z"/><path class="acc thick" d="M126 50L137 39"/>` + dot(126, 50, "hit", 2.5),
  // Reviews of reviews: one canopy over several existing reviews, and the same study appearing in two of them.
  umbrella: `<path class="soft" d="M24 46Q80 0 136 46Q122 38 108 46Q94 38 80 46Q66 38 52 46Q38 38 24 46Z"/>`
    + `<path class="acc" d="M80 23V16M80 46V53"/><path class="faint" d="M80 24L52 45M80 24L108 45"/>`
    + [34, 68, 102].map(x => `<rect class="paper" x="${x}" y="54" width="24" height="32" rx="3"/>`).join("")
    + dots([[40, 63], [46, 63], [52, 63], [40, 73], [46, 73], [74, 63], [80, 63], [86, 63], [80, 73], [108, 63], [114, 63], [120, 63], [108, 73], [114, 73]], "dot", 2.2)
    + `<path class="gap" d="M52 77Q63 84 74 77"/>` + dots([[52, 73], [74, 73]], "hit", 2.6),

  // Ways to work.
  full: route(),
  scan: route(true) + `<path class="acc thick" d="M16 66C20 10 120 0 144 36"/>` + `<circle class="node end" cx="16" cy="66" r="7"/><text class="num inv" x="16" y="66.5">1</text>`
    + `<circle class="node end" cx="144" cy="36" r="7"/><text class="num inv" x="144" y="36.5">8</text>`
    + `<path class="soft" transform="translate(61.6 5.2) scale(.9)" d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>`,
  auto: `<circle class="hit" cx="30" cy="48" r="17"/><path class="inv-fill" d="M25 39L39 48L25 57Z"/>`
    + dots([[56, 48], [66, 48], [76, 48]], "hit", 2.2) + arrow(80, 48, 92, 48)
    + `<rect class="paper" x="96" y="16" width="46" height="62" rx="4"/><path class="rule" d="M103 28h32M103 36h28M103 44h32M103 52h22M103 60h30"/>`
    + `<path class="warn" d="M138 58L151 80H125Z"/><text class="txt dark" x="138" y="72.5">!</text>`,
  tools: `<rect class="tile" x="12" y="24" width="40" height="48" rx="9"/><rect class="tile" x="60" y="24" width="40" height="48" rx="9"/><rect class="tile" x="108" y="24" width="40" height="48" rx="9"/>`
    + `<circle class="soft see" cx="27" cy="48" r="9"/><circle class="soft see" cx="37" cy="48" r="9"/>`
    + `<path class="soft" d="M68 38H92L83 50V60L77 63V50Z"/>`
    + `<path class="faint" d="M128 48L117 37M128 48L139 37M128 48L117 60M128 48L139 60"/>` + dots([[117, 37], [139, 37], [117, 60], [139, 60]], "dot", 3) + dot(128, 48, "hit", 4),

  // Where papers come from.
  live: `<path class="soft" d="M12 30V64A17 5.5 0 0 0 46 64V30"/><ellipse class="soft" cx="29" cy="30" rx="17" ry="5.5"/><path class="acc" d="M12 47A17 5.5 0 0 0 46 47"/>`
    + `<circle class="target thick" cx="48" cy="24" r="8"/><path class="acc thick" d="M54 30L60 36"/>`
    + dots([[70, 50], [80, 45], [90, 51]], "hit") + arrow(94, 48, 100, 48)
    + `<rect class="paper" x="112" y="24" width="36" height="46" rx="3"/><rect class="paper" x="108" y="29" width="36" height="46" rx="3"/><rect class="paper" x="104" y="34" width="36" height="46" rx="3"/>`
    + `<path class="rule" d="M110 44h24M110 52h20M110 60h24M110 68h16"/>`,
  files: [["RIS", 14], ["CSV", 40], ["XLS", 66]].map(([t, y]) => `<rect class="paper" x="10" y="${y}" width="32" height="18" rx="3"/><text class="txt" x="26" y="${y + 9.5}">${t}</text>`
    + `<path class="faint" d="M44 ${y + 9}C70 ${y + 9} 74 48 96 48"/>`).join("") + arrow(90, 48, 98, 48)
    + `<rect class="paper" x="102" y="18" width="46" height="60" rx="4"/>`
    + [30, 42, 54, 66].map(y => `<rect class="soft" x="108" y="${y - 3}" width="6" height="6" rx="1.5"/><path class="rule" d="M119 ${y}h${y === 54 ? 16 : 22}"/>`).join(""),
  registers: `<rect class="paper" x="16" y="14" width="80" height="72" rx="6"/><rect class="soft" x="42" y="9" width="28" height="10" rx="3"/>`
    + [34, 52, 70].map(y => `<rect class="soft" x="24" y="${y - 5}" width="20" height="10" rx="5"/><text class="txt small" x="34" y="${y + .5}">ID</text><path class="rule" d="M50 ${y}h${y === 52 ? 26 : 38}"/>`).join("")
    + `<path class="gap" d="M80 52H118"/>` + dot(80, 52, "hit", 3)
    + `<rect class="paper picked" x="120" y="36" width="28" height="32" rx="3"/><path class="rule" d="M126 46h16M126 52h12M126 58h16"/>`,
  fulltext: `<path class="paper" d="M64 16H90L100 26V68H64Z"/><path class="acc" d="M90 16V26H100"/><path class="rule" d="M70 32h18M70 39h24M70 46h20"/><text class="txt" x="82" y="58">PDF</text>`
    + `<rect class="soft" x="14" y="28" width="18" height="14" rx="2.5"/><path class="acc thick" d="M18 28V23A5 5 0 0 1 28 21"/>` + arrow(36, 35, 58, 38)
    + `<path class="acc thick" d="M13 70V78H35V70M24 74V58M18 64L24 58L30 64"/>` + arrow(38, 66, 58, 56)
    + `<path class="soft" d="M124 34H131A4.5 4.5 0 1 1 139 34H146V41A4.5 4.5 0 1 1 146 49V56H139A4.5 4.5 0 1 0 131 56H124V49A4.5 4.5 0 1 0 124 41Z"/>` + arrow(120, 45, 104, 43),
};

export function illustration(id, cls = "") {
  const t = document.createElement("template");
  t.innerHTML = `<svg class="il ${cls}" viewBox="0 0 160 96" aria-hidden="true" focusable="false">${ART[id] || ""}</svg>`;
  return t.content.firstElementChild;
}

const STATE = { f: "full", l: "lighter", o: "optional" };
// The eight steps as one bar per step: full, lighter or optional for this review type (see TYPE_PATHS).
// labels: the step names under the bars (where there is room, e.g. the protocol page).
export function pathStrip(type, { labels = false } = {}) {
  const p = TYPE_PATHS[type];
  if (!p) return null;
  const words = [...p.steps].map((s, i) => `${PATH_STEPS[i]}: ${STATE[s]}`);
  if (labels) return h("ol", { class: "path-strip path-strip-named", "aria-label": `The eight steps for this route: ${words.join(", ")}` },
    [...p.steps].map((s, i) => h("li", { title: `${i + 1}. ${words[i]}` }, h("i", { class: `ps-${s}` }), h("span", {}, `${i + 1} ${PATH_STEPS[i]}`), h("small", {}, STATE[s]))));
  return h("ol", { class: "path-strip", title: words.join(" · "), "aria-label": `The eight steps for this route: ${words.join(", ")}` },
    [...p.steps].map((s, i) => h("li", { class: `ps-${s}`, title: `${i + 1}. ${words[i]}` })));
}

export function pathLegend() {
  return h("div", { class: "path-legend", "aria-hidden": "true" },
    ...Object.entries(STATE).map(([k, w]) => h("span", {}, h("i", { class: `ps-${k}` }), w)));
}
