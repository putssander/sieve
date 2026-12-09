#!/usr/bin/env node
// Turns a reproduction run (files on disk) into a Sieve project file you open in the browser: the review's question
// and criteria, every record of the search, the title/abstract AI run (as a model run, not as your decisions) and the
// full texts found so far. Open it on the Projects page (Open a project file); a newer export of the same run updates
// the project and keeps what you did in the browser.
//
//   node tools/reproduce-to-project.mjs <review-id> --from nuc [--out file.json]
//
// Output: docs/reproduction/runs/<id>/full-<tag>/sieve-project.json (local only: abstracts and full texts), and a copy in
//         site/demo/ (git-ignored, served only by the local `python3 -m sieve serve`), listed on the Projects page under
//         "More example projects"; a link with &import=demo/<file> opens it in the browser without picking a file.
// Not included yet: the full-text AI answers. The app keeps model runs per project, not per stage, so they would count
// in the title/abstract consensus; they stay in ft.jsonl and in the run's report.
import { readFile, writeFile, readdir, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0], TAG = opt("from", "nuc");
if (!ID || ID.startsWith("--")) { console.error("usage: node tools/reproduce-to-project.mjs <review-id> --from <tag> [--out file.json]"); process.exit(1); }
const REPO = new URL("..", import.meta.url).pathname;
const DIR = join(REPO, "docs/reproduction/runs", ID, `full-${TAG}`);
const OUT = opt("out", join(DIR, "sieve-project.json"));
const review = JSON.parse(await readFile(join(REPO, "docs/reproduction/reviews", `${ID}.json`), "utf8"));
const F = review.full_route;
const jsonl = async f => existsSync(f) ? (await readFile(f, "utf8")).split("\n").filter(Boolean).map(l => JSON.parse(l)) : [];

const records = await jsonl(join(DIR, "records.jsonl"));
if (!records.length) { console.error(`no records in ${DIR}`); process.exit(1); }
const tiab = await jsonl(join(DIR, "tiab.jsonl"));
const model = tiab.find(x => x.model)?.model || TAG;
const date = (await readFile(join(DIR, "log.txt"), "utf8").catch(() => "")).match(/\d{4}-\d\d-\d\d/)?.[0] || new Date().toISOString().slice(0, 10);

const results = {};
for (const a of tiab) if (a.rid && a.decision) results[a.rid] = {
  id: a.rid, decision: a.decision, criteria: a.criteria || {}, failed_criteria: a.failed || [],
  reason: a.reason || "", evidence_quote: a.evidence || "", ...(a.error ? { _error: a.error } : {}),
};

const fulltext = {};
const files = existsSync(join(DIR, "texts")) ? await readdir(join(DIR, "texts")) : [];
const byRid = new Map(records.map(r => [String(r.rid), r]));
const imported = new Map((await jsonl(join(DIR, "imported-pdfs.jsonl"))).map(x => [String(x.rid), x]));
for (const f of files.filter(f => f.endsWith(".txt"))) {
  const rid = f.slice(0, -4), r = byRid.get(rid);
  if (!r) continue;
  const text = await readFile(join(DIR, "texts", f), "utf8");
  const imp = imported.get(rid);
  fulltext[rid] = imp ? { method: "pdf-local", source_url: imp.file || "", chars: text.length, text }
    : { method: "europepmc-oa", source_url: r.pmcid ? `https://europepmc.org/article/PMC/${r.pmcid}` : `https://europepmc.org/article/MED/${r.pmid}`, chars: text.length, text };
}

const now = new Date().toISOString();
const project = {
  format: "srp-project", version: 1, id: `p-repro-${ID}-${TAG}`,
  name: `Reproduction: ${(review.citation || ID).split(/[ ,]/)[0]} ${review.citation?.match(/\((\d{4})\)/)?.[1] || ""} (${TAG})`,
  description: `Reproduction of ${review.citation || ID}, built from run full-${TAG}. Search: PubMed, ${F.period || ""}. `
    + `The title/abstract decisions are a model run (${model}); no decision in this project is yours until you make it.`,
  created: now, updated: now,
  protocol: { question: review.question_for_sieve || review.question || "", purpose: review.purpose || "", maintenance: "one-off",
    framework: review.framework?.name || review.framework || "PICO", review_type: review.type?.includes("scoping") ? "scoping" : review.type?.includes("rapid") ? "rapid" : "systematic",
    notes: `PubMed query:\n${F.pubmed_query}\n\nFull-text rules:\n${F.rules_ft || ""}`, documents: [],
    elements: Object.entries(review.framework?.elements || {}).map(([label, text]) => ({ key: label[0], label, text })) },
  criteria: F.criteria.map(c => ({ type: "include", ...c })),
  screening_rules: F.rules_tiab || "",
  search: { blocks: [], validation: [], holdout: [], versions: [], sample: null, last: null, strategies: [], headingMap: {} },
  records: records.map(r => ({ rid: String(r.rid), pmid: r.pmid, title: r.title, abstract: r.abstract, year: r.year, authors: r.authors,
    journal: r.journal, doi: r.doi, pmcid: r.pmcid, language: r.lang, source: "PubMed" })),
  resolve: {}, fulltext,
  screening: { runs: { [`repro-tiab-${TAG}`]: { label: `Reproduction run: ${model}, title/abstract`, model, backend: TAG, date, stage: "ta", results } }, human: {} },
  extraction: { fields: [], instructions: "", runs: {}, human: {} },
  reproduction: { review: ID, run: `full-${TAG}`, included: (review.included || []).map(s => ({ study: `${s.first_author} ${s.year}`, pmid: s.pmid, doi: s.doi })) },
};
await writeFile(OUT, JSON.stringify(project));
const DEMO = join(REPO, "site/demo"), demoFile = `${project.id}.json`;
await mkdir(DEMO, { recursive: true });
await writeFile(join(DEMO, demoFile), JSON.stringify(project));
const index = JSON.parse(await readFile(join(DEMO, "index.json"), "utf8").catch(() => "[]")).filter(d => d.id !== project.id);
index.push({ file: demoFile, id: project.id, name: project.name, description: project.description });
await writeFile(join(DEMO, "index.json"), JSON.stringify(index, null, 1) + "\n");
const kept = Object.values(results).filter(x => x.decision !== "Exclude").length;
console.log(`${OUT}\nsite/demo/${demoFile} (local only)\n${records.length} records · title/abstract run ${Object.keys(results).length} answers (${kept} kept) · ${Object.keys(fulltext).length} full texts · ${(JSON.stringify(project).length / 1e6).toFixed(1)} MB`);
