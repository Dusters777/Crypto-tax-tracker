// Turns raw wallet events into tax events: what was a swap, what was only a move between your own wallets,
// and what still needs an answer from you.
import { coin, MAJOR, STABLE, FIAT, COINS } from "./assets.js";
const H = 3600;
export const pkey = (a, ts) => a + "|" + Math.round(ts / 600) * 600;
const SAME = { MATIC: "POL" };                         // renamed coins: the swap from old to new isn't a sale
const CASH = (a) => a === "USD";
const PARK = /^(stake|deposit|supply|lock|enter|delegate|createLock|0xa694fc3a|0xb6b55f25)/i;
const sum = (l, f) => l.reduce((t, x) => t + f(x), 0);
export const IN_TYPES = { buy: "Bought with money", income: "Income: reward, airdrop, interest or pay", own: "Came from my own wallet or account", gift: "Gift I was given", ignore: "Ignore: spam or not mine" };
export const OUT_TYPES = { own: "Went to my own wallet or account", sell: "Sold or paid for something", giftout: "Gift or donation", park: "Staked, lent or in a pool. Still mine", lost: "Lost or stolen", ignore: "Ignore: spam or not mine" };
export const BOTH_TYPES = { swap: "Swap", same: "Same coin in a new form. Not a sale", ignore: "Ignore: spam or not mine" };

// Adds up what each transaction did to each coin
function net(e, alias) {
  const m = new Map(), id = (a) => alias[a] || a;
  const put = (x, s) => { const k = (x.w || e.w) + "\u0001" + id(x.a), o = m.get(k) || { a: id(x.a), w: x.w || e.w, d: 0, gross: 0, cp: "", usd: 0, hasUsd: false }; o.d += s * x.q; o.gross += x.q; if (x.cp) o.cp = x.cp; if (x.usd != null) { o.usd += x.usd; o.hasUsd = true; } m.set(k, o); };
  for (const x of e.in) put(x, 1); for (const x of e.out) put(x, -1);
  const i = [], o = [];
  for (const x of m.values()) { if (Math.abs(x.d) <= x.gross * 1e-9) continue; (x.d > 0 ? i : o).push({ a: x.a, q: Math.abs(x.d), w: x.w, cp: x.cp, ...(x.hasUsd ? { usd: x.usd } : {}) }); }
  return { in: i, out: o };
}
const feeCap = { BTC: 0.003, ETH: 0.05, BNB: 0.03, XRP: 3, XLM: 5, ADA: 5, DOT: 2, XDC: 5, DAG: 50, SOL: 0.1, USDC: 30, USDT: 60, XCN: 5000, LTC: 0.05, DOGE: 10, LINK: 3 };

