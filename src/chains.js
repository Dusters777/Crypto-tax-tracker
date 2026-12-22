// Reads public addresses from block explorers. Every reader returns {events, bal, note}.
// An event is one transaction as seen by one wallet: {id, ts, hash, chain, in:[{a,q,cp}], out:[{a,q,cp}], fee:{a,q}, mine, method}
import { tokenId } from "./assets.js";
import { HDKey } from "@scure/bip32";
import { sha256 } from "@noble/hashes/sha2.js";
import { ripemd160 } from "@noble/hashes/legacy.js";
import { base58, bech32, createBase58check } from "@scure/base";

export const CHAINS = {
  ethereum: { name: "Ethereum", sym: "ETH", kind: "evm", id: 1, mor: "eth", api: "https://eth.blockscout.com/api", tx: "https://etherscan.io/tx/" },
  base: { name: "Base", sym: "ETH", kind: "evm", mor: "base", api: "https://base.blockscout.com/api", tx: "https://basescan.org/tx/" },
  arbitrum: { name: "Arbitrum", sym: "ETH", kind: "evm", mor: "arbitrum", api: "https://arbitrum.blockscout.com/api", tx: "https://arbiscan.io/tx/" },
  optimism: { name: "Optimism", sym: "ETH", kind: "mor", mor: "optimism", need: "moralis", tx: "https://optimistic.etherscan.io/tx/" },
  polygon: { name: "Polygon", sym: "POL", kind: "evm", id: 137, mor: "polygon", api: "https://polygon.blockscout.com/api", tx: "https://polygonscan.com/tx/" },
  ink: { name: "Ink", sym: "ETH", kind: "evm", api: "https://explorer.inkonchain.com/api", tx: "https://explorer.inkonchain.com/tx/" },
  bsc: { name: "BNB Chain", sym: "BNB", kind: "mor", mor: "bsc", need: "moralis", tx: "https://bscscan.com/tx/" },
  xdc: { name: "XDC Network", sym: "XDC", kind: "evm", id: 50, need: "etherscan", tx: "https://xdcscan.com/tx/" },
  bitcoin: { name: "Bitcoin", sym: "BTC", kind: "btc", tx: "https://mempool.space/tx/" },
  solana: { name: "Solana", sym: "SOL", kind: "sol", need: "helius", tx: "https://solscan.io/tx/" },
  xrpl: { name: "XRP Ledger", sym: "XRP", kind: "xrp", tx: "https://xrpscan.com/tx/" },
  stellar: { name: "Stellar", sym: "XLM", kind: "xlm", tx: "https://stellar.expert/explorer/public/tx/" },
  cardano: { name: "Cardano", sym: "ADA", kind: "ada", need: "koios", tx: "https://cardanoscan.io/transaction/" },
  polkadot: { name: "Polkadot", sym: "DOT", kind: "dot", tx: "https://polkadot.subscan.io/extrinsic/" },
  constellation: { name: "Constellation", sym: "DAG", kind: "dag", tx: "https://mainnet.dagexplorer.io/transactions/" },
};
export const EVM = ["ethereum", "base", "arbitrum", "optimism", "polygon", "ink", "bsc", "xdc"];
const RX = [["bitcoin", /^(bc1[ac-hj-np-z02-9]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34}|[xyz]pub[1-9A-HJ-NP-Za-km-z]{100,112})$/], ["xrpl", /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/], ["stellar", /^G[A-Z2-7]{55}$/], ["cardano", /^(addr1|stake1)[a-z0-9]{40,110}$/],
  ["constellation", /^DAG[0-9][1-9A-HJ-NP-Za-km-z]{36}$/], ["polkadot", /^1[1-9A-HJ-NP-Za-km-z]{45,47}$/], ["solana", /^[1-9A-HJ-NP-Za-km-z]{32,44}$/]];
