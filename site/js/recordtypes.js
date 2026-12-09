// Record types before screening: reviews (kept aside for snowballing), errata/retractions, trial registrations,
// preprints and conference abstracts. Rules only, every decision with its reason, so the split is transparent and
// can be checked; uncertain records are marked "check" for a person (or an AI suggestion that a person confirms).
//
// Why not just "review" in the title: in pharmacy and medicine "medication review", "chart review", "peer review" and
// "retrospective review of records" are primary studies, and many reviews are titled "meta-analysis", "a survey of…",
// "overview" or "state of the art" without the word "review". Databases also tag the document type (WoS and Embase:
// M3/DT "Review"; PubMed: publication type "Review", "Systematic Review", "Meta-Analysis").

const REVIEW_TITLE = /\b(systematic|scoping|narrative|literature|umbrella|rapid|integrative|critical|mapping|realist|evidence|comprehensive|state[- ]of[- ]the[- ]art|mini|tutorial|overview|bibliometric|structured|extensive|updated|update and|short|brief|mechanistic|investigative|comparative|pictorial|historical|practical|focused|selective|methodological|technical|concise|qualitative|quantitative|living|expert|clinical and (?:\w+ )?)[- ]reviews?\b|\b(an?|the) (\w+ ){0,2}review (of|on)\b|\breview of (the )?(literature|evidence|studies|research|methods|approaches|applications|current)\b|\bmeta[- ]?analy[sz]|\bmeta[- ]?synthes|\bmeta[- ]?regression\b|^(a )?review\b|[:\-–—]\s*(a |an )?(systematic |scoping |narrative |literature |critical |comprehensive |mini[- ])?review\b|\breview\s*$|\bsurvey of (the )?(literature|methods|approaches|techniques|research|recent|deep|machine|natural|large|state)|\boverview of (the )?(literature|evidence|reviews|systematic|methods|approaches|current|research|recent)|\bumbrella\b|\bscoping (study|exercise)\b|\bevidence (map|gap map|synthesis)\b/i;
// "review" used for a primary study design or a clinical activity, not for a literature review.
const NOT_REVIEW_TITLE = /\b(medication|medicine|medicines|drug|drugs|prescription|prescribing|pharmaceutical|pharmacist|pharmacotherapy|polypharmacy|clinical|chart|charts|record|records|case|cases|note|notes|utili[sz]ation|peer|code|safety|retrospective|morbidity|mortality|incident|event|file|files|structured medication|treatment|regimen|dose|dosing) reviews?\b|\breview(s|ed|ing)? of (the )?(medical|health|patient|electronic|clinical|hospital|case|incident|prescri|medication|charts?|records?|notes?)\b|\breviewers?\b|\b(ai|llm|gpt|chatgpt|automated|machine)[- ](assisted|based|driven|generated)?[- ]?review(s|ing)?\b/i;
// "A survey on/of X" and "X: a survey" are reviews in computer science, but questionnaire studies elsewhere.
const SURVEY_TITLE = /^(a )?survey (on|of)\b|[:\-–—]\s*(a )?survey\s*$/i;
const QUESTIONNAIRE = /\b(respondents?|questionnaires?|response rate|participants|interviewed|cross-sectional survey|online survey|survey of (\w+ ){0,3}(providers|physicians|pharmacists|nurses|patients|students|clinicians|members|hospitals|pharmacies|doctors|staff|residents|users|parents))\b/i;
const REVIEW_TYPE = /^(review|systematic review|meta-analysis|scoping review|conference review|short survey|literature review)$/i;
const REVIEW_ABSTRACT = /\b(we|this|the present) (systematically )?(searched|reviewed|review|reviews|summari[sz]e|synthesi[sz]e|survey)\b.{0,80}\b(literature|studies|articles|publications|papers|databases|evidence)\b|\b(pubmed|medline|embase|scopus|web of science|cinahl|ieee xplore|acm digital library|google scholar)\b.{0,120}\b(searched|search(es)? (was|were) (conducted|performed))|\bprisma\b|\b(articles|studies|publications|papers) (were|was) (included|identified|screened|reviewed)\b|\bthis (narrative |systematic |scoping |literature |comprehensive |critical )?review\b|\bin this (narrative |systematic |scoping |literature |comprehensive |critical )?review\b|\bthis (survey|overview) (paper )?(presents|provides|summari[sz]es|discusses)/i;

export function isTrialRegistration(r) {
  return !!r.is_register || /clinicaltrials\.gov|\bictrp\b|eu clinical trials register|isrctn registry|anzctr|chictr|trial register/i.test(`${r.journal || ""} ${r.source || ""} ${r.doctype || ""}`);
}
const ERRATUM = /^(erratum|errata|correction|corrigendum|correction to|publisher correction|author correction|retraction|retracted|notice of retraction|expression of concern|withdrawn)\b/i;
const PREPRINT = /\b(medrxiv|biorxiv|arxiv|chemrxiv|research square|ssrn|preprints?\.org|techrxiv|psyarxiv|osf preprints)\b/i;