export function classify(st, price = () => null) {
  const wallets = new Map(st.wallets.map((w) => [w.id, w])), alias = st.alias || {}, edits = st.edits || {}, reg = st.reg || {};
  const L = [], byId = new Map();
  for (const w of st.wallets) for (const e of st.events[w.id] || []) { const n = net(e, alias), x = { ...e, w: w.id, in: n.in, out: n.out, fee: e.fee ? { ...e.fee, a: alias[e.fee.a] || e.fee.a, w: w.id } : null, flags: [], ids: [e.id] }; L.push(x); byId.set(x.id, x); }
  L.sort((a, b) => a.ts - b.ts);
  const val = (x, ts) => { if (x.usd != null) return x.usd; if (CASH(x.a)) return x.q; const p = price(x.a, ts); return p == null ? null : p * x.q; };
  const dead = new Set(), kill = (x, why) => { dead.add(x.id); x.type = "skip"; x.why = why; };

  // 1. The same transaction read twice: once from an address and once from a wallet file
  const chainBy = new Map(); for (const x of L) if (x.hash && !x.file) { const k = x.hash.toLowerCase(); (chainBy.get(k) || chainBy.set(k, []).get(k)).push(x); }
  const twin = (hash, a, q, dir) => hash && (chainBy.get(String(hash).toLowerCase().replace(/^0x/, "0x")) || []).find((c) => !dead.has(c.id) && c[dir].some((y) => y.a === a && Math.abs(y.q - q) <= Math.max(q * 0.03, feeCap[a] || 0)));
  for (const f of L) {
    if (!f.file || !(f.hashIn || f.hashOut || f.hash)) continue;
    const o = f.out.length === 1 && twin(f.hashOut || f.hash, f.out[0].a, f.out[0].q, "out"), i = f.in.length === 1 && twin(f.hashIn || f.hash, f.in[0].a, f.in[0].q, "in");
    if (f.exchange) continue;                          // an exchange's own ledger is a different account, so both sides are real
    if (f.in.length && f.out.length) { if (o) { f.out = o.out; f.fee = o.fee; kill(o, "Counted with the swap from your wallet file"); f.ids.push(o.id); } if (i) { f.in = i.in; if (i !== o) { kill(i, "Counted with the swap from your wallet file"); f.ids.push(i.id); } } }
    else if (o || i) kill(f, "Already read from the wallet's address");
  }
  // 2. Things you joined or matched by hand
  const joinWith = (a, b, how) => { a.in = merge([...a.in, ...b.in]); a.out = merge([...a.out, ...b.out]); a.ids.push(...b.ids); a.extraFees = [...(a.extraFees || []), ...(b.fee ? [b.fee] : []), ...(b.extraFees || [])]; a.joined = how; kill(b, "Joined into one swap"); a.mine ||= b.mine; };
  for (const [p, q] of st.joins || []) { const a = byId.get(p), b = byId.get(q); if (a && b && !dead.has(a.id) && !dead.has(b.id)) joinWith(a, b, "you"); }
  // 3. Moves between your own wallets
  const moves = []; const live = () => L.filter((x) => !dead.has(x.id));
  const move = (oe, ol, ie, il, how) => { const qIn = Math.min(il.q, ol.q); moves.push({ from: oe, to: ie, pool: ol.w, dest: il.w, a: ol.a, q: ol.q, qIn, how, feeUsd: ol.q - qIn > ol.q * 1e-9 ? val({ a: ol.a, q: ol.q - qIn }, oe.ts) || 0 : 0 }); oe.out = oe.out.filter((z) => z !== ol); ie.in = ie.in.filter((z) => z !== il); if (il.q > ol.q * (1 + 1e-9) && il.q - ol.q > 1e-9) ie.in.push({ ...il, q: il.q - ol.q, usd: undefined }); (oe.moved ||= []).push({ a: ol.a, q: ol.q, to: il.w, id: ie.id }); (ie.movedIn ||= []).push({ a: il.a, q: il.q, from: ol.w, id: oe.id }); };
  for (const [p, q] of st.links || []) { const a = byId.get(p), b = byId.get(q); if (!a || !b || dead.has(a.id) || dead.has(b.id)) continue; const ol = a.out.find((x) => b.in.some((y) => y.a === x.a)); if (ol) move(a, ol, b, b.in.find((y) => y.a === ol.a), "you"); }
  for (const g of chainBy.values()) if (g.length > 1) for (const a of g) for (const b of g) if (a.w !== b.w && !dead.has(a.id) && !dead.has(b.id)) for (const ol of [...a.out]) { const il = b.in.find((y) => y.a === ol.a && y.q <= ol.q * (1 + 1e-6)); if (il && a.out.includes(ol)) move(a, ol, b, il, "same transaction"); }
  for (const f of L) if (f.exchange && f.hash && !dead.has(f.id)) for (const c of chainBy.get(f.hash.toLowerCase()) || []) { if (dead.has(c.id)) continue; if (f.out.length === 1 && !f.in.length) { const il = c.in.find((y) => y.a === f.out[0].a && y.q <= f.out[0].q * 1.000001); if (il) move(f, f.out[0], c, il, "same transaction"); } else if (f.in.length === 1 && !f.out.length) { const ol = c.out.find((y) => y.a === f.in[0].a && f.in[0].q <= y.q * 1.000001); if (ol) move(c, ol, f, f.in[0], "same transaction"); } }
  const free = (x) => !edits[x.id]?.type && !x.label && !x.failed;
  const outs = live().filter((x) => free(x) && x.out.length === 1 && !x.in.length && !CASH(x.out[0].a)), ins = live().filter((x) => free(x) && x.in.length === 1 && !x.out.length && !CASH(x.in[0].a));
  const apart = new Set((st.apart || []).map((p) => p.join("|"))), cand = [];
  const own = new Map(); for (const w of st.wallets) for (const a of [w.address, ...(w.own || [])]) if (a) own.set(a.toLowerCase(), w.id);
  { let j = 0; const si = ins; for (const o of outs) { while (j < si.length && si[j].ts < o.ts - 2 * H) j++; for (let k = j; k < si.length && si[k].ts <= o.ts + 120 * H; k++) { const i = si[k], a = o.out[0], b = i.in[0]; if (a.a !== b.a || a.w === b.w || (o.chain && o.chain === i.chain && o.hash !== i.hash) || apart.has(o.id + "|" + i.id)) continue; const lost = a.q - b.q, rel = lost / a.q; if (lost < -a.q * 1e-6 || (rel > 0.03 && lost > (feeCap[a.a] || 0)) || rel > 0.5) continue; const dt = Math.abs(i.ts - o.ts) / H; if (dt > 24 && rel > 0.005) continue; const cpw = own.get((a.cp || "").toLowerCase()); if (cpw && cpw !== b.w) continue; cand.push({ o, i, s: Math.max(0, rel) * 40 + dt / 12 }); } } }
  cand.sort((a, b) => a.s - b.s); for (const c of cand) if (c.o.out.length && c.i.in.length && !c.o.moved && !c.i.movedIn) move(c.o, c.o.out[0], c.i, c.i.in[0], "same amount, close in time");
  // 4. Swaps that arrive in a second transaction, such as swaps inside Exodus or Tangem and some DEX orders
  const lone = (d) => live().filter((x) => free(x) && !x.moved && !x.movedIn && x[d].length === 1 && !x[d === "in" ? "out" : "in"].length && !CASH(x[d][0].a));
  const so = lone("out").filter((x) => !x.exchange), si = lone("in").filter((x) => !x.exchange), pair = []; let j0 = 0;
  for (const o of so) { while (j0 < si.length && si[j0].ts < o.ts - 120) j0++; for (let k = j0; k < si.length && si[k].ts <= o.ts + 3 * H; k++) { const i = si[k], dt = i.ts - o.ts; if (o.out[0].a === i.in[0].a || apart.has(o.id + "|" + i.id)) continue; const a = val(o.out[0], o.ts), b = val(i.in[0], i.ts); if (!(a > 1) || !(b > 1)) continue; const r = b / a; if (r > 1.03 || r < 0.92) continue; pair.push({ o, i, s: Math.abs(1 - r) * 10 + dt / (3 * H) }); } }
  pair.sort((a, b) => a.s - b.s); for (const { o, i } of pair) if (!dead.has(o.id) && !dead.has(i.id) && o.in.length === 0 && i.out.length === 0) { joinWith(o, i, "guess"); }

  // 5. Give every remaining event a type
  const sent = new Set(); for (const x of L) if (x.mine || x.file) for (const y of x.out) sent.add(y.a);
  const evs = [];
  for (const x of L) {
    if (dead.has(x.id)) { evs.push(x); continue; }
    const ed = edits[x.id] || {}, i = x.in, o = x.out; x.edit = ed;
    x.feeUsd = 0; x.fees = [...(x.fee && x.fee.q > 0 ? [x.fee] : []), ...(x.extraFees || [])].map((f) => { const u = val(f, x.ts); x.feeUsd += u || 0; return { ...f, usdv: u || 0 }; });
    const ci = i.filter((y) => !CASH(y.a)), co = o.filter((y) => !CASH(y.a)), ui = sum(i.filter((y) => CASH(y.a)), (y) => y.q), uo = sum(o.filter((y) => CASH(y.a)), (y) => y.q);
    const vi = side(ci, x.ts, val), vo = side(co, x.ts, val); x.vi = vi; x.vo = vo;
    if (!ci.length && !co.length) { x.type = x.moved || x.movedIn ? "move" : x.fees.length ? "fee" : ui || uo ? "cash" : "none"; }
    else if (ci.length && co.length) {
      x.type = ed.type || (ci.length === 1 && co.length === 1 && SAME[co[0].a] === ci[0].a ? "same" : "swap");
      if (x.type === "swap") {
        // whichever side has the more dependable price sets the value of the swap
        let v = x.usd ?? null, src = "file"; if (v == null) { const pickIn = vi.v != null && (vo.v == null || vi.c >= vo.c); v = pickIn ? vi.v : vo.v; src = pickIn ? "in" : "out"; }
        x.val = ed.usd ?? v; if (x.val == null) { x.val = 0; x.flags.push("noprice"); }
        else if (ed.usd == null && vi.v != null && vo.v != null && Math.abs(vi.v - vo.v) > 0.25 * Math.max(vi.v, vo.v) && Math.max(vi.v, vo.v) > 5) x.flags.push("gap");
        if (x.joined === "guess" && !(st.sure || {})[x.id]) x.flags.push("guess");
        const byIn = src === "in" || (ed.usd != null && vi.v != null); x.got = byIn ? x.val + ui - uo : x.val; x.costIn = byIn ? x.val : x.val + uo - ui;
      }
    } else if (ci.length) {
      if (ed.type) x.type = ed.type; else if (uo > 0 || x.label === "buy") x.type = "buy"; else if (x.label === "reward" || x.label === "income") x.type = "income"; else if (x.label === "gift") x.type = "gift";
      else { const p = vi.v, unk = !COINS[ci[0].a]; x.type = unk && !x.file && (reg[ci[0].a]?.spam || p == null) && !(sent.has(ci[0].a) && !reg[ci[0].a]?.spam) ? "spam" : unk && !x.mine && p != null && p < 1 ? "spam" : "unknownin"; }
      if (x.type === "buy") { x.val = ed.usd ?? (uo > 0 ? uo : x.usd ?? vi.v); if (x.val == null) { x.val = 0; x.flags.push("noprice"); } }
      else if (x.type === "income") { x.val = ed.usd ?? x.usd ?? vi.v; if (x.val == null) { x.val = 0; x.flags.push("noprice"); } }
      else if (x.type === "own" || x.type === "gift") x.val = ed.usd ?? 0;
      else { x.val = 0; x.fmv = x.usd ?? vi.v; }
    } else {
      if (ed.type) x.type = ed.type; else if (ui > 0 || x.label === "sell") x.type = "sell"; else if (x.label === "spent") x.type = "sell"; else if (x.label === "giftout") x.type = "giftout"; else if (x.label === "lost") x.type = "lost";
      else x.type = !x.mine && !x.file && !COINS[co[0].a] && vo.v == null ? "spam" : x.mine && PARK.test(x.method || "") ? "park" : "unknownout";
      if (x.type === "park" && !ed.type) x.flags.push("parked");
      x.fmv = x.usd ?? vo.v;
      if (x.type === "sell") { x.val = ed.usd ?? (ui > 0 ? ui : x.usd ?? vo.v); if (x.val == null) { x.val = 0; x.flags.push("noprice"); } }
    }
    evs.push(x);
  }
  // 6. Coins put into staking, lending or a pool, and what came back from the same place
  const parked = new Map();
  for (const x of evs) {
    if (x.type === "park") for (const y of x.out) { const k = y.w + "\u0002" + y.a, h = parked.get(k) || { q: 0, cp: new Set() }; h.q += y.q; h.cp.add(y.cp); parked.set(k, h); }
    else if (x.type === "unknownin") { x.backs = {}; for (const y of x.in) { const h = parked.get(y.w + "\u0002" + y.a); if (h?.q > 0 && (x.mine || (y.cp && h.cp.has(y.cp)))) { x.backs[y.w + y.a] = Math.min(h.q, y.q); h.q -= x.backs[y.w + y.a]; x.type = "unpark"; } } }
  }
  return { evs, moves };
}
const merge = (l) => { const m = new Map(); for (const x of l) { const k = x.w + "|" + x.a, o = m.get(k); if (o) { o.q += x.q; o.usd = o.usd != null && x.usd != null ? o.usd + x.usd : undefined; } else m.set(k, { ...x }); } return [...m.values()]; };
const conf = (y) => (y.usd != null ? 4 : STABLE.has(y.a) || FIAT.has(y.a) ? 3 : MAJOR.has(y.a) ? 2 : 1);
function side(l, ts, val) { let v = 0, c = 9; if (!l.length) return { v: null, c: 0, each: [] }; const each = l.map((y) => { const u = val(y, ts); if (u == null) { v = null; c = 0; } else { if (v != null) v += u; c = Math.min(c, conf(y)); } return u; }); return { v, c: v == null ? 0 : c, each }; }
const shares = (l, each) => { const t = sum(each, (u) => u || 0), miss = each.some((u) => u == null); return l.map((_, i) => (t > 0 && !miss ? each[i] / t : 1 / l.length)); };