export function guess(addr) {
  const s = addr.trim(); if (/^xdc[0-9a-f]{40}$/i.test(s)) return ["xdc"]; if (/^0x[0-9a-f]{40}$/i.test(s)) return EVM;
  for (const [c, r] of RX) if (r.test(s)) return [c]; return [];
}
export const secretLike = (s) => { const w = s.trim().split(/\s+/); return (w.length >= 11 && w.every((x) => /^[a-z]{3,8}$/.test(x))) || /^(0x)?[0-9a-f]{64}$/i.test(s.trim()) || /^[xyz]prv/.test(s.trim()) || /^S[A-Z2-7]{55}$/.test(s.trim()) || /^s[1-9A-HJ-NP-Za-km-z]{28}$/.test(s.trim()) || /^[1-9A-HJ-NP-Za-km-z]{87,88}$/.test(s.trim()) || /^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(s.trim()); };
export const normAddr = (chain, a) => { a = a.trim(); if (/^xdc/i.test(a)) a = "0x" + a.slice(3); return EVM.includes(chain) ? a.toLowerCase() : a; };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lastCall = {}, slow = {}, group = (h) => (/blockscout\.com$/.test(h) ? "blockscout.com" : h);
// Asks politely: one request at a time for each site, and slower whenever the site says it's busy
export async function get(url, { body, headers, gap = 220, tries = 9, tell } = {}) {
  const host = new URL(url).host, g = group(host); let lost = 0;
  for (let i = 0; ; i++) {
    const pace = Math.max(gap, slow[g] || 0), due = (lastCall[g] || 0) + pace - Date.now(); lastCall[g] = Math.max(Date.now(), (lastCall[g] || 0) + pace); if (due > 0) await wait(due);
    let r; try { r = await fetch(url, body ? { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } } : headers ? { headers } : undefined); } catch (e) { if (++lost > 3 || i >= tries - 1) throw new Error(headers || /api-key/.test(url) ? `${host} didn't answer. Check that the key is right, then try again.` : `${host} didn't answer. Check your connection and try again.`); await wait(1200 * 2 ** lost); continue; }
    if (r.status === 429 || r.status >= 500) { if (i >= tries - 1 || (r.status !== 429 && i >= 4)) throw new Error(`${host} is busy (${r.status}). Wait a few minutes and try again.`); const ms = Math.min(45000, 2500 * 2 ** Math.min(i, 5)); if (r.status === 429) slow[g] = Math.min(3000, Math.max(gap, slow[g] || 0) * 1.6); tell?.(`The explorer is busy. Trying again in ${Math.round(ms / 1000)} seconds`); lastCall[g] = Date.now() + ms - pace; continue; }
    const t = await r.text(); if (r.status === 401 || r.status === 403) { const e = new Error(`${host} didn't accept the key (${r.status}). Check it under Settings.`); e.status = r.status; throw e; } let j; try { j = JSON.parse(t); } catch { throw new Error(`${host} sent something unexpected (${r.status}).`); }
    if (!r.ok) { const e = new Error(j.message || j.error?.message || j.title || j.error || `${host} said ${r.status}`); e.status = r.status; e.body = j; throw e; }
    return j;
  }
}
const amt = (v, dec) => { let s = String(v ?? "0"); const neg = s[0] === "-"; if (neg) s = s.slice(1); if (!/^\d+$/.test(s)) return Number(v) / 10 ** dec || 0; dec = +dec || 0; s = s.padStart(dec + 1, "0"); return +((neg ? "-" : "") + s.slice(0, s.length - dec) + (dec ? "." + s.slice(s.length - dec) : "")); };
const ev = (chain, w, hash, ts) => ({ id: `${chain}:${hash}:${w.id}`, ts, hash, chain, w: w.id, in: [], out: [], fee: null });
const done = (m) => [...m.values()].filter((e) => e.in.length || e.out.length || e.fee).sort((a, b) => a.ts - b.ts);

