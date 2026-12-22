// Works out where every box is on the IRS forms from the forms themselves: positions of the fillable fields plus the printed letters and line numbers.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
const near = (a, b, t = 3) => Math.abs(a - b) <= t;
export async function pages(bytes) {
  const pdf = await getDocument({ data: bytes.slice(), useSystemFonts: true, verbosity: 0 }).promise, out = [];
  for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i), t = await p.getTextContent(), a = await p.getAnnotations(); out.push({ size: p.view, text: t.items.filter((x) => x.str?.trim()).map((x) => ({ s: x.str.trim(), x: x.transform[4], y: x.transform[5], w: x.width })), fields: a.filter((x) => x.fieldType).map((x) => ({ n: x.fieldName, t: x.fieldType, cb: !!x.checkBox, r: x.rect.map((v) => Math.round(v * 100) / 100) })) }); }
  return out;
}
const mid = (r) => (r[1] + r[3]) / 2;
const byRow = (f) => { const rows = []; for (const x of [...f].sort((a, b) => mid(b.r) - mid(a.r) || a.r[0] - b.r[0])) { const l = rows.find((q) => near(mid(q[0].r), mid(x.r), 4)); l ? l.push(x) : rows.push([x]); } rows.forEach((l) => l.sort((a, b) => a.r[0] - b.r[0])); return rows; };
function check(P, year, what) { const all = P.map((p) => p.text.map((t) => t.s).join(" ")).join(" "); if (/DRAFT/.test(all) && /do not file/i.test(all)) return { draft: true }; if (!all.includes(String(year))) throw new Error(`the ${what} doesn't say ${year}`); return null; }
export async function layout8949(bytes, year) {
  const P = await pages(bytes), d = check(P, year, "form"); if (d) return d; const want = year >= 2025 ? [["A", "B", "C", "G", "H", "I"], ["D", "E", "F", "J", "K", "L"]] : [["A", "B", "C"], ["D", "E", "F"]], out = [];
  if (P.length < 2) throw new Error("it doesn't have two pages");
  for (let k = 0; k < 2; k++) {
    const p = P[k], tx = p.fields.filter((f) => f.t === "Tx"), rows = byRow(tx), head = rows[0], tot = rows.at(-1), boxes = {};
    // each line has a tall description cell and seven short ones that share its bottom edge
    const body = rows.filter((l) => l.length >= 7).map((l) => (l.length === 8 ? l : [tx.find((f) => f.r[0] < l[0].r[0] - 20 && near(f.r[1], l[0].r[1])), ...l])).filter((l) => l[0] && l.length === 8);
    if (head.length !== 2) throw new Error(`page ${k + 1} has ${head.length} name fields`); if (body.length < 8) throw new Error(`page ${k + 1} has ${body.length} full rows`); if (tot.length !== 5 && tot.length !== 4) throw new Error(`page ${k + 1} has ${tot.length} total fields`);
    for (const c of p.fields.filter((f) => f.cb)) { const l = p.text.filter((t) => t.x >= c.r[0] - 2 && t.x < c.r[2] + 30 && near(t.y + 3, mid(c.r), 8)).sort((a, b) => a.x - b.x).map((t) => t.s).join(" ").match(/\(?\b([A-L])\)/); if (l) boxes[l[1]] = c.r; }
    for (const b of want[k]) if (!boxes[b]) throw new Error(`box ${b} wasn't found on page ${k + 1}`); if (Object.keys(boxes).length !== want[k].length) throw new Error(`page ${k + 1} has boxes ${Object.keys(boxes)}`);
    out.push({ name: head[0].r, id: head[1].r, boxes, rows: body.map((l) => l.map((f) => f.r)), total: (tot.length === 5 ? [tot[0], tot[1], tot[3], tot[4]] : tot).map((f) => f.r) });
  }
  return { ok: true, pages: out };
}
export async function layoutD(bytes, year) {
  const P = await pages(bytes), d = check(P, year, "schedule"); if (d) return d; const lines = {}, p = P[0], tx = p.fields.filter((f) => f.t === "Tx"), rows = byRow(tx), head = rows[0]; if (head.length !== 2) throw new Error(`it has ${head.length} name fields`);
  const label = (pg, y) => pg.text.filter((t) => t.x < 75 && /^\d{1,2}[ab]?$/.test(t.s)).map((t) => ({ s: t.s, d: t.y - y })).filter((t) => t.d > -6 && t.d < 32).sort((a, b) => a.d - b.d)[0]?.s;
  for (const l of rows.slice(1)) if (l.length === 4) { const n = label(p, l[0].r[1]); if (n) lines[n] = l.map((f) => f.r); }
  for (const n of ["1b", "2", "3", "8b", "9", "10"]) if (!lines[n]) throw new Error(`line ${n} wasn't found (found ${Object.keys(lines)})`);
  const one = {}; for (const [i, pg] of P.entries()) for (const f of pg.fields.filter((x) => x.t === "Tx" && x.r[0] > 400)) { const l = byRow(pg.fields.filter((x) => x.t === "Tx")).find((q) => q.includes(f)); if (l.length > 1) continue; const n = pg.text.filter((t) => /^\d{1,2}$/.test(t.s) && t.x < f.r[0] && t.x > f.r[0] - 40 && near(t.y + 3, mid(f.r), 6))[0]?.s; if (n) one[n] = { page: i, r: f.r }; }
  for (const n of ["6", "7", "14", "15", "16", "21"]) if (!one[n]) throw new Error(`line ${n} wasn't found (found ${Object.keys(one)})`);
  return { ok: true, name: head[0].r, id: head[1].r, lines, one };
}
if (process.argv[1]?.endsWith("layout.mjs")) { const { readFileSync } = await import("node:fs"); const P = await pages(new Uint8Array(readFileSync(process.argv[2]))); for (const p of P) { console.log("== page", p.size); for (const l of byRow(p.fields)) console.log(l.map((f) => `${f.cb ? "[x]" : ""}${f.n.split(".").pop()}@${f.r.map(Math.round)}`).join("  ").slice(0, 400)); for (const t of p.text) if (t.x < 90 || /^\(?[A-L]\)/.test(t.s)) console.log("T", Math.round(t.x), Math.round(t.y), t.s.slice(0, 60)); } }
