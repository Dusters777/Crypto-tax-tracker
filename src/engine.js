// The tax engine. First in, first out, kept separately for each wallet or account, as the IRS expects from 2025.
// It takes a time-ordered list of simple steps and returns every sale, split by the purchase it used up.
const EPS = 1e-9;
const tiny = (q, ref = 1) => Math.abs(q) <= Math.max(1e-12, Math.abs(ref) * EPS);
const fmts = new Map(), cache = new Map();
export function ymd(ts, tz = "UTC") {               // the calendar date where you live, as yyyy-mm-dd
  const h = Math.floor(ts / 900), k = tz + h; let v = cache.get(k); if (v) return v;
  let f = fmts.get(tz); if (!f) fmts.set(tz, (f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })));
  v = f.format(new Date(ts * 1000)); cache.set(k, v); return v;
}
export const yearOf = (ts, tz) => +ymd(ts, tz).slice(0, 4);
export function isLong(acq, sold, tz) {             // more than one year: sold after the first anniversary
  const [y, m, d] = ymd(acq, tz).split("-"); return ymd(sold, tz) > `${+y + 1}-${m}-${m === "02" && d === "29" ? "29" : d}`;
}
/* steps:
   {k:"in",   ts, pool, a, q, cost, acq, ev, why, income, unknown}  coins arrive with a cost
   {k:"out",  ts, pool, a, q, usd,  ev, why}                    coins are sold, swapped or spent for usd
   {k:"move", ts, pool, to, a, q, qIn, ts2, ev}                 coins go to another wallet of yours and keep their cost and dates
   {k:"morph",ts, pool, to, a, q, b, qIn, ev}                   a coin changes form and keeps its cost and dates
   {k:"gone", ts, pool, a, q, ev}                               coins leave and nothing is taxed                                   */
