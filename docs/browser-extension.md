# Sieve full texts: browser extension (Chrome, Edge, Firefox)

Collects the PDFs of the papers in your review, one paper at a time, in your own browser:

1. **Open-access copy**: Unpaywall knows a legal free copy for many papers.
2. **Through your library**: the article opened via your library's access link (optional; see Settings).
3. **The publisher's page** in this browser: on campus, with the VPN, or when you are logged in, your own access
   applies.

**Before you start: be on the university network, or connect to the university VPN** (or set your library access
link, see Settings). Publishers recognise your university's subscriptions by the network you are on; at home without
the VPN you mostly get open-access papers only. **Check my access to subscription papers** (step 5 and the guided
Full texts page) opens a subscription article in a background tab and tells you whether its PDF comes from where you
are now.

The extension finds the PDF link that publishers put on article pages for indexers and reference managers
(`citation_pdf_url`), else a `<link type="application/pdf">`, an embedded PDF viewer, the most PDF-like link or
button on the live page (also icon buttons whose words are only in `aria-label` or `title`, and links a script adds
later: it looks twice), or a **Download PDF** button that posts a form (IOS Press); that one is asked for exactly as
your click would. When it still sees no PDF and you are at the screen (Get, or the guided page), it brings the tab to
the front and asks you to click the site's own PDF or Download button: the PDF that opens or downloads is taken. If a page asks you to log in or to confirm you are human, the extension shows you that tab
and waits until you have done it: as soon as the tab shows the article (or the PDF), it goes on by itself (**Continue**
does the same; after 5 minutes it gives up on that paper). It does not try to get around these checks. It pauses
between papers (8 seconds by default), and only works on the papers you give it.

Why not Zotero's "Find Full Text" (called "Find Available PDF" before Zotero 7)? Several publishers (e.g. Oxford University Press, Wiley) answer programs that
are not a browser with a "Just a moment…" check before any library access is looked at, and others (Elsevier,
Springer) only reach the PDF through JavaScript. The extension works inside your browser, where those pages behave
normally.

## Install

Step-by-step with download buttons: **https://sanderputs.com/sieve/#/extension**. Each change to `extension/` is
built into a GitHub release (`.github/workflows/extension.yml`); these links always give the latest version:

* Chrome / Edge: [sieve-fulltexts-chrome.zip](https://github.com/putssander/sieve/releases/latest/download/sieve-fulltexts-chrome.zip)
* Firefox: [sieve-fulltexts-firefox.zip](https://github.com/putssander/sieve/releases/latest/download/sieve-fulltexts-firefox.zip)

**Chrome / Edge**
1. Download the zip and unzip it. Keep the folder: the browser loads the extension from there.
2. Open `chrome://extensions` (or `edge://extensions`) and switch on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json`). From a clone of this
   repository you can choose the `extension` folder instead.
4. To update: unzip the new version over the old folder and click reload ↻ on "Sieve full texts".

**Firefox** (128 or later)
* Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose the downloaded zip (or
  `extension/manifest.json` in a clone). It stays until Firefox restarts.
* Permanently: the add-on has to be signed by Mozilla. Upload the Firefox zip to addons.mozilla.org (it can be
  unlisted, i.e. not public in the store).

Building the zips yourself: `node tools/build-extension.mjs` writes `dist/sieve-fulltexts-<version>-chrome.zip` and
`-firefox.zip` (also what you would upload to the Chrome Web Store).

After installing, the settings page opens.

## Settings

| Setting | What it does |
|---|---|
| **Open-access copy** + e-mail | Unpaywall asks for an e-mail address with each lookup; it is only sent to Unpaywall. When the extension is used from Sieve, Sieve's e-mail (Models & keys) is used if this is empty. |
| **Through your library** + library access link | The link your library uses to open an article through the library: the part before the article's address, as on the library website (often ending in `login?url=`). `{url}` or `{doi}` can mark where the article address or DOI goes. Leave it empty on campus or with the VPN. **Test with an article** opens one article this way. |
| **The publisher's page** | Opens the article itself (doi.org) in a tab of this browser. |
| Pause between papers | At least 5 seconds. |
| Folder in Downloads | Where the toolbar button saves PDFs (default `sieve-pdfs`). |
| Access to article pages | Needed to find the PDF link on the pages the extension opens. Chrome grants it at install; in Firefox click **Allow** if asked. |

## Use

**From Sieve (step 5, Full text).** With the extension installed, step 5 shows **Get the rest with the Sieve
browser extension**.
* Each PDF comes back to Sieve, is read, and is checked against the record (DOI or title on the first pages)
  before it is stored.
* Nothing is saved to disk.
* A window shows which paper is being fetched, with **Continue** and **Stop** buttons.
* **Missing full texts** lists the papers that are still missing, most likely included first (title/abstract Include, then Unclear), with a choice to show only those. With the extension, each has a **Get** button: the
  extension opens the paper in a tab in front, you log in or pass the check there, and as soon as the article is
  shown it takes the PDF, and Sieve keeps it for that paper (it waits up to 15 minutes).

**The toolbar badge** says what the extension does now: `3/12` (blue) while it works on paper 3 of 12 (hover for
the step and the site), `you` (amber) only while a page waits for you (a login, a check, or a PDF button to click), `✓`
(green) for a few seconds after PDFs came in. On the guided Full texts page the row of the paper it works on is
highlighted and shows the same step.

**In auto mode (quick scan).** For a narrow question with a few papers, auto mode runs every step unattended. After
the open-access copies, it asks the extension for the papers that are left. When a page needs a login or a check,
the auto-mode panel shows a notice: do the login or check in the tab that opens; the extension goes on by itself once
the article is shown. The
manuscript draft stays marked as unverified until a person has done the checks.

**On its own (toolbar button).** Use this when you work in EndNote, Zotero, ASReview or Rayyan.
1. Click the Sieve icon and paste DOIs, one per line.
2. Click **Get the PDFs**.
3. The PDFs are saved in your Downloads folder, in `sieve-pdfs`, named by DOI.
4. Import that folder in EndNote or Zotero, or use Sieve's **Add a folder…**.

## What it sends where

* **Unpaywall:** the DOI and your e-mail address.
* **The library and the publisher:** the pages that open in your browser, as when you click a link yourself.
* **Your Sieve page or your Downloads folder:** the PDF.
* Nothing else is collected or sent.

The extension talks only to Sieve pages (sanderputs.com/sieve and Sieve running on this computer).

## Fair use

Library licences allow you to download articles for your own research, and forbid systematic or bulk downloading.
That is why the extension:
* starts only when you ask;
* works only on the papers of your review;
* fetches one at a time with a pause;
* stops for logins and checks.

Keep the PDFs to yourself: Sieve never puts full texts in project exports by default.

## Tests

* `node tests/extension-e2e.mjs`: Chrome, loaded through the DevTools pipe. pdf.js is passed through Node, so
  the test works when Chrome itself has no internet.
* `node tests/extension-firefox-e2e.mjs`: Firefox, as a temporary add-on via WebDriver BiDi.

Both use a stand-in publisher on this computer with:
* an article page with `citation_pdf_url`;
* a PDF that needs a library-proxy cookie;
* a "Just a moment" check;
* a library proxy.

They cover the Sieve page bridge, the library link, waiting for the person, the toolbar list saving to Downloads,
step 5 of a project, and auto mode collecting a paper through the library link (Chrome). Unit tests: `tests/extension.test.mjs`.
