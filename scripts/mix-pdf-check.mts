// The mix PDF, built headless from invented mixes: the figures must add up, agree
// with the board's own functions, and every line of Hebrew must come out in order.
//
//   npx tsx --tsconfig tsconfig.json scripts/mix-pdf-check.mts <out dir>
//
// Writes one PDF per case into the out dir (look at them after a layout change).

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildMixDoc, mixPdfName, namesMeet, wholeShares } from "@/app/aa105test/pdf/doc";
import { drawMixPdf, type MixPdfInput } from "@/app/aa105test/pdf/draw";
import { toVisual } from "@/app/aa105test/pdf/bidi";
import type { Assets } from "@/app/aa105test/pdf/pen";
import { mixFigures } from "@/app/aa102test/lib/compare-metrics";
import type { ImportedLoan } from "@/app/aa102test/lib/credit";
import type { Econ } from "@/app/aa102test/lib/price";

const out = resolve(process.argv[2] ?? "mix-pdf-out");
mkdirSync(out, { recursive: true });
const dir = join(process.cwd(), "public", "fonts", "mix-pdf");
const assets: Assets = {
  metrics: JSON.parse(readFileSync(join(dir, "metrics.json"), "utf8")),
  face: async (n) => new Uint8Array(readFileSync(join(dir, `${n}.ttf`))),
  logo: new Uint8Array(readFileSync(join(process.cwd(), "public", "hachamm", "images.png"))),
};

