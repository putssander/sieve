// Project storage. Projects live in the browser (IndexedDB); full texts are kept in a
// separate store because they are large and often copyrighted (never exported by default).
// Settings (incl. API keys) live in localStorage and are never part of a project export.

const DB = "srp";
let dbp;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("projects"); r.result.createObjectStore("texts"); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}

export const FORMAT = "srp-project";

export function emptyProject(name = "New review") {
  const now = new Date().toISOString();
  return {
    format: FORMAT, version: 1, id: `p-${Date.now().toString(36)}`, name, description: "",
    created: now, updated: now,
    protocol: { question: "", purpose: "", maintenance: "one-off", framework: "PICO", review_type: "systematic", notes: "",
      elements: [
        { key: "P", label: "Population / problem", text: "" },
        { key: "I", label: "Intervention / exposure", text: "" },
        { key: "C", label: "Comparison", text: "" },
        { key: "O", label: "Outcome", text: "" },
      ], documents: [] },
    criteria: [],
    screening_rules: "",
    search: { blocks: [], validation: [], holdout: [], versions: [], sample: null, last: null, strategies: [], headingMap: {} },
    records: [],
    resolve: {},
    fulltext: {},
    screening: { runs: {}, human: {} },
    extraction: { fields: [], instructions: "", runs: {}, human: {} },
  };
}

// Fill in any keys missing from older/hand-written project files.
export function normalize(p) {
  const base = emptyProject(p.name);
  const out = { ...base, ...p };
  for (const k of ["protocol", "search", "screening", "extraction"]) out[k] = { ...base[k], ...(p[k] || {}) };
  out.records = (p.records || []).map(r => ({ ...r, rid: String(r.rid ?? r.record_id ?? r.id) }));
  return out;
}

export async function listProjects() {
  const all = (await tx("projects", "readonly", s => s.getAll()) || []).filter(p => p && p.format !== TOOL_FORMAT);
  return all.map(p => ({ id: p.id, name: p.name, updated: p.updated, n: p.records?.length || 0, demo: !!p.demo }))
    .sort((a, b) => (b.updated || "").localeCompare(a.updated || ""));
}
// Standalone tools (dedup, record types, prioritised screening, citation search) keep their own work here,
// separate from projects: one session per tool, kept until "Start over".
export const TOOL_FORMAT = "sieve-tool";
export const loadTool = key => tx("projects", "readonly", s => s.get(`tool:${key}`));
export const saveTool = (key, obj) => tx("projects", "readwrite", s => s.put({ ...obj, format: TOOL_FORMAT, key, updated: new Date().toISOString() }, `tool:${key}`));
export const deleteTool = key => tx("projects", "readwrite", s => s.delete(`tool:${key}`));
export const loadProject = id => tx("projects", "readonly", s => s.get(id)).then(p => p && normalize(p));
export async function saveProject(p) { p.updated = new Date().toISOString(); await tx("projects", "readwrite", s => s.put(p, p.id)); }
export async function deleteProject(id) {
  await tx("projects", "readwrite", s => s.delete(id));
  const keys = await tx("texts", "readonly", s => s.getAllKeys());
  await tx("texts", "readwrite", s => { keys.filter(k => k.startsWith(id + ":")).forEach(k => s.delete(k)); });
}

export const getText = (pid, rid) => tx("texts", "readonly", s => s.get(`${pid}:${rid}`)).then(t => t || "");
export const putText = (pid, rid, text) => tx("texts", "readwrite", s => s.put(text, `${pid}:${rid}`));
// Record IDs with a stored text in this project.
export const textRids = pid => tx("texts", "readonly", s => s.getAllKeys(IDBKeyRange.bound(`${pid}:`, `${pid}:￿`)))
  .then(keys => (keys || []).map(k => String(k).slice(pid.length + 1)));

// Write one full-text entry straight into the saved project (read and write in one transaction). Reading a
// folder of PDFs takes minutes; the entry must not depend on the page or project still being open when it ends.
export async function setFulltext(pid, rid, meta) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction("projects", "readwrite"), s = t.objectStore("projects");
    const g = s.get(pid);
    g.onsuccess = () => { const p = g.result; if (p) { (p.fulltext ||= {})[rid] = meta; p.updated = new Date().toISOString(); s.put(p, pid); } };
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}

// Import a project file. Embedded full texts (demo files) are moved to the text store.
export async function importProject(obj, { overwrite = true } = {}) {
  if (obj.format !== FORMAT) throw new Error("Not a project file (format must be 'srp-project')");
  const p = normalize(structuredClone(obj));
  if (!overwrite && (await loadProject(p.id))) p.id = `${p.id}-${Date.now().toString(36)}`;
  for (const [rid, ft] of Object.entries(p.fulltext || {})) {
    if (ft.text) { await putText(p.id, rid, ft.text); ft.chars = ft.text.length; delete ft.text; }
  }
  await saveProject(p);
  return p;
}

