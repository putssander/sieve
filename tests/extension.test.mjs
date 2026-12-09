// The Sieve full-texts browser extension (extension/): link finding, library links, Unpaywall answers, pages that
// need the person, and a manifest that Chrome and Firefox both accept.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const C = createRequire(import.meta.url)("../extension/lib/core.js");

test("the PDF link on an article page (citation_pdf_url, link tag, PDF links)", () => {
  const base = "https://academic.oup.com/jamia/article/26/7/646/5426087";
  assert.deepEqual(C.findPdfLink('<head><meta name="citation_pdf_url" content="/jamia/article-pdf/26/7/646/ocz018.pdf"></head>', base),
    { url: "https://academic.oup.com/jamia/article-pdf/26/7/646/ocz018.pdf", how: "citation_pdf_url" });
  assert.equal(C.findPdfLink('<meta content="https://x.org/a.pdf" name="citation_pdf_url">', base).url, "https://x.org/a.pdf");
  assert.equal(C.findPdfLink('<link rel="alternate" type="application/pdf" href="/doi/pdf/10.1002/cpt.70100">', "https://ascpt.onlinelibrary.wiley.com/doi/10.1002/cpt.70100").url,
    "https://ascpt.onlinelibrary.wiley.com/doi/pdf/10.1002/cpt.70100");
  const page = '<a href="/content/pdf/10.1007/s40264-018-0764-x.pdf">Download PDF</a> <a href="/esm/MediaObjects/supp1.pdf">Supplementary file 1</a>';
  assert.equal(C.findPdfLink(page, "https://link.springer.com/article/x").url, "https://link.springer.com/content/pdf/10.1007/s40264-018-0764-x.pdf");
  assert.equal(C.findPdfLink('<a href="/about">About</a>', base), null);
});

test("a Download PDF button that posts a form (IOS Press: no PDF link or tag)", () => {
  const base = "https://ebooks.iospress.nl/doi/10.3233/SHTI250501";
  const page = `<form action="/Search" method="post"><input type="text" name="q"><button>Search</button></form>
    <form action="/Download/Pdf" id="downloadform73101" method="post">        <input type="hidden" name="id" value="73101" />
    <div id='downloadlink73101' class="button getpdf">Download PDF</div></form>`;
  assert.deepEqual(C.findPdfLink(page, base), { url: "https://ebooks.iospress.nl/Download/Pdf", how: "download form on the page", post: { id: "73101" } });
  const req = C.pdfRequest(C.findPdfLink(page, base));
  assert.equal(req.method, "POST"); assert.equal(req.body, "id=73101"); assert.equal(req.credentials, "include");
  assert.deepEqual(C.pdfRequest({ url: "https://x.org/a.pdf" }, "omit"), { credentials: "omit" });
  // a GET form becomes a plain link; a search form or a citation export is not a PDF
  assert.equal(C.findPdfLink('<form action="/pdf/get" method="get"><input type="hidden" name="doi" value="10.1/x"><button>Get PDF</button></form>', base).url, "https://ebooks.iospress.nl/pdf/get?doi=10.1%2Fx");
  assert.equal(C.findPdfLink('<form action="/Search" method="post"><button>Search</button></form><form action="/export/ris" method="post"><button>Download citation</button></form>', base), null);
  // a real PDF link still wins over a form
  assert.equal(C.findPdfLink('<meta name="citation_pdf_url" content="/a.pdf">' + page, base).how, "citation_pdf_url");
});

test("reader pages, PDF-like addresses, DOIs with words after them, and pages that only look like a check", () => {
  assert.equal(C.findPdfLink("<html><body>reader</body></html>", "https://journals.physiology.org/doi/epdf/10.1152/ajpheart.00374.2025").url,
    "https://journals.physiology.org/doi/pdf/10.1152/ajpheart.00374.2025");
  const ovid = "https://www.ovid.com/jnls/smj/pdf/10.4103/singaporemedj.smj-2024-173~advances-reception-and-potential-of-chatgpt-as-a-tool-for";
  assert.equal(C.findPdfLink("<html><body>viewer</body></html>", ovid).how, "the page's own address");
  assert.equal(C.findPdfLink("<html><body>no</body></html>", "https://x.org/article/1"), null);
  assert.ok(C.sameDoi(C.doiFromUrl(ovid), "10.4103/singaporemedj.smj-2024-173"));
  assert.ok(C.sameDoi("10.1/abc/v2", "10.1/abc"));
  assert.ok(!C.sameDoi("10.1/abcd", "10.1/abc"));
  // an article page with Cloudflare's script and a sign-in box in the header is not a check or a login
  const article = `<head><title>Effects of X on Y | Journal</title><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></head><body><form><input type="password"></form><h1>Effects</h1></body>`;
  assert.equal(C.needsPerson(article, "Effects of X on Y | Journal", "Effects of X on Y. Abstract ".repeat(100)), "");
  assert.equal(C.needsPerson(article, "Just a moment...", "Checking your browser"), "check");
  assert.equal(C.needsPerson('<input type="password">', "Sign in | OpenAthens", "Sign in with your institution"), "login");
});

