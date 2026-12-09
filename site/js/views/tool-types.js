// Tool 2: set reviews (and errata, trial registrations, optionally preprints and conference abstracts) aside before
// screening. Rules with a reason per record (site/js/recordtypes.js); uncertain records go to the person, grouped by
// reason so a group can be confirmed at once after looking at examples.
import { h, clear, toast, download, fmt, toCsv, today } from "../util.js";
import { btn, help, row, table, badge } from "../ui.js";
import { classifyRecord, RECORD_TYPES } from "../recordtypes.js";
import { step, howTo, readRecordFiles, dropZone, risFile, recLine, startOver } from "./tools.js";

// What happens to each type by default. Reviews: their own file (one reviewer, snowballing seeds).
const DEFAULT_ASIDE = { review: true, erratum: true, registration: true, preprint: false, conference: false, article: false };

export async function render(m, ctx, tools) {
  let s = { records: [], files: [], ...((await tools.load()) || {}) };
  s.override ||= {}; s.aside ||= { ...DEFAULT_ASIDE };
  const host = h("div");
  m.append(h("p", { class: "lead" }, "Split the records before screening: reviews go to their own file (screened by one reviewer and used for citation searching), ",
    "errata, retraction notices and trial registrations are set aside, the rest is screened. ",
    "Filtering on \"review\" in the title is not enough: \"medication review\", \"chart review\" and \"peer review\" are primary studies, and many reviews are called a meta-analysis, survey or overview. ",
    "Sieve combines the title, the database's document type and the abstract, and shows you every case it is unsure about."), host);
  const save = () => tools.save(s);

  function draw() {
    clear(host);
    host.append(step(1, "Add the records",
      howTo("Use the file without duplicates from tool 1 (or from EndNote: export as RIS).",
        "Keep the database's document type in the export (Web of Science and Embase put it in M3/DT, e.g. \"Review\", \"Conference Abstract\"): Sieve uses it."),
      dropZone("Add a RIS / CSV file", async files => {
        try { const r = await readRecordFiles(files); r.records.forEach((x, i) => { x.rid = String(i + 1); }); s = { records: r.records, files: r.files, override: {}, aside: { ...DEFAULT_ASIDE } }; await save(); draw(); }
        catch (e) { toast(e.message, "err"); }
      }, { multiple: false }),
      s.records.length ? row(h("span", { class: "muted" }, `${fmt(s.records.length)} records from ${s.files.map(f => f.name).join(", ")}`), startOver(tools, () => { s = { records: [], files: [], override: {}, aside: { ...DEFAULT_ASIDE } }; draw(); })) : null));
    if (!s.records.length) return;

    const cls = s.records.map(r => ({ r, c: classifyRecord(r) }));
    const isReview = ({ r, c }) => (s.override[r.rid] ? s.override[r.rid] === "review" : c.review === "yes");
    const typeOf = x => (s.override[x.r.rid] === "review" ? "review" : s.override[x.r.rid] === "not" ? (x.c.type === "review" ? "article" : x.c.type) : x.c.review === "check" ? "check" : x.c.type);
    const open = cls.filter(x => x.c.review === "check" && !s.override[x.r.rid]);
    const counts = {}; cls.forEach(x => { const t = typeOf(x); counts[t] = (counts[t] || 0) + 1; });

    // ---- step 2: what was found
    host.append(step(2, "What Sieve found",
      table([{ label: "Type", render: ([t]) => t === "check" ? h("strong", {}, "Unsure: is it a review? (step 3)") : RECORD_TYPES[t] },
        { label: "Records", cls: "num", render: ([, n]) => fmt(n) },
        { label: "Before screening", render: ([t]) => t === "check" ? "–" : t === "article" ? "screen" : h("label", { class: "check" },
          h("input", { type: "checkbox", checked: !!s.aside[t], onchange: async e => { s.aside[t] = e.target.checked; await save(); draw(); } }), t === "review" ? " own file (one reviewer, snowballing)" : " set aside") }],
      Object.entries(counts).sort((a, b) => b[1] - a[1])),
      help("Ticked types do not go into the screening file. Preprints and conference abstracts are usually screened and excluded with a reason (e.g. \"no peer-reviewed full text\"); set them aside only if your protocol says so.")));

    // ---- step 3: unsure records, grouped by reason
    const groups = new Map();
    for (const x of open) { const k = groupKey(x.c); (groups.get(k) || groups.set(k, []).get(k)).push(x); }
    const set = async (xs, v) => { for (const x of xs) s.override[x.r.rid] = v; await save(); draw(); };
    host.append(step(3, open.length ? `Decide on ${fmt(open.length)} unsure record${open.length > 1 ? "s" : ""}` : "Unsure records: all decided",
      open.length ? howTo("Records are grouped by why Sieve is unsure. Read the examples of a group.",
        "If the examples are all reviews (or all not), decide the whole group with one click; then correct single records if needed.",
        "Review = a literature review of any kind (systematic, scoping, narrative, meta-analysis, survey of methods). Not a review = a primary study, including medication reviews, chart reviews and questionnaire surveys.") : null,
      ...[...groups].sort((a, b) => b[1].length - a[1].length).map(([k, xs]) => h("details", { class: "tool-group" },
        h("summary", {}, h("strong", {}, `${k}`), ` · ${fmt(xs.length)} records `,
          row(btn(`All ${fmt(xs.length)} are reviews`, e => { e.preventDefault(); set(xs, "review"); }, "sm"), btn("None are reviews", e => { e.preventDefault(); set(xs, "not"); }, "ghost sm"))),
        table([{ label: "Record", cls: "title", render: x => h("span", {}, x.r.title, h("div", { class: "muted small" }, recLine(x.r)), x.r.abstract ? h("div", { class: "small" }, x.r.abstract.slice(0, 280) + (x.r.abstract.length > 280 ? "…" : "")) : null) },
          { label: "Why", cls: "small", render: x => x.c.reasons.join("; ") },
          { label: "", render: x => row(btn("Review", () => set([x], "review"), "sm"), btn("Not a review", () => set([x], "not"), "ghost sm")) }], xs, { limit: 15 })))));

    // ---- step 4: downloads
    const rows = cls.map(x => ({ ...x, t: typeOf(x) }));
    const reviews = rows.filter(x => x.t === "review" || (x.t === "check" && isReview(x)));
    const screen = rows.filter(x => !(x.t === "review" && s.aside.review) && !(x.t !== "review" && x.t !== "check" && x.t !== "article" && s.aside[x.t]));
    const aside = rows.filter(x => x.t !== "review" && x.t !== "check" && x.t !== "article" && s.aside[x.t]);
    const csv = rows.map(x => ({ id: x.r.rid, type: x.t === "check" ? "unsure" : x.t, decided_by: s.override[x.r.rid] ? "reviewer" : "rules", reason: x.c.reasons.join("; "), title: x.r.title, doi: x.r.doi || "", source: x.r.source || "" }));
    const asideBy = {}; aside.forEach(x => { asideBy[x.t] = (asideBy[x.t] || 0) + 1; });
    host.append(step(4, "Download",
      open.length ? help(h("strong", {}, `${open.length} unsure records are not decided: `), "they stay in the screening file until you decide.") : null,
      h("div", { class: "stats" }, statBox(screen.length, "to screen"), statBox(s.aside.review ? reviews.length : 0, "reviews (own file)"), statBox(aside.length, "set aside")),
      row(btn(`To screen (${fmt(screen.length)}) · RIS`, () => download(`to-screen-${today()}.ris`, risFile(screen.map(x => x.r))), "primary"),
        btn(`Reviews (${fmt(reviews.length)}) · RIS`, () => download(`reviews-${today()}.ris`, risFile(reviews.map(x => x.r)))),
        aside.length ? btn(`Set aside (${fmt(aside.length)}) · RIS`, () => download(`set-aside-${today()}.ris`, risFile(aside.map(x => x.r)))) : null,
        btn("Every record with its type and reason (CSV)", () => download(`record-types-${today()}.csv`, toCsv(csv)), "ghost")),
      row(btn("Continue: prioritised screening →", () => tools.sendTo("screen", screen.map(x => x.r), "Set reviews aside")),
        btn("Screen the reviews in tool 3", () => tools.sendTo("screen", reviews.map(x => x.r), "Set reviews aside (reviews)"), "ghost")),
      h("details", { class: "tool-methods" }, h("summary", {}, "For your methods section and PRISMA"),
        h("p", {}, `Reviews were identified before screening by rules on the title, the database document type and the abstract (Sieve, ${today()}); ${fmt(reviews.length)} records were classified as reviews `
          + `(${fmt(Object.values(s.override).filter(v => v === "review").length)} confirmed by the reviewer) and screened separately by one reviewer to identify relevant reviews for citation searching.`),
        help("PRISMA 2020: report records set aside here as ", h("em", {}, "Records removed for other reasons"), ` (${Object.entries(asideBy).map(([t, n]) => `${RECORD_TYPES[t].split(",")[0].split(" (")[0].toLowerCase()}: ${fmt(n)}`).join("; ") || "none"}), not as duplicates. `,
          "Reviews screened separately need their own box or a note in the flow diagram."))));
  }
  draw();
}

const statBox = (n, label) => h("div", { class: "stat" }, h("b", {}, fmt(n)), h("span", {}, label));
function groupKey(c) {
  const r = c.reasons.join(" ");
  if (/survey of methods/.test(r)) return "Title: “a survey on/of …”";
  if (/uses "review" for a study/.test(r)) return "Title says review, but as a study or activity (medication/chart/drug review)";
  if (/document type/.test(r) && /abstract/.test(r)) return "Database says review and the abstract reads like one";
  if (/document type/.test(r)) return "Only the database document type says review";
  if (/abstract/.test(r)) return "Only the abstract reads like a review";
  if (/"review" in the title/.test(r)) return "\"Review\" in the title, use unclear";
  return "Other";
}
