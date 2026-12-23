// Shared UI components: cards, tables, modal, and the RUN PANEL that executes any LLM task
// through the chosen route (copy-paste chat, API key, or a job file for Colab / local GPU).

import { h, clear, copy, toast, download, pickFile, extractJson, pool, slug, esc, fmt } from "./util.js";
import { call, KINDS, CHAT_SITES, chatSite, SIEVE_GPT_URL } from "./llm.js";
import { getSettings, setSettings } from "./store.js";

export const card = (title, ...body) => h("section", { class: "card" }, title && h("h3", {}, title), ...body);
export const help = (...t) => h("p", { class: "help" }, ...t);
export const btn = (label, onclick, cls = "") => h("button", { class: `btn ${cls}`, onclick }, label);
export const badge = (text, kind = "") => h("span", { class: `badge ${kind}` }, text);
export const row = (...c) => h("div", { class: "row" }, ...c);

export function field(label, input, hint) {
  return h("label", { class: "field" }, h("span", { class: "flabel" }, label), input, hint && h("span", { class: "fhint" }, hint));
}
export function input(value, oninput, attrs = {}) {
  return h("input", { value: value ?? "", oninput: e => oninput(e.target.value), ...attrs });
}
export function textarea(value, oninput, attrs = {}) {
  return h("textarea", { oninput: e => oninput(e.target.value), ...attrs }, value ?? "");
}
export function select(value, options, onchange, attrs = {}) {
  return h("select", { onchange: e => onchange(e.target.value), ...attrs },
    options.map(o => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h("option", { value: v, selected: v === value }, l); }));
}

export function table(cols, rows, { onRow, rowClass, empty = "Nothing here yet.", limit = 200 } = {}) {
  if (!rows.length) return h("p", { class: "muted" }, empty);
  let shown = limit;
  const tbody = h("tbody");
  const wrap = h("div", { class: "tablewrap" });
  const more = h("div", { class: "more" });
  function fill() {
    clear(tbody);
    for (const r of rows.slice(0, shown)) {
      tbody.appendChild(h("tr", { class: (rowClass?.(r) || "") + (onRow ? " clickable" : ""), onclick: onRow ? () => onRow(r) : undefined },
        cols.map(c => h("td", { class: c.cls || "" }, c.render ? c.render(r) : String(r[c.key] ?? "")))));
    }
    clear(more);
    if (rows.length > shown) more.appendChild(btn(`Show more (${rows.length - shown} hidden)`, () => { shown += limit; fill(); }, "ghost"));
  }
  fill();
  wrap.appendChild(h("table", {}, h("thead", {}, h("tr", {}, cols.map(c => h("th", { class: c.cls || "", title: c.title || "" }, c.label)))), tbody));
  wrap.appendChild(more);
  return wrap;
}

export function modal(title, body, { wide = false, onClose } = {}) {
  const close = () => { bg.remove(); onClose?.(); };
  const bg = h("div", { class: "modal-bg", onclick: e => e.target === bg && close() },
    h("div", { class: `modal ${wide ? "wide" : ""}` },
      h("div", { class: "modal-head" }, h("h3", {}, title), btn("✕", close, "ghost")),
      h("div", { class: "modal-body" }, body)));
  document.body.appendChild(bg);
  return close;
}

// A panel on the right: the page stays visible beside it (a list, a table). Head (title and controls), a body that
// scrolls on its own, and a foot that stays in view (the buttons). One at a time: set() replaces the contents in
// place, so moving to the next item does not close and reopen it. Escape or ✕ closes it.
let drawerNow = null;
export function drawer({ onClose } = {}) {
  if (drawerNow) return drawerNow;
  const head = h("div", { class: "drawer-head" }), body = h("div", { class: "drawer-body" }), foot = h("div", { class: "drawer-foot" });
  const panel = h("aside", { class: "drawer", role: "dialog", "aria-modal": "false" }, head, body, foot);
  const esc = e => { if (e.key === "Escape" && !/input|textarea|select/i.test(e.target.tagName)) api.close(); };
  const api = {
    panel,
    set({ title, controls = [], content, footer }) {
      head.replaceChildren(h("div", { class: "drawer-controls" }, ...controls, h("span", { class: "spacer" }), btn("✕", () => api.close(), "ghost")), h("h3", { class: "drawer-title" }, title));
      body.replaceChildren(content); body.scrollTop = 0;
      foot.replaceChildren(...(footer ? [footer] : [])); foot.hidden = !footer;
    },
    close() { if (drawerNow !== api) return; drawerNow = null; document.removeEventListener("keydown", esc); panel.classList.remove("open"); setTimeout(() => panel.remove(), 180); document.body.classList.remove("has-drawer"); onClose?.(); },
  };
  document.addEventListener("keydown", esc);
  document.body.append(panel); document.body.classList.add("has-drawer");
  requestAnimationFrame(() => panel.classList.add("open"));
  return (drawerNow = api);
}

