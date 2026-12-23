// Prioritised screening (active learning), as in ASReview: after every decision a model is trained on the records
// screened so far and the unscreened records are re-ordered so the most likely relevant come first. The person decides
// on every record; the model only chooses the order. Stopping follows the SAFE procedure (Boetje & van de Schoot,
// Syst Rev 2024;13:81, doi:10.1186/s13643-024-02502-7). Pure functions: used by the screening tool, the simulations
// (tools/simulate-screening.mjs) and the tests. Method and benchmark: docs/prioritised-screening.md.
//
// Models (settings copied from the ASReview source, see the doc):
//   asreview1  ASReview LAB 1.x default ("light"): TF-IDF (unigrams, English stop words) + Naive Bayes (alpha 3.822),
//              maximum query, dynamic resampling "double" (a 2.155, alpha 0.94, b 0.789, beta 1).
//   elas_u4    ASReview LAB 2.x default ("ultra", ELAS u4): TF-IDF (1-2 grams, sublinear tf, max_df 0.95)
//              + linear SVM (C 0.11, squared hinge), balanced class weights (ratio 9.8), maximum query.
//   embed_svm  Semantic embeddings (any sentence-embedding model) + linear SVM (C 0.067, ratio 9.724), as ELAS h3.

const STOP = new Set("a about above across after afterwards again against all almost alone along already also although always am among amongst amoungst amount an and another any anyhow anyone anything anyway anywhere are around as at back be became because become becomes becoming been before beforehand behind being below beside besides between beyond bill both bottom but by call can cannot cant co con could couldnt cry de describe detail do done down due during each eg eight either eleven else elsewhere empty enough etc even ever every everyone everything everywhere except few fifteen fifty fill find fire first five for former formerly forty found four from front full further get give go had has hasnt have he hence her here hereafter hereby herein hereupon hers herself him himself his how however hundred i ie if in inc indeed interest into is it its itself keep last latter latterly least less ltd made many may me meanwhile might mill mine more moreover most mostly move much must my myself name namely neither never nevertheless next nine no nobody none noone nor not nothing now nowhere of off often on once one only onto or other others otherwise our ours ourselves out over own part per perhaps please put rather re same see seem seemed seeming seems serious several she should show side since sincere six sixty so some somehow someone something sometime sometimes somewhere still such system take ten than that the their them themselves then thence there thereafter thereby therefore therein thereupon these they thick thin third this those though three through throughout thru thus to together too top toward towards twelve twenty two un under until up upon us very via was we well were what whatever when whence whenever where whereafter whereas whereby wherein whereupon wherever whether which while whither who whoever whole whom whose why will with within without would yet you your yours yourself yourselves".split(" "));

// ------------------------------------------------------------------ random numbers (seeded, reproducible)
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = (arr, rand) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

// ------------------------------------------------------------------ text features
export const recordText = r => `${r.title || ""} ${r.abstract || ""}`.trim();

// scikit-learn's default tokenizer: lower case, tokens of 2+ word characters.
export function tokenize(text, { stop = true } = {}) {
  const toks = String(text || "").toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || [];
  return stop ? toks.filter(t => !STOP.has(t)) : toks;
}

