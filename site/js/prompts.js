// The single source of truth for every LLM task: prompt text + JSON schema.
// The same builders feed the API backends, the copy-paste chat panel and the job files for
// the Python runner (Colab / local GPU), so results from all routes are comparable.
import { PURPOSES } from "./review-plan.js";

export const DECISIONS = ["Include", "Exclude", "Exclude, but save for snowballing", "Unclear"];
// The "checks" instruction is here, not only in the schema: local servers (vLLM, Ollama) enforce a schema without showing
// its descriptions to the model, which then fills the field with filler. The system text is not part of the answer
// fingerprints (scanKeys), so recorded answers still replay.
export const SYSTEM_SCREEN = "You are a careful systematic-review screening assistant. You screen papers against fixed eligibility criteria and return ONLY JSON matching the requested schema. Start with \"checks\": for every criterion one short line with the deciding fact copied from the source and whether it meets the criterion (e.g. \"[design] 11 patients; more than 10: Yes\"; compare numbers carefully). Only then judge each criterion; the decision comes last and follows from the criteria.";
// With evidence per criterion (full-text screening): each criterion carries its own quote and reason, written before
// its answer, so every judgement can be checked against the paper like an extracted value.
export const SYSTEM_SCREEN_EVIDENCE = "You are a careful systematic-review screening assistant. You screen papers against fixed eligibility criteria and return ONLY JSON matching the requested schema. For every criterion, first copy the deciding passage verbatim from the source (\"quote\", at most 40 words; \"\" if the source says nothing about it), then say in one short line what it shows (\"reason\"; compare numbers carefully), and only then answer Yes, No or Unclear. No quote means the source does not show it: answer Unclear, not Yes. A quote is always copied from the source, never your own words; for something the whole text shows (such as its language), copy a short sentence of it. The decision comes last and follows from the criteria.";
export const SYSTEM_EXTRACT = "You are a careful systematic-review data-extraction assistant. You extract only what the paper reports, with short verbatim quotes as evidence, and return ONLY JSON matching the requested schema.";
export const SYSTEM_SEARCH = "You are an expert information specialist who builds and peer-reviews (PRESS) systematic search strategies. Return ONLY JSON matching the requested schema.";

const str = (description) => (description ? { type: "string", description } : { type: "string" });
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items) => ({ type: "array", items });
const batch = (item) => obj({ results: arr(item) });

// ------------------------------------------------------------------ source material
// Fit a full text into the prompt budget without losing the results: the reference list is dropped,
// and a text that is still too long keeps its beginning (abstract, methods) plus the paragraphs with the
// most results content (metric names, numbers, tables), in their original order, gaps marked "[…]".
const RESULT_WORDS = /\b(precision|recall|f1|f-?score|f-?measure|auroc|auc|roc|sensitivity|specificity|ppv|npv|accuracy|kappa|micro|macro|table)\b/gi;
// focus: optional extra words (e.g. from the eligibility criteria) whose paragraphs and table rows are kept first.
export function fitText(text, max, focus = null) {
  let t = String(text || "");
  const refs = [...t.matchAll(/\n\s*(references|bibliography|literature cited|reference list)\s*\n/gi)].pop();
  if (refs && refs.index > t.length * 0.5) t = `${t.slice(0, refs.index)}\n[reference list omitted]`;
  if (t.length <= max) return t;
  // A block longer than the whole budget could never be kept: a PDF's text has no blank lines, so it was one block and
  // the excerpt came out empty (found in a review we checked: the model saw no text of any paper from a PDF). Such a block is
  // cut into runs of lines; texts with paragraphs are fitted exactly as before.
  const paras = t.split(/\n\s*\n/).flatMap(s => (s.length <= max ? [s] : lineRuns(s, 1500)));
  const keep = new Set();
  let used = 0, i = 0;
  for (; i < paras.length && used + paras[i].length + 2 <= max * 0.45; i++) { keep.add(i); used += paras[i].length + 2; }
  // Focus words count by rarity in this text (a word in most paragraphs, like "patients", adds little; "bacteria" in
  // three paragraphs adds much), and paragraphs rank by density, so a short table row with the answer beats a long
  // paragraph that merely repeats common words.
  const hits = s => (focus ? (s.match(focus) || []).map(w => w.toLowerCase()) : []);
  const df = new Map();
  for (const s of paras) for (const w of new Set(hits(s))) df.set(w, (df.get(w) || 0) + 1);
  const idf = w => Math.log((paras.length + 1) / ((df.get(w) || 0) + 1));
  const score = s => (s.match(RESULT_WORDS) || []).length * 3 + hits(s).reduce((sum, w) => sum + idf(w) * 2, 0) + (s.match(/\d+(?:\.\d+)?\s*%|\b0\.\d{2,}\b/g) || []).length;
  // Without focus words the ranking is the original one (by score), so every prompt, and its recorded answer, stays the same.
  const ranked = paras.map((s, k) => ({ k, s, n: score(s) })).filter(x => x.k >= i && x.n > 0)
    .map(x => ({ ...x, d: focus ? x.n / Math.sqrt(x.s.length + 40) : x.n })).sort((a, b) => b.d - a.d || a.k - b.k);
  for (const x of ranked) { if (used + x.s.length + 2 > max) continue; keep.add(x.k); used += x.s.length + 2; }
  const ks = [...keep].sort((a, b) => a - b);
  return ks.map((k, j) => (j && k !== ks[j - 1] + 1 ? "[…]\n\n" : "") + paras[k]).join("\n\n");
}

