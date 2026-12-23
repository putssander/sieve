// Citation search: a request OpenAlex refuses partway (its daily limit without a key) keeps what was found so far.
import { test } from "node:test";
import assert from "node:assert/strict";
import { citationSearch, fillAbstracts } from "../site/js/citations.js";

const work = (id, extra = {}) => ({ id: `https://openalex.org/${id}`, doi: `https://doi.org/10.1000/${id.toLowerCase()}`, title: `Paper ${id}`, publication_year: 2020, ids: {}, ...extra });
const ok = j => ({ ok: true, status: 200, json: async () => j });

test("the forward search stops at OpenAlex's limit: references and the seeds done are kept, the rest is reported", async () => {
  const fetchImpl = async url => {
    const u = decodeURIComponent(url);
    if (u.includes("filter=doi:")) return ok({ results: [work("S1", { referenced_works: ["https://openalex.org/R1"] }), work("S2", { referenced_works: ["https://openalex.org/R2"] })] });
    if (u.includes("filter=openalex:")) return ok({ results: [work("R1"), work("R2")] });
    if (u.includes("cites:S1")) return ok({ results: [work("C1")] });
    return { ok: false, status: 429, json: async () => ({}) };   // the second seed: limit reached
  };
  const seeds = [{ doi: "10.1000/s1", title: "S1" }, { doi: "10.1000/s2", title: "S2" }];
  const res = await citationSearch(seeds, { fetchImpl, retries: 0 });
  assert.equal(res.seedsFound, 2);
  assert.deepEqual(res.records.map(r => [r.title, r.via]).sort(), [["Paper C1", "forward"], ["Paper R1", "backward"], ["Paper R2", "backward"]]);
  assert.equal(res.incomplete.length, 1);
  assert.equal(res.incomplete[0].part, "forward");
  assert.equal(res.incomplete[0].seedsDone, 1);
  assert.equal(res.incomplete[0].seeds, 2);
  assert.match(res.incomplete[0].error, /429/);
});

test("a complete search has no 'incomplete'", async () => {
  const fetchImpl = async url => decodeURIComponent(url).includes("filter=doi:") ? ok({ results: [work("S1")] }) : ok({ results: [] });
  const res = await citationSearch([{ doi: "10.1000/s1", title: "S1" }], { fetchImpl, retries: 0 });
  assert.equal(res.incomplete, undefined);
});

test("OpenAlex refusing the seeds does not stop the Europe PMC search", async () => {
  const fetchImpl = async url => {
    if (url.includes("api.openalex.org")) return { ok: false, status: 429, json: async () => ({}) };
    if (url.includes("/references")) return ok({ referenceList: { reference: [{ title: "A reference", pubYear: 2019, doi: "10.1000/ref", source: "MED", id: "111" }] } });
    return ok({ citationList: { citation: [{ title: "A citing paper", pubYear: 2022, doi: "10.1000/cit", source: "MED", id: "222" }] } });
  };
  const res = await citationSearch([{ doi: "10.1000/s1", pmid: "123", title: "S1" }], { fetchImpl, retries: 0, europePmc: true });
  assert.deepEqual(res.records.map(r => [r.title, r.via]).sort(), [["A citing paper", "forward"], ["A reference", "backward"]]);
  assert.equal(res.incomplete[0].part, "openalex");
  await assert.rejects(citationSearch([{ doi: "10.1000/s1" }], { fetchImpl, retries: 0 }), /429/);   // without Europe PMC: the error, as before
});

test("records found through Europe PMC get their abstract (its reference and citation lists carry none)", async () => {
  const asked = [];
  const fetchImpl = async url => {
    if (url.includes("api.openalex.org")) return { ok: false, status: 429, json: async () => ({}) };
    if (url.includes("/rest/search")) { const q = decodeURIComponent(url); asked.push(q);
      return ok({ resultList: { result: [{ source: "MED", id: "222", abstractText: "An <i>abstract</i> of the citing paper.", pmcid: "PMC9" }] } }); }
    if (url.includes("/references")) return ok({ referenceList: { reference: [{ title: "Known", pubYear: 2019, source: "MED", id: "111" }] } });
    return ok({ citationList: { citation: [{ title: "A citing paper", pubYear: 2022, source: "MED", id: "222" }, { title: "A preprint", pubYear: 2023, source: "PPR", id: "PPR5" }] } });
  };
  const res = await citationSearch([{ pmid: "123", title: "S1" }], { fetchImpl, retries: 0, europePmc: true, known: [{ pmid: "111" }] });
  const by = Object.fromEntries(res.records.map(r => [r.title, r]));
  assert.equal(by["A citing paper"].abstract, "An abstract of the citing paper.");
  assert.equal(by["A citing paper"].pmcid, "PMC9");
  assert.equal(by["A preprint"].europepmc_id, "PPR:PPR5");
  assert.equal(by["Known"].abstract, undefined);                  // already in the records: not looked up
  assert.equal(asked.length, 1);
  assert.match(asked[0], /EXT_ID:222\) AND SRC:MED/);
  assert.match(asked[0], /EXT_ID:PPR5\) AND SRC:PPR/);
  assert.equal(res.abstractsError, undefined);
});

test("fillAbstracts asks 100 records per request and leaves records it cannot find", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return ok({ resultList: { result: [{ source: "MED", id: "1", abstractText: "A" }] } }); };
  const recs = Array.from({ length: 150 }, (_, i) => ({ pmid: String(i + 1) }));
  assert.equal(await fillAbstracts(recs, { fetchImpl }), 1);
  assert.equal(calls, 2);
  assert.equal(recs[0].abstract, "A");
  assert.equal(recs[1].abstract, undefined);
});
