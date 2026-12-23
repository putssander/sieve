// Tool 3: prioritised title/abstract screening (active learning, as ASReview) with the SAFE stopping procedure.
// The reviewer decides on every record; a model trained on those decisions only chooses which record comes next.
import { h, clear, toast, download, fmt, toCsv, today, parseCsv, pickFile, kappa, normDoi } from "../util.js";
import { btn, help, row, table, badge, select, field, input, textarea } from "../ui.js";
import { MODELS, safeStatus, recordText, needsEmbeddings } from "../prioritise.js";
import { EMBED_ROUTES, embed } from "../embeddings.js";
import { getSettings } from "../store.js";
import { loadTool, saveTool } from "../store.js";
import { titleNorm } from "../dedup.js";
import { step, howTo, readRecordFiles, dropZone, risFile, recLine, startOver } from "./tools.js";

const RULES = { 1: { consecutive: 50, minPct: 10 }, 2: { consecutive: 400, minPct: 0 } };
const fresh = () => ({ records: [], files: [], labels: {}, history: [], phase: 1, phases: [{ n: 1, model: "elas_u4", start: 0 }], rules: structuredClone(RULES), reviewer: "", keyPapers: "" });

export async function render(m, ctx, tools) {
  let s = { ...fresh(), ...((await tools.load()) || {}) };
  { const f = fresh(); for (const k of Object.keys(f)) if (s[k] == null) s[k] = f[k]; if (!s.phases.length) s.phases = f.phases; }
  let emb = (await loadTool("screen-emb")) || null;   // { route, model, n, rows } kept apart: large
  const host = h("div");
  m.append(h("p", { class: "lead" }, "Screen titles and abstracts with the most likely relevant records first. After every decision a model learns from what you decided ",
    "and re-orders the rest; you decide on every record you see. You stop when the SAFE checks are met (Boetje & van de Schoot, Syst Rev 2024). ",
    "Same models and settings as ASReview LAB, so a protocol written for ASReview can be followed here."), host);

  let worker = null, workerKey = "", queue = [], ranking = false, lastRank = null, saveTimer = null;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => tools.save(s), 300); };
  let idxCache = null, idxFor = null;
  const idx = () => { if (idxFor !== s.records) { idxCache = new Map(s.records.map((r, i) => [r.rid, i])); idxFor = s.records; } return idxCache; };
  const phase = () => s.phases[s.phases.length - 1];
  const labelled = () => new Map(Object.entries(s.labels).map(([rid, l]) => [idx().get(rid), l.label]).filter(([i]) => i !== undefined));

  function ensureWorker() {
    const model = phase().model, key = `${model}|${s.records.length}|${emb?.model || ""}`;
    if (worker && workerKey === key) return worker;
    worker?.terminate();
    if (needsEmbeddings(model) && (!emb || emb.n !== s.records.length)) { worker = null; workerKey = ""; return null; }
    worker = new Worker(new URL("../prioritise-worker.js", import.meta.url), { type: "module" });
    workerKey = key;
    worker.postMessage({ type: "init", model, texts: s.records.map(recordText), embeddings: needsEmbeddings(model) ? emb.rows : null, seed: 1 });
    worker.onmessage = e => {
      if (e.data.type === "ranked") { ranking = false; queue = [...e.data.order]; lastRank = e.data; drawScreen(); }
      else if (e.data.type === "error") { ranking = false; toast(`Model: ${e.data.message}`, "err"); }
    };
    return worker;
  }
  function rerank() {
    const w = ensureWorker();
    if (!w) return;
    ranking = true;
    w.postMessage({ type: "rank", labels: [...labelled()], seed: 1 });
  }

  let screenHost = null;
  function draw() {
    clear(host);
    // ---- step 1: records
    host.append(step(1, "Add the records to screen",
      howTo("Use the screening file from tool 2, a RIS export from EndNote, or a CSV (title, abstract, doi…).",
        "Two reviewers? Each opens this tool in their own browser with the same file and screens independently. Compare the decisions in step 6."),
      dropZone("Add a RIS / CSV file", async files => {
        try {
          const r = await readRecordFiles(files);
          if (Object.keys(s.labels).length && !confirm("Replace the records and decisions in this tool?")) return;
          s = { ...fresh(), records: r.records.map((x, i) => ({ ...x, rid: String(i + 1) })), files: r.files };
          const pre = s.records.filter(x => x.label === 0 || x.label === 1);
          if (pre.length && confirm(`${pre.length} records in this file already have a decision (e.g. from ASReview). Import them as your earlier decisions?`))
            pre.forEach((x, k) => { s.labels[x.rid] = { label: x.label, prior: true, at: new Date().toISOString(), order: k + 1, phase: 0, model: "imported" }; });
          await tools.save(s); draw();
        } catch (e) { toast(e.message, "err"); }
      }, { multiple: false }),
      s.records.length ? row(h("span", { class: "muted" }, `${fmt(s.records.length)} records · ${s.files.map(f => f.name).join(", ")}`),
        field("Reviewer", input(s.reviewer, v => { s.reviewer = v; save(); }, { placeholder: "your initials", style: "width:8em" })),
        startOver(tools, () => { s = fresh(); worker?.terminate(); worker = null; draw(); })) : null));
    if (!s.records.length) return;

    // ---- step 2: model
    const cur = phase().model;
    host.append(step(2, "Choose the model",
      h("div", { class: "model-grid" }, Object.entries(MODELS).map(([k, mm]) => h("label", { class: `model-card ${cur === k ? "active" : ""}` },
        h("input", { type: "radio", name: "model", checked: cur === k, onchange: () => { phase().model = k; save(); draw(); rerank(); } }),
        h("b", {}, mm.label, k === "elas_u4" ? badge("recommended", "ok") : null), h("span", { class: "small" }, mm.note)))),
      help("Benchmarks (24 SYNERGY reviews, van de Schoot et al., Patterns 2025): the ASReview 2 default ELAS u4 needs about a quarter less screening than the ASReview 1 light model; embeddings add little on top. ",
        "On this review's own data: see docs/prioritised-screening.md. Your protocol names a model? Choose that one: switching later is step 5."),
      needsEmbeddings(cur) ? embedPanel() : null));

    // ---- step 3: prior knowledge
    priorHost = h("div");
    host.append(step(3, "Prior knowledge: a few relevant and irrelevant records",
      howTo("Find relevant papers you already know (from the protocol, a scoping search or experts) and mark them Relevant. Your protocol: 5 relevant.",
        "Show random records and mark irrelevant ones Irrelevant. Your protocol: 5 irrelevant. (A relevant one turns up? Mark it Relevant.)",
        "The model starts as soon as there is at least one of each; until then records come in random order."),
      priorHost, priorSearch(), priorRandom()));
    priorStats();

    // ---- step 4: screen
    screenHost = h("div");
    host.append(step(4, "Screen", screenHost));
    drawScreen();
    if (!queue.length && !ranking) rerank();

    // ---- step 5: stop & switch
    host.append(step(5, "Stopping rules and the second model", rulesPanel()));
    // ---- step 6: export & compare
    host.append(step(6, "Download, and compare with a second reviewer", exportPanel()));
    // ---- step 7: which model works best on these records?
    host.append(step(7, "Optional: test which model works best on your data", testPanel()));
  }

  let priorHost = null;
  function priorStats() {
    if (!priorHost) return;
    const pri = Object.values(s.labels).filter(l => l.prior);
    clear(priorHost).append(h("div", { class: "stats" }, statBox(pri.filter(l => l.label === 1).length, "relevant (prior knowledge)"), statBox(pri.filter(l => l.label === 0).length, "irrelevant (prior knowledge)")));
  }

  function embedPanel() {
    const st = getSettings();
    let route = s.embedRoute || "browser";
    const out = h("div", { class: "small" });
    const ok = emb && emb.n === s.records.length;
    return h("div", { class: "tool-sub" },
      ok ? help(`Embeddings ready: ${emb.model} (${emb.route}), ${fmt(emb.n)} records.`) : help("Compute the embeddings once (they are kept in this browser):"),
      row(select(route, Object.entries(EMBED_ROUTES).map(([k, r]) => [k, r.label]), v => { route = v; s.embedRoute = v; save(); note.textContent = EMBED_ROUTES[v].note; }),
        btn(ok ? "Compute again" : "Compute embeddings", async () => {
          const R = EMBED_ROUTES[route];
          const b = route === "openai" ? st.backends.find(x => x.kind === "openai") : route === "local" ? st.backends.find(x => x.kind === "compatible") : null;
          if (route === "openai" && !b?.apiKey) return toast("Add an OpenAI key in Models & keys first", "err");
          if (route === "openai" && !confirm(`Send ${fmt(s.records.length)} titles and abstracts to OpenAI to compute embeddings?`)) return;
          try {
            const rows = await embed(s.records.map(recordText), { route, model: route === "local" ? R.model : undefined, baseUrl: route === "local" ? (b?.baseUrl || R.baseUrl) : undefined, apiKey: b?.apiKey || "",
              onProgress: (d, t) => { out.textContent = `${fmt(d)} of ${fmt(t)} records…`; } });
            emb = { route, model: route === "browser" ? R.model : R.model, n: rows.length, rows };
            await saveTool("screen-emb", emb); toast("Embeddings ready"); draw(); rerank();
          } catch (e) { toast(`Embeddings: ${e.message}`, "err"); out.textContent = ""; }
        }, ok ? "ghost sm" : "primary sm")),
      (() => { const n = h("p", { class: "help" }, EMBED_ROUTES[route].note); note = n; return n; })(), out);
  }
  let note = null;

  function mark(rid, label, prior = false) {
    if (label === null) delete s.labels[rid];
    else s.labels[rid] = { label, prior, at: new Date().toISOString(), order: Object.keys(s.labels).length + 1, phase: prior ? 0 : s.phase, model: prior ? "" : phase().model, reviewer: s.reviewer };
    if (!prior && label !== null) s.history.push(rid);
    queue = queue.filter(i => s.records[i].rid !== rid);
    save(); rerank();
  }

  function priorSearch() {
    const res = h("div");
    const go = q => {
      clear(res);
      const t = q.toLowerCase().trim(); if (t.length < 3) return;
      const hits = s.records.filter(r => normDoi(r.doi || "") === normDoi(t) || `${r.title} ${r.authors}`.toLowerCase().includes(t)).slice(0, 8);
      res.append(hits.length ? table([{ label: "Record", cls: "title", render: r => h("span", {}, r.title, h("div", { class: "muted small" }, recLine(r))) },
        { label: "", render: r => priorButtons(r) }], hits) : help("Nothing found: try a few words of the title or the DOI."));
    };
    return h("div", { class: "tool-sub" }, h("label", { class: "field" }, h("span", { class: "flabel" }, "Find a record you know is relevant (title words, author or DOI)"),
      h("input", { type: "search", placeholder: "e.g. adverse drug events clinical notes", oninput: e => go(e.target.value) })), res);
  }
  function priorRandom() {
    const res = h("div");
    return h("div", { class: "tool-sub prior-random" }, btn("Show 10 random records", () => {
      clear(res);
      const pool = s.records.filter(r => !s.labels[r.rid]);
      const pick = []; for (let k = 0; k < 10 && pool.length; k++) pick.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      res.append(table([{ label: "Record", cls: "title", render: r => h("span", {}, r.title, h("div", { class: "muted small" }, recLine(r))) }, { label: "", render: r => priorButtons(r) }], pick));
    }, "sm"), res);
  }
  function priorButtons(r) {
    const cur = s.labels[r.rid]?.label;
    const el = h("span");
    const paint = () => { clear(el); const c = s.labels[r.rid]?.label; el.append(row(btn(c === 1 ? "✓ Relevant" : "Relevant", () => { mark(r.rid, c === 1 ? null : 1, true); paint(); priorStats(); }, c === 1 ? "sm primary" : "sm"),
      btn(c === 0 ? "✓ Irrelevant" : "Irrelevant", () => { mark(r.rid, c === 0 ? null : 0, true); paint(); priorStats(); }, c === 0 ? "sm primary" : "ghost sm"))); };
    void cur; paint(); return el;
  }

  function status() {
    const ph = phase(), rule = s.rules[Math.min(s.phase, 2)];
    const hist = s.history.slice(ph.start).map(rid => s.labels[rid]?.label ?? 0);
    const keys = keyList(), found = keys.filter(k => s.labels[k]?.label === 1).length;
    const priors = Object.values(s.labels).filter(l => l.prior).length;
    const st = safeStatus(s.phase === 1 ? s.history.map(rid => s.labels[rid]?.label ?? 0) : hist, s.records.length,
      { consecutive: rule.consecutive, minPct: rule.minPct, keyPapersFound: found === keys.length, priorsScreened: s.phase === 1 ? priors : Object.keys(s.labels).length - hist.length });
    if (!keys.length) st.conditions = st.conditions.filter(c => c.id !== "key");
    st.stop = st.conditions.every(c => c.ok);
    return st;
  }
  function keyList() {
    const lines = String(s.keyPapers || "").split(/\n/).map(x => x.trim()).filter(Boolean);
    return lines.map(l => { const d = normDoi(l); const r = s.records.find(x => (d && normDoi(x.doi || "") === d) || (l.length > 15 && (x.title || "").toLowerCase().includes(l.toLowerCase()))); return r?.rid; }).filter(Boolean);
  }

  function drawScreen() {
    if (!screenHost) return;
    clear(screenHost);
    const st = status();
    const next = queue.map(i => s.records[i]).find(r => r && !s.labels[r.rid]);
    const total = s.records.length, done = Object.keys(s.labels).length;
    const ph = phase();
    screenHost.append(
      h("div", { class: "screen-status" },
        h("div", { class: "stats" }, statBox(done, `screened of ${fmt(total)} (${(100 * done / total).toFixed(1)}%)`), statBox(Object.values(s.labels).filter(l => l.label === 1).length, "relevant"),
          statBox(st.run, "irrelevant in a row"), h("div", { class: "stat" }, h("b", {}, `Phase ${s.phase}`), h("span", {}, MODELS[ph.model].label.split(":")[0]))),
        h("ul", { class: "safe-list" }, st.conditions.map(c => h("li", { class: c.ok ? "ok-text" : "" }, c.ok ? "✓ " : "○ ", c.text))),
        st.stop ? h("div", { class: "card tone-ok" }, h("strong", {}, s.phase === 1 ? "Stopping rule for phase 1 reached. " : "Stopping rule reached. "),
          s.phase === 1 ? "Your protocol: continue with the second model (step 5). Otherwise stop here and download your decisions (step 6)." : "Stop here and download your decisions (step 6).") : null),
      !next ? help(needsEmbeddings(ph.model) && !(emb && emb.n === total) ? "Compute the embeddings first (step 2), or choose another model." : ranking ? "Ordering the records…" : done >= total ? "All records screened." : "Add prior knowledge (step 3) to start.") :
        h("article", { class: "screen-card", tabindex: "-1" },
          h("div", { class: "muted small" }, lastRank?.trained ? `Ranked by the model (${lastRank.ms} ms)` : "Random order: mark at least one relevant and one irrelevant record to start the model", ranking ? " · updating…" : ""),
          h("h3", {}, next.title || h("em", {}, "(no title)")),
          h("div", { class: "muted small" }, recLine(next)),
          h("p", { class: "screen-abstract" }, next.abstract || h("em", { class: "muted" }, "No abstract.")),
          row(btn("Relevant (R)", () => mark(next.rid, 1), "primary"), btn("Irrelevant (I)", () => mark(next.rid, 0)),
            s.history.length ? btn("Undo (U)", undo, "ghost") : null,
            next.doi ? h("a", { class: "btn ghost sm", href: `https://doi.org/${next.doi}`, target: "_blank", rel: "noopener" }, "Open DOI") : null)));
    document.onkeydown = e => {
      if (!document.body.contains(screenHost) || /input|textarea|select/i.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
      if (next && (e.key === "r" || e.key === "R")) mark(next.rid, 1);
      else if (next && (e.key === "i" || e.key === "I")) mark(next.rid, 0);
      else if (e.key === "u" || e.key === "U") undo();
    };
  }
  function undo() {
    const rid = s.history.pop();
    if (!rid) return;
    delete s.labels[rid]; queue.unshift(idx().get(rid)); save(); drawScreen(); rerank();
  }

  function rulesPanel() {
    const st = status();
    const num = (v, set) => h("input", { type: "number", min: 0, value: v, style: "width:6em", onchange: e => { set(Number(e.target.value)); save(); drawScreen(); } });
    return h("div", {},
      howTo("Phase 1 (your protocol: the light model): stop when at least 10% of the records are screened AND the last 50 were all irrelevant.",
        "Phase 2: switch to a different model, which re-orders the remaining records using all decisions so far, and continue until 400 irrelevant in a row (your protocol). SAFE suggests at least 50.",
        "Optional: list key papers that must be found (one DOI or title per line); the stopping rule then also waits for those."),
      row(field("Phase 1: irrelevant in a row", num(s.rules[1].consecutive, v => { s.rules[1].consecutive = v; })), field("Phase 1: minimum % screened", num(s.rules[1].minPct, v => { s.rules[1].minPct = v; })),
        field("Phase 2: irrelevant in a row", num(s.rules[2].consecutive, v => { s.rules[2].consecutive = v; }))),
      field("Key papers (optional)", textarea(s.keyPapers, v => { s.keyPapers = v; save(); }, { rows: 3, placeholder: "10.1093/jamiaopen/ooad087" })),
      s.phase === 1 ? row(h("span", { class: st.stop ? "ok-text" : "muted" }, st.stop ? "Phase 1 is complete." : "Phase 1 is not complete yet."),
        select("elas_u4", Object.entries(MODELS).map(([k, mm]) => [k, mm.label]), v => { pick = v; }),
        btn("Start phase 2 with this model", () => {
          if (!st.stop && !confirm("The phase 1 stopping rule is not met yet. Start phase 2 anyway?")) return;
          s.phase = 2; s.phases.push({ n: 2, model: pick, start: s.history.length }); save(); draw(); rerank();
        }, st.stop ? "primary" : "")) : help(`Phase 2 started after ${fmt(phase().start)} screened records, model: ${MODELS[phase().model].label}.`));
  }
  let pick = "elas_u4";

  // Replays screening on these records with each model, using papers known to be relevant (a simulation, as ASReview's
  // "simulate" mode). Runs in a background worker: the page stays usable; Stop keeps what is done.
  // The page can redraw while a test runs: the worker then writes to the panel shown now (simView), not to a removed one.
  let simWorker = null, simResult = null, simStatus = "", simView = null;
  const setStatus = t => { simStatus = t; if (simView) simView.prog.textContent = t; };
  function testPanel() {
    const out = h("div"), prog = h("div", { class: "small muted" }, simStatus);
    let known = new Set(), source = "decisions";
    const fromDecisions = () => new Set(Object.entries(s.labels).filter(([, l]) => l.label === 1).map(([rid]) => rid));
    const matchList = list => {
      const byDoi = new Map(), byTitle = new Map();
      s.records.forEach(r => { if (r.doi) byDoi.set(normDoi(r.doi), r.rid); if (r.title) byTitle.set(titleNorm(r.title), r.rid); });
      const hits = new Set(); let missing = 0;
      for (const x of list) { const rid = (x.doi && byDoi.get(normDoi(x.doi))) || (x.title && byTitle.get(titleNorm(x.title))); if (rid) hits.add(rid); else missing++; }
      return { hits, missing };
    };
    const knownInfo = h("p", { class: "help" });
    const setKnown = (k, note = "") => { known = k; knownInfo.textContent = `${fmt(known.size)} known relevant records among the ${fmt(s.records.length)}${note}.`; };
    setKnown(fromDecisions(), " (the records you marked Relevant)");
    const pasted = h("textarea", { rows: 3, placeholder: "DOIs of papers you know are relevant (e.g. your included papers), one per line" });
    const embOk = emb && emb.n === s.records.length;
    const modelBoxes = Object.entries(MODELS).map(([k, mm]) => h("label", { class: "check" }, h("input", { type: "checkbox", value: k, checked: !needsEmbeddings(k) || embOk, disabled: needsEmbeddings(k) && !embOk }), ` ${mm.label}`));
    const runsSel = select("3", [["3", "3 runs (quick)"], ["5", "5 runs"], ["10", "10 runs (as in the published tables)"]], () => {});
    const show = (res, partial) => {
      clear(out);
      const names = Object.keys(res);
      const f = (x, d = 0) => (x ? `${fmt(Math.round(x.mean))}${x.sd && res[names[0]]?.runs > 1 ? ` ± ${fmt(Math.round(x.sd))}` : ""}` : "–");
      const pc = x => (x ? `${(100 * x.mean).toFixed(1)}%${x.min < x.mean - 1e-9 ? ` (lowest ${(100 * x.min).toFixed(0)}%)` : ""}` : "–");
      out.append(table([
        { label: "Model", render: k => MODELS[k].label },
        { label: "Records to find 95% of the known relevant", cls: "num", render: k => f(res[k].n95) },
        { label: "… to find all", cls: "num", render: k => f(res[k].n100) },
        { label: `Found when phase 1 stops (${s.rules[1].consecutive} in a row + ${s.rules[1].minPct}%)`, cls: "num", render: k => h("span", {}, pc(res[k].recallA), h("div", { class: "muted small" }, `after ${f(res[k].stopA)} records`)) },
        { label: `Whole protocol (then ELAS u4 until ${s.rules[2].consecutive} in a row)`, cls: "num", render: k => h("span", {}, pc(res[k].recallB), h("div", { class: "muted small" }, `after ${f(res[k].stopB)} records`)) },
      ], names));
      const base = res.asreview1?.n95?.mean, best = names.filter(k => res[k].n95).sort((a, b) => res[a].n95.mean - res[b].n95.mean)[0];
      if (!partial && base && best && best !== "asreview1") out.append(h("p", {}, h("strong", {}, "In words: "),
        `${MODELS[best].label.split(":")[0]} needed ${Math.round(100 * (1 - res[best].n95.mean / base))}% fewer records than the ASReview 1 light model to find 95% of the known relevant records.`));
      out.append(help("Each run starts like your protocol with a different random set of prior knowledge; ± is the spread between runs. ",
        "Records not in your known-relevant list count as irrelevant, so these numbers compare the models; they are not a prediction of your workload. ",
        "With more known relevant records (e.g. your included papers after full-text screening) the comparison is more reliable."),
        row(btn("Download the results (CSV)", () => download(`model-test-${today()}.csv`, toCsv(names.map(k => ({ model: k, runs: res[k].runs, n95_mean: res[k].n95?.mean, n95_sd: res[k].n95?.sd, n100_mean: res[k].n100?.mean, recall_phase1: res[k].recallA?.mean, stop_phase1: res[k].stopA?.mean, recall_protocol: res[k].recallB?.mean, stop_protocol: res[k].stopB?.mean })))), "ghost sm")));
    };
    simView = { prog, show };
    if (simResult) show(simResult, !!simWorker);
    return h("div", {},
      howTo("Tell Sieve which records are relevant: the ones you marked Relevant here, a file with your included papers, or a list of DOIs.",
        "Choose the models and the number of runs, and click Start. Sieve replays the screening with each model, as if you screened again, and counts how many records each one needed.",
        "It runs in the background: you can keep working. About 5–10 seconds per run for 10,000 records, so 10 runs of two models take about 2–3 minutes."),
      row(field("Known relevant records", select(source, [["decisions", "the records I marked Relevant"], ["file", "a file (RIS / CSV) with my included papers"], ["dois", "a list of DOIs"]], v => {
        source = v; fileZone.style.display = v === "file" ? "" : "none"; pasteBox.style.display = v === "dois" ? "" : "none"; if (v === "decisions") setKnown(fromDecisions(), " (the records you marked Relevant)");
      }))),
      (() => { fileZone = dropZone("Add your included papers (RIS / CSV)", async files => { try { const r = await readRecordFiles(files); const m = matchList(r.records); setKnown(m.hits, m.missing ? `; ${m.missing} of the file were not found in these records` : ""); } catch (e) { toast(e.message, "err"); } }, { multiple: false }); fileZone.style.display = "none"; return fileZone; })(),
      (() => { pasteBox = h("div", { style: "display:none" }, pasted, btn("Use these DOIs", () => { const m = matchList(pasted.value.split(/\s+/).filter(Boolean).map(d => ({ doi: d }))); setKnown(m.hits, m.missing ? `; ${m.missing} DOIs not found in these records` : ""); }, "sm")); return pasteBox; })(),
      knownInfo,
      h("div", { class: "tool-sub" }, ...modelBoxes, embOk ? null : help("Embeddings: compute them first in step 2 (choose the embeddings model there).")),
      row(field("Runs", runsSel),
        btn("Start the test", () => {
          const models = modelBoxes.map(l => l.querySelector("input")).filter(i => i.checked && !i.disabled).map(i => i.value);
          if (known.size < 6) return toast("At least 6 known relevant records are needed (5 are used as prior knowledge in each run).", "err");
          if (!models.length) return toast("Choose at least one model", "err");
          simWorker?.terminate();
          simWorker = new Worker(new URL("../simulate-worker.js", import.meta.url), { type: "module" });
          const truth = s.records.map(r => (known.has(r.rid) ? 1 : 0));
          const t0 = Date.now();
          setStatus("Preparing the models…");
          simWorker.onmessage = e => {
            const d = e.data;
            if (d.type === "progress") {
              const left = Math.round(((Date.now() - t0) / d.done) * (d.total - d.done) / 1000);
              setStatus(`Run ${d.done} of ${d.total} done (${MODELS[d.model].label.split(":")[0]}, run ${d.run}: ${(d.ms / 1000).toFixed(0)} s) · about ${left < 90 ? `${left} s` : `${Math.round(left / 60)} min`} left`);
              simResult = { ...(simResult || {}), [d.model]: d.summary }; simView.show(simResult, true);
            } else if (d.type === "done" || d.type === "stopped") {
              simResult = d.results; simWorker.terminate(); simWorker = null; simView.show(simResult); setStatus(d.type === "done" ? `Done in ${Math.round((Date.now() - t0) / 1000)} s.` : "Stopped: the table shows the runs that finished.");
            } else if (d.type === "error") { setStatus(""); toast(`Test: ${d.message}`, "err"); }
          };
          simResult = null; clear(out);
          simWorker.postMessage({ type: "start", texts: s.records.map(recordText), truth, models, embeddings: models.some(needsEmbeddings) ? emb.rows : null,
            runs: Number(runsSel.value), priors: [5, 5], rules: [s.rules[1].consecutive, s.rules[1].minPct, s.rules[2].consecutive] });
        }, "primary"),
        btn("Stop", () => simWorker?.postMessage({ type: "stop" }), "ghost")),
      prog, out);
  }
  let fileZone = null, pasteBox = null;

  function exportPanel() {
    const rows = Object.entries(s.labels).map(([rid, l]) => { const r = s.records[idx().get(rid)] || {}; return { id: rid, decision: l.label ? "relevant" : "irrelevant", prior_knowledge: l.prior ? 1 : 0, order: l.order, phase: l.phase, model: l.model, reviewer: l.reviewer || s.reviewer, time: l.at, title: r.title, doi: r.doi || "", pmid: r.pmid || "" }; })
      .sort((a, b) => a.order - b.order);
    const st = status();
    const rel = s.records.filter(r => s.labels[r.rid]?.label === 1);
    const methods = `Titles and abstracts were screened in Sieve (${today()}) with prioritised screening (active learning): ${s.phases.map(p => `phase ${p.n}: ${MODELS[p.model].label}`).join("; ")}. `
      + `Prior knowledge: ${Object.values(s.labels).filter(l => l.prior && l.label === 1).length} relevant and ${Object.values(s.labels).filter(l => l.prior && l.label === 0).length} irrelevant records. `
      + `Screening stopped after ${fmt(rows.length)} of ${fmt(s.records.length)} records (${(100 * rows.length / s.records.length).toFixed(1)}%), after ${st.run} consecutive irrelevant records; ${fmt(rel.length)} records were marked relevant. `
      + `Stopping followed the SAFE procedure (Boetje & van de Schoot 2024) with: phase 1 ≥ ${s.rules[1].minPct}% screened and ${s.rules[1].consecutive} consecutive irrelevant; phase 2 ${s.rules[2].consecutive} consecutive irrelevant.`;
    const cmp = h("div");
    return h("div", {},
      row(btn("Decisions (CSV)", () => download(`screening-${s.reviewer || "decisions"}-${today()}.csv`, toCsv(rows)), "primary"),
        btn(`Relevant records (${fmt(rel.length)}) · RIS`, () => download(`relevant-${today()}.ris`, risFile(rel))),
        btn("For ASReview (CSV with labels)", () => download(`asreview-${today()}.csv`, toCsv(s.records.map(r => ({ title: r.title, abstract: r.abstract, authors: r.authors, year: r.year, doi: r.doi || "", included: s.labels[r.rid] ? s.labels[r.rid].label : "" })))), "ghost"),
        btn("Citation search with the relevant records →", () => tools.sendTo("citations", rel, "Prioritised screening"), "ghost")),
      help("The ASReview file can be imported in ASReview LAB (\"partly labelled\" data) to continue there, e.g. for the protocol's second model."),
      h("h4", {}, "Compare with a second reviewer"),
      howTo("The second reviewer screens the same file in their own browser and sends you their \"Decisions (CSV)\".", "Add it here: you see the agreement (Cohen's κ) and every record you disagree on, to discuss; a third reviewer decides if needed."),
      btn("Add the other reviewer's decisions (CSV)", async () => {
        const f = await pickFile(".csv"); if (!f) return;
        // Match on DOI, else the normalised title (record numbers differ when the reviewers loaded different files).
        const key = r => (r.doi ? `doi:${normDoi(r.doi)}` : `t:${titleNorm(r.title || "")}`);
        const mine = new Map(s.records.map(r => [key(r), r.rid]));
        const other = new Map(parseCsv(await f.text()).map(x => [mine.get(key(x)) ?? `other:${key(x)}`, /^relevant|^1$/i.test(x.decision) ? 1 : 0]));
        const both = Object.keys(s.labels).filter(rid => other.has(rid));
        const k = kappa(both.map(rid => s.labels[rid].label), both.map(rid => other.get(rid)));
        const dis = both.filter(rid => s.labels[rid].label !== other.get(rid));
        const onlyOther = [...other].filter(([rid, v]) => v === 1 && !s.labels[rid]);
        clear(cmp).append(h("p", {}, `${fmt(both.length)} records screened by both · agreement ${(100 * (k.agree || 0)).toFixed(1)}% · κ = ${k.kappa == null ? "–" : k.kappa.toFixed(2)} · ${fmt(dis.length)} disagreements · ${fmt(onlyOther.length)} relevant for the other reviewer that you did not screen`),
          table([{ label: "Record", cls: "title", render: rid => s.records[idx().get(rid)]?.title || String(rid).replace(/^other:(doi:|t:)/, "") }, { label: "You", render: rid => s.labels[rid] ? (s.labels[rid].label ? "relevant" : "irrelevant") : "not screened" }, { label: "Other", render: rid => (other.get(rid) ? "relevant" : "irrelevant") }],
            [...dis, ...onlyOther.map(([rid]) => rid)], { limit: 50 }));
      }, "sm"), cmp,
      h("details", { class: "tool-methods" }, h("summary", {}, "For your methods section"), h("p", {}, methods)));
  }

  draw();
}
const statBox = (n, label) => h("div", { class: "stat" }, h("b", {}, typeof n === "number" ? fmt(n) : n), h("span", {}, label));