// ---------------------------------------------------------------- Ethereum-style networks
async function evm(w, C, ctx) {                      // the free explorer first, then any source you have a key for
  const ways = [...(C.api ? [() => scan(w, C, ctx, C.api, "")] : []), ...(C.id && ctx.keys.etherscan ? [() => scan(w, C, ctx, "https://api.etherscan.io/v2/api", `&chainid=${C.id}&apikey=${ctx.keys.etherscan}`)] : []), ...(C.mor && ctx.keys.moralis ? [() => moralis(w, C, ctx)] : [])]; let err;
  for (const f of ways) try { return await f(); } catch (e) { err ||= e; } if (C.mor && !ctx.keys.moralis) err.message += " A free Moralis key gives the app a second source for this network."; throw err;
}
async function scan(w, C, ctx, base, extra) {
  const me = w.address, own = !extra, size = own ? 2000 : 1000;
  const list = async (action, label) => {
    const all = []; let start = 0, seen = new Set();
    for (let page = 1; ; page++) {
      ctx.tell(`${label}: ${all.length} read so far`);
      const j = await get(`${base}?module=account&action=${action}&address=${me}&startblock=${start}&endblock=999999999&page=${page}&offset=${size}&sort=asc${extra}`, { gap: own ? 320 : 420, tell: ctx.tell });
      if (!Array.isArray(j.result)) { if (/no (transactions|token transfers|internal transactions|records)/i.test(j.message + " " + j.result)) break; if (/not (found|supported)/i.test(j.message || "")) break; throw new Error(typeof j.result === "string" && j.result ? j.result : j.message || "The explorer didn't return a list."); }
      let add = 0; for (const x of j.result) { const k = [x.hash || x.transactionHash, x.logIndex ?? x.index ?? x.traceId ?? "", x.from, x.to, x.value, x.contractAddress, x.tokenID ?? ""].join("|"); if (seen.has(k) && (x.logIndex ?? x.index ?? x.traceId)) continue; seen.add(k); all.push(x); add++; }
      if (j.result.length < size) break;
      if (page * size >= 10000) { start = +j.result.at(-1).blockNumber; page = 0; if (!add) break; }     // explorers stop at 10,000 rows, so carry on from that block
    }
    return all;
  };
  const m = new Map(), at = (h, t) => { let e = m.get(h); if (!e) m.set(h, (e = ev(w.chain, w, h, +t))); return e; }, low = (s) => (s || "").toLowerCase();
  const add = (e, from, to, a, q) => { if (!(q > 0)) return; if (low(to) === me && low(from) !== me) e.in.push({ a, q, cp: low(from) }); if (low(from) === me && low(to) !== me) e.out.push({ a, q, cp: low(to) }); };
  const txs = await list("txlist", "Transactions");
  for (const x of txs) {
    const bad = x.isError === "1" || x.txreceipt_status === "0", mine = low(x.from) === me, e = mine || +x.value > 0 ? at(x.hash, x.timeStamp) : null; if (!e) continue;
    if (mine) { e.mine = 1; e.method = (x.functionName || "").split("(")[0] || (x.methodId && x.methodId !== "0x" ? x.methodId : ""); e.to = low(x.to); e.fee = { a: C.sym, q: amt(x.gasUsed, 0) * amt(x.gasPrice, 18) + amt(x.L1FeesPaid || 0, 18) }; if (bad) e.failed = 1; }
    if (!bad) add(e, x.from, x.to, C.sym, amt(x.value, 18));
  }
  for (const x of await list("txlistinternal", "Contract payments")) if (x.isError !== "1") { const h = x.hash || x.transactionHash; if (+x.value > 0) add(at(h, x.timeStamp), x.from, x.to, C.sym, amt(x.value, 18)); }
  for (const x of await list("tokentx", "Tokens")) {
    if (!(+x.value > 0) || x.tokenDecimal === "" || x.tokenDecimal == null) continue;
    const e = at(x.hash, x.timeStamp); add(e, x.from, x.to, tokenId(ctx.reg, w.chain, x.contractAddress, x.tokenSymbol, x.tokenName), amt(x.value, +x.tokenDecimal));
  }
  let bal = null; try { const b = await get(`${base}?module=account&action=balance&address=${me}${extra}`, { gap: 420 }); if (/^\d+$/.test(b.result)) bal = { [C.sym]: amt(b.result, 18) }; } catch {}
  return { events: done(m), bal };
}
export function morEvent(w, C, x, ctx) {
  const me = w.address, low = (v) => (v || "").toLowerCase(), e = ev(w.chain, w, x.hash, Math.floor(Date.parse(x.block_timestamp) / 1000)); if (low(x.from_address) === me) { e.mine = 1; e.to = low(x.to_address); e.method = x.method_label || ""; e.fee = { a: C.sym, q: x.transaction_fee != null ? +x.transaction_fee : amt(x.receipt_gas_used, 0) * amt(x.gas_price, 18) }; }
  if (String(x.receipt_status) === "0") { e.failed = 1; return e; }
  const add = (t, a, q) => { if (!(q > 0)) return; if (low(t.to_address) === me && low(t.from_address) !== me) e.in.push({ a, q, cp: low(t.from_address) }); if (low(t.from_address) === me && low(t.to_address) !== me) e.out.push({ a, q, cp: low(t.to_address) }); };
  for (const t of x.native_transfers || []) add(t, C.sym, t.value_formatted != null ? +t.value_formatted : amt(t.value, 18));
  for (const t of x.erc20_transfers || []) { const a = tokenId(ctx.reg, w.chain, t.address, t.token_symbol, t.token_name); if ((t.possible_spam || x.possible_spam) && ctx.reg[a] && ctx.reg[a].spam == null) ctx.reg[a].spam = 1; add(t, a, t.value_formatted != null ? +t.value_formatted : amt(t.value, +t.token_decimals || 0)); }
  return e;
}
async function moralis(w, C, ctx) {
  const M = "https://deep-index.moralis.io/api/v2.2", o = { headers: { "X-API-Key": ctx.keys.moralis }, gap: 180, tell: ctx.tell }, m = new Map(); let cursor = "";
  do { const j = await get(`${M}/wallets/${w.address}/history?chain=${C.mor}&order=ASC&limit=100${cursor ? "&cursor=" + encodeURIComponent(cursor) : ""}`, o); for (const x of j.result || []) { const e = morEvent(w, C, x, ctx); m.set(e.hash, e); } cursor = j.cursor || ""; ctx.tell(`${C.name}: ${m.size} transactions read`); } while (cursor);
  let bal = null; try { bal = { [C.sym]: amt((await get(`${M}/${w.address}/balance?chain=${C.mor}`, o)).balance, 18) }; } catch {}
  return { events: done(m), bal };
}