// Consecutive lines grouped into runs of about `size` characters (a line longer than that is cut at a sentence end).
function lineRuns(s, size) {
  const lines = s.split("\n").flatMap(l => { const out = []; while (l.length > size) { let k = l.lastIndexOf(". ", size); if (k < size / 2) k = size; out.push(l.slice(0, k + 1)); l = l.slice(k + 1); } return [...out, l]; });
  const runs = []; let cur = "";
  for (const l of lines) { if (cur && cur.length + l.length + 1 > size) { runs.push(cur); cur = ""; } cur = cur ? `${cur}\n${l}` : l; }
  if (cur) runs.push(cur);
  return runs;
}

// The full texts behind the excerpts in recent prompts, so a call to a model with a small context window can
// shorten just the excerpts (llm.js fitToContext) while the prompt, and its fingerprint, stay the same everywhere else.
const excerpts = new Map();
function rememberExcerpt(fitted, text) {
  excerpts.delete(fitted); excerpts.set(fitted, text);
  while (excerpts.size > 64) excerpts.delete(excerpts.keys().next().value);
}
export const excerptsIn = prompt => [...excerpts].filter(([fitted]) => fitted.length > 400 && prompt.includes(fitted));

export function sourceBlock(rec, text = "", maxChars = 16000) {
  const lines = [
    `PAPER_ID: ${rec.rid}`,
    `TITLE: ${rec.title || ""}`,
    rec.year && `YEAR: ${rec.year}`,
    rec.authors && `AUTHORS: ${String(rec.authors).slice(0, 300)}`,
    rec.journal && `JOURNAL: ${rec.journal}`,
    rec.affiliation && `FIRST AUTHOR AFFILIATION: ${String(rec.affiliation).slice(0, 300)}`,
    rec.doi && `DOI: ${rec.doi}`,
    `ABSTRACT: ${rec.abstract || "(no abstract available)"}`,
  ];
  if (text) { const fitted = fitText(text, maxChars); rememberExcerpt(fitted, text); lines.push(`FULL_TEXT_EXCERPT: ${fitted}`); }
  return lines.filter(Boolean).join("\n");
}

