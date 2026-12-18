// The Sieve full-texts browser extension (extension/, Chrome and Firefox), seen from a Sieve page: is it installed,
// and ask it for one paper at a time. The extension tries an open-access copy, then the person's library access and
// the publisher page in this browser; the PDF comes back to this page.
let seq = 0;
const waiting = new Map(), listeners = new Set();
window.addEventListener("message", e => {
  if (e.source !== window || !e.data || e.data.sieveExt !== true) return;
  if (e.data.type === "answer" && waiting.has(e.data.id)) { waiting.get(e.data.id)(e.data.res); waiting.delete(e.data.id); }
  if (e.data.type === "progress") listeners.forEach(f => f(e.data.state));
  if (e.data.type === "watch") watchers.forEach(f => f(e.data.data));
  if (e.data.type === "hello") hellos.forEach(f => f(e.data.version));
});
const watchers = new Set(), hellos = new Set();
const send = (type, extra = {}) => new Promise(resolve => { const id = ++seq; waiting.set(id, resolve); window.postMessage({ sievePage: true, id, type, ...extra }, location.origin); });

export const extensionVersion = () => document.documentElement.dataset.sieveExtension || "";
export const onExtensionProgress = f => { listeners.add(f); return () => listeners.delete(f); };
export const extensionStatus = () => send("status");
export const extensionStop = () => send("stop");
export const extensionContinue = () => send("continue");
// job: { doi, url, title, email } → { ok, base64, source, url } | { ok: false, error, tried, permission }
export const extensionPaper = (job, { total, last } = {}) => send("paper", { job, total, last });

export function base64ToBuffer(b64) {
  const bin = atob(b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
export const extensionSkip = () => send("skip");     // stop waiting for the person on this paper: it is reported as skipped
export const extensionFocus = () => send("focus");
// Does this browser get subscription PDFs from where it is now? → { result: "yes" | "no" | "login" | "check" | "busy" | "permission" | "error", site }
export const extensionAccess = () => send("access");   // bring the extension's article tab to the front
// The papers this page still needs ([] stops): a tab in which the person opens one of them is picked up by the extension,
// which sends the PDF here ({ status: "got", key, base64, url, saved } or "your-turn" / "no-pdf" with the site).
export const extensionWatch = (items, save) => send("watch", { items, save });
export const onExtensionWatch = f => { watchers.add(f); return () => watchers.delete(f); };
export const onExtensionHello = f => { hellos.add(f); return () => hellos.delete(f); };   // the extension appeared (installed after the page loaded)
// Older than the page expects: watching the person's own tabs needs 0.2.0. Chrome keeps an unpacked extension's old
// code until it is reloaded in chrome://extensions.
export const EXTENSION_NEEDS = "0.2.0";
const ver = v => String(v || "0").split(".").map(Number);
// -1, 0 or 1: is version a older than, the same as or newer than b ("0.2.0" < "0.10.0")
export const compareVersions = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1; } return 0; };
export const extensionOutdated = () => compareVersions(extensionVersion(), EXTENSION_NEEDS) < 0;
// A newer version can be downloaded (latest: the version this site was published with, from version.json)
export const extensionUpdate = latest => !!(extensionVersion() && latest && compareVersions(extensionVersion(), latest) < 0);
export const extensionName = () => document.documentElement.dataset.sieveExtensionName || extensionVersion();   // "0.2.0 (2026-12-08 14:40)"
