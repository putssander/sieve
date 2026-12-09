// Background worker for "Test which model works best on your data" (tool 3): replays screening with each model on
// records whose relevant ones are known, and reports how many records each needed. Messages: start → progress* → done.
import { MODELS, tfidf, evaluateRun, pickPriors, summarise, featuresFromTexts } from "./prioritise.js";

let stop = false;
self.onmessage = async e => {
  if (e.data.type === "stop") { stop = true; return; }
  if (e.data.type !== "start") return;
  stop = false;
  const { texts, truth, models, embeddings, runs = 5, priors = [5, 5], rules = [50, 10, 400], second = "elas_u4" } = e.data;
  try {
    const feats = {};
    const F = m => (feats[m] ||= featuresFromTexts(texts, m, embeddings));
    const results = {};
    const totalSteps = models.length * runs;
    let done = 0;
    for (const m of models) {
      results[m] = [];
      for (let s = 1; s <= runs; s++) {
        if (stop) { self.postMessage({ type: "stopped", results: Object.fromEntries(Object.entries(results).map(([k, r]) => [k, summarise(r)])) }); return; }
        const t0 = Date.now();
        const row = evaluateRun({ F: F(m), model: m, F2: F(second), model2: second, truth, priors: pickPriors(truth, s, priors[0], priors[1]), seed: s, run1: rules[0], minPct: rules[1], run2: rules[2] });
        results[m].push(row);
        done++;
        self.postMessage({ type: "progress", done, total: totalSteps, model: m, run: s, ms: Date.now() - t0, summary: summarise(results[m]) });
      }
    }
    self.postMessage({ type: "done", results: Object.fromEntries(Object.entries(results).map(([k, r]) => [k, summarise(r)])), rows: results });
  } catch (err) { self.postMessage({ type: "error", message: String(err.message || err) }); }
};