// TF-IDF as scikit-learn's TfidfVectorizer: smooth idf = ln((1+n)/(1+df)) + 1, optional sublinear tf (1 + ln tf),
// rows normalised to unit length. Returns sparse rows { idx: Int32Array, val: Float32Array }.
export function tfidf(texts, { ngram = 1, stop = true, sublinear = false, maxDf = 1, minDf = 1 } = {}) {
  // Terms are numbered once (string → id); documents are kept as sorted unique ids with counts.
  const term = new Map(), docs = [];
  const id = g => { let j = term.get(g); if (j === undefined) { j = term.size; term.set(g, j); } return j; };
  for (const t of texts) {
    const toks = tokenize(t, { stop });
    const ids = new Int32Array(toks.length + (ngram >= 2 ? Math.max(0, toks.length - 1) : 0));
    let k = 0;
    for (const x of toks) ids[k++] = id(x);
    if (ngram >= 2) for (let i = 0; i < toks.length - 1; i++) ids[k++] = id(`${toks[i]} ${toks[i + 1]}`);
    ids.sort();
    const u = [], c = [];
    for (let i = 0; i < ids.length; i++) { if (i && ids[i] === ids[i - 1]) c[c.length - 1]++; else { u.push(ids[i]); c.push(1); } }
    docs.push({ u, c });
  }
  const df = new Int32Array(term.size);
  for (const d of docs) for (const j of d.u) df[j]++;
  const n = docs.length, col = new Int32Array(term.size).fill(-1);
  let dim = 0;
  for (let j = 0; j < term.size; j++) if (df[j] >= minDf && df[j] <= maxDf * n) col[j] = dim++;
  const idf = new Float64Array(dim);
  for (let j = 0; j < term.size; j++) if (col[j] >= 0) idf[col[j]] = Math.log((1 + n) / (1 + df[j])) + 1;
  const rows = docs.map(({ u, c }) => {
    let m = 0;
    for (const j of u) if (col[j] >= 0) m++;
    const idx = new Int32Array(m), val = new Float32Array(m);
    let k = 0, ss = 0;
    for (let i = 0; i < u.length; i++) {
      const j = col[u[i]];
      if (j < 0) continue;
      const v = (sublinear ? 1 + Math.log(c[i]) : c[i]) * idf[j];
      idx[k] = j; val[k++] = v; ss += v * v;
    }
    const norm = Math.sqrt(ss) || 1;
    for (let i = 0; i < m; i++) val[i] /= norm;
    return { idx, val };
  });
  return { rows, dim };
}

// Dense rows (embeddings) are Float32Arrays; sparse rows are { idx, val }.
const isDense = x => ArrayBuffer.isView(x);
function dot(w, x) {
  let s = 0;
  if (isDense(x)) { for (let j = 0; j < x.length; j++) s += w[j] * x[j]; return s; }
  for (let k = 0; k < x.idx.length; k++) s += w[x.idx[k]] * x.val[k];
  return s;
}
function axpy(w, a, x) {
  if (isDense(x)) { for (let j = 0; j < x.length; j++) w[j] += a * x[j]; return; }
  for (let k = 0; k < x.idx.length; k++) w[x.idx[k]] += a * x.val[k];
}
const sqnorm = x => (isDense(x) ? x : x.val).reduce((s, v) => s + v * v, 0);

// ------------------------------------------------------------------ classifiers (weighted)
// Multinomial Naive Bayes; returns a scorer giving log P(relevant|x) - log P(irrelevant|x).
export function trainNB(X, y, w, dim, { alpha = 3.822 } = {}) {
  const fc = [new Float64Array(dim), new Float64Array(dim)], cc = [0, 0];
  for (let i = 0; i < X.length; i++) { cc[y[i]] += w[i]; const x = X[i]; for (let k = 0; k < x.idx.length; k++) fc[y[i]][x.idx[k]] += w[i] * x.val[k]; }
  const tot = fc.map(f => f.reduce((s, v) => s + v, 0));
  const coef = new Float64Array(dim);
  for (let j = 0; j < dim; j++) coef[j] = Math.log((fc[1][j] + alpha) / (tot[1] + alpha * dim)) - Math.log((fc[0][j] + alpha) / (tot[0] + alpha * dim));
  const bias = Math.log(cc[1] / (cc[0] + cc[1])) - Math.log(cc[0] / (cc[0] + cc[1]));
  return x => bias + dot(coef, x);
}

