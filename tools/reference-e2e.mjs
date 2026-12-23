#!/usr/bin/env node
// A published review done again in the Sieve app, step by step, in a Chrome window this script controls (with the
// extension), and measured against the review after every step: which of its included studies are still in.
// The reference review: docs/reproduction/reviews/<id>.json (criteria, full_route.blocks, extraction_items, included).
//
//   node tools/reference-e2e.mjs <review-id> --stage <stage> [--tag nuc] [--profile local/chrome-e2e-profile] [--spec <file>]
//        [--model-server http://localhost:18000] [--model gemma4-12b] [--context 32768] [--concurrency 8]
//
// --spec <file>: a review file kept elsewhere (private): the run and the report go next to it. Such a file
// may give records_files ([{file, kind: "ris"|"table"}], relative to it) instead of a search: imported through step 3's
// own "RIS file" / "CSV / Excel" buttons; project_file + project_id (setup imports that project through "Import project
// file" instead of making one); and screened_in (the studies the review kept at title/abstract).
//
// Stages, in order (each can be run again; a model run only does the records it has not done yet):
//   setup       the project: question, criteria, search blocks, extraction form; the model route (local server)
//   records     step 3: From PubMed, From Europe PMC, From OpenAlex (the step-2 search); duplicates linked by Sieve
//   abstracts   step 3: "Fetch N missing abstracts" (PubMed, Europe PMC); title-only model answers are removed by Sieve
//   tiab        step 6, title/abstract: the model screens every unscreened record
//   pdfs        step 5, "Add PDFs…": the PDFs the reviewers already have (spec pdf_dirs, relative to the spec file)
//   fulltext    step 5: "Find N automatically" (Europe PMC, PMC, Unpaywall, arXiv) for the records kept
//   ft          step 6, full text: the model screens the papers with a text, with a quote and reason per criterion
//   citations   citation search (OpenAlex and Europe PMC, Sieve's tool 4 code) from the included papers; new records into step 3.
//               Then run abstracts (if any are missing), tiab, fulltext and ft again: they take only the new records.
//   extraction  step 7: the model extracts the review's data items from the included papers
//   rob         step 7, Risk of bias: the model drafts the judgements with the tool in spec rob_tool (e.g. probastAI)
//   report      the comparison per stage, the flow (PRISMA) next to the review's, extraction against its tables
//
// Output: local/reference-<id>/run-<tag>/ (records, decisions and texts stay local) and
//         docs/reproduction/<id>.app-<tag>.md (the report: counts, recall, IDs; no text of papers).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { startSieveChrome, sleep, say } from "./lib/sieve-chrome.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0], STAGE = opt("stage", ""), TAG = opt("tag", "nuc");
const STAGES = ["setup", "records", "abstracts", "tiab", "pdfs", "fulltext", "ft", "citations", "extraction", "rob", "report"];
if (!ID || ID.startsWith("--") || !STAGES.includes(STAGE)) { console.error(`usage: node tools/reference-e2e.mjs <review-id> --stage ${STAGES.join("|")} (see the header)`); process.exit(1); }
const REPO = new URL("..", import.meta.url).pathname;
// --spec: a review file elsewhere (a private one stays private: its run and report go next to it, not into docs/)
const SPEC = opt("spec", "") ? resolve(opt("spec")) : join(REPO, `docs/reproduction/reviews/${ID}.json`);
const PRIVATE = !!opt("spec", "");
const ref = JSON.parse(await readFile(SPEC, "utf8"));
const PID = ref.project_id || `ref-${ID}-${TAG}`;   // project_id: a project file imported in setup keeps its own id
const OUT = PRIVATE ? join(dirname(SPEC), `run-${ID}-${TAG}`) : join(REPO, `local/reference-${ID}/run-${TAG}`);
const REPORT = PRIVATE ? join(OUT, "report.md") : join(REPO, `docs/reproduction/${ID}.app-${TAG}.md`);
await mkdir(OUT, { recursive: true });
const today = new Date().toISOString().slice(0, 10);
const logLine = async s => { say(s); await writeFile(join(OUT, "log.txt"), `${new Date().toISOString()} [${STAGE}] ${s}\n`, { flag: "a" }); };

// ------------------------------------------------------------------ matching the review's studies to records
const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const ndoi = d => String(d || "").toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").trim();
function matcher(records) {
  const byDoi = new Map(), byPmid = new Map(), byTitle = new Map();
  const byRid = new Map(records.map(r => [r.rid, r]));
  const rootOf = r => { let x = r; for (let i = 0; x.duplicate_of && byRid.get(x.duplicate_of) && i < 50; i++) x = byRid.get(x.duplicate_of); return x.rid; };
  for (const r of records) {
    const root = rootOf(r);
    if (r.doi) byDoi.set(ndoi(r.doi), root);
    if (r.pmid) byPmid.set(String(r.pmid), root);
    const t = norm(r.title).slice(0, 70); if (t.length > 25) byTitle.set(t, root);
  }
  return s => (s.doi && byDoi.get(ndoi(s.doi))) || (s.pmid && byPmid.get(String(s.pmid))) || byTitle.get(norm(s.title).slice(0, 70)) || null;
}

