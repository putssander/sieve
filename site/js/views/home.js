import { h, pickFile, toast, download, fmt } from "../util.js";
import { listProjects, emptyProject, saveProject, importProject, deleteProject, exportProject, loadProject, updateProjectFromFile, setupDifferences } from "../store.js";
import { card, btn, help, table, row } from "../ui.js";
import { STEPS } from "../app.js";
import { pickDocument, setPending } from "./docload.js";
import { disclosure } from "../disclosure.js";
import { stageIcon } from "../icons.js";
import { openExample, startScan, pickScanExample } from "./example.js";
import { reviewStarter } from "./review-start.js";
import { applyReviewPlan } from "../review-plan.js";
import { supportsBand } from "./supports.js";

let destroyStarter;
export function cleanup() { destroyStarter?.(); destroyStarter = null; }

// Likely questions, short answers, and where to read more. Every claim here is one the linked page makes and sources.
const FAQ = [
  ["Do I need AI or an API key?", "No, every step works by hand. For AI help: copy-paste with ChatGPT or Claude (no key), an API key, or a local model (Ollama, LM Studio).",
    [["#/guide/options", "AI, tokens & local tools"]]],
  ["Can I trust what the AI says?", "You check it: every AI judgement comes with a quote found word for word in the paper, and you make every decision.",
    [["#/methods", "Methods & guidance"]]],
  ["Where is my data?", "In this browser; nothing is uploaded. A cloud model receives only the text you send it. Download the project file as a backup.",
    [["#/guide/options", "Files, backups & privacy"]]],
  ["What is the scientific basis?", "Each step follows and cites published guidance: Cochrane Handbook and MECIR, PRISMA 2020, JBI. Sieve itself is new (2026) and not yet validated in published studies; a reproduction study is under way.",
    [["#/methods", "Methods & guidance"], ["#/tests", "Test results"]]],
  ["How does it compare with other tools?", "Free, builds and tests the search, and checks every AI quote in the paper. Newer, with no shared online project and no helpdesk. The table shows every step per tool.",
    [["#/compare", "How Sieve compares"]]],
  ["Can I keep using my own tools?", "Yes. Every step reads and writes standard files (RIS, CSV, Excel), so you can do one step here and the rest in EndNote, Rayyan, Covidence or ASReview.",
    [["#/formats", "Integrations & formats"]]],
  ["Can I work with a co-reviewer?", "Yes, by exchanging files: a blind copy for the second reviewer, then agreement (κ) and consensus. There is no shared live project.",
    [["#/guide/screening", "The screening step"]]],
];

export async function render(m, ctx) {
  cleanup();
  const projects = await listProjects();
  let explore;
  const starter = reviewStarter({ home: true, heroAside: homeProjects(ctx, projects), onCompare: type => explore.showType(type),
    onStart: async draft => {
      const p = emptyProject(draft.question.length > 90 ? draft.question.slice(0, 87).trim() + "…" : draft.question);
      applyReviewPlan(p.protocol, draft);
      await saveProject(p);
      ctx.go(`#/p/${p.id}/protocol`);
    },
    onScan: draft => startScan(ctx, draft, draft.exampleId || null) });
  destroyStarter = starter.destroy;

  const overview = h("section", { class: "workflow-overview home-workflow" },
    h("div", { class: "section-heading" }, h("div", {}, h("h2", {}, "The eight steps of a review"), h("p", { class: "muted" }, "Open a step to see what you do there.")),
      row(btn("Try an example project", () => openExample(ctx, "protocol"), "ghost sm"), btn([stageIcon("scan"), "See an example scan"], () => pickScanExample(ctx), "ghost sm"))),
    h("nav", { class: "pipeline", "aria-label": "Explore the eight steps" }, STEPS.map(s => h("a", { class: "pstep", href: `#/guide/${s.id}`, title: `${s.n}. ${s.label}: ${s.sub}` },
      h("span", { class: "pstep-top" }, stageIcon(s.id), h("span", { class: "pstep-n", "aria-hidden": "true" }, s.n)), h("span", {}, h("b", {}, s.label), h("small", {}, s.sub))))));

  const faq = h("section", { class: "home-faq", "aria-labelledby": "faq-title" },
    h("div", { class: "section-heading" }, h("div", {}, h("h2", { id: "faq-title" }, "Frequently asked questions"))),
    // two columns of their own, so opening an answer moves only the questions under it
    h("div", { class: "faq-list" }, [FAQ.slice(0, Math.ceil(FAQ.length / 2)), FAQ.slice(Math.ceil(FAQ.length / 2))].map(col => h("div", { class: "faq-col" },
      col.map(([q, a, links]) => h("details", { class: "faq" },
        h("summary", {}, h("span", {}, q), stageIcon("chevron")),
        h("div", { class: "faq-body" }, h("p", {}, a),
          h("p", { class: "faq-links" }, links.map(([href, label]) => h("a", { href }, label, " →"))))))))));

  explore = supportsBand({ onType: starter.selectType });
  m.append(starter.el, overview, explore.el, faq);
}

