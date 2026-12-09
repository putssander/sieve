// Follow-ups to the methods gaps: full-text screening by a second reviewer, the PRISMA-S search log, certainty
// verification in the limitations and checklists.
import test from "node:test";
import assert from "node:assert/strict";
import { blindCopy, decisionsFile, mergeDecisions, compareScreening, resolveScreening } from "../site/js/team.js";
import { parseSource, guessPlatform, searchLog, logGaps, setLogField, searchLogMarkdown, isRegister } from "../site/js/searchlog.js";
import { itemStatus } from "../site/js/reporting.js";
import { scanLimits, goDeeperAdvice } from "../site/js/scan.js";

const project = () => ({
  id: "p1", name: "Test", protocol: { question: "Q", framework: "PICO", elements: [], review_type: "systematic", purpose: "answer" },
  criteria: [{ id: "pop", label: "Adults", description: "18+" }],
  search: { blocks: [], versions: [], validation: [], holdout: [] },
  records: [
    { rid: "1", title: "A", source: "PubMed 2026-11-02" }, { rid: "2", title: "B", source: "MEDLINE (Ovid)" },
    { rid: "3", title: "C", source: "Embase" }, { rid: "4", title: "D", source: "ClinicalTrials.gov (scan)", is_register: true },
  ],
  fulltext: {}, resolve: {},
  screening: { runs: {}, human: { 1: { decision: "Include" }, 2: { decision: "Include" }, 3: { decision: "Include" } }, human_ft: { 1: { decision: "Include" }, 2: { decision: "Exclude", reason: "no outcome" }, 3: { decision: "Include" } } },
  extraction: { fields: [], runs: {}, human: {} },
});

test("second reviewer: full-text screening goes into the copy's tasks, comes back and is compared", () => {
  const p = project();
  const copy = blindCopy(p, "Ann", { screening: [], screening_ft: ["1", "2", "3"], page: "screening" }, { id: "c1" });
  assert.deepEqual(copy.screening.human_ft, {}, "blind: no full-text decisions in the copy");
  copy.screening.human_ft = { 1: { decision: "Include" }, 2: { decision: "Include" }, 3: { decision: "Exclude", reason: "design" } };
  const file = decisionsFile(copy);
  assert.equal(Object.keys(file.screening_ft).length, 3);
  const res = mergeDecisions(p, file);
  assert.equal(res.screening_ft, 3);
  const s = compareScreening(p, "Ann", ["1", "2", "3"], "human_ft");
  assert.equal(s.n, 3);
  assert.deepEqual(s.conflicts.sort(), ["2", "3"]);
  resolveScreening(p, "2", "Ann", "Include", "consensus", "human_ft");
  assert.equal(p.screening.human_ft["2"].decision, "Include");
  assert.equal(p.screening.human_ft["2"].first, "Exclude", "the original decision is kept");
  assert.equal(compareScreening(p, "Ann", ["1", "2", "3"], "human_ft").open.length, 1);
  assert.equal(compareScreening(p, "Ann", ["1", "2", "3"], "human").n, 0, "title/abstract comparison untouched");
});

