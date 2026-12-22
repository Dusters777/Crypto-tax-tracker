// Reads history files from exchanges and wallets. Everything becomes the same simple events the address readers make.
import { symId, FIAT } from "./assets.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { unzipSync, strFromU8 } from "fflate";
import { guess, CHAINS, normAddr, secretLike } from "./chains.js";
const hex = (s) => [...sha256(new TextEncoder().encode(s)).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
export function parseCSV(text) {
  text = text.replace(/^\uFEFF/, ""); const head = text.slice(0, 4000), n = (c) => head.split(c).length; const sep = n(";") > n(",") ? ";" : n("\t") > n(",") ? "\t" : ",";
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"' && cell === "") q = true; else if (c === sep) { row.push(cell); cell = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim())); row = []; } else cell += c; }
  row.push(cell); if (row.some((x) => x.trim() !== "")) rows.push(row.map((x) => x.trim())); return rows;
}
export const num = (s) => { if (typeof s === "number") return s; s = String(s ?? "").trim(); if (!s) return NaN; const neg = /^\(.*\)$/.test(s) || /^[^\d]*-/.test(s); s = s.replace(/[^\d.,eE+-]/g, "").replace(/^[+-]+/, ""); if (/^\d{1,3}(,\d{3})+(\.|$)/.test(s) || (s.includes(",") && s.includes("."))) s = s.replace(/,/g, ""); else if (/^\d+,\d+$/.test(s)) s = s.replace(",", "."); const v = parseFloat(s); return neg ? -v : v; };
// Times without a zone are UTC, which is what every exchange here uses
export function when(s) {
  s = String(s ?? "").trim(); if (!s) return NaN; if (/^\d{10}$/.test(s)) return +s; if (/^\d{13}$/.test(s)) return Math.floor(+s / 1000);
  let m = s.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[T ](\d\d?):(\d\d)(?::(\d\d))?(?:\.\d+)?)?\s*(Z|UTC|[+-]\d\d:?\d\d)?$/i) || (s.match(/^(\d\d)-(\d\d)-(\d\d) (\d\d?):(\d\d)(?::(\d\d))?$/) ? s.match(/^(\d\d)-(\d\d)-(\d\d) (\d\d?):(\d\d)(?::(\d\d))?$/).map((x, i) => (i === 1 ? "20" + x : x)) : null);
  if (m) { const z = m[7] && /[+-]/.test(m[7]) ? (m[7][0] === "-" ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(-2)) : 0; return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || (m[4] === undefined ? 12 : 0)), +(m[5] || 0), +(m[6] || 0)) / 1000 - z * 60; }
  m = s.match(/^(\d\d?)\/(\d\d?)\/(\d{4}|\d\d)(?:,? (\d\d?):(\d\d)(?::(\d\d))?\s*(AM|PM)?)?$/i); if (m) { let h = m[4] === undefined ? 12 : +m[4]; if (/pm/i.test(m[7] || "") && h < 12) h += 12; if (/am/i.test(m[7] || "") && h === 12) h = 0; return Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2], h, +(m[5] || 0), +(m[6] || 0)) / 1000; }
  const d = Date.parse(s.replace(/\(.*\)$/, "").trim()); return isNaN(d) ? NaN : Math.floor(d / 1000);
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function table(rows, must) {                            // find the header row, wherever the file puts it
  for (let i = 0; i < Math.min(rows.length, 40); i++) { const h = rows[i].map(norm); if (must.every((m) => h.some((x) => (m instanceof RegExp ? m.test(x) : x === m)))) return { h, rows: rows.slice(i + 1), col: (...n) => { for (const k of n) { const j = h.findIndex((x) => (k instanceof RegExp ? k.test(x) : x === k)); if (j >= 0) return j; } return -1; } }; }
  return null;
}
const L = (a, q, x = {}) => ({ a, q, cp: "", ...x });
function maker(src, ex) {
  const used = new Map(), ev = [], bad = [], skip = {};
  return { ev, bad, skip, add(key, ts, o) { if (!isFinite(ts)) { bad.push(key); return; } const k = `${src}:${hex(key)}`, n = used.get(k) || 0; used.set(k, n + 1); const e = { id: n ? k + "~" + n : k, ts, in: [], out: [], fee: null, file: 1, ...(ex ? { exchange: 1 } : {}), ...o }; if (e.in.length || e.out.length || e.fee) ev.push(e); return e; }, skipped(t) { skip[t] = (skip[t] || 0) + 1; } };
}
// ---------------------------------------------------------------- Coinbase
function coinbase(rows) {
  const t = table(rows, ["timestamp", "transaction type", "asset", "quantity transacted"]); if (!t) return null; const m = maker("cb", 1);
  const c = { id: t.col("id"), ts: t.col("timestamp"), ty: t.col("transaction type"), a: t.col("asset"), q: t.col("quantity transacted"), cur: t.col("price currency", "spot price currency"), px: t.col("price at transaction", "spot price at transaction", "usd spot price at transaction"), sub: t.col("subtotal", "usd subtotal"), tot: t.col(/^(usd )?total/), fee: t.col(/^(usd )?fees/), note: t.col("notes") };
  const g = (r, k) => (c[k] >= 0 ? r[c[k]] ?? "" : "");
  for (const r of t.rows) {
    const ty = g(r, "ty"), a = symId(g(r, "a")), q0 = num(g(r, "q")), ts = when(g(r, "ts")), note = g(r, "note"), cur = (g(r, "cur") || "USD").toUpperCase(); if (!ty || !a) continue;
    if (!isFinite(ts) || !isFinite(q0)) { m.bad.push(r.join(",")); continue; } const q = Math.abs(q0), key = g(r, "id") || r.join("|"), sub = Math.abs(num(g(r, "sub"))), tot = Math.abs(num(g(r, "tot"))), px = Math.abs(num(g(r, "px"))), usd = cur === "USD" ? (isFinite(sub) && sub ? sub : isFinite(px) ? px * q : null) : null, o = { method: ty, note };
    if (FIAT.has(a)) { m.skipped(ty); continue; }
    const s = ty.toLowerCase();
    if (/^(buy|advanced? trade buy|recurring buy|limit buy)/.test(s)) { const paid = note.match(/(?:for|using) ([\d.,]+) ([A-Z0-9]{2,10})\b/), stable = paid && !FIAT.has(paid[2]) && paid[2] !== a; m.add(key, ts, { ...o, in: [L(a, q)], out: stable ? [L(symId(paid[2]), num(paid[1]))] : [L("USD", isFinite(tot) && tot ? tot : usd || 0)] }); }
    else if (/^(sell|advanced? trade sell|limit sell)/.test(s)) { const got = note.match(/for ([\d.,]+) ([A-Z0-9]{2,10})\b/), stable = got && !FIAT.has(got[2]) && got[2] !== a; m.add(key, ts, { ...o, out: [L(a, q)], in: stable ? [L(symId(got[2]), num(got[1]))] : [L("USD", isFinite(tot) && tot ? tot : usd || 0)] }); }
    else if (/convert/.test(s)) { const w = note.match(/([\d.,]+) ([A-Za-z0-9]+) to ([\d.,]+) ([A-Za-z0-9]+)/); if (w) { const from = symId(w[2]), to = symId(w[4]); if (a === to && q0 > 0 && t.rows.some((z) => z !== r && g(z, "ts") === g(r, "ts") && /convert/i.test(g(z, "ty")) && symId(g(z, "a")) === from)) continue; m.add(key, ts, { ...o, out: [L(from, from === a ? q : num(w[1]))], in: [L(to, num(w[3]))], ...(usd != null && from === a ? { usd: Math.max(0, usd - (Math.abs(num(g(r, "fee"))) || 0)) } : {}) }); } else m.bad.push(r.join(",")); }
    else if (/staking income|reward|inflation|interest|learning|coinbase earn|airdrop|incentive|cashback|bonus/.test(s)) m.add(key, ts, { ...o, label: "reward", in: [L(a, q, usd != null ? { usd } : {})] });
    else if (/^(retail )?(un)?staking transfer|retail unstaking|retail staking|retail eth2 deprecation|vault|pro deposit|pro withdrawal|^exchange (deposit|withdrawal)|intx/.test(s)) { if (/eth2 deprecation/.test(s) || !/^exchange|intx|^pro /.test(s)) m.skipped(ty); else m.add(key, ts, { ...o, ...(q0 > 0 && !/deposit/.test(s) ? { in: [L(a, q)] } : { out: [L(a, q)] }), pro: 1 }); }
    else if (/^(send|withdrawal)/.test(s)) m.add(key, ts, { ...o, out: [L(a, q)], usdHint: usd });
    else if (/^(receive|deposit)/.test(s)) m.add(key, ts, { ...o, in: [L(a, q)], usdHint: usd });
    else { m.add(key, ts, { ...o, ...(q0 < 0 ? { out: [L(a, q)] } : { in: [L(a, q)] }) }); m.skipped("New type kept for you to check: " + ty); }
  }
  return { source: "Coinbase", da: 1, ...m };
}
function coinbasePro(rows) {
  const t = table(rows, ["type", "time", "amount", "balance", "trade id", "transfer id"]); if (!t) return null; const m = maker("cbp", 1), g = new Map(), u = t.col("amount balance unit");
  for (const r of t.rows) { const ty = r[t.col("type")], ts = when(r[t.col("time")]), a = symId(r[u]), q = num(r[t.col("amount")]), k = r[t.col("trade id")] ? "t" + r[t.col("trade id")] + r[t.col("order id")] : "x" + r[t.col("transfer id")] + ty + a; if (!isFinite(ts) || !isFinite(q)) { m.bad.push(r.join(",")); continue; } const o = g.get(k) || g.set(k, { ts, d: {}, ty }).get(k); o.d[a] = (o.d[a] || 0) + q; }
  for (const [k, o] of g) add(m, k, o.ts, o.d, { method: o.ty }); return { source: "Coinbase", da: 1, ...m };
}
function add(m, key, ts, d, o = {}) { const i = [], x = []; for (const [a, q] of Object.entries(d)) if (Math.abs(q) > 1e-12) (q > 0 ? i : x).push(L(a, Math.abs(q))); return m.add(key, ts, { in: i, out: x, ...o }); }
// ---------------------------------------------------------------- Kraken ledgers
function kraken(rows) {
  const t = table(rows, ["txid", "refid", "time", "type", "asset", "amount", "fee"]);
  if (!t) return table(rows, ["txid", "ordertxid", "pair", "vol"]) ? { error: "This is Kraken's Trades file. Please download the Ledgers file instead: it also has deposits, withdrawals and rewards." } : null;
  const m = maker("kr", 1), g = new Map(), C = (n) => t.col(n), base = (s) => { const u = s.toUpperCase().replace(/\.(S|M|F|B|P|HOLD|T)$/, "").replace(/\d\d$/, (x, i, w) => (/\.S$/i.test(s) && /^[A-Z]{3,}\d\d$/.test(w) ? "" : x)); return symId(u); };
  for (const r of t.rows) { const a = r[C("asset")] || "", ty = (r[C("type")] || "").toLowerCase(), sub = (C("subtype") >= 0 ? r[C("subtype")] || "" : "").toLowerCase(), ts = when(r[C("time")]), q = num(r[C("amount")]), f = Math.abs(num(r[C("fee")])) || 0; if (!r[C("txid")] || /^(KFEE|FEE)$/i.test(a)) continue; if (!isFinite(ts) || !isFinite(q)) { m.bad.push(r.join(",")); continue; } const k = r[C("refid")] || r[C("txid")], o = g.get(k) || g.set(k, { ts, l: [] }).get(k); o.l.push({ a: base(a), q, f, ty, sub, ts }); }
  for (const [k, o] of g) {
    const ty = o.l[0].ty, sub = o.l.map((x) => x.sub).join(" "), d = {}; for (const x of o.l) d[x.a] = (d[x.a] || 0) + x.q;
    const net = () => { const n = {}; for (const x of o.l) n[x.a] = (n[x.a] || 0) + x.q - x.f; return n; };
    if (/^(trade|spend|receive|conversion|sale|nft)/.test(ty)) add(m, k, o.ts, net(), { method: ty });
    else if (ty === "deposit") add(m, k, o.ts, net(), { method: ty });
    else if (ty === "withdrawal") { for (const x of o.l) { if (FIAT.has(x.a)) { m.skipped("Cash withdrawal"); continue; } m.add(k + x.a, o.ts, x.q < 0 ? { method: ty, out: [L(x.a, -x.q)], fee: x.f ? { a: x.a, q: x.f } : null } : { method: ty, in: [L(x.a, x.q)] }); } }
    else if (/^(staking|dividend|reward|airdrop|credit|invite bonus)/.test(ty) || (ty === "earn" && /reward|bonus/.test(sub))) { const n = net(); if (ty === "staking" && Object.values(n).every((q) => Math.abs(q) < 1e-12)) continue; add(m, k, o.ts, n, { method: ty, ...(Object.values(n).every((q) => q > 0) ? { label: "reward" } : {}) }); }
    else if (ty === "earn" || (ty === "transfer" && /staking|spotfrom|stakingto|tospot|futures/.test(sub) && !/futures/.test(sub))) { m.skipped("Moves in and out of Kraken staking"); }
    else if (ty === "transfer") { const n = net(); if (Object.values(n).every((q) => Math.abs(q) < 1e-12)) continue; add(m, k, o.ts, n, { method: "transfer " + sub, ...(Object.values(n).every((q) => q > 0) && !/futures/.test(sub) ? { label: "reward" } : {}) }); }
    else if (/^(margin|rollover|settled)/.test(ty)) { const n = net(); m.margin = 1; add(m, k, o.ts, n, { method: ty, label: "margin" }); }
    else add(m, k, o.ts, net(), { method: ty });
  }
  return { source: "Kraken", da: 1, ...m, note: m.margin ? "This file has margin trades. Those follow different rules, so check them with a preparer." : "" };
}
// ---------------------------------------------------------------- Binance.com and Binance.US
function binance(rows) {
  const t = table(rows, [/^utc time$|^time$/, "account", "operation", "coin", "change"]); if (!t) return null; const m = maker("bn", 1), C = (...n) => t.col(...n), l = [];
  for (const r of t.rows) { const op = r[C("operation")] || "", x = { ts: when(r[C("utc time", "time")]), op, a: symId(r[C("coin")]), q: num(r[C("change")]), acc: r[C("account")], raw: r.join("|"), rem: C("remark") >= 0 ? r[C("remark")] : "" }; if (!isFinite(x.ts) || !isFinite(x.q)) { m.bad.push(r.join(",")); continue; } l.push(x); }
  l.sort((a, b) => a.ts - b.ts); let g = null; const flush = () => { if (g) { const d = {}; for (const x of g.l) d[x.a] = (d[x.a] || 0) + x.q; add(m, g.l.map((x) => x.raw).sort().join("\n"), g.ts, d, { method: g.l[0].op }); } g = null; };
  for (const x of l) {
    const s = x.op.toLowerCase();
    if (/futures|margin|pnl|funding|liquidation/.test(s) || /futures|margin/i.test(x.acc || "")) { m.margin = 1; m.skipped("Futures and margin rows"); continue; }
    if (/^(buy|sell|fee|transaction|small assets|binance convert|convert|large otc|otc|buy crypto|p2p|auto-invest|strategy trading|token swap|instant buy|fiat ocbs)/.test(s)) { if (g && x.ts - g.last <= 1) { g.l.push(x); g.last = x.ts; } else { flush(); g = { ts: x.ts, last: x.ts, l: [x] }; } continue; }
    if (/interest|reward|airdrop|distribution|rebate|kickback|commission|cashback|bonus|launchpool|dividend|voucher|hodler|megadrop/.test(s) && !/subscription|redemption/.test(s)) add(m, x.raw, x.ts, { [x.a]: x.q }, { method: x.op, ...(x.q > 0 ? { label: "reward" } : {}) });
    else if (/subscription|redemption|purchase|transfer|savings|staking|earn|locked|main|c2c|wallet/.test(s)) m.skipped("Moves inside Binance");
    else if (/^deposit|^withdraw|^fiat/.test(s)) add(m, x.raw, x.ts, { [x.a]: x.q }, { method: x.op });
    else { add(m, x.raw, x.ts, { [x.a]: x.q }, { method: x.op }); m.skipped("New type kept for you to check: " + x.op); }
  }
  flush(); return { source: "Binance", da: 0, ...m, note: m.margin ? "Futures and margin rows were left out. They follow different rules, so add their profit or loss separately." : "" };
}
function binanceUS(rows) {
  const t = table(rows, ["category", "operation", "primary asset", "base asset", "quote asset"]); if (!t) return null; const m = maker("bu", 1), C = (...n) => t.col(...n), amt = (r, w) => num(r[C(`realized amount for ${w} asset`)]);
  const tx = (r) => { const s = r[C("transaction id")] || ""; return /^(0x)?[0-9a-f]{40,}$/i.test(s) || s.length > 40 ? s : ""; };
  for (const r of t.rows) {
    const ts = when(r[C("time")]), op = r[C("operation")] || "", cat = r[C("category")] || "", s = (cat + " " + op).toLowerCase(), P = symId(r[C("primary asset")]), B = symId(r[C("base asset")]), Q = symId(r[C("quote asset")]), F = symId(r[C("fee asset")]), p = amt(r, "primary"), b = amt(r, "base"), q = amt(r, "quote"), f = Math.abs(num(r[C("realized amount for fee asset")])) || 0, key = r.join("|"); if (!isFinite(ts)) { m.bad.push(key); continue; }
    if (B && Q && isFinite(b) && isFinite(q)) { const sell = /sell/.test(s) || (/convert/.test(s) && !/buy/.test(s)), d = { [B]: sell ? -Math.abs(b) : Math.abs(b), [Q]: sell ? Math.abs(q) : -Math.abs(q) }; if (f && F) d[F] = (d[F] || 0) - f; add(m, key, ts, d, { method: op }); }
    else if (P && isFinite(p)) { if (/deposit/.test(s)) add(m, key, ts, { [P]: Math.abs(p) }, { method: op, hash: tx(r) }); else if (/withdraw/.test(s)) m.add(key, ts, { method: op, hash: tx(r), out: FIAT.has(P) ? [] : [L(P, Math.abs(p))], fee: f && F && !FIAT.has(F) ? { a: F, q: f } : null }); else add(m, key, ts, { [P]: p }, { method: op, ...(p > 0 ? { label: "reward" } : {}) }); }
    else m.bad.push(key);
  }
  return { source: "Binance.US", da: 1, ...m };
}
// ---------------------------------------------------------------- Wallet files
function exodus(rows) {
  const t = table(rows, ["date", "type", "outamount", "outcurrency", "inamount", "incurrency"]); if (!t) return null; const m = maker("ex", 0), C = (n) => t.col(n), g = (r, n) => (C(n) >= 0 ? r[C(n)] || "" : "");
  for (const r of t.rows) { const ts = when(g(r, "date")), oq = Math.abs(num(g(r, "outamount"))), iq = Math.abs(num(g(r, "inamount"))), oa = symId(g(r, "outcurrency")), ia = symId(g(r, "incurrency")), fq = Math.abs(num(g(r, "feeamount"))), fa = symId(g(r, "feecurrency")); m.add([g(r, "outtxid"), g(r, "intxid"), oa, ia, oq, iq, g(r, "date")].join("|"), ts, { method: g(r, "type"), note: g(r, "personalnote"), out: oq > 0 && oa ? [L(oa, oq, { cp: g(r, "toaddress") })] : [], in: iq > 0 && ia ? [L(ia, iq, { cp: g(r, "fromaddress") })] : [], fee: fq > 0 && fa ? { a: fa, q: fq } : null, hashOut: g(r, "outtxid"), hashIn: g(r, "intxid") }); }
  return { source: "Exodus", da: 0, ...m };
}
function trezor(rows) {
  const t = table(rows, ["timestamp", "type", "transaction id", "fee", "fee unit", "amount", "amount unit"]); if (!t) return null; const m = maker("tz", 0), C = (n) => t.col(n), by = new Map();
  for (const r of t.rows) { const h = r[C("transaction id")], ts = when(r[C("timestamp")]), ty = (r[C("type")] || "").toUpperCase(), a = symId(r[C("amount unit")]), q = Math.abs(num(r[C("amount")])), f = Math.abs(num(r[C("fee")])) || 0, fa = symId(r[C("fee unit")]); const o = by.get(h) || by.set(h, { ts, in: [], out: [], fee: null, ty }).get(h); if (/RECV/.test(ty) && q > 0) o.in.push(L(a, q, { cp: "" })); else if (/SENT/.test(ty) && q > 0) o.out.push(L(a, q, { cp: r[C("address")] || "" })); if (!/RECV/.test(ty) && f && !o.fee) o.fee = { a: fa, q: f }; }
  for (const [h, o] of by) m.add(h, o.ts, { method: o.ty, hash: h, in: o.in, out: o.out, fee: o.fee, ...(o.ty === "FAILED" ? { failed: 1, in: [], out: [] } : {}) }); return { source: "Trezor", da: 0, ...m };
}
// ---------------------------------------------------------------- The app's own form, which also reads most "universal" files
export const FORM_HEAD = ["Date (UTC)", "Sent amount", "Sent coin", "Received amount", "Received coin", "Fee amount", "Fee coin", "Value in USD", "Label", "Note", "Transaction ID"];
function universal(rows) {
  const t = table(rows, [/^date/, /^sent (amount|quantity)/, /^sent (coin|currency|asset)/, /^received (amount|quantity)/, /^received (coin|currency|asset)/]); if (!t) return null; const m = maker("un", 0), C = (...n) => t.col(...n);
  const c = { d: C(/^date/), sa: C(/^sent (amount|quantity)/), sc: C(/^sent (coin|currency|asset)/), ra: C(/^received (amount|quantity)/), rc: C(/^received (coin|currency|asset)/), fa: C(/^fee (amount|quantity)/), fc: C(/^fee (coin|currency|asset)/), v: C(/^value|^net worth amount/), vc: C(/^net worth currency/), l: C(/^label|^tag/), n: C(/^note|^description/), h: C(/^transaction id|^tx ?hash|^txid/) }, g = (r, k) => (c[k] >= 0 ? r[c[k]] || "" : "");
  const LAB = { reward: "reward", staking: "reward", income: "reward", airdrop: "reward", mining: "reward", interest: "reward", salary: "reward", "other income": "reward", "loan interest": "reward", fork: "reward", gift: "gift", donation: "giftout", lost: "lost", stolen: "lost", cost: "spent", spent: "spent", payment: "spent" };
  for (const r of t.rows) { const ts = when(g(r, "d")), s = Math.abs(num(g(r, "sa"))), q = Math.abs(num(g(r, "ra"))), f = Math.abs(num(g(r, "fa"))), v = Math.abs(num(g(r, "v"))), lab = LAB[g(r, "l").toLowerCase()], usd = isFinite(v) && v > 0 && (!g(r, "vc") || /USD/i.test(g(r, "vc"))) ? v : null; if (/^example/i.test(g(r, "n"))) { m.skipped("Example rows"); continue; } if (!(s > 0) && !(q > 0) && !(f > 0)) { m.bad.push(r.join(",")); continue; }
    const e = m.add(r.join("|"), ts, { note: g(r, "n"), hash: g(r, "h"), out: s > 0 ? [L(symId(g(r, "sc")), s)] : [], in: q > 0 ? [L(symId(g(r, "rc")), q)] : [], fee: f > 0 && g(r, "fc") ? { a: symId(g(r, "fc")), q: f } : null, ...(lab ? { label: lab === "gift" && s > 0 ? "giftout" : lab } : {}), ...(usd != null ? { usd } : {}) }); if (e && e.usd != null && (e.label === "reward")) e.in[0].usd = e.usd; }
  return { source: "Form", da: 0, ...m };
}
const READERS = [coinbase, coinbasePro, kraken, binance, binanceUS, exodus, trezor, universal];
export function readText(text) {
  const rows = parseCSV(text); if (rows.length < 2) return { error: "This file is empty." };
  for (const f of READERS) { const r = f(rows); if (r) { if (r.error) return r; r.ev = r.ev.map((e) => ({ ...e, in: e.in.filter((x) => x.q > 0), out: e.out.filter((x) => x.q > 0) })).sort((a, b) => a.ts - b.ts); const s = r.skip; return { source: r.source, da: r.da, events: r.ev, bad: r.bad, skipped: s, note: r.note || "" }; } }
  return { error: "This file's layout isn't one the app knows. It reads Coinbase, Kraken (Ledgers), Binance, Binance.US, Exodus and Trezor files, or the blank form." };
}
export function readFile(name, bytes) {                 // csv, or a zip of csv files, which is how Binance and Kraken send them
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) { const z = unzipSync(bytes), names = Object.keys(z).filter((n) => !/^__MACOSX/.test(n)); if (names.some((n) => n.startsWith("xl/"))) return [{ name, error: "This is an Excel file. In Excel choose File, Save As, CSV, then add that file." }]; const l = names.filter((n) => /\.csv$/i.test(n)); return l.length ? l.map((n) => ({ name: n, ...readText(strFromU8(z[n])) })) : [{ name, error: "There's no CSV file in this zip." }]; }
  if (bytes[0] === 0x25 && bytes[1] === 0x50) return [{ name, error: "This is a PDF. Please download the CSV version instead." }];
  const t = bytes[0] === 0xff && bytes[1] === 0xfe ? new TextDecoder("utf-16le").decode(bytes) : new TextDecoder().decode(bytes); return [{ name, ...readText(t) }];
}
// ---------------------------------------------------------------- Your list of wallet addresses
const cell = (s) => { s = String(s ?? ""); if (/^[=+@\t]/.test(s) || /^-[^\d]/.test(s)) s = "'" + s; return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCSV = (rows) => "\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
export const walletCSV = (wallets) => toCSV([["Name", "Network", "Address"], ...wallets.filter((w) => w.address).map((w) => [w.name, CHAINS[w.chain].name, w.address]), ...wallets.filter((w) => !w.address).map((w) => [w.name, w.source || "File", ""])]);
const NET = new Map(Object.entries(CHAINS).flatMap(([k, c]) => [[k, k], [norm(c.name), k], [c.sym.toLowerCase(), k]])); for (const [a, b] of [["eth", "ethereum"], ["erc20", "ethereum"], ["erc 20", "ethereum"], ["bnb smart chain", "bsc"], ["binance smart chain", "bsc"], ["binance", "bsc"], ["bnb", "bsc"], ["bsc", "bsc"], ["xrp", "xrpl"], ["ripple", "xrpl"], ["matic", "polygon"], ["arbitrum one", "arbitrum"], ["xdc", "xdc"], ["dag", "constellation"], ["dot", "polkadot"], ["phantom", "solana"]]) NET.set(a, b);
export function readWallets(text) {                     // reads a saved list, or any pasted text with an address on each line
  const rows = parseCSV(text), out = [], bad = []; let secret = false; const t = table(rows, [/address/]);
  for (const r of t ? t.rows : rows) {
    if (secretLike(r.join(" ")) || r.some(secretLike)) { secret = true; continue; }
    let addr, name = "", net = "";
    if (t) { addr = r[t.col(/address/)] || ""; name = t.col("name", /label|wallet name|^wallet$/) >= 0 ? r[t.col("name", /label|wallet name|^wallet$/)] : ""; net = t.col("network", /chain|blockchain|coin/) >= 0 ? r[t.col("network", /chain|blockchain|coin/)] : ""; if (!addr) { if (name || net) bad.push({ name: name || net, file: 1 }); continue; } }
    else { const parts = r.flatMap((x) => x.split(/[\s,;|]+/)).filter(Boolean); addr = parts.find((x) => guess(x).length); if (!addr) { if (parts.length) bad.push({ name: r.join(" ").slice(0, 60) }); continue; } name = parts.filter((x) => x !== addr).join(" "); if (NET.has(norm(name))) { net = name; name = ""; } }
    const g = guess(addr); if (!g.length) { bad.push({ name: (name ? name + ": " : "") + addr.slice(0, 40) }); continue; }
    const want = NET.get(norm(net)); const chains = want && g.includes(want) ? [want] : g; out.push({ name: name.replace(/^'/, "").slice(0, 60), address: normAddr(chains[0], addr), chains, picked: !!(want && g.includes(want)) });
  }
  return { list: out, bad, secret };
}
