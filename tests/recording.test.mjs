import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyProject } from "../site/js/store.js";
import { periodClauses, scanQueries, scanLimits } from "../site/js/scan.js";
import { normalUsage, usageTotals, recordingFile } from "../site/js/auto.js";

const project = () => {
  const p = emptyProject("q");
  p.protocol.question = "Do statins prevent dementia?";
  p.search.blocks = [{ id: "a", label: "Statins", terms: ["statin*[tiab]"] }, { id: "b", label: "Dementia", terms: ["dementia[tiab]"] }];
  p.scan = { caps: { pubmed: 100, europepmc: 50 } };
  return p;
};

test("a search period limits PubMed, Europe PMC and ClinicalTrials.gov to the same window", () => {
  assert.equal(periodClauses(null), null);
  assert.equal(periodClauses({ from: "", to: "" }), null);
  const c = periodClauses({ from: "2000-01-01", to: "2019-03-31" });
  assert.equal(c.pubmed, '("2000/01/01"[dp] : "2019/03/31"[dp])');
  assert.equal(c.europepmc, "FIRST_PDATE:[2000-01-01 TO 2019-03-31]");
  assert.equal(c.ctgov, "AREA[StudyFirstPostDate]RANGE[2000-01-01, 2019-03-31]");
  const open = periodClauses({ to: "2019-03-31" });
  assert.match(open.pubmed, /"1800\/01\/01"\[dp\]/);
  assert.match(open.label, /start of each database/);
  assert.equal(periodClauses({ from: "31-03-2019" }), null, "only ISO dates count");
});

test("the scan queries carry the period, and the limitations name it", () => {
  const p = project();
  const plain = scanQueries(p);
  assert.ok(!/\[dp\]/.test(plain.pq));
  p.scan.period = { from: "", to: "2019-03-31" };
  const { pq, eq } = scanQueries(p);
  assert.match(pq, /^\(.*statin.*\) AND \("1800\/01\/01"\[dp\] : "2019\/03\/31"\[dp\]\)$/);
  assert.match(eq, /AND FIRST_PDATE:\[1800-01-01 TO 2019-03-31\]$/);
  assert.ok(scanLimits(p, {}).some(l => /2019-03-31/.test(l)));
});

test("token use is read the same way from OpenAI, Anthropic and compatible servers", () => {
  assert.deepEqual(normalUsage({ input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 40 }, output_tokens_details: { reasoning_tokens: 5 } }), { input: 100, cached: 40, output: 20, reasoning: 5 });
  assert.deepEqual(normalUsage({ input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 3 }), { input: 10, cached: 3, output: 2, reasoning: 0 });
  assert.deepEqual(normalUsage({ prompt_tokens: 7, completion_tokens: 1 }), { input: 7, cached: 0, output: 1, reasoning: 0 });
  assert.deepEqual(normalUsage(undefined), { input: 0, cached: 0, output: 0, reasoning: 0 });
  const t = usageTotals([{ name: "screening", input: 10, output: 2, ms: 5 }, { name: "screening", input: 5, output: 1, ms: 5 }, { name: "scan_plan", input: 1, output: 1 }]);
  assert.equal(t.calls, 3); assert.equal(t.input, 16); assert.equal(t.by.screening.calls, 2);
});

