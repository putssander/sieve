#!/usr/bin/env node
// The decisions a person would take in a review, taken here by a panel of models (the person chose not to decide):
// every full-text paper on which the readers disagree or say "Unclear", every paper the readers include but the review
// does not, and every study the review includes but a reader excludes. Each panel model judges the paper on its own,
// with the same prompt and full text as the readers (Sieve's screening prompt) and without seeing the readers' answers;
// the majority decides, a split stays "Unclear". The report marks every panel decision as AI, not checked by a person.
//
//   node tools/reproduce-panel.mjs <review-id> --readers sol,nuc32k --texts nuc
//        [--panel gpt-6.2-astra,gpt-6.2-astra-healthcare,gpt-6.2-sol-healthcare] [--max-usd 30] [--concurrency 3]
//
// Reads docs/reproduction/runs/<id>/full-<reader>/ft.jsonl, records and texts from full-<texts>/; writes full-panel/.
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { call } from "../site/js/llm.js";
import { SYSTEM_SCREEN, screeningPrompt, screeningSchema, sourceBlock, decisionFromCriteria } from "../site/js/prompts.js";
import { hashKey } from "../site/js/hash.js";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0];
if (!ID || ID.startsWith("--")) { console.error("usage: node tools/reproduce-panel.mjs <review-id> --readers a,b --texts <tag>"); process.exit(1); }
const READERS = opt("readers", "sol").split(","), TEXTS_TAG = opt("texts", "nuc");
const PANEL = opt("panel", "gpt-6.2-astra,gpt-6.2-astra-healthcare,gpt-6.2-sol-healthcare").split(",");
const MAX_USD = Number(opt("max-usd", 30)), CONC = Number(opt("concurrency", 3));
// per 1M tokens, standard tier, short context (developers.openai.com/api/docs/pricing, checked 2026-12-07)
const PRICES = { "gpt-6.2-astra": [8, 0.4, 40], "gpt-6.2-astra-healthcare": [8, 0.4, 40], "gpt-6.2-sol": [2, 0.1, 10], "gpt-6.2-sol-healthcare": [2, 0.1, 10], "gpt-6.1-sol-healthcare": [2, 0.1, 10] };
for (const m of PANEL) if (!PRICES[m]) { console.error(`no verified price for ${m}`); process.exit(2); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keepAlive = setInterval(() => {}, 30000);

const review = JSON.parse(await readFile(`docs/reproduction/reviews/${ID}.json`, "utf8"));
const F = review.full_route, RUNS = `docs/reproduction/runs/${ID}`, OUT = join(RUNS, "full-panel");
await mkdir(OUT, { recursive: true });
const log = async s => { console.log(s); await appendFile(join(OUT, "log.txt"), `${new Date().toISOString()} ${s}\n`); };
const env = existsSync(".env") ? await readFile(".env", "utf8") : "";
const key = (process.env.OPENAI_KEY || (env.match(/^OPENAI(?:_API)?_KEY\s*=\s*"?([^"\n]+)"?/m) || [])[1] || "").trim();
if (!key) { console.error("no OpenAI key (OPENAI_KEY in .env)"); process.exit(2); }

const jsonl = async f => (await readFile(f, "utf8").catch(() => "")).split("\n").filter(Boolean).map(JSON.parse);
const records = new Map((await jsonl(join(RUNS, `full-${TEXTS_TAG}`, "records.jsonl"))).map(r => [r.rid, r]));
const readers = Object.fromEntries(await Promise.all(READERS.map(async t => [t, new Map((await jsonl(join(RUNS, `full-${t}`, "ft.jsonl"))).map(a => [a.rid, a]))])));
const included = new Set(review.included.map(s => String(s.pmid)));

// ---- the cases
const rids = new Set(READERS.flatMap(t => [...readers[t].keys()]));
const cases = [];
for (const rid of rids) {
  const d = READERS.map(t => readers[t].get(rid)?.decision).filter(Boolean);
  const why = [];
  if (new Set(d).size > 1) why.push("readers disagree");
  if (d.includes("Unclear")) why.push("a reader says Unclear");
  if (d.includes("Include") && !included.has(records.get(rid)?.pmid)) why.push("included by a reader, not by the review");
  if (included.has(records.get(rid)?.pmid) && d.some(x => x === "Exclude")) why.push("in the review, excluded by a reader");
  if (why.length && existsSync(join(RUNS, `full-${TEXTS_TAG}`, "texts", `${rid}.txt`))) cases.push({ rid, why, readers: Object.fromEntries(READERS.map(t => [t, readers[t].get(rid)?.decision || "–"])) });
}
await log(`panel ${PANEL.join(", ")} · ${cases.length} cases from readers ${READERS.join(", ")} · budget $${MAX_USD}`);

// ---- each panel model judges each case on its own
const p = { protocol: { question: review.question_for_sieve, review_type: review.type, purpose: review.purpose }, criteria: F.criteria, screening_rules: F.rules_ft };
const schema = screeningSchema(p);
const file = join(OUT, "votes.jsonl");
const done = new Map((await jsonl(file)).map(v => [v.key, v]));
let spent = 0, stopped = false;
const cost = (m, u = {}) => { const [i, c, o] = PRICES[m], cached = u.input_tokens_details?.cached_tokens || 0; return (((u.input_tokens || 0) - cached) * i + cached * c + (u.output_tokens || 0) * o) / 1e6; };
for (const v of done.values()) spent += v.cost || 0;
const todo = [];
for (const c of cases) {
  const r = records.get(c.rid), text = await readFile(join(RUNS, `full-${TEXTS_TAG}`, "texts", `${c.rid}.txt`), "utf8");
  const prompt = screeningPrompt(p, [{ source: sourceBlock(r, text, 40000) }]);
  for (const m of PANEL) { const k = hashKey(`panel\n${m}\n${SYSTEM_SCREEN}\n${prompt}`); c[m] = k; if (!done.has(k)) todo.push({ c, m, prompt, k }); }
}
await log(`${todo.length} panel judgements to make (${done.size} made earlier, $${spent.toFixed(2)})`);
const worker = async () => {
  for (let it; (it = todo.shift());) {
    if (spent >= MAX_USD) { if (!stopped) { stopped = true; await log(`budget of $${MAX_USD} reached: no new judgements; rerun with a higher --max-usd to continue`); } return; }
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const a = await call({ kind: "openai", model: it.m, apiKey: key, label: it.m }, { system: SYSTEM_SCREEN, prompt: it.prompt, schema, name: "screening" });
        const d = decisionFromCriteria(p, a.json), usd = cost(it.m, a.usage); spent += usd;
        const v = { key: it.k, rid: it.c.rid, model: it.m, decision: d.decision, model_decision: d.changed, checks: a.json?.checks, criteria: a.json?.criteria, failed: a.json?.failed_criteria, evidence: a.json?.eligibility_evidence, usage: a.usage, cost: usd };
        done.set(it.k, v); await appendFile(file, JSON.stringify(v) + "\n");
        break;
      } catch (e) { if (attempt === 3) await log(`  ${it.m} ${it.c.rid}: ${e.message}`); else await sleep(4000 * attempt); }
    }
  }
};
await Promise.all(Array.from({ length: CONC }, worker));

