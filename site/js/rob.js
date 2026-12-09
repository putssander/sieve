// Risk of bias / quality appraisal (MECIR C52-C53; Cochrane rapid review guidance rec. 14-16). A validated tool per
// study design; the AI drafts a judgement per domain with a verbatim quote, a person makes every judgement and a
// second person assesses independently (systematic review) or verifies (rapid review). Pure functions (node-tested).
// Domain names and judgement levels follow the published tools; the hints are short paraphrases, not tool text:
// use the full signalling questions of each tool (linked) when you judge.
import { sourceBlock } from "./prompts.js";
import { hashKey } from "./hash.js";

const str = d => (d ? { type: "string", description: d } : { type: "string" });
const obj = properties => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

// tone: ok | warn | err | crit | none (status colours, always shown with the symbol and the label)
const L = (id, label, tone, sym) => ({ id, label, tone, sym });
const LOW = L("low", "Low", "ok", "+"), HIGH = L("high", "High", "err", "×"), UNCLEAR = L("unclear", "Unclear", "warn", "?");
const II = L("ii", "Insufficient information", "warn", "?"), NA = L("na", "Part not assessed", "none", "–");
// Newcastle-Ottawa: a star per item (two possible for comparability); the overall is the reviewers' call.
const STAR = L("star", "Star", "ok", "★"), NOSTAR = L("nostar", "No star", "err", "–");
const STARS2 = [L("star2", "Two stars", "ok", "★★"), L("star", "One star", "warn", "★"), NOSTAR];
const NOS_OVERALL = [L("good", "Good", "ok", "+"), L("fair", "Fair", "warn", "?"), L("poor", "Poor", "err", "×")];
// Stars of a Newcastle-Ottawa assessment (0-9).
export const nosStars = (domains = {}) => Object.values(domains).reduce((n, v) => n + (v === "star2" ? 2 : v === "star" ? 1 : 0), 0);
// "Low if all low; high if any high; otherwise the 'not enough information' level" (QUADAS-3, PROBAST+AI).
const worst = (v, mid) => (!v.length || v.some(x => !x) ? null : v.includes("high") ? "high" : v.every(x => x === "low") ? "low" : mid);

