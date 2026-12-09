#!/usr/bin/env node
// Runs the unit tests (and, with --e2e, the browser tests or a saved e2e log) and writes site/test-results.json:
// every test with its file, name and result, the date, the commit and the Node version. The "How Sieve compares"
// page links each feature to its tests in this file, so a ✓ in that table points to checks that ran.
//
//   node tools/test-report.mjs                    # unit tests only
//   node tools/test-report.mjs --e2e              # also run tests/e2e.mjs (Chrome; a few minutes)
//   node tools/test-report.mjs --log e2e.mjs=FILE  # also read the ✓/✗ lines of a saved run (repeatable)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { basename } from "node:path";

const REPO = new URL("..", import.meta.url).pathname;
const now = () => { const d = new Date(), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; };
const args = process.argv.slice(2);
const files = readdirSync(`${REPO}tests`).filter(f => f.endsWith(".test.mjs")).map(f => `tests/${f}`);
const run = spawnSync(process.execPath, ["--test", "--test-reporter=./tools/test-reporter.mjs", ...files], { cwd: REPO, encoding: "utf8", maxBuffer: 64 << 20 });
const unit = run.stdout.split("\n").filter(l => l.startsWith("{")).map(l => JSON.parse(l))
  .filter(t => !t.nesting).map(t => ({ kind: "unit", file: basename(t.file), name: t.name, ok: t.ok, skip: t.skip, ms: t.ms, ...(t.error ? { error: t.error } : {}) }));

// Browser checks: ✓/✗ lines of e2e runs. --e2e runs tests/e2e.mjs; --log FILE.mjs=PATH reads a saved run of that
// test file (repeatable, e.g. --log e2e.mjs=e2e.log --log extension-e2e.mjs=ext.log).
const logs = [];
if (args.includes("--e2e")) logs.push(["e2e.mjs", spawnSync(process.execPath, ["tests/e2e.mjs"], { cwd: REPO, encoding: "utf8", maxBuffer: 64 << 20 }).stdout]);
args.forEach((a, i) => { if (a === "--log") { const [file, path] = args[i + 1].split("="); logs.push([file, readFileSync(path, "utf8")]); } });
const e2e = logs.flatMap(([file, text]) => text.split("\n").filter(l => /^[✓✗] /.test(l)).map(l => ({ kind: "browser", file,
  name: l.slice(2).replace(/ \(\{.*$/, "").replace(/ \(.{60,}\)$/, "").trim(), ok: l.startsWith("✓") })));
let previous = {};
try { previous = JSON.parse(readFileSync(`${REPO}site/test-results.json`, "utf8")); } catch { /* first run */ }
// Browser checks of test files not run this time are kept from the previous report.
const ran = new Set(e2e.map(t => t.file));
const keepE2e = [...e2e, ...(previous.tests || []).filter(t => t.kind === "browser" && !ran.has(t.file))];
const commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO, encoding: "utf8" }).stdout.trim();
const dirty = spawnSync("git", ["status", "--porcelain", "--", "site", "tests"], { cwd: REPO, encoding: "utf8" }).stdout.trim() ? "+changes" : "";
const out = {
  date: now(), commit: commit + dirty, node: process.version,
  e2eDate: e2e.length ? now() : previous.e2eDate || null,
  totals: { unit: unit.length, unitFailed: unit.filter(t => !t.ok).length, browser: keepE2e.length, browserFailed: keepE2e.filter(t => !t.ok).length },
  tests: [...unit, ...keepE2e],
};
writeFileSync(`${REPO}site/test-results.json`, `${JSON.stringify(out, null, 1)}\n`);
console.log(`site/test-results.json: ${out.totals.unit} unit tests (${out.totals.unitFailed} failed), ${out.totals.browser} browser checks (${out.totals.browserFailed} failed)`);
process.exit(out.totals.unitFailed ? 1 : 0);
