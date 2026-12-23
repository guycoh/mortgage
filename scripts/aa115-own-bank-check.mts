// The client's own bank, on /aa115test: what the גופי מימון pane asks each lender for and how it orders them, and that no
// mix sends the loans to a second lender where the bank does better at the same payment. Households are made up from a seed.
// Run: npx tsx --tsconfig tsconfig.json scripts/aa115-own-bank-check.mts [--seed 1] [--secs 45]
import { buildAutoMix, DEFAULT_PROFILE, type AutoMixInput } from "../app/aa115test/lib/automix";
import { byMatch, LIGHT, matchOf, OWN_EDGE, toneOf, type MatchAsk } from "../app/aa115test/lib/automix/match";
import { acceptBank, onlyReturns, signsOf } from "../app/aa115test/lib/automix/acceptance";
import { FEE_YEARS } from "../app/aa115test/lib/automix/tiers";
import { analyseReports } from "../app/aa115test/_102/lib/analysis";
import { AP_LTV, AP_LTV_RELIEF, AP_RELIEF_CAP } from "../app/aa115test/lib/automix/rules";
import type { LenderRow, Proposal } from "../app/aa115test/lib/automix/types";
import type { ImportedLoan } from "../app/aa115test/_102/lib/credit";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import snapshot from "../app/aa107test/lib/market-snapshot.json" with { type: "json" };

const arg = (k: string, d: number) => (process.argv.includes(k) ? Number(process.argv[process.argv.indexOf(k) + 1]) : d);
const [SEED, SECS] = [arg("--seed", 1), arg("--secs", 45)];
const market = snapshot as never as AutoMixInput["market"];
const forecast = await latestCurve();
let n = 0;
let bad = 0;
const ok = (c: boolean, m: string) => {
  n++;
  if (!c) {
    bad++;
    if (bad < 40) console.log("✗", m);
  }
};

/* ------------------------------------------------------------ the match alone */
const clean = { level: "likely", p: 1, signs: [], enough: false, refuses: false, why: null, marks: [] } as never;
const ask = (o: Partial<MatchAsk> = {}): MatchAsk => ({ ltv: 0.4, pti: 0.25, fullYears: 30, marked: false, ...o });
const at = (price: number, a = ask(), o: Partial<Parameters<typeof matchOf>[0]> = {}) => matchOf({ accept: clean, price, ltvCap: 0.75, pti: 0.5, years: 30, takesRed: false, ...o }, 3, a);
ok(at(3).score > at(3.5).score, "a cheaper lender scores higher");
ok(at(3, ask({ marked: true, light: true })).approve === LIGHT && !at(3, ask({ marked: true, light: true })).thin, "returned payments alone: a known chance, not אולי");
ok(at(3, ask({ marked: true })).thin, "a mark the evidence does not cover is still אולי");
ok(at(3, ask({ marked: true, light: true })).approve === at(3, ask({ marked: true, light: true }), { takesRed: true }).approve, "and no lender gains on another by it");
for (let l = 0.3; l < 0.62; l += 0.01) {
  const [x, y] = [at(3, ask({ ltv: l }), { ltvCap: 0.6, easyLtv: AP_LTV }), at(3, ask({ ltv: l + 0.01 }), { ltvCap: 0.6, easyLtv: AP_LTV })];
  ok(y.room <= x.room + 1e-9 && (l > AP_LTV - 1e-9 || x.room === 1), `room falls only past half the home (${l.toFixed(2)})`);
}
{
  const a = (flags: object[], over: object = {}) => ({ clients: [{ reportDate: "12/07/2026" }], behaviour: { checksReturnedWhen: [], debitsDishonoredWhen: ["02/2026"], arrears: [] }, lines: [], legal: {}, flags, ...over }) as never;
  const debits = { id: "debits", severity: "high" };
  ok(onlyReturns(a([debits])), "one month of returned debits is only that");
  ok(!onlyReturns(a([debits, { id: "arrears-history", severity: "high" }])), "not beside arrears of 90 days");
  ok(!onlyReturns(a([debits, { id: "client-status", severity: "high" }])), "not beside a status");
  ok(!onlyReturns(a([debits], { behaviour: { checksReturnedWhen: [], debitsDishonoredWhen: ["02/2026", "03/2026", "04/2026"], arrears: [] } })), "not at three months of them");
  ok(!onlyReturns(a([])), "nor for a report with none");
}