// ---------------------------------------------------------------- Bitcoin, including extended public keys from Trezor and others
const b58c = createBase58check(sha256), h160 = (b) => ripemd160(sha256(b));
const VER = { x: 0x0488b21e, y: 0x049d7cb2, z: 0x04b24746 };
export function btcAddresses(xpub, branch, from, n) {
  const t = xpub[0], raw = b58c.decode(xpub), dv = new DataView(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)); dv.setUint32(0, VER.x); const k = HDKey.fromExtendedKey(b58c.encode(new Uint8Array(dv.buffer))).deriveChild(branch), out = [];
  for (let i = from; i < from + n; i++) { const h = h160(k.deriveChild(i).publicKey); out.push(t === "z" ? bech32.encode("bc", [0, ...bech32.toWords(h)]) : t === "y" ? b58c.encode(new Uint8Array([5, ...h160(new Uint8Array([0, 20, ...h]))])) : b58c.encode(new Uint8Array([0, ...h]))); }
  return out;
}
async function btc(w, C, ctx) {
  const hosts = ["https://mempool.space/api", "https://blockstream.info/api"], own = new Set(), raw = new Map(); let turn = 0;
  const ask = async (path) => { let err; for (let k = 0; k < 2; k++) { const h = hosts[(turn + k) % 2]; try { const j = await get(h + path, { gap: 250, tries: k ? 6 : 1, tell: ctx.tell }); if (!k) turn++; return j; } catch (e) { err = e; } } throw err; };
  const read = async (a) => { const s = (await ask(`/address/${a}`)).chain_stats; if (!s.tx_count) return 0; own.add(a); let last = ""; for (;;) { const l = await ask(`/address/${a}/txs/chain${last ? "/" + last : ""}`); for (const x of l) raw.set(x.txid, x); if (l.length < 25) break; last = l.at(-1).txid; ctx.tell(`Bitcoin: ${raw.size} transactions read`); } bal += (s.funded_txo_sum - s.spent_txo_sum) / 1e8; return s.tx_count; };
  let bal = 0;
  if (/^[xyz]pub/.test(w.address)) for (const b of [0, 1]) for (let i = 0, gap = 0; gap < 20; i++) { const [a] = btcAddresses(w.address, b, i, 1); ctx.tell(`Bitcoin: checking address ${i + 1}${b ? " (change)" : ""}`); (await read(a)) ? (gap = 0) : gap++; own.add(a); }
  else { await read(w.address); own.add(w.address); }
  const m = new Map();
  for (const x of raw.values()) {
    if (!x.status?.confirmed) continue; const e = ev("bitcoin", w, x.txid, x.status.block_time);
    const inn = x.vin.reduce((t, v) => t + (own.has(v.prevout?.scriptpubkey_address) ? v.prevout.value : 0), 0), all = x.vin.every((v) => own.has(v.prevout?.scriptpubkey_address));
    const back = x.vout.reduce((t, v) => t + (own.has(v.scriptpubkey_address) ? v.value : 0), 0);
    if (inn > 0) { e.mine = 1; const spent = inn - back; if (all) { e.fee = { a: "BTC", q: x.fee / 1e8 }; for (const v of x.vout) if (!own.has(v.scriptpubkey_address) && v.value > 0) e.out.push({ a: "BTC", q: v.value / 1e8, cp: v.scriptpubkey_address || "" }); } else if (spent > 0) e.out.push({ a: "BTC", q: spent / 1e8, cp: "" }); else if (spent < 0) e.in.push({ a: "BTC", q: -spent / 1e8, cp: "" }); }
    else if (back > 0) e.in.push({ a: "BTC", q: back / 1e8, cp: x.vin[0]?.prevout?.scriptpubkey_address || "" });
    m.set(x.txid, e);
  }
  return { events: done(m), bal: { BTC: bal }, own: [...own] };
}

