// Working with others in step 6: either one second reviewer (team.js: a blind copy for one person), or a team that
// divides the records (teamplan.js): each person gets a package with only their records, works blind, and sends
// their decisions back; agreed decisions are adopted, disagreements resolved, κ shown per pair.
import { h, clear, toast, download, pickFile, fmt } from "../util.js";
import { card, btn, help, row, badge, table, select } from "../ui.js";
import { saveProject, getText, putText } from "../store.js";
import { blindCopy, isBlindCopy } from "../team.js";
import { makePlan, planStatus, adoptAgreed, resolveConflict, YOU } from "../teamplan.js";
import { secondReviewerCard } from "./team.js";
import { downloadSheet, importReturned } from "./teamfiles.js";
import { dbadge } from "./screening.js";

const MODES = [
  ["split", "Each record by one person", "Divides the records: fastest. Single screening misses more studies, so most guidance asks for two people at least on a sample."],
  ["double", "Two people per record", "Dual independent screening (MECIR C39; JBI Manual 10.2.6). Pairs rotate, so every pair shares records and gets a κ."],
  ["sample", "Two people on a sample, then one", "Rapid reviews: two people on e.g. 20% and agreement checked; with κ ≥ 0.8, one person on the rest (Cochrane rapid review guidance rec. 9)."],
];
const fmtK = k => (k === null || k === undefined ? "–" : (Math.round(k * 100) / 100).toFixed(2));
const slugName = n => n.replace(/\W+/g, "-").toLowerCase();

// The card on the screening page. kind: "screening" | "screening_ft"; rids: the records of this stage.
export function peopleCard(ctx, { kind, rids, page = "screening", secondTasks, secondOpts }) {
  const p = ctx.project;
  if (isBlindCopy(p)) return null;
  const plan = p.team?.plans?.[kind];
  const key = `people-mode:${p.id}:${kind}`;
  const choice = sessionStorage.getItem(key) || (plan ? "team" : "second");
  const pick = v => { sessionStorage.setItem(key, v); ctx.rerender(); };
  const tabs = row(h("span", { class: "muted small" }, "Who else works on this:"),
    btn("One second reviewer", () => pick("second"), choice === "second" ? "on sm" : "sm"),
    btn("A team: divide the records", () => pick("team"), choice === "team" ? "on sm" : "sm"));
  if (choice === "second") {
    const c = secondReviewerCard(ctx, secondTasks, secondOpts);
    c?.querySelector("h3")?.after(tabs);
    return c;
  }
  return card("Working with a team", tabs, plan ? planView(ctx, plan, kind, page) : planForm(ctx, kind, rids, page));
}

