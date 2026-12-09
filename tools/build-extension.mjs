#!/usr/bin/env node
// Packs the browser extension (extension/) for Chrome/Edge and Firefox: dist/sieve-fulltexts-<version>-chrome.zip and
// -firefox.zip. Chrome: load the folder unpacked, or upload the zip to the Chrome Web Store. Firefox: upload the zip
// to addons.mozilla.org for signing (listed or unlisted); unsigned it installs only as a temporary add-on.
import { readFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
const root = new URL("..", import.meta.url).pathname;
const { version } = JSON.parse(readFileSync(`${root}extension/manifest.json`, "utf8"));
mkdirSync(`${root}dist`, { recursive: true });
const files = ["manifest.json", "background.js", "content-sieve.js", "popup.html", "popup.js", "options.html", "options.js", "ui.css", "lib/core.js", "icons"];
for (const target of ["chrome", "firefox"]) {
  const out = `${root}dist/sieve-fulltexts-${version}-${target}.zip`;
  if (existsSync(out)) rmSync(out);
  execFileSync("zip", ["-qr", out, ...files], { cwd: `${root}extension` });
  console.log(out);
}
