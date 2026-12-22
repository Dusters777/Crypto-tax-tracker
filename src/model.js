// Works everything out from what's stored: yearly results, form lines, the list of things to check, and wallet balances.
import { classify, toSteps, pkey } from "./classify.js";
import { run, box, yearOf, ymd } from "./engine.js";
import { coin } from "./assets.js";
import { LINE } from "./lines.js";
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100, sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
export const usdate = (ts, tz) => { const [y, m, d] = ymd(ts, tz).split("-"); return `${m}/${d}/${y}`; };
export const qty = (q) => { const s = q.toFixed(q >= 1000 ? 4 : 8).replace(/\.?0+$/, ""); return s === "0" ? q.toPrecision(3) : s; };
export function compute(st) {
  const price = (a, ts) => st.prices[pkey(a, ts)] ?? null, c = classify(st, price), res = run(toSteps(c), st.tz), W = new Map(st.wallets.map((w) => [w.id, w])), info = (p) => W.get(p.replace(/\/away$/, "")), evs = new Map(c.evs.map((e) => [e.id, e]));
  const years = {}; for (const r of res.rows) (years[yearOf(r.sold, st.tz)] ||= 1); for (const r of res.income) (years[yearOf(r.ts, st.tz)] ||= 1);
  const M = { ...c, res, W, ev: evs, info, tz: st.tz, st }; M.years = Object.keys(years).map(Number).sort();
  M.year = (y) => (M["y" + y] ||= yearly(M, y)); return M;
}
// The lines that go on Form 8949, rounded to cents. Totals everywhere in the app come from these, so they always match the form.
function yearly(M, year) {
  const { st, res, info, tz } = M, set = st.set, g = new Map(); let dropped = 0;
  for (const r of res.rows) {
    if (yearOf(r.sold, tz) !== year) continue; const fee = r.why === "Network fee" || r.why === "Transfer fee", b = box(r, info, tz), sold = usdate(r.sold, tz), acq = r.acq == null ? "Unknown" : usdate(r.acq, tz);
    const k = fee ? ["fee", r.a, b, sold, r.flag === "none"].join("|") : [r.ev, r.a, b, acq, r.why, r.pool].join("|"), o = g.get(k);
    if (o) { o.q += r.q; o.usd += r.usd; o.cost += r.cost; o.n++; if (o.acq !== acq) o.acq = "VARIOUS"; if (r.flag) o.flag = o.flag === "none" ? "none" : r.flag; } else g.set(k, { a: r.a, q: r.q, usd: r.usd, cost: r.cost, acq, sold, ts: r.sold, box: b, long: r.long, pool: r.pool, ev: r.ev, why: r.why, flag: r.flag, n: 1, fee, hash: M.ev.get(r.ev)?.hash || M.ev.get(r.ev)?.hashOut || "" });
  }
  const rows = []; for (const o of g.values()) { o.usd = r2(o.usd); o.cost = r2(o.cost); o.gain = r2(o.usd - o.cost); if (o.fee && o.n > 1) o.hash = ""; if (o.usd === 0 && o.cost === 0) dropped++; else { const k = coin(st.reg, o.a); o.sym = k.sym; o.desc = `${qty(o.q)} ${k.sym}${o.fee ? " (network fees)" : ""}`; rows.push(o); } }
  rows.sort((a, b) => a.ts - b.ts || a.desc.localeCompare(b.desc));
  const income = res.income.filter((r) => yearOf(r.ts, tz) === year).map((r) => ({ ...r, usd: r2(r.usd), sym: coin(st.reg, r.a).sym })), s = rows.filter((r) => !r.long), l = rows.filter((r) => r.long), C = st.carry?.[year] || {}, cs = Math.abs(C.st || 0), cl = Math.abs(C.lt || 0);
  const stg = r2(sum(s, (r) => r.gain)), ltg = r2(sum(l, (r) => r.gain)), inc = r2(sum(income, (r) => r.usd)), ns = r2(stg - cs), nl = r2(ltg - cl), all = r2(ns + nl), limit = set.limit || 3000, ded = all < 0 ? -Math.min(limit, -all) : 0;
  const taxS = ns > 0 ? Math.max(0, ns + Math.min(0, nl)) : 0, taxL = nl > 0 ? Math.max(0, nl + Math.min(0, ns)) : 0, lines = {}; for (const r of rows) { const o = (lines[r.box] ||= { box: r.box, line: LINE[r.box], long: r.long, n: 0, usd: 0, cost: 0, gain: 0 }); o.n++; o.usd = r2(o.usd + r.usd); o.cost = r2(o.cost + r.cost); o.gain = r2(o.gain + r.gain); }
  // what's left to carry forward keeps its short-term or long-term kind; the yearly deduction uses short-term losses first
  let ks = Math.min(0, ns), kl = Math.min(0, nl); if (all < 0) { if (ns > 0) kl += ns; if (nl > 0) ks += nl; const d = Math.min(-ded, -ks); ks += d; kl += -ded - d; } else ks = kl = 0;
  const fed = taxS * set.st + taxL * set.lt + (inc + ded) * set.st;
  return { year, rows, income, dropped, st: stg, lt: ltg, net: r2(stg + ltg), inc, usd: r2(sum(rows, (r) => r.usd)), cost: r2(sum(rows, (r) => r.cost)), ns, nl, all, ded, cs, cl, limit, lines: Object.values(lines).sort((a, b) => (a.long - b.long) || a.box.localeCompare(b.box)), carryOut: { st: r2(-ks), lt: r2(-kl) }, fed: r2(fed), state: r2((Math.max(0, all) + inc) * (set.state || 0)), final: r2(stg + ltg + inc), warn: review(M, year) };
}
// Everything that still needs an answer, with the largest possible effect on this year first
function review(M, year) {
  const { st, tz, evs, res } = M, inYear = (ts) => yearOf(ts, tz) === year, out = [], uses = new Map(), none = new Map(), okd = st.sure || {};
  for (const r of res.rows) if (inYear(r.sold)) { if (r.flag === "unknown" && r.lotEv) uses.set(r.lotEv, (uses.get(r.lotEv) || 0) + r.usd); if (r.flag === "none" || (r.flag === "unknown" && r.how === "?")) { const k = r.pool + "|" + r.a, o = none.get(k) || { pool: r.pool, a: r.a, usd: 0, q: 0, evs: [] }; o.usd += r.usd; o.q += r.q; if (!o.evs.includes(r.ev)) o.evs.push(r.ev); none.set(k, o); } }
  for (const e of evs) {
    const y = inYear(e.ts), hush = okd[e.id];
    if (e.type === "unknownin" && !hush && (e.fmv == null || e.fmv >= 1)) out.push({ kind: "in", e, usd: uses.get(e.id) || 0, y });
    if ((e.type === "own" || e.type === "gift") && e.in?.length && e.edit?.usd == null && !hush && uses.get(e.id)) out.push({ kind: "cost", e, usd: uses.get(e.id), y });
    if (e.type === "unknownout" && !hush && (e.fmv == null || e.fmv >= 1)) out.push({ kind: "out", e, usd: y ? e.fmv || 0 : 0, y });
    if (e.flags?.includes("noprice") && !hush) out.push({ kind: "price", e, usd: y ? 1e-3 : 0, y });
    if (e.flags?.includes("gap") && !hush) out.push({ kind: "gap", e, usd: y ? Math.abs((e.vi.v || 0) - (e.vo.v || 0)) : 0, y });
    if (e.flags?.includes("guess") && !hush) out.push({ kind: "guess", e, usd: y ? e.val : 0, y });
    if (e.flags?.includes("parked") && !hush && e.fmv >= 1) out.push({ kind: "park", e, usd: 0, y });
  }
  for (const o of none.values()) if (o.usd >= 1 && !okd["none|" + o.pool + "|" + o.a]) out.push({ kind: "short", ...o, y: true });
  return out.sort((a, b) => b.usd - a.usd || b.e?.ts - a.e?.ts || 0);
}
// Adds up what each wallet should hold and compares it with the real balance on the network
export function balances(st, w) {
  if (!w.bal) return null; const out = []; for (const [a, real] of Object.entries(w.bal)) { let t = 0; for (const e of st.events[w.id] || []) { for (const x of e.in) if (x.a === a) t += x.q; for (const x of e.out) if (x.a === a) t -= x.q; if (e.fee?.a === a) t -= e.fee.q; } const off = real - t; out.push({ a, real, mine: t, off, ok: Math.abs(off) <= Math.max(1e-6, Math.abs(real) * 1e-6, a === "SOL" ? 0.05 : 0) }); } return out;
}
export function holdings(M, now = {}) {
  const by = new Map(); for (const h of M.res.held) { const o = by.get(h.a) || { a: h.a, ...pick(coin(M.st.reg, h.a)), q: 0, cost: 0, lots: [] }; o.q += h.q; o.cost += h.cost; o.lots.push(h); by.set(h.a, o); }
  const l = [...by.values()].filter((o) => o.q > 1e-9); for (const o of l) { o.now = now[o.a] ?? null; o.value = o.now == null ? null : o.now * o.q; o.gain = o.value == null ? null : o.value - o.cost; o.lots.sort((a, b) => a.ts - b.ts); } return l.sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));
}
const pick = ({ sym, name }) => ({ sym, name });
