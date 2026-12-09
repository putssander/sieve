// Meta-analysis in step 7 (tab "Meta-analysis"): per outcome, the numbers of each included study (filled from the
// extraction fields you choose, or typed), the effect measure and model, then the forest plot, the pooled result,
// heterogeneity and a sentence for the results. Calculations in meta.js (checked against metafor), plot in forest.js.
// Values that you have not verified in the grid are marked: a meta-analysis should use checked numbers.
import { h, clear, toast, copy, download } from "../util.js";
import { card, btn, help, row, select, badge } from "../ui.js";
import { MEASURES, effectSizes, pool, summaryText } from "../meta.js";
import { forestSvg } from "../forest.js";
import { finalValue } from "./extraction.js";

const FIELDS = {
  binary: [["e1", "Events, group 1"], ["n1", "Total, group 1"], ["e2", "Events, group 2"], ["n2", "Total, group 2"]],
  continuous: [["m1", "Mean, group 1"], ["sd1", "SD, group 1"], ["n1", "Total, group 1"], ["m2", "Mean, group 2"], ["sd2", "SD, group 2"], ["n2", "Total, group 2"]],
  generic: [["est", "Estimate"], ["lo", "95% CI lower"], ["hi", "95% CI upper"], ["se", "or standard error"]],
};
const MODELS = [["random:REML", "Random effects (REML)"], ["random:DL", "Random effects (DerSimonian-Laird)"], ["fixed:", "Fixed effect (inverse variance)"]];

export const studyLabel = r => {
  const first = String(r?.authors || "").split(/;|,| and /)[0].trim().split(/\s+/)[0] || r?.rid || "";
  return `${first}${r?.year ? ` ${r.year}` : ""}`;
};
const newAnalysis = n => ({ id: `ma${Date.now().toString(36)}`, outcome: `Outcome ${n}`, measure: "RR", model: "random", tau2: "REML", hksj: false,
  groups: ["Intervention", "Control"], lowerFavours: 0, map: {}, rows: {} });

export function synthesisCard(ctx, recs) {
  const p = ctx.project, S = (p.synthesis ||= { analyses: [] });
  const out = h("div");
  const list = S.analyses;
  const pickKey = `ma-open:${p.id}`;
  let open = sessionStorage.getItem(pickKey) || list[0]?.id || "";
  const draw = () => {
    clear(out);
    out.append(row(h("span", { class: "muted small" }, "Outcome:"), ...list.map(a => btn(a.outcome, () => { open = a.id; sessionStorage.setItem(pickKey, open); draw(); }, a.id === open ? "on sm" : "sm")),
      btn("+ New analysis", () => { const a = newAnalysis(list.length + 1); list.push(a); open = a.id; sessionStorage.setItem(pickKey, open); ctx.save(); draw(); }, list.length ? "ghost sm" : "primary")));
    const a = list.find(x => x.id === open);
    if (a) out.append(analysisView(ctx, recs, a, () => { ctx.save(); draw(); }, () => { S.analyses = S.analyses.filter(x => x !== a); open = S.analyses[0]?.id || ""; ctx.save(); ctx.rerender(); }));
    else out.append(help("Make one analysis per outcome and comparison, as planned in the protocol (e.g. mortality at 28 days, intervention vs placebo)."));
  };
  draw();
  return card("Meta-analysis",
    help("Pool the results of the included studies per outcome: the numbers come from your extraction fields (or are typed here), the forest plot and the pooled estimate follow the Cochrane Handbook (chapter 10). "
      + "Decide first whether pooling makes sense: similar populations, interventions and outcomes (clinical diversity). Otherwise synthesise without meta-analysis (SWiM)."), out);
}

