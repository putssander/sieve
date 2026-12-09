// Europe PMC record-and-replay for the browser tests. Europe PMC is sometimes very slow (20–90 s a request seen on
// 2026-12-08) or briefly down, and then the example scan cannot collect its open-access texts and the checks after it
// fail for a reason outside Sieve. With this, the page's requests to the Europe PMC REST API are answered from
// tests/.cache/europepmc/ (git-ignored: the texts stay on this machine). A request not in the cache is fetched live
// once, with retries, and saved; later runs replay it. The app code is unchanged: the page still makes the same calls.
//
//   SIEVE_E2E_LIVE=1      no cache: every request goes to Europe PMC
//   SIEVE_E2E_REFRESH=1   fetch live again and overwrite the cache
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const DIR = new URL("./.cache/europepmc/", import.meta.url).pathname;
const PATTERN = "https://www.ebi.ac.uk/europepmc/webservices/rest/*";

async function live(url) {
  let last = "no answer";
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise(r => setTimeout(r, 3000 * i));
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
      const body = await r.text();
      if (r.ok || (r.status < 500 && r.status !== 429)) return { status: r.status, type: r.headers.get("content-type") || "", body };
      last = `HTTP ${r.status}`;
    } catch (e) { last = e.message; }
  }
  return { status: 503, type: "text/plain", body: `Europe PMC: ${last}`, failed: true };
}

// send: the test's DevTools send(method, params). Returns stats and a handler for the "Fetch.requestPaused" event.
export async function europePmcCache(send) {
  const stats = { replayed: 0, recorded: 0, failed: 0 };
  if (process.env.SIEVE_E2E_LIVE) return { stats, onEvent() {} };
  await mkdir(DIR, { recursive: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: PATTERN, requestStage: "Request" }] });
  const onEvent = async m => {
    if (m.method !== "Fetch.requestPaused") return;
    const { requestId, request } = m.params;
    if (request.method !== "GET") return send("Fetch.continueRequest", { requestId });
    const file = join(DIR, `${createHash("sha1").update(request.url).digest("hex")}.json`);
    let res = process.env.SIEVE_E2E_REFRESH ? null : await readFile(file, "utf8").then(JSON.parse).catch(() => null);
    if (res) stats.replayed++;
    else {
      res = await live(request.url);
      if (res.failed) stats.failed++;
      else { stats.recorded++; await writeFile(file, JSON.stringify({ url: request.url, date: new Date().toISOString().slice(0, 10), ...res })); }
    }
    send("Fetch.fulfillRequest", { requestId, responseCode: res.status,
      responseHeaders: [{ name: "Content-Type", value: res.type || "application/json" }, { name: "Access-Control-Allow-Origin", value: "*" }],
      body: Buffer.from(res.body).toString("base64") });
  };
  return { stats, onEvent };
}
