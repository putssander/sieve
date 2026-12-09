// Background worker for prioritised screening: keeps the feature matrix and retrains after decisions, so the page
// stays responsive on large record sets. Messages: init {texts, model, embeddings} → ready; rank {labels} → order.
import { MODELS, tfidf, score, rankUnlabelled, rng, featuresFromTexts } from "./prioritise.js";

let F = null, model = null, n = 0, fallback = null;
self.onmessage = e => {
  const { type, id } = e.data;
  try {
    if (type === "init") {
      model = e.data.model; n = e.data.texts.length;
      const m = MODELS[model];
      F = featuresFromTexts(e.data.texts, m, e.data.embeddings);
      const r = rng(e.data.seed || 1); fallback = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [fallback[i], fallback[j]] = [fallback[j], fallback[i]]; }
      self.postMessage({ type: "ready", id, dim: F.dim });
    } else if (type === "rank") {
      const labels = new Map(e.data.labels);
      const t = Date.now();
      const s = score(F, labels, model, { seed: e.data.seed || 1 });
      const order = rankUnlabelled(s, labels, n, fallback);
      const top = s ? order.slice(0, 20).map(i => s[i]) : [];
      self.postMessage({ type: "ranked", id, order: Int32Array.from(order), trained: !!s, ms: Date.now() - t, top });
    }
  } catch (err) { self.postMessage({ type: "error", id, message: String(err.message || err) }); }
};
