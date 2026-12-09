// Compare a deduplication done elsewhere (e.g. EndNote, Bramer method) with Sieve's, on the same original records,
// and repair it: duplicates kept twice are removed, papers removed without any copy kept are added back.
// Used by tool 1 ("Compare with your own deduplication"). Records that were removed but are not duplicates (trial
// registrations, errata, preprints) are listed, not added back: removing them can be a choice of the protocol,
// but PRISMA reports them as "removed for other reasons".
//
// original: all records before deduplication, already run through dedupe() (duplicate_of set).
// theirs:   the records kept by the other deduplication (a subset of the original, possibly with edited titles).

import { titleNorm, firstAuthor } from "./dedup.js";
import { titleSimilarity, normDoi } from "./util.js";
import { classifyRecord } from "./recordtypes.js";

const yearOf = r => (String(r.year || "").match(/\d{4}/) || [""])[0];

// Finds, for every kept record, the original record it came from: accession number + title, then looser keys.
export function matchKept(original, theirs) {
  const keys = [
    r => r.accession && `${r.accession}|${titleNorm(r.title)}`,
    r => r.accession && `${r.accession}|${yearOf(r)}`,
    r => r.title && `${titleNorm(r.title)}|${yearOf(r)}|${firstAuthor(r.authors)}`,
    r => r.title && `${titleNorm(r.title)}|${yearOf(r)}`,
    r => r.doi && `doi:${normDoi(r.doi)}`,
    r => r.title && titleNorm(r.title),
  ];
  const used = new Set(), match = new Array(theirs.length).fill(-1);
  let left = theirs.map((_, j) => j);
  for (const f of keys) {
    const idx = new Map();
    original.forEach((r, i) => { const k = f(r); if (k) (idx.get(k) || idx.set(k, []).get(k)).push(i); });
    const next = [];
    for (const j of left) {
      const k = f(theirs[j]), c = k && idx.get(k), i = c && c.find(x => !used.has(x));
      if (typeof i !== "number") { next.push(j); continue; }
      used.add(i); match[j] = i;
    }
    left = next;
  }
  return { match, unmatched: left };
}

