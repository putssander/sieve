import { stepIntro, fromOtherTool } from "../disclosure.js";
import { termHelp } from "../explain.js";
import { h, toast, fmt, titleSimilarity, normDoi, cleanText, pool } from "../util.js";
import { card, btn, help, row, table, progress, badge, modal, needsFirst, laterLine } from "../ui.js";
import { crossref, crossrefByTitle, crossrefYears, crossrefParallel, doiToPmid, doiRegistered, europePmcSearch } from "../apis.js";
import { isPreprintDoi, publishedFromEuropePmc, usePublishedVersion } from "../preprint.js";
import { active } from "./records.js";

const NON_ARTICLE = new Set(["journal-issue", "book", "proceedings", "dataset", "reference-book", "report", "standard", "peer-review", "grant", "posted-content"]);
const TITLE_MATCH = 0.6;

export function render(m, ctx) {
  const p = ctx.project;
  const recs = active(p);
  m.append(stepIntro("verify", "Check every record against Crossref before screening: does the DOI belong to this title and year, is it a journal article, "
    + "and do several records share one (wrong) link? A spreadsheet in which three different papers share one link means at least two of them were screened on the wrong text."));
  m.append(fromOtherTool("verify", "Checked your records in Zotero or EndNote already? This check adds what they do not show: a DOI that belongs to another title or year, a record that is not a journal article, and several records sharing one link."));
  if (!recs.length) { m.append(needsFirst("There are no records to check yet: import your search results in step 3 first.", `#/p/${p.id}/records`, "Go to step 3: Records")); return; }
  const prog = progress();
  const done = recs.filter(r => p.resolve[r.rid]).length;
  const failed = recs.filter(r => p.resolve[r.rid]?.flags?.includes("lookup_failed"));
  m.append(card("Run checks",
    row(btn(done ? `Re-check all ${recs.length}` : `Check ${recs.length} records`, () => runAll(ctx, recs, prog), done ? "" : "primary"),
      failed.length > 0 && btn(`Re-check the ${failed.length} that Crossref did not answer`, () => runAll(ctx, failed, prog), "primary"),
      done < recs.length && done > 0 && btn(`Check ${recs.length - done} unchecked`, () => runAll(ctx, recs.filter(r => !p.resolve[r.rid]), prog))),
    prog.el, help("Uses the free Crossref API. Without an email address in Settings Crossref answers one request at a time (about 3 records a second); "
      + "with one, three at a time. Records without a DOI get a title search with a suggested DOI. When Crossref does not answer, the record is marked "
      + "\"lookup failed\" (not \"DOI not found\"): re-check those later.")));

  if (!done) { m.append(laterLine("Results and flags", "after the first check")); return; }
  const flagged = recs.filter(r => p.resolve[r.rid]?.flags?.length);
  const rows = [...flagged, ...recs.filter(r => !flagged.includes(r))];
  m.append(card(`Results · ${flagged.length} flagged of ${fmt(done)} checked`,
    table([
      { label: "ID", render: r => r.rid },
      { label: "Title", cls: "title", render: r => r.title },
      { label: termHelp("doi"), render: r => r.doi || h("span", { class: "muted" }, "–") },
      { label: "Title match", cls: "num", render: r => { const v = p.resolve[r.rid]; return v?.title_similarity === null || v?.title_similarity === undefined ? "–" : badge(v.title_similarity.toFixed(2), v.title_match ? "ok" : "err"); } },
      { label: "Year", render: r => { const v = p.resolve[r.rid]; return v?.year_match === false ? badge(`${r.year} ≠ ${v.crossref_years.join("/")}`, "err") : v?.year_match ? "✓" : "–"; } },
      { label: "Type", render: r => p.resolve[r.rid]?.crossref_type || "" },
      { label: "Flags", render: r => (p.resolve[r.rid]?.flags || []).map(f => f === "lookup_failed" ? badge("lookup failed: re-check", "err") : badge(f.split(":")[0], "warn")) },
    ], rows, { onRow: r => detail(ctx, r), rowClass: r => (p.resolve[r.rid]?.flags?.length ? "prio-FLAGGED" : "") })));
}

