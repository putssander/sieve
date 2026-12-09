#!/usr/bin/env node
// Simulates prioritised screening on a labelled set, to compare models and stopping rules before (or after) a review.
// Same code as the screening tool in the browser (site/js/prioritise.js).
//
//   node tools/simulate-screening.mjs records.jsonl [--models asreview1,elas_u4,embed_svm] [--embeddings name=file.f32 ...]
//        [--seeds 10] [--priors 5,5] [--safe 50,10,400] [--out results.json]
//
// records.jsonl: one record per line with title, abstract and label (1 relevant, 0 irrelevant).
// Embeddings: raw float32, one row per record in the same order (e.g. from colab/embed.py); the model is embed_svm.
// Output: per model the records screened to find 95% / 100% of the relevant records, WSS@95, recall at 10%, and the
// protocol replay (SAFE): light model until N irrelevant in a row and P% screened, then the second model until M in a row.
import fs from "fs";
import * as P from "../site/js/prioritise.js";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const multi = k => args.flatMap((a, i) => (a === `--${k}` ? [args[i + 1]] : []));
const file = args[0];
if (!file || file.startsWith("--")) { console.error("usage: node tools/simulate-screening.mjs records.jsonl [options] (see the header of this file)"); process.exit(1); }
const recs = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse);
const truth = recs.map(r => (Number(r.label) === 1 ? 1 : 0));
const nRel = truth.filter(Boolean).length;
const seeds = Number(opt("seeds", 10));
const [nPriorRel, nPriorIrr] = opt("priors", "5,5").split(",").map(Number);
const [safeRun, safePct, phase2Run] = opt("safe", "50,10,400").split(",").map(Number);
const embeds = Object.fromEntries(multi("embeddings").map(s => s.split("=")));

function loadEmb(path) {
  const buf = fs.readFileSync(path), all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const dim = all.length / recs.length;
  if (!Number.isInteger(dim)) throw new Error(`${path}: ${all.length} values do not divide into ${recs.length} records`);
  return Array.from({ length: recs.length }, (_, i) => all.subarray(i * dim, (i + 1) * dim));
}
// Model variants: name -> { model, F }
const variants = [];
for (const m of opt("models", "asreview1,elas_u4").split(",")) {
  if (m === "embed_svm") for (const [name, path] of Object.entries(embeds)) variants.push({ name: `embed_svm:${name}`, model: "embed_svm", F: { rows: loadEmb(path), dim: 0 } });
  else variants.push({ name: m, model: m, F: P.features(recs, m) });
}
for (const v of variants) if (!v.F.dim) v.F.dim = v.F.rows[0].length;

const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const sd = a => Math.sqrt(mean(a.map(v => (v - mean(a)) ** 2)));
const fmt = a => (a.some(v => v == null) ? "n/a" : `${mean(a).toFixed(0)} ± ${sd(a).toFixed(0)}`);

const results = { file, records: recs.length, relevant: nRel, seeds, priors: [nPriorRel, nPriorIrr], safe: [safeRun, safePct, phase2Run], models: {} };
console.log(`${recs.length} records, ${nRel} relevant; priors ${nPriorRel} relevant + ${nPriorIrr} irrelevant; ${seeds} runs`);
for (const v of variants) {
  const rows = [];
  for (let s = 1; s <= seeds; s++) {
    const t0 = Date.now(), priors = P.pickPriors(truth, s, nPriorRel, nPriorIrr);
    // the protocol: this model until safeRun in a row + safePct, then elas_u4 (the protocol's second model) until phase2Run in a row
    const second = variants.find(x => x.model === "elas_u4") || v;
    const row = P.evaluateRun({ F: v.F, model: v.model, F2: second.F, model2: second.model, truth, priors, seed: s, run1: safeRun, minPct: safePct, run2: phase2Run });
    rows.push({ ...row, ms: Date.now() - t0 });
    process.stderr.write(".");
  }
  results.models[v.name] = rows;
  const col = k => rows.map(r => r[k]);
  console.log(`\n${v.name}\n  screened to find 95%: ${fmt(col("n95"))} | 100%: ${fmt(col("n100"))} | WSS@95 ${(100 * mean(col("wss95"))).toFixed(1)}% | recall after 10% screened ${(100 * mean(col("recall10"))).toFixed(1)}%`
    + `\n  SAFE phase (${safeRun} in a row + ${safePct}%): stops after ${fmt(col("stopA"))} records, recall ${(100 * mean(col("recallA"))).toFixed(1)}% (min ${(100 * Math.min(...col("recallA"))).toFixed(0)}%)`
    + `\n  + second model until ${phase2Run} in a row: ${fmt(col("stopB"))} records, recall ${(100 * mean(col("recallB"))).toFixed(1)}% (min ${(100 * Math.min(...col("recallB"))).toFixed(0)}%)`);
}
if (opt("out")) fs.writeFileSync(opt("out"), JSON.stringify(results, null, 1));