export function compareDedup(original, theirs) {
  const byRid = new Map(original.map(r => [r.rid, r]));
  const root = r => { let x = r, i = 0; while (x.duplicate_of && i++ < 50) x = byRid.get(x.duplicate_of) || x; return x; };
  const { match, unmatched } = matchKept(original, theirs);
  const keptIdx = new Set(match.filter(i => i >= 0));
  const keptOrig = original.filter((_, i) => keptIdx.has(i));
  const theirsOf = new Map(match.map((i, j) => [i, theirs[j]]).filter(([i]) => i >= 0));
  // groups = papers according to Sieve
  const groups = new Map();
  original.forEach((r, i) => { const k = root(r).rid; (groups.get(k) || groups.set(k, []).get(k)).push(i); });
  // for "is there a kept copy under another title?"
  const keptTitle = new Map(keptOrig.map(r => [titleNorm(r.title), r]));
  const keptDoi = new Map(keptOrig.filter(r => r.doi).map(r => [normDoi(r.doi), r]));
  const words = t => titleNorm(t).split(" ").filter(w => w.length > 3);
  const inv = new Map();
  keptOrig.forEach(r => { for (const w of new Set(words(r.title || ""))) (inv.get(w) || inv.set(w, []).get(w)).push(r); });
  const closest = r => {
    const c = new Set();
    words(r.title || "").sort((a, b) => (inv.get(a)?.length || 0) - (inv.get(b)?.length || 0)).slice(0, 4).forEach(w => (inv.get(w) || []).forEach(x => c.add(x)));
    let best = null, s = 0;
    for (const x of c) { const v = titleSimilarity(r.title || "", x.title || ""); if (v > s) { s = v; best = x; } }
    return [best, s];
  };

  const keptTwice = [], removedNoCopy = [];
  let agree = 0;
  for (const ids of groups.values()) {
    const k = ids.filter(i => keptIdx.has(i));
    if (k.length === 1) { agree++; continue; }
    if (k.length > 1) { keptTwice.push(k.map(i => ({ original: original[i], theirs: theirsOf.get(i) }))); continue; }
    // no copy of this paper kept: why?
    const r = original[ids[0]];
    const t = classifyRecord(r).type;
    const sameTitle = keptTitle.get(titleNorm(r.title));
    // same DOI counts only with a similar title: Embase gives every abstract of a supplement the supplement's DOI
    const sameDoi = ids.map(i => { const o = original[i], k = o.doi && keptDoi.get(normDoi(o.doi)); return k && titleSimilarity(o.title || "", k.title || "") >= 0.6 ? k : null; }).find(Boolean);
    const [near, sim] = sameTitle ? [sameTitle, 1] : sameDoi ? [sameDoi, 1] : closest(r);
    const category = sameTitle || sameDoi ? "duplicate" : t === "registration" ? "registration" : t === "erratum" ? "erratum" : t === "preprint" || /^10\.1101\//.test(r.doi || "") ? "preprint"
      : sim >= 0.8 ? "probable-duplicate" : "lost";
    removedNoCopy.push({ category, records: ids.map(i => original[i]), closest: near, similarity: Math.round(sim * 100) / 100 });
  }
  const count = c => removedNoCopy.filter(x => x.category === c);
  // The repaired set: their kept records, without the second copy of a paper, plus one record per lost paper.
  const drop = new Set(keptTwice.flatMap(g => g.slice(1).map(x => x.theirs)));
  const addBack = count("lost").map(x => x.records.find(r => !/^10\.1101\//.test(r.doi || "")) || x.records[0]);
  // Kept records get back the fields the deduplicated export may have lost (EndNote styles often drop the document
  // type, the database and the record type), from the original record they came from.
  const restore = (r, j) => { const o = match[j] >= 0 ? original[match[j]] : null; if (!o) return r; const out = { ...r }; for (const [k, v] of Object.entries(o)) if (!["rid", "duplicate_of", "dup_rule", "dup_manual", "_filled", "endnote_id"].includes(k) && (out[k] === undefined || out[k] === "") && v !== "") out[k] = v; return out; };
  const fixed = [...theirs.map(restore).filter((r, j) => !drop.has(theirs[j])), ...addBack.map(r => ({ ...r, readded: "added back: no copy was kept" }))];
  return {
    original: original.length, theirs: theirs.length, matched: theirs.length - unmatched.length, unmatched: unmatched.map(j => theirs[j]),
    agree, keptTwice, removedNoCopy, fixed, dropped: drop.size, addedBack: addBack.length,
    counts: Object.fromEntries(["duplicate", "probable-duplicate", "registration", "erratum", "preprint", "lost"].map(c => [c, count(c).reduce((s, x) => s + x.records.length, 0)])),
    papersLost: count("lost").length,
  };
}

export const CATEGORY = {
  duplicate: "duplicate of a kept record (same title or DOI): correctly removed",
  "probable-duplicate": "probably a duplicate of a kept record with a slightly different title: check",
  registration: "trial registration: not a duplicate; report as removed for other reasons",
  erratum: "erratum / retraction notice: not a duplicate; report as removed for other reasons",
  preprint: "preprint: not a duplicate; check that the journal version is kept",
  lost: "no copy kept and no similar kept record: added back in the fixed file",
};

// One CSV row per record, for the log.
export function comparisonRows(cmp) {
  const rows = [];
  cmp.keptTwice.forEach((g, k) => g.forEach((x, i) => rows.push({ finding: i ? "duplicate kept twice: removed in the fixed file" : "duplicate kept twice: this copy stays",
    group: `T${k + 1}`, title: x.theirs?.title || x.original.title, database: x.original.source || "", year: x.original.year || "", journal: x.original.journal || "", pages: x.original.pages || "", doi: x.original.doi || "",
    your_record_id: x.theirs?.endnote_id || "", closest_kept_title: "", similarity: "" })));
  cmp.removedNoCopy.forEach((x, k) => x.records.forEach(r => rows.push({ finding: CATEGORY[x.category], group: `R${k + 1}`, title: r.title, database: r.source || "", year: r.year || "", journal: r.journal || "",
    pages: r.pages || "", doi: r.doi || "", your_record_id: r.endnote_id || "", closest_kept_title: x.closest?.title || "", similarity: x.similarity })));
  return rows;
}
