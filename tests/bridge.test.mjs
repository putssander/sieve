// The model bridge of `python -m sieve serve --model-server URL`: requests to /llm/... reach the model server, only for
// allowed pages; a fake model server stands in for vLLM / Ollama.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

const sleep = ms => new Promise(r => setTimeout(r, ms));
const seen = [];
const fake = createServer((req, res) => {
  let body = ""; req.on("data", c => (body += c)); req.on("end", () => {
    seen.push({ method: req.method, url: req.url, body });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(req.url === "/v1/models" ? JSON.stringify({ data: [{ id: "fake-model" }] }) : JSON.stringify({ choices: [{ message: { content: "ok" } }], echo: body }));
  });
});
await new Promise(r => fake.listen(0, "127.0.0.1", r));
const UP = fake.address().port, PORT = 18700 + Math.floor(Math.random() * 200);
const py = spawn("python3", ["-m", "sieve", "serve", "--port", String(PORT), "--model-server", `http://127.0.0.1:${UP}/v1`], { cwd: new URL("..", import.meta.url).pathname, stdio: "ignore" });
after(() => { py.kill(); fake.close(); });
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/api/health`); break; } catch { await sleep(150); } }
const B = `http://127.0.0.1:${PORT}`;

test("health says a model server is set", async () => {
  assert.equal((await (await fetch(`${B}/api/health`)).json()).model_server, true);
});

test("GET models and POST chat reach the model server; the answer carries CORS for the page", async () => {
  const r = await fetch(`${B}/llm/v1/models`, { headers: { Origin: B } });
  assert.equal(r.headers.get("access-control-allow-origin"), B);
  assert.equal((await r.json()).data[0].id, "fake-model");
  const c = await fetch(`${B}/llm/v1/chat/completions`, { method: "POST", headers: { Origin: "https://sanderputs.com", "Content-Type": "application/json" }, body: '{"model":"fake-model"}' });
  assert.equal(c.status, 200);
  assert.equal((await c.json()).echo, '{"model":"fake-model"}');
  assert.equal(seen.at(-1).url, "/v1/chat/completions", "the /v1 of --model-server is not doubled");
});

test("another website may not use it", async () => {
  const r = await fetch(`${B}/llm/v1/models`, { headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("preflight allows POST and Chrome's private-network access", async () => {
  const r = await fetch(`${B}/llm/v1/chat/completions`, { method: "OPTIONS", headers: { Origin: "https://sanderputs.com", "Access-Control-Request-Method": "POST" } });
  assert.equal(r.headers.get("access-control-allow-private-network"), "true");
  assert.match(r.headers.get("access-control-allow-methods"), /POST/);
});
