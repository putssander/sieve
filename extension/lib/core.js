// Sieve full-text helper: pure functions shared by the background script, the page inspector and the tests.
// Plain script (no modules): loaded with importScripts (Chrome service worker), as a background script (Firefox),
// injected into article tabs, and required by Node tests.
(function (root) {
  const normDoi = raw => {
    const s = String(raw || "").trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
    const m = s.match(/10\.\d{4,9}\/\S+/);
    return m ? m[0].replace(/[.,;)]+$/, "") : "";
  };

  // Library access link: the address your library gives for opening an article through the library.
  // "{url}" / "{doi}" are filled in; otherwise the article address is appended (e.g. a prefix ending in "login?url=").
  function libraryUrl(prefix, articleUrl, doi = "") {
    const p = String(prefix || "").trim();
    if (!p) return "";
    if (p.includes("{url}")) return p.replace("{url}", encodeURIComponent(articleUrl));
    if (p.includes("{doi}")) return p.replace("{doi}", doi);
    return p + articleUrl;
  }

  // PDF links Unpaywall knows for a DOI (best location first).
  function unpaywallPdfs(json) {
    if (!json) return [];
    const locs = [json.best_oa_location, ...(json.oa_locations || [])].filter(Boolean);
    return [...new Set(locs.map(l => l.url_for_pdf).filter(Boolean))];
  }

  // The same, with what each copy is: version (publishedVersion, acceptedVersion, submittedVersion = preprint) and host.
  function unpaywallLocations(json) {
    if (!json) return [];
    const seen = new Set(), out = [];
    for (const l of [json.best_oa_location, ...(json.oa_locations || [])].filter(Boolean)) {
      if (!l.url_for_pdf || seen.has(l.url_for_pdf)) continue;
      seen.add(l.url_for_pdf);
      out.push({ url: l.url_for_pdf, version: l.version || "", host: l.host_type || "", landing: l.url || "" });
    }
    return out;
  }

  const abs = (href, base) => { try { return new URL(href.replace(/&amp;/g, "&"), base).href; } catch { return ""; } };

  // How PDF-like a link is: its address and its words (text, aria-label, title). 3 or more counts.
  function scoreLink(href, text) {
    const t = String(text || "").replace(/\s+/g, " ").trim().toLowerCase();
    let score = 0;
    if (/\.pdf($|[?#])/i.test(href)) score += 3;
    if (/\/pdf(\/|$|\?)|\/epdf\/|\/pdfft|\/pdfdirect\/|download.*pdf|pdf.*download|[?&](type|format)=pdf/i.test(href)) score += 2;
    else if (/pdf/i.test(href)) score += 1;
    if (/^(download )?(full[- ]text )?pdf\b|view pdf|download pdf|get pdf|open pdf|pdf \(|full text pdf|article pdf|pdf download/.test(t)) score += 2;
    else if (/\bpdf\b/.test(t)) score += 1;
    if (/supplement|appendix|figure|table s\d|esm|mmc\d|citation|\bris\b|bibtex|endnote|author guidelines|instructions for authors|reprints/i.test(href + " " + t)) score -= 3;
    if (/^(javascript:|mailto:)/i.test(href)) score = 0;
    return score;
  }

  // The PDF link on an article page: the citation_pdf_url tag that publishers add for indexers (and Zotero), else a
  // <link type="application/pdf">, else an embedded PDF viewer, else the most PDF-like link or button on the page,
  // else a "Download PDF" form. Works on HTML text (tests); in a tab, `links` holds the live page's links and buttons
  // ({ href, text }), which also sees links that scripts added and buttons with an icon.
  function findPdfLink(html, base, links = null) {
    const s = String(html || "");
    const meta = s.match(/<meta[^>]+name=["']citation_pdf_url["'][^>]*>/i) || s.match(/<meta[^>]+content=["'][^"']+["'][^>]+name=["']citation_pdf_url["'][^>]*>/i);
    if (meta) { const c = meta[0].match(/content=["']([^"']+)["']/i); if (c) return { url: abs(c[1], base), how: "citation_pdf_url" }; }
    const link = s.match(/<link[^>]+type=["']application\/pdf["'][^>]*>/i);
    if (link) { const c = link[0].match(/href=["']([^"']+)["']/i); if (c) return { url: abs(c[1], base), how: "link application/pdf" }; }
    const embed = s.match(/<(?:embed|iframe|object)\b[^>]*(?:type=["']application\/pdf["'][^>]*(?:src|data)=["']([^"']+)["']|(?:src|data)=["']([^"']+\.pdf(?:[?#][^"']*)?)["'])[^>]*>/i);
    if (embed && (embed[1] || embed[2])) return { url: abs(embed[1] || embed[2], base), how: "PDF shown in the page" };
    const cands = links || [...s.matchAll(/<a\b([^>]*)href=["']([^"'#]+)["']([^>]*)>([\s\S]{0,4000}?)<\/a>/gi)].map(m => {
      const attrs = m[1] + " " + m[3], extra = [...attrs.matchAll(/(?:aria-label|title)=["']([^"']*)["']/gi)].map(x => x[1]).join(" ");
      return { href: m[2], text: `${m[4].replace(/<[^>]+>/g, " ")} ${extra}` };
    });
    let best = null;
    for (const c of cands) {
      if (!c.href || c.href.startsWith("#")) continue;
      const score = scoreLink(c.href, c.text);
      if (score >= 3 && (!best || score > best.score)) best = { url: abs(c.href, base), how: "link on the page", score };
    }
    if (best) return { url: best.url, how: best.how };
    const form = findPdfForm(s, base);
    if (form) return form;
    // a PDF reader page (Atypon journals: /doi/epdf/, /doi/reader/; also /doi/full/ and /doi/abs/) → /doi/pdf/<DOI>
    const at = String(base || "").match(/^(https?:\/\/[^/]+)\/doi\/(?:epdf|reader|full|abs|epub|book)\/(10\.\d{4,9}\/[^?#]+)/i);
    if (at) return { url: `${at[1]}/doi/pdf/${at[2]}`, how: "the journal's PDF address for this DOI" };
    // a frame that shows a PDF (viewers that wrap the file in a page)
    const frame = s.match(/<(?:iframe|embed|object)\b[^>]*(?:src|data)=["']([^"']*pdf[^"']*)["']/i);
    if (frame && !/^(about:|javascript:)/i.test(frame[1])) return { url: abs(frame[1], base), how: "PDF frame in the page" };
    // the page's own address looks like a PDF (Ovid: /pdf/<DOI>): try it as one
    if (/\/pdfs?(\/|$)|\/pdf[a-z]*\//i.test(new URL(base || "about:blank", "https://x").pathname)) return { url: String(base), how: "the page's own address" };
    return null;
  }

  // A "Download PDF" button that posts a form (IOS Press and others give no PDF link or tag): the form's address and
  // its hidden fields, so the PDF can be asked for exactly as the person's click on that button would.
  function findPdfForm(html, base) {
    for (const m of String(html || "").matchAll(/<form\b([^>]*)>([\s\S]{0,3000}?)<\/form>/gi)) {
      const attrs = m[1], inner = m[2];
      const action = (attrs.match(/action=["']([^"']*)["']/i) || [])[1] || "";
      const method = ((attrs.match(/method=["']([^"']+)["']/i) || [])[1] || "get").toLowerCase();
      const label = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
        + " " + [...inner.matchAll(/value=["']([^"']*)["']/gi)].map(v => v[1].toLowerCase()).join(" ");
      const pdfAction = /download.*pdf|pdf.*download|\/pdf(\/|$|\?)/i.test(action);
      const pdfButton = /\b(download|get|view) (the )?(full[- ]text )?pdf\b|^pdf$/.test(label.trim()) || /\bdownload pdf\b/.test(label);
      if (!pdfAction && !pdfButton) continue;
      if (/supplement|appendix|citation|ris\b|bibtex/i.test(action + " " + label)) continue;
      const fields = {};
      for (const inp of inner.matchAll(/<input\b[^>]*>/gi)) {
        const tag = inp[0];
        if (!/type=["']hidden["']/i.test(tag)) continue;
        const name = (tag.match(/name=["']([^"']+)["']/i) || [])[1];
        if (name) fields[name] = ((tag.match(/value=["']([^"']*)["']/i) || [])[1] || "").replace(/&amp;/g, "&");
      }
      const url = abs(action || base, base);
      if (!url) continue;
      if (method !== "post") { const u = new URL(url); for (const [k, v] of Object.entries(fields)) u.searchParams.set(k, v); return { url: u.href, how: "download form on the page" }; }
      return { url, how: "download form on the page", post: fields };
    }
    return null;
  }

  // Fetch options for a found PDF link: a POST with the form's fields when the PDF sits behind a form button.
  const pdfRequest = (pdf, credentials = "include") => pdf && pdf.post
    ? { method: "POST", credentials, body: new URLSearchParams(pdf.post).toString(), headers: { "Content-Type": "application/x-www-form-urlencoded" } }
    : { credentials };

  // A page that wants the person: a login form, a "confirm you are human" check, or an access-denied page.
  // text: the words the page shows (in a tab). Normal article pages often carry Cloudflare's script or a sign-in box in
  // the header; with the visible text those count only on a page that is mostly the check or the login itself.
  function needsPerson(html, title = "", text = null) {
    const h = String(html || "").slice(0, 60000).toLowerCase(), ti = String(title || "").toLowerCase();
    if (text === null) {
      const t = `${ti} ${h}`;
      if (/just a moment|checking your browser|verify you are human|are you a robot|captcha|cf-challenge|challenge-platform|access denied|unusual traffic/.test(t)) return "check";
      if (/<input[^>]+type=["']password["']/.test(t) || /single sign-on|sign in to continue|log in to continue|institutional login|shibboleth/.test(t)) return "login";
      return "";
    }
    const v = String(text).replace(/\s+/g, " ").trim().toLowerCase(), short = v.length < 1500;
    if (/just a moment|attention required|security check|are you a robot/.test(ti)) return "check";
    if (short && /checking your browser|verify you are human|are you a robot|captcha|unusual traffic|access denied|confirm you are human/.test(v)) return "check";
    if (short && /cf-challenge|challenge-platform|g-recaptcha|h-captcha|turnstile/.test(h)) return "check";
    if (/sign in|log ?in|login|single sign-on|shibboleth|openathens/.test(ti) && /<input[^>]+type=["']password["']/.test(h)) return "login";
    if (short && (/<input[^>]+type=["']password["']/.test(h) || /single sign-on|sign in to continue|log in to continue|institutional login|shibboleth/.test(v))) return "login";
    return "";
  }

  // The DOI an article page declares for indexers (citation_doi, DC.identifier, prism.doi), else "".
  function findDoi(html) {
    const s = String(html || "").slice(0, 200000);
    for (const m of s.matchAll(/<meta\b[^>]*>/gi)) {
      const tag = m[0], name = (tag.match(/(?:name|property)=["']([^"']+)["']/i) || [])[1] || "";
      if (!/^(citation_doi|dc\.identifier|prism\.doi|bepress_citation_doi|og:doi)$/i.test(name)) continue;
      const d = normDoi((tag.match(/content=["']([^"']+)["']/i) || [])[1] || "");
      if (d) return d;
    }
    return "";
  }

  // Is a DOI found on a page or in its address the DOI wanted? Ovid and others put words after it ("<doi>~title-words").
  const sameDoi = (found, want) => !!found && !!want && (found === want || (found.startsWith(want) && /^[/~?#&;]/.test(found.slice(want.length))));
  const doiFromUrl = u => { try { return normDoi((decodeURIComponent(u).match(/10\.\d{4,9}\/[^?#\s]+/) || [""])[0]); } catch { return ""; } };

  const isPdfBytes = bytes => bytes && bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;   // %PDF

  function toBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  const fileName = (doi, title) => `${(doi ? doi.replace(/[^a-z0-9.]+/gi, "_") : String(title || "paper").slice(0, 60).replace(/[^a-z0-9]+/gi, "_")) || "paper"}.pdf`;

  const DEFAULTS = { email: "", prefix: "", openAccess: true, library: true, publisher: true, delay: 8, folder: "sieve-pdfs" };

  const api = { normDoi, sameDoi, doiFromUrl, libraryUrl, unpaywallPdfs, unpaywallLocations, findPdfLink, findPdfForm, pdfRequest, scoreLink, findDoi, needsPerson, isPdfBytes, toBase64, fileName, DEFAULTS };
  root.SieveCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