// ------------------------------------------------------------------ screening
export function screeningSchema(project, { evidence = false } = {}) {
  const ids = project.criteria.map(c => c.id);
  const decisions = project.criteria.some(c => c.fail_decision === DECISIONS[2]) ? DECISIONS : DECISIONS.filter(d => d !== DECISIONS[2]);
  // Evidence per criterion: quote, reason, then the answer (in that order, so the model reads before it judges).
  if (evidence) return obj({
    id: str("PAPER_ID exactly as given"),
    criteria: obj(Object.fromEntries(ids.map(id => [id, obj({
      quote: str("The deciding passage, verbatim from the source (<= 40 words); '' if the source says nothing about this criterion"),
      reason: str("One short line: what the quote shows for this criterion"),
      answer: { type: "string", enum: ["Yes", "No", "Unclear"] } })]))),
    decision: { type: "string", enum: decisions },
    primary_exclusion_reason: str("Single main reason; 'N/A' if included"),
    screening_note: str(),
    needs_human_review: { type: "boolean" },
  });
  // Order matters: models write the fields in this order, so the facts ("checks") come before the judgements and the
  // decision comes last. With the decision first, a model commits before it has reasoned (reproduction of Langford
  // 2020: "12 patients ... not more than 10", then "Wait, 12 is more than 10" after the No was already written).
  return obj({
    id: str("PAPER_ID exactly as given"),
    checks: str("Before judging: one short line per criterion with the deciding fact from the source and whether it meets the criterion, e.g. '[design] 12 patients; more than 10: Yes'"),
    criteria: obj(Object.fromEntries(ids.map(id => [id, { type: "string", enum: ["Yes", "No", "Unclear"] }]))),
    failed_criteria: arr(obj({ criterion: { type: "string", enum: ids }, evidence_quote: str("<= 25 words, verbatim from the source"), interpretation: str() })),
    decision: { type: "string", enum: decisions },
    primary_exclusion_reason: str("Single main reason; 'N/A' if included"),
    eligibility_evidence: str("If included: one short paragraph with short verbatim quotes per criterion; otherwise ''"),
    screening_note: str(),
    needs_human_review: { type: "boolean" },
  });
}

// The decision follows from the criteria by the rule the prompt states (SCREEN_RULES); a model's own decision field is
// not trusted when it disagrees. Returns the decision and, if the model's differed, what it said.
// A "No" needs evidence: a No the model could not back with a quote from the source (its quote is empty or the
// "No direct quote available" placeholder) counts as Unclear for the decision, so the record goes to a person instead
// of being excluded on something the source does not report. The model's own answers stay as they are; the criteria
// so treated are returned in "unsupported". Found in the Modi 2024 reproduction (2026-12-22): "dataset not stated"
// answered No in abstracts excluded included studies. A No without any quote field (older answers) is kept.
export const NO_QUOTE = "No direct quote available in provided source material.";
export function unsupportedNo(json, id) {
  if (json?.evidence?.[id]) return !json.evidence[id].quote;
  const f = (json?.failed_criteria || []).find(x => x?.criterion === id);
  return !!f && (!String(f.evidence_quote || "").trim() || /^no direct quote/i.test(String(f.evidence_quote).trim()));
}
// A criterion marked full_text_only (an abstract rarely reports it, such as whether a dataset can be obtained) does
// not count at title/abstract: there it can neither exclude a record nor keep it from Include. Cochrane Handbook
// v6.5.1, ch. 4, 4.6.3: at title/abstract "remove obviously irrelevant reports (authors should generally be
// over-inclusive at this stage)". The criteria so left out, if the model answered No or Unclear, are in "deferred".
export function decisionFromCriteria(project, json, { stage = "ft" } = {}) {
  json = normalizeScreening(project, json);
  const later = stage === "ta" ? project.criteria.filter(c => c.full_text_only) : [];
  const judged = project.criteria.filter(c => !later.includes(c)).map(c => [c, json?.criteria?.[c.id]]);
  const deferred = later.filter(c => json?.criteria?.[c.id] && json.criteria[c.id] !== "Yes").map(c => c.id);
  if (!json?.criteria || judged.some(([, v]) => !["Yes", "No", "Unclear"].includes(v))) return { decision: json?.decision, changed: null };
  const unsupported = judged.filter(([c, v]) => v === "No" && unsupportedNo(json, c.id)).map(([c]) => c.id);
  const no = judged.find(([c, v]) => v === "No" && !unsupported.includes(c.id));
  const decision = no ? (no[0].fail_decision === DECISIONS[2] ? DECISIONS[2] : "Exclude") : judged.every(([, v]) => v === "Yes") ? "Include" : "Unclear";
  const said = String(json.decision || "");
  const same = said.toLowerCase().startsWith(decision.toLowerCase().slice(0, 4)) && (decision !== "Exclude" || !/snowball/i.test(said));
  return { decision, changed: same ? null : said, ...(unsupported.length && { unsupported }), ...(deferred.length && { deferred }) };
}

// The run a screening answer is stored in: a run's name comes from the model route, so the same model at the other stage
// would land in the title/abstract run and replace its answers. Each stage gets its own run ("<name>-ft").
// Found in the Modi 2024 reproduction (2026-12-22).
export const stageRunId = (runs, id, stage) => runs?.[id] && (runs[id].stage || "ta") !== stage ? `${id}-${stage}` : id;