// Update an existing project from a newer file of the same project (e.g. a rebuilt project with more full
// texts) without losing work done in the browser: human decisions, verified cells, notes, edited protocol,
// criteria and form stay; records, full texts and model runs from the file are added or updated.
// setup: true takes the file's setup as well (extraction form, core rule and instructions, criteria, question), e.g. when the
// review team changed the form; decisions and extracted values stay, stored per record and field.
export function mergeProject(cur, inc, { setup = false } = {}) {
  const out = structuredClone(cur);
  const keep = ["duplicate_of", "dup_manual", "dup_rule"];
  const byRid = new Map(out.records.map(r => [r.rid, r]));
  for (const r of inc.records || []) {
    const old = byRid.get(r.rid);
    if (!old) { out.records.push(structuredClone(r)); continue; }
    const kept = Object.fromEntries(keep.filter(k => old.dup_manual && k in old).map(k => [k, old[k]]));
    Object.assign(old, structuredClone(r), kept);
  }
  out.fulltext = { ...(out.fulltext || {}), ...(inc.fulltext || {}) };
  for (const layer of ["human", "human_ft"]) {
    out.screening[layer] = { ...(inc.screening?.[layer] || {}), ...(out.screening[layer] || {}) };
  }
  out.screening.runs = { ...(inc.screening?.runs || {}), ...(out.screening.runs || {}) };
  out.extraction.runs = { ...(out.extraction.runs || {}), ...(inc.extraction?.runs || {}) };
  if (!out.extraction.fields?.length) Object.assign(out.extraction, { fields: inc.extraction?.fields || [], core_rule: inc.extraction?.core_rule, core_until_year: inc.extraction?.core_until_year });
  else {
    // Form fields the file has and this project lacks (e.g. items added to the protocol) are added after the field that
    // precedes them in the file; fields already here keep your edits.
    const have = new Set(out.extraction.fields.map(f => f.id));
    let prev = null;
    for (const f of inc.extraction?.fields || []) {
      if (!have.has(f.id)) {
        const at = prev ? out.extraction.fields.findIndex(x => x.id === prev) + 1 : 0;
        out.extraction.fields.splice(at > 0 ? at : (prev ? out.extraction.fields.length : 0), 0, structuredClone(f));
        have.add(f.id);
      }
      prev = f.id;
    }
  }
  if (!out.extraction.instructions) out.extraction.instructions = inc.extraction?.instructions || "";
  const ids = new Set(out.criteria.map(c => c.id));
  for (const c of inc.criteria || []) if (!ids.has(c.id)) out.criteria.push(structuredClone(c));
  if (!out.protocol.question) out.protocol = structuredClone(inc.protocol || out.protocol);
  out.dedup_distinct = [...new Set([...(out.dedup_distinct || []), ...(inc.dedup_distinct || [])])];
  if (setup) {
    if (inc.extraction?.fields?.length) Object.assign(out.extraction, structuredClone({ fields: inc.extraction.fields, core_rule: inc.extraction.core_rule, core_until_year: inc.extraction.core_until_year, instructions: inc.extraction.instructions || out.extraction.instructions }));
    if (inc.criteria?.length) out.criteria = structuredClone(inc.criteria);
    if (inc.protocol?.question) out.protocol.question = inc.protocol.question;
  }
  return out;
}

// What differs between this project's setup and a file's: [] when the same (used to ask before taking it over).
export function setupDifferences(cur, inc) {
  const ids = l => (l || []).map(x => `${x.id}\u0000${x.label}\u0000${x.description || ""}`).join("\n");
  const d = [];
  if (inc.extraction?.fields?.length && ids(cur.extraction?.fields) !== ids(inc.extraction.fields)) d.push(`extraction form: ${cur.extraction?.fields?.length || 0} items here, ${inc.extraction.fields.length} in the file`);
  if (inc.criteria?.length && ids(cur.criteria) !== ids(inc.criteria)) d.push(`criteria: ${cur.criteria?.length || 0} here, ${inc.criteria.length} in the file`);
  if (inc.protocol?.question && cur.protocol?.question && inc.protocol.question !== cur.protocol.question) d.push("the review question");
  return d;
}

export async function updateProjectFromFile(obj, opts = {}) {
  const cur = await loadProject(obj.id);
  if (!cur) return importProject(obj);
  const inc = normalize(structuredClone(obj));
  for (const [rid, ft] of Object.entries(inc.fulltext || {})) {
    if (ft.text) { await putText(cur.id, rid, ft.text); ft.chars = ft.text.length; delete ft.text; }
  }
  const merged = mergeProject(cur, inc, opts);
  await saveProject(merged);
  return merged;
}

export async function exportProject(p, { withTexts = false } = {}) {
  const out = structuredClone(p);
  try { const { getVersion } = await import("./version.js"); out.exported = { at: new Date().toISOString(), sieve: await getVersion() }; } catch { /* outside the app */ }
  if (withTexts) for (const rid of Object.keys(out.fulltext || {})) out.fulltext[rid].text = await getText(p.id, rid);
  return JSON.stringify(out, null, 1);
}

// ------------------------------------------------------------------ settings
const SKEY = "srp-settings";
export const DEFAULT_SETTINGS = {
  // The first backend is the default: copy-paste needs no key, GPU or install.
  backends: [
    { id: "chat", label: "Copy-paste to ChatGPT", kind: "manual", chat: "chatgpt", batch: 5 },
    { id: "openai", label: "OpenAI API", kind: "openai", model: "", apiKey: "", concurrency: 2 },
    { id: "claude", label: "Claude API", kind: "anthropic", model: "claude-opus-5-5", apiKey: "", effort: "medium", concurrency: 2 },
  ],
  activeBackend: "chat",
  email: "",
  ncbiKey: "",
  localUrl: "http://127.0.0.1:8765",
};
export function getSettings() {
  try { return migrateSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SKEY) || "{}") }); }
  catch { return { ...DEFAULT_SETTINGS }; }
}

// Model names that earlier versions of Sieve filled in by themselves. A browser that still has one saved
// never chose it: clear it, so the current model list (Load available models) decides instead.
const OLD_DEFAULTS = { openai: ["gpt-5.5"] };
export function migrateSettings(s) {
  for (const b of s.backends || []) {
    if ((OLD_DEFAULTS[b.kind] || []).includes(b.model) && !b.modelChosen) { b.model = ""; b.models = []; b.modelsDate = ""; }
  }
  return s;
}
export function setSettings(s) { localStorage.setItem(SKEY, JSON.stringify(s)); }
