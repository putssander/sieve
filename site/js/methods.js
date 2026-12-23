// Accepted methods per step, with sources, and how Sieve applies them (done / partly / missing).
// Single source for the in-app "Methods & guidance" page, the "Official method" box on every step, the
// "go deeper" advice of the quick scan and docs/methods.md (node tools/build-methods.mjs).
// Rules: cite primary guidance only; keep claims to what the source says (checked against the source text,
// 10 Nov 2026); mark Sieve's gaps honestly.

const CH = "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current";
const S = {
  handbook: { name: "Cochrane Handbook", cite: "Higgins JPT et al. (eds). Cochrane Handbook for Systematic Reviews of Interventions, version 6.5.1, 2025", url: `${CH}` },
  handbook4: { name: "Cochrane Handbook ch. 4", cite: "Searching for and selecting studies, version 6.5.1, 2025", url: `${CH}/chapter-04` },
  handbook5: { name: "Cochrane Handbook ch. 5", cite: "Collecting data, version 6.5, 2024", url: `${CH}/chapter-05` },
  handbook8: { name: "Cochrane Handbook ch. 8", cite: "Assessing risk of bias in a randomized trial (RoB 2), version 6.5, 2024", url: `${CH}/chapter-08` },
  mecir: { name: "MECIR", cite: "Methodological Expectations of Cochrane Intervention Reviews, version August 2023", url: "https://www.cochrane.org/authors/handbooks-and-manuals/mecir-manual" },
  rr2024: { name: "Cochrane rapid reviews", cite: "Garritty C et al. Updated recommendations for the Cochrane rapid review methods guidance for rapid reviews of effectiveness. BMJ 2024;384:e076335", url: "https://doi.org/10.1136/bmj-2023-076335" },
  rrAI: { name: "AI in rapid reviews", cite: "Gartlehner G et al. Responsible integration of artificial intelligence in rapid reviews: a position statement from the Cochrane Rapid Reviews Methods Group. Cochrane Evid Synth Methods 2025;4:e70063", url: "https://doi.org/10.1002/cesm.70063" },
  ai2025: { name: "AI in evidence synthesis", cite: "Position statement on AI use in evidence synthesis across Cochrane, the Campbell Collaboration, JBI and the Collaboration for Environmental Evidence (endorsing RAISE), 2025", url: "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12594113/" },
  prisma: { name: "PRISMA 2020", cite: "Page MJ et al. BMJ 2021;372:n71", url: "https://doi.org/10.1136/bmj.n71" },
  prismaS: { name: "PRISMA-S", cite: "Rethlefsen ML et al. Syst Rev 2021;10:39", url: "https://doi.org/10.1186/s13643-020-01542-z" },
  prismaP: { name: "PRISMA-P", cite: "Moher D et al. Syst Rev 2015;4:1", url: "https://doi.org/10.1186/2046-4053-4-1" },
  prismaScR: { name: "PRISMA-ScR", cite: "Tricco AC et al. Ann Intern Med 2018;169:467-73", url: "https://doi.org/10.7326/M18-0850" },
  jbiScoping: { name: "JBI scoping reviews", cite: "Peters MDJ et al. Updated methodological guidance for the conduct of scoping reviews. JBI Evid Synth 2020;18(10):2119-26", url: "https://doi.org/10.11124/JBIES-20-00167" },
  jbiManual: { name: "JBI Manual, scoping reviews", cite: "Peters MDJ et al. Chapter 10: Scoping reviews. In: Aromataris E et al. (eds). JBI Manual for Evidence Synthesis", url: "https://jbi-global.atlassian.net/wiki/spaces/MANUAL/pages/355862497/10.+Scoping+reviews" },
  press: { name: "PRESS 2015", cite: "McGowan J et al. J Clin Epidemiol 2016;75:40-6", url: "https://doi.org/10.1016/j.jclinepi.2016.01.021" },
  sampson: { name: "Relative recall", cite: "Sampson M et al. BMC Med Res Methodol 2006;6:33", url: "https://doi.org/10.1186/1471-2288-6-33" },
  bramerDb: { name: "Database combinations", cite: "Bramer WM et al. Syst Rev 2017;6:245", url: "https://doi.org/10.1186/s13643-017-0644-y" },
  bramerDedup: { name: "Bramer deduplication", cite: "Bramer WM et al. J Med Libr Assoc 2016;104(3):240-3; correction 2017;105(1):111", url: "https://doi.org/10.3163/1536-5050.104.3.014" },
  hamel2021: { name: "AI for title/abstract screening", cite: "Hamel C et al. Guidance for using artificial intelligence for title and abstract screening while conducting knowledge syntheses. BMC Med Res Methodol 2021;21:285", url: "https://doi.org/10.1186/s12874-021-01451-2" },
  vembye2025: { name: "GPT as second screener", cite: "Vembye MH et al. Generative pretrained transformer models can function as highly reliable second screeners of titles and abstracts in systematic reviews: a proof of concept and common guidelines. Psychol Methods 2025", url: "https://doi.org/10.1037/met0000769" },
  waffen: { name: "Single vs. dual screening", cite: "Waffenschmidt S et al. BMC Med Res Methodol 2019;19:132", url: "https://doi.org/10.1186/s12874-019-0782-0" },
  safe: { name: "SAFE stopping procedure", cite: "Boetje J, van de Schoot R. Syst Rev 2024;13:81", url: "https://doi.org/10.1186/s13643-024-02502-7" },
  buscemi: { name: "Single vs. double extraction", cite: "Buscemi N et al. J Clin Epidemiol 2006;59:697-703", url: "https://pubmed.ncbi.nlm.nih.gov/16765272/" },
  probastAI: { name: "PROBAST+AI", cite: "Moons KGM et al. BMJ 2025;388:e082505", url: "https://doi.org/10.1136/bmj-2024-082505" },
  rob2: { name: "RoB 2", cite: "Sterne JAC et al. BMJ 2019;366:l4898", url: "https://doi.org/10.1136/bmj.l4898" },
  robinsI: { name: "ROBINS-I", cite: "Sterne JAC et al. BMJ 2016;355:i4919", url: "https://doi.org/10.1136/bmj.i4919" },
  nos: { name: "Newcastle-Ottawa Scale", cite: "Wells GA, Shea B, O'Connell D, et al. The Newcastle-Ottawa Scale (NOS) for assessing the quality of nonrandomised studies in meta-analyses. Ottawa Hospital Research Institute", url: "https://www.ohri.ca/programs/clinical_epidemiology/oxford.asp" },
  robinsI2: { name: "ROBINS-I V2 (draft)", cite: "Sterne JAC, Higgins JPT, et al. ROBINS-I V2, draft of 20 November 2025, riskofbias.info", url: "https://www.riskofbias.info/welcome/robins-i-v2" },
  quadas3: { name: "QUADAS-3", cite: "Whiting PF et al. Ann Intern Med 2026;179(4):548-55", url: "https://doi.org/10.7326/ANNALS-25-02104" },
  ictrp: { name: "WHO ICTRP", cite: "WHO International Clinical Trials Registry Platform search portal: downloading records", url: "https://www.who.int/tools/clinical-trials-registry-platform/network/who-data-set/downloading-records-from-the-ictrp-database" },
  jbiQual: { name: "JBI qualitative checklist", cite: "JBI Critical Appraisal Checklist for Qualitative Research, 2024 (JBI Manual for Evidence Synthesis)", url: "https://jbi.global/critical-appraisal-tools" },
  handbook14: { name: "Cochrane Handbook ch. 14", cite: "Completing 'Summary of findings' tables and grading the certainty of the evidence, version 6.5, 2024", url: `${CH}/chapter-14` },
  grade18: { name: "GRADE guidelines 18", cite: "Schünemann HJ et al. J Clin Epidemiol 2019;111:105-14", url: "https://doi.org/10.1016/j.jclinepi.2018.01.012" },
  cerqual: { name: "GRADE-CERQual", cite: "Lewin S et al. Implement Sci 2018;13(Suppl 1):2", url: "https://doi.org/10.1186/s13012-017-0688-3" },
  ctgov: { name: "ClinicalTrials.gov API", cite: "ClinicalTrials.gov data API v2 (U.S. National Library of Medicine)", url: "https://clinicaltrials.gov/data-api/api" },
};