export const ROB_TOOLS = {
  rob2: {
    id: "rob2", name: "RoB 2", for: "randomised trials",
    cite: "Sterne JAC et al. RoB 2: a revised tool for assessing risk of bias in randomised trials. BMJ 2019;366:l4898", url: "https://doi.org/10.1136/bmj.l4898", tool: "https://www.riskofbias.info/welcome/rob-2-0-tool",
    levels: [L("low", "Low risk", "ok", "+"), L("some", "Some concerns", "warn", "−"), L("high", "High risk", "err", "×")],
    domains: [
      { id: "D1", label: "Randomisation process", hint: "random sequence, allocation concealed, baseline differences that suggest a problem" },
      { id: "D2", label: "Deviations from intended interventions", hint: "awareness of assignment, deviations because of the trial context, appropriate analysis (e.g. intention to treat)" },
      { id: "D3", label: "Missing outcome data", hint: "outcome data for (nearly) all participants; if not, could missingness depend on the true value" },
      { id: "D4", label: "Measurement of the outcome", hint: "appropriate method, same in both groups, assessors aware of the intervention" },
      { id: "D5", label: "Selection of the reported result", hint: "analysed as pre-specified; result not selected from several measurements or analyses" },
    ],
    overallRule: "Low if all domains are low; high if any domain is high, or if several domains with some concerns together substantially lower confidence (your judgement); otherwise some concerns. You can override the proposed judgement.",
    overall(j) { const v = Object.values(j); if (!v.length || v.some(x => !x)) return null; return v.includes("high") ? "high" : v.every(x => x === "low") ? "low" : "some"; },
  },
  rob1: {
    id: "rob1", name: "Cochrane RoB 1 (2011)", for: "randomised trials, to match an earlier review or a Covidence template (new Cochrane reviews use RoB 2)",
    cite: "Higgins JPT et al. The Cochrane Collaboration's tool for assessing risk of bias in randomised trials. BMJ 2011;343:d5928", url: "https://doi.org/10.1136/bmj.d5928",
    tool: "https://handbook-5-1.cochrane.org/chapter_8/8_5_the_cochrane_collaborations_tool_for_assessing_risk_of_bias.htm",
    levels: [LOW, UNCLEAR, HIGH],
    domains: [
      { id: "sequence", label: "Random sequence generation (selection bias)", hint: "how the allocation sequence was made, e.g. computer random numbers vs date of birth" },
      { id: "concealment", label: "Allocation concealment (selection bias)", hint: "could recruiters foresee the next assignment, e.g. central allocation vs open lists" },
      { id: "blinding_pp", label: "Blinding of participants and personnel (performance bias)", hint: "who knew the assigned intervention during the trial, and could that affect the outcome" },
      { id: "blinding_oa", label: "Blinding of outcome assessment (detection bias)", hint: "did outcome assessors know the assignment; judge per outcome if it differs" },
      { id: "incomplete", label: "Incomplete outcome data (attrition bias)", hint: "missing data per group, reasons, and how they were handled in the analysis" },
      { id: "selective", label: "Selective reporting (reporting bias)", hint: "all pre-specified outcomes reported (protocol or registration)" },
      { id: "other", label: "Other bias", hint: "other problems, e.g. stopped early for benefit, baseline imbalance" },
    ],
    overallRule: "Cochrane Handbook 5.1 table 8.7.a: low if all key domains are low; high if one or more key domains are high; otherwise unclear. Decide which domains are key for the outcome; you can override the proposed judgement.",
    overall(j) { return worst(Object.values(j), "unclear"); },
  },
  robinsI: {
    id: "robinsI", name: "ROBINS-I", for: "non-randomised studies of interventions",
    note: "The published 2016 version. Version 2 is available as a draft (ROBINS-I V2, 20 Nov 2025): choose it per review or per study if your protocol says so.",
    cite: "Sterne JAC et al. ROBINS-I: a tool for assessing risk of bias in non-randomised studies of interventions. BMJ 2016;355:i4919", url: "https://doi.org/10.1136/bmj.i4919", tool: "https://www.riskofbias.info/welcome/home",
    levels: [L("low", "Low", "ok", "+"), L("moderate", "Moderate", "warn", "−"), L("serious", "Serious", "err", "×"), L("critical", "Critical", "crit", "!"), L("ni", "No information", "none", "?")],
    domains: [
      { id: "D1", label: "Confounding", hint: "important confounders measured and controlled for" },
      { id: "D2", label: "Selection of participants", hint: "selection into the study related to intervention and outcome; start of follow-up and intervention coincide" },
      { id: "D3", label: "Classification of interventions", hint: "intervention groups clearly defined and recorded at the start" },
      { id: "D4", label: "Deviations from intended interventions", hint: "deviations beyond usual practice, balanced co-interventions" },
      { id: "D5", label: "Missing data", hint: "outcome, intervention and confounder data for (nearly) all participants" },
      { id: "D6", label: "Measurement of outcomes", hint: "outcome measure comparable between groups, assessors aware of the intervention" },
      { id: "D7", label: "Selection of the reported result", hint: "result selected from several outcomes, analyses or subgroups" },
    ],
    overallRule: "The overall judgement is at least as severe as the most severe domain: low only if all domains are low; critical if any is critical; no information if information is missing in a key domain and nothing points to serious or critical.",
    overall(j) {
      const v = Object.values(j); if (!v.length || v.some(x => !x)) return null;
      for (const lv of ["critical", "serious"]) if (v.includes(lv)) return lv;
      return v.includes("ni") ? "ni" : v.includes("moderate") ? "moderate" : "low";
    },
  },
  robinsI2: {
    id: "robinsI2", name: "ROBINS-I V2 (draft)", for: "non-randomised (cohort) studies of interventions",
    note: "Draft of 20 November 2025, subject to change; the published ROBINS-I (2016) stays available. It assesses one result. Decide first whether to assess at all (part B): if there was no attempt to control for confounding and confounding is so large that the result should not be considered (B2), or the outcome was measured inappropriately (B3), the result is at critical risk of bias and no further assessment is needed. Question C4 (did the analysis account for switches or other protocol deviations?) sets the effect (intention-to-treat or per-protocol) and the variant of domain 1. Record B and C4 in the notes.",
    cite: "Sterne JAC, Higgins JPT, et al. ROBINS-I V2: Risk Of Bias In Non-randomized Studies - of Interventions, version 2. Draft of 20 November 2025. riskofbias.info (CC BY-NC-ND 4.0)", url: "https://www.riskofbias.info/welcome/robins-i-v2", tool: "https://www.riskofbias.info/welcome/robins-i-v2",
    levels: [L("low", "Low", "ok", "+"), L("moderate", "Moderate", "warn", "−"), L("serious", "Serious", "err", "×"), L("critical", "Critical", "crit", "!")],
    domains: [
      { id: "D1", label: "Confounding", hint: "important baseline (and, for a per-protocol effect, time-varying) confounders controlled with an appropriate method and measured validly; negative controls or bias analysis",
        levels: [L("low_xc", "Low (except for uncontrolled confounding)", "ok", "+"), L("moderate", "Moderate", "warn", "−"), L("serious", "Serious", "err", "×"), L("critical", "Critical", "crit", "!")] },
      { id: "D2", label: "Classification of interventions", hint: "strategies distinguishable at the start of follow-up (immortal time); classification not influenced by the outcome; other misclassification" },
      { id: "D3", label: "Selection of participants into the study (or analysis)", hint: "follow-up starts with the intervention; early events not excluded; selection on post-intervention characteristics, or corrected for" },
      { id: "D4", label: "Missing data", hint: "complete data on intervention, outcome and confounders; otherwise an appropriate analysis (e.g. imputation under a plausible assumption)" },
      { id: "D5", label: "Measurement of the outcome", hint: "measurement could differ between groups; assessors aware of the intervention, and could that have influenced it" },
      { id: "D6", label: "Selection of the reported result", hint: "analysed as pre-specified; not selected from several outcome measurements, analyses or subgroups" },
    ],
    overallRule: "Defaults to the most severe domain: low (except for concerns about uncontrolled confounding) if domain 1 is that and all others are low; moderate if any domain is moderate and none serious or critical; serious if any is serious and none critical; critical if any is critical. Several moderate (or serious) domains can add up to serious (or critical): override the proposal with a reason.",
    ask: "First apply part B: if there was no attempt to control for confounding and confounding is so large that the result should not be considered, or the outcome measurement was inappropriate, judge the result 'critical' overall and say so in overall_rationale. Name in overall_rationale whether the analysis estimates the intention-to-treat or the per-protocol effect (question C4).",
    overallLevels: [L("low_xc", "Low, except for concerns about uncontrolled confounding", "ok", "+"), L("moderate", "Moderate", "warn", "−"), L("serious", "Serious", "err", "×"), L("critical", "Critical", "crit", "!")],
    overall(j) {
      const v = Object.values(j); if (!v.length || v.some(x => !x)) return null;
      for (const lv of ["critical", "serious", "moderate"]) if (v.includes(lv)) return lv;
      return "low_xc";
    },
  },
  quadas3: {
    id: "quadas3", name: "QUADAS-3", for: "diagnostic test accuracy studies",
    note: "Before judging: state the synthesis question(s) and define the ideal test accuracy trial for each (phases 1-2), and draw the study's flow (phase 3). QUADAS-3 judges each accuracy estimate (phase 4); Sieve keeps one judgement per study, so judge the estimate that matters most for your synthesis and name it in the notes. Comparative accuracy: use QUADAS-C as well.",
    cite: "Whiting PF, Tomlinson E, Rutjes AWS, et al. QUADAS-3: a revised tool for the quality assessment of diagnostic test accuracy studies. Ann Intern Med 2026;179(4):548-55", url: "https://doi.org/10.7326/ANNALS-25-02104", tool: "https://www.bristol.ac.uk/population-health-sciences/projects/quadas/quadas-3/quadas-3-tool/",
    levels: [LOW, HIGH, II],
    applLevels: [LOW, HIGH, II],
    domains: [
      { id: "D1", label: "Participants", hint: "single-gate design, prospective, consecutive or random sample, representative of the intended-use population", applicability: true },
      { id: "D2", label: "Index test", hint: "conducted and interpreted as recommended, blind to the reference standard, with the information available in practice; threshold standard or pre-specified", applicability: true },
      { id: "D3", label: "Target condition", hint: "reference standard identifies the condition, in all participants and the same way, without the index test, blind to it, at an appropriate interval", applicability: true },
      { id: "D4", label: "Analysis", hint: "all participants analysed, missing data handled, unit of analysis as in the ideal trial, sensitivity and specificity calculated appropriately" },
    ],
    ask: "Judge the accuracy estimate that matters most for the review question and name it (index test, threshold, target condition) in overall_rationale.",
    overallRule: "Low if all domains are low; high if any domain is high; insufficient information if any domain has insufficient information and none is high. Applicability concerns get an overall judgement the same way (domains 1-3). Use 'insufficient information' only when too little is reported to judge.",
    overallLevels: [L("low", "Low risk of bias", "ok", "+"), L("high", "High risk of bias", "err", "×"), L("ii", "Insufficient information", "warn", "?")],
    overall: j => worst(Object.values(j), "ii"),
    applicabilityOverall: true,
  },
  quadas2: {
    id: "quadas2", name: "QUADAS-2", for: "diagnostic accuracy studies",
    note: "Superseded by QUADAS-3 (Whiting PF et al. Ann Intern Med 2026). Use QUADAS-2 only when your protocol names it (e.g. a review that started before 2026).",
    cite: "Whiting PF et al. QUADAS-2: a revised tool for the quality assessment of diagnostic accuracy studies. Ann Intern Med 2011;155:529-36", url: "https://doi.org/10.7326/0003-4819-155-8-201110180-00009", tool: "https://www.bristol.ac.uk/population-health-sciences/projects/quadas/quadas-2/",
    levels: [LOW, HIGH, UNCLEAR],
    domains: [
      { id: "D1", label: "Patient selection", hint: "consecutive or random sample, case-control design avoided, inappropriate exclusions avoided", applicability: true },
      { id: "D2", label: "Index test", hint: "interpreted without knowledge of the reference standard; threshold pre-specified", applicability: true },
      { id: "D3", label: "Reference standard", hint: "likely to classify the target condition correctly; interpreted without knowledge of the index test", applicability: true },
      { id: "D4", label: "Flow and timing", hint: "appropriate interval, same reference standard for all, all patients included in the analysis" },
    ],
    overallRule: "No summary score: low risk of bias only if every domain is low; if one or more domains are high or unclear the study may be judged at risk of bias. Applicability concerns are judged separately for the first three domains.",
    overallLevels: [L("low", "Low risk of bias", "ok", "+"), L("atrisk", "At risk of bias", "err", "×")],
    overall(j) { const v = Object.values(j); if (!v.length || v.some(x => !x)) return null; return v.every(x => x === "low") ? "low" : "atrisk"; },
  },
  probastAI: {
    id: "probastAI", name: "PROBAST+AI", for: "prediction model studies (regression or AI)",
    note: "Two parts, each with its own overall judgement: model development is judged for quality concerns (D1-D4), model evaluation for risk of bias (E1-E4), both with applicability for domains 1-3. Development only: the development part; evaluation (validation) only: the evaluation part; both in one study: both parts. Mark every domain of a part you do not assess as 'Part not assessed'. Judge E4 for the evaluation that matters for your question (apparent, internal or external) and note which. An overall high may be reclassified with a reason (e.g. no external validation, but a large development set with internal validation and the other domains low).",
    cite: "Moons KGM, Damen JAA, Kaul T, et al. PROBAST+AI: an updated quality, risk of bias, and applicability assessment tool for prediction models using regression or artificial intelligence methods. BMJ 2025;388:e082505", url: "https://doi.org/10.1136/bmj-2024-082505", tool: "https://www.probast.org/",
    levels: [LOW, HIGH, UNCLEAR, NA],
    applLevels: [LOW, HIGH, UNCLEAR, NA],
    parts: [
      { id: "dev", label: "Development", judged: "quality concern", domains: ["D1", "D2", "D3", "D4"] },
      { id: "eval", label: "Evaluation", judged: "risk of bias", domains: ["E1", "E2", "E3", "E4"] },
    ],
    domains: [
      { id: "D1", part: "dev", label: "Development · Participants and data sources", hint: "appropriate data sources and design; inclusions and exclusions give a representative dataset", applicability: true },
      { id: "D2", part: "dev", label: "Development · Predictors", hint: "defined, assessed and pre-processed alike for all, without knowledge of the outcome, available at the time of use", applicability: true },
      { id: "D3", part: "dev", label: "Development · Outcome", hint: "defined and assessed appropriately and alike for all, without knowledge of the predictors, at an appropriate interval", applicability: true },
      { id: "D4", part: "dev", label: "Development · Analysis", hint: "reasonable sample size; predictors and missing or censored data handled appropriately; recalibration after class-imbalance methods; overfitting addressed" },
      { id: "E1", part: "eval", label: "Evaluation · Participants and data sources", hint: "appropriate data sources and design; inclusions and exclusions give a representative dataset", applicability: true },
      { id: "E2", part: "eval", label: "Evaluation · Predictors", hint: "defined, assessed and pre-processed alike for all, without knowledge of the outcome, available at the time of use", applicability: true },
      { id: "E3", part: "eval", label: "Evaluation · Outcome", hint: "defined and assessed appropriately and alike for all, without knowledge of the predictors, at an appropriate interval", applicability: true },
      { id: "E4", part: "eval", label: "Evaluation · Analysis", hint: "not apparent performance only; reasonable sample size; missing data; no data leakage; resampling repeats every development step; calibration, discrimination (and net benefit) evaluated appropriately" },
    ],
    overallRule: "Per part: low if all four domains are low; high if at least one is high; unclear if at least one is unclear and none is high. Development gives the overall quality concern, evaluation the overall risk of bias; applicability gets an overall per part the same way (domains 1-3). The overall shown is the evaluation's risk of bias when that part is assessed, otherwise the development's quality concern.",
    ask: "First classify the study: model development only, evaluation (validation) only, or both. Development domains (D1-D4) are judged for quality concerns, evaluation domains (E1-E4) for risk of bias. Give \"na\" for every domain and applicability item of a part the study does not have. For E4, judge the evaluation that matters most (external if reported) and say which in the rationale. overall = the evaluation's risk of bias if evaluated, otherwise the development's quality concern.",
    overallLevels: [L("low", "Low", "ok", "+"), L("high", "High", "err", "×"), L("unclear", "Unclear", "warn", "?")],
    applicabilityOverall: true,
    partOverall(j, part) {
      const v = part.domains.map(id => j[id]);
      if (v.some(x => !x)) return null;
      if (v.every(x => x === "na")) return "na";
      return v.includes("na") ? null : worst(v, "unclear");
    },
    check(j) {
      const st = this.parts.map(pt => this.partOverall(j, pt));
      if (this.parts.some(pt => pt.domains.some(id => j[id] === "na") && pt.domains.some(id => j[id] && j[id] !== "na"))) return "Judge all four domains of a part, or mark the whole part as not assessed.";
      if (st.every(x => x === "na")) return "Assess at least one part (development or evaluation).";
      return "";
    },
    overall(j) {
      if (this.check(j)) return null;
      const [dev, ev] = this.parts.map(pt => this.partOverall(j, pt));
      return ev && ev !== "na" ? ev : dev && dev !== "na" ? dev : null;
    },
  },
  // Newcastle-Ottawa Scale (Wells GA, Shea B, O'Connell D, Peterson J, Welch V, Losos M, Tugwell P; Ottawa Hospital
  // Research Institute). Items and star rules as in the scale (nosgen.pdf, checked 2026-12-08): at most one star per
  // numbered Selection and Outcome/Exposure item, at most two for Comparability (9 in total). The scale sets no
  // cut-off: a good/fair/poor rule is a choice you write in the protocol.
  nosCohort: {
    id: "nosCohort", name: "Newcastle-Ottawa Scale: cohort studies", for: "cohort studies (widely used; for effects of interventions Cochrane uses ROBINS-I)",
    cite: "Wells GA, Shea B, O'Connell D, Peterson J, Welch V, Losos M, Tugwell P. The Newcastle-Ottawa Scale (NOS) for assessing the quality of nonrandomised studies in meta-analyses. Ottawa Hospital Research Institute",
    url: "https://www.ohri.ca/programs/clinical_epidemiology/oxford.asp",
    levels: [STAR, NOSTAR],
    domains: [
      { id: "S1", label: "Selection: representativeness of the exposed cohort", hint: "star: truly or somewhat representative of the average person in the community (not a selected group such as nurses or volunteers, not undescribed)" },
      { id: "S2", label: "Selection: selection of the non-exposed cohort", hint: "star: drawn from the same community as the exposed cohort" },
      { id: "S3", label: "Selection: ascertainment of exposure", hint: "star: secure record (e.g. surgical records) or structured interview; no star for written self-report or no description" },
      { id: "S4", label: "Selection: outcome not present at the start", hint: "star: the study shows the outcome of interest was not present at the start" },
      { id: "C1", label: "Comparability of cohorts (design or analysis)", hint: "one star: controls for the most important factor (named in your protocol); a second star: controls for any additional factor", levels: STARS2 },
      { id: "O1", label: "Outcome: assessment of outcome", hint: "star: independent blind assessment or record linkage; no star for self-report or no description" },
      { id: "O2", label: "Outcome: follow-up long enough", hint: "star: follow-up long enough for the outcome to occur (set the adequate period in your protocol)" },
      { id: "O3", label: "Outcome: adequacy of follow-up", hint: "star: complete follow-up, or losses small enough (above the % set in your protocol) or described, so unlikely to introduce bias" },
    ],
    overallRule: "Stars: up to 4 for selection, 2 for comparability, 3 for outcome (9 in total). The scale has no cut-off: judge the study as good, fair or poor with the rule written in your protocol, and report the stars per item.",
    overallLevels: NOS_OVERALL,
    overall: () => null,
  },
  nosCaseControl: {
    id: "nosCaseControl", name: "Newcastle-Ottawa Scale: case-control studies", for: "case-control studies (widely used; for effects of interventions Cochrane uses ROBINS-I)",
    cite: "Wells GA, Shea B, O'Connell D, Peterson J, Welch V, Losos M, Tugwell P. The Newcastle-Ottawa Scale (NOS) for assessing the quality of nonrandomised studies in meta-analyses. Ottawa Hospital Research Institute",
    url: "https://www.ohri.ca/programs/clinical_epidemiology/oxford.asp",
    levels: [STAR, NOSTAR],
    domains: [
      { id: "S1", label: "Selection: case definition adequate", hint: "star: yes, with independent validation; no star for record linkage or self-report only, or no description" },
      { id: "S2", label: "Selection: representativeness of the cases", hint: "star: consecutive or obviously representative series of cases" },
      { id: "S3", label: "Selection: selection of controls", hint: "star: community controls; no star for hospital controls or no description" },
      { id: "S4", label: "Selection: definition of controls", hint: "star: no history of the disease (endpoint)" },
      { id: "C1", label: "Comparability of cases and controls (design or analysis)", hint: "one star: controls for the most important factor (named in your protocol); a second star: controls for any additional factor", levels: STARS2 },
      { id: "E1", label: "Exposure: ascertainment of exposure", hint: "star: secure record (e.g. surgical records) or structured interview blind to case/control status" },
      { id: "E2", label: "Exposure: same method for cases and controls", hint: "star: yes" },
      { id: "E3", label: "Exposure: non-response rate", hint: "star: same rate for both groups" },
    ],
    overallRule: "Stars: up to 4 for selection, 2 for comparability, 3 for exposure (9 in total). The scale has no cut-off: judge the study as good, fair or poor with the rule written in your protocol, and report the stars per item.",
    overallLevels: NOS_OVERALL,
    overall: () => null,
  },
  jbiQual: {
    id: "jbiQual", name: "JBI checklist for qualitative research", for: "qualitative studies",
    cite: "JBI Critical Appraisal Checklist for Qualitative Research (2024). Porritt K, Evans C, … Lockwood C. Systematic reviews of qualitative evidence. In: JBI Manual for Evidence Synthesis. JBI; 2024", url: "https://jbi.global/critical-appraisal-tools", tool: "https://jbi.global/critical-appraisal-tools",
    levels: [L("yes", "Yes", "ok", "+"), L("no", "No", "err", "×"), L("unclear", "Unclear", "warn", "?")],
    domains: [
      { id: "Q1", label: "Philosophical or theoretical position ↔ methodology", hint: "the philosophical or theoretical positioning fits the methodological approach" },
      { id: "Q2", label: "Methodology ↔ question", hint: "the methodology fits the research question or objectives" },
      { id: "Q3", label: "Methodology ↔ data collection", hint: "the methodology fits the methods used to collect data" },
      { id: "Q4", label: "Methodology ↔ analysis", hint: "the methodology fits how data are represented and analysed" },
      { id: "Q5", label: "Methodology ↔ interpretation", hint: "the methodology fits how results are interpreted" },
      { id: "Q6", label: "Researcher located", hint: "a statement locating the researcher culturally or theoretically" },
      { id: "Q7", label: "Researcher influence", hint: "the influence of the researcher on the research, and vice versa, is addressed" },
      { id: "Q8", label: "Participants' voices", hint: "participants and their voices are adequately represented" },
      { id: "Q9", label: "Ethics", hint: "ethical according to current criteria, or evidence of ethical approval" },
      { id: "Q10", label: "Conclusions flow from data", hint: "conclusions follow from the analysis or interpretation of the data" },
    ],
    overallRule: "No score: the reviewers decide together to include, exclude or seek further information, using criteria set in the protocol.",
    overallLevels: [L("include", "Include", "ok", "+"), L("exclude", "Exclude", "err", "×"), L("seek", "Seek further info", "warn", "?")],
    overall: () => null,
  },
};