// The steps the tax engine runs
export function toSteps({ evs, moves }) {
  const S = [];
  for (const m of moves) S.push({ k: "move", ts: Math.min(m.from.ts, m.to.ts), pool: m.pool, to: m.dest, a: m.a, q: m.q, qIn: m.qIn, feeUsd: m.feeUsd, ev: m.from.id });
  for (const x of evs) {
    const c = (l) => l.filter((y) => !CASH(y.a)), I = c(x.in || []), O = c(x.out || []), base = { ts: x.ts, ev: x.id };
    if (["skip", "none", "cash", "spam", "ignore"].includes(x.type)) { if (x.fees && x.type !== "skip") fees(x, 0); continue; }
    const si = I.length ? shares(I, x.vi.each) : [], so = O.length ? shares(O, x.vo.each) : [];
    const out = (usd, why, k = "out") => O.forEach((y, i) => S.push({ k, ...base, pool: y.w, a: y.a, q: y.q, usd: usd * so[i], why })), inn = (cost, o) => I.forEach((y, i) => S.push({ k: "in", ...base, pool: y.w, a: y.a, q: y.q, cost: cost * si[i], ...o }));
    if (x.type === "swap") { out(Math.max(0, x.got - x.feeUsd), "Swap"); fees(x); inn(Math.max(0, x.costIn), { why: "Swapped" }); }
    else if (x.type === "same") { fees(x); if (O.length === 1 && I.length === 1) S.push({ k: "morph", ...base, pool: O[0].w, to: I[0].w, a: O[0].a, q: O[0].q, b: I[0].a, qIn: I[0].q }); else { out(0, "", "gone"); inn(0, { why: "Same coin", unknown: 1 }); } }
    else if (x.type === "buy") { fees(x); inn(x.val + x.feeUsd, { why: "Bought", ...(x.edit.acq ? { acq: x.edit.acq } : {}) }); }
    else if (x.type === "income") { fees(x); inn(x.val, { why: "Income", income: 1 }); }
    else if ((x.type === "own" || x.type === "gift") && I.length) { fees(x); inn(x.val, { why: x.type === "gift" ? "Gift" : "Bought earlier", ...(x.edit.acq ? { acq: x.edit.acq } : {}), ...(x.edit.usd == null ? { unknown: 1 } : {}) }); }
    else if (x.type === "unknownin") { fees(x); inn(0, { why: "Received", unknown: 1 }); }
    else if (x.type === "unpark") { fees(x); for (const y of I) { const b = x.backs[y.w + y.a] || 0; if (b > 0) S.push({ k: "move", ...base, pool: y.w + "/away", to: y.w, a: y.a, q: b, qIn: b }); if (y.q - b > 1e-12) { const v = ((x.fmv || 0) * (y.q - b)) / y.q; S.push({ k: "in", ...base, pool: y.w, a: y.a, q: y.q - b, cost: v, why: "Income", income: 1 }); } } }
    else if (x.type === "sell") { out(Math.max(0, x.val - x.feeUsd), x.label === "spent" ? "Spent" : "Sold"); fees(x); }
    else if (x.type === "park") { for (const y of O) S.push({ k: "move", ...base, pool: y.w, to: y.w + "/away", a: y.a, q: y.q, qIn: y.q }); fees(x); }
    else if (["giftout", "lost", "own", "unknownout"].includes(x.type)) { out(0, x.type, "gone"); fees(x); }
    else fees(x);
  }
  function fees(x) { for (const f of x.fees || []) if (f.q > 0 && !CASH(f.a)) S.push({ k: "out", ts: x.ts, ev: x.id, pool: f.w, a: f.a, q: f.q, usd: f.usdv, why: "Network fee" }); }
  return S;
}
// Every coin and time that needs a dollar price
export function needs(st) {
  const s = new Map(), al = st.alias || {};
  for (const w of st.wallets) for (const e of st.events[w.id] || []) for (const x of [...e.in, ...e.out, ...(e.fee ? [e.fee] : [])]) { const a = al[x.a] || x.a; if (CASH(a) || x.usd != null || !(x.q > 0) || st.reg?.[a]?.spam) continue; const p = coin(st.reg || {}, a).p; if (!p) continue; const k = pkey(a, e.ts); if (!(k in st.prices)) s.set(k, { k, a, p, ts: +k.split("|")[1] }); }
  return [...s.values()];
}
