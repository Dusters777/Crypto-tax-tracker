// Past dollar prices from DefiLlama, kept so each one is only asked for once.
import { get } from "./chains.js";
import { needs } from "./classify.js";
export async function fillPrices(st, tell = () => {}) {
  const want = needs(st); if (!want.length) return { asked: 0, missing: 0 };
  const by = new Map(); for (const n of want) (by.get(n.p) || by.set(n.p, []).get(n.p)).push(n);
  const groups = []; let cur = [], size = 0;             // keep each request to a sensible length
  for (const [p, l] of by) for (let i = 0; i < l.length; i += 60) { const part = l.slice(i, i + 60); if (cur.length && (size + part.length > 150 || cur.length >= 25)) { groups.push(cur); cur = []; size = 0; } cur.push([p, part]); size += part.length; }
  if (cur.length) groups.push(cur);
  let done = 0, missing = 0;
  for (const g of groups) {
    tell(`Past prices: ${done} of ${want.length}`);
    const ask = {}; for (const [p, l] of g) ask[p] = [...(ask[p] || []), ...l.map((x) => x.ts)];
    let j; try { j = await get("https://coins.llama.fi/batchHistorical?coins=" + encodeURIComponent(JSON.stringify(ask)) + "&searchWidth=4h", { gap: 250, tell }); }
    catch (e) { if (e.status !== 400) throw e; j = { coins: {} }; for (const [p, l] of Object.entries(ask)) try { Object.assign(j.coins, (await get("https://coins.llama.fi/batchHistorical?coins=" + encodeURIComponent(JSON.stringify({ [p]: l })) + "&searchWidth=4h", { gap: 250, tell })).coins); } catch (x) { if (x.status !== 400) throw x; } }
    for (const [p, l] of g) { const got = (j.coins?.[p] || j.coins?.[p.toLowerCase()])?.prices || []; for (const n of l) { let b = null; for (const q of got) if (q.price > 0 && Math.abs(q.timestamp - n.ts) <= 4 * 3600 && (!b || Math.abs(q.timestamp - n.ts) < Math.abs(b.timestamp - n.ts))) b = q; st.prices[n.k] = b ? b.price : null; if (!b) missing++; } }
    done += g.reduce((t, [, l]) => t + l.length, 0);
  }
  return { asked: want.length, missing };
}
export async function nowPrices(st, ids) {              // today's prices, for the coins you hold
  const { coin } = await import("./assets.js"); const l = ids.map((a) => [a, coin(st.reg, a).p]).filter((x) => x[1]), out = {};
  for (let i = 0; i < l.length; i += 80) { const j = await get("https://coins.llama.fi/prices/current/" + l.slice(i, i + 80).map((x) => encodeURIComponent(x[1])).join(","), { gap: 200 }); for (const [a, p] of l.slice(i, i + 80)) { const c = j.coins?.[p] || j.coins?.[p.toLowerCase()]; if (c?.price > 0) out[a] = c.price; } }
  return out;
}