export const toolOf = id => ROB_TOOLS[id] || null;
export const domainLevels = (tool, d) => d.levels || tool.levels;
// Every domain level of a tool (a domain can have its own, e.g. ROBINS-I V2 domain 1), in order, without repeats.
export const allLevels = tool => [...new Map([...tool.levels, ...tool.domains.flatMap(d => d.levels || [])].map(l => [l.id, l])).values()];
export const levelOf = (tool, id, overall = false) => (overall && tool.overallLevels ? tool.overallLevels : allLevels(tool)).find(l => l.id === id) || null;
export const applLevels = tool => tool.applLevels || [LOW, HIGH, UNCLEAR];

// Overall applicability (QUADAS-3, PROBAST+AI): high if any domain is high, low if all are low, otherwise the
// 'not enough information' level. Per part for PROBAST+AI.
export function applicabilityOverall(tool, appl = {}, part = null) {
  if (!tool.applicabilityOverall) return null;
  const ids = tool.domains.filter(d => d.applicability && (!part || d.part === part.id)).map(d => d.id);
  const v = ids.map(id => appl[id]);
  if (v.length && v.every(x => x === "na")) return "na";
  return worst(v, tool.id === "quadas3" ? "ii" : "unclear");
}

// Every overall judgement of an assessment, labelled (one for most tools; per part for PROBAST+AI).
export function overallParts(tool, a) {
  if (!a) return [];
  const label = id => levelOf(tool, id, true)?.label || (id === "na" ? "not assessed" : id || "–");
  if (tool.parts) {
    const st = tool.parts.map(pt => ({ pt, id: tool.partOverall(a.domains || {}, pt) })).filter(x => x.id && x.id !== "na");
    const head = st.find(x => x.pt.id === "eval") || st[0];
    if (head && a.overall) head.id = a.overall;   // the person's overall (it can be reclassified) is the headline part's
    return st.map(x => ({ part: x.pt.id, label: `${x.pt.label}: ${x.pt.judged}`, id: x.id, text: `${x.pt.label}: ${x.pt.judged} ${label(x.id).toLowerCase()}` }));
  }
  return [{ part: "", label: "Overall", id: a.overall || tool.overall(a.domains || {}), text: label(a.overall || tool.overall(a.domains || {})) }];
}

