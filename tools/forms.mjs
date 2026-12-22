// Runs on GitHub once a week. Looks on irs.gov for the final Form 8949 and Schedule D of every year since 2024,
// saves any new or corrected one, and works out where each box is, so the app can fill it in.
// If a form no longer looks the way the app expects, it's saved but marked "check", and the app won't fill it.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { layout8949, layoutD } from "./layout.mjs";
const dir = "docs/forms", file = dir + "/index.json"; mkdirSync(dir, { recursive: true });
const old = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { years: {} }, idx = { checked: old.checked, years: structuredClone(old.years) };
const now = new Date(), last = now.getUTCFullYear(); let changed = false;
for (let y = 2024; y <= last; y++) for (const [key, name, read] of [["f8949", "f8949", layout8949], ["schD", "f1040sd", layoutD]]) {
  const url = `https://www.irs.gov/pub/irs-prior/${name}--${y}.pdf`, path = `${dir}/${name}-${y}.pdf`;
  let bytes = null;
  try { const r = await fetch(url, { headers: { "user-agent": "crypto-tax-tracker form check" }, signal: AbortSignal.timeout(60000) }); if (r.ok) bytes = new Uint8Array(await r.arrayBuffer()); else console.log(y, name, "not published yet:", r.status); } catch (e) { console.log(y, name, "couldn't be checked:", e.message); }
  if (bytes && !(bytes[0] === 0x25 && bytes[1] === 0x50)) { console.log(y, name, "wasn't a PDF"); bytes = null; }
  const have = existsSync(path) ? new Uint8Array(readFileSync(path)) : null; if (!bytes) { if (!have) continue; bytes = have; }
  let lay; try { lay = await read(bytes, y); } catch (e) { lay = { ok: false, why: e.message }; }
  if (lay.draft) { console.log(y, name, "is still a draft"); continue; }
  const same = have && Buffer.compare(Buffer.from(have), Buffer.from(bytes)) === 0; if (!same) { writeFileSync(path, bytes); changed = true; }
  const rec = { file: `${name}-${y}.pdf`, ...lay }; if (JSON.stringify(idx.years[y]?.[key]) !== JSON.stringify(rec)) { (idx.years[y] ||= {})[key] = rec; changed = true; }
  console.log(y, name, lay.ok ? "ready" : "saved, but needs a person to look at it: " + lay.why, same ? "(no change)" : "(new)");
}
const day = now.toISOString().slice(0, 10); if (changed || !old.checked || day.slice(0, 7) !== old.checked.slice(0, 7)) { idx.checked = day; writeFileSync(file, JSON.stringify(idx)); }