function analysisView(ctx, recs, a, redraw, remove) {
  const p = ctx.project, M = MEASURES[a.measure], fields = FIELDS[M.type];
  const numFields = p.extraction.fields;
  const rowsHost = h("div"), resHost = h("div");
  const rowOf = r => (a.rows[r.rid] ||= { use: true });
  const valueOf = (r, k) => {
    const own = a.rows[r.rid]?.[k];
    if (own !== undefined && own !== "") return { v: own, src: "typed" };
    if (!a.map[k]) return { v: "", src: "" };
    const fv = finalValue(p, r.rid, a.map[k]);
    return { v: String(fv.value ?? "").replace(/[^\d.,\-eE]/g, "").replace(",", "."), src: fv.source };
  };
  const dataRows = () => recs.filter(r => rowOf(r).use !== false).map(r => ({ rid: r.rid, study: a.rows[r.rid]?.study || studyLabel(r), ...Object.fromEntries(fields.map(([k]) => [k, valueOf(r, k).v])) }));

  const settings = h("div", { class: "ma-settings" },
    row(h("label", { class: "field" }, h("span", {}, "Outcome and comparison"), h("input", { value: a.outcome, oninput: e => { a.outcome = e.target.value; }, onchange: () => redraw() })),
      h("label", { class: "field" }, h("span", {}, "Effect measure"), select(a.measure, Object.entries(MEASURES).map(([k, m]) => [k, m.label]), v => { a.measure = v; redraw(); }, { "aria-label": "Effect measure" })),
      h("label", { class: "field" }, h("span", {}, "Model"), select(`${a.model}:${a.model === "random" ? a.tau2 : ""}`, MODELS, v => { const [m, t] = v.split(":"); a.model = m; a.tau2 = t || "REML"; redraw(); }, { "aria-label": "Model" }))),
    row(h("label", { class: "field" }, h("span", {}, "Group 1"), h("input", { value: a.groups[0], oninput: e => { a.groups[0] = e.target.value; }, onchange: () => redraw() })),
      h("label", { class: "field" }, h("span", {}, "Group 2"), h("input", { value: a.groups[1], oninput: e => { a.groups[1] = e.target.value; }, onchange: () => redraw() })),
      h("label", { class: "field" }, h("span", {}, "Lower values favour"), select(String(a.lowerFavours || 0), [["0", "group 1"], ["1", "group 2"]], v => { a.lowerFavours = Number(v); redraw(); }, { "aria-label": "Lower values favour" })),
      a.model === "random" ? h("label", { class: "check small" }, h("input", { type: "checkbox", checked: !!a.hksj, onchange: e => { a.hksj = e.target.checked; redraw(); } }), " Hartung-Knapp adjustment (wider CI with few studies)") : null));

  // Which extraction field holds which number.
  const mapRow = numFields.length ? h("div", { class: "ma-map" }, h("p", { class: "small" }, h("strong", {}, "Take the numbers from these extraction fields"), h("span", { class: "muted" }, " (or type them in the table)")),
    row(...fields.map(([k, label]) => h("label", { class: "field small" }, h("span", {}, label),
      select(a.map[k] || "", [["", "–"], ...numFields.map(f => [f.id, f.label])], v => { a.map[k] = v; redraw(); }, { "aria-label": label }))))) : help("No extraction fields yet: type the numbers in the table, or make fields in the Form tab.");

  // The data table: one row per included study, editable.
  const drawRows = () => {
    clear(rowsHost);
    let unverified = 0;
    const tbl = h("table", { class: "ma-table" }, h("thead", {}, h("tr", {}, h("th", {}, "Use"), h("th", {}, "Study"), fields.map(([, l]) => h("th", { class: "num" }, l)))),
      h("tbody", {}, recs.map(r => {
        const R = rowOf(r);
        return h("tr", { class: R.use === false ? "muted" : "" },
          h("td", {}, h("input", { type: "checkbox", checked: R.use !== false, "aria-label": `Use ${studyLabel(r)}`, onchange: e => { R.use = e.target.checked; ctx.save(); drawRows(); drawResult(); } })),
          h("td", {}, h("input", { class: "ma-study", value: R.study || studyLabel(r), title: r.title, onchange: e => { R.study = e.target.value; ctx.save(); drawResult(); } })),
          fields.map(([k]) => {
            const { v, src } = valueOf(r, k);
            const mark = src && src !== "human" && src !== "typed" && v !== "";
            if (mark && R.use !== false) unverified++;
            return h("td", { class: `num ${mark ? "ma-unverified" : ""}`, title: mark ? `from the extraction (${src}), not yet verified by you` : "" },
              h("input", { value: v, inputmode: "decimal", "aria-label": k, onchange: e => { R[k] = e.target.value.trim(); e.target.parentElement.classList.remove("ma-unverified"); e.target.parentElement.title = ""; ctx.save(); drawResult(); } }));
          }));
      })));
    rowsHost.append(h("div", { class: "table-wrap" }, tbl),
      unverified ? h("p", { class: "small" }, badge(`${unverified} values not verified by you`, "warn"), " ", h("span", { class: "muted" }, "they come from a model run: check them in the Verify values tab before you report the result.")) : null);
  };

  const drawResult = () => {
    clear(resHost);
    const rows = dataRows();
    const es = effectSizes(rows, a.measure);
    const res = pool(es, { model: a.model, tau2: a.tau2, hksj: a.hksj });
    a.result = res.k ? { k: res.k, est: res.est, lo: res.lo, hi: res.hi, I2: res.I2, tau2: res.tau2, p: res.p, date: new Date().toISOString().slice(0, 10) } : null;
    if (!res.k) { resHost.append(help(res.error)); return; }
    const svg = forestSvg(res, rows, { measure: a.measure, groups: a.groups, outcome: a.outcome, lowerFavours: a.lowerFavours });
    const text = summaryText(res, a.measure, { outcome: a.outcome, groups: a.groups });
    const fig = h("div", { class: "ma-forest" }); fig.innerHTML = svg;
    resHost.append(fig, h("p", { class: "ma-summary" }, text),
      res.skipped.length ? h("p", { class: "small muted" }, `Left out: ${res.skipped.map(s => `${s.study} (${s.why})`).join("; ")}.`) : null,
      res.k < 2 ? help("One study: nothing to pool; report its result.") : null,
      res.model === "random" && res.k < 5 ? help("Few studies: τ² is estimated imprecisely; consider the Hartung-Knapp adjustment and report the prediction interval with care.") : null,
      row(btn("Copy the sentence", () => copy(text), "sm"), btn("Download the plot (SVG)", () => download(`${p.id}-${slug(a.outcome)}-forest.svg`, svg, "image/svg+xml"), "ghost sm"),
        btn("Download the data (CSV)", () => download(`${p.id}-${slug(a.outcome)}-data.csv`, toCsvRows(rows, fields, es), "text/csv"), "ghost sm")));
    ctx.save();
  };
  drawRows(); drawResult();
  return h("div", { class: "ma-analysis" }, settings, mapRow, rowsHost, h("h4", {}, "Result"), resHost,
    row(h("span", { class: "spacer" }), btn("Delete this analysis", () => { if (confirm(`Delete the analysis "${a.outcome}"?`)) remove(); }, "ghost sm")));
}

const slug = s => String(s || "analysis").toLowerCase().replace(/\W+/g, "-").replace(/^-|-$/g, "");
function toCsvRows(rows, fields, es) {
  const q = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
  return [["study", ...fields.map(([k]) => k), "yi", "vi", "note"].join(","),
    ...rows.map((r, i) => [r.study, ...fields.map(([k]) => r[k]), es[i].yi ?? "", es[i].vi ?? "", es[i].skip || (es[i].cc ? "0.5 added to each cell" : "")].map(q).join(","))].join("\n");
}
