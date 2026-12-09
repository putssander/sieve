// A screening package as an Excel workbook, for team members who work in Excel instead of Sieve. Sheet "Records":
// one row per record with an empty Decision and Reason column; sheet "Instructions": the task, the criteria, how to
// fill in and return it, and the lines Sieve reads back (project, reviewer, stage). Nobody else's decisions and no AI
// suggestions are in it (blind). Pure functions (node-tested); the browser side writes and reads the file with SheetJS.
import { DECISIONS_FORMAT } from "./team.js";

const today = () => new Date().toISOString().slice(0, 10);
export const SHEET_RECORDS = "Records", SHEET_INFO = "Instructions";
const STAGE = { screening: "title/abstract", screening_ft: "full text" };

export function packageSheets(p, reviewer, rids, kind) {
  const ids = new Set(rids);
  const records = p.records.filter(r => ids.has(r.rid)).map(r => ({
    ID: r.rid, Decision: "", Reason: "", Title: r.title || "", Authors: r.authors || "", Year: r.year || "", Journal: r.journal || "",
    DOI: r.doi || "", PMID: r.pmid || "", ...(kind === "screening" ? { Abstract: r.abstract || "" } : { Link: r.doi ? `https://doi.org/${r.doi}` : r.link || "" }),
  }));
  const info = [
    ["Screening package", ""],
    ["Project", p.name],
    ["Reviewer", reviewer],
    ["Stage", STAGE[kind]],
    ["Records", String(records.length)],
    ["Made", today()],
    ["", ""],
    ["How to fill in", `For every row in the sheet "${SHEET_RECORDS}": type Include, Exclude or Unclear in the Decision column (I, E or U is enough). Give a reason for every exclusion${kind === "screening_ft" ? " (required at full text: it is reported in the PRISMA flow diagram)" : " (optional at title/abstract)"}.`],
    ["", "Decide on your own: do not discuss records with the others until everyone has sent their sheet back."],
    ["How to return", "Save the file (keep the name and the sheets) and send it back to the person who made the plan. They import it in Sieve."],
    ["", ""],
    ["Eligibility criteria", ""],
    ...p.criteria.map(c => [c.label, c.description || ""]),
    ...(p.screening_rules ? [["Extra rules", p.screening_rules]] : []),
    ["", ""],
    ["sieve-project", p.id],
    ["sieve-reviewer", reviewer],
    ["sieve-stage", kind],
  ];
  return { records, info };
}

// "I", "incl", "Included", "yes" → Include; "E", "excluded", "no" → Exclude; "U", "maybe", "?" → Unclear.
export function normDecision(v) {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/^(i|in|inc|incl|include|included|yes|y|1|relevant)$/.test(s)) return "Include";
  if (/^(e|ex|exc|excl|exclude|excluded|no|n|0|irrelevant)$/.test(s)) return "Exclude";
  if (/^(u|unclear|maybe|m|\?|unsure|not sure)$/.test(s)) return "Unclear";
  return undefined;   // something else: reported, not guessed
}

// rows: the "Records" sheet as objects; info: the "Instructions" sheet as [label, value] pairs.
// Returns a Sieve decisions file (as from a blind copy) plus what could not be read.
export function decisionsFromSheet(rows, info, { reviewer: fallbackReviewer = "", kind: fallbackKind = "screening" } = {}) {
  const meta = Object.fromEntries((info || []).filter(r => /^sieve-/.test(r[0] || "")).map(r => [r[0], String(r[1] ?? "").trim()]));
  const reviewer = meta["sieve-reviewer"] || fallbackReviewer;
  const kind = meta["sieve-stage"] === "screening_ft" ? "screening_ft" : meta["sieve-stage"] === "screening" ? "screening" : fallbackKind;
  const key = r => Object.keys(r).find(k => /^decision/i.test(k.trim()));
  const out = {}, unreadable = [], empty = [];
  for (const r of rows) {
    const rid = String(r.ID ?? r.id ?? "").trim();
    if (!rid) continue;
    const raw = r[key(r)];
    const d = normDecision(raw);
    if (d === null) { empty.push(rid); continue; }
    if (d === undefined) { unreadable.push({ rid, value: String(raw) }); continue; }
    out[rid] = { decision: d, reason: String(r.Reason ?? r.reason ?? "").trim(), by: reviewer, date: today(), via: "Excel" };
  }
  return {
    file: { format: DECISIONS_FORMAT, version: 1, project: meta["sieve-project"] || "", reviewer, date: today(),
      screening: kind === "screening" ? out : {}, screening_ft: kind === "screening_ft" ? out : {}, extraction: {}, rob: {} },
    kind, decided: Object.keys(out).length, empty, unreadable,
  };
}