// Linear SVM, squared hinge loss, L2 penalty, per-sample C_i = C * w_i, intercept as an extra feature (as liblinear,
// which scikit-learn's LinearSVC uses): dual coordinate descent (Hsieh et al. 2008). Returns the decision function.
export function trainSVM(X, y, w, dim, { C = 0.11, maxIter = 1000, tol = 1e-4, seed = 1 } = {}) {
  const n = X.length, W = new Float64Array(dim + 1), alpha = new Float64Array(n);
  const s = y.map(v => (v ? 1 : -1)), D = w.map(v => 1 / (2 * C * v)), Q = X.map((x, i) => sqnorm(x) + 1 + D[i]);
  const order = [...Array(n).keys()], rand = rng(seed);
  const f = x => dot(W, x) + W[dim];
  for (let it = 0; it < maxIter; it++) {
    shuffle(order, rand);
    let maxPG = -Infinity, minPG = Infinity;
    for (const i of order) {
      const G = s[i] * f(X[i]) - 1 + D[i] * alpha[i];
      const PG = alpha[i] === 0 ? Math.min(G, 0) : G;
      maxPG = Math.max(maxPG, PG); minPG = Math.min(minPG, PG);
      if (Math.abs(PG) > 1e-12) {
        const old = alpha[i];
        alpha[i] = Math.max(old - G / Q[i], 0);
        const d = (alpha[i] - old) * s[i];
        axpy(W, d, X[i]); W[dim] += d;
      }
    }
    if (maxPG - minPG < tol) break;
  }
  return f;
}

// ------------------------------------------------------------------ balancing
// ASReview 1.x "double" dynamic resampling: the relevant records are oversampled more when they are rare.
// Returns integer copies per training record (the resampled training set as weights).
export function doubleBalance(y, rand, { a = 2.155, alpha = 0.94, b = 0.789, beta = 1 } = {}) {
  const n1 = y.filter(v => v === 1).length, n0 = y.length - n1, n = y.length;
  if (!n1 || !n0) return y.map(() => 1);
  const w1 = a * Math.pow(n1 / n0, -alpha), w0 = 1 - (1 - b) * Math.pow(1 + Math.log(n), -beta);
  const target = w1 * n1 * n / (w1 * n1 + w0 * n0);
  let t1 = Math.floor(target) + (rand() < target - Math.floor(target) ? 1 : 0);
  t1 = Math.max(1, Math.min(n - 2, t1));
  const copies = new Array(n).fill(0);
  const fill = (ids, k) => { const full = Math.floor(k / ids.length); ids.forEach(i => { copies[i] += full; }); shuffle([...ids], rand).slice(0, k - full * ids.length).forEach(i => { copies[i]++; }); };
  fill(y.map((v, i) => (v === 1 ? i : -1)).filter(i => i >= 0), t1);
  fill(y.map((v, i) => (v === 0 ? i : -1)).filter(i => i >= 0), n - t1);
  return copies;
}
// ASReview 2.x "balanced": irrelevant records weigh n1 / (ratio * n0), relevant 1; rescaled to sum to n.
export function balancedWeights(y, ratio) {
  const n1 = y.filter(v => v === 1).length, n0 = y.length - n1;
  const w = y.map(v => (v === 1 ? 1 : n0 ? n1 / (ratio * n0) : 1));
  const s = w.reduce((p, v) => p + v, 0);
  return w.map(v => (v * y.length) / s);
}

