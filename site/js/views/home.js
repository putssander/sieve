import { h, pickFile, toast, download, fmt } from "../util.js";
import { listProjects, emptyProject, saveProject, importProject, deleteProject, exportProject, loadProject, updateProjectFromFile, setupDifferences } from "../store.js";
import { card, btn, help, table, row } from "../ui.js";
import { STEPS } from "../app.js";
import { pickDocument, setPending } from "./docload.js";
import { disclosure } from "../disclosure.js";
import { stageIcon } from "../icons.js";
import { openExample, startScan, pickScanExample } from "./example.js";
import { platformStrip } from "../brand.js";
import { reviewStarter } from "./review-start.js";
import { applyReviewPlan } from "../review-plan.js";
import { supportsBand } from "./supports.js";

let destroyStarter;
export function cleanup() { destroyStarter?.(); destroyStarter = null; }

export async function render(m, ctx) {
  cleanup();
  const projects = await listProjects();
  const overview = h("section", { class: "workflow-overview home-workflow" },
    h("div", { class: "section-heading" }, h("div", {}, h("h2", {}, "The eight steps of a review"), h("p", { class: "muted" }, "Open any step to see what you do there, before you start.")),
      row(h("a", { class: "btn ghost sm", href: "#/tools", title: "Deduplicate, set reviews aside, prioritised screening, citation search: each on its own, no project needed" }, "Review tools"), btn("Try an example", () => openExample(ctx, "protocol"), "ghost sm"), btn([stageIcon("scan"), "See an example scan"], () => pickScanExample(ctx), "ghost sm"))),
    h("nav", { class: "pipeline", "aria-label": "Explore the eight steps" }, STEPS.map(s => h("a", { class: "pstep", href: `#/guide/${s.id}`, title: `${s.n}. ${s.label}: ${s.sub}` },
      stageIcon(s.id), h("span", {}, h("b", {}, s.label), h("small", {}, s.sub))))));
  const starter = reviewStarter({ home: true, resumeHref: projects.length ? `#/p/${projects[0].id}/protocol` : "",
    onStart: async draft => {
      const p = emptyProject(draft.question.length > 90 ? draft.question.slice(0, 87).trim() + "…" : draft.question);
      applyReviewPlan(p.protocol, draft);
      await saveProject(p);
      ctx.go(`#/p/${p.id}/protocol`);
    },
    onScan: draft => startScan(ctx, draft, draft.exampleId || null) });
  destroyStarter = starter.destroy;
  m.append(starter.el, supportsBand(ctx, { onType: starter.selectType }), overview);

  const { list, demos } = await projectsParts(ctx, projects);
  const projectsPanel = disclosure("folder", `Your projects (${projects.length})`, "", list);
  if (demos) projectsPanel.lastElementChild.append(demos);
  m.append(h("div", { class: "home-bottom-row" }, projectsPanel, platformStrip()));
}

// The project list (new, from a document, import; open, export, delete) and the local example projects.
async function projectsParts(ctx, projects) {
  const createProject = async () => {
    const name = prompt("Name of the review", "My review");
    if (!name) return;
    const p = emptyProject(name);
    await saveProject(p);
    ctx.go(`#/p/${p.id}/protocol`);
  };
  const list = card(null,
    row(btn("New project", createProject, "primary"),
    btn("New project from a document…", async () => {
      try {
        const a = await pickDocument();
        if (!a) return;
        const p = emptyProject(a.name.replace(/\.(docx|pdf|txt|md)$/i, ""));
        await saveProject(p);
        setPending(p.id, a);
        ctx.go(`#/p/${p.id}/protocol`);
      } catch (e) { toast(e.message, "err"); }
    }),
    btn("Import project file", async () => {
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
    })),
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