// A starting suggestion from the protocol; the study design decides per study (the person can change it).
export function suggestTool(project) {
  const p = project.protocol;
  const text = `${p.question} ${p.elements.map(e => e.text).join(" ")} ${project.criteria.map(c => `${c.label} ${c.description}`).join(" ")}`.toLowerCase();
  if (/\bqualitative|experience|perception|perspective|meaning\b/.test(text) || ["PICo", "SPIDER"].includes(p.framework)) return "jbiQual";
  if (/diagnos|accuracy|sensitivity|specificity|index test/.test(text)) return "quadas3";
  if (/predict|prognos|risk model|machine learning model|ai model/.test(text)) return "probastAI";
  if (/randomi[sz]ed|\brct\b|trial/.test(text)) return "rob2";
  if (/cohort|case-control|observational|non-randomi/.test(text)) return "robinsI";
  return p.framework === "PICO" ? "rob2" : "jbiQual";
}

export const SYSTEM_ROB = "You are an experienced systematic reviewer trained in risk-of-bias and critical appraisal tools. You judge only from what the paper reports, quote it verbatim, and return ONLY JSON matching the requested schema.";

export function robSchema(tool) {
  const dom = d => obj({ judgement: { type: "string", enum: domainLevels(tool, d).map(l => l.id) }, quote: str("<= 40 words verbatim from the paper that supports the judgement, or empty"), rationale: str("one or two sentences") });
  const props = {
    id: str("PAPER_ID exactly as given"),
    design: str("the study design in a few words"),
    tool_fits: { type: "boolean", description: `true if ${tool.name} fits this design (${tool.for})` },
    domains: obj(Object.fromEntries(tool.domains.map(d => [d.id, dom(d)]))),
  };
  const appl = tool.domains.filter(d => d.applicability);
  if (appl.length) props.applicability = obj(Object.fromEntries(appl.map(d => [d.id, { type: "string", enum: applLevels(tool).map(l => l.id) }])));
  props.overall = { type: "string", enum: (tool.overallLevels || tool.levels).map(l => l.id) };
  props.overall_rationale = str();
  return obj(props);
}

