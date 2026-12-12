// תמהיל אופטימלי — MOVING BANKS MOVES THE WHOLE MORTGAGE. On every bank letter and credit report, under the
// default and a typical profile, with the advisor's bank set to another bank (the structure then moves whole
// lenders): no line may keep part of one lender's movable mortgage while it moves the rest. Locked and
// state-eligibility rows stay under their own rules and are not counted. Target: 0 partial moves.
// (Astra review F15, 2026-12-12: a track forced by the deadline, or held moved from an earlier stage, was a
// constant outside the lender rows; L04, L14, L48, L49, r06 offered such moves.)
//
//   npx tsx --tsconfig tsconfig.json scripts/automix-wholelender.mts [--only L04,r06]
//
// Letters are numbered L01… in file order and never named; reports are r01…
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { buildAutoMix, DEFAULT_PROFILE, __test, type AutoMixInput } from "../app/aa105test/lib/automix";
import { household, FIXTURE_SETS } from "./automix-fixtures.mts";
import { parseBankStatement, detectBank } from "../lib/bank-parser";
import { bankStatementToLoans } from "../lib/bank-parser/to-loans";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import type { ImportedLoan } from "../app/aa102test/lib/credit";

const argAfter = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
};
const ONLY = argAfter("--only") ? new Set(argAfter("--only")!.split(",")) : null;
const market = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa107test/lib/market-snapshot.json"), "utf8"));
const forecast = await latestCurve();

async function cases(): Promise<{ id: string; master: ImportedLoan[]; analysis: unknown }[]> {
  const out: { id: string; master: ImportedLoan[]; analysis: unknown }[] = [];
  const LETTERS = path.resolve(process.cwd(), "../Bank-Templates");
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  try {
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href;
  } catch {}
  const warn = console.warn;
  console.warn = () => {};
  let n = 0;
  for (const file of fs.readdirSync(LETTERS).filter((f) => /\.pdf$/i.test(f)).sort()) {
    const id = `L${String(++n).padStart(2, "0")}`;
    if (ONLY && !ONLY.has(id)) continue;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(LETTERS, file))), useSystemFonts: true, verbosity: 0 }).promise;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pages: any[] = [];
    for (let k = 1; k <= doc.numPages; k++) {
      const tc = await (await doc.getPage(k)).getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pages.push({ page: k, items: (tc.items as any[]).filter((i) => i.str).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })) });
    }
    if (!pages.some((p) => p.items.some((i: { str: string }) => i.str.trim())) || !detectBank(pages)) continue;
    const master: ImportedLoan[] = bankStatementToLoans(parseBankStatement(pages), "mix", file).loans;
    if (master.length) out.push({ id, master, analysis: null });
  }
  for (const s of FIXTURE_SETS) {
    if (ONLY && !ONLY.has(s.id)) continue;
    const h = await household(s.id, s.files);
    out.push({ id: s.id, master: h.master, analysis: h.analysis });
  }
  console.warn = warn;
  return out;
}

let builds = 0;
let lines = 0;
let partial = 0;
for (const c of await cases()) {
  const banks = new Set(c.master.filter((l) => l.group !== "loan").map((l) => String(l.source_bank ?? "")));
  const target = Array.from(banks).some((b) => /דיסקונט/.test(b)) ? "Leumi" : "Discount";
  for (const prof of ["none", "typical"]) {
    const mort = c.master.filter((l) => !l.is_guarantor && l.group !== "loan").reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const profile =
      prof === "none"
        ? { ...DEFAULT_PROFILE, bank: target }
        : { ...DEFAULT_PROFILE, bank: target, income: 30_000, propertyValue: mort > 0 ? Math.round(mort / 0.5 / 10_000) * 10_000 : null, age: 42 };
    const input: AutoMixInput = { master: c.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: profile as AutoMixInput["profile"], analysis: c.analysis as AutoMixInput["analysis"] };
    const p0 = __test.prepare(input, forecast, [], "bank");
    if ("fail" in p0 || !p0.ctx.base.moveWhole) continue;
    const movable = p0.ctx.debts.filter((d) => d.group === "mortgage" && !d.lock && !d.forced);
    const r = buildAutoMix(input);
    builds++;
    for (const p of r.proposals) {
      if (!p.moves.length || p.status === "unavailable" || p.structure === "firstLien" || p.structure === "secondLien") continue;
      lines++;
      const act = new Map(p.moves.map((m) => [m.id, m.action]));
      const byLender = new Map<string, Set<string>>();
      for (const d of movable) {
        const s = byLender.get(d.lender) ?? new Set<string>();
        s.add(act.get(d.id) === "keep" ? "keep" : "move");
        byLender.set(d.lender, s);
      }
      if (Array.from(byLender.values()).some((s) => s.size > 1)) {
        partial++;
        console.log(`PARTIAL ${c.id}/${prof} → ${target} ${p.goal} ${p.status}: ${movable.map((d) => act.get(d.id)).join("/")}`);
      }
    }
  }
}
console.log(`${builds} builds moving banks; ${lines} lines with moves; ${partial} partial moves`);
process.exit(partial ? 1 : 0);