async function runAll(ctx, recs, prog) {
  const p = ctx.project;
  await pool(recs, crossrefParallel(), async r => { p.resolve[r.rid] = await check(r); }, (d, t) => prog.set(d, t));
  flagSharedLinks(p);
  ctx.save(); ctx.rerender();
  const nf = recs.filter(r => p.resolve[r.rid]?.flags?.includes("lookup_failed")).length;
  if (nf) toast(`Crossref did not answer for ${nf} record${nf === 1 ? "" : "s"}: re-check them in a minute.`, "warn");
}

export async function check(r) {
  const doi = normDoi(r.doi);
  const out = { doi, resolved_url: r.link || "", resolved_via: r.link ? "sheet_link" : "none", crossref_title: "", crossref_year: null, crossref_years: [], crossref_type: "",
    title_similarity: null, title_match: null, year_match: null, flags: [], notes: "", checked: new Date().toISOString().slice(0, 10) };
  if (!doi) {
    let items;
    try { items = await crossrefByTitle(r.title); } catch (e) { out.flags.push("no_doi", "lookup_failed"); out.notes = `${e.message}. Re-check later.`; return out; }
    const best = items.map(it => ({ it, sim: titleSimilarity(r.title, it.title?.[0] || "") })).sort((a, b) => b.sim - a.sim)[0];
    out.flags.push("no_doi");
    if (best && best.sim >= 0.9) { out.suggested_doi = best.it.DOI.toLowerCase(); out.notes = `Crossref title match (${best.sim}): ${best.it.title?.[0]}`; }
    return out;
  }
  const server = isPreprintDoi(doi);
  let msg;
  try { msg = await crossref(doi); } catch (e) { out.flags.push("lookup_failed"); out.notes = `${e.message}. This says nothing about the DOI: re-check later.`; return out; }
  if (server || msg?.type === "posted-content") {
    // Preprint: look for the peer-reviewed version (Crossref link first, then Europe PMC by DOI and by title).
    out.flags.push(`preprint:${server || "posted-content"}`);
    const rel = msg?.relation?.["is-preprint-of"]?.find(x => x["id-type"] === "doi")?.id;
    let pub = null;
    if (rel) {
      const m2 = await crossref(rel).catch(() => null);
      if (m2) pub = { title: cleanText(m2.title?.[0]), journal: m2["container-title"]?.[0] || "", year: String(crossrefYears(m2)[0] || ""), volume: m2.volume || "", issue: m2.issue || "",
        pages: m2.page || "", doi: rel.toLowerCase(), pmid: "", pmcid: "", via: "Crossref is-preprint-of" };
    }
    if (!pub) pub = publishedFromEuropePmc(await europePmcSearch(`DOI:"${doi}"`).catch(() => []), r.title);
    if (!pub && r.title) pub = publishedFromEuropePmc(await europePmcSearch(`TITLE:"${r.title.replace(/"/g, "")}"`).catch(() => []), r.title);
    if (pub) { out.published = pub; out.flags.push("published_version_found"); }
    out.notes = pub ? `Preprint; published as ${pub.journal} ${pub.year}${pub.pages ? `:${pub.pages}` : ""} (${pub.pmid ? `PMID ${pub.pmid}` : pub.doi}). Use the published version (criterion: peer-reviewed full text).`
      : "Preprint; no published version found. Check whether a peer-reviewed version exists.";
    if (!msg) return out;
  }
  if (!msg) {
    // Not in Crossref: registered elsewhere (DataCite, mEDRA: fine), or not registered at all (often a publisher that
    // printed a DOI it never registered; PubMed may still list it, so the paper can be identified by its PMID).
    const reg = await doiRegistered(doi);
    if (reg === true) { out.notes = "DOI registered with another agency than Crossref (e.g. DataCite or mEDRA): it resolves; title and year are not checked."; return out; }
    const pmid = r.pmid || await doiToPmid(doi).catch(() => "");
    out.flags.push(reg === false ? "doi_not_registered" : "doi_not_found");
    out.notes = reg === false
      ? `This DOI is not registered anywhere (doi.org does not know it), so the link leads nowhere.${pmid ? ` PubMed lists the paper with this DOI (PMID ${pmid}): most likely the publisher printed a DOI it never registered. The record is fine: identify it by its PMID.` : " Check the DOI for a typo, or find the paper by its title."}`
      : "DOI not found in Crossref, and doi.org did not answer: re-check later.";
    if (pmid && !r.pmid) out.pmid_found = pmid;
    return out;
  }
  out.crossref_title = cleanText(msg.title?.[0]);
  out.crossref_years = crossrefYears(msg);
  out.crossref_year = out.crossref_years[0] || null;
  out.crossref_type = msg.type || "";
  out.resolved_url = msg.resource?.primary?.URL || `https://doi.org/${doi}`;
  out.resolved_via = msg.resource?.primary?.URL ? "crossref_primary" : "doi.org";
  out.title_similarity = titleSimilarity(r.title, out.crossref_title);
  out.title_match = out.title_similarity >= TITLE_MATCH;
  if (r.year && out.crossref_years.length) out.year_match = out.crossref_years.some(y => Math.abs(y - Number(r.year)) <= 1);
  if (out.title_match === false) out.flags.push("title_mismatch");
  if (out.year_match === false) out.flags.push("year_mismatch");
  if (NON_ARTICLE.has(out.crossref_type)) out.flags.push(`non_article_type:${out.crossref_type}`);
  // Meeting abstracts usually sit in a supplement issue; errata announce themselves in the title.
  if (/supplement/i.test(String(msg.issue || "")) || /abstracts|poster/i.test(msg["container-title"]?.[0] || "")) out.flags.push("possible_abstract_or_supplement");
  if (/^(erratum|correction|corrigendum)\b/i.test(out.crossref_title)) out.flags.push("erratum");
  if (!r.pmid) r.pmid = await doiToPmid(doi).catch(() => "");
  out.notes ||= out.flags.length ? "Check the flags before trusting earlier decisions on this record." : "Consistent with the record.";
  return out;
}

