// "Test results": what the last test run (tools/test-report.mjs → site/test-results.json) checked, per feature of
// the comparison table (#/tests/<feature>) or all of it, with the result of every test.
import { h } from "../util.js";
import { help, badge } from "../ui.js";
import { STEPS, testsFor, loadResults } from "./compare.js";

const KIND = { unit: "unit test", browser: "browser check" };

function testTable(tests) {
  return h("div", { class: "fmt-table-wrap" }, h("table", { class: "fmt-table tests-table" },
    h("thead", {}, h("tr", {}, ["Result", "Test", "File", "Kind"].map(t => h("th", {}, t)))),
    h("tbody", {}, tests.map(t => h("tr", {},
      h("td", {}, t.skip ? badge("skipped", "") : t.ok ? badge("✓ pass", "ok") : badge("✗ fail", "err")),
      h("td", {}, t.name, t.error ? h("div", { class: "muted small" }, t.error) : null),
      h("td", { class: "small" }, h("a", { href: `https://github.com/putssander/sieve/blob/main/tests/${t.file}`, target: "_blank", rel: "noopener" }, t.file)),
      h("td", { class: "small muted" }, KIND[t.kind] || t.kind))))));
}

export async function render(m, focus) {
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, h("a", { href: "#/compare" }, "How Sieve compares"), " · evidence"), h("h1", {}, "Test results"),
    h("p", { class: "lead" }, "The automated checks behind the comparison table: unit tests on the calculations and rules (some against reference software such as scikit-learn, ASReview and metafor), and browser checks that click through the real app.")));
  const R = await loadResults();
  if (!R) { m.append(help("No test results yet: run node tools/test-report.mjs (add --e2e for the browser checks).")); return; }
  m.append(h("p", { class: "small" }, badge(`${R.totals.unit - R.totals.unitFailed} of ${R.totals.unit} unit tests pass`, R.totals.unitFailed ? "err" : "ok"), " ",
    badge(`${R.totals.browser - R.totals.browserFailed} of ${R.totals.browser} browser checks pass`, R.totals.browserFailed ? "err" : R.totals.browser ? "ok" : ""), " ",
    h("span", { class: "muted" }, `unit tests run ${R.date}${R.e2eDate ? `, browser checks ${R.e2eDate}` : ""} · version ${R.commit} · Node ${R.node}`)));
  const row = STEPS.find(s => s.id === focus);
  if (row) {
    const ts = testsFor(row, R);
    m.append(h("section", { class: "card" }, h("h3", {}, `${row.step}`),
      h("p", { class: "muted small" }, `${row.stage}${row.std ? ` · rule: ${row.std}` : ""} · in Sieve: ${row.c.sieve[1]}`),
      ts.length ? testTable(ts) : help(row.tests?.length ? "No tests in the last run match this feature." : "This feature has no automated tests yet.")));
  }
  m.append(h("section", { class: "card" }, h("h3", {}, "Per feature"),
    h("ul", { class: "mlist" }, STEPS.map(s => { const ts = testsFor(s, R), bad = ts.filter(t => !t.ok).length;
      return h("li", {}, h("a", { href: `#/tests/${s.id}` }, s.step), " ", ts.length ? badge(bad ? `${bad} of ${ts.length} failing` : `${ts.length} pass`, bad ? "err" : "ok") : h("span", { class: "muted small" }, "no tests yet")); }))));
  const all = h("details", { class: "card" }, h("summary", {}, h("strong", {}, `All ${R.tests.length} tests`)), testTable(R.tests));
  m.append(all);
}