let bad = 0;
const ok = (name: string, cond: boolean, more = "") => {
  if (!cond) bad++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${more ? `  ${more}` : ""}`);
};

const row = (o: Partial<ImportedLoan>): ImportedLoan =>
  ({ id: crypto.randomUUID(), mix_id: "m", path_id: 2, grace_type_id: 1, grace_months: 0, amortization_schedule_id: 1, amount: 0, rate: 0, months: 0, group: "mortgage", ...o }) as ImportedLoan;

const flat: Econ = { inflation: 2, forecast: null };
const curve = (a: number, b: number) => Array.from({ length: 360 }, (_, i) => b + (a - b) * Math.exp(-i / 38));
const fore: Econ = { inflation: 2, forecast: { asOf: "2026-12-15", source: "boi", label: "", nominal: curve(3.3, 4), inflation: curve(1.6, 2) } };

const cases: Record<string, { rows: ImportedLoan[]; econ: Econ; o?: Partial<MixPdfInput>; lenders?: boolean }> = {
  // the document the owner sent: one קל"צ row and one empty one
  sample: { rows: [row({ amount: 470_000, rate: 4.7, months: 360 }), row({})], econ: fore, o: { client: "ישראל ורותי ישראלי", title: "תמהיל חדש" } },
  mix: {
    rows: [
      row({ path_id: 1, amount: 420_000, rate: 4.3, months: 300, anchor_margin: -0.5 }),
      row({ path_id: 2, amount: 510_000, rate: 4.85, months: 264 }),
      row({ path_id: 5, amount: 260_000, rate: 3.1, months: 300, anchor_interval: 60 }),
      row({ path_id: 4, amount: 310_000, rate: 4.6, months: 240, anchor_interval: 60, amortization_schedule_id: 2 }),
    ],
    econ: fore,
    o: { client: "דנה ואורי שגב", title: "תמהיל מומלץ", signers: 2 },
  },
  rates: {
    rows: [
      row({ path_id: 1, amount: 420_000, rate: 4.3, months: 300, grace_partial_months: 24 }),
      row({ path_id: 3, amount: 510_000, rate: 2.85, months: 264, grace_full_months: 6, grace_partial_months: 12 }),
      row({ path_id: 2, amount: 90_000, rate: 7.4, months: 60, group: "loan" }),
      row({ path_id: 2, amount: 250_000, rate: 5.4, months: 36, amortization_schedule_id: 4 }),
    ],
    econ: flat,
    o: { client: "משפחת Goldstein-Levy (בע״מ)", title: "תמהיל 2", rates: true },
  },
  grant: {
    rows: [row({ amount: 300_000, rate: 4.2, months: 245 }), row({ path_id: 3, amount: 56_777, rate: 2, months: 120, source_type: "מענק מותנה" }), row({ amount: 20_000 })],
    econ: fore,
    o: { client: "", title: "המשכנתא הנוכחית", signers: 0 },
  },
  long: {
    rows: Array.from({ length: 35 }, (_, i) => row({ path_id: i % 9 === 0 ? 1 : 3, amount: 6_000 + i * 137, rate: 2.4, months: 265 - (i % 4), source_bank: "מזרחי טפחות", group: i > 30 ? "loan" : "mortgage" })),
    econ: fore,
    o: { client: "ישראלה ישראלי", title: "המשכנתא הנוכחית" },
    lenders: true,
  },
  // the longest of everything: a lender with no end, grace, rates, millions
  crowded: {
    rows: Array.from({ length: 4 }, () =>
      row({ path_id: 5, amount: 12_450_000, rate: 12.75, months: 360, grace_full_months: 12, grace_partial_months: 24, source_bank: "InternationalMortgageFinancingCorporation DevelopmentHoldingsLimited", source_frequency: "רבעוני" })
    ),
    econ: fore,
    o: { client: "אלכסנדרה־ויקטוריה בן־דוד אברהמוביץ׳ ויהונתן מרדכי בן־דוד אברהמוביץ׳ ובני ביתם", title: "תמהיל", rates: true, signers: 2 },
    lenders: true,
  },
  points: { rows: [row({ amount: 100_000.5, months: 120 }), row({ amount: 100_000.5, months: 120 })], econ: flat, o: { client: "שָׁלוֹם כֹּהֵן", title: "תמהיל «א»" } },
  eight: { rows: Array.from({ length: 9 }, (_, i) => row({ path_id: (i % 5) + 1, amount: 100_000 + i * 11_111, rate: 4 + i / 10, months: 120 + i * 20 })), econ: fore, o: { client: "אלכסנדר וסבטלנה Иванов", title: "תמהיל", signers: 2 } },
};

for (const [name, c] of Object.entries(cases)) {
  const doc = buildMixDoc(c.rows, c.econ, { lenders: c.lenders })!;
  const f = mixFigures(c.rows, c.econ, 4.5)!;
  ok(`${name}: rows sum to the amount`, doc.rows.reduce((s, r) => s + r.amount, 0) === doc.amount);
  ok(`${name}: rows sum to the first payment`, doc.rows.reduce((s, r) => s + r.first, 0) === doc.first && doc.first === Math.round(f.firstTyped), String(doc.first));
  ok(`${name}: debt + interest = total`, doc.principal + doc.cost === doc.totalPaid && doc.cost >= 0 && Math.abs(doc.cost - f.cost) < 1.5, `${doc.principal} + ${doc.cost} = ${doc.totalPaid}`);
  ok(`${name}: shares are whole and sum to 100`, wholeShares(doc.tracks.map((t) => t.pct)).reduce((s, v) => s + v, 0) === 100);
  const r = await drawMixPdf({ doc, client: "", title: "", date: new Date(2026, 11, 20), rates: false, signers: 1, ...c.o }, assets);
  ok(`${name}: every character has a glyph`, !r.missing.length, r.missing.join(""));
  writeFileSync(join(out, `${name}.pdf`), r.bytes);
  console.log(`     ${name}.pdf  ${r.pages} page(s)  ${Math.round(r.bytes.length / 1024)} KB`);
}
ok("rows without a term are counted and summed, not printed", buildMixDoc(cases.grant.rows, fore)!.unpriced === 1 && buildMixDoc(cases.grant.rows, fore)!.unpricedAmount === 20_000 && buildMixDoc(cases.grant.rows, fore)!.rows.length === 2);
ok("somebody else's debt stays out", buildMixDoc([row({ amount: 5, rate: 1, months: 5 }), row({ amount: 9, rate: 1, months: 9, is_guarantor: true })], flat)!.amount === 5);

/* the line order, beside a full bidi implementation's answers (python-bidi) */
const bidi: [string, string][] = JSON.parse(readFileSync(join(process.cwd(), "scripts", "mix-pdf-bidi.json"), "utf8"));
// python-bidi orders the brackets but leaves them unturned, so here they are
// compared by place; which way they face is checked on its own below
const flatB = (s: string) => s.replace(/[()]/g, "|");
let off = 0;
for (const [logical, visual] of bidi) {
  const got = toVisual(Array.from(logical), Array.from(logical)).map((p) => p.ch).join("");
  if (flatB(got) !== flatB(visual)) {
    off++;
    if (off < 6) console.log("     ", JSON.stringify(logical), "\n      got ", JSON.stringify(got), "\n      want", JSON.stringify(visual));
  }
}
ok(`bidi: ${bidi.length - off}/${bidi.length} lines as a full implementation orders them`, off === 0);

const line = (s: string) => toVisual(Array.from(s), Array.from(s)).map((p) => p.ch).join("");
ok("brackets face the right way", line("אב (גד)") === "(דג) בא" && line("כמות (AS IS), ללא") === "אלל ,(AS IS) תומכ" && line("(AS IS) 7") === "7 (AS IS)");

ok("names meet in any order", namesMeet("ישראלי ישראל", "ישראל ורותי ישראלי") && namesMeet("שגב אורי", "דנה ואורי"));
ok("strangers do not meet", !namesMeet("שמכה דגנית", "נועם טסט 2"));
ok("nothing to compare is not a mismatch", namesMeet("", "נועם"));
ok("file name", mixPdfName('א/ב "ג"', "תמהיל: 1", new Date(2026, 0, 5)) === "תמהיל 1 - א ב ג - 05.01.2026.pdf", mixPdfName('א/ב "ג"', "תמהיל: 1", new Date(2026, 0, 5)));

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
