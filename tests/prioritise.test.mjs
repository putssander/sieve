// Prioritised screening (site/js/prioritise.js): TF-IDF and Naive Bayes reproduce scikit-learn (ASReview's backend),
// the balancers, the SAFE stopping checks and the simulation. Reference values from scikit-learn 1.8.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../site/js/prioritise.js";

const T = ["adverse drug events in clinical notes", "drug drug interactions in health records", "obesity in children and adolescents",
  "aluminium cluster chemistry of oxides", "adverse drug reactions detected in discharge notes"];
const close = (a, b, eps = 1e-5) => Math.abs(a - b) < eps;

test("TF-IDF equals scikit-learn's TfidfVectorizer(stop_words='english')", () => {
  const F = P.tfidf(T, { ngram: 1, stop: true });
  assert.equal(F.dim, 18);
  const row0 = [...F.rows[0].val].sort((a, b) => a - b);
  [0.345822, 0.416607, 0.416607, 0.516374, 0.516374].forEach((v, i) => assert.ok(close(row0[i], v), `${row0[i]} vs ${v}`));
});

test("Naive Bayes (alpha 3.822) log-odds equal scikit-learn's MultinomialNB", () => {
  const F = P.tfidf(T, { ngram: 1, stop: true });
  const f = P.trainNB([F.rows[0], F.rows[2]], [1, 0], [1, 1], F.dim, { alpha: 3.822 });
  [0.232042, 0.039553, -0.255412, -0.013558, 0.086779].forEach((v, i) => assert.ok(close(f(F.rows[i]), v), `${f(F.rows[i])} vs ${v}`));
});

test("bigrams, sublinear tf and max_df (ELAS u4 features)", () => {
  const F = P.tfidf(["drug event notes", "event notes record", "obesity children"], { ngram: 2, stop: false, maxDf: 0.95 });
  assert.ok(F.dim > 0 && F.rows.every(r => close(r.val.reduce((s, v) => s + v * v, 0), 1) || r.val.length === 0));
  const S = P.tfidf(["drug drug drug event", "event"], { ngram: 1, stop: false, sublinear: true });
  assert.ok(S.rows[0].val.length === 2);
});

test("the linear SVM separates relevant from irrelevant records", () => {
  const F = P.tfidf(T, { ngram: 2, stop: false, sublinear: true });
  const f = P.trainSVM([F.rows[0], F.rows[2], F.rows[3]], [1, 0, 0], [1, 1, 1], F.dim, { C: 0.11 });
  assert.ok(f(F.rows[4]) > f(F.rows[2]), "an ADR record scores above an obesity record");
});

test("double balance oversamples rare relevant records; balanced weights as ASReview 2", () => {
  const y = [1, ...Array(99).fill(0)];
  const c = P.doubleBalance(y, P.rng(1));
  assert.equal(c.reduce((s, v) => s + v, 0), 100);
  assert.ok(c[0] > 1, `relevant copies: ${c[0]}`);
  const w = P.balancedWeights([1, 0, 0, 0], 9.8);
  assert.ok(close(w.reduce((s, v) => s + v, 0), 4));
  assert.ok(w[0] > w[1]);
});

test("SAFE checks: minimum share screened and N irrelevant in a row", () => {
  const h = [1, ...Array(49).fill(0)];
  assert.equal(P.safeStatus(h, 1000, { consecutive: 50, minPct: 10 }).stop, false);          // 49 in a row, 5%
  const h2 = [1, ...Array(60).fill(0), 1, ...Array(50).fill(0)];
  const s = P.safeStatus(h2, 1000, { consecutive: 50, minPct: 10 });
  assert.equal(s.run, 50); assert.equal(s.stop, true);
  assert.equal(P.safeStatus(h2, 1000, { consecutive: 50, minPct: 10, keyPapersFound: false }).stop, false);
  assert.equal(P.safeStatus(h2, 1000, { consecutive: 50, minPct: 10, estimatedRelevant: 100 }).stop, false);
});

test("simulation: relevant records come early and the run is reproducible", () => {
  const rel = ["adverse drug event detection in clinical notes with deep learning", "natural language processing of discharge summaries for adverse drug reactions",
    "drug interaction extraction from electronic health records", "machine learning detects medication errors in hospital notes"];
  const irr = ["obesity treatment in children", "aluminium cluster chemistry", "knee osteoarthritis injection", "heart failure care in practice", "orthodontic appointment intervals", "sleep apnoea devices"];
  const recs = []; const truth = [];
  for (let i = 0; i < 60; i++) { const r = i % 10 === 0; recs.push({ title: `${r ? rel[i / 10 % 4] : irr[i % 6]} ${i}` }); truth.push(r ? 1 : 0); }
  for (const model of ["asreview1", "elas_u4", "elas_u5"]) {
    const F = P.features(recs, model);
    const a = P.simulate(F, truth, model, { priors: [0, 1], seed: 3 }), b = P.simulate(F, truth, model, { priors: [0, 1], seed: 3 });
    assert.deepEqual(a.order, b.order);
    const m = P.metrics(a.labels, truth.length - 2, truth.filter(Boolean).length - 1);
    assert.ok(m.n100 <= 15, `${model}: all relevant within ${m.n100} records`);
  }
});

test("ELAS h5: TF-IDF next to the weighted embedding; heavy and multilingual models need embeddings", () => {
  const recs = [{ title: "machine learning screening" }, { title: "knee injection trial" }, { title: "learning to screen" }];
  const emb = recs.map((_, i) => Float32Array.from([1, 0, 0].map((v, j) => (j === i ? 1 : 0))));
  const T = P.features(recs, "elas_u5"), H = P.features(recs, "elas_h5", emb);
  assert.equal(H.dim, P.features(recs, P.MODELS.elas_h5, emb).dim);
  assert.equal(H.dim, P.tfidf(recs.map(r => r.title), P.MODELS.elas_h5.tfidf).dim + 3);
  assert.ok(Math.abs(H.rows[1].val[H.rows[1].val.length - 2] - 0.747) < 1e-6);
  assert.equal(P.needsEmbeddings("elas_h4") && P.needsEmbeddings("elas_h5") && P.needsEmbeddings("elas_l3"), true);
  assert.equal(P.needsEmbeddings("elas_u5"), false);
  assert.throws(() => P.features(recs, "elas_h5"));
  assert.ok(T.dim > 0);
  const s = P.score(H, new Map([[0, 1], [1, 0]]), "elas_h5");
  assert.ok(s[2] > s[1], "the record about learning ranks above the knee trial");
});

test("ELAS u4, u5 and h5 give the same scores as ASReview 3.1 (tests/fixtures/asreview31-scores.json)", async () => {
  const { readFileSync } = await import("node:fs");
  const A = JSON.parse(readFileSync(new URL("./fixtures/asreview31-scores.json", import.meta.url), "utf8"));
  const labels = new Map(A.labelled.map((i, k) => [i, A.y[k]]));
  const emb = A.emb.map(v => Float32Array.from(v));
  for (const name of ["elas_u4", "elas_u5", "elas_h5"]) {
    const s = P.score(P.features(A.records, name, emb), labels, name);
    const maxDiff = Math.max(...s.map((v, i) => Math.abs(v - A.scores[name][i])));
    assert.ok(maxDiff < 1e-4, `${name}: largest difference ${maxDiff}`);
  }
});