test("search log: rows per database from the imports and the scan, platform suggested, gaps listed", () => {
  assert.deepEqual(parseSource("PubMed 2026-11-02"), { db: "PubMed", date: "2026-11-02" });
  assert.deepEqual(parseSource("Europe PMC (scan)"), { db: "Europe PMC", date: "" });
  assert.equal(guessPlatform("MEDLINE (Ovid)"), "Ovid");
  assert.equal(guessPlatform("Cochrane CENTRAL"), "Cochrane Library (Wiley)");
  assert.equal(guessPlatform("Something new"), "");
  assert.ok(isRegister("ClinicalTrials.gov") && isRegister("WHO ICTRP") && !isRegister("Embase"));
  const p = project();
  p.scan = { search: { date: "2026-11-10", pubmed: { query: "q", count: 120, fetched: 100, ids: [] }, europepmc: { query: "e", count: 30, fetched: 10, ids: [] } } };
  let rows = searchLog(p);
  const pm = rows.find(r => r.db === "PubMed");
  assert.equal(pm.imported, 1);
  assert.equal(pm.found, 120);
  assert.equal(pm.date, "2026-11-10", "the latest date of the source");
  assert.match(pm.limits, /100 most relevant/);
  assert.ok(rows.find(r => r.db === "ClinicalTrials.gov").register);
  let g = logGaps(rows);
  assert.ok(g.confirmed.includes("PubMed"), "a suggested platform still needs confirming");
  assert.ok(g.date.includes("Embase") && g.limits.includes("Embase"));
  setLogField(p, "embase", "Embase", "platform", "Embase.com");
  setLogField(p, "embase", "Embase", "date", "2026-11-03");
  setLogField(p, "embase", "Embase", "limits", "none");
  setLogField(p, "who-ictrp", "WHO ICTRP", "db", "WHO ICTRP");
  rows = searchLog(p);
  const em = rows.find(r => r.db === "Embase");
  assert.equal(em.platform, "Embase.com");
  assert.equal(em.platformGuessed, false);
  assert.ok(rows.find(r => r.db === "WHO ICTRP")?.register, "a source added by hand, without records");
  g = logGaps(rows);
  assert.ok(!g.date.includes("Embase") && !g.limits.includes("Embase"));
  const md = searchLogMarkdown(rows);
  assert.match(md, /\| Embase \| Embase\.com \|  \| 2026-11-03 \| none \|/);
  assert.match(md, /not recorded/, "an empty field is never reported as 'none'");
});

test("PRISMA-S items 1, 9, 13 come from the search log once complete", () => {
  const base = { sources: ["Embase"], searchDates: [], strategies: true, registers: false, identified: 3 };
  const row = { db: "Embase", platform: "Embase.com", platformGuessed: false, date: "2026-11-03", limits: "none", filters: "", register: false };
  assert.equal(itemStatus("prismaS", "1", { ...base, searchLog: [row] }).status, "sieve");
  assert.equal(itemStatus("prismaS", "1", { ...base, searchLog: [{ ...row, platformGuessed: true }] }).status, "partly", "a guessed platform is not reported as done");
  assert.equal(itemStatus("prismaS", "9", { ...base, searchLog: [row] }).status, "sieve");
  assert.equal(itemStatus("prismaS", "9", { ...base, searchLog: [{ ...row, limits: "" }] }).status, "partly");
  assert.equal(itemStatus("prismaS", "13", { ...base, searchLog: [row] }).status, "sieve");
  assert.equal(itemStatus("prismaS", "10", { ...base, searchLog: [row] }).status, "you", "filters not recorded");
  assert.equal(itemStatus("prismaS", "3", { ...base, searchLog: [row, { ...row, db: "WHO ICTRP", register: true }] }).status, "sieve");
});

test("certainty verified by a second person: limitations and the rapid-review route", () => {
  const f = { screened: 10, humanChecked: 10, selected: 0, certainty: "GRADE" };
  assert.ok(scanLimits({}, f).some(l => /rec\. 23: a second person should verify/.test(l)));
  assert.ok(scanLimits({}, { ...f, certainty: "GRADE, verified by a second person" }).some(l => /with GRADE by the author, and verified by a second person/.test(l)));
  const p = { id: "x", protocol: { purpose: "decision" }, records: [], scan: {} };
  const rapid = c => goDeeperAdvice(p, { selected: 0, withText: 0, certainty: c }).routes.find(r => r.id === "rapid").items.find(i => /rec\. 23/.test(i.text));
  assert.equal(rapid("GRADE").done, false);
  assert.equal(rapid("GRADE, verified by a second person").done, true);
});

import { ROB_TOOLS, robSchema, robPrompt, robComplete, robSummary, suggestTool, levelOf, applicabilityOverall, overallParts, allLevels } from "../site/js/rob.js";