export const SOURCES = S;

// The routes compared on every step (the teaching table). `scan` is Sieve's quick scan.
export const ROUTES = [
  { id: "systematic", label: "Systematic review", basis: [S.handbook, S.mecir, S.prisma] },
  { id: "rapid", label: "Rapid review", basis: [S.rr2024, S.rrAI] },
  { id: "scoping", label: "Scoping review", basis: [S.jbiScoping, S.jbiManual, S.prismaScR] },
  { id: "scan", label: "Quick scan (Sieve)", basis: [S.rrAI, S.ai2025] },
];

// status: done | partly | missing
export const METHODS = [
  {
    id: "general", title: "Across all steps",
    method: [
      [S.prisma, "Report what was done at every stage, with a flow diagram of records identified, screened, excluded (with reasons) and included."],
      [S.ai2025, "The authors stay accountable for AI use; justify and validate a tool for the specific review, keep human oversight, and report any AI that makes or suggests judgements."],
      [S.rrAI, "Do not rely on AI to fully automate any step; use it for quality assurance (e.g. flagging missed studies or extraction errors); a human verifies all AI outputs and makes the final decisions; state the tools, their tasks, model versions and prompts."],
    ],
    compare: [
      ["AI use", "Human decisions; AI only when validated for this review and fully reported (joint statement 2025).", "AI as a check next to a single reviewer, never fully automated (Cochrane RR AI position 2025).", "As for systematic reviews (JBI co-signed the joint statement).", "AI suggests at every stage; you approve the plan, decide every record, check every value and approve the summary; AI use disclosure with prompts."],
    ],
    sieve: [
      ["done", "Every AI step is a fixed prompt + JSON schema, stored per run with model and date, next to the human decision; prompts can be downloaded."],
      ["done", "Evidence quotes are checked word for word against the paper and can be opened highlighted in the text."],
      ["done", "Quick scan: no AI-only step (plan approval, blind calibration with κ, a human decision for every record, every value checked, summary approval, AI use disclosure)."],
      ["done", "Full review: an AI use statement in step 8, built from every stored run (task, model, route, date, number of items) and the human verification."],
    ],
  },
  {
    id: "protocol", title: "1 · Protocol",
    method: [
      [S.prismaP, "Define the question and eligibility criteria before searching, and register or publish the protocol (e.g. PROSPERO, OSF)."],
      [S.rr2024, "Rapid reviews: involve knowledge users in the question (rec. 1); a protocol before starting, registered where possible (rec. 2); clear eligibility criteria and any limits (rec. 3)."],
      [S.jbiScoping, "Scoping reviews: an a priori protocol with population, concept and context; report with PRISMA-ScR."],
    ],
    compare: [
      ["Protocol", "Registered protocol before searching (PRISMA-P; e.g. PROSPERO).", "Protocol before starting, registered where possible (rec. 2).", "A priori protocol with PCC (JBI).", "AI drafts criteria, search and fields; your approval fixes them, dated, as the scan's protocol."],
    ],
    sieve: [
      ["done", "Question, PICO / PICo / SPIDER / PCC, eligibility criteria with the consequence of failing each one; purpose-first choice of review type."],
      ["done", "Start from an existing document (ticket, proposal, criteria flowchart)."],
      ["missing", "Export in PRISMA-P / registration format and a frozen, dated protocol version for the full review."],
    ],
  },
  {
    id: "search", title: "2 · Search",
    method: [
      [S.mecir, "Search CENTRAL, MEDLINE and Embase if available (C24, mandatory); trial registers where relevant (C27, mandatory); reference lists (C30, mandatory); specialist databases (C25) and grey literature (C28) highly desirable; document the search (C36)."],
      [S.handbook4, "All search strategies should be peer reviewed before being run, by a librarian or information specialist (4.2.2)."],
      [S.press, "Peer review the strategy on six elements: translation of the question, Boolean/proximity operators, subject headings, text words, spelling/syntax/line numbers, limits and filters."],
      [S.rr2024, "Rapid reviews: involve an information specialist (rec. 4); at least two bibliographic databases, e.g. two of MEDLINE, CENTRAL and Embase (rec. 5); PRESS for the primary strategy, at minimum a check for errors (rec. 6); justify grey literature (rec. 7)."],
      [S.sampson, "Test the strategy against known relevant studies (relative recall)."],
      [S.bramerDb, "Embase, MEDLINE, Web of Science and Google Scholar together gave the best recall in their study."],
      [S.prismaS, "Report every database with its platform, the full strategy, limits, search date and number of records."],
      [S.ictrp, "The WHO ICTRP search portal exports results as XML or CSV, one row per trial; the same trial can still appear from several registers, linked by its registration numbers."],
    ],
    compare: [
      ["Databases", "CENTRAL, MEDLINE, Embase (MECIR C24) + registers, specialist databases, grey literature.", "At least two bibliographic databases (rec. 5).", "Broad enough for the scope (JBI).", "PubMed + Europe PMC preprints/PMC, named as a limitation."],
      ["Peer review", "Strongly recommended before running (Handbook 4.2.2; PRESS).", "PRESS for the primary strategy (rec. 6).", "Recommended.", "PRESS checklist on the search stage; peer reviewer's name recorded."],
    ],
    sieve: [
      ["done", "Validation and hold-out sets, tested live in PubMed (recall, missed articles and why), and recall per database after importing the exports."],
      ["done", "Translations of a MEDLINE (Ovid) strategy to Embase, Web of Science, PsycInfo, ACM and the Cochrane Library (CENTRAL), with a check list and an assistant review; counts per line."],
      ["partly", "PRESS: a six-element checklist with the peer reviewer's name in the quick scan; no PRESS form in step 2 yet."],
      ["done", "PRISMA-S search log per database and register (platform, coverage, date, limits, filters, records found), filled from the imports and the scan and completed by you; it feeds the PRISMA-S checklist and the search appendix."],
      ["done", "Cochrane Library (CENTRAL) translation of line strategies and of the concept blocks (search appendix)."],
      ["done", "Per database: the string, a link to the platform (filled in for Europe PMC and ACM DL; subscription databases through the user's own library login) and the check: export, import, recall of the known papers per database. Europe PMC is run live in the app (count and known papers found)."],
      ["done", "ClinicalTrials.gov searched live from the quick scan (registrations counted separately in the PRISMA flow); query translation for the WHO ICTRP portal, which has no free API (manual export)."],
      ["done", "WHO ICTRP: a query to paste in the portal, and an importer for its XML (or CSV) export; registrations of one trial in several registers (NCT, EudraCT/CTIS, ISRCTN…) are linked by their registration numbers."],
      ["missing", "Google Scholar, CINAHL and Scopus translations."],
    ],
  },
  {
    id: "records", title: "3 · Records and deduplication",
    method: [
      [S.bramerDedup, "Remove duplicates in fixed passes from strict to loose field combinations, with normalised page numbers; check the loose matches by hand."],
      [S.mecir, "Document the selection process in enough detail for a flow diagram (C41)."],
      [S.prisma, "Report records identified per source and the number of duplicates removed."],
    ],
    compare: [
      ["Duplicates", "Remove and report per source (PRISMA 2020).", "Same.", "Same.", "Linked automatically (Bramer passes); overlap between PubMed and Europe PMC shown."],
    ],
    sieve: [
      ["done", "Bramer passes A-G plus DOI/PMID, run after every import; strict matches linked automatically, the rest in a review list (docs/deduplication.md)."],
      ["done", "Duplicates are linked, not deleted; overlap per database (already found / only here)."],
    ],
  },
  {
    id: "verify", title: "4 · Verify records",
    method: [
      [S.handbook, "Check whether included reports have been retracted or corrected, and identify the version of a study that is reported (preprint vs. journal article)."],
    ],
    compare: [
      ["Reports", "Link multiple reports of one study; check retractions and errata.", "Same, where time allows.", "Same.", "Not in the scan; step 4 checks DOI, title, year and preprints."],
    ],
    sieve: [
      ["done", "DOI ↔ title ↔ year checks against Crossref, shared wrong links, erratum and supplement flags."],
      ["done", "Preprints recognised, with the published version found and used."],
      ["missing", "Automatic retraction check (Crossref / Retraction Watch data)."],
    ],
  },
  {
    id: "fulltext", title: "5 · Full text",
    method: [
      [S.prisma, "Retrieve the full text of every record that passes title/abstract screening; report reports sought and reports not retrieved."],
    ],
    compare: [
      ["Full texts", "All potentially eligible reports, via the library and authors if needed.", "Same; report what was not retrieved.", "Same.", "Open-access texts only; the others are judged on the abstract, reported as such."],
    ],
    sieve: [
      ["done", "Automatic retrieval from open sources (Europe PMC, PubMed Central, arXiv, Unpaywall), a download list for the rest, PDFs or a whole folder matched by content."],
      ["partly", "\"Reports not retrieved\" is in the flow diagram; reasons for non-retrieval are not recorded."],
    ],
  },
  {
    id: "screening", title: "6 · Screening",
    method: [
      [S.mecir, "Use (at least) two people working independently to decide whether each study meets the eligibility criteria, with a predefined way to resolve disagreements (C39, mandatory); dual title/abstract screening is desirable, not mandatory."],
      [S.handbook4, "Pilot the criteria on a sample of reports (e.g. six to eight); decide on full texts with two people independently (4.6.4). Automatic elimination of records by machine learning was not recommended at the time of writing (mid-2023); classifiers can reduce manual screening by 30% to over 90%, sometimes at a loss of up to 5% sensitivity (4.6.6.2)."],
      [S.waffen, "Single-reviewer title/abstract screening misses studies (median 5%, 13% for less experienced reviewers)."],
      [S.rr2024, "Rapid reviews: pilot screening (rec. 8); dual independent screening of a proportion of records (e.g. 20%), check agreement, continue with single screening if κ ≥ 0.8 (rec. 9); the same for full texts."],
      [S.rrAI, "AI may re-examine records excluded by a single reviewer; a human makes every final decision."],
      [S.hamel2021, "Ways to integrate AI in screening, from most to least robust; among them dual-independent screening with an AI reviewer, where another reviewer resolves records the AI excluded and the human included. Full automation (AI alone deciding on inclusion) performs poorly and should be avoided."],
      [S.vembye2025, "GPT models as independent second screeners of titles and abstracts: a proof of concept against human double screening, with common guidelines."],
      [S.jbiManual, "Scoping reviews: source selection at title/abstract and full-text level by two or more reviewers independently, after pilot testing; the protocol states how disagreements are resolved (10.2.6)."],
      [S.safe, "With prioritised (active learning) screening, use an explicit, conservative stopping rule."],
    ],
    compare: [
      ["Who screens", "Two people independently; titles/abstracts by one acceptable, full texts by two (MECIR C39; Handbook 4.6.4).", "Pilot; two people on ~20%, single screening if κ ≥ 0.8 (rec. 8-9).", "Two or more reviewers independently, titles/abstracts and full texts, after a pilot (JBI Manual 10.2.6).", "You screen every record blind and the AI is the independent second reviewer; you resolve the disagreements (Hamel 2021). Or two people blind with the AI as a check; or, faster, blind calibration (κ) then the AI suggestion shown."],
    ],
    sieve: [
      ["done", "Model runs per criterion with verified quotes; sensitivity, specificity and κ against your decisions; disagreements first; full-text exclusions require a reason."],
      ["done", "Quick scan: you screen every record blind with the AI as independent second reviewer and resolve the disagreements (κ shown); or, faster, a blind calibration sample and then the AI suggestion shown."],
      ["done", "Two people: a blind copy of the project for the second reviewer (here or on another computer, without your decisions or model runs), for titles and abstracts and for full texts; their decisions come back as a small file; κ between you and a consensus step that keeps both original decisions."],
      ["done", "Quick scan, two-person mode: both screen blind, consensus on disagreements, then the AI flags records you both excluded that it would keep (Cochrane RR AI position: AI to flag missed studies)."],
      ["done", "Prioritised screening (Review tools → 3, standalone): active learning with ASReview's models (1.x light model, ELAS u4, embeddings + SVM; scores identical to scikit-learn), the SAFE stopping checks per phase, a second model for phase 2, κ with a second reviewer, export to ASReview (docs/prioritised-screening.md)."],
      ["done", "AI screening with evidence per criterion: at full text by default (optional at title/abstract) every criterion comes with a verbatim quote and a one-line reason before its Yes / No / Unclear, checked against the paper (✓ found, ✗ not in source) and highlighted in it, as in data extraction; a criterion without a quoted passage is Unclear, not Yes."],
      ["done", "A No needs evidence: a criterion the model answers No without a quote from the source counts as Unclear for the decision, so the record goes to you instead of being excluded on something the source does not report (an abstract rarely says whether a dataset is available). The model's own answer is kept and shown."],
      ["done", "Criteria judged at full text only: in step 1 you can mark a criterion that an abstract rarely reports (such as whether the data can be obtained). At title/abstract it then does not count for the decision, so it cannot exclude a record there; at full text it counts as usual. Changing the mark re-derives the title/abstract decisions from the answers already given. Cochrane Handbook v6.5.1, ch. 4, 4.6.3: at title/abstract, remove obviously irrelevant reports and be over-inclusive."],
      ["done", "Records without an abstract: step 6 says how many there are before a title/abstract model run (the model would see only the title and mostly answer Unclear); \"Fetch missing abstracts\" in step 3 completes them from PubMed and Europe PMC, and removes model answers given on the title alone so they are screened again. Citation-search records from Europe PMC get their abstract when they are found (its reference and citation lists carry none)."],
      ["done", "Screening workbench in step 6 (what screening tools such as Rayyan offer): keywords that suggest inclusion or exclusion highlighted in green and red (a trailing * matches any ending; the search terms can be taken over), your own labels per record, search and filters (text, decision, label, keywords, year), keyboard shortcuts (I, E, U, ← →), bulk actions on the records shown (a decision only for undecided records, logged as a bulk decision with the filter used; never for full-text exclusions, which need a reason per record), exclusion reasons from the criteria at both stages, and an RIS export with Rayyan-style notes (decision, labels, reasons) that Rayyan, EndNote and Zotero read; Rayyan exports (CSV or RIS) bring their decisions, labels and reasons in, and records with a conflict between Rayyan reviewers are left undecided. Highlights and order help you read; they never decide."],
      ["done", "Filter \"possible RCTs\" in step 6 (as Covidence's RCT classifier, but with a published rule): the Cochrane Highly Sensitive Search Strategy for PubMed (sensitivity- and precision-maximizing, 2008) applied to each record; it filters, it never decides."],
      ["done", "A team that divides the records (step 6 → Working with a team): each record by one person, two people per record (pairs rotate, so every pair has a κ), or two people on a sample (e.g. 20%) and one on the rest; each person gets a package with only their records and works blind; returned decisions are merged, agreed ones adopted (never over your own), disagreements resolved with everyone's original kept, κ per pair. Reproducible: the same records and people give the same plan."],
      ["done", "Order \"most likely relevant first\" in step 6: re-ranked after every decision from your includes and excludes (TF-IDF + Naive Bayes, ASReview's 1.x default model); it sets the order only. A \"When to stop\" panel shows the SAFE checks (irrelevant in a row, % screened, known papers included) on the decisions made one by one; the full two-phase SAFE procedure is in the standalone tool (Review tools → 3)."],
    ],
  },
  {
    id: "extraction", title: "7 · Data extraction and risk of bias",
    method: [
      [S.mecir, "Use a piloted data collection form (C43, mandatory); two people independently extract outcome data (C46, mandatory) and preferably study characteristics (C45, highly desirable)."],
      [S.handbook5, "More than one person should extract data from every report; at minimum, data needing interpretation and data critical to the results are extracted independently by two people (5.5.2)."],
      [S.buscemi, "Single extraction produces more errors than double extraction."],
      [S.rr2024, "Rapid reviews: limit extraction to the most important fields (rec. 10); pilot (rec. 11); one person extracts, a second verifies critical data (rec. 12)."],
      [S.mecir, "Assess the risk of bias of each study result that contributes to an outcome in the summary of findings, with RoB 2 for randomized trials (C52, mandatory); (at least) two people independently, with a predefined way to resolve disagreements (C53, mandatory); justify each judgement (C54) and record its source, e.g. a quotation (C55)."],
      [S.rr2024, "Rapid reviews: validated, study-design-specific tools (rec. 14); at least for the most important outcomes (rec. 15); one person assesses and a second verifies the judgements (rec. 16)."],
      [S.rob2, "Five domains, judged low risk, some concerns or high risk; the overall generally follows the worst domain, and several domains with some concerns can make it high."],
      [S.robinsI, "Seven domains for non-randomised studies of interventions, judged low, moderate, serious or critical (or no information); the overall is at least as severe as the worst domain."],
      [S.jbiManual, "Scoping reviews: data extraction is called charting; pilot it with at least two members of the team (10.2.7)."],
      [S.robinsI2, "Version 2 (draft, Nov 2025): six domains (the deviations domain is folded into confounding, variant B for a per-protocol effect); no 'no information' level; the lowest overall is low except for concerns about uncontrolled confounding; a triage step stops at critical."],
      [S.quadas3, "Diagnostic accuracy, superseding QUADAS-2: define the ideal test accuracy trial, judge per accuracy estimate in four domains (participants, index test, target condition, analysis) as low, high or insufficient information, with a formal overall for risk of bias and for applicability."],
      [S.probastAI, "Prediction models: model development judged for quality concerns and model evaluation for risk of bias, four domains each with applicability for three; each part gets its own overall (low if all low, high if any high, otherwise unclear)."],
    ],
    compare: [
      ["Extraction", "Two people independently for outcome data (MECIR C46); piloted form (C43).", "One extracts, a second verifies critical data (rec. 12).", "Data charting, piloted by at least two team members (JBI Manual 10.2.7).", "AI extracts with quotes; you check every value against its quote."],
      ["Risk of bias", "Validated tool (RoB 2 for RCTs), two people independently (C52-C53).", "Validated, design-specific tool; one assesses, a second verifies (rec. 14-16).", "Optional (PRISMA-ScR items 12 and 16).", "Optional appraisal stage: the tool for the design, AI drafts with quotes, you judge every domain; or skipped and named as a limitation."],
    ],
    sieve: [
      ["done", "Every value with a verified quote; two runs compared field by field; the human verifies each cell (disagreements and unverified quotes first)."],
      ["done", "Pilot run and run checks (completeness, verified quotes, core-only rule)."],
      ["done", "Risk of bias / quality: RoB 2, Cochrane RoB 1 (2011, to match earlier reviews or Covidence templates), ROBINS-I (2016 and the V2 draft), QUADAS-3 (and QUADAS-2), PROBAST+AI with its development and evaluation parts, the JBI qualitative checklist and the Newcastle-Ottawa Scale (cohort and case-control; stars per item, the overall by the reviewers with a rule from the protocol, as the scale sets no cut-off); AI drafts per domain with a quote checked word for word, a person judges every domain, the overall follows the tool's rule (overall applicability too, where the tool has one); traffic-light table, summary per domain, CSV."],
      ["done", "Second reviewer for extraction and risk of bias in the blind copy: values compared field by field, judgements domain by domain, consensus recorded."],
      ["done", "Meta-analysis per outcome (Cochrane Handbook chapter 10): risk ratio, odds ratio, risk difference, mean difference, standardised mean difference (Hedges' g) or generic inverse variance; fixed effect or random effects (REML, as recommended by Veroniki et al. 2016, or DerSimonian-Laird), optional Hartung-Knapp adjustment, prediction interval, Q, I² and τ²; 0.5 added to zero cells; RevMan-style forest plot (SVG) and a results sentence. Checked against metafor on the BCG trials. Numbers come from the extraction fields; values you have not verified are marked."],
      ["partly", "QUADAS-3 judges each accuracy estimate and PROBAST+AI each model and evaluation type; Sieve keeps one judgement per study, so the estimate, model or evaluation judged is named in the notes."],
    ],
  },
  {
    id: "report", title: "8 · Report",
    method: [
      [S.prisma, "Flow diagram and the 27-item checklist."],
      [S.prismaS, "Search appendix with every full strategy."],
      [S.rr2024, "Rapid reviews: describe the restricted methods and discuss their limitations (rec. 24); GRADE if time and resources allow, with a summary of findings table and footnotes (rec. 21), limited to the main comparison and critical outcomes (rec. 22), one person rates and a second verifies (rec. 23)."],
      [S.mecir, "Assess the certainty of the body of evidence for each outcome with the five GRADE considerations (C74, mandatory) and justify every judgement (C75, mandatory)."],
      [S.handbook14, "Randomised trials start at high certainty and non-randomised studies at low (or high with ROBINS-I, rating down for risk of bias); rate down for risk of bias, inconsistency, indirectness, imprecision and publication bias; rate up for a large effect, a dose-response gradient or plausible confounding."],
      [S.cerqual, "For qualitative findings: confidence from methodological limitations, coherence, adequacy of data and relevance, starting from high confidence; explain every assessment."],
      [S.ai2025, "A transparent statement of AI use and its validation."],
    ],
    compare: [
      ["Reporting", "PRISMA 2020 + PRISMA-S; certainty of evidence (GRADE, MECIR C74-C75).", "PRISMA; GRADE if time allows (rec. 21-23); the restricted methods and their limitations (rec. 24).", "PRISMA-ScR.", "Labelled an evidence scan; optional GRADE / CERQual per finding; limitations written from what was done; AI use disclosure."],
    ],
    sieve: [
      ["done", "PRISMA 2020 counts and diagram, inclusion/exclusion per criterion, a methods draft built from what was run, a search appendix with all strategies and translations."],
      ["done", "PRISMA 2020, PRISMA-ScR and PRISMA-S checklists, each item with what Sieve holds for this project and where (Markdown export with a page column)."],
      ["done", "Certainty per outcome or finding: GRADE (with the ROBINS-I start and three levels down for risk of bias, GRADE 18) or GRADE-CERQual; AI drafts, the person rates with a reason for every concern; a second person verifies each rating (rec. 23); summary-of-findings table with footnotes."],
      ["done", "AI use statement for the full review, built from the stored runs."],
    ],
  },
  {
    id: "scan", title: "Quick scan",
    method: [
      [S.rrAI, "No step fully automated; AI as a check next to one human reviewer; the human verifies all AI outputs and makes the final decisions; disclose tools, tasks, model versions and prompts."],
      [S.rr2024, "The scan borrows the rapid review safeguards: protocol first (rec. 2), PRESS (rec. 6), pilot and calibration with κ (rec. 8-9), verified extraction (rec. 12), explicit limitations (rec. 24)."],
      [S.ai2025, "Accountability stays with the author; AI use is reported."],
    ],
    compare: [
      ["What it is", "Not a systematic review.", "Not a rapid review: fewer databases, no risk of bias, no GRADE (rec. 5, 14-23).", "Can seed a scoping review's search and charting.", "An AI-assisted evidence scan: a fast, transparent first look that continues as a full review in the same project."],
    ],
    sieve: [
      ["done", "Plan approved as a dated protocol; PRESS checklist; blind calibration with κ; every record and every value decided or checked by you; summary approval; limitations and AI use disclosure written from what was done."],
      ["done", "Optional appraisal stage (risk of bias / quality) and certainty per finding (GRADE / CERQual); a two-person screening mode and a blind copy for a second reviewer."],
      ["done", "Auto mode: every AI step runs unattended and writes a manuscript draft (methods and results from what was run; introduction and discussion by the model) labelled UNVERIFIED AI DRAFT, with per section what a person has checked; no human decision, check or rating is written by the run."],
    ],
  },
];