// ------------------------------------------------------------------ models
export const MODELS = {
  asreview1: { label: "ASReview 1.x default: TF-IDF + Naive Bayes (light)", features: "tfidf", tfidf: { ngram: 1, stop: true }, classifier: "nb", balance: "double",
    note: "the model in the SAFE protocol we checked (ASReview 1.6.6): fast, transparent, the long-standing default" },
  elas_u4: { label: "ELAS u4: TF-IDF bigrams + SVM (ASReview 2.x default)", features: "tfidf", tfidf: { ngram: 2, stop: false, sublinear: true, maxDf: 0.95 }, classifier: "svm", C: 0.11, balance: "balanced", ratio: 9.8,
    note: "ASReview 2.x default (May 2025): same speed, about a quarter less screening loss on the SYNERGY benchmark" },
  elas_u5: { label: "ELAS u5: TF-IDF bigrams + SVM (ASReview 3.x default)", features: "tfidf", tfidf: { ngram: 2, stop: false, sublinear: true, maxDf: 1 }, classifier: "svm", C: 0.024, maxIter: 5000, balance: "balanced", ratio: 9.242,
    note: "ASReview 3.x default (March 2026): the u4 design with retuned settings" },
  embed_svm: { label: "Embeddings + SVM (semantic, as ELAS h3)", features: "embedding", classifier: "svm", C: 0.067, balance: "balanced", ratio: 9.724,
    note: "a sentence-embedding model reads meaning instead of words; needs the embeddings computed first (browser, local server or API)" },
  elas_h4: { label: "ELAS h4: embeddings + SVM (heavy)", features: "embedding", classifier: "svm", C: 0.0406, maxIter: 5000, balance: "balanced", ratio: 9.709,
    note: "ASReview 3.x heavy model, made for mxbai-embed-large embeddings (local server route)" },
  elas_h5: { label: "ELAS h5: embeddings + TF-IDF + SVM (heavy, hybrid)", features: "hybrid", embeddingWeight: 0.747, tfidf: { ngram: 2, stop: false, sublinear: true, maxDf: 0.962 },
    classifier: "svm", C: 0.0129, maxIter: 5000, balance: "balanced", ratio: 4.578,
    note: "ASReview 3.1: words and meaning together (TF-IDF next to 0.747 × the embedding); made for mxbai-embed-large" },
  elas_l3: { label: "ELAS l3: multilingual embeddings + SVM", features: "embedding", classifier: "svm", C: 0.041, maxIter: 5000, balance: "balanced", ratio: 9.748,
    note: "for records in several languages; made for multilingual-e5 embeddings (the multilingual browser route, or multilingual-e5-large on a local server)" },
};

// Feature rows for a model: TF-IDF from the records, the embeddings passed in, or both side by side (ELAS h5: the
// TF-IDF row next to embeddingWeight × the unit embedding, as scikit-learn's FeatureUnion with transformer weights).
export const needsEmbeddings = model => ["embedding", "hybrid"].includes((typeof model === "string" ? MODELS[model] : model).features);
export function featuresFromTexts(texts, model, embeddings = null) {
  const m = typeof model === "string" ? MODELS[model] : model;
  if (needsEmbeddings(m) && !embeddings) throw new Error("This model needs embeddings: compute them first.");
  if (m.features === "embedding") return { rows: embeddings, dim: embeddings[0].length };
  const T = tfidf(texts, m.tfidf);
  if (m.features !== "hybrid") return T;
  const E = embeddings[0].length, wE = m.embeddingWeight ?? 1;
  const rows = T.rows.map((r, i) => {
    const e = embeddings[i], idx = new Int32Array(r.idx.length + E), val = new Float32Array(r.idx.length + E);
    idx.set(r.idx); val.set(r.val);
    for (let j = 0; j < E; j++) { idx[r.idx.length + j] = T.dim + j; val[r.idx.length + j] = wE * e[j]; }
    return { idx, val };
  });
  return { rows, dim: T.dim + E };
}
export function features(records, model, embeddings = null) {
  return featuresFromTexts(records.map(recordText), model, embeddings);
}