function flagSharedLinks(p) {
  const groups = {};
  for (const r of active(p)) if (r.link) (groups[r.link.toLowerCase()] ||= []).push(r.rid);
  for (const ids of Object.values(groups)) if (ids.length > 1) for (const id of ids) {
    const v = p.resolve[id];
    if (v && !v.flags.some(f => f.startsWith("shared_link"))) v.flags.push(`shared_link:${ids.filter(x => x !== id).join(",")}`);
  }
}

function detail(ctx, r) {
  const v = ctx.project.resolve[r.rid];
  if (!v) return;
  const body = h("div", {}, h("dl", { class: "kv" },
    ...[["Record title", r.title], ["Crossref title", v.crossref_title], ["Year (record / Crossref)", `${r.year} / ${v.crossref_years.join(", ")}`], ["Type", v.crossref_type],
      ["Resolved URL", v.resolved_url && h("a", { href: v.resolved_url, target: "_blank" }, v.resolved_url)], ["Record link", r.link], ["Flags", v.flags.join("; ")], ["Notes", v.notes]]
      .filter(([, x]) => x).flatMap(([k, x]) => [h("dt", {}, k), h("dd", {}, x)])),
    v.pmid_found && !r.pmid && row(btn(`Add PMID ${v.pmid_found} to this record`, () => {
      r.pmid = v.pmid_found; ctx.save(); close(); ctx.rerender(); toast(`PMID ${v.pmid_found} added`);
    }, "primary"), h("a", { href: `https://pubmed.ncbi.nlm.nih.gov/${v.pmid_found}/`, target: "_blank", rel: "noopener" }, "open in PubMed")),
    v.suggested_doi && row(btn(`Use suggested DOI ${v.suggested_doi}`, async () => {
      r.doi = v.suggested_doi; ctx.project.resolve[r.rid] = await check(r); ctx.save(); close(); ctx.rerender();
    }, "primary")),
    v.published && h("div", { class: "block" }, h("strong", {}, "Published version: "), `${v.published.title} · ${v.published.journal} ${v.published.year}${v.published.pages ? `:${v.published.pages}` : ""} · `,
      v.published.pmid ? `PMID ${v.published.pmid}` : "", v.published.doi ? ` · doi ${v.published.doi}` : " · no DOI of its own", h("div", { class: "muted small" }, `found via ${v.published.via}`),
      row(btn("Use the published version", async () => {
        usePublishedVersion(r, v.published);
        ctx.project.resolve[r.rid] = { ...v, flags: v.flags.filter(f => !f.startsWith("preprint") && f !== "published_version_found"), notes: r.version_note };
        ctx.save(); close(); ctx.rerender();
        toast("Record now points to the published version; get its full text in step 5");
      }, "primary"))),
    v.title_match === false && help("Title mismatch: the DOI probably belongs to another paper. Correct the DOI in the record (step 3) or exclude the record."),
  );
  const close = modal(`Record ${r.rid}`, body, { wide: true });
}