test("Unpaywall copies with their version (a preprint is marked as one)", () => {
  const json = { best_oa_location: { url_for_pdf: "https://www.medrxiv.org/content/x.full.pdf", version: "submittedVersion", host_type: "repository", url: "https://www.medrxiv.org/content/x" },
    oa_locations: [{ url_for_pdf: "https://www.medrxiv.org/content/x.full.pdf", version: "submittedVersion" }, { url_for_pdf: "https://europepmc.org/a.pdf", version: "acceptedVersion", host_type: "repository" }, { url_for_pdf: null }] };
  assert.deepEqual(C.unpaywallLocations(json).map(l => [l.url, l.version]), [["https://www.medrxiv.org/content/x.full.pdf", "submittedVersion"], ["https://europepmc.org/a.pdf", "acceptedVersion"]]);
  assert.deepEqual(C.unpaywallLocations(null), []);
});

test("library access link: prefix, {url} and {doi}", () => {
  const art = "https://doi.org/10.1093/jamia/ocz018";
  assert.equal(C.libraryUrl("https://proxy.example.edu/login?url=", art), "https://proxy.example.edu/login?url=https://doi.org/10.1093/jamia/ocz018");
  assert.equal(C.libraryUrl("https://resolver.example.edu/?id={url}", art), "https://resolver.example.edu/?id=https%3A%2F%2Fdoi.org%2F10.1093%2Fjamia%2Focz018");
  assert.equal(C.libraryUrl("https://library.example.edu/doi/{doi}", art, "10.1093/jamia/ocz018"), "https://library.example.edu/doi/10.1093/jamia/ocz018");
  assert.equal(C.libraryUrl("", art), "");
});

test("Unpaywall answers, DOIs, pages that need the person, PDF bytes", () => {
  assert.deepEqual(C.unpaywallPdfs({ best_oa_location: { url_for_pdf: "https://a/x.pdf" }, oa_locations: [{ url_for_pdf: "https://a/x.pdf" }, { url_for_pdf: null }, { url_for_pdf: "https://b/y.pdf" }] }), ["https://a/x.pdf", "https://b/y.pdf"]);
  assert.deepEqual(C.unpaywallPdfs({ best_oa_location: null, oa_locations: [] }), []);
  assert.equal(C.normDoi("https://doi.org/10.1093/JAMIA/ocz018."), "10.1093/jamia/ocz018");
  assert.equal(C.needsPerson("<title>Just a moment...</title>", "Just a moment..."), "check");
  assert.equal(C.needsPerson('<form><input type="password" name="pw"></form>'), "login");
  assert.equal(C.needsPerson("<h1>Article</h1>"), "");
  assert.equal(C.isPdfBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])), true);
  assert.equal(C.isPdfBytes(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c])), false);
  assert.equal(C.fileName("10.1093/jamia/ocz018"), "10.1093_jamia_ocz018.pdf");
});

test("manifest works in Chrome and Firefox (MV3, both background keys, Gecko id, Sieve pages only)", () => {
  const m = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url)));
  assert.equal(m.manifest_version, 3);
  assert.ok(m.background.service_worker && m.background.scripts.includes("background.js"));
  assert.ok(m.browser_specific_settings.gecko.id);
  assert.deepEqual(m.content_scripts[0].js, ["content-sieve.js"]);
  assert.ok(m.content_scripts[0].matches.every(u => /sanderputs\.com\/sieve|localhost|127\.0\.0\.1/.test(u)));
  for (const f of ["background.js", "content-sieve.js", "popup.html", "popup.js", "options.html", "options.js", "lib/core.js", "icons/icon-128.png"]) readFileSync(new URL(`../extension/${f}`, import.meta.url));
});