// ---------------------------------------------------------------- Solana (Phantom and others)
const WSOL = "So11111111111111111111111111111111111111112";
export function solEvent(w, x, ctx) {
  const me = w.address, meta = x.meta, keys = x.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey)).concat(typeof x.transaction.message.accountKeys[0] === "string" ? [...(meta.loadedAddresses?.writable || []), ...(meta.loadedAddresses?.readonly || [])] : []);
  const hash = x.transaction.signatures[0], e = ev("solana", w, hash, x.blockTime), i = keys.indexOf(me), payer = keys[0] === me; if (payer) { e.mine = 1; e.fee = { a: "SOL", q: meta.fee / 1e9 }; }
  if (meta.err) { e.failed = 1; return e; }
  const d = {}, tok = (l, s) => { for (const b of l || []) if (b.owner === me) { const a = b.mint === WSOL ? "SOL" : solToken(ctx.reg, b.mint, b); if (a) d[a] = (d[a] || 0) + s * +(b.uiTokenAmount.uiAmountString || 0); } };
  tok(meta.postTokenBalances, 1); tok(meta.preTokenBalances, -1);
  if (i >= 0) d.SOL = (d.SOL || 0) + (meta.postBalances[i] - meta.preBalances[i]) / 1e9 + (payer ? meta.fee / 1e9 : 0);
  // rent paid into, or returned from, your own token accounts is still your SOL; small leftovers next to a swap are network costs
  const others = Object.entries(d).some(([a, q]) => a !== "SOL" && Math.abs(q) > 0); if (others && d.SOL && Math.abs(d.SOL) < 0.0125) { if (d.SOL < 0 && payer) e.fee.q += -d.SOL; delete d.SOL; }
  const cpo = keys.find((k, j) => k !== me && Math.abs((meta.postBalances[j] || 0) - (meta.preBalances[j] || 0)) > 5000) || "";
  const ow = [...(meta.preTokenBalances || []), ...(meta.postTokenBalances || [])].map((b) => b.owner).filter((o) => o && o !== me);
  for (const [a, q] of Object.entries(d)) { if (Math.abs(q) < 1e-12) continue; (q > 0 ? e.in : e.out).push({ a, q: Math.abs(q), cp: (a === "SOL" ? cpo : ow[0]) || "" }); }
  const progs = (x.transaction.message.instructions || []).map((n) => n.programId || keys[n.programIdIndex]).join(" "); if (/Stake1111/.test(progs)) e.method = "stake"; return e;
}
const SPL = { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC", Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT", "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo": "PYUSD", rndrizKT3MK1iimdxRdWabcF7Zg7AR5T4nud4EkHBof: "RENDER" };
function solToken(reg, mint, b) { if (SPL[mint]) return SPL[mint]; if (b.uiTokenAmount.decimals === 0) return null; const id = `${mint.slice(0, 6)}@solana:${mint}`; reg[id] ||= { sym: mint.slice(0, 6), name: "Solana token " + mint.slice(0, 6), p: "solana:" + mint, chain: "solana", contract: mint }; return id; }
async function sol(w, C, ctx) {
  const url = `https://mainnet.helius-rpc.com/?api-key=${ctx.keys.helius}`, m = new Map(), rpc = async (method, params) => { const j = await get(url, { body: { jsonrpc: "2.0", id: 1, method, params }, gap: 130, tell: ctx.tell }); if (j.error) throw new Error(j.error.message); return j.result; };
  let token = null, n = 0;
  do { const r = await rpc("getTransactionsForAddress", [w.address, { transactionDetails: "full", encoding: "jsonParsed", maxSupportedTransactionVersion: 0, sortOrder: "asc", limit: 100, filters: { tokenAccounts: "balanceChanged" }, ...(token ? { paginationToken: token } : {}) }]); for (const x of r.data || []) { const e = solEvent(w, x, ctx); m.set(e.hash, e); } n += r.data?.length || 0; token = r.paginationToken; ctx.tell(`Solana: ${n} transactions read`); } while (token);
  let bal = null; try { bal = { SOL: (await rpc("getBalance", [w.address])).value / 1e9 }; } catch {}
  const mints = Object.values(ctx.reg).filter((r) => r.chain === "solana" && r.sym === r.contract.slice(0, 6)); // names for tokens
  for (let i = 0; i < mints.length; i += 100) { try { for (const a of await rpc("getAssetBatch", { ids: mints.slice(i, i + 100).map((x) => x.contract) })) { const r = mints.find((x) => x.contract === a?.id), md = a?.content?.metadata; if (r && md) { r.sym = (a.token_info?.symbol || md.symbol || r.sym).slice(0, 24); r.name = (md.name || r.name).slice(0, 60); } } } catch { break; } }
  return { events: done(m), bal };
}