export function progress() {
  const bar = h("div", { class: "bar" }, h("div", { class: "fill" }));
  const label = h("span", { class: "muted" });
  const el = h("div", { class: "progress", hidden: true }, bar, label);   // shown once there is progress to show
  return { el, set(done, total, msg = "") { el.hidden = false; bar.firstChild.style.width = `${total ? (100 * done) / total : 0}%`; label.textContent = `${done}/${total} ${msg}`; } };
}

// ------------------------------------------------------------------ backends
export function activeBackend() {
  const s = getSettings();
  return s.backends.find(b => b.id === s.activeBackend) || s.backends[0];
}

const CHAT_ROUTE = "Copy-paste to a chat (ChatGPT, Claude, Gemini, …)";
export function backendPicker(onchange) {
  const s = getSettings();
  return h("div", { class: "backend-picker" },
    h("span", { class: "flabel" }, "Model route"),
    // The copy-paste routes differ only in which chat opens (the prompt is the same): one entry, the chat is picked in the panel
    select(s.activeBackend, s.backends.filter((b, i, all) => b.kind !== "manual" || b === (all.find(x => x.kind === "manual" && x.id === s.activeBackend) || all.find(x => x.kind === "manual")))
      .map(b => [b.id, b.kind === "manual" ? CHAT_ROUTE : `${b.label}${b.model ? ` · ${b.model}` : ""}`]), v => {
      setSettings({ ...getSettings(), activeBackend: v }); onchange?.();
    }),
    h("a", { href: "#/settings", class: "small" }, "manage"));
}

// ------------------------------------------------------------------ run panel
//
// task = {
//   title, system,
//   items: [{id, label}],                      // work units (papers, or one item for single prompts)
//   build(items) -> {prompt, schema, name}     // prompt for 1..n items (n>1 only for copy-paste batches)
//   save(id, json, run)                        // store one result
//   done()                                     // re-render after saving
//   checkpoint()                               // optional: store the results so far (called at most every 10 s
//                                              // during a run, so closing the tab or a crash loses little)
//   runName: suggested name, batchable: bool, batchSize: items per copy-paste prompt, attachHint: bool
// }
export function runPanel(task) {
  const b = activeBackend();
  const host = h("div", { class: "runpanel" });
  const nameIn = input(task.runName || defaultRunName(b), () => {}, { class: "runname" });
  const head = row(backendPicker(() => { const n = runPanel(task); host.replaceWith(n); }),
    field("Save results as run", nameIn, "results from different models/routes are kept side by side"));
  host.append(head);
  if (!task.items.length) { host.append(help("Nothing to run: no items match the current selection.")); return host; }
  const runName = () => slug(nameIn.value || defaultRunName(b));
  // a chat picked in the panel names the run (claude-chat, chatgpt, …), unless the person typed a name of their own
  let auto = nameIn.value;
  const nameFor = chat => { if (nameIn.value === auto) { auto = defaultRunName({ ...b, chat, chatName: "" }); nameIn.value = auto; } };
  host.append(b.kind === "manual" ? chatPanel(task, b, runName, nameFor) : apiPanel(task, b, runName));
  host.append(h("details", { class: "advanced" }, h("summary", {}, "Run on Colab / a local GPU instead (job file)"),
    help("Export a job file, run it with ", h("code", {}, "python -m sieve run job.json --backend hf --model Qwen/Qwen3-8B"),
      " (Colab notebook in ", h("code", {}, "colab/"), "), then import the results file here."),
    row(btn("Export job file", () => exportJob(task, runName())), btn("Import results file", () => importResults(task, runName())))));
  return host;
}

function defaultRunName(b) {
  if (b.kind === "manual") return !b.chat || b.chat === "chatgpt" ? "chatgpt" : `${b.chat === "other" ? slug(b.chatName || "chat") : b.chat}-chat`;
  return b.model || b.label;
}

