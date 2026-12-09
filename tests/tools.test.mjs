// Standalone review tools: record types (reviews, errata, registrations), citation search helpers, RIS export,
// and the deduplication safeguards added after the comparison with a librarian's EndNote deduplication.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyRecord } from "../site/js/recordtypes.js";
import { abstractFromIndex, openAlexToRecord } from "../site/js/citations.js";
import { toRis, parseRis } from "../site/js/bibparse.js";
import { dedupe, titleNorm } from "../site/js/dedup.js";

test("reviews: title, document type and abstract; 'medication review' studies are not reviews", () => {
  const c = t => classifyRecord(typeof t === "string" ? { title: t } : t).review;
  assert.equal(c("Deep learning for adverse drug event extraction: a systematic review and meta-analysis"), "yes");
  assert.equal(c("Levodopa-induced dyskinesia: an updated review of pharmacological treatments"), "yes");
  assert.equal(c("Conducting medication reviews: a comparative study between ChatGPT-4 and pharmacists"), "no");
  assert.equal(c("Comparative assessment of manual chart review and adverse drug event identification using artificial intelligence"), "no");
  assert.equal(c("Attitudes and barriers to lipoprotein(a) testing: a survey of providers"), "no");
  assert.equal(c({ title: "Machine learning in pharmacovigilance", doctype: "Review", abstract: "In this review we summarise the literature on drug safety." }), "yes");
  assert.equal(c({ title: "T-cell engagers in prostate cancer", doctype: "Review" }), "check");
  assert.equal(classifyRecord({ title: "Erratum: Detecting adverse drug events" }).type, "erratum");
  assert.equal(classifyRecord({ title: "Efficacy of etanercept", journal: "clinicaltrials.gov." }).type, "registration");
  assert.equal(classifyRecord({ title: "LLMs for ADE detection", journal: "medRxiv" }).type, "preprint");
});

test("OpenAlex works become records (abstract from the inverted index)", () => {
  assert.equal(abstractFromIndex({ drug: [1], Adverse: [0], events: [2] }), "Adverse drug events");
  const r = openAlexToRecord({ id: "https://openalex.org/W1", doi: "https://doi.org/10.1234/ABC", display_name: "T", publication_year: 2020,
    authorships: [{ author: { display_name: "Wichor M. Bramer" } }], biblio: { volume: "104", first_page: "240", last_page: "243" }, primary_location: { source: { display_name: "J Med Libr Assoc" } } });
  assert.equal(r.doi, "10.1234/abc"); assert.equal(r.authors, "Bramer, Wichor M."); assert.equal(r.pages, "240-243"); assert.equal(r.openalex, "W1");
});

test("RIS export reads back", () => {
  const [r] = parseRis(toRis([{ title: "A title", authors: "Bramer, W.; Giustini, D.", year: "2016", journal: "J Med Libr Assoc", volume: "104", pages: "240-243", doi: "10.3163/1536-5050.104.3.014", abstract: "Text", doctype: "Review" }]));
  assert.equal(r.title, "A title"); assert.equal(r.authors, "Bramer, W.; Giustini, D."); assert.equal(r.pages, "240-243"); assert.equal(r.doctype, "Review");
});

const rec = (rid, o) => ({ rid, source: "x", ...o });
test("dedup: abstracts sharing a supplement DOI are kept apart, not sent for checking", () => {
  const R = [rec("1", { title: "Identifying the period of heightened risk for adrenal insufficiency in advanced cancer", authors: "Archambault, A.", doi: "10.1002/pds.5891", year: "2024" }),
    rec("2", { title: "Clinical responses to immune checkpoint inhibitors in non-small cell lung cancer", authors: "Mittal, R.", doi: "10.1002/pds.5891", year: "2024" })];
  const r = dedupe(R);
  assert.equal(r.linked, 0); assert.equal(r.review.length, 0); assert.equal(r.distinctAuto.length, 1);
});
test("dedup: two abstracts in one supplement sharing a co-author go to the check list", () => {
  const R = [rec("1", { title: "Use of ACTH stimulation test to diagnose adrenocortical insufficiency in children", authors: "Boyd, J.; Shah, K.", doi: "10.1002/pbc.27713", pages: "S117" }),
    rec("2", { title: "ACTH stimulation test to diagnose adrenocortical insufficiency in pediatric HCT recipients", authors: "Shah, K.; Goyal, R.", doi: "10.1002/pbc.27713", pages: "S214-S215" })];
  const r = dedupe(R);
  assert.equal(r.linked, 0); assert.equal(r.review.length, 1);
});
test("dedup: same specific title, shared author, year ±1 → linked (Bramer row F: 'usually true duplicates')", () => {
  const t = "Multi-feature machine learning for enhanced drug-drug interaction prediction";
  const r = dedupe([rec("1", { title: t, authors: "Feng, Q.; Huang, X.", year: "2025", journal: "J Biomed Inform" }), rec("2", { title: t, authors: "Feng, Qiuyang; Huang, Xia", year: "2026", journal: "Journal of Biomedical Informatics" })]);
  assert.equal(r.linked, 1);
  const two = dedupe([rec("1", { title: "Comparative efficacy and safety of tofacitinib and biologics as induction therapy", authors: "Rubin, D. T.", journal: "United European Gastroenterology Journal", pages: "A305" }),
    rec("2", { title: "Comparative efficacy and safety of tofacitinib and biologics as induction therapy", authors: "Rubin, D. T.", journal: "Value in Health", pages: "A180" })]);
  assert.equal(two.linked, 0, "the same abstract at two meetings stays two records");
});
test("dedup: CINAHL's appended conference name does not hide a duplicate", () => {
  assert.equal(titleNorm("Learning to Identify Severe Maternal Morbidity from Electronic Health Records...MEDINFO 2019, the 17th World Congress on Medical and Health Informatics, August 25-30, 2019, Lyon, France"),
    titleNorm("Learning to Identify Severe Maternal Morbidity from Electronic Health Records"));
});
