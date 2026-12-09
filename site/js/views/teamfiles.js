// Team packages and returned decisions as files: Excel (most people) or a Sieve copy (.json). Browser side of
// teamsheet.js (SheetJS writes and reads the workbook).
import { XLSX } from "../util.js";
import { mergeDecisions } from "../team.js";
import { packageSheets, decisionsFromSheet, SHEET_RECORDS, SHEET_INFO } from "../teamsheet.js";

const slugName = n => n.replace(/\W+/g, "-").toLowerCase();

export async function downloadSheet(p, reviewer, rids, kind) {
  const X = await XLSX();
  const { records, info } = packageSheets(p, reviewer, rids, kind);
  const wb = X.utils.book_new();
  const ws = X.utils.json_to_sheet(records);
  ws["!cols"] = Object.keys(records[0] || { ID: 1 }).map(k => ({ wch: { ID: 8, Decision: 12, Reason: 30, Title: 60, Abstract: 80, Authors: 30 }[k] || 14 }));
  ws["!autofilter"] = { ref: ws["!ref"] };
  X.utils.book_append_sheet(wb, ws, SHEET_RECORDS);
  const wi = X.utils.aoa_to_sheet(info);
  wi["!cols"] = [{ wch: 22 }, { wch: 110 }];
  X.utils.book_append_sheet(wb, wi, SHEET_INFO);
  X.writeFile(wb, `${p.id}-${kind === "screening_ft" ? "fulltext" : "screening"}-${slugName(reviewer)}.xlsx`);
}

// Reads returned files (Excel or Sieve .json) into the project. Returns one message per file.
export async function importReturned(p, files, { kind = "screening", members = null } = {}) {
  const msgs = [];
  for (const f of files) {
    try {
      let file, extra = "";
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) {
        const X = await XLSX();
        const wb = X.read(await f.arrayBuffer());
        const recSheet = wb.Sheets[SHEET_RECORDS] || wb.Sheets[wb.SheetNames[0]];
        const infoSheet = wb.Sheets[SHEET_INFO];
        const rows = X.utils.sheet_to_json(recSheet, { defval: "" });
        const info = infoSheet ? X.utils.sheet_to_json(infoSheet, { header: 1, defval: "" }) : [];
        let reviewer = "";
        if (!info.some(r => r[0] === "sieve-reviewer")) {
          reviewer = prompt(`Whose decisions are in "${f.name}"? (their name as in the plan)`, members?.find(m => m !== "you") || "") || "";
          if (!reviewer) { msgs.push(`${f.name}: skipped (no name)`); continue; }
        }
        const res = decisionsFromSheet(rows, info, { reviewer, kind });
        file = res.file;
        if (res.unreadable.length) extra += ` · ${res.unreadable.length} unreadable (e.g. row ${res.unreadable[0].rid}: "${res.unreadable[0].value}")`;
        if (res.empty.length) extra += ` · ${res.empty.length} still empty`;
      } else file = JSON.parse(await f.text());
      if (file.project && file.project !== p.id && !confirm(`"${f.name}" was made for another project. Use it anyway?`)) { msgs.push(`${f.name}: skipped`); continue; }
      const res = mergeDecisions(p, file);
      if (members && !members.includes(res.reviewer)) msgs.push(`${f.name}: ${res.reviewer} is not in this plan (kept as a reviewer)`);
      else msgs.push(`${res.reviewer}: ${res.screening + res.screening_ft} decisions${res.extraction ? `, ${res.extraction} papers` : ""}${res.rob ? `, ${res.rob} appraisals` : ""}${extra}`);
    } catch (e) { msgs.push(`${f.name}: ${e.message}`); }
  }
  return msgs;
}
