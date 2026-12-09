// One interface for every model route:  call(backend, {system, prompt, schema, name}) -> parsed JSON.
//
//   manual     copy-paste into a chat (ChatGPT, Claude, Gemini, Grok, DeepSeek, …; no key, no GPU) - handled by the UI (see ui.js chatPanel)
//   openai     OpenAI API key, Responses API with a strict JSON schema
//   anthropic  Claude API key, Messages API with output_config.format json_schema
//   compatible any OpenAI-compatible server: Ollama, LM Studio, mlx_lm.server (Mac), vLLM on Colab via a tunnel

import { extractJson } from "./util.js";
import { fitText, excerptsIn } from "./prompts.js";

export const KINDS = {
  manual: { label: "Copy-paste to a chat (ChatGPT, Claude, Gemini, Grok, DeepSeek, …)", needsKey: false },
  openai: { label: "OpenAI API key", needsKey: true, model: "" },          // no fixed default: chosen from the key's model list
  anthropic: { label: "Claude API key", needsKey: true, model: "claude-opus-5-5" },
  compatible: { label: "Local / Colab server (OpenAI-compatible)", needsKey: false, model: "qwen3:8b", baseUrl: "http://localhost:11434/v1" },
};

// The shared Sieve GPT in ChatGPT (instructions + knowledge from gpt/, built by tools/build-gpt.mjs).
// Paste the link here once it is published; until then the option is hidden.
export const SIEVE_GPT_URL = "";

// The chats the copy-paste route can open. Any chat that follows instructions and returns JSON works; "other" takes a
// name and address of your own. maker: who runs it (check its data settings before pasting unpublished material).
export const CHAT_SITES = {
  chatgpt: { label: "ChatGPT", url: "https://chatgpt.com/", maker: "OpenAI, USA" },
  claude: { label: "Claude", url: "https://claude.ai/new", maker: "Anthropic, USA" },
  gemini: { label: "Gemini", url: "https://gemini.google.com/app", maker: "Google, USA" },
  grok: { label: "Grok", url: "https://grok.com/", maker: "xAI, USA" },
  mistral: { label: "Le Chat", url: "https://chat.mistral.ai/chat", maker: "Mistral AI, France (EU)" },
  deepseek: { label: "DeepSeek", url: "https://chat.deepseek.com/", maker: "DeepSeek, China" },
  qwen: { label: "Qwen", url: "https://chat.qwen.ai/", maker: "Alibaba, China" },
  kimi: { label: "Kimi", url: "https://www.kimi.com/", maker: "Moonshot AI, China" },
  ...(SIEVE_GPT_URL ? { sievegpt: { label: "Sieve GPT", url: SIEVE_GPT_URL, maker: "OpenAI, USA" } } : {}),
  other: { label: "Another chat", url: "", maker: "" },
};

// Where "Open …" goes for a copy-paste route: your own link (a custom GPT, Gem or project) wins; "other" is a chat you name.
export function chatSite(b) {
  const base = CHAT_SITES[b?.chat] || CHAT_SITES.chatgpt;
  if (b?.chat === "other") return { ...base, label: b.chatName?.trim() || "your chat", url: b.gptUrl || "" };
  if (b?.gptUrl) return { ...base, label: `${base.label} (your link)`, url: b.gptUrl };
  return base;
}