// Scores every record from the labelled ones (labels: Map index -> 0/1). Higher = more likely relevant.
export function score(F, labels, model, { seed = 1 } = {}) {
  const m = typeof model === "string" ? MODELS[model] : model;
  const ids = [...labels.keys()], y = ids.map(i => labels.get(i));
  if (!y.includes(1) || !y.includes(0)) return null;          // both a relevant and an irrelevant record are needed
  const rand = rng(seed + ids.length);
  const w = m.balance === "double" ? doubleBalance(y, rand) : m.balance === "balanced" ? balancedWeights(y, m.ratio) : y.map(() => 1);
  const keep = ids.map((_, k) => k).filter(k => w[k] > 0);
  const X = keep.map(k => F.rows[ids[k]]), yy = keep.map(k => y[k]), ww = keep.map(k => w[k]);
  const f = m.classifier === "nb" ? trainNB(X, yy, ww, F.dim, { alpha: m.alpha ?? 3.822 }) : trainSVM(X, yy, ww, F.dim, { C: m.C, seed, ...(m.maxIter ? { maxIter: m.maxIter } : {}) });
  return F.rows.map(x => f(x));
}

// Maximum query: unscreened records, highest score first. Without a model yet: the given fallback order.
export function rankUnlabelled(scores, labels, n, fallback = null) {
  const ids = [];
  for (let i = 0; i < n; i++) if (!labels.has(i)) ids.push(i);
  if (!scores) return fallback ? fallback.filter(i => !labels.has(i)) : ids;
  return ids.sort((a, b) => scores[b] - scores[a]);
}

// ------------------------------------------------------------------ stopping (SAFE)
// history: decisions in screening order after the prior knowledge (1 relevant, 0 irrelevant).
// Phase 2 stops when all hold: at least minPct of the records screened, no relevant record in the last `consecutive`
// records, all key papers found, and (when an estimate is given) at least twice the estimated number of relevant
// records screened. The protocol we checked: 50 consecutive and 10%; second model: 400 consecutive.
export function safeStatus(history, total, { consecutive = 50, minPct = 10, keyPapersFound = true, estimatedRelevant = null, priorsScreened = 0 } = {}) {
  let run = 0;
  for (let i = history.length - 1; i >= 0 && history[i] === 0; i--) run++;
  const screened = history.length + priorsScreened;
  const pct = total ? (100 * screened) / total : 0;
  const conditions = [
    { id: "pct", ok: pct >= minPct, text: `at least ${minPct}% of the records screened (${pct.toFixed(1)}%: ${screened} of ${total})` },
    { id: "run", ok: run >= consecutive, text: `${consecutive} irrelevant records in a row (now ${run})` },
    { id: "key", ok: !!keyPapersFound, text: "all key papers found" },
  ];
  if (estimatedRelevant != null) conditions.push({ id: "twice", ok: screened >= 2 * estimatedRelevant, text: `at least twice the estimated number of relevant records screened (${screened} of ${Math.ceil(2 * estimatedRelevant)})` });
  return { screened, pct, run, relevant: history.filter(v => v === 1).length, conditions, stop: conditions.every(c => c.ok) };
}

// ------------------------------------------------------------------ simulation (benchmarks, calibration)
// Replays screening on a fully labelled set: truth[i] = 1 relevant / 0 irrelevant. Returns the screening order and
// labels. retrain: after every record while few are labelled, then in batches (the order barely changes).
// until(labelsInOrder) returns true to stop (e.g. a SAFE rule); start = records already screened (an earlier phase).
export function simulate(F, truth, model, { priors = [], start = [], seed = 1, maxScreen = truth.length, until = null, retrainEvery = n => (n < 200 ? 1 : n < 1000 ? 5 : 20) } = {}) {
  const labels = new Map([...priors, ...start].map(i => [i, truth[i]]));
  const order = [], fallback = shuffle([...Array(truth.length).keys()], rng(seed * 7919));
  let queue = [], since = Infinity;
  while (order.length < maxScreen && labels.size < truth.length) {
    if (since >= retrainEvery(labels.size) || !queue.length) {
      queue = rankUnlabelled(score(F, labels, model, { seed }), labels, truth.length, fallback);
      since = 0;
    }
    const i = queue.shift();
    if (i === undefined || labels.has(i)) { since = Infinity; continue; }
    labels.set(i, truth[i]); order.push(i); since++;
    if (until && until(order.map(j => truth[j]))) break;
  }
  return { order, labels: order.map(i => truth[i]) };
}

