// Meta-analysis against metafor on the BCG vaccine trials (dat.bcg; Colditz et al. 1994). Reference values from
// metafor: rma(measure="RR", ai=tpos, bi=tneg, ci=cpos, di=cneg, data=dat.bcg, method=...).
import { test } from "node:test";
import assert from "node:assert/strict";
import { effectSizes, pool, qnorm, qt, pnorm, pchisqUpper, summaryText } from "../site/js/meta.js";

const BCG = [[4, 119, 11, 128], [6, 300, 29, 274], [3, 228, 11, 209], [62, 13536, 248, 12619], [33, 5036, 47, 5761], [180, 1361, 372, 1079], [8, 2537, 10, 619],
  [505, 87886, 499, 87892], [29, 7470, 45, 7232], [17, 1699, 65, 1600], [186, 50448, 141, 27197], [5, 2493, 3, 2338], [27, 16886, 29, 17825]]
  .map(([a, b, c, d], i) => ({ study: `S${i + 1}`, e1: a, n1: a + b, e2: c, n2: c + d }));
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);

test("distributions", () => {
  near(qnorm(0.975), 1.959964, 1e-6, "qnorm"); near(pnorm(1.959964), 0.975, 1e-6, "pnorm");
  near(qt(0.975, 10), 2.228139, 1e-5, "qt"); near(pchisqUpper(3.841459, 1), 0.05, 1e-6, "pchisq");
});

test("BCG: fixed effect, DerSimonian-Laird and REML as metafor", () => {
  const es = effectSizes(BCG, "RR");
  const fe = pool(es, { model: "fixed" });
  near(fe.est, -0.4303, 5e-4, "FE estimate"); near(fe.se, 0.0405, 5e-4, "FE se"); near(fe.Q, 152.2330, 1e-3, "Q"); near(fe.I2, 92.12, 0.1, "I2 (Higgins)");
  const dl = pool(es, { model: "random", tau2: "DL" });
  near(dl.tau2, 0.3088, 5e-4, "DL tau2"); near(dl.est, -0.7141, 5e-4, "DL estimate"); near(dl.se, 0.1787, 5e-4, "DL se");
  const reml = pool(es, { model: "random", tau2: "REML" });
  near(reml.tau2, 0.3132, 5e-4, "REML tau2"); near(reml.est, -0.7145, 5e-4, "REML estimate"); near(reml.se, 0.1798, 5e-4, "REML se");
  assert.equal(reml.k, 13); assert.ok(reml.pi[0] < reml.lo && reml.pi[1] > reml.hi);
  near(reml.weights.reduce((s, w) => s + w.w, 0), 100, 1e-9, "weights sum to 100");
  assert.match(summaryText(reml, "RR"), /risk ratio 0\.49 \(95% CI 0\.34 to 0\.70; 13 studies/);
});

test("zero cells, skipped studies, continuous and generic measures", () => {
  const es = effectSizes([{ study: "z", e1: 0, n1: 20, e2: 3, n2: 20 }, { study: "both0", e1: 0, n1: 10, e2: 0, n2: 10 }, { study: "bad", e1: "", n1: 10 }], "RR");
  assert.equal(es[0].cc, true); assert.ok(Number.isFinite(es[0].yi));
  assert.match(es[1].skip, /not estimable/); assert.match(es[2].skip, /needed/);
  const md = effectSizes([{ study: "a", m1: 10, sd1: 2, n1: 30, m2: 8, sd2: 2, n2: 30 }], "MD")[0];
  near(md.yi, 2, 1e-12, "MD"); near(md.vi, 4 / 30 + 4 / 30, 1e-12, "MD variance");
  const smd = effectSizes([{ study: "a", m1: 10, sd1: 2, n1: 30, m2: 8, sd2: 2, n2: 30 }], "SMD")[0];
  near(smd.yi, 1 * (1 - 3 / (4 * 60 - 9)), 1e-12, "Hedges g");
  const hr = effectSizes([{ study: "h", est: 0.8, lo: 0.64, hi: 1.0 }], "GIVratio")[0];
  near(Math.exp(hr.yi), 0.8, 1e-12, "HR"); near(Math.sqrt(hr.vi), (Math.log(1) - Math.log(0.64)) / (2 * 1.959964), 1e-6, "SE from CI");
  const hk = pool(effectSizes(BCG, "RR"), { model: "random", hksj: true });
  assert.equal(hk.dist, "t"); assert.ok(hk.hi - hk.lo > 0);
});