// Step 1: who, how, and only the undecided records (or all).
function planForm(ctx, kind, rids, page) {
  const p = ctx.project, layer = kind === "screening_ft" ? "human_ft" : "human";
  const st = { names: "", me: true, mode: "double", pct: 20, onlyOpen: true };
  const preview = h("div", { class: "team-preview" });
  const pool = () => (st.onlyOpen ? rids.filter(rid => !p.screening[layer]?.[rid]?.decision) : rids);
  const members = () => [...(st.me ? [YOU] : []), ...st.names.split(/[,;\n]+/).map(s => s.trim()).filter(s => s && s.toLowerCase() !== YOU)];
  const draw = () => {
    clear(preview);
    try {
      const pl = makePlan(pool(), members(), { kind, mode: st.mode, pct: st.pct });
      preview.append(h("p", {}, h("strong", {}, `${fmt(pool().length)} records: `),
        pl.members.map((m, i) => h("span", {}, i ? " · " : "", h("strong", {}, m === YOU ? "you" : m), ` ${fmt(pl.assign[m].length)}`))));
    } catch (e) { preview.append(h("p", { class: "muted small" }, e.message)); }
  };
  const modeHelp = h("p", { class: "muted small" });
  const setMode = v => { st.mode = v; modeHelp.textContent = MODES.find(x => x[0] === v)[2]; pctBox.hidden = v !== "sample"; draw(); };
  const pctBox = h("label", { class: "small", hidden: true }, "Sample ", h("input", { type: "number", min: 5, max: 100, value: st.pct, style: { width: "70px" }, oninput: e => { st.pct = Number(e.target.value) || 20; draw(); } }), " % by two people");
  const form = h("div", { class: "team-form" },
    h("label", { class: "field" }, h("span", {}, h("strong", {}, "1. "), "Names of the people who screen with you (comma-separated)"),
      h("input", { placeholder: "e.g. Anna, Ben, Chen", oninput: e => { st.names = e.target.value; draw(); } })),
    h("label", { class: "check small" }, h("input", { type: "checkbox", checked: true, onchange: e => { st.me = e.target.checked; draw(); } }), " I screen a share too"),
    h("div", { class: "field" }, h("span", {}, h("strong", {}, "2. "), "How to divide"),
      select(st.mode, MODES.map(([v, l]) => [v, l]), setMode, { "aria-label": "How to divide" }), modeHelp, pctBox),
    h("label", { class: "check small" }, h("input", { type: "checkbox", checked: true, onchange: e => { st.onlyOpen = e.target.checked; draw(); } }), " only records nobody has decided yet"),
    preview,
    row(btn("3. Make the plan", () => {
      try {
        const plan = makePlan(pool(), members(), { kind, mode: st.mode, pct: st.pct });
        ((p.team ||= {}).plans ||= {})[kind] = plan;
        ctx.save(); toast("Plan made: now hand out the packages"); ctx.rerender();
      } catch (e) { toast(e.message, "warn"); }
    }, "primary")));
  setMode(st.mode);
  return h("div", {}, help("Everyone works blind on their own records: they do not see each other's decisions or AI suggestions. Each person gets a package (a file, or a copy on this computer) with only their records; their decisions come back as a small file."), form);
}