// ---- majority
const out = cases.map(c => {
  const votes = PANEL.map(m => done.get(c[m])?.decision).filter(Boolean);
  const n = d => votes.filter(v => v === d).length;
  const decision = votes.length < PANEL.length ? "incomplete" : ["Include", "Exclude", "Unclear"].find(d => n(d) > PANEL.length / 2) || "Unclear (panel split)";
  const r = records.get(c.rid);
  return { rid: c.rid, pmid: r?.pmid, title: r?.title, in_review: included.has(r?.pmid), why: c.why, readers: c.readers, votes: Object.fromEntries(PANEL.map(m => [m, done.get(c[m])?.decision || "–"])), decision,
    evidence: PANEL.map(m => done.get(c[m])).filter(v => v?.decision === decision).map(v => v.checks).find(Boolean) || "" };
});
await writeFile(join(OUT, "decisions.json"), JSON.stringify({ date: new Date().toISOString(), panel: PANEL, readers: READERS, spent_usd: Number(spent.toFixed(4)), cases: out }, null, 1));
const md = `# Panel decisions: ${review.citation}

Where a person would decide, a panel of models decided (the person chose not to): ${PANEL.join(", ")}, each on its own with
Sieve's full-text screening prompt, majority wins. Readers: ${READERS.join(", ")}. Cost $${spent.toFixed(2)}.
**These are AI decisions; no person has checked them.**

| PMID | Title | In review | Why on the panel | Readers | Panel votes | Panel decision |
|---|---|---|---|---|---|---|
${out.map(o => `| ${o.pmid} | ${(o.title || "").slice(0, 70).replace(/\|/g, "/")} | ${o.in_review ? "yes" : "no"} | ${o.why.join("; ")} | ${Object.entries(o.readers).map(([k, v]) => `${k}: ${v}`).join(", ")} | ${Object.values(o.votes).join(" / ")} | **${o.decision}** |`).join("\n")}
`;
await writeFile(`docs/reproduction/${ID}.panel.md`, md);
await log(`panel: ${out.filter(o => o.decision === "Include").length} include, ${out.filter(o => o.decision === "Exclude").length} exclude, ${out.filter(o => /Unclear/.test(o.decision)).length} unclear · $${spent.toFixed(2)} · docs/reproduction/${ID}.panel.md`);
clearInterval(keepAlive);
