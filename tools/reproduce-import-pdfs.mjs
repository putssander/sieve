#!/usr/bin/env node
// Brings PDFs that a person downloaded (e.g. with the Sieve extension's toolbar list, which saves them in
// Downloads/sieve-pdfs named after the DOI) into a reproduction run: each PDF is matched to a record by the DOI in its
// file name or, failing that, by the DOI or title in its first pages, and its text is written to texts/<rid>.txt.
//
//   node tools/reproduce-import-pdfs.mjs <review-id> --from nuc [--dir ~/Downloads/sieve-pdfs]
//
// Needs pdftotext (poppler). Texts stay local (texts/ is git-ignored).
import { readFile, writeFile, readdir, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { homedir } from "node:os";

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const ID = args[0], FROM = opt("from", "nuc"), DIR = opt("dir", join(homedir(), "Downloads", "sieve-pdfs")).replace(/^~/, homedir());
if (!ID || ID.startsWith("--")) { console.error("usage: node tools/reproduce-import-pdfs.mjs <review-id> --from <tag> [--dir folder]"); process.exit(1); }
const RUN = `docs/reproduction/runs/${ID}/full-${FROM}`, TEXTS = join(RUN, "texts");
const records = (await readFile(join(RUN, "records.jsonl"), "utf8")).split("\n").filter(Boolean).map(JSON.parse);
const key = s => String(s || "").toLowerCase().replace(/[^a-z0-9.]+/g, "_");
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const byDoi = new Map(records.filter(r => r.doi).map(r => [key(r.doi), r]));
const pdfs = existsSync(DIR) ? (await readdir(DIR)).filter(f => /\.pdf$/i.test(f)) : [];
console.log(`${pdfs.length} PDFs in ${DIR}`);
let n = 0;
for (const f of pdfs) {
  let text = "";
  try { text = execFileSync("pdftotext", ["-layout", join(DIR, f), "-"], { maxBuffer: 64 << 20 }).toString(); } catch (e) { console.log(`  ✗ ${f}: unreadable (${e.message.split("\n")[0]})`); continue; }
  const head = text.slice(0, 8000), low = head.toLowerCase();
  const r = byDoi.get(key(f.replace(/( \(\d+\))?\.pdf$/i, "")))
    || records.find(x => x.doi && low.includes(x.doi.toLowerCase()))
    || records.find(x => x.title && norm(x.title).length > 30 && norm(head).includes(norm(x.title).slice(0, 60)));
  if (!r) { console.log(`  ✗ ${f}: no record matches`); continue; }
  if (text.length < 4000) { console.log(`  ✗ ${f} → ${r.pmid}: only ${text.length} characters (scanned or a cover page?)`); continue; }
  if (existsSync(join(TEXTS, `${r.rid}.txt`))) { console.log(`  = ${f} → ${r.pmid}: already has a text`); continue; }
  await writeFile(join(TEXTS, `${r.rid}.txt`), text);
  await appendFile(join(RUN, "imported-pdfs.jsonl"), JSON.stringify({ at: new Date().toISOString(), file: f, rid: r.rid, pmid: r.pmid, chars: text.length, source: "person-downloaded PDF" }) + "\n");
  console.log(`  ✓ ${f} → ${r.pmid} (${text.length} characters) · ${r.title.slice(0, 60)}`);
  n++;
}
console.log(`${n} texts added to ${TEXTS}`);
