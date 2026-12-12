// The lender book's proof (app/aa111test/lib/automix/lender-book.ts): every figure is re-read from the cell it
// cites, and the run fails on one the cell does not hold. The Excels are the owner's and stay outside the repo:
//
//   npx tsx --tsconfig tsconfig.json scripts/aa111-lender-book-check.mts "<השוואה בין גופים חוץ בנקאיים.xlsx>" "<משכנתא לגיל השלישי.xlsx>" "<freesbe מסלולים.pdf>"
//
// Sources: "nb!H31" = the non-bank sheet, "sr!H9" = the senior sheet's insurers tab, "srb!D8" = its banks tab,
// "tbl:<lender>|<lien>|<track>|<schedule>" = a row of sources/office-table.json. "~words" asserts words, not numbers.
// The age tables are images in the senior sheet: their values are asserted at the bottom against the rows read
// off the images (one per lender, the rows that break the pattern).
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import { BOOK, ltvAtAge, typicalOf, type Product } from "../app/aa111test/lib/automix/lender-book";

const [nbPath, srPath, fzPath] = process.argv.slice(2);
if (!nbPath || !srPath || !fzPath) {
  console.error("usage: aa111-lender-book-check.mts <nonbank.xlsx> <senior.xlsx> <freesbe.pdf>");
  process.exit(2);
}
// freesbe's track sheet: its text layer holds the rates and the footer ("fz" citations); the table's LTV, term and fee
// cells are drawn, and are checked against FREESBE_TABLE below.
const { createRequire } = await import("node:module");
const { pathToFileURL } = await import("node:url");
const pdfjs = await import(pathToFileURL(createRequire(path.join(process.cwd(), "package.json")).resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
const fzDoc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(fzPath)), useSystemFonts: true, verbosity: 0 }).promise;
let fzText = "";
for (let k = 1; k <= fzDoc.numPages; k++) fzText += (await (await fzDoc.getPage(k)).getTextContent()).items.map((i: { str?: string }) => i.str ?? "").join(" ") + " ";
fzText = fzText.replace(/\s+/g, " ");
const office = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa111test/lib/automix/sources/office-table.json"), "utf8")) as { tracks: Record<string, unknown>[] };

async function sheets(file: string): Promise<ExcelJS.Worksheet[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  return wb.worksheets;
}
const [nb] = await sheets(nbPath);
const [sr, srb] = await sheets(srPath);
const SHEET: Record<string, ExcelJS.Worksheet> = { nb, sr, srb };

function cellText(ref: string): string {
  if (ref === "fz") return fzText;
  const [sh, addr] = ref.split("!");
  const ws = SHEET[sh];
  if (!ws) throw new Error(`no sheet ${sh}`);
  const c = ws.getCell(addr);
  const v = c.value as unknown;
  if (v === null || v === undefined) return "";
  if (typeof v === "object" && v && "richText" in (v as object)) return (v as { richText: { text: string }[] }).richText.map((r) => r.text).join("");
  return String(c.text ?? v);
}

function officeRow(ref: string): Record<string, unknown> {
  const [lender, lien, track, sched] = ref.slice(4).replace(/\^$/, "").split("|");
  const row = office.tracks.find((t) => t.lender === lender && t.mortgage_type === lien && t.track_type === track && t.amortization_schedule === sched);
  if (!row) throw new Error(`no office row ${ref}`);
  return row;
}

/** Every way a figure is written in these sheets: 300000 as 300,000 / 300 אלף / 0.3 מ'; 75 as 0.75 or 75%; 6000000 as 6 מ'. */
function renderings(v: number): string[] {
  const out = new Set<string>([String(v), v.toFixed(2).replace(/\.?0+$/, "")]);
  if (v >= 1000) {
    out.add(v.toLocaleString("en-US"));
    if (v % 1_000_000 === 0) for (const w of ["מ'", "מיליון", "מש\"ח", "מ "]) out.add(`${v / 1_000_000} ${w}`.trim()), out.add(`${v / 1_000_000}${w}`);
    if (v % 1000 === 0) out.add(`${v / 1000} אלף`), out.add(`${v / 1000}K`);
    if (v % 100_000 === 0) out.add(`${(v / 1_000_000).toString()} מ'`);
  }
  if (v > 0 && v <= 100) {
    out.add(String(v / 100));
    out.add((v / 100).toFixed(4).replace(/\.?0+$/, ""));
  }
  if (v > 0 && v < 1) out.add(String(Math.round(v * 1000) / 10)), out.add(`${Math.round(v * 100)}%`);
  return Array.from(out);
}