// Gaps in order of priority for a systematic review.
// Per step, behind the ⓘ: where to read more (Wikipedia, the key publication), the software reviewers widely use for
// that step, and how Sieve compares. Every link and DOI was checked to resolve to the paper named (8 Dec 2026).
const W = t => ({ name: `Wikipedia: ${t.replace(/_/g, " ").replace(/ \(.*\)$/, "")}`, url: `https://en.wikipedia.org/wiki/${t}` });
const P = {
  prospero: { name: "PROSPERO", cite: "Booth A et al. The nuts and bolts of PROSPERO. Syst Rev 2012;1:2", url: "https://doi.org/10.1186/2046-4053-1-2" },
  polyglot: { name: "Polyglot Search Translator", cite: "Clark JM et al. J Med Libr Assoc 2020;108(2):195-207", url: "https://doi.org/10.5195/jmla.2020.834" },
  asysd: { name: "ASySD", cite: "Hair K et al. BMC Biol 2023;21:189", url: "https://doi.org/10.1186/s12915-023-01686-z" },
  deduklick: { name: "Deduklick", cite: "Borissov N et al. Syst Rev 2022;11:172", url: "https://doi.org/10.1186/s13643-022-02045-9" },
  unpaywall: { name: "Unpaywall data", cite: "Piwowar H et al. The state of OA. PeerJ 2018;6:e4375", url: "https://doi.org/10.7717/peerj.4375" },
  asreview: { name: "ASReview", cite: "van de Schoot R et al. Nat Mach Intell 2021;3:125-33", url: "https://doi.org/10.1038/s42256-020-00287-7" },
  rayyan: { name: "Rayyan", cite: "Ouzzani M et al. Syst Rev 2016;5:210", url: "https://doi.org/10.1186/s13643-016-0384-4" },
  grade: { name: "GRADE", cite: "Guyatt GH et al. BMJ 2008;336:924-6", url: "https://doi.org/10.1136/bmj.39489.470347.AD" },
  robvis: { name: "robvis", cite: "McGuinness LA, Higgins JPT. Res Synth Methods 2021;12(1):55-61", url: "https://doi.org/10.1002/jrsm.1411" },
  prisma2020app: { name: "PRISMA2020 flow diagram app", cite: "Haddaway NR et al. Campbell Syst Rev 2022;18:e1230", url: "https://doi.org/10.1002/cl2.1230" },
  metafor: { name: "metafor (R)", cite: "Viechtbauer W. J Stat Softw 2010;36(3):1-48", url: "https://doi.org/10.18637/jss.v036.i03" },
};
// Homepages of the tools named per step (checked 2026-12-08; Embase, Covidence and DistillerSR block automated checks).
export const TOOL_LINKS = {
  "PROSPERO": "https://www.crd.york.ac.uk/prospero/", "OSF Registries": "https://osf.io/registries",
  "Word templates (Cochrane, JBI)": "https://jbi-global-wiki.refined.site/space/MANUAL",
  "Ovid": "https://ovidsp.ovid.com", "PubMed": "https://pubmed.ncbi.nlm.nih.gov", "Embase.com": "https://www.embase.com",
  "Polyglot Search Translator": "https://sr-accelerator.com/#/polyglot", "Yale MeSH Analyzer": "https://mesh.med.yale.edu",
  "PubReMiner": "https://hgserver2.amc.nl/cgi-bin/miner/miner2.cgi",
  "EndNote": "https://endnote.com", "Covidence": "https://www.covidence.org", "Rayyan": "https://www.rayyan.ai",
  "ASySD": "https://camarades.shinyapps.io/ASySD/", "Deduklick": "https://www.risklick.ch/deduklick",
  "Zotero": "https://www.zotero.org", "Crossref": "https://www.crossref.org",
  "LibKey Nomad": "https://thirdiron.com/downloadnomad/", "Unpaywall extension": "https://unpaywall.org/products/extension",
  "ASReview": "https://asreview.nl", "EPPI-Reviewer": "https://eppi.ioe.ac.uk/cms/er4/", "DistillerSR": "https://www.distillersr.com",
  "SRDR+": "https://srdrplus.ahrq.gov", "robvis": "https://mcguinlu.shinyapps.io/robvis/", "GRADEpro GDT": "https://www.gradepro.org",
  "PRISMA2020 app": "https://estech.shinyapps.io/prisma_flowdiagram/", "RevMan": "https://revman.cochrane.org",
  "metafor (R)": "https://www.metafor-project.org", "Word": "https://www.microsoft.com/microsoft-365/word",
};
// A tool entry can name several tools ("Covidence, Rayyan"; "EndNote “Find Full Text”, Zotero …"): split at top-level
// commas and give each its homepage, matched on the name it starts with.
export function toolParts(name) {
  const parts = []; let depth = 0, cur = "";
  for (const ch of name) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { parts.push(cur.trim()); cur = ""; } else cur += ch; }
  parts.push(cur.trim());
  return parts.filter(Boolean).map(text => {
    const key = Object.keys(TOOL_LINKS).filter(k => text.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    return { text, url: key ? TOOL_LINKS[key] : "" };
  });
}