function apiPanel(task, b, runName) {
  const prog = progress();
  const log = h("div", { class: "log" });
  let ctrl;
  const start = btn(`Run ${task.items.length} item${task.items.length > 1 ? "s" : ""} with ${b.label}`, async () => {
    if ((KINDS[b.kind]?.needsKey || b.provider) && !b.apiKey) { toast("Add the API key in Settings first", "err"); location.hash = "#/settings"; return; }
    ctrl = new AbortController();
    start.disabled = true; stop.disabled = false;
    const run = { id: runName(), label: `${b.label} · ${b.model || ""}`, model: b.model, backend: b.kind, date: new Date().toISOString().slice(0, 10) };
    // The same error many times in a row (no model server, a wrong key, a limit) stops the run instead of failing every
    // item: found in the Modi 2024 reproduction, where 2,450 records failed in a minute on "No model server set".
    let errors = 0, stored = Date.now(), streak = 0, lastErr = "", stopped = "";
    const limit = Math.max(8, 2 * (b.concurrency || 2));
    const keep = () => { if (task.checkpoint && Date.now() - stored > 10000) { stored = Date.now(); task.checkpoint(); } };
    await pool(task.items, b.concurrency || 2, async it => {
      const { prompt, schema, name } = task.build([it]);
      try {
        const r = await call(b, { system: task.system, prompt, schema, name, signal: ctrl.signal });
        task.save(it.id, r.json, { ...run, model: r.model || run.model });
        log.prepend(h("div", {}, `✓ ${it.label || it.id}`));
        streak = 0;
      } catch (e) {
        if (ctrl.signal.aborted) return;   // stopped: not an answer, tried again next time
        errors++;
        const msg = String(e.message || e);
        task.save(it.id, { _error: msg }, run);
        log.prepend(h("div", { class: "err" }, `✗ ${it.label || it.id}: ${e.message}`));
        streak = msg === lastErr ? streak + 1 : 1; lastErr = msg;
        if (streak >= limit && !stopped) { stopped = msg; ctrl.abort(); }
      }
      keep();
    }, (d, t) => prog.set(d, t, errors ? `· ${errors} errors` : ""), ctrl.signal);
    start.disabled = false; stop.disabled = true;
    if (stopped) { log.prepend(h("div", { class: "err" }, `Stopped: the last ${limit} calls failed with the same error. Fix it and run again; the failed items are tried again. ${stopped}`));
      toast(`Run stopped: ${stopped.slice(0, 160)}`, "err"); }
    task.done();
  }, "primary");
  const stop = btn("Stop", () => ctrl?.abort(), "ghost");
  stop.disabled = true;
  return h("div", {}, help(`Calls go straight from this browser to ${b.kind === "compatible" ? b.baseUrl : b.kind === "openai" ? "OpenAI" : "Anthropic"}; your key is stored only in this browser.`),
    row(start, stop), prog.el, log);
}

