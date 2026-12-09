// Forest plot as a standalone SVG string (black on white, for the report and for download), RevMan layout: study,
// the numbers per group, weight, the estimate with its CI as a square (area ∝ weight) and a line, the pooled
// estimate as a diamond, the prediction interval as a line under it, a log axis for ratios, "Favours" labels.
import { MEASURES, display, fmtEst, fmtP } from "./meta.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function ticks(lo, hi, ratio) {
  if (ratio) {
    const all = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
    const t = all.filter(x => Math.log(x) >= lo - 1e-9 && Math.log(x) <= hi + 1e-9);
    return (t.length > 7 ? t.filter(x => [0.01, 0.1, 0.5, 1, 2, 10, 100].includes(x)) : t).map(x => ({ v: Math.log(x), label: String(x) }));
  }
  const span = hi - lo, raw = span / 5, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) || mag * 10;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push({ v, label: String(Math.round(v / step) * step === 0 ? 0 : +(v.toFixed(6))) });
  return out;
}

// res: pool() result; rows: the analysis rows (to show the numbers per group); opts: measure, groups, outcome.
export function forestSvg(res, rows, { measure, groups = ["Intervention", "Control"], outcome = "", lowerFavours = 0 } = {}) {
  const M = MEASURES[measure], ratio = !!M.ratio;
  const byRid = new Map(rows.map(r => [r.rid ?? r.study, r]));
  const studies = res.weights;
  const W = 900, rowH = 22, top = 58, plotX = 500, plotW = 230, estX = 745;
  const H = top + (studies.length + 4) * rowH + 54;
  // Range: all CIs and the pooled interval, symmetric around the null for ratios, clipped to sensible limits.
  let lo = Math.min(res.lo, ...studies.map(s => s.lo), ratio ? 0 : 0), hi = Math.max(res.hi, ...studies.map(s => s.hi), 0);
  if (res.pi) { lo = Math.min(lo, res.pi[0]); hi = Math.max(hi, res.pi[1]); }
  if (ratio) { const m = Math.min(Math.max(Math.abs(lo), Math.abs(hi), Math.log(2)), Math.log(100)); lo = -m; hi = m; }
  else { const m = Math.max(Math.abs(lo), Math.abs(hi)) || 1; lo = -m * 1.05; hi = m * 1.05; }
  const x = v => plotX + ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * plotW;
  const maxW = Math.max(...studies.map(s => s.w));
  const cols = M.type === "binary" ? ["Events", "Total"] : M.type === "continuous" ? ["Mean (SD)", "Total"] : [];
  const cell = (r, g) => !r ? ["", ""] : M.type === "binary" ? [r[`e${g}`], r[`n${g}`]] : M.type === "continuous" ? [`${r[`m${g}`]} (${r[`sd${g}`]})`, r[`n${g}`]] : ["", ""];
  const t = (tx, xx, yy, o = {}) => `<text x="${xx}" y="${yy}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.bold ? ' font-weight="700"' : ""}${o.size ? ` font-size="${o.size}"` : ""}${o.fill ? ` fill="${o.fill}"` : ""}>${esc(tx)}</text>`;
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Helvetica, Arial, sans-serif" font-size="12" role="img" aria-label="Forest plot${outcome ? `: ${esc(outcome)}` : ""}">`);
  out.push(`<rect width="${W}" height="${H}" fill="#fff"/>`, `<g fill="#111">`);
  if (outcome) out.push(t(outcome, 10, 18, { bold: true, size: 13 }));
  // header
  const hy = top - 12;
  out.push(t("Study", 10, hy, { bold: true }));
  if (cols.length) {
    out.push(t(groups[0], 225, hy - 16, { bold: true, anchor: "middle" }), t(groups[1], 345, hy - 16, { bold: true, anchor: "middle" }));
    out.push(t(cols[0], 205, hy, { anchor: "end", bold: true }), t(cols[1], 250, hy, { anchor: "end", bold: true }), t(cols[0], 325, hy, { anchor: "end", bold: true }), t(cols[1], 370, hy, { anchor: "end", bold: true }));
  }
  out.push(t("Weight", 440, hy, { anchor: "end", bold: true }), t(`${M.label.replace(/ \(.*\)$/, "")} [95% CI]`, estX, hy, { bold: true }));
  out.push(`<line x1="10" x2="${W - 10}" y1="${top - 6}" y2="${top - 6}" stroke="#999" stroke-width="0.6"/>`);
  studies.forEach((s, i) => {
    const y = top + i * rowH + 12, r = byRid.get(s.rid ?? s.study);
    out.push(t(s.study, 10, y + 4));
    if (cols.length) { const [a1, b1] = cell(r, 1), [a2, b2] = cell(r, 2); out.push(t(a1, 205, y + 4, { anchor: "end" }), t(b1, 250, y + 4, { anchor: "end" }), t(a2, 325, y + 4, { anchor: "end" }), t(b2, 370, y + 4, { anchor: "end" })); }
    out.push(t(`${s.w.toFixed(1)}%`, 440, y + 4, { anchor: "end" }));
    const x1 = x(s.lo), x2 = x(s.hi), cx = x(s.yi), side = 4 + 8 * Math.sqrt(s.w / maxW);
    out.push(`<line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="#111" stroke-width="1"/>`);
    if (s.lo < lo) out.push(`<path d="M${x1} ${y} l6 -3 v6z"/>`);
    if (s.hi > hi) out.push(`<path d="M${x2} ${y} l-6 -3 v6z"/>`);
    if (s.yi >= lo && s.yi <= hi) out.push(`<rect x="${cx - side / 2}" y="${y - side / 2}" width="${side}" height="${side}" fill="#2b5797"/>`);
    out.push(t(`${fmtEst(s.yi, measure)} [${fmtEst(s.lo, measure)}, ${fmtEst(s.hi, measure)}]`, estX, y + 4));
  });
  // pooled
  const py = top + studies.length * rowH + 16;
  const totals = M.type === "binary" || M.type === "continuous" ? [1, 2].map(g => rows.filter(r => studies.some(s => (s.rid ?? s.study) === (r.rid ?? r.study))).reduce((a, r) => a + (Number(r[`n${g}`]) || 0), 0)) : null;
  out.push(t(`Total (${res.model === "random" ? `random effects, ${res.tau2Method}${res.hksj ? ", HK" : ""}` : "fixed effect"})`, 10, py + 4, { bold: true }));
  if (totals) out.push(t(totals[0], 250, py + 4, { anchor: "end", bold: true }), t(totals[1], 370, py + 4, { anchor: "end", bold: true }));
  out.push(t("100.0%", 440, py + 4, { anchor: "end", bold: true }));
  out.push(`<path d="M${x(res.lo)} ${py} L${x(res.est)} ${py - 7} L${x(res.hi)} ${py} L${x(res.est)} ${py + 7}Z" fill="#111"/>`);
  out.push(t(`${fmtEst(res.est, measure)} [${fmtEst(res.lo, measure)}, ${fmtEst(res.hi, measure)}]`, estX, py + 4, { bold: true }));
  let ly = py + rowH;
  if (res.pi) { out.push(`<line x1="${x(res.pi[0])}" x2="${x(res.pi[1])}" y1="${ly}" y2="${ly}" stroke="#111" stroke-width="2"/>`, t("Prediction interval", 10, ly + 4), t(`[${fmtEst(res.pi[0], measure)}, ${fmtEst(res.pi[1], measure)}]`, estX, ly + 4)); ly += rowH; }
  out.push(t(`Heterogeneity: ${res.model === "random" ? `τ² = ${res.tau2.toFixed(3)}; ` : ""}Q = ${res.Q.toFixed(2)}, df = ${res.df} (p ${fmtP(res.pQ).startsWith("<") ? fmtP(res.pQ) : `= ${fmtP(res.pQ)}`}); I² = ${res.I2.toFixed(0)}%`, 10, ly + 4, { size: 11 }));
  out.push(t(`Test for overall effect: ${res.dist === "t" ? "t" : "Z"} = ${Math.abs(res.stat).toFixed(2)} (p ${fmtP(res.p).startsWith("<") ? fmtP(res.p) : `= ${fmtP(res.p)}`})`, 10, ly + 20, { size: 11 }));
  // axis
  const ay = top + studies.length * rowH + 2 + (res.pi ? rowH : 0) + rowH + 28;
  const nullX = x(0);
  out.push(`<line x1="${nullX}" x2="${nullX}" y1="${top - 4}" y2="${ay}" stroke="#111" stroke-width="0.8"/>`);
  if (res.est >= lo && res.est <= hi) out.push(`<line x1="${x(res.est)}" x2="${x(res.est)}" y1="${top - 4}" y2="${py}" stroke="#888" stroke-width="0.6" stroke-dasharray="3 3"/>`);
  out.push(`<line x1="${plotX}" x2="${plotX + plotW}" y1="${ay}" y2="${ay}" stroke="#111" stroke-width="0.8"/>`);
  for (const tk of ticks(lo, hi, ratio)) out.push(`<line x1="${x(tk.v)}" x2="${x(tk.v)}" y1="${ay}" y2="${ay + 4}" stroke="#111"/>`, t(tk.label, x(tk.v), ay + 15, { anchor: "middle", size: 10.5 }));
  const [left, right] = lowerFavours ? [groups[1], groups[0]] : [groups[0], groups[1]];
  out.push(t(`Favours ${left}`, nullX - 6, ay + 30, { anchor: "end", size: 10.5 }), t(`Favours ${right}`, nullX + 6, ay + 30, { size: 10.5 }));
  out.push(`</g></svg>`);
  return out.join("");
}
