// Which paper is this PDF? Downloaded PDFs keep the publisher's file name ("1-s2.0-S153204…-main.pdf"),
// so the match uses the record ID at the start of the name if present, otherwise the DOI or the title on
// the first pages. Saved web pages ("Download" landing pages) are recognised and rejected.

const words = t => new Set(String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length > 2));

export const isPdf = bytes => {
  const u = new Uint8Array(bytes.slice ? bytes.slice(0, 1024) : bytes);
  const head = String.fromCharCode(...u).replace(/^\s+/, "");
  return head.startsWith("%PDF");
};

// head = text of the first pages; records = candidate records (e.g. those without full text).
// The title as a phrase: its first words in order (hyphenation at line ends undone). Words alone are not enough in a
// review where every paper shares its vocabulary: in one review we checked, "MADEx: A System for Detecting Medications, Adverse
// Drug Events, and Their Relations from Clinical Notes" had 70% of its words on the first page of another paper.
const seq = t => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/-\s*\n\s*/g, "").replace(/[^a-z0-9]+/g, " ").trim();

export function matchPdf(fileName, head, records) {
  const low = String(head || "").toLowerCase();
  const hw = words(head), hs = ` ${seq(head)} `;
  const titleScore = r => { const tw = words(r.title); return tw.size ? [...tw].filter(w => hw.has(w)).length / tw.size : 0; };
  // PDF text often splits words ("Approach es", "S upplements", small capitals "B ASED"): also compared without spaces
  const hc = hs.replace(/ /g, "");
  const phrase = r => { const t = seq(r.title).split(" ").slice(0, 8); return t.length >= 3 && (hs.includes(` ${t.join(" ")} `) || (t.join("").length >= 30 && hc.includes(t.join("")))); };
  const hasDoi = r => r.doi && low.includes(r.doi.toLowerCase());
  const byName = String(fileName).match(/^(\d+)[ ._-]/);
  let named = null;
  if (byName) {
    const r = records.find(x => x.rid === byName[1]);
    if (r && (hasDoi(r) || phrase(r))) return { rid: r.rid, why: "file name, checked" };
    named = r;
  }
  // A number that does not check out may come from another list (a co-reviewer's numbering, another project):
  // the PDF is then matched by its content, as one without a number.
  const other = named ? " (its file name points to another record)" : "";
  const byDoi = records.find(hasDoi);
  if (byDoi) return { rid: byDoi.rid, why: `DOI in the PDF${other}` };
  const phrased = records.filter(phrase);
  if (phrased.length === 1) return { rid: phrased[0].rid, why: `title in the PDF${other}` };
  // by title words only when one record clearly fits best
  const [best, next] = records.map(r => ({ r, s: titleScore(r) })).sort((a, b) => b.s - a.s);
  if (best && best.s >= 0.9 && (!next || next.s < best.s - 0.15)) return { rid: best.r.rid, why: `title (${Math.round(best.s * 100)}% of title words)${other}` };
  return { rid: null, why: named ? `named ${named.rid}, but the first pages show neither its DOI nor its title, nor those of another record` : "no paper matched" };
}