// Copy-paste route: one prompt per batch of items; the answer JSON is pasted back. The prompt is the same for every
// chat; the chat picked in step 2 only opens that site and names the run.
const MAIN_CHATS = ["chatgpt", "claude", "gemini", "mistral"];
function chatPanel(task, b, runName, nameFor = () => {}) {
  const size = task.batchable === false ? 1 : Math.max(1, Number(task.batchSize || b.batch) || 5);
  const chunks = [];
  for (let i = 0; i < task.items.length; i += size) chunks.push(task.items.slice(i, i + size));
  let idx = 0, attach = false;
  const saved = new Set();                                  // item ids saved from this panel
  const box = h("div", { class: "chat" });
  const own = chatSite(b);                                  // the default chat (or the person's own link, e.g. a GPT)
  let picked = b.chat && b.chat !== "other" ? b.chat : "chatgpt", pickedSite = own;
  const batchDone = k => chunks[k].every(it => saved.has(String(it.id)));

  function render() {
    clear(box);
    const items = chunks[idx];
    const { prompt } = task.build(items, { attachments: attach });
    const answer = h("textarea", { class: "answer", placeholder: "Paste the complete answer from the chat here (the JSON part is found automatically)" });
    const nSaved = task.items.filter(it => saved.has(String(it.id))).length, nBatches = chunks.filter((c, k) => batchDone(k)).length;
    const bar = h("div", { class: "bar" }, h("div", { class: "fill", style: { width: `${Math.round(100 * nSaved / task.items.length)}%` } }));
    const openChat = (id, site) => h("a", { class: `btn${id === picked ? " primary" : ""}`, href: site.url, target: "_blank", rel: "noopener",
      onclick: () => { picked = id; pickedSite = site; nameFor(id); setTimeout(render, 0); } }, site.label);
    const chats = MAIN_CHATS.map(id => [id, id === b.chat ? own : CHAT_SITES[id]]).filter(([, x]) => x?.url);
    const more = Object.entries(CHAT_SITES).filter(([id, x]) => x.url && !MAIN_CHATS.includes(id) && id !== "other");
    box.append(
      // what there is to do, and how far it is
      h("div", { class: "chat-overview" },
        h("div", { class: "chat-overview-numbers" },
          h("span", {}, h("b", {}, fmt(task.items.length)), ` paper${task.items.length === 1 ? "" : "s"}`),
          h("span", {}, h("b", {}, fmt(chunks.length)), ` batch${chunks.length === 1 ? "" : "es"} of up to ${size}`),
          h("span", {}, h("b", {}, `${fmt(nSaved)} of ${fmt(task.items.length)}`), " saved", nBatches ? ` (${nBatches} batch${nBatches === 1 ? "" : "es"} done)` : "")),
        bar,
        chunks.length > 1 ? h("div", { class: "chat-batches", role: "group", "aria-label": "Batches" },
          chunks.map((c, k) => btn(`${batchDone(k) ? "✓ " : ""}${k + 1}`, () => { idx = k; render(); }, `sm${k === idx ? " on" : batchDone(k) ? " ghost done" : " ghost"}`))) : null),
      h("p", { class: "chat-batch-now" }, h("strong", {}, `Batch ${idx + 1} of ${chunks.length}`), " · ", h("span", { class: "muted" }, items.map(i => i.label || i.id).join(" · ").slice(0, 200))),
      h("ol", { class: "steps" },
        h("li", {}, btn("1 · Copy prompt", () => copy(task.build(items, { attachments: attach }).prompt), "primary"), " ",
          h("details", { class: "inline" }, h("summary", {}, `view (${Math.round(prompt.length / 1000)}k characters)`), h("pre", { class: "prompt" }, prompt))),
        h("li", {}, h("span", { class: "chat-open-label" }, "2 · Open a chat and paste it: "),
          b.chat === "other" ? (own.url ? openChat("other", own) : h("a", { class: "btn", href: "#/settings" }, `Add the address of ${own.label} in Settings`)) : null,
          ...chats.map(([id, x]) => openChat(id, x)), " ",
          h("details", { class: "inline chat-others" }, h("summary", { class: "small" }, "more chats"),
            h("span", { class: "small" }, more.flatMap(([id, x], i) => [i ? " · " : "", h("a", { href: x.url, target: "_blank", rel: "noopener", onclick: () => { picked = id; pickedSite = x; nameFor(id); setTimeout(render, 0); } }, x.label)]))),
          picked === "chatgpt" && !b.gptUrl ? h("a", { class: "small muted", href: "#/settings" }, SIEVE_GPT_URL ? " · use the Sieve GPT" : " · make a Sieve GPT") : null,
          help("The prompt is the same for every chat. Start a new chat, paste the prompt and send. A reasoning/thinking model gives the best screening. ",
            task.attachHint ? "If you have the PDFs (e.g. via university access), tick the box below and attach them in the chat." : "")),
        h("li", {}, answer, row(btn(`3 · Save answer from ${pickedSite.label}`, () => {
          try {
            const json = extractJson(answer.value);
            const list = Array.isArray(json) ? json : json.results || [json];
            const run = { id: runName(), label: `${pickedSite.label} (copy-paste)`, model: pickedSite.label, backend: "copy-paste", date: new Date().toISOString().slice(0, 10) };
            let n = 0;
            list.forEach((res, k) => {
              const id = String(res.id ?? items[k]?.id ?? "");
              if (items.some(i => String(i.id) === id) || items.length === 1) { const key = items.length === 1 ? items[0].id : id; task.save(key, res, run); saved.add(String(key)); n++; }
            });
            if (!n) throw new Error("no result matched the paper IDs of this batch");
            toast(`Saved ${n} of ${items.length} results`);
            task.done();
            const next = chunks.findIndex((c, k) => k > idx && !batchDone(k));
            if (next >= 0) idx = next; else if (!batchDone(idx)) { /* stay: some of this batch are missing */ } else { const any = chunks.findIndex((c, k) => !batchDone(k)); if (any >= 0) idx = any; }
            render();
          } catch (e) { toast(e.message, "err"); }
        }, "primary"))),
      ),
      ...(task.attachHint ? [h("label", { class: "check" }, h("input", { type: "checkbox", checked: attach, onchange: e => { attach = e.target.checked; render(); } }), " I will attach the PDFs in the chat")] : []),
    );
  }
  render();
  return box;
}

