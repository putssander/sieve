const B = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
const F = ["email", "prefix", "delay", "folder"], CHK = ["openAccess", "library", "publisher"];
async function load() {
  const s = { ...SieveCore.DEFAULTS, ...((await B.storage.local.get("settings")).settings || {}) };
  F.forEach(k => { $(k).value = s[k]; }); CHK.forEach(k => { $(k).checked = !!s[k]; });
  const ok = await B.permissions.contains({ origins: ["<all_urls>"] });
  $("accessState").textContent = ok ? "allowed" : "not yet allowed"; $("allow").hidden = ok;
}
$("save").onclick = async () => {
  const s = {}; F.forEach(k => { s[k] = $(k).value.trim(); }); CHK.forEach(k => { s[k] = $(k).checked; });
  s.delay = Math.max(5, Number(s.delay) || 8);
  await B.storage.local.set({ settings: s }); $("saved").textContent = "Saved."; setTimeout(() => { $("saved").textContent = ""; }, 2000);
};
$("allow").onclick = async () => { await B.permissions.request({ origins: ["<all_urls>"] }); load(); };
$("test").onclick = () => { const p = $("prefix").value.trim(); if (!p) return alert("Fill in the library access link first."); B.tabs.create({ url: SieveCore.libraryUrl(p, "https://doi.org/10.1093/jamia/ocz018", "10.1093/jamia/ocz018") }); };
load();
