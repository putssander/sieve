// Europe PMC and OpenAlex as whole-search sources in step 3 (site/js/sources.js): translation and paging.
import test from "node:test";
import assert from "node:assert/strict";
import { openAlexSearchString, openAlexNotes, openAlexFilter, periodFromBlocks, openAlexAll, europePmcAll, europePmcSearchString } from "../site/js/sources.js";

const blocks = [
  { id: "a", terms: ['"adverse drug event*"[tiab]', "pharmacovigilance[tiab]", "Drug-Related Side Effects and Adverse Reactions[mh]", "pharmacovigilance[tiab]"] },
  { id: "b", terms: ['"natural language processing"[tiab]', "NLP", "co-infection*[tiab]", "systematic review[pt]"] },
  { id: "c", terms: ["2015:2023[dp]"] },
  { id: "x", role: "exclude", terms: ["twitter[tiab]"] },
];

test("OpenAlex: phrases quoted, truncation stemmed, MeSH as words, PubMed-only fields and dates out, exclusions as NOT", () => {
  assert.equal(openAlexSearchString(blocks),
    '("adverse drug event" OR pharmacovigilance OR "Drug-Related Side Effects and Adverse Reactions") AND ("natural language processing" OR NLP OR "co-infection") NOT ((twitter))');
  const notes = openAlexNotes(blocks).join(" | ");
  assert.match(notes, /stemmed/); assert.match(notes, /MeSH/); assert.match(notes, /period as a filter/); assert.match(notes, /PubMed-only/);
});

test("OpenAlex: no comma or bar reaches the filter (they separate filters and values there)", () => {
  const q = openAlexSearchString([{ terms: ['"drugs, adverse"[tiab]', "a|b[tiab]"] }]);
  assert.ok(!/[,|]/.test(q), q);
});

test("period from a [dp] term, as a filter", () => {
  assert.deepEqual(periodFromBlocks(blocks), { from: "2015-01-01", to: "2023-12-31" });
  assert.deepEqual(periodFromBlocks([{ terms: ["2020/03:2020/04/16[dp]"] }]), { from: "2020-03-01", to: "2020-04-16" });
  assert.equal(periodFromBlocks([{ terms: ["x[tiab]"] }]), null);
  assert.match(openAlexFilter("x", { from: "2015-01-01", to: "2023-12-31" }), /from_publication_date:2015-01-01,to_publication_date:2023-12-31/);
});

const reply = body => ({ ok: true, status: 200, json: async () => body });
const work = i => ({ id: `https://openalex.org/W${i}`, display_name: `Paper ${i}`, publication_year: 2020, doi: `https://doi.org/10.1/${i}`, ids: {}, authorships: [], abstract_inverted_index: { word: [0] } });

test("OpenAlex without a key: page paging, at most 10,000; with a key: cursor paging", async () => {
  const urls = [];
  const fake = async u => { urls.push(u); const page = Number(new URL(u).searchParams.get("page") || 1); return reply({ meta: { count: 250 }, results: page <= 3 ? Array.from({ length: page < 3 ? 100 : 50 }, (_, i) => work(page * 1000 + i)) : [] }); };
  const r = await openAlexAll("x", { fetchImpl: fake });
  assert.equal(r.records.length, 250); assert.equal(urls.length, 3); assert.ok(urls.every(u => /per_page=100/.test(u) && /page=\d/.test(u)));
  assert.equal(r.records[0].title, "Paper 1000"); assert.equal(r.records[0].abstract, "word");
  const curl = [];
  const fakeKey = async u => { curl.push(u); const c = new URL(u).searchParams.get("cursor"); return reply({ meta: { count: 150, next_cursor: c === "*" ? "n1" : null }, results: Array.from({ length: c === "*" ? 100 : 50 }, (_, i) => work(i)) }); };
  const k = await openAlexAll("x", { key: "K", fetchImpl: fakeKey });
  assert.equal(k.records.length, 150); assert.match(curl[0], /cursor=\*/); assert.match(curl[1], /cursor=n1/); assert.match(curl[0], /api_key=K/);
  await assert.rejects(openAlexAll("x".repeat(1501), { fetchImpl: fake }), /1,500/);
});

test("Europe PMC: cursorMark paging until the count; the string carries the [dp] period as PUB_YEAR", async () => {
  assert.match(europePmcSearchString(blocks), /PUB_YEAR:\[2015 TO 2023\]/);
  const fake = async u => { const c = new URL(u).searchParams.get("cursorMark"); return reply({ hitCount: 1500, nextCursorMark: c === "*" ? "c2" : "c3", resultList: { result: Array.from({ length: c === "*" ? 1000 : 500 }, (_, i) => ({ id: String(i), source: "MED", pmid: String(i), title: "T." })) } }); };
  const r = await europePmcAll("q", { fetchImpl: fake });
  assert.equal(r.count, 1500); assert.equal(r.records.length, 1500); assert.equal(r.records[0].title, "T");
});