/* ------------------------------------------------------------ made-up households */
let s = SEED * 2654435761;
const rnd = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const between = (a: number, b: number, step = 1) => Math.round((a + rnd() * (b - a)) / step) * step;
const BANK = { "Mizrahi Tefahot": 'בנק מזרחי טפחות בע"מ', Leumi: 'בנק לאומי לישראל בע"מ', Hapoalim: 'בנק הפועלים בע"מ', Discount: 'בנק דיסקונט לישראל בע"מ' } as const;
const pay = (a: number, r: number, m: number) => (a * r) / 1200 / (1 - (1 + r / 1200) ** -m);
let id = 0;
const row = (p: Partial<ImportedLoan>): ImportedLoan => {
  const months = p.months ?? 240;
  const r = { id: `z${++id}`, mix_id: "m", path_id: 2, amount: 100_000, rate: 6, months, amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, group: "mortgage", purpose: "housing", is_guarantor: false, source_type: "report", loan_end_date: null, ...p };
  return { ...r, source_monthly: Math.round(pay(Number(r.amount), Number(r.rate), months)) } as never as ImportedLoan;
};
const owed = (xs: ImportedLoan[], g?: string) => xs.filter((l) => !g || l.group === g).reduce((a, l) => a + Number(l.amount), 0);
const worst = (p: Proposal) => Math.max(...p.stress.map((x) => x.totalPaid));
const peak = (p: Proposal) => Math.max(...p.stress.map((x) => x.peakMonthly));
/** A report of a client with three months of returned debits, or one: only what the engine reads of it. */
const report = (months: string[]) => {
  const a = analyseReports([]);
  return { ...a, clients: [{ reportDate: "01/12/2026" }], behaviour: { ...a.behaviour, debitsDishonored: months.length * 3, debitsDishonoredWhen: months }, flags: [{ id: "debits", severity: "high", title: "הוראות קבע שלא כובדו", detail: "" }] } as never as NonNullable<AutoMixInput["analysis"]>;
};
/** The blend of a lender's tracks, worked out here from the prices the row shows: two thirds on the cheapest and a third on the next, a CPI-linked track never over a third. */
const blend = (r: LenderRow["rates"]) => {
  const by = (["prime", "kz", "klz"] as const).map((k) => [k, r[k]!] as const).sort((x, y) => x[1] - y[1]);
  return by[0][0] === "kz" ? by[0][1] / 3 + (2 * by[1][1]) / 3 : (2 * by[0][1]) / 3 + by[1][1] / 3;
};
const FILE = 360;
let homes = 0;
let split = 0;
let won = 0;
let ownFirst = 0;
let otherFirst = 0;
let marked = 0;
let kept = 0;
const t0 = Date.now();
while (Date.now() - t0 < SECS * 1000) {
  const banks = Object.keys(BANK) as (keyof typeof BANK)[];
  const home = pick(banks);
  const two = rnd() < 0.15 ? pick(banks.filter((b) => b !== home)) : null;
  const value = between(1_200_000, 4_000_000, 10_000);
  const master: ImportedLoan[] = [];
  const parts = between(2, 6);
  const share = 0.15 + rnd() * 0.35;
  for (let i = 0; i < parts; i++) {
    const path_id = pick([1, 2, 3, 3, 4, 5]);
    const rate = path_id === 3 || path_id === 5 ? 1.8 + rnd() * 3.5 : path_id === 1 ? 5 + rnd() * 2 : 3 + rnd() * 3.5;
    master.push(row({ source_bank: two && i === parts - 1 ? BANK[two] : BANK[home], path_id, rate: Math.round(rate * 100) / 100, months: between(96, 340), amount: Math.round((value * share) / parts) }));
  }
  const loans = between(1, 4);
  for (let i = 0; i < loans; i++) master.push(row({ source_bank: pick(['ישראכרט מימון בע"מ', 'בנק דיסקונט לישראל בע"מ', 'מקס איט פיננסים בע"מ']), group: "loan", purpose: "any", path_id: 1, rate: 7 + rnd() * 5, months: between(24, 90), amount: between(20_000, 140_000, 1000) }));
  const today = master.reduce((a, l) => a + Number(l.source_monthly), 0);
  const profile = { ...DEFAULT_PROFILE, age: between(30, 66), propertyValue: value, income: Math.round(today / (0.22 + rnd() * 0.35)) };
  const mark = rnd();
  const analysis = mark < 0.25 ? report(["08/2026", "09/2026", "10/2026"]) : mark < 0.5 ? report(["10/2026"]) : undefined;
  if (analysis && mark < 0.25) marked++;
  const input: AutoMixInput = { master, analysis, market, forecast, inflation: 2, discountRate: 4.5, forecastOn: true, profile } as never;
  const r = buildAutoMix(input);
  if (!r.ok || !r.bankFit) continue;
  homes++;
  const tag = `seed ${SEED} home ${homes}`;
  const fit = r.bankFit;
  // What is asked for: the mortgage, the loans, and the two together.
  const [M, L] = [owed(master, "mortgage"), owed(master, "loan")];
  ok(Math.abs(fit.ask.first.amount - M) <= 2, `${tag}: מחזור asks for the mortgage`);
  ok(!!fit.whole && Math.abs(fit.whole.amount - M - L) <= 2 && Math.abs((fit.whole.ltv ?? 0) - (M + L) / value) < 0.001, `${tag}: מחזור ואיחוד asks for everything, ${fit.whole?.amount} for ${M + L}`);
  ok(!!fit.whole && fit.whole.pti !== null && fit.whole.pti >= (fit.client.pti ?? 0) - 1e-9, `${tag}: with the loans the payment is no smaller a share of the income`);
  // The bank beside its own mortgage: that one alone, and none where two banks hold it.
  ok(two ? fit.behind.length === 0 : fit.behind.length === 1 && !!fit.behind[0].own, `${tag}: behind the mortgage stands the bank that holds it`);
  const lists: [string, LenderRow[]][] = [["mortgage", [...fit.banks, ...fit.lenders.first].sort(byMatch)], ["whole", fit.whole?.rows ?? []], ["loans", [...fit.behind, ...fit.lenders.second].sort(byMatch)]];
  for (const [w, rows] of lists) {
    const good = rows.filter((x) => x.ok);
    ok(good.every((x) => !!x.match && [x.match.score, x.match.approve, x.match.price, x.match.room].every((v) => v >= 0 && v <= 1) && Number.isFinite(x.allIn) && x.allIn > 0), `${tag} ${w}: every lender that fits has a match`);
    ok(new Set(rows.map((x) => x.key)).size === rows.length, `${tag} ${w}: a lender listed twice`);
    ok(good.every((x, i) => !i || byMatch(good[i - 1], x) <= 0), `${tag} ${w}: listed in order`);
    const own = good.find((x) => x.own);
    if (!own || w === "loans") continue;
    // THE RULE: of two banks as likely to take the client, one stands before the client's own only where it is cheaper by more than OWN_EDGE.
    for (const b of good.filter((x) => x.kind === "bank" && !x.own && !x.senior)) {
      const cheaper = b.allIn < own.allIn - OWN_EDGE;
      const before = good.indexOf(b) < good.indexOf(own);
      if (toneOf(b) === toneOf(own) && b.match!.approve === own.match!.approve && Math.abs(b.allIn - own.allIn + OWN_EDGE) > 0.02) ok(before === cheaper, `${tag} ${w}: ${b.name} at ${b.allIn} ${before ? "before" : "after"} the own bank at ${own.allIn}`);
    }
    good[0].own ? ownFirst++ : otherFirst++;
    // THE PRICE, worked out here from the rates the rows show: housing money at one blend, the loans at the other, the fee
    // over FEE_YEARS; and the own bank's with the loans it keeps at their own rates.
    const all = w === "whole" ? M + L : M;
    for (const b of good.filter((x) => x.key.startsWith("bank:"))) {
      const h = blend(b.rates);
      ok(w === "whole" ? b.loansAt !== undefined && b.loansAt > h : b.loansAt === undefined, `${tag} ${w}: ${b.name} prices the loans apart, and only where there are any`);
      const loansAt = b.loansAt ?? 0;
      const stay = b.own ? master.filter((l) => l.group === "mortgage" && Number(l.rate) < h) : [];
      const low = stay.reduce((a, l) => a + Number(l.amount) * Number(l.rate), 0) + (M - stay.reduce((a, l) => a + Number(l.amount), 0)) * h;
      const fee = ((100 * FILE) / all) / FEE_YEARS;
      const top = (M * h + (all - M) * loansAt) / all + fee;
      const floor = (low + (all - M) * loansAt) / all + fee;
      ok(b.allIn <= top + 0.02 && b.allIn >= floor - 0.02, `${tag} ${w}: ${b.name} at ${b.allIn}, between ${floor.toFixed(2)} and ${top.toFixed(2)}`);
      if (!b.own || !b.kept) ok(Math.abs(b.allIn - top) <= 0.02 && !b.kept, `${tag} ${w}: ${b.name} keeps nothing and asks ${top.toFixed(2)}, not ${b.allIn}`);
      else {
        kept++;
        ok(b.allIn < top + 0.0051 && stay.some((l) => Number(l.amount) <= b.kept! + 1) && b.kept <= stay.reduce((a, l) => a + Number(l.amount), 0) + 1, `${tag} ${w}: keeps ₪${b.kept}, all of it under ${h.toFixed(2)}%`);
      }
      // And its chance: by its own record for a client with marks, and the same for every lender where returned payments are few.
      if (b.match) ok(Math.abs(b.match.approve - (signsOf(analysis).length ? Math.min(1, acceptBank(b.name, signsOf(analysis)).p) : onlyReturns(analysis) ? LIGHT : 1)) < 0.002, `${tag} ${w}: ${b.name}'s chance ${b.match.approve}`);
    }
  }
  ok(!fit.whole || fit.whole.rows.filter((x) => x.kind === "bank" && x.ok && !x.senior).every((x) => (x.ltvCap ?? 1) <= Math.min(AP_LTV_RELIEF, AP_LTV + AP_RELIEF_CAP / value) + 1e-9 && fit.whole!.ltv! <= x.ltvCap! + 1e-9), `${tag}: no bank past its limit for all-purpose money`);
  // No line stands at a second lender where the bank does at least as well on every figure.
  for (const p of r.proposals) {
    if (p.status !== "ok") continue;
    const lent = p.tranches.reduce((a, t) => a + t.amount, 0);
    const moved = p.moves.filter((m) => m.action !== "keep").reduce((a, m) => a + m.balance, 0);
    ok(Math.abs(lent - moved - p.costs.prepaymentFees - p.costs.setup) <= 2, `${tag} ${p.goal}: money is conserved`);
    ok(p.checks.every((c) => c.ok), `${tag} ${p.goal}: ${p.checks.filter((c) => !c.ok).map((c) => c.label).join()}`);
    if (p.goal === "together" && p.structure === "bank" && !p.lender && / עסקה אחת\. כשההלוואות אצל /.test(p.structureWhy ?? "")) {
      won++;
      const [pay2, paid2] = Array.from((p.structureWhy ?? "").matchAll(/₪([\d,]+)/g), (m) => Number(m[1].replace(/,/g, "")));
      ok(p.metrics.monthly <= pay2 + 1 && p.stress[0].totalPaid <= paid2 + 1, `${tag}: the line says it replaced ₪${pay2} and ₪${paid2}, and stands at ₪${Math.round(p.metrics.monthly)} and ₪${Math.round(p.stress[0].totalPaid)}`);
      ok([...p.reasons, ...p.caveats, ...p.moves.map((m) => m.why), ...(p.moveGroups ?? []).map((g) => g.why)].every((t) => !/מסגרת/.test(t)), `${tag}: a sentence names a ceiling nobody typed`);
      const over = p.stress[0].totalPaid - p.stress[0].todayTotalPaid;
      ok(over < 1000 || p.caveats.some((t) => t.includes("יש לומר זאת ללקוח במפורש")), `${tag}: costs ₪${Math.round(over)} more than today and does not say so`);
      ok(p.checks.every((c) => c.label !== "החזר חודשי במסגרת" || c.value.includes(`${Math.round(r.today.monthly).toLocaleString("en-US")}`) || (p.budget ?? 0) > r.today.monthly - 1), `${tag} ${p.goal}: the ceiling shown is the household's`);
    }
    if (p.goal === "together" && p.lender && !p.onFreeProperty) {
      split++;
      const j = buildAutoMix({ ...input, goals: ["balanced", "savings"], scope: "all", profile: { ...profile, budget: p.metrics.monthly } } as never);
      const b = j.ok ? j.proposals.find((x) => x.status !== "unavailable" && x.tranches.length > 0 && x.checks.every((c) => c.ok) && x.structure === "bank" && !x.lender && x.moves.some((m) => m.action !== "keep" && m.group === "loan") && x.moves.some((m) => m.action !== "keep" && m.group === "mortgage") && x.metrics.monthly <= p.metrics.monthly + 0.4 && x.metrics.months <= p.metrics.months && x.stress[0].totalPaid < p.stress[0].totalPaid - 1 && worst(x) < worst(p) - 1 && peak(x) < peak(p) && x.costs.prepaymentFees + x.costs.setup <= p.costs.prepaymentFees + p.costs.setup) : undefined;
      ok(!b, `${tag}: מאוזן at ${p.lender.name} ₪${Math.round(p.metrics.monthly)}, and the bank does ₪${Math.round(b?.metrics.monthly ?? 0)} for ₪${Math.round(p.stress[0].totalPaid - (b?.stress[0].totalPaid ?? 0))} less`);
    }
  }
}
// (A run that met none of what it is here to test says nothing.)
ok(homes >= 5 && won + split > 0 && kept > 0 && ownFirst > 0 && marked > 0, `too little met: ${homes} households, ${won} taken back, ${split} at two lenders, ${kept} keep loans, ${marked} with marks`);
console.log(`seed ${SEED}: ${homes} households, ${marked} with marks, own bank first ${ownFirst}, another first ${otherFirst}; lines taken back by the bank ${won}, still at two lenders ${split}. ${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
