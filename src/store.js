// Everything is kept in this browser only.
export const fresh = () => ({ v: 1, year: 2025, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York", set: { st: 0.22, lt: 0.15, state: 0, limit: 3000, only: true, name: "", mode: "auto" }, carry: {}, wallets: [], events: {}, reg: {}, edits: {}, links: [], joins: [], apart: [], sure: {}, alias: {}, prices: {}, sample: false });
const DB = "crypto-tax-tracker"; let db = null, mem = {};
const open = () => new Promise((ok) => { try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); r.onblocked = () => ok(null); } catch { ok(null); } });
const tx = (mode, f) => new Promise((ok, no) => { const t = db.transaction("kv", mode), r = f(t.objectStore("kv")); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error); });
export async function load(k) { db ||= await open(); if (!db) return mem[k]; try { return await tx("readonly", (s) => s.get(k)); } catch { return mem[k]; } }
export async function put(k, v) { db ||= await open(); mem[k] = v; if (!db) return false; try { await tx("readwrite", (s) => s.put(v, k)); return true; } catch { return false; } }
export const kept = () => !!db;
export const askKeep = () => { try { navigator.storage?.persist?.(); } catch {} };
// A backup holds everything except your keys
export const backup = (st) => JSON.stringify({ app: "crypto-tax-tracker", saved: new Date().toISOString(), state: st });
export function restore(text) { const j = JSON.parse(text); if (j.app !== "crypto-tax-tracker" || !j.state?.wallets || !j.state.events) throw new Error("This isn't a backup from this app."); const s = { ...fresh(), ...j.state }; s.set = { ...fresh().set, ...s.set }; return s; }