// ---------------------------------------------------------------- XRP Ledger: read what each transaction did to your balances
const cur = (c) => { if (c.length !== 40) return c; const s = c.replace(/(00)+$/, "").match(/../g).map((h) => String.fromCharCode(parseInt(h, 16))).join(""); return /^[\x20-\x7e]+$/.test(s) ? s : c.slice(0, 8); };
export function xrpEvent(w, t, ctx) {
  const x = t.tx_json || t.tx, meta = t.meta, me = w.address, hash = t.hash || x.hash, ts = (x.date ?? t.date) + 946684800, e = ev("xrpl", w, hash, ts), mine = x.Account === me;
  if (mine) { e.mine = 1; e.fee = { a: "XRP", q: +x.Fee / 1e6 }; } e.method = x.TransactionType;
  const d = {}, bump = (a, q) => { if (q) d[a] = (d[a] || 0) + q; };
  for (const n of meta.AffectedNodes || []) {
    const k = Object.keys(n)[0], v = n[k], f = v.FinalFields || v.NewFields || {}, p = v.PreviousFields || {};
    if (v.LedgerEntryType === "AccountRoot" && f.Account === me) { if (k === "CreatedNode") bump("XRP", +f.Balance / 1e6); else if (k === "DeletedNode") bump("XRP", -(+(p.Balance ?? f.Balance)) / 1e6); else if (p.Balance != null) bump("XRP", (+f.Balance - +p.Balance) / 1e6); }
    if (v.LedgerEntryType === "RippleState") { const lo = f.LowLimit?.issuer, hi = f.HighLimit?.issuer; if (lo !== me && hi !== me) continue; const s = lo === me ? 1 : -1, now = k === "CreatedNode" ? +f.Balance.value : +f.Balance.value, was = k === "CreatedNode" ? 0 : p.Balance ? +p.Balance.value : now, iss = lo === me ? hi : lo, c = cur(f.Balance.currency); bump(tokenId(ctx.reg, "xrpl", f.Balance.currency + "." + iss, c, c), s * (now - was)); }
  }
  if (mine && d.XRP != null) { d.XRP += e.fee.q; if (Math.abs(d.XRP) < 1e-7) delete d.XRP; }
  const cp = mine ? x.Destination || "" : x.Account; for (const [a, q] of Object.entries(d)) if (Math.abs(q) > 1e-12) (q > 0 ? e.in : e.out).push({ a, q: +Math.abs(q).toPrecision(15), cp });
  if (meta.TransactionResult !== "tesSUCCESS") e.failed = 1; return e;
}
async function xrp(w, C, ctx) {
  const m = new Map(); let marker, n = 0, bal = null;
  do { const r = (await get("https://xrplcluster.com/", { body: { method: "account_tx", params: [{ account: w.address, ledger_index_min: -1, ledger_index_max: -1, forward: true, limit: 200, ...(marker ? { marker } : {}) }] }, gap: 300, tell: ctx.tell })).result; if (r.error) { if (r.error === "actNotFound") break; throw new Error(r.error_message || r.error); } for (const t of r.transactions) if (t.validated !== false && (t.tx || t.tx_json)) { const e = xrpEvent(w, t, ctx); m.set(e.hash, e); } n += r.transactions.length; ctx.tell(`XRP Ledger: ${n} transactions read`); marker = r.marker; } while (marker);
  try { const r = (await get("https://xrplcluster.com/", { body: { method: "account_info", params: [{ account: w.address, ledger_index: "validated" }] } })).result; if (r.account_data) bal = { XRP: +r.account_data.Balance / 1e6 }; } catch {}
  return { events: done(m), bal };
}

// ---------------------------------------------------------------- Stellar. The free servers keep about one year.
export function xlmEvents(w, ops, trades, ctx) {
  const me = w.address, m = new Map(), ts = (s) => Date.parse(s) / 1000, aid = (t, c, i) => (t === "native" ? "XLM" : tokenId(ctx.reg, "stellar", `${c}.${i}`, c, c)), at = (h, t) => { let e = m.get(h); if (!e) m.set(h, (e = ev("stellar", w, h, t))); return e; };
  for (const o of ops) {
    const e = at(o.transaction_hash, ts(o.created_at)), tx = o.transaction; if (tx?.fee_account === me) { e.mine = 1; e.fee = { a: "XLM", q: +tx.fee_charged / 1e7 }; } e.method = o.type;
    const inn = (a, q, cp) => q > 0 && e.in.push({ a, q, cp }), out = (a, q, cp) => q > 0 && e.out.push({ a, q, cp });
    if (o.type === "create_account") { if (o.account === me) inn("XLM", +o.starting_balance, o.funder); else if (o.funder === me) out("XLM", +o.starting_balance, o.account); }
    else if (o.type === "payment") { const a = aid(o.asset_type, o.asset_code, o.asset_issuer); if (o.to === me && o.from !== me) inn(a, +o.amount, o.from); if (o.from === me && o.to !== me) out(a, +o.amount, o.to); }
    else if (/^path_payment/.test(o.type)) { if (o.to === me) inn(aid(o.asset_type, o.asset_code, o.asset_issuer), +o.amount, o.from); if (o.from === me) out(aid(o.source_asset_type, o.source_asset_code, o.source_asset_issuer), +o.source_amount, o.to); }
    else if (o.type === "account_merge") { if (o.amount) o.into === me ? inn("XLM", +o.amount, o.account) : out("XLM", +o.amount, o.into); }
    for (const c of o.asset_balance_changes || []) { const a = aid(c.asset_type, c.asset_code, c.asset_issuer); if (c.to === me) inn(a, +c.amount, c.from); if (c.from === me) out(a, +c.amount, c.to); }
  }
  for (const t of trades) { const e = at("trade-" + t.id, ts(t.ledger_close_time)), base = t.base_account === me, A = aid(t.base_asset_type, t.base_asset_code, t.base_asset_issuer), B = aid(t.counter_asset_type, t.counter_asset_code, t.counter_asset_issuer), sellsBase = base ? t.base_is_seller !== false || true : false; e.method = "trade";
    if (base) { e.out.push({ a: A, q: +t.base_amount, cp: t.counter_account || "" }); e.in.push({ a: B, q: +t.counter_amount, cp: "" }); } else { e.out.push({ a: B, q: +t.counter_amount, cp: t.base_account || "" }); e.in.push({ a: A, q: +t.base_amount, cp: "" }); } }
  return done(m);
}
async function xlm(w, C, ctx) {
  const H = "https://horizon.stellar.org", all = async (path, label) => { const out = []; let c = ""; for (;;) { const j = await get(`${H}/accounts/${w.address}/${path}${path.includes("?") ? "&" : "?"}limit=200&order=asc${c ? "&cursor=" + c : ""}`, { gap: 300, tell: ctx.tell }).catch((e) => { if (e.status === 404) return null; throw e; }); const l = j?._embedded.records || []; out.push(...l); ctx.tell(`Stellar ${label}: ${out.length} read`); if (l.length < 200) return out; c = l.at(-1).paging_token; } };
  const first = await get(`${H}/ledgers?limit=1&order=asc`), from = first._embedded.records[0]?.closed_at?.slice(0, 10);
  const ops = await all("payments?join=transactions", "payments"), trades = await all("trades", "trades"), acc = await get(`${H}/accounts/${w.address}`).catch(() => null);
  const native = acc?.balances?.find((b) => b.asset_type === "native");
  return { events: xlmEvents(w, ops, trades, ctx), bal: native ? { XLM: +native.balance } : null, note: `Stellar's free servers only go back to ${from}. Older ones can still be seen at stellar.expert. Add them with the blank form under Files.`, since: from };
}