// Returns { type, review: "yes"|"no"|"check", reasons: [...] }. type: review | erratum | registration | preprint | conference | article
export function classifyRecord(r) {
  const title = String(r.title || ""), abs = String(r.abstract || ""), dt = [r.doctype, ...(r.pubtypes || [])].filter(Boolean).join("; ");
  const reasons = [];
  if (ERRATUM.test(title) || /^(erratum|correction|retraction)/i.test(dt)) return { type: "erratum", review: "no", reasons: ["erratum, correction, retraction or withdrawal notice"] };
  if (isTrialRegistration(r)) return { type: "registration", review: "no", reasons: ["trial registration"] };
  const typeSaysReview = dt.split(/;\s*/).some(t => REVIEW_TYPE.test(t.trim()));
  const titleReview = REVIEW_TITLE.test(title), titleNot = NOT_REVIEW_TITLE.test(title) && !titleReview;
  const absReview = REVIEW_ABSTRACT.test(abs);
  const survey = !titleReview && SURVEY_TITLE.test(title) && !QUESTIONNAIRE.test(`${title} ${abs}`);
  let review = "no";
  if (titleReview) { review = "yes"; reasons.push(`title: "${(title.match(REVIEW_TITLE) || [""])[0].trim()}"`); }
  if (typeSaysReview) reasons.push(`database document type: ${dt}`);
  if (absReview) reasons.push(`abstract: "${(abs.match(REVIEW_ABSTRACT) || [""])[0].trim().slice(0, 80)}"`);
  if (!titleReview) {
    if (titleNot) { review = typeSaysReview || absReview ? "check" : "no"; reasons.unshift(`title uses "review" for a study or activity: "${(title.match(NOT_REVIEW_TITLE) || [""])[0]}"`); }
    else if (survey) { review = typeSaysReview || absReview ? "yes" : "check"; reasons.unshift(`title: survey of methods/literature`); }
    else if (typeSaysReview && absReview) review = "yes";
    else if (typeSaysReview || absReview) review = "check";
    else if (/\breview/i.test(title)) { review = "check"; reasons.push('"review" in the title, use unclear'); }
  }
  if (review !== "no") return { type: "review", review, reasons };
  if (PREPRINT.test(`${r.journal || ""} ${dt} ${r.doi?.startsWith("10.1101/") ? "medrxiv" : ""}`)) return { type: "preprint", review: "no", reasons: ["preprint server"] };
  if (/conference abstract|meeting abstract|conference paper|proceedings|congress/i.test(dt) || r.ris_type === "CONF" || r.ris_type === "CPAPER" || r.ris_type === "ABST")
    return { type: "conference", review: "no", reasons: [`conference record (${dt || r.ris_type})`] };
  return { type: "article", review: "no", reasons };
}

export const RECORD_TYPES = {
  article: "Article (primary study or other)",
  review: "Review (screen separately, use for snowballing)",
  conference: "Conference abstract or paper",
  preprint: "Preprint",
  erratum: "Erratum, correction or retraction notice",
  registration: "Trial registration",
};

// Counts per type and per review decision, for the PRISMA flow ("records removed for other reasons") and the methods.
export function recordTypeSummary(records) {
  const out = { total: records.length, byType: {}, review: { yes: 0, check: 0, no: 0 } };
  for (const r of records) { const c = classifyRecord(r); out.byType[c.type] = (out.byType[c.type] || 0) + 1; out.review[c.review]++; }
  return out;
}

// Possible randomised trial, as Covidence's RCT classifier marks them but with a published, transparent rule: the
// Cochrane Highly Sensitive Search Strategy for PubMed, sensitivity- and precision-maximizing version (2008 revision;
// Cochrane Handbook technical supplement to chapter 4): randomized controlled trial[pt] OR controlled clinical trial[pt]
// OR randomized[tiab] OR placebo[tiab] OR clinical trials as topic[mesh:noexp] OR randomly[tiab] OR trial[ti].
// Applied to the record itself (British spelling included). The animal-studies step (NOT animals NOT humans) is left
// out because most exports carry no MeSH. A filter for screening order, never a decision.
export function rctSignal(r) {
  const pt = [r.doctype, ...(r.pubtypes || [])].filter(Boolean).join("; ");
  if (/\brandomi[sz]ed controlled trial\b/i.test(pt)) return { hit: true, why: "publication type: randomized controlled trial" };
  if (/\bcontrolled clinical trial\b/i.test(pt)) return { hit: true, why: "publication type: controlled clinical trial" };
  const mesh = (r.mesh || []).map(String).join("; ");
  if (/(^|; )\*?clinical trials as topic(;|$|\/)/i.test(mesh)) return { hit: true, why: "MeSH: Clinical Trials as Topic" };
  const tiab = `${r.title || ""} ${r.abstract || ""}`;
  const m = tiab.match(/\b(randomi[sz]ed|placebo|randomly)\b/i);
  if (m) return { hit: true, why: `"${m[1].toLowerCase()}" in title or abstract` };
  if (/\btrial\b/i.test(r.title || "")) return { hit: true, why: `"trial" in the title` };
  return { hit: false, why: "" };
}
