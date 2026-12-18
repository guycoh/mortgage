// Offline regression checks for the aa111 fork. Run with
// npx tsx --tsconfig tsconfig.json scripts/aa111-optimizer-check.mts
import assert from "node:assert/strict";
import { __test, buildAutoMix, DEFAULT_PROFILE, type AutoMixInput } from "../app/aa111test/lib/automix";
import { solveOnce } from "../app/aa111test/lib/automix/solve";
import { typedRow } from "../app/aa111test/lib/automix/econ";
import { monthlyBasis, type ImportedLoan } from "../app/aa102test/lib/credit";
import { AUTOMIX_SOURCE } from "../app/aa102test/lib/provenance";
import snapshot from "../app/aa107test/lib/market-snapshot.json" with { type: "json" };

const forecast = {
  source: "override" as const, asOf: "2026-10", label: "constant test curve",
  nominal: Array(360).fill(3.5), inflation: Array(360).fill(2),
};
const home = {
  id: "home", mix_id: "m", group: "mortgage", source_bank: "בנק לאומי",
  path_id: 2, months: 300, amount: 600000, rate: 7, amortization_schedule_id: 1,
  grace_type_id: 1, grace_months: 0, prepayment_fee: 0,
} as ImportedLoan;
function consumer(months: number): ImportedLoan {
  return {
    ...home, id: "loan", group: "loan", source_bank: "מקס", amount: 80000,
    months, rate: 11, source_monthly: 4000, source_monthly_basis: monthlyBasis(80000, 11, months, 1, 0, 0),
  };
}
function input(master: ImportedLoan[]): AutoMixInput {
  return {
    master, forecast, forecastOn: true, inflation: 2, discountRate: 4.5,
    market: snapshot as unknown as AutoMixInput["market"],
    profile: { ...DEFAULT_PROFILE, income: 9000, age: 40, propertyValue: 2000000, tier: "bank" },
    scope: "all",
  };
}
function context(master: ImportedLoan[]) {
  const i = input(master);
  const prep = __test.prepare(i, forecast, []);
  if ("fail" in prep) throw new Error(prep.fail);
  return prep.ctx;
}

// Force one possible refinance so that the income row, independently
// of the optimizer's preferences, is the only difference between cases.
function evaluate(months: number, consolidate = false, worstPaidCap?: number) {
  const c = context([home, consumer(months)]);
  const cols = c.cols.filter((x) => x.track === "klz" && x.years === 25 && !x.sched);
  return solveOnce(c.debts, cols, {
    ...c.base, hold: [], budget: null, fixZ: consolidate ? ["home", "loan"] : ["home"], worstPaidCap,
  });
}
assert(evaluate(18).ok, "a retained 18-month payment is outside fixed expenses");
assert(!evaluate(19).ok, "the same payment at 19 months reduces the bank's available income");
assert(evaluate(19, true).ok, "repaying it releases the deduction, including when fixZ is used");
assert(!evaluate(19, true, 750000).ok, "the stress cap applies even with zero risk weight");
assert(evaluate(19, true, 3000000).ok);
const g = { ...consumer(60), is_guarantor: true };
assert.equal(context([home, g]).debts.length, 1);
const grace = { ...home, grace_full_months: 6 };
assert.equal(context([grace]).debts[0].bankCharge, Math.round(typedRow(grace, 2).pay[6]));
assert.equal(context([{ ...home, amortization_schedule_id: 4 }]).debts[0].bankCharge, 3500);

const fresh = { ...input([home]), anchorsToday: { prime: 5.25 } };
const anchored = __test.prepare(fresh, forecast, []);
if ("fail" in anchored) throw new Error(anchored.fail);
const quote = anchored.ctx.pricing.rate("prime", 20, "housing");
assert.equal(quote.anchor, 5.25);
assert(Math.abs(quote.rate - 5.25 - quote.margin!) < 1e-8);
assert(buildAutoMix(fresh).pricing.notes.some((note) => note.includes("5.25%") && note.includes("3.75%")));

const i = input([home, consumer(60), { ...g, id: "guarantee" }]);
const result = buildAutoMix(i);
assert(result.ok);
assert(result.proposals.some((p) => p.status === "ok" && p.moves.some((m) => m.id === "loan" && m.action !== "keep")));
for (const p of result.proposals.filter((p) => p.status === "ok")) {
  assert(p.checks.every((c) => c.ok), p.goal);
  let housing = 0;
  let remaining = 9000;
  for (const row of p.rows.filter((r) => !r.is_guarantor)) {
    const payment = typedRow(row, 2).monthly;
    if (row.group === "mortgage" || row.source_type === AUTOMIX_SOURCE) housing += payment;
    else if (Number(row.months) > 18) remaining -= payment;
  }
  assert(housing <= remaining / 2, p.goal);
}
// A new household with enough eligible second-lien lenders to exercise the
// wider product comparison. A forced lender must stay isolated from peers.
const nb = input([home, { ...consumer(72), amount: 295000, rate: 14, source_monthly: undefined, source_monthly_basis: undefined }]);
nb.profile = { ...nb.profile, income: 30000, tier: "nonbank" };
nb.goals = ["consolidate"];
nb.scope = "loans";
nb.lenderAlts = true;
const prep = __test.prepare(nb, forecast, [], "secondLien");
if ("fail" in prep) throw new Error(prep.fail);
assert(prep.ctx.peers.length > prep.ctx.lenders);
const chosen = buildAutoMix(nb).proposals.find((p) => p.goal === "consolidate");
assert(chosen?.status === "ok" && chosen.lender?.key);
assert(prep.ctx.peers.includes(chosen.lender.key));
const quotes = [chosen, ...(chosen.alts ?? [])];
assert.equal(new Set(quotes.map((x) => x.lender?.key)).size, quotes.length);
assert(quotes.every((x) => x.checks.every((c) => c.ok)));
const single = __test.prepare({ ...nb, forceLender: chosen.lender.key }, forecast, [], "secondLien");
if ("fail" in single) throw new Error(single.fail);
assert.equal(single.ctx.lender?.key, chosen.lender.key);
assert.equal(single.ctx.peers.length, 0);

