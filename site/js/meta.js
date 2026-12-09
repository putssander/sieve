// Meta-analysis (Cochrane Handbook chapter 10; RevMan Web statistical methods). Pure functions, node-tested against
// metafor (Viechtbauer 2010) on the BCG vaccine trials (dat.bcg).
//
//   effectSizes(rows, measure)  per study: yi (log scale for ratios) and vi, from 2×2 counts, means/SD/n or an
//                               estimate with its 95% CI / standard error
//   pool(es, { model, tau2: "REML" | "DL", hksj, alpha })
//                               inverse-variance fixed effect or random effects: estimate, CI, z/p, Q, I², τ²,
//                               prediction interval, weights
//
// Measures: RR, OR, RD (binary), MD, SMD (continuous, Hedges' g), GIV (generic inverse variance: an estimate with its
// CI or SE; ratio estimates are entered as ratios and analysed on the log scale).
// Zero cells: 0.5 is added to every cell of a study with a zero cell (RevMan); a study with no events in either group
// (or all events in both) is left out for RR and OR, as it carries no information on the ratio (Handbook 10.4.4.1).

export const MEASURES = {
  RR: { label: "Risk ratio", type: "binary", ratio: true },
  OR: { label: "Odds ratio", type: "binary", ratio: true },
  RD: { label: "Risk difference", type: "binary", ratio: false },
  MD: { label: "Mean difference", type: "continuous", ratio: false },
  SMD: { label: "Standardised mean difference (Hedges' g)", type: "continuous", ratio: false },
  GIV: { label: "Generic inverse variance (estimate and CI)", type: "generic", ratio: false },
  GIVratio: { label: "Generic inverse variance, ratio (e.g. HR, OR with CI)", type: "generic", ratio: true },
};