// ---------------------------------------------------------------- Cardano, by stake key so every address in the wallet counts
async function ada(w, C, ctx) {
  const K = "https://api.koios.rest/api/v1", h = { authorization: "Bearer " + ctx.keys.koios }, call = (p, body) => get(K + p, { body, headers: h, gap: 180, tell: ctx.tell });
  let stake = w.address.startsWith("stake1") ? w.address : (await call("/address_info", { _addresses: [w.address] }))[0]?.stake_address, own = new Set([w.address]), txs = [];
  if (stake) { const r = await call("/account_addresses", { _stake_addresses: [stake] }); for (const a of r[0]?.addresses || []) own.add(a); for (let o = 0; ; o += 1000) { const l = await get(`${K}/account_txs?_stake_address=${stake}&offset=${o}&limit=1000`, { headers: h, gap: 180 }); txs.push(...l); if (l.length < 1000) break; } }
  else for (let o = 0; ; o += 1000) { const l = await call(`/address_txs?offset=${o}&limit=1000`, { _addresses: [w.address] }); txs.push(...l); if (l.length < 1000) break; }
  const m = new Map(), ids = [...new Set(txs.map((t) => t.tx_hash))], isOwn = (u) => own.has(u.payment_addr?.bech32) || (stake && u.stake_addr === stake);
  for (let i = 0; i < ids.length; i += 25) {
    ctx.tell(`Cardano: ${i} of ${ids.length} transactions read`);
    for (const t of await call("/tx_info", { _tx_hashes: ids.slice(i, i + 25), _inputs: true, _assets: true, _withdrawals: true, _metadata: false, _certs: false, _scripts: false, _bytecode: false })) {
      const e = ev("cardano", w, t.tx_hash, t.tx_timestamp), d = {}, put = (u, s) => { if (!isOwn(u)) return; d.ADA = (d.ADA || 0) + (s * +u.value) / 1e6; for (const a of u.asset_list || []) { const n = (a.asset_name || "").replace(/^(000de140|0014df10|000643b0)/, "").match(/../g)?.map((x) => String.fromCharCode(parseInt(x, 16))).join("") || "?", id = tokenId(ctx.reg, "cardano", a.policy_id + a.asset_name, /^[\x20-\x7e]+$/.test(n) ? n : "?", n); d[id] = (d[id] || 0) + s * amt(a.quantity, a.decimals || 0); } };
      for (const u of t.inputs || []) put(u, -1); for (const u of t.outputs || []) put(u, 1);
      const mine = (t.inputs || []).some(isOwn), wd = (t.withdrawals || []).filter((x) => x.stake_addr === stake).reduce((s, x) => s + +x.amount / 1e6, 0);
      if (mine) { e.mine = 1; e.fee = { a: "ADA", q: +t.fee / 1e6 }; d.ADA = (d.ADA || 0) + e.fee.q - wd; } // rewards you withdraw were counted as income when you earned them
      const cp = (mine ? (t.outputs || []) : (t.inputs || [])).find((u) => !isOwn(u))?.payment_addr?.bech32 || ""; const tokens = Object.entries(d).some(([a, q]) => a !== "ADA" && Math.abs(q) > 0);
      for (const [a, q] of Object.entries(d)) { if (Math.abs(q) < 1e-9) continue; if (a === "ADA" && tokens && Math.abs(q) < 2.6 && q > 0) { continue; } (q > 0 ? e.in : e.out).push({ a, q: Math.abs(q), cp }); }
      m.set(t.tx_hash, e);
    }
  }
  let bal = null;
  if (stake) { const r = await call("/account_reward_history", { _stake_addresses: [stake] }).catch(() => []); const list = r[0]?.rewards || r || []; for (const x of list) { const ep = x.spendable_epoch ?? x.earned_epoch + 2, q = +x.amount / 1e6; if (q > 0) { const e = ev("cardano", w, `reward-${ep}-${x.type || ""}`, 1596059091 + (ep - 208) * 432000); e.in.push({ a: "ADA", q, cp: "staking" }); e.label = "reward"; m.set(e.hash, e); } } const inf = await call("/account_info", { _stake_addresses: [stake] }).catch(() => []); if (inf[0]) bal = { ADA: +inf[0].total_balance / 1e6 }; }
  return { events: done(m), bal };
}

