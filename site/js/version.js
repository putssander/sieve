// Which Sieve is this? version.json is written by the Pages workflow at deploy time (version from
// sieve/__init__.py, commit, build time in UTC); a local checkout has "local".
let cached;
export function getVersion() {
  cached ||= fetch("version.json", { cache: "no-store" }).then(r => (r.ok ? r.json() : null)).catch(() => null)
    .then(v => v || { version: "?", commit: "local", built: "local" });
  return cached;
}
// Local copy: the time its newest file changed, in the reader's time zone.
const localTime = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
export const versionText = v => v.changed ? `Sieve ${v.version} · ${v.commit || "local"} · changed ${localTime(v.changed)}` : `Sieve ${v.version}${v.commit && v.commit !== "local" ? ` · ${v.commit}` : " · local"}${v.built && v.built !== "local" ? ` · built ${v.built.replace("T", " ").replace("Z", " UTC")}` : ""}`;
