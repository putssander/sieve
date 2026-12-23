// How long a review takes on a local model: rates measured with Sieve's own steps (tools/reference-e2e.mjs) on one
// machine, December 2026: an NVIDIA RTX A4000 (16 GB) running gemma4-12b in vLLM, 32k context, 8 requests at a time.
// Other hardware or models differ; the planner says so. One model run at a time: two runs share the GPU.
export const TIMING_SETUP = "NVIDIA RTX A4000 (16 GB), gemma4-12b in vLLM, 32k context, 8 requests at a time; December 2026";

export const RATES = {
  // records per minute, title/abstract (Modi 2024 reproduction: 7,158 in 323 min; 2,147 in 95 min)
  tiab: 22,
  // records per minute, "Find automatically" (open access; network-bound): 1,138 and 798 records in about 7 min each
  findAuto: 100,
  // share of the kept records with an open-access text found automatically (Modi 2024: 523 of 1,022; a second review: 51 of 100)
  openAccess: 0.5,
  // papers per minute, full-text screening with a quote and reason per criterion (769 in 61 min; 76 in 10 min)
  ftScreen: 10,
  // seed papers per minute, citation search both directions (OpenAlex + Europe PMC): 286 in 9 min
  citationSeeds: 30,
  // new records in the review period per seed paper (Modi 2024: 8,610 from 286 seeds)
  citationNewPerSeed: 30,
  // papers per minute, data extraction: 9 items 298 papers in 25 min (12/min); 45 items 58 papers in 20 min (3/min)
  extractFew: { items: 9, perMin: 12 }, extractMany: { items: 45, perMin: 3 },
  // papers per minute, risk of bias with PROBAST+AI drafts: 58 in 17 min (with another run on the same GPU)
  rob: 3.4,
};

const num = x => Number(x).toLocaleString("en-US");

const extractPerMin = items => {
  const { extractFew: a, extractMany: b } = RATES;
  if (items <= a.items) return a.perMin;
  if (items >= b.items) return b.perMin;
  return a.perMin + ((items - a.items) / (b.items - a.items)) * (b.perMin - a.perMin);
};

// records: unique records after deduplication; keptShare: share kept at title/abstract (0-1); included: included
// papers; items: data items in the form; citations: whether a citation search follows (its records screened too).
export function estimateReview({ records = 5000, keptShare = 0.15, included = 60, items = 20, citations = true } = {}) {
  const n = x => Math.max(0, Math.round(Number(x) || 0));
  const R = n(records), I = n(included), share = Math.min(1, Math.max(0, Number(keptShare) || 0));
  const kept = Math.round(R * share);
  const citNew = citations ? I * RATES.citationNewPerSeed : 0, citKept = Math.round(citNew * share);
  const steps = [
    { id: "tiab", label: "Title/abstract screening", amount: `${num(R)} records`, min: R / RATES.tiab },
    { id: "find", label: "Full texts found automatically (open access)", amount: `${num(kept)} records kept`, min: kept / RATES.findAuto },
    { id: "library", label: "Full texts through your library (you, with the extension)", amount: `about ${num(Math.round(kept * (1 - RATES.openAccess)))} papers`, min: null },
    { id: "ft", label: "Full-text screening, quote and reason per criterion", amount: `${num(kept)} papers`, min: kept / RATES.ftScreen },
    ...(citations ? [
      { id: "cit", label: "Citation search from the included papers", amount: `${I} papers`, min: I / RATES.citationSeeds },
      { id: "cit-screen", label: "Screening the citation records (title/abstract, then full text)", amount: `about ${num(citNew)} records`, min: citNew / RATES.tiab + citKept / RATES.findAuto + citKept / RATES.ftScreen },
    ] : []),
    { id: "extract", label: `Data extraction (${n(items)} items)`, amount: `${I} papers`, min: I / extractPerMin(n(items)) },
    { id: "rob", label: "Risk of bias drafts", amount: `${I} papers`, min: I / RATES.rob },
  ];
  return { steps, totalMin: steps.reduce((s, x) => s + (x.min || 0), 0) };
}

export const formatMinutes = m => { if (m < 1) return "< 1 min"; const r = Math.round(m); return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h ${String(r % 60).padStart(2, "0")} min`; };
