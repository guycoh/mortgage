// What the lenders say today (lib/automix/said.ts), figure by figure:
//   1  every figure is in the office's own record of what was said, for that lender and that product. The record stays on
//      the office's computer (~/.lender-data); where it is missing this part is skipped, and says so.
//   2  a mark heard of once changes no lender's level, refusal or opening: only the strength shown. A stated rule does.
//   3  the layer changes nothing in the book it is laid over but the fields it names.
//   npx tsx --tsconfig tsconfig.json scripts/aa115-said-check.mts
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BOOK, type Product } from "../app/aa115test/lib/automix/lender-book";
import { LENDERS, NEW, SAID, SAID_MARKS } from "../app/aa115test/lib/automix/said";
import { acceptOf, type Sign } from "../app/aa115test/lib/automix/acceptance";
import { ACCEPTANCE_DATA } from "../app/aa115test/lib/automix/acceptance-data";

let n = 0, bad = 0;
const ok = (name: string, x: boolean, more?: unknown) => { n++; if (!x) { bad++; console.log("✗", name, more ?? ""); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* ---- 1. the record */
type Row = { l: string; k: string; f: string; v: string; t: string; sure: string };
const file = path.join(os.homedir(), ".lender-data", "lender-answers.local.json");
if (!fs.existsSync(file)) console.log("the office's record is not on this computer: figures not checked against it");
else {
  const rows = JSON.parse(fs.readFileSync(file, "utf8")) as Row[];
  /** Every number a sentence holds, with אלף and מיליון read out. */
  const nums = (s: string) => Array.from(s.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(אלף|מיליון|מ׳)?/g)).flatMap((m) => { const x = Number(m[1].replace(/,/g, "")); return m[2] === "אלף" ? [x, x * 1000] : m[2] ? [x, x * 1e6] : [x]; });
  const heard = (p: Product, fields: string[], anyLoan = false) => rows.filter((r) => r.l === p.lender && (r.f === "say" || fields.includes(r.f)) && (anyLoan || (p.use === "long" ? r.k === "any" || r.k === p.lien : r.k === p.use))).flatMap((r) => nums(`${r.v} ${r.t}`));
  const has = (p: Product, what: string, x: number | null | undefined, fields: string[], anyLoan = false) => { if (x === null || x === undefined) return; const h = heard(p, fields, anyLoan); ok(`${p.key}: ${what} ${x} was said`, h.some((y) => Math.abs(y - x) < 1e-6), h.slice(0, 12)); };
  for (const p of LENDERS) {
    const c = SAID[p.key], fresh = NEW.some((x) => x.key === p.key);
    if (!c && !fresh) continue;
    const mine = NEW.find((x) => x.key === p.key);
    const on = (k: keyof Product) => (fresh && !mine!.assumed?.includes(k)) || (c && k in c);
    if (on("ltv")) has(p, "share of the home", p.ltv, ["ltv"]);
    if (on("pti")) has(p, "share of the income", p.pti === null ? null : Math.round(100 * p.pti), ["pti"]);
    if (on("ageEnd")) has(p, "age", p.ageEnd, ["age"]);
    if (on("minAge")) has(p, "from age", p.minAge, ["age"]);
    if (on("minAmount")) has(p, "minimum", p.minAmount, ["amount"]);
    if (on("maxAmount")) has(p, "maximum", p.maxAmount, ["amount"]);
    // (The least a home is worth to a lender it says of all its loans.)
    if (on("minValue")) has(p, "value", p.minValue, ["value"], true);
    if (on("valueAsk")) has(p, "value its site asks", p.valueAsk, ["value"]);
    if (on("years")) has(p, "years", p.years, ["years"]);
    if (on("fee") && p.fee.src) { has(p, "fee", p.fee.pct, ["fee"]); has(p, "fee", p.fee.nis, ["fee"]); has(p, "fee at least", p.fee.minNis, ["fee"]); }
    for (const [k, q] of Object.entries(p.quote)) if (q && (q.from === "said" || q.from === "site")) { has(p, k, q.v, [k]); has(p, `${k} at most`, q.high, [k]); }
  }
  // Every answer the record holds as firm on a limit or a price, against what the engine lends by: what is not taken is listed.
  if (process.argv.includes("--left")) {
    for (const r of rows.filter((x) => x.sure === "firm" && !["say", "exit"].includes(x.f) && !x.f.startsWith("m:"))) {
      const ps = LENDERS.filter((p) => p.lender === r.l && (p.use === "long" ? ["any", "first", "second"].includes(r.k) && (r.k === "any" || r.k === p.lien) : p.use === r.k));
      for (const p of ps) {
        const held = r.f === "ltv" ? p.ltv : r.f === "pti" ? p.pti && Math.round(100 * p.pti) : r.f === "age" ? (p.use === "senior" ? p.minAge : p.ageEnd) : r.f === "years" ? p.years : r.f === "value" ? p.minValue : r.f === "fee" ? p.fee.pct : r.f === "amount" ? p.minAmount : p.quote[r.f as "prime"]?.v;
        if (held === null || held === undefined || !nums(`${r.v} ${r.t}`).some((x) => Math.abs(x - held) < 1e-6)) console.log(`  not the engine's: ${p.key} ${r.f} | said ${r.v} | engine ${held ?? "-"}`);
      }
    }
  }
}

/* ---- 2. marks */
const SIGNS: Sign[] = ["ret", "arr", "morta", "enf", "enfc", "ins", "low"];
const longs = [...LENDERS.filter((p) => p.use === "long"), ...Object.keys(SAID_MARKS).filter((l) => /^(בנק|הבנק)/.test(l)).map((l) => ({ lender: l, use: "long", kind: "bank", accepts: "green", lien: "first" }) as Product)];
for (const p of longs) {
  const said = SAID_MARKS[p.lender] ?? {};
  // (Read as a use nobody has: the same row of evidence without what was said. כלל keeps two rows and says nothing here.)
  if (ACCEPTANCE_DATA.lenders[`${p.lender}/long`]) { ok(`${p.lender}: nothing said of a lender with two rows`, !SAID_MARKS[p.lender]); continue; }
  const without = (s: Sign[]) => acceptOf({ ...p, use: "none" as never }, s);
  for (let bits = 1; bits < 1 << SIGNS.length; bits++) {
    const signs = SIGNS.filter((_, i) => bits & (1 << i));
    const words = signs.map((s) => { const x = said[s]; return typeof x === "object" ? "case" : x; });
    const [a, b] = [acceptOf(p, signs, { lien: p.lien, arrears: 1 }), without(signs)];
    if (words.every((w) => !w || w === "maybe" || w === "hardly")) {
      ok(`${p.key ?? p.lender}: heard once, nothing opens or shuts`, a.refuses === b.refuses && a.enough === b.enough && a.level === b.level, [signs, a.level, b.level, a.p, b.p]);
      ok(`${p.key ?? p.lender}: and it is still said as אולי`, a.marks.every((m) => m.thin === b.marks.find((x) => x.sign === m.sign)!.thin));
    }
    if (words.includes("no")) {
      const solid = signs.filter((s) => said[s] === "no").every((s) => !b.marks.find((m) => m.sign === s)!.thin);
      ok(`${p.key ?? p.lender}: a rule against it shuts`, solid || a.refuses, [signs]);
    }
    ok("a score is a score", a.p >= 0 && a.p <= 1);
  }
}

/* ---- 3. the book under it */
ok("every key laid over is a product of the book", Object.keys(SAID).every((k) => BOOK.some((p) => p.key === k)), Object.keys(SAID).filter((k) => !BOOK.some((p) => p.key === k)));
ok("what nobody said of a new lender is more careful than saying nothing, and is said to be ours", NEW.every((p) => (p.assumed ?? []).every((k) => k === "minAmount" && p.minAmount === 150_000 && p.notes.some((x) => /לא נמסר/.test(x)))));
ok("no new lender is one the book has", NEW.every((p) => !BOOK.some((b) => b.key === p.key || b.lender === p.lender)));
ok("one product a key", new Set(LENDERS.map((p) => p.key)).size === LENDERS.length);
for (const b of BOOK) {
  const p = LENDERS.find((x) => x.key === b.key)!, c = SAID[b.key];
  if (!c) { ok(`${b.key}: the book's own`, same(p, b)); continue; }
  for (const k of Object.keys({ ...b, ...p }) as (keyof Product)[]) {
    if (k === "quote") { for (const t of ["prime", "kz", "klz"] as const) if (!c.quote || !(t in c.quote)) ok(`${b.key}: ${t} is the book's`, same(p.quote[t], b.quote[t])); }
    else if (!(k in c)) ok(`${b.key}: ${k} is the book's`, same(p[k], b[k]));
  }
}
console.log(`${Object.keys(SAID).length} products changed, ${NEW.length} added. ${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
