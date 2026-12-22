// Fills in the real IRS forms. The blank forms and the position of every box come from docs/forms, which GitHub keeps up to date.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
const INK = rgb(0.05, 0.1, 0.35), BLACK = rgb(0, 0, 0), GREY = rgb(0.45, 0.45, 0.45);
const ansi = (s) => String(s ?? "").replace(/[\u2018\u2019]/g, "'").replace(/\u2026/g, "...").replace(/[^\x20-\x7e\xa1-\xff]/g, "?");
export const cash = (v) => { const a = Math.abs(v), s = a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return a < 0.005 ? "0.00" : v < 0 ? `(${s})` : s; };
export const LINE = { A: "1b", G: "1b", B: "2", H: "2", C: "3", I: "3", D: "8b", J: "8b", E: "9", K: "9", F: "10", L: "10" };
const SHORT = "ABCGHI";
// rows: [{box, desc, id, acq, sold, usd, cost, gain}] with amounts already rounded to cents and dates as mm/dd/yyyy
export async function makeForms({ year, rows, name = "", forms, pdfs, carry = 0, only = true, limit = 3000, mode = "auto" }) {
  const doc = await PDFDocument.create(), F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold); doc.setTitle(`${year} Form 8949 and Schedule D, crypto`); doc.setProducer("Crypto tax tracker"); doc.setCreator("Crypto tax tracker");
  const tw = (s, z, f = F) => f.widthOfTextAtSize(s, z);
  const put = (pg, r, s, o = {}) => { s = ansi(s); if (!s) return; let z = o.size || 7.5; const w = r[2] - r[0] - 4; while (tw(s, z) > w && z > 3.6) z -= 0.1; const x = o.right ? r[2] - 2 - tw(s, z) : o.center ? (r[0] + r[2] - tw(s, z)) / 2 : r[0] + 2; pg.drawText(s, { x, y: r[1] + (o.dy ?? (Math.min(r[3] - r[1], 12) - z) / 2 + 1), size: z, font: F, color: INK }); };
  const by = {}; for (const r of rows) (by[r.box] ||= []).push(r); const tot = (l) => ({ usd: l.reduce((t, x) => t + x.usd, 0), cost: l.reduce((t, x) => t + x.cost, 0), gain: l.reduce((t, x) => t + x.gain, 0) });
  const f8 = forms?.f8949, sd = forms?.schD, haveForm = f8?.ok && pdfs?.f8949, haveD = sd?.ok && pdfs?.schD; const per = haveForm ? f8.pages[0].rows.length : 0;
  const list = mode === "list" || !haveForm || (mode === "auto" && rows.length > per * 20);
  // ---- Schedule D
  if (haveD) {
    const src = await PDFDocument.load(pdfs.schD, { ignoreEncryption: true }), em = await doc.embedPdf(src, src.getPageIndices()), pg = em.map((e) => { const p = doc.addPage([e.width, e.height]); p.drawPage(e); return p; });
    put(pg[0], sd.name, name, { size: 9 }); const net = { s: 0, l: 0 };
    for (const [n, r] of Object.entries(sd.lines)) { const l = Object.entries(by).filter(([b]) => LINE[b] === n).flatMap(([, x]) => x); if (!l.length) continue; const t = tot(l); put(pg[0], r[0], cash(t.usd), { right: 1 }); put(pg[0], r[1], cash(t.cost), { right: 1 }); put(pg[0], r[3], cash(t.gain), { right: 1 }); }
    for (const [b, l] of Object.entries(by)) net[SHORT.includes(b) ? "s" : "l"] += tot(l).gain;
    const one = (n, v, bare) => { const o = sd.one[n]; if (o) put(pg[o.page], o.r, bare ? cash(Math.abs(v)).replace(/[()]/g, "") : cash(v), { right: 1 }); };
    if (only) { const cs = Math.abs(carry.st ?? 0), cl = Math.abs(carry.lt ?? 0); if (cs) one("6", cs, 1); if (cl) one("14", cl, 1); const s = net.s - cs, l = net.l - cl; one("7", s); one("15", l); one("16", s + l); if (s + l < 0) one("21", Math.min(limit, -(s + l)), 1); }
  }
  // ---- Form 8949
  const slot = (l, n) => { const o = []; for (let i = 0; i < l.length; i += n) o.push(l.slice(i, i + n)); return o; };
  if (haveForm) {
    const src = await PDFDocument.load(pdfs.f8949, { ignoreEncryption: true }), em = await doc.embedPdf(src, [0, 1]), parts = [[], []];
    for (const b of Object.keys(by).sort()) { const k = SHORT.includes(b) ? 0 : 1, n = f8.pages[k].rows.length; if (list) { const t = tot(by[b]); parts[k].push({ b, l: [{ desc: "See attached list, box " + b, code: "M", adj: 0, ...t }] }); } else for (const l of slot(by[b], n)) parts[k].push({ b, l }); }
    for (let i = 0; i < Math.max(parts[0].length, parts[1].length); i++) for (const k of [0, 1]) {
      const e = em[k], p = doc.addPage([e.width, e.height]), g = f8.pages[k], part = parts[k][i]; p.drawPage(e); put(p, g.name, name, { size: 9 }); if (!part) continue;
      const c = g.boxes[part.b]; p.drawText("X", { x: (c[0] + c[2]) / 2 - 2.9, y: c[1] + 1, size: 8.5, font: B, color: INK });
      part.l.forEach((r, j) => { const f = g.rows[j]; put(p, f[0], r.desc, { dy: r.id ? 12.5 : 4, size: 8 }); if (r.id) put(p, f[0], "ID " + short(r.id), { dy: 4, size: 6 }); put(p, f[1], r.acq, { size: 7.5, center: 1 }); put(p, f[2], r.sold, { size: 7.5, center: 1 }); put(p, f[3], cash(r.usd), { right: 1 }); put(p, f[4], cash(r.cost), { right: 1 }); if (r.code) { put(p, f[5], r.code, { center: 1 }); put(p, f[6], "0.00", { right: 1 }); } put(p, f[7], cash(r.gain), { right: 1 }); });
      const t = tot(part.l), q = g.total; put(p, q[0], cash(t.usd), { right: 1 }); put(p, q[1], cash(t.cost), { right: 1 }); if (part.l[0].code) put(p, q[2], "0.00", { right: 1 }); put(p, q[3], cash(t.gain), { right: 1 });
    }
  }
  // ---- The attached list, in the same layout as Form 8949
  if (list) {
    const W = 792, H = 612, X = [36, 262, 322, 382, 462, 542, 580, 640, 756], head = ["(a) Description, and transaction ID", "(b) Acquired", "(c) Sold", "(d) Proceeds", "(e) Cost", "(f) Code", "(g) Adj.", "(h) Gain or (loss)"], right = [0, 0, 0, 1, 1, 0, 1, 1]; let n = 0;
    for (const b of Object.keys(by).sort()) { const st = SHORT.includes(b), pages = slot(by[b], 34); pages.forEach((l, i) => {
      const p = doc.addPage([W, H]); n++; const T = (s, x, y, z = 7, f = F, c = BLACK) => p.drawText(ansi(s), { x, y, size: z, font: f, color: c }), R = (s, x, y, z = 7, f = F) => T(s, x - tw(ansi(s), z, f), y, z, f);
      T(`Form 8949 (${year}) attached list. ${st ? "Part I, short-term" : "Part II, long-term"}, box ${b} checked`, 36, 572, 12, B); T(`Name: ${name || "______________________________"}`, 36, 554, 9); T("Social security number: ____ - ___ - _____", 330, 554, 9); R(`Box ${b}, page ${i + 1} of ${pages.length}`, 756, 572, 9);
      p.drawLine({ start: { x: 36, y: 532 }, end: { x: 756, y: 532 }, thickness: 0.8, color: BLACK }); head.forEach((h, c) => (right[c] ? R(h, X[c + 1] - 4, 537, 7, B) : T(h, X[c], 537, 7, B)));
      l.forEach((r, j) => { const y = 521 - j * 13.6; if (j % 2) p.drawRectangle({ x: 36, y: y - 3.6, width: 720, height: 13.6, color: rgb(0.955, 0.965, 0.98) }); T(r.desc, 36, y, 7.2); if (r.id) { const s = "ID " + r.id, w = tw(ansi(r.desc), 7.2) + 6; let z = 5; const s2 = tw(ansi(s), z) > 224 - w ? "ID " + short(r.id) : s; T(s2, 36 + w, y, z, F, GREY); } T(r.acq, X[1], y); T(r.sold, X[2], y); R(cash(r.usd), X[4] - 4, y); R(cash(r.cost), X[5] - 4, y); R(cash(r.gain), X[8] - 4, y); });
      const y = 521 - l.length * 13.6 - 4; p.drawLine({ start: { x: 36, y: y + 11 }, end: { x: 756, y: y + 11 }, thickness: 0.8, color: BLACK }); const last = i === pages.length - 1, t = tot(last ? by[b] : l); T(last ? `Total, box ${b}. Goes to Schedule D line ${LINE[b]}` : "Total, this page", 36, y, 7.5, B); R(cash(t.usd), X[4] - 4, y, 7.5, B); R(cash(t.cost), X[5] - 4, y, 7.5, B); R(cash(t.gain), X[8] - 4, y, 7.5, B);
    }); }
  }
  if (!doc.getPageCount()) { const p = doc.addPage([612, 792]); p.drawText(`No crypto sales in ${year}.`, { x: 60, y: 700, size: 14, font: F }); }
  return { bytes: await doc.save(), pages: doc.getPageCount(), list, haveForm, haveD };
}
const short = (s) => (s.length > 34 ? s.slice(0, 16) + "..." + s.slice(-12) : s);