// The level for "the paper does not say" (no information / unclear / insufficient information), when the tool has one.
const silent = tool => tool.levels.find(l => ["ni", "unclear", "ii"].includes(l.id)) || null;

export function robPrompt(project, tool, rec, text = "") {
  const levels = tool.levels.map(l => `"${l.id}" = ${l.label}`).join(", ");
  return `Assess this study with ${tool.name} (${tool.for}). ${tool.cite}.
Review question: ${project.protocol.question}

Judge every domain from what the paper reports. For each domain give the judgement (${levels}), a verbatim quote of at most 40 words that supports it (empty if the paper says nothing${silent(tool) ? `; then the judgement is usually "${silent(tool).id}"` : "; then judge what the missing information implies, as the tool instructs"}), and a one- or two-sentence rationale.${tool.ask ? `\n${tool.ask}` : ""}
Domains:
${tool.domains.map(d => `- ${d.id} ${d.label}: ${d.hint}${d.levels ? ` (judgements for this domain: ${d.levels.map(l => `"${l.id}" = ${l.label}`).join(", ")})` : ""}${d.applicability ? ` (also judge applicability concerns to the review question: ${applLevels(tool).map(l => l.id).join("/")})` : ""}`).join("\n")}
Overall: ${tool.overallRule}
If the design does not fit ${tool.name}, set tool_fits to false and still fill in what you can.

${sourceBlock(rec, text, 40000)}

Return JSON {"id", "design", "tool_fits", "domains": {${tool.domains.map(d => `"${d.id}": {"judgement", "quote", "rationale"}`).join(", ")}}${tool.domains.some(d => d.applicability) ? ', "applicability": {...}' : ""}, "overall", "overall_rationale"}.`;
}

