// Install page for the Sieve browser extension (extension/): download links to the latest GitHub release (built by
// .github/workflows/extension.yml from extension/), the steps for Chrome/Edge and Firefox, and how to update.
// Task first; what the extension does and does not do folds out at the bottom.
import { h, copy, toast } from "../util.js";
import { card, help, badge } from "../ui.js";
import { extensionVersion, extensionName, extensionOutdated, onExtensionHello, EXTENSION_NEEDS } from "../extension.js";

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

let offHello;
export function render(m) {
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Full texts through your own access"), h("h1", {}, "Sieve browser extension")));
  m.append(h("p", { class: "lead" }, "Collects the PDFs of the papers in your review in your own browser: open-access copies first, then through your library or the publisher's page, one paper at a time. You do any login yourself."));

  const status = h("p", { class: "ext-status" });
  const showStatus = () => {
    const v = extensionVersion();
    status.replaceChildren(!v ? badge("Not installed in this browser", "warn")
      : extensionOutdated() ? h("span", {}, badge(`${extensionName()}: out of date`, "warn"), ` Sieve needs ${EXTENSION_NEEDS} or later: see “Update” below.`)
        : h("span", {}, badge(`Installed: ${extensionName()}`, "ok"), " ", h("a", { href: "#/tools/fulltexts" }, "Get full texts →")));
  };
  showStatus(); offHello?.(); offHello = onExtensionHello(showStatus);
  m.append(status);

  m.append(card("Chrome or Edge",
    h("p", {}, download(EXTENSION_DOWNLOAD.chrome, "Download for Chrome / Edge (.zip)")),
    steps(
      "Unzip the download (double-click it). Keep the folder somewhere you will not delete it: the browser loads the extension from there.",
      ["Open ", addr("chrome://extensions"), " (Edge: ", addr("edge://extensions"), ")."],
      "Switch on Developer mode (top right; Edge: on the left).",
      "Click Load unpacked and choose the unzipped folder (the one with manifest.json in it).",
      "Reload this page: the sidebar shows the extension's version under “Browser extension”."),
    help("The settings page opens after installing. Fill in your e-mail for open-access lookups, and your library access link if you work off campus without the VPN.")));

  m.append(card("Firefox (128 or later)",
    h("p", {}, download(EXTENSION_DOWNLOAD.firefox, "Download for Firefox (.zip)")),
    steps(
      ["Open ", addr("about:debugging#/runtime/this-firefox"), "."],
      "Click Load Temporary Add-on… and choose the downloaded zip (no need to unzip).",
      "Reload this page."),
    help("Firefox keeps it until it restarts: the extension is not signed by Mozilla yet. After a restart, load it again.")));

  m.append(card("Update to a new version",
    steps(
      "Download the zip again (the buttons above always give the latest version).",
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