function exportJob(task, run) {
  const items = task.items.map(it => { const { prompt, schema, name } = task.build([it]); return { id: it.id, prompt, schema, name }; });
  const job = { format: "srp-job", version: 1, task: task.title, run, system: task.system, created: new Date().toISOString(), items };
  download(`job-${slug(task.title)}-${run}.json`, JSON.stringify(job, null, 1));
}

async function importResults(task, run) {
  const f = await pickFile(".json,.jsonl");
  if (!f) return;
  const txt = await f.text();
  let results = {}, meta = { id: run, label: f.name, backend: "import", date: new Date().toISOString().slice(0, 10) };
  try {
    const j = JSON.parse(txt);
    if (j.format === "srp-results") { results = j.results; meta = { ...meta, id: slug(j.model || j.run || run), model: j.model, backend: j.backend, label: `${j.backend || "runner"} · ${j.model || ""}` }; }
    else if (Array.isArray(j)) j.forEach(r => (results[r.id ?? r.record_id] = r));
    else results = j.results || j;
  } catch {
    txt.split("\n").filter(l => l.trim()).forEach(l => { const r = JSON.parse(l); results[r.id ?? r.record_id] = r; });
  }
  let n = 0;
  for (const [id, r] of Object.entries(results)) if (task.items.some(i => String(i.id) === String(id))) { task.save(id, r, meta); n++; }
  toast(`Imported ${n} results as run '${meta.id}'`);
  task.done();
}

export { esc };

// The project a page works on, at the very top of the page: its name, what goes into it, and a way back to the list.
// p = null: the page works on a list of its own (a standalone tool), and says so.
export function projectBar(p, note = "", { narrowOnly = false } = {}) {
  if (!p) return h("div", { class: "project-bar none", role: "note" },
    h("span", { class: "project-bar-label" }, "No project"),
    h("span", { class: "project-bar-note" }, note || "This tool works on its own list; nothing goes into a project."),
    h("a", { class: "btn ghost sm", href: "#/projects" }, "Projects"));
  const n = p.records?.length;
  return h("div", { class: `project-bar${narrowOnly ? " narrow-only" : ""}`, role: "note", "aria-label": `Project: ${p.name}` },
    h("span", { class: "project-bar-label" }, "Project"),
    h("a", { class: "project-bar-name", href: `#/p/${p.id}/${p.step || "protocol"}`, title: p.name }, p.name),
    h("span", { class: "project-bar-note" }, [n != null ? `${n.toLocaleString("en")} records` : "", note].filter(Boolean).join(" · ")),
    h("a", { class: "btn ghost sm", href: "#/projects" }, "Switch project"));
}

// Guided pages: when a step needs input from an earlier step, show what to do first (with a button there) instead of
// empty tables and buttons that do nothing; a part that needs input on this page shows as a greyed "next" line.
export function needsFirst(text, href, label) {
  return h("section", { class: "card needs-first" }, h("p", {}, text), href && h("a", { class: "btn primary", href }, label));
}
export function laterLine(title, why) {
  return h("div", { class: "proto-later" }, h("span", { class: "proto-later-dot", "aria-hidden": "true" }), h("span", {}, h("strong", {}, title), ` · ${why}`));
}

// Tabs for a long step page: one part at a time (as on the search page). tabs: [[id, label, check?]]; a tab with a
// check carries the same yellow/green mark as the "Done when" list, and clicking that item opens the tab (app.js
// goToCheck). The open tab is remembered per page for the session; `first` is used until the user picks one.
export function stepTabs(key, tabs, first) {
  const panes = {}, buttons = {};
  let tab = sessionStorage.getItem(key) || first;
  const show = id => {
    tab = panes[id] ? id : tabs[0][0];
    for (const [k, el] of Object.entries(panes)) el.hidden = k !== tab;
    for (const [k, el] of Object.entries(buttons)) { el.classList.toggle("on", k === tab); el.setAttribute("aria-selected", String(k === tab)); }
  };
  const bar = h("div", { class: "step-tabs", role: "tablist" }, tabs.map(([id, label, check], i) => (buttons[id] = h("button", { role: "tab", "data-tab": id,
    onclick: () => { sessionStorage.setItem(key, id); show(id); } },
    check !== undefined ? h("span", { class: "check-mark", "data-check": String(check), "aria-hidden": "true" }) : h("span", { class: "step-tab-n" }, String(i + 1)), label))));
  const pane = id => (panes[id] = h("div", { class: "step-pane", "data-tab-pane": id, role: "tabpanel" }));
  return { bar, pane, open: () => show(tab) };
}