// ------------------------------------------------------------------ report (no Chrome)
if (STAGE === "report") {
  const f = join(OUT, "project.json");
  if (!existsSync(f)) { console.error(`no ${f}: run a stage first (each stage saves the project there)`); process.exit(2); }
  const p = JSON.parse(await readFile(f, "utf8"));
  const flow = existsSync(join(OUT, "flow.json")) ? JSON.parse(await readFile(join(OUT, "flow.json"), "utf8")) : null;
  const find = matcher(p.records);
  const runsOf = stage => Object.values(p.screening.runs).filter(r => (r.stage || "ta") === stage);
  const decide = (stage, rid) => { const ds = runsOf(stage).map(r => r.results?.[rid]).filter(x => x && !x._error).map(x => x.decision); if (!ds.length) return null;
    const s = new Set(ds.map(d => (/^incl/i.test(d) ? "Include" : /^excl/i.test(d) ? "Exclude" : "Unclear"))); return s.size === 1 ? [...s][0] : "Unclear"; };
  const kept = d => d === "Include" || d === "Unclear";
  // The decisions as run, and as Sieve's current decision rule derives them from the same stored answers (no new
  // model calls): a rule change shows its effect on recall and on the number of records left for a person.
  const { decisionFromCriteria } = await import(join(REPO, "site/js/prompts.js"));
  const bucket = d => (/^incl/i.test(d || "") ? "Include" : /^excl/i.test(d || "") ? "Exclude" : "Unclear");
  const decideNow = (stage, rid) => { const ds = runsOf(stage).map(r => r.results?.[rid]).filter(x => x && !x._error).map(x => decisionFromCriteria(p, x, { stage }).decision); if (!ds.length) return null;
    const s = new Set(ds.map(bucket)); return s.size === 1 ? [...s][0] : "Unclear"; };
  const taAll = Object.keys(Object.assign({}, ...runsOf("ta").map(r => r.results || {})));
  const tally = f => { const t = { Include: 0, Unclear: 0, Exclude: 0 }; for (const rid of taAll) { const d = f("ta", rid); if (d) t[d]++; } return t; };
  const taRun = tally(decide), taNow = tally(decideNow);
  const rows = ref.included.map(s => {
    const rid = find(s); const rec = rid && p.records.find(r => r.rid === rid);
    const ta = rid ? decide("ta", rid) : null, ft = rid ? decide("ft", rid) : null, text = !!(rid && p.fulltext?.[rid] && !p.fulltext[rid].failed);
    const res = rid && runsOf("ft").map(r => r.results?.[rid]).find(Boolean);
    const failed = res?.criteria ? Object.entries(res.criteria).filter(([, v]) => v !== "Yes").map(([k, v]) => `${k}: ${v}`) : [];
    return { ...s, rid, source: rec?.source || "", ta, taNow: rid ? decideNow("ta", rid) : null, text, ft, failed };
  });
  const N = rows.length, c = k => rows.filter(k).length;
  const noTA = !runsOf("ta").length;   // a review list that starts at full text (no title/abstract run)
  const found = c(r => r.rid), taKept = c(r => kept(r.ta)), taKeptNow = c(r => kept(r.taNow)), withText = c(r => (noTA || kept(r.ta)) && r.text), ftInc = c(r => r.ft === "Include"), ftKept = c(r => kept(r.ft));
  const viaCitation = c(r => /citation/i.test(r.source));
  const L = [`# The whole review in the Sieve app: ${ref.citation}`, "",
    `Run \`${TAG}\` of tools/reference-e2e.mjs (${today}): every step through the app's own buttons in a Chrome window controlled by the script; model ${p.e2e?.model || "?"} (local server). **Unverified: no person has checked the AI's decisions.**`, "",
    "## The review's included studies, step by step", "",
    ref.n_included_reported === N ? `The review includes ${N} studies.` : `The review names ${ref.n_included_reported} included studies; its tables cite ${N} (see the reference file for the inconsistencies).`, "",
    "| Step | Still in | |", "|---|---|---|",
    `| ${ref.records_files ? "Records imported (" + ref.records_files.map(f => f.file.split("/").pop()).join(", ") + ")" : "Search (PubMed, Europe PMC, OpenAlex)"}${viaCitation ? " + citation search" : ""} | ${found}/${N} | ${viaCitation ? `${viaCitation} only through the citation search` : ""} |`,
    noTA ? "| Kept at title/abstract | – | not screened here: the list starts at full text |" : `| Kept at title/abstract (Include or Unclear) | ${taKept}/${N} | as run; with today's decision rule on the same answers: ${taKeptNow}/${N} |`,
    `| Full text found | ${withText}/${N} | |`,
    `| Included at full text | ${ftInc}/${N} | Include or Unclear: ${ftKept}/${N} |`, ""];
  L.push("## Title/abstract decisions of the model", "", "| | Include | Unclear | Exclude | Left for a person (Include + Unclear) |", "|---|---|---|---|---|",
    `| As run | ${taRun.Include} | ${taRun.Unclear} | ${taRun.Exclude} | ${taRun.Include + taRun.Unclear} |`,
    `| Today's decision rule, same answers | ${taNow.Include} | ${taNow.Unclear} | ${taNow.Exclude} | ${taNow.Include + taNow.Unclear} |`, "");
  // the review's own title/abstract result (screened_in): how many of those the model kept
  if (ref.screened_in?.length) {
    const si = ref.screened_in.map(x => { const rid = find(x); return rid ? decide("ta", rid) : "not found"; });
    const k = si.filter(kept).length;
    L.push("## The review's title/abstract result", "", `Of the ${ref.screened_in.length} records the review kept at title/abstract, the model kept ${k} (${si.filter(d => d === "Exclude").length} excluded, ${si.filter(d => d === "not found").length} not found in the records, ${si.filter(d => d === null).length} not screened).`, "");
  }
  if (flow && !ref.reported?.flow) L.push("## Flow (PRISMA 2020) in Sieve", "", "| | Sieve |", "|---|---|",
    `| Records identified | ${flow.identified} |`, `| Duplicates removed | ${flow.duplicates} |`, `| Screened (title/abstract) | ${flow.screened} |`, `| Excluded at title/abstract | ${flow.taExcluded} |`,
    `| Sought for retrieval | ${flow.sought} |`, `| Not retrieved | ${flow.notRetrieved} |`, `| Assessed at full text | ${flow.assessed} |`, `| Excluded at full text | ${flow.ftExcluded} |`, `| Included | ${flow.included} |`, "");
  if (flow && ref.reported?.flow) {
    L.push("## Flow (PRISMA 2020) next to the review's", "", "| | Review | Sieve |", "|---|---|---|",
      `| Records identified | ${ref.reported.flow.identified.total_in_figure} (figure) / ${ref.reported.flow.identified.total_in_text} (text) | ${flow.identified} (${Object.entries(flow.bySource).map(([k, v]) => `${k}: ${v}`).join("; ")}) |`,
      `| Duplicates removed | ${ref.reported.flow.duplicates} (after screening) | ${flow.duplicates} |`,
      `| Screened (title/abstract) | ${ref.reported.flow.identified.total_in_text - ref.reported.flow.removed_non_ade_keywords} | ${flow.screened} |`,
      `| Excluded at title/abstract | ${ref.reported.flow.excluded_title_abstract} | ${flow.taExcluded} |`,
      `| Sought for retrieval | ${ref.reported.flow.sought} | ${flow.sought} |`, `| Not retrieved | – | ${flow.notRetrieved} |`,
      `| Assessed at full text | ${ref.reported.flow.assessed} | ${flow.assessed} |`, `| Excluded at full text | ${ref.reported.flow.excluded_full_text} | ${flow.ftExcluded} |`,
      `| Included | ${ref.reported.flow.included} | ${flow.included} |`, "");
  }
  // extraction against the review's own classification (Table 2: method, Table 3: mode)
  const run = Object.values(p.extraction?.runs || {}).at(-1);
  if (run && rows.some(r => r.method || r.mode)) {
    const val = x => String(x && typeof x === "object" && "value" in x ? x.value : x ?? "");
    const fam = v => { const t = v.toLowerCase(); return /large language|llm|gpt|llama/.test(t) ? "Large language models" : /hybrid/.test(t) ? "Hybrid" : /compar/.test(t) ? "Compared two or more approaches"
      : /deep|neural|bert|lstm|cnn|transformer/.test(t) ? "Deep learning" : /rule|dictionar|ontolog/.test(t) ? "Rule-based" : /machine learning|svm|crf|random forest/.test(t) ? "Machine learning" : ""; };
    const mode = v => { const t = v.toLowerCase(); return /multi-?task/.test(t) ? "Multi-task" : /joint/.test(t) ? "Joint task" : /pipeline/.test(t) ? "Pipeline" : ""; };
    const comp = (key, f) => { const xs = rows.filter(r => r.rid && run.results?.[r.rid] && r[key]?.length); const agree = xs.filter(r => r[key].includes(f(val(run.results[r.rid]?.fields?.[key])))); return [agree.length, xs.length]; };
    const [ma, mn] = comp("method", fam), [oa, on] = comp("mode", mode);
    L.push("## Extraction against the review's tables", "", `Model run on ${Object.keys(run.results || {}).length} papers.`, "",
      "| Item | Same class as the review | Compared |", "|---|---|---|", `| Method family (Table 2) | ${ma} | ${mn} |`, `| Mode of extraction (Table 3) | ${oa} | ${on} |`, "");
  }
  L.push("## Per study", "", "| Ref | Study | Found via | Title/abstract | Full text | Full-text decision | Criteria not met (model) |", "|---|---|---|---|---|---|---|",
    ...rows.map(r => `| ${r.ref} | ${r.first_author} ${r.year || ""} ${r.doi ? `(doi ${r.doi})` : r.pmid ? `(PMID ${r.pmid})` : ""} | ${r.rid ? r.source.replace(/\s*\d{4}-\d{2}-\d{2}$/, "") : "not found"} | ${r.ta || "–"}${r.taNow && r.taNow !== r.ta ? ` (today's rule: ${r.taNow})` : ""} | ${r.text ? "yes" : "no"} | ${r.ft || "–"} | ${r.failed.join("; ")} |`), "");
  const extra = Object.keys(Object.assign({}, ...runsOf("ft").map(r => r.results || {}))).filter(rid => decide("ft", rid) === "Include" && !rows.some(r => r.rid === rid));
  L.push(`## Included by the model, not by the review: ${extra.length}`, "", "Each is either a model error or a study the review missed; a person checks them.", "",
    ...extra.slice(0, 200).map(rid => { const r = p.records.find(x => x.rid === rid); return `- ${r?.title || rid} (${r?.year || ""}${r?.doi ? `, doi ${r.doi}` : ""})`; }), "");
  await writeFile(REPORT, L.join("\n") + "\n");
  await writeFile(join(OUT, "per-study.json"), JSON.stringify(rows, null, 1));
  say(`report: ${REPORT.replace(REPO, "")} · found ${found}/${N}, title/abstract ${taKept}/${N}, text ${withText}/${N}, included ${ftInc}/${N}`);
  process.exit(0);
}

// ------------------------------------------------------------------ the app in Chrome
// --port / --debug-port / --no-extension: a second run next to one that is going (its own --profile)
const S = await startSieveChrome({ repo: REPO, profile: resolve(opt("profile", "local/chrome-e2e-profile")), port: Number(opt("port", 8811)), debug: Number(opt("debug-port", 9811)),
  modelServer: opt("model-server", ""), extension: !args.includes("--no-extension") });
const { tab, go, click, mainText, BASE } = S;
const step = s => `${BASE}/#/p/${PID}/${s}`;
const load = `const s = await import("/js/store.js"); const p = await s.loadProject(${JSON.stringify(PID)});`;
const saveProjectCopy = async () => {
  const p = await tab.js(`${load} return p`);
  await writeFile(join(OUT, "project.json"), JSON.stringify(p));
  const flow = await tab.js(`${load} const f = await import("/js/views/flow.js"); return f.counts(p)`).catch(() => null);
  if (flow) await writeFile(join(OUT, "flow.json"), JSON.stringify(flow, null, 1));
  return p;
};
const recall = async label => {
  const p = await tab.js(`${load} return { records: p.records.map(r => ({ rid: r.rid, doi: r.doi, pmid: r.pmid, title: r.title, duplicate_of: r.duplicate_of, source: r.source })) }`);
  const find = matcher(p.records);
  const n = ref.included.filter(s => find(s)).length;
  await logLine(`${label}: ${n}/${ref.included.length} of the review's studies are in the records`);
  return n;
};
const finish = async code => { await saveProjectCopy().catch(e => say(`saving the project copy failed: ${e.message}`)); await S.cleanup(); process.exit(code); };
// A page call that fails three times in a row: the page is gone (closed or crashed). Say so and stop, instead of
// waiting (found 2026-12-23: the page disappeared during "Find automatically" and the script waited for hours).
let pageFails = 0;
async function pageCall(expr) {
  try { const v = await tab.js(expr); pageFails = 0; return v; }
  catch (e) {
    if (++pageFails >= 3) { await logLine(`the page stopped answering (${e.message}): closed or crashed? Run this stage again to go on.`); await finish(1); }
    return null;
  }
}

await go(`${BASE}/#/`);

if (STAGE === "setup" && ref.project_file) {
  const had = await tab.js(`${load} return !!p`);
  if (!had) {
    await go(`${BASE}/#/`, 2500);
    const b = await S.chooseFile(/^Import project$/, resolve(dirname(SPEC), ref.project_file));
    await sleep(4000);
    if (!b || !await tab.js(`${load} return !!p`)) { await logLine(`could not import ${ref.project_file}:\n${await mainText(600)}`); await finish(1); }
  }
  const model = opt("model", "gemma4-12b");
  await tab.js(`const s = await import("/js/store.js"); const st = s.getSettings(); st.backends = (st.backends || []).filter(b => b.id !== "e2e-local");
    st.backends.push({ id: "e2e-local", label: "Local server (${model})", kind: "compatible", baseUrl: location.origin + "/llm/v1", model: ${JSON.stringify(model)}, apiKey: "",
      contextTokens: ${Number(opt("context", 32768))}, concurrency: ${Number(opt("concurrency", 8))}, modelChosen: true });
    st.activeBackend = "e2e-local"; if (!st.email) st.email = "sieve-test@example.org"; s.setSettings(st); return true`);
  const n = await tab.js(`${load} p.e2e = { reference: ${JSON.stringify(ID)}, tag: ${JSON.stringify(TAG)}, model: ${JSON.stringify(model)} }; await s.saveProject(p); return { records: p.records.length, texts: Object.keys(p.fulltext || {}).length }`);
  await logLine(`${had ? "project already here" : `imported ${ref.project_file} through "Import project"`}: ${PID}, ${n.records} records, ${n.texts} full-text entries; model ${model}`);
  await finish(0);
}

if (STAGE === "setup") {
  const model = opt("model", "gemma4-12b");
  const spec = { name: `${ref.citation.split(" (")[0]} ${ref.citation.match(/\((\d{4})\)/)?.[1] || ""} · Sieve app (${TAG})`.replace(/\s+·/, " ·"), question: ref.question_for_sieve, purpose: ref.purpose,
    criteria: ref.criteria.map(c => ({ ...c, fail_decision: "Exclude" })),
    blocks: (ref.full_route?.blocks || []).map(b => ({ ...b, enabled: true })),
    fields: ref.extraction_items.map(f => ({ id: f.id, label: f.label, description: f.description, type: "text", core: true })) };
  const made = await tab.js(`const s = await import("/js/store.js"); if (await s.loadProject(${JSON.stringify(PID)})) return false;
    const sp = ${JSON.stringify(spec)}; const p = s.emptyProject(sp.name); p.id = ${JSON.stringify(PID)};
    p.protocol.question = sp.question; p.protocol.purpose = sp.purpose; p.protocol.review_type = "systematic"; p.protocol.type_chosen = true; p.protocol.framework = "Open";
    p.criteria = sp.criteria; p.search.blocks = sp.blocks; p.extraction.fields = sp.fields; p.screening.evidence = { ta: false, ft: true };
    p.e2e = { reference: ${JSON.stringify(ID)}, tag: ${JSON.stringify(TAG)}, model: ${JSON.stringify(model)} };
    await s.saveProject(p); return true`);
  await tab.js(`const s = await import("/js/store.js"); const st = s.getSettings(); st.backends = (st.backends || []).filter(b => b.id !== "e2e-local");
    st.backends.push({ id: "e2e-local", label: "Local server (${model})", kind: "compatible", baseUrl: location.origin + "/llm/v1", model: ${JSON.stringify(model)}, apiKey: "",
      contextTokens: ${Number(opt("context", 32768))}, concurrency: ${Number(opt("concurrency", 8))}, modelChosen: true });
    st.activeBackend = "e2e-local"; if (!st.email) st.email = "sieve-test@example.org"; s.setSettings(st); return true`);
  await logLine(made ? `project ${PID} made: ${spec.criteria.length} criteria, ${spec.blocks.length} search blocks, ${spec.fields.length} data items; model ${model}` : `project ${PID} already in this profile (settings refreshed)`);
  // "Judge at full text only", ticked through the app's own checkbox in step 1 (which also re-derives the stored
  // title/abstract decisions from the answers already given)
  for (const c of ref.criteria) {
    const has = await tab.js(`${load} return !!p.criteria.find(x => x.id === ${JSON.stringify(c.id)})?.full_text_only`);
    if (!!c.full_text_only === has) continue;
    await tab.js(`sessionStorage.setItem("protocol-tab:${PID}", "criteria"); return true`);
    await go(step("protocol"), 2500);
    const ok = await tab.js(`const blocks = [...document.querySelectorAll(".block.include")].filter(b => [...b.querySelectorAll("code")].some(x => x.textContent.trim() === ${JSON.stringify(c.id)}));
      const box = blocks[0] && [...blocks[0].querySelectorAll("label.check")].find(l => /Judge at full text only/.test(l.textContent))?.querySelector("input");
      if (!box) return false; box.click(); return true`);
    await sleep(1500);
    const toastText = await tab.js(`return [...document.querySelectorAll("#toasts .toast")].map(t => t.textContent).join(" | ")`).catch(() => "");
    await logLine(ok ? `criterion ${c.id}: "Judge at full text only" ${c.full_text_only ? "ticked" : "unticked"}${toastText ? ` · ${toastText}` : ""}` : `criterion ${c.id}: no "Judge at full text only" box in step 1`);
  }
  await finish(0);
}

if (STAGE === "records" && ref.records_files) {
  const { chooseFile } = S;
  for (const f of ref.records_files) {
    const path = resolve(dirname(SPEC), f.file), name = path.split("/").pop();
    if (await tab.js(`${load} return p.records.some(r => String(r.source || "").startsWith(${JSON.stringify(name.replace(/\.[^.]+$/, ""))}))`)) { await logLine(`${name}: already imported`); continue; }
    await go(step("records"), 2500);
    const before = await tab.js(`${load} return p.records.length`);
    const b = await chooseFile(f.kind === "table" ? /^CSV \/ Excel$/ : /^RIS file$/, path);
    if (!b) { await logLine(`step 3: could not give ${name} to its import button`); await finish(1); }
    if (f.kind === "table") { await sleep(3000); await tab.js(`window.prompt = (m, d) => d ?? ""; return true`); if (!await click(/^Import$/)) { await logLine(`step 3: no Import button after ${name}:\n${await mainText(800)}`); await finish(1); } }
    let n = before, stable = 0;
    for (let i = 0; i < 240 && stable < 3; i++) { await sleep(5000); const m = await pageCall(`${load} return p.records.length`); if (m === null) continue; stable = m > before && m === n ? stable + 1 : 0; n = m; }
    const d = await tab.js(`${load} return { n: p.records.length, dup: p.records.filter(r => r.duplicate_of).length, check: p.dedup_review || 0 }`);
    await logLine(`${name} (${b}): ${d.n - before} records imported; Sieve linked ${d.dup} duplicates (${d.n - d.dup} unique)${d.check ? `, ${d.check} possible duplicates to check` : ""}`);
  }
  await recall("after the import");
  await finish(0);
}

if (STAGE === "records") {
  await go(step("records"), 2500);
  for (const [label, re] of [["PubMed", /^From PubMed/], ["Europe PMC", /^From Europe PMC$/], ["OpenAlex", /^From OpenAlex$/]]) {
    const before = await tab.js(`${load} return p.records.length`);
    if (await tab.js(`${load} return p.records.some(r => String(r.source || "").startsWith(${JSON.stringify(label)}))`)) { await logLine(`${label}: already imported`); continue; }
    const b = await click(re);
    if (!b) { await logLine(`step 3 shows no button for ${label}:\n${await mainText(1500)}`); await finish(1); }
    let n = before, stable = 0, err = "";
    for (let i = 0; i < 360 && stable < 3; i++) {
      await sleep(5000);
      err = await tab.js(`return [...document.querySelectorAll("#toasts .toast.err")].map(t => t.textContent).join(" | ")`).catch(() => "") || err;
      const m = await tab.js(`${load} return p.records.length`).catch(() => n);
      stable = m > before && m === n ? stable + 1 : 0; n = m;
      if (err && m === before) break;
    }
    const by = await tab.js(`${load} const c = {}; for (const r of p.records) if (String(r.source || "").startsWith(${JSON.stringify(label)})) c.n = (c.n || 0) + 1, c.dup = (c.dup || 0) + (r.duplicate_of ? 1 : 0); return c`);
    const log = await tab.js(`${load} return Object.values(p.search.log || {}).find(l => l.db === ${JSON.stringify(label)}) || null`);
    await logLine(`${label}: ${by.n || 0} records imported${log?.found ? ` of ${log.found} found` : ""}, ${by.dup || 0} already in earlier imports${err ? ` · error: ${err}` : ""}`);
    await go(step("records"), 2500);
  }
  await recall("after the search");
  await finish(0);
}

if (STAGE === "pdfs") {
  const { readdirSync } = await import("node:fs");
  const files = (ref.pdf_dirs || []).flatMap(d => { const dir = resolve(dirname(SPEC), d); return existsSync(dir) ? readdirSync(dir).filter(x => /\.pdf$/i.test(x)).map(x => join(dir, x)) : []; });
  if (!files.length) { await logLine("no PDFs (spec pdf_dirs)"); await finish(0); }
  await go(step("fulltext"), 4000);
  const b = await S.chooseFile(/^Add PDFs…$/, files);
  if (!b) { await logLine(`step 5: could not give the PDFs to "Add PDFs…":\n${await mainText(800)}`); await finish(1); }
  let res = null;
  for (let i = 0; i < 360 && !res; i++) {
    await sleep(5000);
    res = await pageCall(`const m = [...document.querySelectorAll(".modal, dialog, [role=dialog]")].map(x => x.innerText).find(t => /PDFs added/.test(t)); return m || null`);
  }
  const lines = String(res || "").split("\n");
  const bad = lines.filter(l => l.includes("✗"));
  await logLine(`step 5, ${b} (${files.length} PDFs): ${lines[0] || "no result within 30 min"}${bad.length ? `\n  not matched: ${bad.slice(0, 20).join("\n  ")}` : ""}`);
  await finish(0);
}

if (STAGE === "abstracts") {
  await go(step("records"), 3000);
  const missing = () => tab.js(`${load} return p.records.filter(r => !r.duplicate_of && !r.abstract).length`);
  const before = await missing();
  const b = await click(/^Fetch .* missing abstracts/);
  if (!b) { await logLine(`step 3: no "Fetch missing abstracts" button (${before} records without an abstract)`); await finish(0); }
  let toastText = "";
  for (let i = 0; i < 1800 && !toastText; i++) {
    await sleep(1000);
    toastText = await tab.js(`return [...document.querySelectorAll("#toasts .toast")].map(t => t.textContent).filter(t => /abstracts|HTTP|rror/.test(t)).join(" | ")`).catch(() => "");
  }
  await logLine(`step 3, ${b}: ${toastText || "no message within 30 min"} · without an abstract: ${before} → ${await missing()}`);
  await finish(0);
}

// a model run in the screening or extraction step: click "Run N items with …", wait until the stored results stop growing
async function modelRun(kind) {
  const runsExpr = kind === "extraction" ? "p.extraction.runs" : kind === "risk of bias" ? "(p.rob?.runs || {})" : "p.screening.runs";
  // results stored before the click, per run and record: a resumed run keeps its id (same model, same stage)
  // (a failed answer is tried again, so it does not count as stored)
  const before = await tab.js(`${load} return Object.fromEntries(Object.entries(${runsExpr}).map(([id, r]) => [id, Object.keys(r.results || {}).filter(k => !r.results[k]._error)]))`);
  const clicked = await click(/^Run [\d,]+ items? with /);
  if (!clicked) { await logLine(`no 'Run … with …' button (nothing left to do?):\n${(await mainText(1500)).slice(0, 1500)}`); return null; }
  const N = Number(clicked.match(/^Run ([\d,]+)/)[1].replace(/,/g, ""));
  await logLine(clicked);
  const t0 = Date.now(); let last = -1, changed = Date.now(), idle = 0;
  for (;;) {
    await sleep(15000);
    const st = await pageCall(`${load} const runs = ${runsExpr}; const old = ${JSON.stringify(before)}; const ids = Object.keys(runs); const id = ids.at(-1) || ""; const seen = Object.fromEntries(Object.entries(old).map(([k, v]) => [k, new Set(v)]));
      const R = ids.flatMap(i => Object.entries(runs[i].results || {}).filter(([rid, x]) => !seen[i]?.has(rid) && !x._error).map(([, x]) => x));
      return { id, n: R.length, errors: ids.flatMap(i => Object.values(runs[i].results || {})).filter(x => x._error).length,
        running: [...document.querySelectorAll("button")].some(b => b.textContent.trim() === "Stop" && !b.disabled) }`);
    if (!st) continue;
    if (st.n !== last) { const min = (Date.now() - t0) / 60000; say(`${kind}: ${st.n}/${N}${st.errors ? ` · ${st.errors} errors` : ""} · ${min.toFixed(0)} min`); last = st.n; changed = Date.now(); }
    // ended: no Stop button and no new result for two checks in a row (a redraw can hide the button for a moment)
    idle = !st.running && st.n === last ? idle + 1 : 0;
    if (idle >= 2 && Date.now() - t0 > 60000) {
      if (st.n < N) await logLine(`the run ended at ${st.n} of ${N}; the page shows: ${(await mainText(600)).replace(/\s+/g, " ").slice(0, 600)}`);
      break;
    }
    if (Date.now() - changed > 30 * 60000) { await logLine("no stored result for 30 minutes: stopping"); await click(/^Stop$/); break; }
  }
  const r = await tab.js(`${load} const runs = ${runsExpr}; const old = ${JSON.stringify(before)}; const ids = Object.keys(runs); const id = ids.at(-1) || ""; const R = ids.flatMap(i => Object.entries(runs[i].results || {}).filter(([rid]) => !(old[i] || []).includes(rid)).map(([, x]) => x));
    const c = {}; for (const x of R) { const d = x._error ? "error" : x.decision || "done"; c[d] = (c[d] || 0) + 1; } return { id, n: R.length, c }`);
  await logLine(`${kind}: ${r.n} of ${N} in ${Math.round((Date.now() - t0) / 60000)} min · ${JSON.stringify(r.c)}`);
  return r;
}

if (STAGE === "tiab" || STAGE === "ft") {
  await tab.js(`sessionStorage.setItem("screen-stage", ${JSON.stringify(STAGE === "ft" ? "ft" : "ta")}); sessionStorage.setItem("screening-tab:${PID}", "ai"); return true`);   // the tab "Screen with AI"
  await go(step("screening"), 4000);
  await modelRun(STAGE === "ft" ? "full-text screening" : "title/abstract screening");
  await finish(0);
}

if (STAGE === "fulltext") {
  await go(step("fulltext"), 4000);
  const b = await click(/^Find [\d,]+ automatically$/);
  if (!b) { await logLine(`step 5 shows no 'Find … automatically' button:\n${await mainText(1500)}`); await finish(0); }
  await logLine(b);
  // quiet time by the clock (a slow page call must not stretch it)
  const t0 = Date.now(); let last = -1, changed = Date.now();
  for (;;) {
    await sleep(20000);
    const n = await pageCall(`${load} return Object.values(p.fulltext || {}).filter(f => !f.failed && f.chars).length`);
    if (n !== null && n !== last) { say(`full texts: ${n} · ${Math.round((Date.now() - t0) / 60000)} min`); last = n; changed = Date.now(); }
    const busy = await pageCall(`return !![...document.querySelectorAll("button")].find(b => /^Find [\\d,]+ automatically$/.test(b.textContent.trim()) && b.disabled) || !!document.querySelector(".progress:not([hidden]) .bar")`);
    const quiet = (Date.now() - changed) / 1000;
    if (quiet >= 180 && busy === false) break;
    if (quiet > 20 * 60) { await logLine(`no new full text for 20 minutes: stopping at ${last}`); break; }
  }
  const by = await tab.js(`${load} const c = {}; for (const f of Object.values(p.fulltext || {})) if (!f.failed && f.chars) c[f.method || "?"] = (c[f.method || "?"] || 0) + 1; return c`);
  await logLine(`full texts by route: ${JSON.stringify(by)}`);
  await finish(0);
}

if (STAGE === "citations") {
  await go(step("records"), 3000);
  // Sieve's tool 4 code, with the included papers as seeds. The search runs in the page (it takes longer than one
  // page call may); this script checks on it every few seconds.
  const started = await tab.js(`${load} const ex = await import("/js/views/extraction.js");
    const seeds = ex.included(p).filter(r => r.doi || r.pmid).map(r => ({ doi: r.doi, pmid: r.pmid, title: r.title }));
    if (!seeds.length) return 0;
    const c = await import("/js/citations.js"); const key = s.getSettings().openalexKey || "";
    window.__cit = { t: "" };
    c.citationSearch(seeds, { direction: "both", known: p.records, key, europePmc: true, onProgress: t => { window.__cit.t = t; } })
      .then(out => { window.__cit.out = out; }, e => { window.__cit.err = String(e.message || e); });
    return seeds.length`);
  if (!started) { await logLine("no included papers yet: run ft first"); await finish(0); }
  await logLine(`citation search from ${started} included papers (both directions, OpenAlex)`);
  let last = "";
  for (let i = 0; i < 720; i++) {
    await sleep(10000);
    const st = await tab.js(`return { t: window.__cit.t, done: !!window.__cit.out, err: window.__cit.err || "" }`).catch(() => null);
    if (!st) continue;
    if (st.t !== last) { say(`citation search: ${st.t}`); last = st.t; }
    if (st.err) { await logLine(`citation search failed: ${st.err}`); await finish(1); }
    if (st.done) break;
  }
  const res = await tab.js(`${load} const out = window.__cit.out; if (!out) return null;
    const from = ${JSON.stringify(ref.full_route.blocks.flatMap(b => b.terms).find(t => /\[dp\]$/.test(t)) || "")}.match(/(\\d{4}):(\\d{4})/);
    const fresh = out.records.filter(r => r.status === "new" && (!from || !r.year || (Number(r.year) >= Number(from[1]) && Number(r.year) <= Number(from[2]))));
    const { ctx } = await import("/js/app.js"); const R = await import("/js/views/records.js");
    if (fresh.length) R.addRecords(ctx, fresh.map(({ via, seeds, status, ...r }) => ({ ...r, rid: "", citation_via: via })), "Citation search ${today}");
    await new Promise(r => setTimeout(r, 1500));
    return { found: out.seedsFound, missing: (out.missing || []).length, records: out.records.length, fresh: fresh.length, incomplete: out.incomplete || null, abstractsError: out.abstractsError || "" }`);
  if (!res) { await logLine("citation search did not finish within 2 hours"); await finish(1); }
  await logLine(`citation search (OpenAlex and Europe PMC): ${res.found} of ${started} seeds found in OpenAlex; ${res.records} references and citing papers, ${res.fresh} new in the period → step 3${res.incomplete ? ` · INCOMPLETE: ${JSON.stringify(res.incomplete)}` : ""}${res.abstractsError ? ` · abstracts not fetched: ${res.abstractsError}` : ""}`);
  await recall("after the citation search");
  await finish(0);
}

if (STAGE === "rob") {
  await tab.js(`sessionStorage.setItem("extraction-tab:${PID}", "rob"); return true`);
  await go(step("extraction"), 4000);
  const want = ref.rob_tool || "";
  if (want) {
    const ok = await tab.js(`const sel = [...document.querySelectorAll("select")].find(x => [...x.options].some(o => o.value === ${JSON.stringify(want)}) && x.closest("label")?.textContent.includes("Tool for this review"));
      if (!sel) return false; if (sel.value !== ${JSON.stringify(want)}) { sel.value = ${JSON.stringify(want)}; sel.dispatchEvent(new Event("change", { bubbles: true })); } return true`);
    await logLine(ok ? `risk of bias: tool ${want} chosen in step 7` : `risk of bias: no tool choice for ${want} in step 7`);
    await sleep(2500);
  }
  await modelRun("risk of bias");
  await finish(0);
}

if (STAGE === "extraction") {
  // --all: every included paper, also those another run has done (a second run, to compare)
  await tab.js(`sessionStorage.setItem("extraction-tab:${PID}", "extract"); sessionStorage.setItem("extraction-scope:${PID}", ${JSON.stringify(args.includes("--all") ? "all" : "new")}); return true`);
  await go(step("extraction"), 4000);
  await modelRun("extraction");
  await finish(0);
}
