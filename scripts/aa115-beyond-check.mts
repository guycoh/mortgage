// A lender that goes past half the income at a dearer price (lib/automix/policies.ts beyond), and lenders that write one
// track alone, on whole sheets: made-up clients an independent review broke the first version with (2026-12-23).
//   npx tsx --tsconfig tsconfig.json scripts/aa115-beyond-check.mts
import { buildAutoMix, DEFAULT_PROFILE, type AutoMixInput } from "../app/aa115test/lib/automix";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import snapshot from "../app/aa107test/lib/market-snapshot.json" with { type: "json" };

let n = 0, bad = 0;
const ok = (name: string, x: boolean, more?: unknown) => { n++; if (!x) { bad++; console.log("✗", name, more ?? ""); } };
const market = snapshot as never as AutoMixInput["market"], forecast = await latestCurve();
let id = 0;
const row = (group: "mortgage" | "loan", amount: number, rate: number, months: number) => ({ id: `z${++id}`, mix_id: "m", group, path_id: 2, amount, rate, months, amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, purpose: group === "mortgage" ? "housing" : "any", source_bank: group === "mortgage" ? 'בנק לאומי לישראל בע"מ' : 'ישראכרט מימון בע"מ' });
type Client = { name: string; rows: ReturnType<typeof row>[]; age: number; income: number; propertyValue: number; cashOut?: number };
const analysis = { flags: [], totals: { overdue: 0 }, clients: [{ reportDate: "01/12/2026" }], behaviour: { arrearsMonths: 0, arrears: [], checksReturnedWhen: [], debitsDishonoredWhen: [] }, legal: { insolvency: [], executionOpen: [], execution: [], nonPayment: [], executionDebt: 0 }, mortgage: { collateralValue: 0 }, lines: [] };
const sheet = (c: Client) => {
  const { name: _n, rows, ...who } = c;
  const r = buildAutoMix({ master: rows, analysis, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE, ...who } } as never as AutoMixInput);
  if (!r.ok) throw new Error(`${c.name}: no build`);
  return r;
};
const CLIENTS: Client[] = [
  { name: "never past half the income", age: 51, income: 35_648, propertyValue: 2_150_000, rows: [row("mortgage", 1_197_000, 4.02, 177), row("loan", 218_000, 9.39, 56), row("loan", 211_000, 12.06, 77)] },
  { name: "past half the income with a bank beside", age: 45, income: 28_935, propertyValue: 1_840_000, rows: [row("mortgage", 692_000, 4.483, 277), row("loan", 232_000, 12.309, 82), row("loan", 207_000, 11.647, 95), row("loan", 214_000, 12.349, 84)] },
  { name: "only lenders of prime alone fit", age: 45, income: 30_000, propertyValue: 1_310_000, rows: [row("mortgage", 900_000, 4.6, 240), row("loan", 120_000, 9.5, 48)] },
  { name: "more money than half the income carries", age: 48, income: 19_500, propertyValue: 2_910_000, cashOut: 510_000, rows: [row("mortgage", 1_307_000, 4.4, 300)] },
];
let dear = 0;
for (const c of CLIENTS) {
  const r = sheet(c);
  for (const p of r.proposals.filter((x) => x.status === "ok")) {
    const at = `${c.name}, ${p.goal}`;
    if (p.lender?.dear) {
      dear++;
      ok(`${at}: the dearer price is for a payment past half the income`, p.metrics.monthly > 0.5 * c.income, [p.metrics.monthly, c.income]);
      ok(`${at}: and says the price was not told`, p.caveats.some((x) => x.includes("המחיר הזה לא נמסר")));
      ok(`${at}: and no bank lends beside it`, !p.twoLenders);
    }
    ok(`${at}: every check it carries stands`, p.checks.every((k) => k.ok), p.checks.filter((k) => !k.ok).map((k) => k.label));
    if (c.name.startsWith("only lenders") && p.structure === "secondLien") ok(`${at}: a lender that would write it, by name`, !!p.lender, Math.round(p.metrics.monthly));
  }
}
ok("the dearer price was met at all", dear > 0);
console.log(`${CLIENTS.length} clients, ${dear} lines at a dearer price. ${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