// Step 2-4: hand out packages, collect decisions, adopt agreements and resolve conflicts.
function planView(ctx, plan, kind, page) {
  const p = ctx.project, layer = kind === "screening_ft" ? "human_ft" : "human";
  const st = planStatus(p, plan);
  const tasksFor = m => ({ [kind]: plan.assign[m], page, team: { mode: plan.mode, members: plan.members.length } });
  const pkg = async (m, here, withTexts) => {
    const copy = blindCopy(p, m, tasksFor(m), { only: plan.assign[m] });
    if (here) {
      for (const rid of Object.keys(copy.fulltext || {})) { const t = await getText(p.id, rid); if (t) await putText(copy.id, rid, t); }
      await saveProject(copy);
      (p.team.copies ||= []).push({ id: copy.id, reviewer: m, date: copy.team.origin.date });
      await ctx.save(true);
      toast(`Copy for ${m} made: it opens now.`, "ok"); ctx.go(`#/p/${copy.id}/${page}`); return;
    }
    if (withTexts) for (const rid of Object.keys(copy.fulltext || {})) copy.fulltext[rid].text = await getText(p.id, rid);
    download(`${p.id}-${kind}-${slugName(m)}.json`, JSON.stringify(copy, null, 1));
  };
  const texts = h("input", { type: "checkbox" });
  const people = table([
    { label: "Person", render: m => h("strong", {}, m === YOU ? "you (in this project)" : m) },
    { label: "Records", cls: "num", render: m => fmt(st.per[m].assigned) },
    { label: "Decided", render: m => { const x = st.per[m]; return badge(`${x.decided} of ${x.assigned}`, x.decided === x.assigned ? "ok" : x.decided ? "warn" : ""); } },
    { label: "Package", render: m => m === YOU ? h("span", { class: "muted small" }, "screen in the table above") : row(
      btn("Excel sheet", () => downloadSheet(p, m, plan.assign[m], kind), "sm"),
      btn("Sieve copy (.json)", () => pkg(m, false, texts.checked), "ghost sm"),
      btn("Open here", () => pkg(m, true), "ghost sm")) },
  ], plan.members);
  const importBtn = btn("Import returned sheets or files (several at once)", async () => {
    const files = await pickFile(".xlsx,.xls,.csv,.json", true);
    if (!files?.length) return;
    const msgs = await importReturned(p, files, { kind, members: plan.members });
    ctx.save(); toast(msgs.join(" · ")); ctx.rerender();
  }, "primary");
  const out = [
    h("p", { class: "small" }, h("strong", {}, MODES.find(x => x[0] === plan.mode)[1]), plan.mode === "sample" ? ` (${plan.pct}%)` : "", ` · made ${plan.date} · ${fmt(st.rows.length)} records`),
    h("h4", {}, "Hand out the packages"),
    people,
    help("Excel sheet: for people who screen in Excel (a Decision and Reason column per record, the criteria and instructions in a second sheet). Sieve copy: for people who use Sieve, with the record view, highlights and shortcuts. Open here: a copy on this computer."),
    row(h("label", { class: "check small" }, texts, " include full texts in Sieve copies (team only: often copyrighted)")),
    h("h4", {}, "Collect the decisions"),
    row(importBtn, h("span", { class: "muted small" }, `${st.waiting} records still waiting for someone`)),
  ];
  if (st.pairK.length) out.push(h("p", { class: "small" }, "Agreement per pair: ", st.pairK.map((k, i) => h("span", {}, i ? " · " : "",
    badge(`${k.a === YOU ? "you" : k.a} + ${k.b === YOU ? "you" : k.b}: κ ${fmtK(k.kappa)} (${k.n} records, ${k.disagree} disagree)`, k.kappa === null ? "" : k.kappa >= 0.8 ? "ok" : "warn"))),
    plan.mode === "sample" ? help("Rapid reviews: continue with one person per record only when κ ≥ 0.8; otherwise screen more records with two people.") : null));
  if (st.agree) out.push(row(btn(`Adopt ${st.agree} decision${st.agree === 1 ? "" : "s"} that are complete${plan.mode === "split" ? "" : " and agree"}`, () => {
    const n = adoptAgreed(p, plan); ctx.save(); toast(`${n} decisions adopted into the project`); ctx.rerender();
  }, "primary"), h("span", { class: "muted small" }, "they become the project's decisions, with who decided")));
  const conflicts = st.rows.filter(r => r.state === "conflict");
  if (conflicts.length) out.push(h("h4", {}, `Resolve ${conflicts.length} disagreement${conflicts.length === 1 ? "" : "s"}`), table([
    { label: "Record", cls: "title", render: r => { const rec = p.records.find(x => x.rid === r.rid); return h("span", {}, h("strong", {}, r.rid), ` ${String(rec?.title || "").slice(0, 90)}`); } },
    ...[0, 1].map(i => ({ label: i ? "Second" : "First", render: r => r.who[i] ? h("span", {}, h("span", { class: "muted small" }, `${r.who[i] === YOU ? "you" : r.who[i]}: `), dbadge(r.ds[i])) : "" })),
    { label: "Consensus", render: r => row(...["Include", "Exclude", "Unclear"].map(d => btn(d, () => { resolveConflict(p, plan, r.rid, d); ctx.save(); ctx.rerender(); }, "sm"))) },
  ], conflicts, { limit: 200 }), help("Discuss each one (or ask a third person) and record the consensus; everyone's original decision is kept."));
  if (!st.waiting && !st.agree && !conflicts.length) out.push(h("p", { class: "badge ok" }, "Every record in the plan has its final decision."));
  out.push(row(h("span", { class: "spacer" }), btn("Start a new plan", () => {
    if (!confirm("Remove this plan? Decisions already adopted or returned stay in the project.")) return;
    delete p.team.plans[kind]; ctx.save(); ctx.rerender();
  }, "ghost sm")));
  return h("div", {}, ...out);
}