// Home, next to the question: the reviews already in this browser, most recent first, and the ways to bring one in.
// The full list (export, delete, example projects) is on #/projects.
const HOME_PROJECTS = 3;
function homeProjects(ctx, projects) {
  const bring = h("div", { class: "home-projects-actions" }, newProjectButton(ctx, "sm"), importButton(ctx, "sm", "Import project"));
  if (!projects.length) return h("section", { class: "home-projects empty", "aria-label": "Your projects" },
    h("div", { class: "home-projects-head" }, h("h2", {}, stageIcon("folder"), "Your projects")),
    h("p", { class: "muted" }, "None in this browser yet."), bring);
  return h("section", { class: "home-projects", "aria-label": "Your projects" },
    h("div", { class: "home-projects-head" }, h("h2", {}, stageIcon("folder"), "Continue a review"),
      h("a", { href: "#/projects" }, `All projects (${projects.length}) →`)),
    h("ul", { class: "home-projects-list" }, projects.slice(0, HOME_PROJECTS).map(p => h("li", {}, h("a", { href: `#/p/${p.id}/protocol` },
      h("strong", {}, p.name), h("small", {}, `${fmt(p.n)} records · ${(p.updated || "").slice(0, 10)}`), stageIcon("arrow"))))),
    bring);
}

// A blank project with a name. (From a question: the question card; from a protocol document: the projects page.)
function newProjectButton(ctx, cls = "") {
  return btn("New project", async () => {
    const name = prompt("Name of the review", "My review");
    if (!name) return;
    const p = emptyProject(name);
    await saveProject(p);
    ctx.go(`#/p/${p.id}/protocol`);
  }, cls);
}

function newFromDocumentButton(ctx, cls = "") {
  return btn("New project from a document…", async () => {
    try {
      const a = await pickDocument();
      if (!a) return;
      const p = emptyProject(a.name.replace(/\.(docx|pdf|txt|md)$/i, ""));
      await saveProject(p);
      setPending(p.id, a);
      ctx.go(`#/p/${p.id}/protocol`);
    } catch (e) { toast(e.message, "err"); }
  }, cls);
}

function importButton(ctx, cls = "", label = "Import project file") {
  return btn(label, async () => {
    const f = await pickFile(".json");
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const existing = obj.id && await loadProject(obj.id);
      let p;
      if (existing && confirm(`"${existing.name}" is already in this browser.\n\nOK = update it from this file: new records, full texts, model runs, criteria and form fields are added; your decisions, verified cells and edits are kept.\nCancel = import it as a separate copy.`)) {
        const diff = setupDifferences(existing, obj);
        const setup = diff.length > 0 && confirm(`The file's setup differs from the one in this browser:\n• ${diff.join("\n• ")}\n\nOK = take the file's setup (e.g. the team changed the extraction form). Your decisions and filled-in values stay.\nCancel = keep your setup; only new items are added.`);
        p = await updateProjectFromFile(obj, { setup });
        toast(`Updated "${p.name}": ${p.records.length} records, ${Object.keys(p.fulltext || {}).length} full texts`);
      } else p = await importProject(obj, { overwrite: false });
      ctx.go(`#/p/${p.id}/protocol`);
    }
    catch (e) { toast(e.message, "err"); }
  }, cls);
}

// The project list (new, from a document, import; open, export, delete) and the local example projects.
async function projectsParts(ctx, projects) {
  const list = card(null,
    row(newProjectButton(ctx, "primary"), newFromDocumentButton(ctx), importButton(ctx)),
    table([
      { label: "Project", render: p => h("a", { href: `#/p/${p.id}/protocol` }, p.name) },
      { label: "Records", cls: "num", render: p => fmt(p.n) },
      { label: "Updated", render: p => (p.updated || "").slice(0, 16).replace("T", " ") },
      { label: "", render: p => row(
        btn("Export", async e => { e.stopPropagation(); const full = await loadProject(p.id); download(`${p.id}.json`, await exportProject(full)); }, "sm"),
        btn("Delete", async e => { e.stopPropagation(); if (confirm(`Delete '${p.name}' from this browser?`)) { await deleteProject(p.id); ctx.rerender(); } }, "sm danger")) },
    ], projects, { empty: "Your reviews will appear here. Start fresh or bring a protocol you already have." }),
    disclosure("folder", "Importing & backing up your work", "",
    help("Have a search ticket, protocol or PICO form already? ", h("strong", {}, "New project from a document"),
      " fills in the question, PICO, known articles and search tables, and the assistant drafts the rest (copy-paste, no key needed)."),
    help("Projects save in this browser. Export a project file to back up your work or share it with a co-reviewer.")));
  // Demo projects are generated locally by `python -m sieve build-demo`.
  let demos = [];
  try { const r = await fetch("demo/index.json", { cache: "no-store" }); if (r.ok) demos = await r.json(); } catch { /* none */ }
  const demoEl = !demos.length ? null : disclosure("fulltext", "More example projects", "Explore with sample data",
    help("Opening a demo copies it into your browser; you can change it freely."),
    demos.map(d => h("div", { class: "route" }, h("h4", {}, d.name), h("p", { class: "muted" }, d.description),
      btn("Open demo", async () => {
        const had = d.id && await loadProject(d.id);   // already here: open it, never overwrite the work done in it
        const p = had || await importProject(await (await fetch(`demo/${d.file}`, { cache: "no-store" })).json());
        toast(had ? `${p.name} is already in this browser: opened it` : `Loaded ${p.name}`);
        ctx.go(`#/p/${p.id}/${p.search.blocks.length ? "search" : "screening"}`);
      }, "primary"))));
  return { list, demos: demoEl };
}

// #/projects: the projects in this browser, first thing on the page (where "Switch project" leads).
export async function renderProjects(m, ctx) {
  const projects = await listProjects();
  m.append(h("header", { class: "page-head" }, h("div", { class: "kicker" }, "Saved in this browser"), h("h1", {}, "Your projects")));
  const { list, demos } = await projectsParts(ctx, projects);
  m.append(list);
  if (demos) m.append(demos);
  m.append(help("Starting a new review from a question? ", h("a", { href: "#/" }, "Start page"), "."));
}
