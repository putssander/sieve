// Bridge between a Sieve page and the extension: the page asks for one paper at a time with window.postMessage;
// the answer (the PDF) goes back to the page only. Runs on Sieve pages only (see manifest).
(() => {
  if (window.__sieveBridge) return;                 // injected again on install/update: one bridge per page
  window.__sieveBridge = true;
  const B = globalThis.browser ?? globalThis.chrome;
  const manifest = B.runtime.getManifest(), version = manifest.version;
  document.documentElement.dataset.sieveExtension = version;
  document.documentElement.dataset.sieveExtensionName = manifest.version_name || version;   // version and date
  const post = msg => window.postMessage({ sieveExt: true, ...msg }, location.origin);
  window.addEventListener("message", e => {
    if (e.source !== window || e.origin !== location.origin || !e.data || e.data.sievePage !== true) return;
    const { id, type, job, total, last, items, save } = e.data;
    if (type === "hello") return post({ type: "hello", version });
    B.runtime.sendMessage({ type, job, total, last, items, save }).then(res => post({ type: "answer", id, res }), err => post({ type: "answer", id, res: { ok: false, error: String(err.message || err) } }));
  });
  B.runtime.onMessage.addListener(m => {
    if (m && m.kind === "sieve-progress") post({ type: "progress", state: m });
    if (m && m.kind === "sieve-watch") post({ type: "watch", data: m });   // a paper the person opened in a tab of their own
  });
  post({ type: "hello", version });
})();