test("QUADAS-3: four domains, insufficient information, formal overall for risk of bias and applicability", () => {
  const t = ROB_TOOLS.quadas3;
  assert.deepEqual(t.domains.map(d => d.label), ["Participants", "Index test", "Target condition", "Analysis"]);
  assert.deepEqual(t.domains.map(d => !!d.applicability), [true, true, true, false]);
  assert.deepEqual(t.levels.map(l => l.id), ["low", "high", "ii"], "no 'unclear' level");
  const j = (...v) => Object.fromEntries(v.map((x, i) => [`D${i + 1}`, x]));
  assert.equal(t.overall(j("low", "low", "low", "low")), "low");
  assert.equal(t.overall(j("low", "ii", "low", "low")), "ii");
  assert.equal(t.overall(j("high", "ii", "low", "low")), "high");
  assert.equal(applicabilityOverall(t, { D1: "low", D2: "low", D3: "ii" }), "ii");
  assert.equal(applicabilityOverall(t, { D1: "low", D2: "high", D3: "ii" }), "high");
  assert.equal(applicabilityOverall(t, { D1: "low", D2: "low" }), null, "incomplete");
  assert.deepEqual(robSchema(t).properties.applicability.properties.D1.enum, ["low", "high", "ii"]);
  assert.match(robPrompt({ protocol: { question: "q" } }, t, { rid: "1", title: "x" }, ""), /usually "ii"/);
  assert.equal(suggestTool({ protocol: { question: "Diagnostic accuracy of ultrasound", elements: [], framework: "PIRD" }, criteria: [] }), "quadas3");
});

test("ROBINS-I V2 (draft): six domains, domain 1 has its own levels, no 'no information', overall follows the worst", () => {
  const t = ROB_TOOLS.robinsI2;
  assert.equal(t.domains.length, 6);
  assert.ok(!t.levels.some(l => l.id === "ni") && !t.domains[0].levels.some(l => l.id === "ni"));
  assert.equal(t.domains[0].levels[0].id, "low_xc");
  const all = (d1, rest) => ({ D1: d1, D2: rest, D3: rest, D4: rest, D5: rest, D6: rest });
  assert.equal(t.overall(all("low_xc", "low")), "low_xc");
  assert.equal(t.overall({ ...all("low_xc", "low"), D4: "moderate" }), "moderate");
  assert.equal(t.overall({ ...all("moderate", "low"), D5: "serious" }), "serious");
  assert.equal(t.overall({ ...all("low_xc", "low"), D2: "critical" }), "critical");
  assert.deepEqual(robSchema(t).properties.domains.properties.D1.properties.judgement.enum, ["low_xc", "moderate", "serious", "critical"]);
  assert.deepEqual(robSchema(t).properties.domains.properties.D2.properties.judgement.enum, ["low", "moderate", "serious", "critical"]);
  assert.equal(levelOf(t, "low_xc").label, "Low (except for uncontrolled confounding)");
  assert.equal(levelOf(t, "low_xc", true).label, "Low, except for concerns about uncontrolled confounding");
  assert.ok(allLevels(t).length === 5);
  const sum = robSummary(t, [{ domains: all("low_xc", "low") }, { domains: all("serious", "moderate") }]);
  assert.deepEqual(sum[0].n, { low_xc: 1, moderate: 0, serious: 1, critical: 0 });
  assert.match(robPrompt({ protocol: { question: "q" } }, t, { rid: "1", title: "x" }, ""), /part B/);
  assert.match(t.note, /draft/i);
});

test("PROBAST+AI: development (quality) and evaluation (risk of bias), each with its own overall", () => {
  const t = ROB_TOOLS.probastAI;
  const dev = v => ({ D1: v[0], D2: v[1], D3: v[2], D4: v[3] }), ev = v => ({ E1: v[0], E2: v[1], E3: v[2], E4: v[3] });
  const na = ["na", "na", "na", "na"], low = ["low", "low", "low", "low"];
  assert.equal(t.overall({ ...dev(low), ...ev(na) }), "low", "development only: the quality concern");
  assert.equal(t.overall({ ...dev(["low", "high", "low", "low"]), ...ev(low) }), "low", "both: the headline is the evaluation's risk of bias");
  assert.equal(t.overall({ ...dev(na), ...ev(["low", "unclear", "low", "low"]) }), "unclear");
  assert.equal(t.overall({ ...dev(na), ...ev(["low", "unclear", "high", "low"]) }), "high");
  assert.equal(t.overall({ ...dev(na), ...ev(na) }), null);
  assert.match(t.check({ ...dev(na), ...ev(na) }), /at least one part/);
  assert.match(t.check({ ...dev(["na", "low", "low", "low"]), ...ev(low) }), /whole part/);
  assert.equal(robComplete(t, { domains: { ...dev(["na", "low", "low", "low"]), ...ev(low) }, overall: "low" }), false, "a half-assessed part is never complete");
  const parts = overallParts(t, { domains: { ...dev(["low", "high", "low", "low"]), ...ev(low) } });
  assert.deepEqual(parts.map(x => [x.part, x.id]), [["dev", "high"], ["eval", "low"]]);
  assert.match(parts[0].text, /Development: quality concern high/);
  assert.equal(applicabilityOverall(t, { D1: "low", D2: "low", D3: "unclear", E1: "na", E2: "na", E3: "na" }, t.parts[0]), "unclear");
  assert.equal(applicabilityOverall(t, { E1: "na", E2: "na", E3: "na" }, t.parts[1]), "na");
  assert.match(robPrompt({ protocol: { question: "q" } }, t, { rid: "1", title: "x" }, ""), /development only, evaluation \(validation\) only, or both/);
});

