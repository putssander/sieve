// Sentence embeddings for semantic prioritised screening. Three routes, as for the language models:
//   browser  all-MiniLM-L6-v2 runs in this browser (transformers.js, ~25 MB download once, no key, nothing leaves the device)
//   local    an OpenAI-compatible server on this computer (Ollama: `ollama pull mxbai-embed-large`, LM Studio)
//   openai   the OpenAI API (text-embedding-3-small; titles and abstracts are sent to OpenAI)
// Vectors are normalised to unit length.

export const EMBED_ROUTES = {
  browser: { label: "In this browser (all-MiniLM-L6-v2)", model: "Xenova/all-MiniLM-L6-v2", inBrowser: true, note: "No key, no install; the model (~25 MB) downloads once. About 1–5 minutes per 10,000 records, depending on the computer." },
  browser_multi: { label: "In this browser, multilingual (multilingual-e5-small)", model: "Xenova/multilingual-e5-small", inBrowser: true, note: "For records in several languages (with ELAS l3). No key; the model (~120 MB) downloads once and is slower than the English one. ASReview's l3 uses the large version: run multilingual-e5-large on a local server for the same model." },
  local: { label: "Local server (Ollama / LM Studio)", model: "mxbai-embed-large", baseUrl: "http://localhost:11434/v1", note: "The model of ASReview's ELAS h3, h4 and h5. Run `ollama pull mxbai-embed-large` and allow this site (OLLAMA_ORIGINS, see Models & keys)." },
  openai: { label: "OpenAI API (text-embedding-3-small)", model: "text-embedding-3-small", baseUrl: "https://api.openai.com/v1", note: "Uses the OpenAI key from Models & keys. Costs about $0.01 per 10,000 abstracts; titles and abstracts are sent to OpenAI." },
};
const TRANSFORMERS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";

const unit = v => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, x => x / s); };

export async function embed(texts, { route = "browser", model, baseUrl, apiKey = "", batch = 32, onProgress, signal } = {}) {
  const R = EMBED_ROUTES[route];
  model ||= R.model;
  const out = [];
  if (R.inBrowser) {
    const { pipeline } = await import(/* webpackIgnore: true */ TRANSFORMERS);
    const extract = await pipeline("feature-extraction", model);
    for (let i = 0; i < texts.length; i += batch) {
      if (signal?.aborted) throw new Error("stopped");
      const t = await extract(texts.slice(i, i + batch).map(x => x.slice(0, 2000)), { pooling: "mean", normalize: true });
      const dim = t.dims[1];
      for (let k = 0; k < t.dims[0]; k++) out.push(Float32Array.from(t.data.subarray(k * dim, (k + 1) * dim)));
      onProgress?.(out.length, texts.length);
    }
    return out;
  }
  const base = (baseUrl || R.baseUrl).replace(/\/$/, "");
  for (let i = 0; i < texts.length; i += batch * 2) {
    if (signal?.aborted) throw new Error("stopped");
    const r = await fetch(`${base}/embeddings`, { method: "POST", signal,
      headers: { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify({ model, input: texts.slice(i, i + batch * 2).map(x => x.slice(0, 6000) || " ") }) });
    if (!r.ok) throw new Error(`${base}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    for (const d of j.data.sort((a, b) => a.index - b.index)) out.push(unit(d.embedding));
    onProgress?.(out.length, texts.length);
  }
  return out;
}