export const STEP_CONTEXT = {
  protocol: { read: [W("PICO_process"), W("Systematic_review")], pubs: [S.prismaP, P.prospero],
    tools: [["PROSPERO", "register the protocol (health)", P.prospero], ["OSF Registries", "register, any field"], ["Word templates (Cochrane, JBI)", "write it"]],
    sieve: "Drafts the question, PICO and criteria from your document and keeps them structured for every later step. It does not register: copy the text into PROSPERO or OSF." },
  search: { read: [W("Medical_Subject_Headings")], pubs: [S.prismaS, S.press],
    tools: [["Ovid, PubMed, Embase.com", "run the search"], ["Polyglot Search Translator", "translate syntax between databases", P.polyglot], ["Yale MeSH Analyzer, PubReMiner", "find terms"]],
    sieve: "Builds concept blocks, tests them against articles you already know (relative recall) and writes the syntax per database. It runs PubMed and Europe PMC itself; other databases you run and import." },
  records: { read: [W("Reference_management_software")], pubs: [S.bramerDedup],
    tools: [["EndNote", "Bramer's method, by hand"], ["Covidence, Rayyan", "built-in duplicate check"], ["ASySD, Deduklick", "automated deduplication", P.asysd]],
    sieve: "Bramer's field combinations in the browser: strict matches removed automatically, uncertain ones shown as pairs. RIS and a removal log out, for EndNote, ASReview or Covidence." },
  verify: { read: [W("Digital_object_identifier"), W("Retraction_in_academic_publishing")], pubs: [S.handbook4],
    tools: [["Zotero, EndNote", "metadata lookup and retraction alerts"], ["Crossref", "DOI metadata"]],
    sieve: "Checks that each record points to the right paper (Crossref) before screening. Not yet: retraction flags; Zotero or EndNote give those." },
  fulltext: { read: [W("Open_access")], pubs: [P.unpaywall],
    tools: [["EndNote “Find Full Text”, Zotero “Find Full Text”", "open copies and library links"], ["LibKey Nomad, Unpaywall extension", "a PDF link while browsing"]],
    sieve: "Open copies first (Europe PMC, PubMed Central, Unpaywall); the rest with its browser extension in your own browser, where you log in or pass checks. Every PDF is checked against its record." },
  screening: { read: [W("Active_learning_(machine_learning)")], pubs: [S.safe, P.asreview, S.hamel2021],
    tools: [["Covidence", "dual screening, conflicts"], ["Rayyan", "dual screening", P.rayyan], ["ASReview", "prioritised screening, active learning", P.asreview], ["EPPI-Reviewer, DistillerSR", "screening with machine learning"]],
    sieve: "Each criterion judged with a quote you can check, next to your own blind decision; prioritised screening with SAFE stopping, as in ASReview. Reads and writes files for ASReview, Rayyan and Covidence." },
  extraction: { read: [W("GRADE_approach")], pubs: [S.buscemi, S.rob2, P.grade],
    tools: [["Covidence, SRDR+, EPPI-Reviewer", "extraction forms"], ["robvis", "risk-of-bias figures", P.robvis], ["GRADEpro GDT", "summary of findings"]],
    sieve: "Your own form; AI drafts each value with a verbatim quote that is checked in the paper, and you verify every cell. Risk of bias and certainty as drafts that you judge." },
  report: { read: [W("Preferred_Reporting_Items_for_Systematic_Reviews_and_Meta-Analyses")], pubs: [S.prisma, P.prisma2020app],
    tools: [["PRISMA2020 app", "flow diagram", P.prisma2020app], ["RevMan, metafor (R)", "meta-analysis", P.metafor], ["Word", "the manuscript"]],
    sieve: "Flow diagram, PRISMA checklist, AI use statement and a manuscript draft from what was done. Not included: meta-analysis; export the data to RevMan or R." },
};