let checked = 0;
const failures: string[] = [];
const assumptions: string[] = [];
function expect(p: Product, field: string, value: number | null | undefined, src: string | null | undefined) {
  if (value === null || value === undefined || !src) return;
  // "a,b": the figure is in one of the cells (a fee whose percent is the office's and whose cap is the Excel's).
  if (src.includes(",")) {
    const before = failures.length;
    const all = src.split(",");
    let hit = false;
    for (const one of all) {
      const n = failures.length;
      expect(p, field, value, one);
      checked--;
      if (failures.length === n) hit = true;
      failures.length = n;
    }
    checked++;
    failures.length = before;
    if (!hit) failures.push(`${p.key} ${field}=${value}: not in any of ${src}`);
    return;
  }
  if (src.endsWith("(image)")) return;
  checked++;
  const [ref, words] = src.split("~");
  if (ref.startsWith("tbl:")) {
    const row = officeRow(ref);
    // Field by field (Astra review F15): a figure is read off the column that means it; only a figure the table keeps
    // in free text (amounts, a prime margin in a note) is looked for in the text columns.
    const COLUMN: Record<string, string> = {
      ltv: "max_financing_percent",
      years: "max_spread_years",
      ageEnd: "max_age",
      "trackAgeEnd.prime": "max_age",
      "fee.pct": "file_opening_fee_percent",
      "fee.nis": "file_opening_fee_nis",
    };
    const text = ["additions", "notes", "early_repayment_fee"].map((k) => String(row[k] ?? "")).join(" ");
    const col = COLUMN[field] ?? (field.startsWith("quote.") ? "min_interest_all_purpose_percent" : null);
    const inColumn = col !== null && typeof row[col] === "number" && Math.abs((row[col] as number) - value) < 1e-9;
    const inText = renderings(value).some((r) => text.includes(r)) || (value === 400_000 && /400 אלף/.test(text)) || (value === 8_000_000 && /8 מיליון/.test(text)) || (value === 1_000_000 && /1 מש"ח/.test(text)) || (field === "minAge" && new RegExp(`מגיל ${value}`).test(text));
    // A populated column decides (Astra review 2, F15): text is evidence only where the column is empty.
    const populated = col !== null && typeof row[col] === "number";
    if (populated ? !inColumn : !inText) failures.push(`${p.key} ${field}=${value}: not in ${ref}${col ? ` (${col} = ${row[col]})` : ""}`);
    // A row of the other lien cited for this product is an assumption, said as one ("^" ends such a citation).
    const lienOf = (r: Record<string, unknown>) => (r.mortgage_type === "דרגה שניה" ? "second" : "first");
    if (lienOf(row) !== p.lien && !src.endsWith("^")) failures.push(`${p.key} ${field}: cites the ${lienOf(row)}-lien row ${ref} (mark an assumption with ^)`);
    if (src.endsWith("^")) assumptions.push(`${p.key} ${field} ← ${ref}`);
    return;
  }
  const text = cellText(ref).replace(/\s+/g, " ");
  if (words) {
    if (!text.includes(words)) failures.push(`${p.key} ${field}: "${words}" not in ${ref} ("${text.slice(0, 80)}…")`);
    return;
  }
  if (!renderings(value).some((r) => text.includes(r))) failures.push(`${p.key} ${field}=${value}: not in ${ref} ("${text.slice(0, 120)}")`);
}
function expectWords(p: Product, field: string, src: string | undefined) {
  if (!src || !src.includes("~")) return;
  checked++;
  const [ref, words] = src.split("~");
  const text = ref.startsWith("tbl:") ? JSON.stringify(officeRow(ref)) : cellText(ref).replace(/\s+/g, " ");
  if (!text.includes(words)) failures.push(`${p.key} ${field}: "${words}" not in ${ref}`);
}

for (const p of BOOK) {
  const s = p.src;
  expect(p, "ltv", p.use === "senior" ? null : p.ltv, s.ltv);
  expect(p, "minAmount", p.minAmount, s.minAmount);
  expect(p, "maxAmount", p.maxAmount, s.maxAmount);
  expect(p, "minValue", p.minValue, s.minValue);
  expect(p, "years", p.years, s.years);
  expect(p, "ageEnd", p.ageEnd, s.ageEnd);
  expect(p, "pti", p.pti === null ? null : p.pti * 100, s.pti);
  expect(p, "minAge", p.minAge, s.minAge);
  // The per-track age and the entry age (lender-book.ts trackAgeEnd, entryMax), from their own cells.
  for (const [t, end] of Object.entries(p.trackAgeEnd ?? {})) expect(p, `trackAgeEnd.${t}`, end, t === "prime" && p.key === "clal/first" ? "tbl:כלל|דרגה ראשונה|פריים|שפיצר" : null);
  if ((p as { entryMax?: number }).entryMax) expect(p, "entryMax", (p as { entryMax?: number }).entryMax, "srb!C11");
  // A figure the book holds must cite where it comes from.
  for (const f of ["ltv", "minAmount", "maxAmount", "minValue"] as const)
    if (p.use !== "bridge" && p.use !== "senior" && p[f] !== null && !s[f]) failures.push(`${p.key} ${f}=${p[f]}: no citation`);
  for (const f of ["accepts", "purpose", "exit"] as const) expectWords(p, f, s[f]);
  for (const [t, qu] of Object.entries(p.quote)) if (qu) expect(p, `quote.${t}`, qu.v, qu.src);
  if (p.secondAdd) expect(p, "secondAdd", p.secondAdd.v, p.secondAdd.src);
  if (p.fee.src) {
    if (p.fee.pct !== null) expect(p, "fee.pct", p.fee.pct, p.fee.src);
    if (p.fee.nis !== null) expect(p, "fee.nis", p.fee.nis, p.fee.src);
    if (p.fee.minNis) expect(p, "fee.minNis", p.fee.minNis, p.fee.src);
    if (p.fee.maxNis) expect(p, "fee.maxNis", p.fee.maxNis, p.fee.src);
  }
}

// The age tables (images in sr column N): the rows read off each image where the pattern breaks.
// Every row read off each image (sr column N), written out here apart from the book's own helpers.
const AGE_TEXT: Record<string, string> = {
  "harel-senior/senior": "60:20,61:21,62:22,63:23,64:24,65:25,66:26,67:27,68:28,69:29,70:30,71:31,72:32,73:33,74:34,75:35,76:36,77:37,78:38,79:39,80:40,81:41.5,82:43,83:44.5,84:46,85:47.5,86:49,87:50,88:50,89:50,90:50,91:50,92:50,93:50,94:50",
  "ayalon-senior/senior": "55:15,56:16,57:17,58:18,59:19,60:20,61:21,62:22,63:23,64:24,65:25,66:26,67:27,68:28,69:29,70:30,71:31,72:32,73:33,74:34,75:35,76:36,77:37,78:38,79:39,80:40,81:41.5,82:43,83:44.5,84:46,85:47.5,86:49,87:50.5,88:52,89:53.5,90:55",
  "credit360-senior/senior": "55:20,56:20,57:20,58:20,59:20,60:30,61:30,62:30,63:30,64:30,65:35,66:35,67:35,68:35,69:35,70:40,71:40,72:40,73:40,74:40,75:45,76:45,77:45,78:45,79:45,80:50,81:50,82:50,83:50,84:50,85:55,86:55,87:55,88:55,89:55,90:60",
  "phoenix-senior/senior": "60:15,61:16,62:17,63:18,64:19,65:20,66:21,67:22,68:23,69:24,70:25,71:26,72:27,73:28,74:29,75:30,76:31,77:32,78:33,79:34,80:35,81:36.5,82:38,83:39.5,84:41,85:42.5,86:44,87:45.5,88:47,89:48.5,90:50,91:50,92:50,93:50,94:50",
  "ibi-senior/senior": "60:23,61:24,62:25,63:26,64:27,65:28,66:29,67:30,68:31,69:32,70:33,71:34,72:35,73:36,74:37,75:38,76:39,77:40,78:41,79:42,80:43,81:44,82:45,83:46,84:47,85:48,86:49,87:50,88:51,89:52,90:53,91:54,92:55,93:56,94:57",
  "credito-senior/senior": "60:20,61:21,62:22,63:23,64:24,65:25,66:26,67:27,68:28,69:29,70:30,71:31,72:32,73:34,74:35,75:36,76:37,77:38,78:39,79:41,80:42,81:43,82:44,83:45,84:46,85:47,86:48,87:49,88:50,89:51,90:52,91:53,92:54,93:54,94:55,95:56,96:56,97:57,98:57,99:58",
  "clal-senior/senior": "55:15,56:16,57:17,58:18,59:19,60:20,61:21,62:22,63:23,64:24,65:25,66:26,67:27,68:28,69:29,70:30,71:31,72:32,73:33,74:34,75:35,76:36,77:37,78:38,79:39,80:40,81:41,82:42,83:43,84:44,85:45,86:46,87:47,88:48,89:49",
};
const AGE_ROWS: Record<string, [number, number][]> = Object.fromEntries(Object.entries(AGE_TEXT).map(([k, t]) => [k, t.split(",").map((x) => x.split(":").map(Number) as [number, number])]));
for (const [key, rows] of Object.entries(AGE_ROWS)) {
  const p = BOOK.find((x) => x.key === key);
  if (!p) {
    failures.push(`${key}: missing`);
    continue;
  }
  for (const [age, ltv] of rows) {
    checked++;
    const got = ltvAtAge(p, age);
    if (got !== ltv) failures.push(`${key} age ${age}: ${got} ≠ ${ltv}`);
  }
  checked++;
  if (ltvAtAge(p, (p.minAge ?? 0) - 1) !== null) failures.push(`${key}: lends below its minimum age`);
}

// Sanity on the merge: a quote's typical price is above its quote, never below.
for (const p of BOOK)
  for (const [t, qu] of Object.entries(p.quote)) {
    if (!qu) continue;
    checked++;
    if (typicalOf(qu, t as never) < qu.v - 1e-9) failures.push(`${p.key} ${t}: typical below quote`);
  }

// freesbe's drawn table cells (rendered at 220 dpi and read off the page): per lien and product, LTV for any purpose,
// the term in years, and the file fee. The text-layer figures (rates, amounts, the minimum fee) are checked above.
const FREESBE_TABLE: Record<string, { ltv: number; years: number; fee: number }> = {
  "freesbe/first": { ltv: 85, years: 30, fee: 0.25 },
  "freesbe-partial/bridge|first": { ltv: 80, years: 7, fee: 0.5 },
  "freesbe-full/bridge|first": { ltv: 75, years: 2, fee: 0.5 },
  "freesbe-free/bridge|first": { ltv: 85, years: 2, fee: 0.25 },
  "freesbe/second": { ltv: 85, years: 30, fee: 0.25 },
  "freesbe-partial-2/bridge|second": { ltv: 80, years: 7, fee: 0.5 },
  "freesbe-full-2/bridge|second": { ltv: 75, years: 2, fee: 0.5 },
  "freesbe-free-2/bridge|second": { ltv: 85, years: 2, fee: 0.25 },
};
// The footer, read off the page (its text layer splits "10 מש\"ח" around the label): minimum fee, loan size.
const FREESBE_FOOT = { minFee: 1000, minAmount: 150_000, maxAmount: 10_000_000 };
for (const p of BOOK.filter((x) => x.lender === "freesbe")) {
  checked++;
  if (p.fee.minNis !== FREESBE_FOOT.minFee) failures.push(`${p.key} minimum fee ${p.fee.minNis} vs sheet ${FREESBE_FOOT.minFee}`);
  if (p.use === "long") {
    checked += 2;
    if (p.minAmount !== FREESBE_FOOT.minAmount) failures.push(`${p.key} minAmount ${p.minAmount} vs sheet`);
    if (p.maxAmount !== FREESBE_FOOT.maxAmount) failures.push(`${p.key} maxAmount ${p.maxAmount} vs sheet`);
  }
}
for (const [key, want] of Object.entries(FREESBE_TABLE)) {
  const [k, lien] = key.split("|");
  const p = BOOK.find((x) => x.key === k && (!lien || x.lien === lien));
  if (!p) {
    failures.push(`${key}: missing`);
    continue;
  }
  checked += 3;
  // The long products keep the office's 80% (the later source); the sheet's 85% is in their notes.
  const ltvOk = p.use === "long" ? p.ltv === 80 && p.notes.some((n) => n.includes("85%")) : p.ltv === want.ltv;
  if (!ltvOk) failures.push(`${key} ltv ${p.ltv} vs sheet ${want.ltv}`);
  if (p.years !== want.years) failures.push(`${key} years ${p.years} vs sheet ${want.years}`);
  if (p.fee.pct !== want.fee) failures.push(`${key} fee ${p.fee.pct} vs sheet ${want.fee}`);
}

const keys = BOOK.map((p) => p.key);
const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
if (dup.length) failures.push(`duplicate keys: ${dup.join(", ")}`);

console.log(`${BOOK.length} products, ${checked} figures checked against their cells.`);
if (assumptions.length) console.log(`  ${assumptions.length} figures read off the other lien's row, as assumptions: ${assumptions.join("; ")}`);
console.log(`  long ${BOOK.filter((p) => p.use === "long").length} · bridge ${BOOK.filter((p) => p.use === "bridge").length} · senior ${BOOK.filter((p) => p.use === "senior").length} · unsecured ${BOOK.filter((p) => p.use === "unsecured").length}`);
if (failures.length) {
  console.log(`\n${failures.length} FAILED:`);
  for (const f of failures) console.log("  " + f);
  process.exit(1);
}
console.log("all figures found in their cells.");