// Standard simulation metrics. relevantTotal excludes the prior relevant records.
export function metrics(labels, total, relevantTotal) {
  const found = []; let k = 0;
  labels.forEach((v, i) => { if (v) { k++; found.push(i + 1); } });
  const at = q => { const need = Math.ceil(q * relevantTotal); return need <= found.length ? found[need - 1] : null; };
  const recallAt = n => labels.slice(0, n).filter(Boolean).length / relevantTotal;
  const n95 = at(0.95), n100 = at(1);
  return { relevantTotal, found: k, n95, n100, wss95: n95 ? (1 - n95 / total) - 0.05 : null, recall10: recallAt(Math.round(0.1 * total)), recall_n: n => recallAt(n) };
}

// One simulation run of a protocol: model A until the SAFE rule (run1 irrelevant in a row and minPct screened), then
// model B (trained on everything so far) until run2 irrelevant in a row. The phase-1 stop is read from the same
// screening order as the full run (same model, seed and start: the order is identical), so only phase 2 needs a
// second simulation. Returns the numbers shown in the comparison table. Used by the browser tool and the CLI.
export function evaluateRun({ F, model, F2, model2, truth, priors, seed = 1, run1 = 50, minPct = 10, run2 = 400 }) {
  const nPriorRel = priors.filter(i => truth[i]).length;
  const rel = truth.filter(Boolean).length - nPriorRel, total = truth.length;
  const stopAt = labs => {   // index (1-based, after the priors) where the phase-1 rule is first met
    let k = 0;
    for (let i = 0; i < labs.length; i++) { k = labs[i] ? 0 : k + 1; if (k >= run1 && (100 * (i + 1 + priors.length)) / total >= minPct) return i + 1; }
    return null;
  };
  const full = simulate(F, truth, model, { priors, seed, until: labs => labs.filter(Boolean).length >= rel && stopAt(labs) !== null });
  const m = metrics(full.labels, total - priors.length, rel);
  const a = stopAt(full.labels) ?? full.labels.length;
  const startOrder = full.order.slice(0, a), foundA = full.labels.slice(0, a).filter(Boolean).length;
  const b = simulate(F2 || F, truth, model2 || model, { priors, start: startOrder, seed,
    until: labs => { let k = 0; for (let i = labs.length - 1; i >= 0 && !labs[i]; i--) k++; return k >= run2; } });
  const foundB = foundA + b.labels.filter(Boolean).length;
  // n95/n100: records screened after the prior knowledge (as in the published tables); stops: all records seen.
  return { seed, n95: m.n95, n100: m.n100, wss95: m.wss95, recall10: m.recall10,
    stopA: a + priors.length, recallA: rel ? foundA / rel : 1, stopB: a + b.order.length + priors.length, recallB: rel ? foundB / rel : 1 };
}

// Prior knowledge for a simulation run: k relevant and k irrelevant records, drawn reproducibly per seed.
export function pickPriors(truth, seed, nRel = 5, nIrr = 5) {
  const r = rng(1000 + seed);
  const take = (a, k) => { const c = [...a]; for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; } return c.slice(0, k); };
  const rel = truth.map((v, i) => (v ? i : -1)).filter(i => i >= 0), irr = truth.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
  return [...take(rel, nRel), ...take(irr, nIrr)];
}

export function summarise(rows) {
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = a => Math.sqrt(mean(a.map(v => (v - mean(a)) ** 2)));
  const col = k => rows.map(r => r[k]).filter(v => v != null);
  const ms = k => (col(k).length ? { mean: mean(col(k)), sd: sd(col(k)), min: Math.min(...col(k)) } : null);
  return { runs: rows.length, n95: ms("n95"), n100: ms("n100"), wss95: ms("wss95"), recall10: ms("recall10"), stopA: ms("stopA"), recallA: ms("recallA"), stopB: ms("stopB"), recallB: ms("recallB") };
}