export const GAPS = [
  "Synthesis beyond a single pooled estimate: subgroup and sensitivity analyses, a structured synthesis without meta-analysis (SWiM), and risk of bias due to missing evidence (ROB-ME, funnel plots). Meta-analysis per outcome is in step 7.",
  "Several reports of one study linked as one study (PRISMA 2020 counts studies and reports; Covidence merges them); now: duplicates and trial registration numbers are linked, other companion reports are not.",
  "Contacting study authors for missing or unclear data: a log per study (what was asked, when, the answer), as Cochrane Handbook chapter 5 asks.",
  "Grey literature beyond preprints and trial registers (theses, conference abstracts, websites): other sources can be imported and are logged, but are not searched from Sieve.",
  "Retraction check; protocol export (PRISMA-P / registration).",
  "Judgements per accuracy estimate (QUADAS-3) or per model and evaluation type (PROBAST+AI) instead of one per study.",
  "A PRESS form in step 2 (the quick scan has the six-element check).",
  "The second SAFE phase (random sample of the rest, a second model) inside a project; step 6 shows the phase-1 checks, the full procedure is in Review tools → 3.",
  "Google Scholar, CINAHL and Scopus translations.",
  "A shared online project for a team (several people screening at once, as in Covidence or ASReview's server); now: blind copies and Excel sheets that are sent back.",
  "Export to RevMan Web (Covidence does this for Cochrane reviews); now: Excel or CSV.",
  "Living reviews: re-running the search on a schedule with only the new records to screen (now: a new search with a date window).",
];