// THE LOWEST-PAYMENT LINES (2026-12-18): never above the goal solved at the owner's price of relief, no other line moved
// by them, and no line of their section lower.
{
  const loans = [consumer(60), { ...consumer(30), id: "loan2", amount: 45000, rate: 9, source_monthly: undefined, source_monthly_basis: undefined }];
  const whole: AutoMixInput = { ...input([home, ...loans]), scope: undefined, profile: { ...DEFAULT_PROFILE, income: 22000, age: 45, propertyValue: 1500000 } };
  const r = buildAutoMix(whole);
  const line = (g: string) => r.proposals.find((p) => p.goal === g && p.status === "ok");
  const pricedPay = buildAutoMix({ ...whole, goals: ["payment"] }).proposals.find((p) => p.goal === "payment" && p.status === "ok");
  const lowestPay = line("payment");
  assert(pricedPay && lowestPay && lowestPay.metrics.monthly <= pricedPay.metrics.monthly);
  for (const [goal, section] of [["payment", "refi"], ["consolidatePayment", "consolidate"], ["togetherPayment", "together"]]) {
    const low = line(goal);
    assert(low, `${goal} is offered`);
    for (const p of r.proposals) if (p.status === "ok" && p.section === section && p.goal !== "refiNonbank") assert(low.metrics.monthly <= p.metrics.monthly + Math.max(10, 0.002 * r.today.monthly) + 0.5, `${p.goal} under ${goal}`);
  }
  for (const p of r.proposals) if (p.status === "ok") assert(p.checks.every((c) => c.ok), p.goal);

  // איחוד from the client's own value, income and age only.
  const sect = (profile: Partial<typeof whole.profile>) => {
    const x = buildAutoMix({ ...whole, profile: { ...whole.profile, ...profile } });
    return { needs: x.consolidationNeeds ?? [], lines: x.proposals.filter((p) => p.section === "consolidate" || p.section === "together") };
  };
  for (const [profile, needs] of [
    [{ propertyValue: null }, ["propertyValue"]],
    [{ income: null }, ["income"]],
    [{ age: null }, ["age"]],
    [{ propertyValue: null, income: null, age: null }, ["propertyValue", "income", "age"]],
  ] as const) {
    const s = sect(profile);
    assert.deepEqual(s.needs, needs);
    assert.deepEqual(s.lines.map((p) => [p.goal, p.status]), [["consolidate", "unavailable"]]);
  }
  assert.deepEqual(sect({}).needs, []);
  // A value typed for the other, mortgage-free property only: every איחוד stands on that one.
  const free = sect({ propertyValue: null, freeProperty: 1200000 });
  assert.deepEqual(free.needs, []);
  assert(free.lines.some((p) => p.status === "ok") && free.lines.every((p) => p.status !== "ok" || p.onFreeProperty));
}
// THE SAME PAYMENT ON TODAY'S LOANS: half the payment is a loan about to end, and the rest is cheap. Whatever a line
// "saves" by holding the payment, it is neither recommended nor the most saving when that payment on today's loans beats it.
{
  const cheap = { ...home, amount: 500000, rate: 2.2, months: 280 } as ImportedLoan;
  const ending = { ...home, id: "ending", amount: 52000, rate: 2, months: 9 } as ImportedLoan;
  const dear = { ...home, id: "dear", amount: 160000, rate: 12, months: 320 } as ImportedLoan;
  const r = buildAutoMix({ ...input([cheap, ending, dear]), scope: undefined, profile: { ...DEFAULT_PROFILE, tier: "nonbank" } });
  for (const p of r.proposals) {
    if (p.status !== "ok") continue;
    if (p.goal === "payment") assert.equal(p.pace, undefined);
    else if (p.pace) {
      assert.equal(p.pace.diff, p.pace.offer - p.pace.keep);
      if (p.pace.worse) assert.notEqual(r.mostSaving, p.goal);
      if (!p.pace.sound) assert.notEqual(r.recommended, p.goal);
    }
  }
}
console.log("aa111 optimizer checks passed");
