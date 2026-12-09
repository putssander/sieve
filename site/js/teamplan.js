// Dividing work among a team (any number of people doing the same task on different records). Pure functions,
// node-tested. Guidance: two people independently for eligibility (MECIR C39; JBI Manual 10.2.6); rapid reviews: two
// people on a sample (e.g. 20%) with agreement checked, then one person (Cochrane rapid review guidance rec. 9).
//
// A plan: { kind, mode, pct, members, assign: { name: [rid] }, date }
//   kind:  "screening" (title/abstract) | "screening_ft" (full text)
//   mode:  "split"  every record by one person
//          "double" every record by two people (pairs rotate, so every pair shares records and has a κ)
//          "sample" pct% of the records by two people, the rest by one
// "you" is the project owner, who works in the project itself; everyone else works in a blind copy (team.js).
import { kappa } from "./scan.js";

export const YOU = "you";
const today = () => new Date().toISOString().slice(0, 10);
const keep = d => d === "Include" || d === "Unclear";

// Seeded shuffle (reproducible: the same records and people give the same plan).
function shuffled(arr, seed = 1) {
  let a = seed >>> 0;
  const rand = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function makePlan(rids, members, { kind = "screening", mode = "split", pct = 20, seed = 1 } = {}) {
  const people = [...new Set(members.map(m => String(m).trim()).filter(Boolean))];
  if (!people.length) throw new Error("Add at least one person");
  if (mode !== "split" && people.length < 2) throw new Error("Two people per record needs at least two people");
  const assign = Object.fromEntries(people.map(m => [m, []]));
  const order = shuffled(rids, seed);
  const nDouble = mode === "double" ? order.length : mode === "sample" ? Math.ceil(order.length * Math.min(100, Math.max(0, pct)) / 100) : 0;
  // Two people: every pair in turn, so the load is even and every pair has records in common.
  const pairs = [];
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) pairs.push([people[i], people[j]]);
  order.slice(0, nDouble).forEach((rid, k) => pairs[k % pairs.length].forEach(m => assign[m].push(rid)));
  // One person: whoever has the fewest records so far (ties in list order).
  for (const rid of order.slice(nDouble)) {
    const m = people.reduce((a, b) => (assign[b].length < assign[a].length ? b : a));
    assign[m].push(rid);
  }
  return { kind, mode, pct: mode === "sample" ? pct : undefined, members: people, assign, date: today(), seed };
}

// Who has a record in the plan.
export const assignees = (plan, rid) => plan.members.filter(m => plan.assign[m]?.includes(rid));

// A person's decision on a record: yours from the project, a teammate's from their returned decisions.
export function decisionOf(p, plan, name, rid) {
  const layer = plan.kind === "screening_ft" ? "human_ft" : "human";
  if (name === YOU) { const x = p.screening[layer]?.[rid]; return x ? x.first || x.decision : null; }
  return p.team?.reviewers?.[name]?.[plan.kind]?.[rid]?.decision || null;
}

// Per record: waiting (not everyone decided), agree, conflict, or resolved / adopted (the project has the decision).
export function planStatus(p, plan) {
  const layer = plan.kind === "screening_ft" ? "human_ft" : "human";
  const rids = [...new Set(Object.values(plan.assign).flat())];
  const rows = rids.map(rid => {
    const who = assignees(plan, rid);
    const ds = who.map(m => decisionOf(p, plan, m, rid));
    const cur = p.screening[layer]?.[rid];
    const done = ds.every(Boolean);
    const agree = done && new Set(ds.map(keep)).size === 1;
    const state = !done ? "waiting" : cur?.team_resolved || cur?.team_adopted || (cur?.decision && !who.includes(YOU)) ? "done" : who.length === 1 && who[0] === YOU ? "done" : agree ? "agree" : "conflict";
    return { rid, who, ds, state };
  });
  const per = Object.fromEntries(plan.members.map(m => [m, { assigned: plan.assign[m].length, decided: plan.assign[m].filter(rid => decisionOf(p, plan, m, rid)).length }]));
  // κ per pair, on the records both decided.
  const pairK = [];
  for (let i = 0; i < plan.members.length; i++) for (let j = i + 1; j < plan.members.length; j++) {
    const a = plan.members[i], b = plan.members[j];
    const both = rows.filter(r => r.who.includes(a) && r.who.includes(b)).map(r => [decisionOf(p, plan, a, r.rid), decisionOf(p, plan, b, r.rid)]).filter(([x, y]) => x && y);
    if (both.length) pairK.push({ a, b, n: both.length, kappa: kappa(both.map(([x, y]) => [keep(x), keep(y)])), disagree: both.filter(([x, y]) => keep(x) !== keep(y)).length });
  }
  const count = s => rows.filter(r => r.state === s).length;
  return { rows, per, pairK, waiting: count("waiting"), agree: count("agree"), conflict: count("conflict"), done: count("done") };
}

// Agreed decisions become the project's decision (never over a decision you made yourself).
export function adoptAgreed(p, plan) {
  const layer = plan.kind === "screening_ft" ? "human_ft" : "human";
  const st = planStatus(p, plan);
  let n = 0;
  for (const r of st.rows.filter(x => x.state === "agree")) {
    if (p.screening[layer][r.rid]?.decision && !r.who.includes(YOU)) continue;
    const names = r.who.filter(m => m !== YOU);
    const src = names.map(m => p.team.reviewers[m][plan.kind][r.rid]);
    const mineToo = r.who.includes(YOU) ? p.screening[layer][r.rid] : null;
    const first = mineToo || src[0];
    p.screening[layer][r.rid] = { ...(mineToo || {}), decision: mineToo?.decision || first.decision, reason: mineToo?.reason || src.find(s => s.reason)?.reason || "",
      by: r.who.join(" + "), date: today(), team_adopted: { by: r.who, mode: plan.mode, date: today() } };
    n++;
  }
  return n;
}

// A disagreement settled by discussion or a third person: the final decision, with everyone's original kept.
export function resolveConflict(p, plan, rid, decision, by = "consensus") {
  const layer = plan.kind === "screening_ft" ? "human_ft" : "human";
  const who = assignees(plan, rid);
  const cur = p.screening[layer][rid] || {};
  p.screening[layer][rid] = { ...cur, first: cur.first || cur.decision, decision, by,
    team_resolved: { by, date: today(), decisions: Object.fromEntries(who.map(m => [m, decisionOf(p, plan, m, rid)])) } };
}
