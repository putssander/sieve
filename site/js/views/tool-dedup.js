// Tool 1: remove duplicates across database exports (Bramer et al. 2016, adapted; docs/deduplication.md).
import { h, clear, toast, download, fmt, toCsv, today } from "../util.js";
import { btn, help, row, table, badge } from "../ui.js";
import { dedupe, RULES, sourceOverlap } from "../dedup.js";
import { step, howTo, readRecordFiles, dropZone, risFile, recLine, startOver } from "./tools.js";
import { classifyRecord } from "../recordtypes.js";
import { compareDedup, comparisonRows, CATEGORY } from "../dedupcompare.js";

export async function render(m, ctx, tools) {
  let s = { records: [], files: [], distinct: [], ...((await tools.load()) || {}) };
  const host = h("div");
  m.append(h("p", { class: "lead" }, "Bring the exports of every database together and remove the duplicates, the way medical librarians do it in EndNote ",
    "(Bramer et al., J Med Libr Assoc 2016;104:240-3): field combinations from strict to loose, with page numbers normalised first. ",
    "Strict matches are removed automatically; the uncertain ones are shown to you as pairs."), host);
  const save = () => tools.save(s);
  let res = null;   // the dedup result: recomputed when files are added, updated in place after each decision

  function draw() {
    clear(host);
    // ---- step 1
    host.append(step(1, "Add your database exports",
      howTo(
        "In each database, export all results as RIS (EndNote format). PubMed: Save → Format: PubMed (.nbib) or RIS. Ovid (MEDLINE, Embase, PsycInfo): Export → RIS. Web of Science: Export → EndNote / RIS. CINAHL/EBSCO: Export → RIS.",
        "Add the files below, one per database. Start with the most complete database (usually PubMed or MEDLINE): when two records are the same, the first one added is kept.",
        "Already combined everything in EndNote? Export that library as RIS (File → Export → RefMan RIS) and add that one file: the database of each record is read from it."),
      dropZone("Add database exports", async files => {
        try {
          const res = await readRecordFiles(files, { askSource: true });
          const start = s.records.length;
          res.records.forEach((r, i) => { r.rid = String(start + i + 1); });
          s.records.push(...res.records); s.files.push(...res.files);
          await save(); toast(`Added ${fmt(res.records.length)} records`); recompute(); draw();
        } catch (e) { toast(e.message, "err"); }
      }),
      s.files.length ? table([{ label: "File", render: f => f.name }, { label: "Database", render: f => f.source || "–" }, { label: "Records", cls: "num", render: f => fmt(f.n) }], s.files) : null,
      s.records.length ? row(startOver(tools, () => { s = { records: [], files: [], distinct: [] }; res = null; draw(); })) : null));
    if (!s.records.length) return;

    // ---- step 2
    if (!res) recompute();
    const byRid = new Map(s.records.map(r => [r.rid, r]));
    const kept = s.records.filter(r => !r.duplicate_of);
    const auto = Object.entries(res.byRule).filter(([k]) => k !== "manual");
    host.append(step(2, "Check the result",
      h("div", { class: "stats" },
        stat(fmt(s.records.length), "records added"), stat(fmt(res.linked), "duplicates removed"), stat(fmt(kept.length), "unique records"), stat(fmt(res.review.length), "pairs for you to check")),
      h("p", { class: "small" }, h("strong", {}, "Removed automatically, per rule: "), auto.length ? auto.map(([k, n]) => `${RULES[k]?.label || k} (${RULES[k]?.what || k}): ${fmt(n)}`).join(" · ") : "none",
        res.byRule.manual ? ` · confirmed by you: ${fmt(res.byRule.manual)}` : ""),
      res.distinctAuto?.length ? help(`${fmt(res.distinctAuto.length)} pairs share a DOI but have different titles and authors: conference abstracts published under one supplement DOI. They are kept apart (not duplicates).`) : null,
      table([{ label: "Database", render: o => o.source }, { label: "Records", cls: "num", render: o => fmt(o.imported) }, { label: "Already in an earlier file", cls: "num", render: o => fmt(o.duplicates) }, { label: "Only in this database", cls: "num", render: o => fmt(o.unique) }], sourceOverlap(s.records)),
      nonDuplicates(kept)));

    // ---- step 3
    const decide = async (x, same) => {
      if (same) {
        const b = byRid.get(x.b); let a = byRid.get(x.a); for (let i = 0; a?.duplicate_of && i < 50; i++) a = byRid.get(a.duplicate_of); b.duplicate_of = a?.rid || x.a; b.dup_manual = "dup"; b.dup_rule = x.rule;
        res.linked++; res.byRule.manual = (res.byRule.manual || 0) + 1;
      } else s.distinct.push(`${x.a}|${x.b}`);
      // drop this pair and any pair whose two records are now one paper
      res.review = res.review.filter(y => y !== x && root(byRid, byRid.get(y.a)) !== root(byRid, byRid.get(y.b)));
      await save(); draw();
    };
    host.append(step(3, res.review.length ? `Check ${fmt(res.review.length)} possible duplicate${res.review.length > 1 ? "s" : ""}` : "Possible duplicates: none left",
      res.review.length ? howTo(
        "Compare the two records: authors, year, journal, volume and pages. The reason tells you why the rule was not sure.",
        "Same paper → the second record is removed. Different → both stay. Not sure? Open the DOI.",
        "A conference abstract and the later full article are different records (PRISMA counts both); so is a preprint and its journal version.") : help("All uncertain pairs are decided. Your decisions are kept if you add another file."),
      res.review.length ? table([
        { label: "Why check", cls: "small", render: x => h("span", {}, badge(RULES[x.rule]?.label || x.rule, x.rule === "doi" || x.rule === "pmid" ? "warn" : ""), " ", x.reason) },
        { label: "Record kept", cls: "title", render: x => desc(byRid.get(x.a)) },
        { label: "Possible duplicate", cls: "title", render: x => desc(byRid.get(x.b)) },
        { label: "", render: x => row(btn("Same paper", () => decide(x, true), "sm"), btn("Different", () => decide(x, false), "ghost sm")) },
      ], res.review, { limit: 50 }) : null));

    // ---- step 4
    const log = s.records.filter(r => r.duplicate_of).map(r => ({ removed_id: r.rid, kept_id: root(byRid, r).rid, rule: RULES[r.dup_rule]?.label || r.dup_rule, rule_fields: RULES[r.dup_rule]?.what || "", decided_by: r.dup_manual ? "reviewer" : "automatic",
      removed_source: r.source, removed_title: r.title, kept_title: root(byRid, r).title, doi: r.doi || "" }));
    const methods = `Duplicates were removed following Bramer et al. (2016), adapted in Sieve (${today()}): DOI and PMID matches, then author, year, title, journal, volume, issue and normalised page combinations from strict to loose. `
      + `Of ${fmt(s.records.length)} records from ${new Set(s.records.map(r => r.source)).size} databases, ${fmt(res.linked)} duplicates were removed (${fmt(res.linked - (res.byRule.manual || 0))} automatically, ${fmt(res.byRule.manual || 0)} after manual comparison), leaving ${fmt(kept.length)} records.`;
    host.append(step(4, "Download",
      res.review.length ? help(h("strong", {}, `${res.review.length} pairs are not decided yet. `), "You can download now (undecided pairs stay as two records) or check them first.") : null,
      row(btn("Records without duplicates (RIS)", () => download(`deduplicated-${today()}.ris`, risFile(kept)), "primary"),
        btn("Log of removed duplicates (CSV)", () => download(`duplicates-log-${today()}.csv`, toCsv(log))),
        btn("Continue: set reviews aside →", () => tools.sendTo("types", kept, "Remove duplicates"))),
      help("Open the RIS in EndNote, Zotero, Rayyan or ASReview, or continue with the next tool. The log lists every removed record, the record kept, the rule and whether you decided it: keep it with your review files."),
      h("details", { class: "tool-methods" }, h("summary", {}, "For your methods section and PRISMA"), h("p", {}, methods),
        help("PRISMA 2020 flow: ", h("em", {}, "Records removed before screening: duplicate records"), ` = ${fmt(res.linked)}.`))));
    host.append(compareStep(byRid));
  }
  // ---- step 5 (optional): compare with a deduplication done elsewhere, and repair it
  function compareStep(byRid) {
    const out = h("div");
    const show = cmp => {
      clear(out);
      const c = cmp.counts;
      out.append(
        h("div", { class: "stats" }, stat(fmt(cmp.theirs), "records in your file"), stat(`${fmt(cmp.agree)}`, "papers kept the same way"),
          stat(fmt(cmp.keptTwice.length), "duplicates kept twice"), stat(fmt(cmp.papersLost), "papers with no copy kept")),
        table([{ label: "What Sieve found", render: x => x[0] }, { label: "Records", cls: "num", render: x => fmt(x[1]) }, { label: "In the fixed file", render: x => x[2] }], [
          ["Duplicates you kept twice (same paper, two records)", cmp.keptTwice.reduce((n, g) => n + g.length, 0), `one copy removed (${fmt(cmp.dropped)})`],
          [CATEGORY.duplicate, c.duplicate, "stays removed"],
          [CATEGORY["probable-duplicate"], c["probable-duplicate"], "stays removed (check the list)"],
          [CATEGORY.registration, c.registration, "stays removed"],
          [CATEGORY.erratum, c.erratum, "stays removed"],
          [CATEGORY.preprint, c.preprint, "stays removed"],
          ["No copy kept and no similar kept record (papers lost)", c.lost, `added back (${fmt(cmp.addedBack)} papers)`],
        ].filter(x => x[1])),
        cmp.unmatched.length ? help(`${fmt(cmp.unmatched.length)} records of your file were not found among the original records: they stay in the fixed file unchanged. Did you add records after deduplicating?`) : null,
        cmp.papersLost ? h("div", {}, h("h4", {}, "Papers with no copy kept (added back)"), table([{ label: "Title", cls: "title", render: x => h("span", {}, x.records[0].title, h("div", { class: "muted small" }, recLine(x.records[0]))) },
          { label: "Records", cls: "num", render: x => x.records.length }], cmp.removedNoCopy.filter(x => x.category === "lost"), { limit: 50 })) : null,
        row(btn(`Your file, fixed (${fmt(cmp.fixed.length)}) · RIS`, () => download(`deduplicated-fixed-${today()}.ris`, risFile(cmp.fixed, ["readded"])), "primary"),
          btn("What was found, per record (CSV)", () => download(`dedup-comparison-${today()}.csv`, toCsv(comparisonRows(cmp)))),
          btn("Continue with the fixed file: set reviews aside →", () => tools.sendTo("types", cmp.fixed, "Remove duplicates (fixed)"), "ghost")),
        help("The fixed file is your own file, with the second copy of each duplicate removed and the lost papers added back (marked \"added back\" in a note). ",
          "Trial registrations, errata and preprints you removed stay removed; report them in PRISMA as records removed for other reasons, not as duplicates."),
        h("details", { class: "tool-methods" }, h("summary", {}, "For your methods section"), h("p", {},
          `Deduplication was done in EndNote following Bramer et al. (2016) and checked with Sieve (${today()}): ${fmt(cmp.keptTwice.length)} remaining duplicates were removed and ${fmt(cmp.addedBack)} records removed without a remaining copy were restored; `
          + `${fmt(c.registration || 0)} trial registrations, ${fmt(c.erratum || 0)} errata and ${fmt(c.preprint || 0)} preprints were removed before screening for other reasons.`)));
    };
    return step(5, "Optional: compare with your own deduplication (e.g. EndNote) and fix it",
      howTo("Did you (or the library) already deduplicate these records in EndNote? Export the deduplicated EndNote library as RIS and add it here.",
        "Sieve compares it with its own result on the same original records (the files of step 1) and shows what differs.",
        "Download your file, fixed: duplicates you kept twice are removed and papers that lost every copy are added back. Use it instead of your old file."),
      dropZone("Add your deduplicated file (RIS)", async files => {
        try {
          clear(out).append(help("Comparing…"));
          const r = await readRecordFiles(files);
          await new Promise(res => setTimeout(res, 30));
          show(compareDedup(s.records, r.records));
        } catch (e) { toast(e.message, "err"); clear(out); }
      }, { multiple: false }), out);
  }

  function recompute() { res = s.records.length ? dedupe(s.records, { distinct: s.distinct }) : null; }
  draw();
}

const root = (byRid, r) => { let x = r, i = 0; while (x.duplicate_of && i++ < 50) x = byRid.get(x.duplicate_of) || x; return x; };
const stat = (n, label) => h("div", { class: "stat" }, h("b", {}, n), h("span", {}, label));
const desc = r => (r ? h("span", {}, r.title || h("em", {}, "(no title)"), h("div", { class: "muted small" }, recLine(r))) : "");

// Not duplicates, but often removed at this point: shown so the choice is explicit and reported separately.
function nonDuplicates(kept) {
  const c = {};
  for (const r of kept) { const t = classifyRecord(r).type; if (["erratum", "registration", "preprint"].includes(t)) c[t] = (c[t] || 0) + 1; }
  if (!Object.keys(c).length) return null;
  return help(h("strong", {}, "Not duplicates: "), [c.registration && `${fmt(c.registration)} trial registrations`, c.erratum && `${fmt(c.erratum)} errata/retraction notices`, c.preprint && `${fmt(c.preprint)} preprints`].filter(Boolean).join(", "),
    " are still in the set. If your protocol removes them before screening, do that with the next tool so they are reported as ", h("em", {}, "removed for other reasons"), ", not as duplicates.");
}