// ---------------------------------------------------------------- Polkadot. Balances moved to Asset Hub on November 4, 2025.
async function dot(w, C, ctx) {
  const m = new Map(); let miss = "";
  for (const [host, tag] of [["https://polkadot-api.statescan.io", "relay"], ["https://statemint-api.statescan.io", "hub"]]) {
    try { for (let p = 0; ; p++) { const j = await get(`${host}/accounts/${w.address}/transfers?page=${p}&page_size=100`, { gap: 250, tell: ctx.tell }); for (const t of j.items || []) { if (t.isNativeAsset === false && t.assetId != null) continue; const i = t.indexer, h = `${tag === "hub" ? "hub-" : ""}${i.blockHeight}-${i.extrinsicIndex ?? "e" + i.eventIndex}`, e = m.get(h) || ev("polkadot", w, h, Math.floor(i.blockTime / 1000)), q = amt(t.balance, 10); if (t.to === w.address && t.from !== w.address) e.in.push({ a: "DOT", q, cp: t.from }); if (t.from === w.address && t.to !== w.address) { e.mine = 1; e.out.push({ a: "DOT", q, cp: t.to }); } m.set(h, e); } ctx.tell(`Polkadot: ${m.size} transfers read`); if (((p + 1) * 100) >= (j.total || 0) || !j.items?.length) break; } }
    catch (x) { miss = tag === "hub" ? "Transfers after November 4, 2025 couldn't be read, because Polkadot moved to a second network that didn't answer. " : (() => { throw x; })(); }
  }
  return { events: done(m), bal: null, note: miss + "Polkadot staking rewards and network fees aren't in this free source. If you staked DOT, add the rewards with the blank form under Files." };
}
// ---------------------------------------------------------------- Constellation (DAG)
async function dag(w, C, ctx) {
  const B = "https://be-mainnet.constellationnetwork.io", m = new Map(); let next = "", n = 0;
  do { const j = await get(`${B}/addresses/${w.address}/transactions?limit=100${next ? "&next=" + encodeURIComponent(next) : ""}`, { gap: 250, tell: ctx.tell }).catch((e) => { if (e.status === 404) return { data: [] }; throw e; }); for (const t of j.data || []) { const e = ev("constellation", w, t.hash, Math.floor(Date.parse(t.timestamp) / 1000)), q = t.amount / 1e8; if (t.source === w.address) { e.mine = 1; if (t.fee) e.fee = { a: "DAG", q: t.fee / 1e8 }; if (t.destination !== w.address) e.out.push({ a: "DAG", q, cp: t.destination }); } else e.in.push({ a: "DAG", q, cp: t.source }); m.set(t.hash, e); } n += j.data?.length || 0; ctx.tell(`Constellation: ${n} transactions read`); next = j.meta?.next && j.data?.length ? j.meta.next : ""; } while (next);
  let bal = null; try { bal = { DAG: (await get(`${B}/addresses/${w.address}/balance`)).data.balance / 1e8 }; } catch {}
  return { events: done(m), bal, note: "DAG staking and node rewards, and coins held since before the 2022 network upgrade, aren't listed as transactions. If the balance is off, that's the likely reason." };
}
const READ = { evm, mor: moralis, btc, sol, xrp, xlm, ada, dot, dag };
export async function pull(w, ctx) {                 // ctx: {keys, reg, tell}
  const C = CHAINS[w.chain]; if (C.need && !ctx.keys[C.need]) { const e = new Error(`${C.name} needs a free key first.`); e.need = C.need; throw e; }
  return READ[C.kind](w, C, ctx);
}