export function canonDecision(d) {
  const s = String(d || "").toLowerCase();
  return s.startsWith("incl") ? "Include" : s.includes("snowball") ? DECISIONS[2] : s.startsWith("excl") ? "Exclude" : "Unclear";
}

// After a criterion's full_text_only changes: the stored title/abstract decisions derived again from the stored answers
// (no new model calls). The model's own decision stays in model_decision when it differs. Returns how many changed.
export function rederiveScreening(project) {
  let n = 0;
  for (const run of Object.values(project.screening?.runs || {})) {
    if ((run.stage || "ta") !== "ta") continue;
    for (const [rid, r] of Object.entries(run.results || {})) {
      if (!r || r._error || !r.criteria) continue;
      const said = r.model_decision ?? r.decision;
      const d = decisionFromCriteria(project, { ...r, decision: said }, { stage: "ta" });
      const { model_decision, unsupported_no, deferred, ...rest } = r;
      const next = { ...rest, decision: canonDecision(d.decision), ...(d.changed && { model_decision: d.changed }), ...(d.unsupported && { unsupported_no: d.unsupported }), ...(d.deferred && { deferred: d.deferred }) };
      if (next.decision !== r.decision) n++;
      run.results[rid] = next;
    }
  }
  return n;
}

// A model's title/abstract answer given while the record had no abstract was made on the title alone. When the abstract
// arrives later, those answers are removed so "not yet screened" picks the records up again; decisions by people stay.
export function forgetTitleOnly(project, rids) {
  const set = new Set(rids);
  let n = 0;
  for (const run of Object.values(project.screening?.runs || {})) {
    if ((run.stage || "ta") !== "ta") continue;
    for (const rid of Object.keys(run.results || {})) if (set.has(rid)) { delete run.results[rid]; n++; }
  }
  return n;
}

// An answer with evidence per criterion ({quote, reason, answer}) is also written in the form the rest of Sieve reads:
// criteria {id: answer}, failed_criteria (No and Unclear, with their quotes), eligibility_evidence (quotes, if all are
// Yes) and checks. The quote and reason per criterion stay in "evidence". Other answers are returned as they are.
export function normalizeScreening(project, json) {
  const c = json?.criteria;
  if (!c || typeof c !== "object" || !Object.values(c).some(v => v && typeof v === "object")) return json;
  const flat = {}, evidence = {};
  for (const [id, v] of Object.entries(c)) {
    const o = v && typeof v === "object" ? v : { answer: v };
    flat[id] = o.answer;
    evidence[id] = { quote: String(o.quote || "").trim(), reason: String(o.reason || "").trim() };
  }
  const label = id => project.criteria.find(x => x.id === id)?.label || id;
  const ids = Object.keys(flat), allYes = ids.length && ids.every(id => flat[id] === "Yes");
  return { ...json, criteria: flat, evidence,
    checks: ids.map(id => `[${id}] ${evidence[id].reason}: ${flat[id]}`).join("\n"),
    failed_criteria: ids.filter(id => flat[id] === "No" || flat[id] === "Unclear").map(id => ({ criterion: id,
      evidence_quote: evidence[id].quote || NO_QUOTE, interpretation: evidence[id].reason })),
    eligibility_evidence: allYes ? ids.filter(id => evidence[id].quote).map(id => `${label(id)}: “${evidence[id].quote}”`).join("; ") : "" };
}

function criteriaText(project) {
  return project.criteria.map((c, i) => `${i + 1}. [${c.id}] ${c.label}: ${c.description}${c.fail_decision === DECISIONS[2] ? ` (if this fails: decision "${DECISIONS[2]}")` : ""}`).join("\n");
}

const SCREEN_RULES = `General rules:
- Judge each criterion as Yes / No / Unclear from the source material only.
- decision: Include only if every criterion is Yes. If any criterion is No, exclude (use the decision named in that criterion if given). If none is No but some are Unclear, use "Unclear" and set needs_human_review=true.
- failed_criteria: only criteria that are No or Unclear, each with a SHORT verbatim quote (<= 25 words) copied from the source. If there is no exact quote, write "No direct quote available in provided source material." and set needs_human_review=true.
- Be transparent when only the title/abstract is available.`;