import { parseIctrp, ictrpClean, trialIds, ictrpLink, ICTRP_CSV_COLUMNS } from "../site/js/registers.js";
import { dedupe } from "../site/js/dedup.js";

// Synthetic records in the structure of the portal's exports (made-up trials; quirks as in real exports).
const XML = `<?xml version='1.0' encoding='UTF-8' ?>
<Trials_downloaded_from_ICTRP>
  <Trial><Export_date>09/18/2026 10:42:00</Export_date>
    <Internal_Number>1
    </Internal_Number>
    <TrialID>NCT09000001
    </TrialID>
    <Public_title>Exercise for falls in older adults
    </Public_title>
    <Scientific_title>A randomised trial of exercise &amp; balance training
    </Scientific_title>
    <Acronym/>
    <Primary_sponsor>Example University
    </Primary_sponsor>
    <Prospective_registration>Yes
    </Prospective_registration>
    <Date_registration3>20240115
    </Date_registration3>
    <Date_registration>15/01/2024
    </Date_registration>
    <Source_Register>ClinicalTrials.gov
    </Source_Register>
    <web_address>https://clinicaltrials.gov/study/NCT09000001
    </web_address>
    <Recruitment_Status>Recruiting
    </Recruitment_Status>
    <Study_type>Interventional
    </Study_type>
    <Phase>N/A
    </Phase>
    <Countries>Netherlands;Belgium
    </Countries>
    <Inclusion_Criteria>Inclusion Criteria:&#x0D;&lt;br&gt;&#x0D;&lt;br&gt;  -  aged 65 or over
    </Inclusion_Criteria>
    <Condition>Falls;Frailty
    </Condition>
    <Intervention>Behavioral: Exercise
    </Intervention>
    <Primary_outcome>Falls at 12 months
    </Primary_outcome>
    <Secondary_ID>2023-500123-45;LOCAL-77
    </Secondary_ID>
    <results_date_posted/>
  </Trial>
  <Trial>
    <TrialID>CTIS2023-500123-45-00
    </TrialID>
    <Public_title>Exercise and falls (EU)
    </Public_title>
    <Date_registration3>20240201
    </Date_registration3>
    <Source_Register>CTIS
    </Source_Register>
    <Secondary_ID>NIL
    </Secondary_ID>
  </Trial>
  <Trial>
    <TrialID>ISRCTN12345678
    </TrialID>
    <Public_title>Another trial
    </Public_title>
    <Date_registration>2023-05-02
    </Date_registration>
  </Trial>
</Trials_downloaded_from_ICTRP>`;

test("WHO ICTRP: the XML export becomes register records; values cleaned; one trial from two registers is linked", () => {
  const res = parseIctrp(XML);
  assert.equal(res.format, "xml");
  assert.equal(res.records.length, 3);
  const [a, b, c] = res.records;
  assert.equal(a.rid, "NCT09000001");
  assert.equal(a.nct_id, "NCT09000001");
  assert.equal(a.year, "2024");
  assert.equal(a.registered, "2024-01-15");
  assert.equal(a.authors, "Example University");
  assert.equal(a.journal, "ClinicalTrials.gov registration (via WHO ICTRP)");
  assert.equal(a.prospective, "Yes");
  assert.ok(a.is_register);
  assert.deepEqual(a.secondary_ids, ["EU:2023-500123-45"], "free-text local codes ignored");
  assert.match(a.abstract, /Scientific title: A randomised trial of exercise & balance training/);
  assert.match(a.abstract, /Conditions: Falls; Frailty\./);
  assert.match(a.abstract, /Inclusion criteria: - aged 65 or over/);
  assert.ok(!/<br>|&lt;|\r/.test(a.abstract));
  assert.equal(b.link, ictrpLink("CTIS2023-500123-45-00"));
  assert.equal(c.year, "2023", "a date without Date_registration3");
  const recs = res.records.map(r => ({ ...r }));
  const d = dedupe(recs);
  assert.equal(d.linked, 1);
  assert.equal(recs.find(r => r.rid === "CTIS2023-500123-45-00").duplicate_of, "NCT09000001");
  assert.equal(recs.find(r => r.rid === "ISRCTN12345678").duplicate_of, undefined);
});