// Companies with an OpenAI-compatible API: choose one, paste its key, and the model list loads (GET /models).
// prefer: the model to suggest from the list (the newest flagship); key: where to make a key.
export const PROVIDERS = {
  gemini: { label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", key: "https://aistudio.google.com/apikey", maker: "Google, USA", prefer: /^gemini-[\d.]+-pro(?!.*(preview|exp|tts|image))/ },
  grok: { label: "xAI Grok", baseUrl: "https://api.x.ai/v1", key: "https://console.x.ai/", maker: "xAI, USA", prefer: /^grok-\d(?!.*(mini|fast|image|vision))/ },
  mistral: { label: "Mistral", baseUrl: "https://api.mistral.ai/v1", key: "https://console.mistral.ai/api-keys", maker: "Mistral AI, France (EU)", prefer: /^(magistral-medium|mistral-large)-latest$/ },
  deepseek: { label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", key: "https://platform.deepseek.com/api_keys", maker: "DeepSeek, China", prefer: /^deepseek-chat$/ },
  qwen: { label: "Qwen (Alibaba Model Studio)", baseUrl: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", key: "https://modelstudio.console.alibabacloud.com/", maker: "Alibaba, China", prefer: /^qwen[\d.]*-max$/ },
  kimi: { label: "Kimi (Moonshot AI)", baseUrl: "https://api.moonshot.ai/v1", key: "https://platform.moonshot.ai/console/api-keys", maker: "Moonshot AI, China", prefer: /^kimi-k\d/ },
};
// When a company's API refuses calls from a web page (CORS), the local Sieve server can pass them on.
export const viaSieve = b => `start Sieve with python -m sieve serve --model-server ${(PROVIDERS[b.provider]?.baseUrl || b.baseUrl || "").replace(/\/$/, "")} and set the server URL to http://127.0.0.1:8765/llm (Advanced settings)`;

// ------------------------------------------------------------------ available models
// Asks the provider which models this key can use, newest first, so defaults never go stale.
const NOT_CHAT = /(embed|tts|whisper|dall-e|image|audio|realtime|transcribe|moderation|search|computer-use|babbage|davinci|instruct|codex)/i;

export async function listModels(b) {
  const get = async (url, headers) => {
    const r = await fetch(url, { headers });
    const txt = await r.text();
    if (!r.ok) { let m = txt.slice(0, 300); try { const j = JSON.parse(txt); m = j.error?.message || m; } catch { /* raw */ } throw new Error(`HTTP ${r.status}: ${m}`); }
    return JSON.parse(txt);
  };
  if (b.kind === "anthropic") {
    const out = [];
    let after = "";
    for (let page = 0; page < 5; page++) {
      const j = await get(`https://api.anthropic.com/v1/models?limit=100${after ? `&after_id=${encodeURIComponent(after)}` : ""}`, {
        "x-api-key": b.apiKey, "anthropic-version": ANTHROPIC_VERSION, "anthropic-dangerous-direct-browser-access": "true" });
      out.push(...(j.data || []).map(m => ({ id: m.id, label: m.display_name || m.id, created: Date.parse(m.created_at) || 0 })));
      if (!j.has_more) break;
      after = j.last_id;
    }
    return sortModels(out);
  }
  if (b.kind === "openai" || b.kind === "compatible") {
    const base = (b.baseUrl || (b.kind === "openai" ? "https://api.openai.com/v1" : KINDS.compatible.baseUrl)).replace(/\/$/, "");
    let j;
    try { j = await get(`${base}/models`, b.apiKey ? { authorization: `Bearer ${b.apiKey}` } : {}); }
    catch (e) { if (e instanceof TypeError && b.provider) throw new Error(`${PROVIDERS[b.provider]?.label || "This company"} did not answer this page (it may refuse calls from a browser): ${viaSieve(b)}.`); throw e; }
    // vLLM reports each model's context window (max_model_len); Sieve uses it to fit long full texts.
    // Gemini names its models "models/gemini-…"; the chat endpoint takes the name without that prefix.
    const list = (j.data || j.models || []).map(m => { const id = String(m.id || m.name || "").replace(/^models\//, ""); return { id, label: m.display_name || id, created: (m.created || 0) * 1000, context: Number(m.max_model_len) || 0 }; });
    if (b.kind === "openai") return sortModels(list.filter(m => /^(gpt-|o\d|chatgpt-)/.test(m.id) && !NOT_CHAT.test(m.id)));
    return sortModels(b.provider ? list.filter(m => !NOT_CHAT.test(m.id) && !/(veo|imagen|aqa|gemma|ocr|moderation|rerank)/i.test(m.id)) : list);
  }
  return [];
}

const sortModels = list => list.filter(m => m.id).sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));

// The model to suggest from a fetched list: the newest flagship (no mini/nano/haiku unless that is all there is).
export function suggestModel(kind, models, provider = "") {
  if (!models?.length) return "";
  if (PROVIDERS[provider]) return (models.find(m => PROVIDERS[provider].prefer.test(m.id)) || models[0]).id;
  if (kind === "anthropic") return (models.find(m => /^claude-opus-/.test(m.id)) || models[0]).id;
  if (kind === "openai") return (models.find(m => /^gpt-\d/.test(m.id) && !/(mini|nano|-\d{4}-\d{2}-\d{2}$)/.test(m.id)) || models[0]).id;
  return models[0].id;
}

export async function call(b, { system, prompt, schema, name = "result", signal }) {
  if (b.kind === "openai") return callOpenAI(b, system, prompt, schema, name, signal);
  if (b.kind === "anthropic") return callAnthropic(b, system, prompt, schema, signal);
  if (b.kind === "compatible") return callCompatible(b, system, prompt, schema, name, signal);
  throw new Error(`backend '${b.label}' is copy-paste: use the chat panel`);
}

async function post(url, headers, body, signal) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  const txt = await r.text();
  if (!r.ok) {
    let msg = txt.slice(0, 400);
    try { const j = JSON.parse(txt); msg = j.error?.message || j.message || msg; } catch { /* keep raw */ }
    throw new Error(`HTTP ${r.status}: ${msg}`);
  }
  return JSON.parse(txt);
}

async function callOpenAI(b, system, prompt, schema, name, signal) {
  const base = (b.baseUrl || "https://api.openai.com/v1").replace(/\/$/, "");
  const j = await post(`${base}/responses`, { authorization: `Bearer ${b.apiKey}` }, {
    model: b.model || (() => { throw new Error("No OpenAI model chosen: open Models & keys and click Load available models"); })(),
    input: [{ role: "system", content: system }, { role: "user", content: prompt }],
    text: { format: { type: "json_schema", name, strict: true, schema } },
    max_output_tokens: b.maxTokens || 16000,
  }, signal);
  if (j.status === "incomplete") throw new Error(`incomplete response: ${JSON.stringify(j.incomplete_details)}`);
  const text = (j.output || []).filter(o => o.type === "message").flatMap(o => o.content || [])
    .filter(c => c.type === "output_text").map(c => c.text).join("");
  return { json: extractJson(text), usage: j.usage, model: j.model };
}

const ANTHROPIC_VERSION = "2026-10-21";

// Models that accept the server-side refusal fallback ("default" routing by refusal category).
const FALLBACK_MODELS = ["claude-opus-5-5", "claude-opus-5", "claude-fable-5-1", "claude-sonnet-5-5"];

async function callAnthropic(b, system, prompt, schema, signal) {
  const model = b.model || KINDS.anthropic.model;
  const headers = {
    "x-api-key": b.apiKey,
    "anthropic-version": ANTHROPIC_VERSION,
    "anthropic-dangerous-direct-browser-access": "true",
  };
  const body = {
    model, max_tokens: b.maxTokens || 16000, system,
    messages: [{ role: "user", content: prompt }],
    output_config: { format: { type: "json_schema", schema }, effort: b.effort || "medium" },
  };
  if (FALLBACK_MODELS.includes(model)) { headers["anthropic-beta"] = "server-side-fallback-2026-07-01"; body.fallbacks = "default"; }
  const j = await post("https://api.anthropic.com/v1/messages", headers, body, signal);
  if (j.stop_reason === "refusal") throw new Error(`model declined: ${j.stop_details?.explanation || j.stop_details?.category || "refusal"}`);
  if (j.stop_reason === "max_tokens") throw new Error("output hit max_tokens; raise the limit in Settings");
  const text = (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
  return { json: extractJson(text), usage: j.usage, model: j.model };
}

// ------------------------------------------------------------------ small context windows
// Local servers often run with 4k–8k tokens of context (vLLM --max-model-len, Ollama num_ctx). When the context is
// known, the full-text excerpts are shortened (largest first, results paragraphs kept by fitText) so that the
// prompt plus room for the answer fits, and the call reports how much was cut. Without a known context nothing changes.
const CHARS_PER_TOKEN = 3;   // conservative for English scientific text (usually ~4)
const tokensOf = s => Math.ceil(String(s).length / CHARS_PER_TOKEN);
// The task's own words (criteria, fields, question), so a shortened full text keeps the paragraphs and table rows about
// them (Langford reproduction: "Co-infection · Bacteria 1 (1%)" sat in a table that the accuracy-word scoring dropped).
const STOP = new Set("about above after again against among because before being below between could does doing during each either every first from further have having here into itself just more most must never other otherwise only over same should since some such than that their them then there these they this those through under until using very what when where whether which while with within would your paper papers study studies source criteria criterion judge judged return include exclude unclear decision quote verbatim review".split(" "));
export function focusWords(text) {
  const words = [...new Set((String(text).toLowerCase().match(/[a-z][a-z-]{4,}/g) || []).filter(w => !STOP.has(w)))].slice(0, 120);
  return words.length ? new RegExp(`\\b(${words.map(w => w.replace(/[-]/g, "\\-").slice(0, 8)).join("|")})`, "gi") : null;
}

export function fitToContext(b, system, prompt, schema) {
  const ctx = Number(b?.contextTokens) || 0;
  const want = b?.maxTokens || 4000;
  if (!ctx) return { prompt, maxTokens: want, trimmed: null };
  const answer = Math.min(want, Math.max(1024, Math.floor(ctx / 4)));
  const fixed = tokensOf(system) + tokensOf(JSON.stringify(schema || {})) + 64;
  let over = (fixed + tokensOf(prompt) + answer - ctx) * CHARS_PER_TOKEN;
  let out = prompt, before = 0, after = 0;
  if (over > 0) {
    const found = excerptsIn(prompt).sort((x, y) => y[0].length - x[0].length);
    // the task's words only: the text before the first paper (criteria, question, fields), not the paper's own abstract
    const task = prompt.split(/\nPAPER_ID: |^PAPER_ID: /)[0];
    const focus = focusWords(task.length < prompt.length ? task : found.reduce((s, [f]) => s.replace(f, " "), prompt));
    for (const [fitted, full] of found) {
      if (over <= 0) break;
      const target = Math.max(1000, fitted.length - over);
      const shorter = fitText(full, target, focus);
      out = out.replace(fitted, () => shorter);
      before += fitted.length; after += shorter.length; over -= fitted.length - shorter.length;
    }
  }
  const room = ctx - fixed - tokensOf(out);
  if (room < 256) throw new Error(`prompt does not fit the model's context of ${ctx} tokens: start the server with a larger context (vLLM --max-model-len, Ollama OLLAMA_CONTEXT_LENGTH) or use fewer papers per prompt`);
  return { prompt: out, maxTokens: Math.min(want, room), trimmed: before ? { context: ctx, from: before, to: after } : null };
}

async function callCompatible(b, system, prompt, schema, name, signal) {
  const base = (b.baseUrl || KINDS.compatible.baseUrl).replace(/\/$/, "");
  const headers = b.apiKey ? { authorization: `Bearer ${b.apiKey}` } : {};
  // Qwen3 thinks at length by default; the /no_think switch keeps screening fast.
  const sys = b.noThink !== false && /qwen3/i.test(b.model || "") ? `${system}\n/no_think` : system;
  const fit = fitToContext(b, sys, prompt, schema);
  const messages = [{ role: "system", content: sys }, { role: "user", content: fit.prompt }];
  let last;
  for (const rf of [{ type: "json_schema", json_schema: { name, strict: true, schema } }, { type: "json_object" }, null]) {
    try {
      const body = { model: b.model, messages, temperature: 0, max_tokens: fit.maxTokens };
      if (rf) body.response_format = rf;
      const j = await post(`${base}/chat/completions`, headers, body, signal);
      return { json: extractJson(j.choices?.[0]?.message?.content || ""), usage: j.usage, model: j.model || b.model, trimmed: fit.trimmed };
    } catch (e) {
      if (signal?.aborted) throw e;
      // A network-level failure (server down, or the browser blocked it for CORS) is the same for every format.
      if (e instanceof TypeError && b.provider) throw new Error(`${PROVIDERS[b.provider]?.label || "This company"} did not answer this page (it may refuse calls from a browser): ${viaSieve(b)}.`);
      if (e instanceof TypeError) throw new Error(`could not reach the model server at ${base}: is it running, and does it allow requests from this page (${globalThis.location?.origin || "this origin"})? Easiest: start Sieve with python -m sieve serve --model-server <the server's URL> and use http://127.0.0.1:8765/llm/v1. Or allow this page on the server: vLLM --allowed-origins '["${globalThis.location?.origin || "*"}"]'; Ollama OLLAMA_ORIGINS. See README → Local models.`);
      last = e;
    }
  }
  throw last;
}

export async function testBackend(b) {
  const schema = { type: "object", properties: { ok: { type: "boolean" }, model: { type: "string" } }, required: ["ok", "model"], additionalProperties: false };
  const r = await call(b, { system: "Reply with JSON only.", prompt: 'Return {"ok": true, "model": "<your model name>"}.', schema, name: "ping" });
  return r.json;
}