const SCREEN_RULES_EVIDENCE = `General rules:
- For each criterion: quote the deciding passage verbatim from the source (<= 40 words), give the reason in one short line, then answer Yes / No / Unclear from the source material only.
- No passage about a criterion: quote "" and answer Unclear (not Yes).
- A quote is copied from the source, never written in your own words. For something the whole text shows (such as its language), copy a short sentence of it.
- decision: Include only if every criterion is Yes. If any criterion is No, exclude (use the decision named in that criterion if given). If none is No but some are Unclear, use "Unclear" and set needs_human_review=true.
- Be transparent when only the title/abstract is available.`;

export function screeningPrompt(project, items, { attachments = false, evidence = false } = {}) {
  const p = project.protocol;
  const many = items.length > 1;
  return `${many ? `Screen the ${items.length} papers below` : "Screen the paper below"} for a ${p.review_type || "systematic"} review.

Review question: ${p.question || "(see criteria)"}${p.purpose ? `\nReview purpose: ${PURPOSES.find(x => x.id === p.purpose)?.label || p.purpose}` : ""}

Eligibility criteria:
${criteriaText(project)}

${evidence ? SCREEN_RULES_EVIDENCE : SCREEN_RULES}
${project.screening_rules ? `\nReview-specific rules:\n${project.screening_rules}\n` : ""}${attachments ? "\nThe full texts are attached as PDF files; each file name starts with the PAPER_ID. Use them in addition to the metadata below.\n" : ""}
${many ? `Return JSON {"results": [...]} with one object per paper, in the same order` : "Return one JSON object"} with exactly these keys: ${evidence
    ? `id, criteria{${project.criteria.map(c => c.id).join(", ")}} (each {quote, reason, answer}), decision, primary_exclusion_reason, screening_note, needs_human_review.`
    : `id, decision, criteria{${project.criteria.map(c => c.id).join(", ")}}, failed_criteria[{criterion, evidence_quote, interpretation}], primary_exclusion_reason, eligibility_evidence, screening_note, needs_human_review.`}

${items.map(it => `=== PAPER ===\n${it.source}`).join("\n\n")}`;
}

export const screeningBatchSchema = (project, opt) => batch(screeningSchema(project, opt));

// ------------------------------------------------------------------ extraction
export function applicableFields(project, rec) {
  const ex = project.extraction;
  const until = Number(ex.core_until_year || 0);
  if (until && Number(rec.year) && Number(rec.year) <= until) return ex.fields.filter(f => f.core);
  return ex.fields;
}