test("WHO ICTRP: CSV export with an overflowing row; registration numbers normalised", () => {
  const head = 'TrialID,"Last Refreshed on","Public title","Scientific title",Acronym,"Primary sponsor","Date registration","Date registration3","Export date","Source Register","web address","Recruitment Status","other records","Inclusion agemin","Inclusion agemax","Inclusion gender","Date enrollement","Target size","Study type","Study design",Phase,Countries,"Contact Firstname","Contact Lastname","Contact Address","Contact Email","Contact Tel","Contact Affiliation","Inclusion Criteria","Exclusion Criteria",Condition,Intervention,"Primary outcome","Secondary outcome","Secondary ID","Source Name","Secondary Sponsor","Ethics Status","Ethics Approval Date","Ethics Contact Name","Ethics Contact Address","Ethics Contact Phone","Ethics Contact Email","results yes no","results date posted","results url link","results url protocol","results date completed","results date first publication","results summary","results baseline char","results adverse events","results outcome measures","results ipd plan","results ipd description","Prospective registration","Bridging flag truefalse","Bridged type"';
  const cols = head.split(",").length;
  assert.equal(cols, ICTRP_CSV_COLUMNS);
  const row = (vals, n = cols) => Array.from({ length: n }, (_, i) => (vals[i] !== undefined ? `"${vals[i]}"` : '""')).join(",");
  const csv = [head,
    row(["EUCTR2017-004972-74-DE", "", "A bone trial", "", "", "Sponsor", "01/02/2018", "  20180201", "", "EU Clinical Trials Register", "", "Not Recruiting", "", "", "", "<br>Female: yes<br>Male: no<br>"]),
    row(["EUCTR2017-004972-74-HU", "", "A bone trial", "", "", "Sponsor", "01/02/2018", "  20180202"]),
    row(["CTRI/2024/06/068269", "", "Broken row"], cols + 2),
  ].join("\n");
  const res = parseIctrp(csv);
  assert.equal(res.format, "csv");
  assert.equal(res.records.length, 2);
  assert.equal(res.skipped.length, 1);
  assert.match(res.skipped[0].reason, /60 columns instead of 58/);
  assert.equal(res.records[0].year, "2018");
  const recs = res.records.map(r => ({ ...r }));
  dedupe(recs);
  assert.equal(recs[1].duplicate_of, "EUCTR2017-004972-74-DE", "EudraCT entries per member state are one trial");
  assert.deepEqual(trialIds("NCT01234567; EUCTR2013-005551-32-CZ; CTIS2023-503294-37-00; ISRCTN15313991; CTRI/2024/03/063640; NIL"),
    ["NCT01234567", "EU:2013-005551-32", "EU:2023-503294-37", "ISRCTN15313991", "CTRI/2024/03/063640"]);
  assert.equal(ictrpClean("  a&#x0D;&lt;br&gt;b  \n   "), "a\nb");
  assert.throws(() => parseIctrp("PMID- 1\nTI  - x"), /not a WHO ICTRP export/);
});

test("trial registrations with different numbers are never linked on title alone", () => {
  const recs = [
    { rid: "IRCT2014041217230N1", trial_id: "IRCT2014041217230N1", title: "Effect of a drug on pain in adults after surgery", authors: "Uni", year: "2014", journal: "IRCT registration (via WHO ICTRP)", is_register: true },
    { rid: "IRCT2014042617430N1", trial_id: "IRCT2014042617430N1", title: "Effect of a drug on pain in adults after surgery", authors: "Uni", year: "2014", journal: "IRCT registration (via WHO ICTRP)", is_register: true },
  ];
  const res = dedupe(recs);
  assert.equal(res.linked, 0);
  assert.match(res.review[0].reason, /different numbers/);
});
