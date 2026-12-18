// Install page for the Sieve browser extension (extension/): download links to the latest GitHub release (built by
// .github/workflows/extension.yml from extension/), the steps for Chrome/Edge and Firefox, and how to update.
// Task first; what the extension does and does not do folds out at the bottom.
import { h, copy, toast } from "../util.js";
import { card, help, badge } from "../ui.js";
import { extensionVersion, extensionName, extensionOutdated, extensionUpdate, onExtensionHello, EXTENSION_NEEDS } from "../extension.js";
import { getVersion } from "../version.js";

const REPO = "https://github.com/putssander/sieve";
export const EXTENSION_DOWNLOAD = {
  chrome: `${REPO}/releases/latest/download/sieve-fulltexts-chrome.zip`,
  firefox: `${REPO}/releases/latest/download/sieve-fulltexts-firefox.zip`,
  releases: `${REPO}/releases?q=extension`,
  doc: `${REPO}/blob/main/docs/browser-extension.md`,
  source: `${REPO}/tree/main/extension`,
};

// chrome:// and about: addresses cannot be opened from a web page: the person copies them into the address bar.
const addr = text => h("span", { class: "ext-addr" }, h("code", {}, text),
  h("button", { class: "btn sm", onclick: async () => { await copy(text); toast("Copied: paste it in the address bar"); } }, "Copy"));
const steps = (...items) => h("ol", { class: "ext-steps" }, items.map(i => h("li", {}, ...[].concat(i))));
const download = (href, label) => h("a", { class: "btn primary", href, download: "" }, label);
// "0.3.0 (2026-12-08 16:30)" → "0.3.0, 8 Dec 2026"
const prettyName = n => { const m = String(n || "").match(/^(\S+)\s*\((\d{4}-\d{2}-\d{2})/); if (!m) return n || ""; const d = new Date(m[2]); return isNaN(d) ? m[1] : `${m[1]}, ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`; };

let offHello;
export async function render(m) {
  const site = await getVersion(), latest = site.extension || "", latestName = prettyName(site.extension_name || latest);
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Full texts through your own access"), h("h1", {}, "Sieve browser extension")));
  m.append(h("p", { class: "lead" }, "Collects the PDFs of the papers in your review in your own browser: open-access copies first, then through your library or the publisher's page, one paper at a time. You do any login yourself."));

  // Latest version (what the buttons download) next to the one in this browser
  const status = h("div", { class: "ext-status" });
  const showStatus = () => {
    const v = extensionVersion();
    const mine = !v ? badge("Not installed in this browser", "warn")
      : extensionOutdated() ? h("span", {}, badge(`Installed: ${prettyName(extensionName())}, out of date`, "err"), ` Sieve needs ${EXTENSION_NEEDS} or later: download the latest and follow “Update” below.`)
        : extensionUpdate(latest) ? h("span", {}, badge(`Installed: ${prettyName(extensionName())}`, "warn"), ` A newer version (${latest}) is available: download it and follow “Update” below.`)
          : h("span", {}, badge(`Installed: ${prettyName(extensionName())}, up to date`, "ok"), " ", h("a", { href: "#/tools/fulltexts" }, "Get full texts →"));
    status.replaceChildren(
      h("div", { class: "ext-version-row" }, h("span", { class: "k" }, "Latest version"), latest ? h("strong", {}, latestName) : h("span", { class: "muted" }, "see the downloads below"),
        " · ", h("a", { href: EXTENSION_DOWNLOAD.releases, target: "_blank", rel: "noopener" }, "all versions")),
      h("div", { class: "ext-version-row" }, h("span", { class: "k" }, "In this browser"), mine));
  };
  showStatus(); offHello?.(); offHello = onExtensionHello(showStatus);
  m.append(status);

  m.append(card("Chrome or Edge",
    h("p", {}, download(EXTENSION_DOWNLOAD.chrome, `Download${latest ? ` ${latest}` : ""} for Chrome / Edge (.zip)`)),
    steps(
      "Unzip the download (double-click it). Keep the folder somewhere you will not delete it: the browser loads the extension from there.",
      ["Open ", addr("chrome://extensions"), " (Edge: ", addr("edge://extensions"), ")."],
      "Switch on Developer mode (top right; Edge: on the left).",
      "Click Load unpacked and choose the unzipped folder (the one with manifest.json in it).",
      "Reload this page: “In this browser” above shows the version you installed."),
    help("The settings page opens after installing. Fill in your e-mail for open-access lookups, and your library access link if you work off campus without the VPN.")));

  m.append(card("Firefox (128 or later)",
    h("p", {}, download(EXTENSION_DOWNLOAD.firefox, `Download${latest ? ` ${latest}` : ""} for Firefox (.zip)`)),
    steps(
      ["Open ", addr("about:debugging#/runtime/this-firefox"), "."],
      "Click Load Temporary Add-on… and choose the downloaded zip (no need to unzip).",
      "Reload this page."),
    help("Firefox keeps it until it restarts: the extension is not signed by Mozilla yet. After a restart, load it again.")));

  m.append(card("Update to a new version",
    steps(
      "Download the zip again (the buttons above always give the latest version). To see which version you have: the line “In this browser” at the top of this page, or “Browser extension” at the bottom of the sidebar.",
      "Chrome / Edge: unzip it over the old folder (replace the files), then click reload ↻ on “Sieve full texts” in chrome://extensions. Firefox: load the new zip as above.",
      "Reload the Sieve page.")));

  m.append(h("details", { class: "ext-more" }, h("summary", {}, "What it does, and what it does not"),
    h("ul", {},
      h("li", {}, "It works only on the papers you give it (from step 5 or the Full texts tool), one at a time, with a pause between papers."),
      h("li", {}, "Order: Unpaywall's legal open-access copy, then your library access link (if set), then the publisher's page in this browser, where your own access applies."),
      h("li", {}, "When a page asks you to log in or to confirm you are human, it shows you the tab and waits. It never tries to get around such checks."),
      h("li", {}, "The PDFs come back to the Sieve page in this browser (or go to Downloads/sieve-pdfs from the toolbar button). Nothing is sent anywhere else; only the DOI goes to Unpaywall, with your e-mail."),
      h("li", {}, "Permissions: access to article pages to find the PDF link, downloads, and tabs to open each paper.")),
    h("p", { class: "small" }, "More: ", h("a", { href: EXTENSION_DOWNLOAD.doc, target: "_blank", rel: "noopener" }, "full instructions and settings"), " · ",
      h("a", { href: EXTENSION_DOWNLOAD.releases, target: "_blank", rel: "noopener" }, "all versions"), " · ",
      h("a", { href: EXTENSION_DOWNLOAD.source, target: "_blank", rel: "noopener" }, "source code"))));
}
