// Tool 4: citation search (backward and forward snowballing) for included papers and relevant reviews, with OpenAlex
// (and optionally Europe PMC) instead of Citationchaser's Lens.org. New records go to prioritised screening.
import { h, clear, toast, download, fmt, toCsv, today, normDoi } from "../util.js";
import { btn, help, row, table, badge, select, textarea, field } from "../ui.js";
import { citationSearch } from "../citations.js";
import { dedupe } from "../dedup.js";
import { getSettings, setSettings } from "../store.js";
import { step, howTo, readRecordFiles, dropZone, risFile, recLine, startOver } from "./tools.js";

const fresh = () => ({ records: [], files: [], known: [], knownFiles: [], direction: "both", europePmc: false, result: null });

export async function render(m, ctx, tools) {
  let s = { ...fresh(), ...((await tools.load()) || {}) };
  s.known ||= []; s.knownFiles ||= [];
  const host = h("div");
  m.append(h("p", { class: "lead" }, "Find more relevant studies through the papers you already have: their reference lists (backward) and the papers that cite them (forward). ",
    "This is what the library does with Citationchaser (Haddaway et al. 2022); Sieve uses OpenAlex, an open index of 250+ million works that needs no account, and optionally Europe PMC."), host);
  const save = () => tools.save(s);

  function draw() {
    clear(host);
    // ---- step 1: seeds
    const pasted = h("textarea", { rows: 4, placeholder: "10.1093/jamiaopen/ooad087\n10.1016/j.jbi.2024.104761\nPMID 30467557" });
    host.append(step(1, "Add the seed papers",
      howTo("Seeds are your included papers and the relevant reviews (tool 2 → reviews screened by one reviewer).",
        "Add them as a RIS file (e.g. the relevant records from tool 3) or paste DOIs / PMIDs, one per line.",
        "Seeds need a DOI or PMID to be found; Sieve tells you which ones it could not find."),
      dropZone("Add seeds (RIS / CSV)", async files => {
        try { const r = await readRecordFiles(files); s.records.push(...r.records); s.files.push(...r.files); s.result = null; await save(); draw(); } catch (e) { toast(e.message, "err"); }
      }),
      field("…or paste DOIs / PMIDs", pasted),
      row(btn("Add pasted identifiers", async () => {
        const ids = pasted.value.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean);
        for (const x of ids) { const d = normDoi(x); if (/^10\./.test(d)) s.records.push({ doi: d, title: d }); else if (/\d{5,9}/.test(x)) s.records.push({ pmid: x.match(/\d{5,9}/)[0], title: `PMID ${x.match(/\d{5,9}/)[0]}` }); }
        s.result = null; await save(); draw();
      }, "sm"), s.records.length ? startOver(tools, () => { s = fresh(); draw(); }) : null),
      s.records.length ? help(`${fmt(s.records.length)} seeds: ${fmt(s.records.filter(r => r.doi || r.pmid).length)} with a DOI or PMID.`) : null));

    // ---- step 2: what you already have
    host.append(step(2, "Optional: your search results, to skip what you already have",
      howTo("Add the deduplicated search results (tool 1 output). Records found again by the citation search are then marked \"already in your records\" and left out of the new file."),
      dropZone("Add search results (RIS)", async files => {
        try { const r = await readRecordFiles(files); s.known = r.records.map(x => ({ doi: x.doi, pmid: x.pmid, title: x.title, year: x.year, authors: x.authors, journal: x.journal, volume: x.volume, pages: x.pages })); s.knownFiles = r.files; s.result = null; await save(); draw(); }
        catch (e) { toast(e.message, "err"); }
      }, { multiple: false }),
      s.known.length ? help(`${fmt(s.known.length)} records to compare with (${s.knownFiles.map(f => f.name).join(", ")}).`) : null));

    // ---- step 3: run
    const st = getSettings();
    const prog = h("div", { class: "small muted" });
    host.append(step(3, "Search",
      row(field("Direction", select(s.direction, [["both", "backward and forward"], ["backward", "backward: their references"], ["forward", "forward: papers citing them"]], v => { s.direction = v; save(); })),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: s.europePmc, onchange: e => { s.europePmc = e.target.checked; save(); } }), " also Europe PMC (PubMed-indexed seeds)")),
      field("OpenAlex API key (optional)", h("input", { value: st.openalexKey || "", placeholder: "only needed for large searches", onchange: e => setSettings({ ...getSettings(), openalexKey: e.target.value.trim() }) }),
        "Without a key OpenAlex allows a small free daily amount per computer (enough for roughly 100–300 seeds). A free key from openalex.org raises it; it is kept in this browser only."),
      btn(s.result ? "Search again" : "Search", async () => {
        if (!s.records.length) return toast("Add seeds first (step 1)", "err");
        try {
          prog.textContent = "Looking up the seeds…";
          const res = await citationSearch(s.records, { direction: s.direction, europePmc: s.europePmc, known: s.known, key: getSettings().openalexKey || "", onProgress: t => { prog.textContent = t; } });
          // duplicates among the found records and with the search results (Bramer passes, by DOI/PMID/title)
          const pool = [...s.known.map((r, i) => ({ ...r, rid: `k${i}`, _known: true })), ...res.records.map((r, i) => ({ ...r, rid: `c${i}` }))];
          dedupe(pool);
          const byRid = new Map(pool.map(r => [r.rid, r])); const root = r => { let x = r, i = 0; while (x.duplicate_of && i++ < 50) x = byRid.get(x.duplicate_of); return x; };
          for (const r of pool) if (!r._known && r.status === "new" && root(r)._known) r.status = "already in your records";
          s.result = { date: today(), seedsFound: res.seedsFound, missing: res.missing, ...(res.incomplete && { incomplete: res.incomplete }), ...(res.abstractsError && { abstractsError: res.abstractsError }), records: pool.filter(r => !r._known && !(r.duplicate_of && !root(r)._known && byRid.get(r.duplicate_of))).map(({ duplicate_of, dup_rule, _filled, ...r }) => r) };
          await save(); prog.textContent = ""; draw();
        } catch (e) { prog.textContent = ""; toast(e.message, "err"); }
      }, "primary"), prog));

    // ---- step 4: results
    if (!s.result) return;
    const R = s.result, neu = R.records.filter(r => r.status === "new");
    const by = k => R.records.filter(r => r.via.includes(k)).length;
    host.append(step(4, "Results and download",
      h("div", { class: "stats" }, stat(`${R.seedsFound} / ${s.records.length}`, "seeds found"), stat(fmt(by("backward")), "references (backward)"), stat(fmt(by("forward")), "citing papers (forward)"),
        stat(fmt(R.records.filter(r => r.status === "already in your records").length), "already in your records"), stat(fmt(neu.length), "new records")),
      R.incomplete ? h("p", { class: "small warn-text" }, "Incomplete: ", R.incomplete.map(incompleteText).join("; "),
        ` (${R.incomplete[0].error}). What was found is kept below. Add a free OpenAlex API key above, or search again tomorrow, and report the search as incomplete if you stop here.`) : null,
      R.abstractsError ? h("p", { class: "small warn-text" }, `Abstracts could not be fetched from Europe PMC (${R.abstractsError}): records without an abstract can only be screened on their title. After adding them, use "Fetch missing abstracts" in step 3, Records.`) : null,
      R.missing.length ? help(`Not found in OpenAlex (${R.missing.length}): `, R.missing.slice(0, 10).map(x => x.doi || x.pmid || x.title).join("; "), R.missing.length > 10 ? "…" : "", ". Check them by hand (e.g. Google Scholar \"Cited by\").") : null,
      row(btn(`New records (${fmt(neu.length)}) · RIS`, () => download(`citation-search-new-${R.date}.ris`, risFile(neu, ["via"])), "primary"),
        btn("All found, with status (CSV)", () => download(`citation-search-${R.date}.csv`, toCsv(R.records.map(r => ({ status: r.status, via: r.via, title: r.title, year: r.year, journal: r.journal, doi: r.doi, pmid: r.pmid, openalex: r.openalex })))), "ghost"),
        btn("Screen the new records →", () => tools.sendTo("screen", neu, "Citation search"))),
      table([{ label: "", render: r => badge(r.via, r.via.includes("+") ? "ok" : "") }, { label: "Record", cls: "title", render: r => h("span", {}, r.title, h("div", { class: "muted small" }, recLine(r))) }, { label: "Status", render: r => r.status }],
        R.records.slice().sort((a, b) => (a.status === "new" ? 0 : 1) - (b.status === "new" ? 0 : 1)), { limit: 30 }),
      h("details", { class: "tool-methods" }, h("summary", {}, "For your methods section and PRISMA"),
        h("p", {}, `${s.direction === "both" ? "Backward and forward" : s.direction === "backward" ? "Backward" : "Forward"} citation searching of ${s.records.length} seed records (included studies and relevant reviews) was done on ${R.date} in OpenAlex${s.europePmc ? " and Europe PMC" : ""} using Sieve; `
          + `${R.seedsFound} seeds were found, ${fmt(R.records.length)} records were retrieved, of which ${fmt(neu.length)} were not already among the database search results and were screened.`
          + (R.incomplete ? ` The search was incomplete: ${R.incomplete.map(incompleteText).join("; ")}.` : "")),
        help("PRISMA 2020: report these in the right-hand column, ", h("em", {}, "Identification of studies via other methods: citation searching"), `, records identified = ${fmt(neu.length)}.`))));
  }
  draw();
}
const incompleteText = x => x.part === "openalex" ? "OpenAlex refused the search (only Europe PMC was searched)"
  : x.part === "forward" ? `the OpenAlex forward search covered ${x.seedsDone} of ${x.seeds} seeds`
  : x.part === "backward" ? `the OpenAlex backward search stopped after ${fmt(x.found)} references` : `the Europe PMC search stopped after ${fmt(x.found)} records`;
const stat = (n, label) => h("div", { class: "stat" }, h("b", {}, typeof n === "number" ? fmt(n) : n), h("span", {}, label));