// Bibliographic fields (DOI, first author, publication year, title) come from the record, not from a model:
// they are filled for every paper (also under the core-only rule) and left out of the prompt.
// Papers without a DOI (e.g. AMIA proceedings) get their PMID or link.
function firstAuthorEtAl(authors) {
  const list = String(authors || "").replace(/\.$/, "").split(/;|,(?=\s*[A-Z][\w'-]+ [A-Z]{1,4}\b)/).map(s => s.trim()).filter(Boolean);
  return list.length ? `${list[0]}${list.length > 1 ? " et al." : ""}` : "";
}
const RECORD_FIELDS = [
  [/^doi$/i, r => r.doi || (r.pmid ? `PMID ${r.pmid}` : r.link || "")],
  [/^(auteur|author|first author|eerste auteur)/i, r => firstAuthorEtAl(r.authors)],
  [/^(publicatiejaar|publication year|year|jaar)$/i, r => String(r.year || "")],
  [/^(title|titel)$/i, r => r.title || ""],
];
export function recordValue(field, rec) {
  const hit = RECORD_FIELDS.find(([re]) => re.test(String(field.label || "").trim()) || re.test(String(field.id || "")));
  return hit && rec ? hit[1](rec) : null;
}
export const isRecordField = f => RECORD_FIELDS.some(([re]) => re.test(String(f.label || "").trim()) || re.test(String(f.id || "")));
export const modelFields = fields => fields.filter(f => !isRecordField(f));

export function extractionSchema(fields) {
  return obj({
    id: str("PAPER_ID exactly as given"),
    fields: obj(Object.fromEntries(fields.map(f => [f.id, obj({ value: str(), quote: str("short verbatim quote supporting the value, or ''") })]))),
    notes: str(),
  });
}

function fieldText(f, markCore) {
  const bits = [`- ${f.id}${markCore && f.core ? " *" : ""}: ${f.label}`];
  if (f.description && f.description !== f.label) bits.push(` — ${f.description}`);
  if (f.type === "number") bits.push(" (number as reported, e.g. 0.82 or 82%)");
  if (f.type === "yesno") bits.push(" (Yes / No)");
  if (f.options?.length) bits.push(f.type === "enum" ? ` (choose from: ${f.options.join(" | ")}; several allowed, separated by '; ')` : ` (e.g. ${f.options.join(", ")})`);
  if (f.group) bits.push(` [${f.group}]`);
  return bits.join("");
}

export function extractionPrompt(project, items, fields, { attachments = false } = {}) {
  const many = items.length > 1;
  const markCore = items.some(it => it.coreOnly);
  return `Extract data from ${many ? `the ${items.length} included papers below` : "the included paper below"} for a ${project.protocol.review_type || "systematic"} review.

Review question: ${project.protocol.question || ""}${project.protocol.purpose ? `\nReview purpose: ${PURPOSES.find(x => x.id === project.protocol.purpose)?.label || project.protocol.purpose}` : ""}

Fields to extract (use the field id as JSON key):
${fields.map(f => fieldText(f, markCore)).join("\n")}

Rules:
- Extract only what the paper reports. Use "NR" when not reported and "NA" when not applicable.
- Give a short verbatim quote (<= 30 words) for every value that is not NR/NA.
- Several values for one field: separate them with "; ".
${markCore ? '- Papers marked CORE_ONLY: yes need only the fields marked *; give the other fields the value "NA".\n' : ""}${project.extraction.instructions ? `- ${project.extraction.instructions}\n` : ""}${attachments ? "\nThe full texts are attached as PDF files; each file name starts with the PAPER_ID. Prefer the full text over the abstract.\n" : ""}
${many ? `Return JSON {"results": [...]} with one object per paper` : "Return one JSON object"}: {"id": PAPER_ID, "fields": {field_id: {"value": ..., "quote": ...}, ...}, "notes": ...}.

${items.map(it => `=== PAPER ===\n${it.coreOnly ? "CORE_ONLY: yes\n" : ""}${it.source}`).join("\n\n")}`;
}

export const extractionBatchSchema = fields => batch(extractionSchema(fields));

// ------------------------------------------------------------------ search assistance
export const searchBlocksSchema = obj({
  blocks: arr(obj({ label: str(), role: { type: "string", enum: ["include", "exclude"] }, terms: arr(str("one PubMed term, e.g. \"machine learning\"[tiab] or Artificial Intelligence[Mesh]")) })),
  notes: str(),
});

export function searchFromProtocolPrompt(project) {
  const p = project.protocol;
  return `Draft a PubMed search strategy for this review as concept blocks.

Review question: ${p.question}
${p.elements.filter(e => e.text).map(e => `${e.label}: ${e.text}`).join("\n")}
${project.criteria.length ? `\nEligibility criteria:\n${criteriaText(project)}\n` : ""}
Rules:
- One block per concept that every relevant record must match (combined with AND). Add exclusion blocks (role "exclude") for publication types such as reviews/editorials only if the criteria exclude them.
- Each term is one line of PubMed syntax: "phrase"[tiab], word*[tiab], Heading[Mesh], word[ti].
- For "X near Y" ideas you may use the macro NEAR/4(a | b | c ; x | y | z)[tiab].
- Prefer specific vocabulary over generic words that cause noise (e.g. avoid bare "integration*" or "model*").
Return JSON {"blocks": [{"label", "role", "terms": [...]}], "notes": "..."}.`;
}

export const suggestSchema = obj({
  suggestions: arr(obj({ block: str("label of the block to change"), action: { type: "string", enum: ["add", "remove"] }, term: str("PubMed syntax"), reason: str() })),
  notes: str(),
});

export function suggestTermsPrompt(project, blocks, missed, stats) {
  return `Help me tune a PubMed search string. Recall is measured on a validation set of known relevant articles.

Review question: ${project.protocol.question}

Current concept blocks (AND between include blocks, NOT for exclude blocks):
${blocks.filter(b => b.enabled !== false).map(b => `## ${b.label} (${b.role || "include"})\n${b.terms.join("\n")}`).join("\n\n")}

${stats ? `Current result: ${stats}\n` : ""}
Validation articles the string MISSES (with the blocks they fail):
${missed.length ? missed.map(m => `- PMID ${m.pmid}: ${m.title}\n  fails: ${m.fails.join(", ") || "?"}\n  MeSH: ${(m.mesh || []).join("; ")}\n  abstract: ${(m.abstract || "").slice(0, 700)}`).join("\n") : "(none — focus on removing noise without losing recall)"}

Suggest specific terms to add (to recover the missed articles) or to remove (to cut noise). Avoid generic words. Return JSON {"suggestions": [{"block", "action", "term", "reason"}], "notes"}.`;
}

export const titleJudgeSchema = batch(obj({ id: str(), judgement: { type: "string", enum: ["yes", "maybe", "no"] }, reason: str() }));

export function titleJudgePrompt(project, recs) {
  return `Quick precision check of a search result. Judge each title only: "yes" = likely eligible, "maybe" = unclear, "no" = clearly not eligible.

Review question: ${project.protocol.question}
${project.criteria.length ? `Criteria:\n${criteriaText(project)}\n` : ""}
Return JSON {"results": [{"id", "judgement", "reason"}]} for every title.

${recs.map(r => `${r.pmid}: ${r.title}`).join("\n")}`;
}

export const protocolSchema = obj({
  question: str(),
  elements: arr(obj({ key: str("P, I, C, O, or Co, S, ..."), label: str(), text: str() })),
  criteria: arr(obj({ label: str(), description: str() })),
  notes: str(),
});

export function protocolFromDocPrompt(docText) {
  return `Read this research document (protocol, PICO form, proposal or ticket) and draft the review protocol fields: the review question, the PICO (or PICo/SPIDER) elements, and eligibility criteria that a screener can apply to a title/abstract. Keep the document's language for the labels if it is not English, but write criteria in English.
Return JSON {"question", "elements": [{"key", "label", "text"}], "criteria": [{"label", "description"}], "notes"}.

=== DOCUMENT ===
${docText.slice(0, 30000)}`;
}

// ------------------------------------------------------------------ load a document
// Reads a ticket / protocol / PICO form / proposal and returns everything Sieve can fill in.
const DBS = ["medline", "embase", "wos", "psycinfo", "acm", "cochrane"];   // = Object.keys(TARGETS) in strategy.js
export const documentImportSchema = obj({
  question: str("the review question(s) as written; empty if absent"),
  elements: arr(obj({ label: { type: "string", enum: ["Population", "Intervention", "Comparison", "Outcome", "Context", "Concept", "Design"] }, text: str() })),
  criteria: arr(obj({ label: str("short label"), description: str("what must be true, decidable from title/abstract"), fail_decision: { type: "string", enum: ["Exclude", "Exclude, but save for snowballing"] } })),
  known_articles: arr(obj({ pmid: str("digits only, or empty"), doi: str("or empty"), title: str("or empty") })),
  strategies: arr(obj({
    name: str("the heading above the table, e.g. 'V2 – MEDLINE via Ovid'"),
    database: str("database/platform the lines are written for, e.g. 'MEDLINE (Ovid)'"),
    lines: arr(obj({ n: { type: "integer", description: "line number; 0 for a note row without a search" }, label: str("concept / row label"), query: str("the search EXACTLY as written"), count: str("number of results if given, else empty") })),
  })),
  notes: str("open questions, inconsistencies (e.g. line references that do not add up), and anything you could not place"),
});

export function documentImportPrompt(docText, name) {
  return `Read this research document (search ticket, protocol, PICO form or proposal) and extract what a systematic-review workspace needs. Copy; do not invent.

Rules:
- question: the review/research question(s) exactly as written (all sub-questions).
- elements: PICO / PICo / PCC elements only if the document states or clearly implies them.
- criteria: eligibility criteria a screener can apply to a title/abstract, derived from the document (inclusion and exclusion). Use "Exclude, but save for snowballing" for reviews that should be mined for references.
- known_articles: articles the authors name as relevant (seed/validation articles, key references). Copy PMIDs and DOIs exactly; NEVER guess a PMID.
- strategies: every numbered search strategy / search table. One entry per table, every row a line, the query copied EXACTLY (keep the database syntax, quotes and brackets). If rows have no explicit numbers, number them in order the way the combination lines (e.g. "1 or 2", "13 not 17") expect, and mention doubtful numbering in notes. Tables with one row per database (translations) are also strategies: use the database name as label and n = row number.
- notes: inconsistencies you notice (typos such as a missing "or" between phrases, line references that do not match, unbalanced brackets).

Return JSON {"question", "elements", "criteria", "known_articles", "strategies", "notes"}.

=== DOCUMENT: ${name} ===
${docText.slice(0, 60000)}`;
}

// ------------------------------------------------------------------ translate a search strategy
export const translationSchema = obj({
  heading_map: arr(obj({ mesh: str("MeSH heading as used in the MEDLINE strategy"), embase: str("Emtree preferred term, empty if none"), psycinfo: str("APA Thesaurus preferred term, empty if none") })),
  databases: arr(obj({
    database: { type: "string", enum: DBS },
    lines: arr(obj({ n: { type: "integer" }, label: str(), query: str("ready to paste in this database") })),
    one_string: str("the complete final search as one string, ready to paste"),
    changes: str("what you changed compared to the draft and why"),
    checks: str("what the searcher must still verify in this database"),
  })),
  notes: str(),
});

export const DB_RULES = `Database rules:
- medline = MEDLINE via Ovid: exp Heading/, .ti,ab,kf., adjN, ? (0-1 char), # (1 char), * truncation, line numbers 1, 2, or/1-3.
- embase = Embase via Ovid: Emtree headings in lower case (exp heading/), .ti,ab,kw. (kw = author keywords), Embase publication types (.pt.) and Emtree terms for study types.
- wos = Web of Science Core Collection, Advanced Search: TS=, TI=, AB=, AK=, DT=, PY=; NEAR/n; $ (0-1 char), ? (1 char); history #1 AND #2. No subject headings.
- psycinfo = APA PsycInfo on EBSCOhost: DE "APA Thesaurus term" (explode = tick Explode, which writes out the narrower DE terms), TI, AB, KW field codes; Nn / Wn proximity; # (0-1 char), ? (1 char); history S1 AND S2; limiters for year/language/population (PO Human, PO Animal).
- acm = ACM Digital Library, Edit Query box: Title:(...), Abstract:(...), Keyword:(...); AND/OR/NOT in capitals; no subject headings; wildcards (* ?) are IGNORED inside quotes and not allowed at the start of a word; no search history (one string); proximity only as "word word"~n without wildcards; year via the date filter.
- cochrane = Cochrane Library Search Manager (CENTRAL): term:ti,ab,kw and (a OR b):ti,ab,kw; MeSH as [mh "Heading"] (exploded) or [mh ^"Heading"] (not exploded); phrases in quotes but no truncation inside quotes (use NEXT: (health NEXT behavio*)); * truncation, ? one character; NEAR/n; history #1 OR #2; no language limit; dates only as Search Limits (date added to the Cochrane Library).`;

export function translationPrompt(strategy, drafts, headings) {
  return `You are translating a systematic-review search strategy from MEDLINE (Ovid) to other databases. A rule-based translator already made a draft for each database, with warnings about what it could not translate. Check and improve each draft:
- keep the meaning and the recall of the source strategy; never drop a concept silently;
- map every MeSH heading to the best Emtree term and APA Thesaurus term (or say that none fits), and use those in Embase and PsycInfo;
- fix syntax that the draft got wrong for that database, and resolve the warnings where you can;
- keep the line structure where the database has a search history, so the searcher can record counts per line.

${DB_RULES}

=== SOURCE STRATEGY: ${strategy.name} (${strategy.database || "MEDLINE (Ovid)"}) ===
${strategy.lines.map(l => `${l.deferred ? "(no number)" : l.n} | ${l.label || ""} | ${l.query}${l.count ? ` | ${l.count} results` : ""}`).join("\n")}

=== SUBJECT HEADINGS IN THE STRATEGY ===
${headings.length ? headings.join("; ") : "(none)"}

${drafts.map(d => `=== DRAFT: ${d.target} (${d.label}) ===
${d.text}
One string: ${d.single.length > 6000 ? `${d.single.slice(0, 6000)}…` : d.single}
Warnings:
${d.warnings.map(w => `- ${w}`).join("\n") || "- none"}`).join("\n\n")}

Return JSON {"heading_map": [{"mesh", "embase", "psycinfo"}], "databases": [{"database", "lines": [{"n", "label", "query"}], "one_string", "changes", "checks"}], "notes"} with one entry per database: ${drafts.map(d => d.target).join(", ")}.`;
}