test("a recording holds the question, period, frozen search and the answers by fingerprint", () => {
  const p = project();
  assert.equal(recordingFile(p), null, "nothing to record before a search");
  p.protocol.review_type = "systematic"; p.protocol.purpose = "answer";
  p.scan.period = { to: "2019-03-31" };
  p.scan.search = { key: "k1", date: "2026-12-07", pubmed: { query: "q", count: 3, fetched: 3, ids: ["1", "2", "3"] }, europepmc: { query: "e", count: 0, fetched: 0, ids: [] } };
  p.auto = { recording: { answers: { abc: { decision: "Include" } }, calls: [{ name: "screening", key: "abc", model: "gpt-x", input: 9, output: 1 }] } };
  const f = recordingFile(p, { id: "repro-1", name: "Reproduction", stats: { records: 3 } });
  assert.equal(f.format, "sieve-scan-example");
  assert.equal(f.draft.question, "Do statins prevent dementia?");
  assert.deepEqual(f.period, { to: "2019-03-31" });
  assert.deepEqual(f.search.pubmed.ids, ["1", "2", "3"]);
  assert.deepEqual(f.answers.abc, { decision: "Include" });
  assert.equal(f.model, "gpt-x");
  assert.equal(f.usage.input, 9);
});

test("Europe PMC gets hyphenated words as phrases, so co-infection* does not silently find nothing", async () => {
  const { epmcQuery } = await import("../site/js/scan.js");
  const q = epmcQuery([{ id: "a", label: "Co-infection", terms: ["co-infection*[tiab]", "co-infection[tiab]", "bacteri*[tiab]", '"secondary infection"[tiab]'] }]);
  assert.match(q, /\(TITLE_ABS:"co-infection" OR TITLE_ABS:"co-infections"\)/);   // Europe PMC ignores * inside a phrase
  assert.match(q, /TITLE_ABS:"co-infection"/);
  assert.match(q, /TITLE_ABS:bacteri\*/);
  assert.ok(!/TITLE_ABS:co-infection\*/.test(q));
});

test("a database that could not be searched is named in the limitations", () => {
  const p = project();
  p.scan.search = { date: "2026-12-07", pubmed: { count: 10, fetched: 10, ids: [] }, europepmc: { count: 0, fetched: 0, ids: [], error: "Europe PMC HTTP 503 (after 3 tries)" } };
  assert.ok(scanLimits(p, {}).some(l => /Europe PMC could not be searched \(Europe PMC HTTP 503/.test(l)));
});

test("period counted by the date added uses the entry-date fields", async () => {
  const { periodClauses, defaultCaps } = await import("../site/js/scan.js");
  const c = periodClauses({ from: "2019-01-01", to: "2020-04-16", basis: "added" });
  assert.equal(c.pubmed, '("2019/01/01"[dp] : "3000/12/31"[dp]) AND ("1800/01/01"[crdt] : "2020/04/16"[crdt])');
  assert.equal(c.europepmc, "FIRST_PDATE:[2019-01-01 TO 3000-12-31] AND FIRST_IDATE:[1800-01-01 TO 2020-04-16]");
  assert.match(c.label, /^published from 2019-01-01 and in each database by 2020-04-16/);
  assert.equal(periodClauses({ to: "2020-04-16", basis: "added" }).pubmed, '("1800/01/01"[crdt] : "2020/04/16"[crdt])');
  assert.match(periodClauses({ to: "2020-04-16" }).pubmed, /\[dp\]/);
  assert.deepEqual(defaultCaps(false), { pubmed: 200, europepmc: 100 });
  assert.deepEqual(defaultCaps(true), { pubmed: 60, europepmc: 40 });
});

test("a recording drops source labels the model quoted back", async () => {
  const { recordingFile } = await import("../site/js/auto.js");
  const p = emptyProject("x");
  p.scan = { search: { key: "k", date: "2026-12-07", pubmed: { query: "q", count: 1, ids: ["1"] }, europepmc: { query: "", count: 0, ids: [] } }, caps: { pubmed: 200, europepmc: 100 } };
  p.auto = { recording: { answers: { a: { failed_criteria: [{ evidence_quote: "ABSTRACT: (no abstract available)" }] } }, calls: [] } };
  const f = recordingFile(p, { id: "t", name: "t" });
  assert.doesNotMatch(JSON.stringify(f), /ABSTRACT:|FULL_TEXT_EXCERPT:/);
  assert.equal(f.answers.a.failed_criteria[0].evidence_quote, "(no abstract available)");
});