// ------------------------------------------------------------------ distributions
export function pnorm(z) {   // standard normal CDF (Abramowitz & Stegun 7.1.26 via erf, |error| < 1.5e-7)
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
export function qnorm(p) {   // Acklam's algorithm, relative error < 1.2e-9
  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
  const lo = 0.02425, hi = 1 - lo;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
function lgamma(x) {   // Lanczos
  const g = 7, cf = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  x -= 1; let a = cf[0]; const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += cf[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
function gammaP(s, x) {   // regularised lower incomplete gamma
  if (x <= 0) return 0;
  if (x < s + 1) { let sum = 1 / s, term = sum; for (let n = 1; n < 500; n++) { term *= x / (s + n); sum += term; if (Math.abs(term) < Math.abs(sum) * 1e-15) break; } return sum * Math.exp(-x + s * Math.log(x) - lgamma(s)); }
  let b = x + 1 - s, c = 1 / 1e-300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) { const an = -i * (i - s); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break; }
  return 1 - Math.exp(-x + s * Math.log(x) - lgamma(s)) * h;
}
export const pchisqUpper = (x, df) => (df > 0 ? 1 - gammaP(df / 2, x / 2) : NaN);
function betacf(a, b, x) {
  let c = 1, d = 1 - (a + b) * x / (a + 1); if (Math.abs(d) < 1e-300) d = 1e-300; d = 1 / d; let h = d;
  for (let m = 1; m < 300; m++) {
    const m2 = 2 * m; let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}
function ibeta(x, a, b) {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
}
export const pt = (t, df) => { const x = df / (df + t * t), p = 0.5 * ibeta(x, df / 2, 0.5); return t > 0 ? 1 - p : p; };
export function qt(p, df) {   // bisection on pt
  let lo = -1e3, hi = 1e3;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (pt(mid, df) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// ------------------------------------------------------------------ effect sizes
const num = v => (v === "" || v === null || v === undefined ? NaN : Number(String(v).replace(",", ".")));

// rows: { study, e1, n1, e2, n2 } (binary; group 1 = experimental), { study, m1, sd1, n1, m2, sd2, n2 } (continuous),
// { study, est, lo, hi } or { study, est, se } (generic). Returns one entry per row with yi/vi, or skip with a reason.
export function effectSizes(rows, measure) {
  const M = MEASURES[measure];
  if (!M) throw new Error(`Unknown measure ${measure}`);
  return rows.map(r => {
    const out = { study: r.study || "", rid: r.rid };
    if (M.type === "binary") {
      let [a, n1, c, n2] = [num(r.e1), num(r.n1), num(r.e2), num(r.n2)];
      if ([a, n1, c, n2].some(x => !Number.isFinite(x)) || n1 <= 0 || n2 <= 0 || a < 0 || c < 0 || a > n1 || c > n2) return { ...out, skip: "events and totals needed for both groups" };
      let b = n1 - a, d = n2 - c;
      if (measure !== "RD" && ((a === 0 && c === 0) || (b === 0 && d === 0))) return { ...out, skip: "no events (or only events) in both groups: not estimable" };
      const zero = [a, b, c, d].some(x => x === 0);
      if (zero && measure !== "RD") { a += 0.5; b += 0.5; c += 0.5; d += 0.5; n1 += 1; n2 += 1; out.cc = true; }
      if (measure === "RR") { out.yi = Math.log((a / n1) / (c / n2)); out.vi = 1 / a - 1 / n1 + 1 / c - 1 / n2; }
      if (measure === "OR") { out.yi = Math.log((a * d) / (b * c)); out.vi = 1 / a + 1 / b + 1 / c + 1 / d; }
      if (measure === "RD") {
        const p1 = a / n1, p2 = c / n2; out.yi = p1 - p2; out.vi = p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2;
        if (out.vi === 0) { const q1 = (a + 0.5) / (n1 + 1), q2 = (c + 0.5) / (n2 + 1); out.vi = q1 * (1 - q1) / (n1 + 1) + q2 * (1 - q2) / (n2 + 1); out.cc = true; }
      }
      return out;
    }
    if (M.type === "continuous") {
      const [m1, s1, n1, m2, s2, n2] = [num(r.m1), num(r.sd1), num(r.n1), num(r.m2), num(r.sd2), num(r.n2)];
      if ([m1, s1, n1, m2, s2, n2].some(x => !Number.isFinite(x)) || n1 < 2 || n2 < 2 || s1 <= 0 || s2 <= 0) return { ...out, skip: "mean, SD and n needed for both groups" };
      if (measure === "MD") { out.yi = m1 - m2; out.vi = s1 * s1 / n1 + s2 * s2 / n2; return out; }
      // Hedges' adjusted g with the RevMan variance: N/(n1 n2) + g² / (2 (N − 3.94)).
      const N = n1 + n2, sp = Math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / (N - 2));
      const g = ((m1 - m2) / sp) * (1 - 3 / (4 * N - 9));
      out.yi = g; out.vi = N / (n1 * n2) + (g * g) / (2 * (N - 3.94));
      return out;
    }
    // generic inverse variance
    const est = num(r.est), lo = num(r.lo), hi = num(r.hi), se = num(r.se);
    if (!Number.isFinite(est)) return { ...out, skip: "an estimate is needed" };
    const f = M.ratio ? Math.log : x => x;
    if (M.ratio && (est <= 0 || (Number.isFinite(lo) && lo <= 0))) return { ...out, skip: "a ratio and its CI must be above 0" };
    out.yi = f(est);
    if (Number.isFinite(se) && se > 0) out.vi = se * se;
    else if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) out.vi = ((f(hi) - f(lo)) / (2 * qnorm(0.975))) ** 2;
    else return { ...out, skip: "a 95% CI or a standard error is needed" };
    return out;
  });
}

// ------------------------------------------------------------------ pooling
function tau2DL(y, v) {
  const w = v.map(x => 1 / x), sw = w.reduce((a, b) => a + b, 0);
  const mu = w.reduce((s, wi, i) => s + wi * y[i], 0) / sw;
  const Q = w.reduce((s, wi, i) => s + wi * (y[i] - mu) ** 2, 0);
  const c = sw - w.reduce((s, wi) => s + wi * wi, 0) / sw;
  return Math.max(0, (Q - (y.length - 1)) / c);
}
function tau2REML(y, v) {   // fixed-point iteration (Viechtbauer 2005, eq. 12), truncated at 0; DL as the start
  let t2 = tau2DL(y, v);
  for (let it = 0; it < 1000; it++) {
    const w = v.map(x => 1 / (x + t2)), sw = w.reduce((a, b) => a + b, 0);
    const mu = w.reduce((s, wi, i) => s + wi * y[i], 0) / sw;
    const num_ = w.reduce((s, wi, i) => s + wi * wi * ((y[i] - mu) ** 2 - v[i]), 0);
    const next = Math.max(0, num_ / w.reduce((s, wi) => s + wi * wi, 0) + 1 / sw);
    if (Math.abs(next - t2) < 1e-10) { t2 = next; break; }
    t2 = next;
  }
  return t2;
}

export function pool(es, { model = "random", tau2: method = "REML", hksj = false, alpha = 0.05 } = {}) {
  const used = es.filter(e => !e.skip && Number.isFinite(e.yi) && Number.isFinite(e.vi) && e.vi > 0);
  const k = used.length;
  if (!k) return { k: 0, error: "No study has the numbers needed for this measure." };
  const y = used.map(e => e.yi), v = used.map(e => e.vi);
  const wF = v.map(x => 1 / x), swF = wF.reduce((a, b) => a + b, 0);
  const muF = wF.reduce((s, wi, i) => s + wi * y[i], 0) / swF;
  const Q = wF.reduce((s, wi, i) => s + wi * (y[i] - muF) ** 2, 0), df = k - 1;
  const I2 = Q > df && Q > 0 ? (100 * (Q - df)) / Q : 0;
  const t2 = model === "random" && k > 1 ? (method === "DL" ? tau2DL(y, v) : tau2REML(y, v)) : 0;
  const w = v.map(x => 1 / (x + t2)), sw = w.reduce((a, b) => a + b, 0);
  const mu = w.reduce((s, wi, i) => s + wi * y[i], 0) / sw;
  let se = Math.sqrt(1 / sw), crit = qnorm(1 - alpha / 2), dist = "z";
  if (model === "random" && hksj && k > 1) {   // Hartung-Knapp-Sidik-Jonkman: t distribution, k − 1 df, rescaled SE
    const q = w.reduce((s, wi, i) => s + wi * (y[i] - mu) ** 2, 0) / df;
    se = Math.sqrt(q / sw); crit = qt(1 - alpha / 2, df); dist = "t";
  }
  const stat = mu / se;
  const p = dist === "t" ? 2 * (1 - pt(Math.abs(stat), df)) : 2 * (1 - pnorm(Math.abs(stat)));
  // Prediction interval (Higgins, Thompson & Spiegelhalter 2009; Handbook 10.10.4.3): t with k − 2 df, k ≥ 3.
  const pi = model === "random" && k >= 3 ? (() => { const s = Math.sqrt(t2 + se * se), tc = qt(1 - alpha / 2, k - 2); return [mu - tc * s, mu + tc * s]; })() : null;
  return {
    k, model, tau2Method: model === "random" ? method : null, hksj: model === "random" && hksj,
    est: mu, se, lo: mu - crit * se, hi: mu + crit * se, stat, dist, p,
    Q, df, pQ: df > 0 ? pchisqUpper(Q, df) : null, I2, tau2: t2, tau: Math.sqrt(t2), pi,
    weights: used.map((e, i) => ({ study: e.study, rid: e.rid, yi: e.yi, vi: e.vi, lo: e.yi - qnorm(1 - alpha / 2) * Math.sqrt(e.vi), hi: e.yi + qnorm(1 - alpha / 2) * Math.sqrt(e.vi), w: (100 * w[i]) / sw })),
    skipped: es.filter(e => e.skip).map(e => ({ study: e.study, rid: e.rid, why: e.skip })),
  };
}

// Back to the scale people read: ratios exponentiated.
export const display = (x, measure) => (MEASURES[measure]?.ratio ? Math.exp(x) : x);
export const fmtEst = (x, measure, d = 2) => (Number.isFinite(x) ? display(x, measure).toFixed(d) : "–");
export const fmtP = p => (p === null || !Number.isFinite(p) ? "–" : p < 0.001 ? "< 0.001" : p.toFixed(3));

// One sentence for the results section.
export function summaryText(res, measure, { outcome = "", groups = ["intervention", "control"] } = {}) {
  if (!res.k) return res.error || "";
  const m = MEASURES[measure], f = x => fmtEst(x, measure);
  const model = res.model === "random" ? `random-effects model (${res.tau2Method}${res.hksj ? ", Hartung-Knapp" : ""})` : "fixed-effect (inverse-variance) model";
  return `${outcome ? `${outcome}: ` : ""}${m.label.replace(/ \(.*\)$/, "").toLowerCase()} ${f(res.est)} (95% CI ${f(res.lo)} to ${f(res.hi)}; ${res.k} stud${res.k === 1 ? "y" : "ies"}; ${model}; `
    + `${res.dist === "t" ? "t" : "Z"} = ${res.stat.toFixed(2)}, p ${fmtP(res.p).startsWith("<") ? fmtP(res.p) : `= ${fmtP(res.p)}`}). `
    + `Heterogeneity: I² = ${res.I2.toFixed(0)}%, Q = ${res.Q.toFixed(2)} (df = ${res.df}${res.pQ !== null ? `, p ${fmtP(res.pQ).startsWith("<") ? fmtP(res.pQ) : `= ${fmtP(res.pQ)}`}` : ""})`
    + `${res.model === "random" ? `, τ² = ${res.tau2.toFixed(3)}` : ""}${res.pi ? `; 95% prediction interval ${f(res.pi[0])} to ${f(res.pi[1])}` : ""}.`
    + `${m.ratio || measure === "RD" || measure === "MD" || measure === "SMD" ? ` Group 1 = ${groups[0]}, group 2 = ${groups[1]}.` : ""}`;
}