export function run(steps, tz = "UTC") {
  const pools = new Map(), rows = [], income = [], gone = [], seq = new Map(steps.map((s, i) => [s, i]));
  const lots = (p, a) => { const k = p + "\u0001" + a; let l = pools.get(k); if (!l) pools.set(k, (l = [])); return l; };
  const put = (p, a, lot) => { const l = lots(p, a); let i = l.length; while (i > 0 && l[i - 1].ts > lot.ts) i--; l.splice(i, 0, lot); };
  const take = (p, a, q) => {
    const l = lots(p, a), out = []; let need = q;
    while (l.length && need > 0 && !tiny(need, q)) {
      const x = l[0], u = Math.min(x.q, need), c = x.q > 0 ? (x.cost * u) / x.q : 0;
      out.push({ ...x, q: u, cost: c }); x.q -= u; x.cost -= c; need -= u; if (tiny(x.q, u)) l.shift();
    }
    return { out, short: need > 0 && !tiny(need, q) ? need : 0 };
  };
  const order = { in: 0, move: 1, morph: 1, out: 2, gone: 3 };
  const list = [...steps].sort((x, y) => x.ts - y.ts || (x.ev === y.ev ? seq.get(x) - seq.get(y) : order[x.k] - order[y.k] || seq.get(x) - seq.get(y)));
  for (const s of list) {
    if (!(s.q > 0)) continue;
    if (s.k === "in") {
      put(s.pool, s.a, { q: s.q, cost: s.cost || 0, ts: s.acq ?? s.ts, ev: s.ev, from: s.pool, how: s.why, unknown: s.unknown ? 1 : 0 });
      if (s.income) income.push({ ts: s.ts, a: s.a, q: s.q, usd: s.cost || 0, ev: s.ev, pool: s.pool, why: s.why });
    } else if (s.k === "morph") {                     // a renamed or wrapped coin keeps its cost and dates
      const { out, short } = take(s.pool, s.a, s.q), f = s.qIn / s.q;
      if (short) out.push({ q: short, cost: 0, ts: s.ts, ev: s.ev, from: s.pool, how: "?", unknown: 1, missing: 1 });
      for (const x of out) put(s.to, s.b, { ...x, q: x.q * f });
    } else if (s.k === "move") {
      const { out, short } = take(s.pool, s.a, s.q), qIn = Math.min(s.qIn ?? s.q, s.q), f = qIn / s.q;
      if (short) out.push({ q: short, cost: 0, ts: s.ts, ev: s.ev, from: s.pool, how: "?", unknown: 1, missing: 1 });
      for (const x of out) put(s.to, s.a, { ...x, q: x.q * f, cost: x.cost * f });
      // the part that didn't arrive paid the transfer fee; its price is s.feeUsd
      if (!tiny(1 - f)) for (const x of out) sale(s, x, x.q * (1 - f), x.cost * (1 - f), (s.feeUsd || 0) * (x.q / s.q), "Transfer fee");
    } else {
      const { out, short } = take(s.pool, s.a, s.q);
      if (s.k === "gone") { gone.push({ ts: s.ts, a: s.a, q: s.q, cost: out.reduce((t, x) => t + x.cost, 0), ev: s.ev, pool: s.pool, why: s.why }); continue; }
      for (const x of out) sale(s, x, x.q, x.cost, (s.usd || 0) * (x.q / s.q), s.why);
      if (short) sale(s, null, short, 0, (s.usd || 0) * (short / s.q), s.why);
    }
  }
  function sale(s, x, q, cost, usd, why) {
    const none = !x || x.missing;
    rows.push({ a: s.a, q, acq: none ? null : x.ts, sold: s.ts, usd, cost, gain: usd - cost, long: none ? false : isLong(x.ts, s.ts, tz), pool: s.pool, ev: s.ev, lotEv: x?.ev || null, how: x?.how, lotFrom: x?.from, why,
      flag: none ? "none" : x.unknown ? "unknown" : null });
  }
  const held = [];
  for (const [k, l] of pools) { const [pool, a] = k.split("\u0001"); for (const x of l) if (!tiny(x.q)) held.push({ pool, a, ...x }); }
  return { rows, income, gone, held };
}
// Form 8949 box letter. info(pool) says {ex: an exchange that sends a 1099-DA}
export function box(r, info, tz) {
  const y = yearOf(r.sold, tz), s = !r.long;
  if (y <= 2024) return s ? "C" : "F";
  if (!info(r.pool)?.da) return s ? "I" : "L";
  const covered = y >= 2026 && r.acq && yearOf(r.acq, tz) >= 2026 && r.lotFrom === r.pool && r.how === "Bought";
  return covered ? (s ? "G" : "J") : s ? "H" : "K";
}
export function summary(res, year, tz, set, info) {
  const R = res.rows.filter((r) => yearOf(r.sold, tz) === year), I = res.income.filter((r) => yearOf(r.ts, tz) === year);
  const sum = (l, f) => l.reduce((t, x) => t + f(x), 0), st = sum(R.filter((r) => !r.long), (r) => r.gain), lt = sum(R.filter((r) => r.long), (r) => r.gain), inc = sum(I, (r) => r.usd);
  const net = st + lt, carry = Math.abs(set.carryIn || 0);
  // losses carried in come off first; then short-term and long-term results offset each other
  let s = st, l = lt; if (carry) { const a = Math.min(carry, Math.max(0, s)); s -= a; const b = Math.min(carry - a, Math.max(0, l)); l -= b; s -= carry - a - b; }
  const all = s + l, tS = s > 0 ? Math.max(0, s + Math.min(0, l)) : 0, tL = l > 0 ? Math.max(0, l + Math.min(0, s)) : 0, ded = Math.max(-(set.lossLimit ?? 3000), Math.min(0, all));
  const boxes = {}; for (const r of R) { const b = box(r, info, tz), o = (boxes[b] ||= { n: 0, usd: 0, cost: 0, gain: 0 }); o.n++; o.usd += r.usd; o.cost += r.cost; o.gain += r.gain; }
  return { rows: R, income: I, proceeds: sum(R, (r) => r.usd), cost: sum(R, (r) => r.cost), st, lt, net, inc, taxS: tS, taxL: tL, ded, carryOut: Math.min(0, all) - ded, tax: tS * set.st + tL * set.lt + inc * set.st + ded * set.st, boxes };
}
