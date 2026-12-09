// The search log card (PRISMA-S items 1, 9, 10, 13, 15): one row per database or register, filled from the imports
// and the quick-scan search; the person confirms the platform and adds the coverage, limits and filters.
import { h, clear, copy, download, toCsv } from "../util.js";
import { card, btn, help, row } from "../ui.js";
import { searchLog, logGaps, setLogField, searchLogMarkdown, logKey } from "../searchlog.js";

const FIELDS = [
  ["platform", "Platform", "e.g. Ovid, Embase.com, EBSCOhost"],
  ["coverage", "Coverage", "e.g. 1946 to 10 Nov 2026"],
  ["date", "Date searched", "YYYY-MM-DD"],
  ["limits", "Limits", "e.g. English, 2010-; type none if no limits"],
  ["filters", "Search filters", "e.g. Cochrane RCT filter (2023); none"],
  ["found", "Records found", "count"],
];

export function searchLogCard(ctx) {
  const p = ctx.project;
  const host = h("div");
  const draw = () => {
    const rows = searchLog(p), gaps = logGaps(rows);
    const cell = (r, [f, label, ph]) => h("td", {}, h("input", {
      class: `log-input${f === "platform" && r.platformGuessed && r.platform ? " guessed" : ""}`, value: r[f] ?? "", placeholder: ph, "aria-label": `${label} · ${r.db}`,
      type: f === "date" ? "date" : f === "found" ? "number" : "text", min: f === "found" ? 0 : undefined,
      title: f === "platform" && r.platformGuessed ? "Suggested from the database name: check it, and edit or retype to confirm" : "",
      onchange: e => { setLogField(p, r.key, r.db, f, f === "found" && e.target.value !== "" ? Number(e.target.value) : e.target.value.trim()); ctx.save(); draw(); },
    }));
    const missing = [
      gaps.platform.length ? `platform for ${gaps.platform.join(", ")}` : "",
      gaps.confirmed.length ? `confirm the suggested platform for ${gaps.confirmed.join(", ")}` : "",
      gaps.date.length ? `search date for ${gaps.date.join(", ")}` : "",
      gaps.limits.length ? `limits for ${gaps.limits.join(", ")} (or "none")` : "",
    ].filter(Boolean);
    clear(host).append(
      rows.length ? h("div", { class: "tablewrap" }, h("table", { class: "searchlog" },
        h("thead", {}, h("tr", {}, h("th", {}, "Database or register"), ...FIELDS.map(([, l]) => h("th", {}, l)), h("th", { class: "num" }, "Imported"))),
        h("tbody", {}, rows.map(r => h("tr", {}, h("td", {}, h("strong", {}, r.db), r.register ? h("div", { class: "small muted" }, "register") : null,
          r.query ? h("details", { class: "small" }, h("summary", {}, "query"), h("code", {}, r.query)) : null),
        ...FIELDS.map(f => cell(r, f)), h("td", { class: "num" }, r.imported)))))) : help("Nothing searched yet: rows appear when you import records or run the scan search."),
      missing.length ? h("p", { class: "badge warn" }, `Still to fill in: ${missing.join("; ")}.`) : rows.length ? h("p", { class: "badge ok" }, "Every database has its platform, date and limits.") : null,
      row(addSource(ctx, draw),
        gaps.confirmed.length ? btn(`Confirm the ${gaps.confirmed.length} suggested platforms`, () => {
          for (const r of rows.filter(x => x.platformGuessed && x.platform)) setLogField(p, r.key, r.db, "platform", r.platform);
          ctx.save(); draw();
        }, "sm") : null,
        rows.length ? btn("Copy table (Markdown)", () => copy(searchLogMarkdown(rows)), "ghost sm") : null,
        rows.length ? btn("Download (CSV)", () => download(`${p.id}-search-log.csv`, toCsv(rows.map(r => ({ ...r, limits: r.limits || "", filters: r.filters || "" })),
          ["db", "platform", "coverage", "date", "limits", "filters", "found", "imported", "query"]), "text/csv"), "ghost sm") : null));
  };
  draw();
  return card("Search log (PRISMA-S)",
    help("PRISMA-S asks, for every database and register: the platform it was searched on (item 1), limits (9), search filters (10), the date of the last search (13) and the number of records (15). ",
      "Sieve fills in what it knows from the imports and the scan; a suggested platform is shown in italics until you confirm it."), host);
}

// Sources searched without an import (e.g. a register with no hits, Google Scholar): add a row by hand.
function addSource(ctx, draw) {
  const inp = h("input", { placeholder: "add a source searched (e.g. WHO ICTRP)", "aria-label": "Add a source", class: "log-input" });
  return h("span", { class: "row" }, inp, btn("Add", () => {
    const db = inp.value.trim(); if (!db) return;
    setLogField(ctx.project, logKey(db), db, "db", db); ctx.save(); inp.value = ""; draw();
  }, "ghost sm"));
}