export const robKey = (project, tool, rec, text) => hashKey(`rob\n${robPrompt(project, tool, rec, text)}`);

// The person's judgement is complete when every domain (and the overall) is set.
export function robComplete(tool, a) {
  if (!a) return false;
  return tool.domains.every(d => a.domains?.[d.id]) && !(tool.check && tool.check(a.domains)) && !!(a.overall || tool.overall(a.domains || {}));
}

// Counts per domain and level for the summary bars (robvis-style "summary plot").
export function robSummary(tool, assessments) {
  return tool.domains.map(d => {
    const n = Object.fromEntries(domainLevels(tool, d).map(l => [l.id, 0]));
    for (const a of assessments) { const j = a?.domains?.[d.id]; if (j && j in n) n[j]++; }
    return { id: d.id, label: d.label, n, total: Object.values(n).reduce((s, x) => s + x, 0) };
  });
}

// Agreement between two people on the domain judgements (exact level), for the second-reviewer check.
export function robAgreement(tool, a, b) {
  let same = 0, n = 0;
  const diff = [];
  for (const d of tool.domains) {
    const x = a?.domains?.[d.id], y = b?.domains?.[d.id];
    if (!x || !y) continue;
    n++;
    if (x === y) same++; else diff.push(d.id);
  }
  return { n, same, diff };
}