export const methodFor = id => METHODS.find(m => m.id === id);

export function methodsMarkdown() {
  const out = ["# Methods in Sieve: accepted guidance per step", "",
    "Generated by `node tools/build-methods.mjs` from site/js/methods.js (also in the app: Methods & guidance, and an \"Official method\" box on every step).", "",
    "Status: ✓ done · ◐ partly · ✗ missing", "",
    "## Routes and their guidance", "", ...ROUTES.map(r => `- **${r.label}**: ${r.basis.map(b => `${b.name}, ${b.cite} (${b.url})`).join("; ")}`), ""];
  const mark = { done: "✓", partly: "◐", missing: "✗" };
  for (const s of METHODS) {
    out.push(`## ${s.title}`, "", "**Accepted method**", "");
    for (const [src, text] of s.method) out.push(`- ${text} *${src.name}: ${src.cite}* (${src.url})`);
    if (s.compare?.length) {
      out.push("", `| | ${ROUTES.map(r => r.label).join(" | ")} |`, `|---|${ROUTES.map(() => "---").join("|")}|`);
      for (const [label, ...cells] of s.compare) out.push(`| ${label} | ${cells.join(" | ")} |`);
    }
    out.push("", "**In Sieve**", "");
    for (const [st, text] of s.sieve) out.push(`- ${mark[st]} ${text}`);
    out.push("");
  }
  out.push("## Gaps, in order of priority", "", ...GAPS.map((g, i) => `${i + 1}. ${g}`), "");
  return out.join("\n");
}
