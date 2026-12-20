// What the office's approvals changed on /aa111test (approvals.ts, 2026-12-19), on made-up households only.
// Run: npx tsx --tsconfig tsconfig.json scripts/aa111-approvals-check.mts
import { AGE_AT_END, buildAutoMix, DEFAULT_PROFILE, __test, type AutoMixInput } from "../app/aa111test/lib/automix";
import { APPROVALS, allPurposeShift, approvedPrice } from "../app/aa111test/lib/automix/approvals";
import { NONBANK_LENDERS, lenderTrackRate, resolveTier } from "../app/aa111test/lib/automix/tiers";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import { analyseReports } from "../app/aa102test/lib/analysis";
import { AUTOMIX_SOURCE } from "../app/aa102test/lib/provenance";
import type { ImportedLoan } from "../app/aa102test/lib/credit";
import snapshot from "../app/aa107test/lib/market-snapshot.json" with { type: "json" };

let checks = 0;
const failures: string[] = [];
const ok = (cond: boolean, what: string) => {
  checks++;
  if (!cond) failures.push(what);
};

const market = snapshot as never as AutoMixInput["market"];
const forecast = await latestCurve();
const NONBANK = 'מימון ישיר נדל"ן ומשכנתאות בע"מ';
const BANK = 'בנק לאומי לישראל בע"מ';
let n = 0;
const row = (p: Partial<ImportedLoan> & { source_monthly?: number }): ImportedLoan =>
  ({ id: `t${++n}`, mix_id: "m", path_id: 2, amount: 100_000, rate: 6, months: 240, amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, group: "mortgage", purpose: "any", is_guarantor: false, source_bank: BANK, anchor: null, anchor_margin: null, anchor_interval: null, ...p }) as ImportedLoan;
const report = (reportDate: string) => {
  const a = analyseReports([], []);
  return { ...a, clients: [{ name: "בדיקה", idNumber: "", clientType: "", systemStatus: "", collectionStart: "", reportDate, reportType: "", fileName: "" }] };
};
const build = (master: ImportedLoan[], profile: Partial<typeof DEFAULT_PROFILE>, analysis?: unknown) =>
  buildAutoMix({ master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, ...(analysis ? { analysis } : {}), profile: { ...DEFAULT_PROFILE, ...profile } } as AutoMixInput);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const paidToday = (r: ReturnType<typeof build>) => r.proposals.find((p) => p.stress[0])?.stress[0].todayTotalPaid ?? r.today.totalPaid;

/* A. prices: the middle approval for a clean client, dearer for a marked one, never a track it does not lend */
for (const p of NONBANK_LENDERS.tracks) {
  for (const t of ["prime", "kz", "klz"] as const) {
    const [a, b, c] = (["A", "B", "C"] as const).map((g) => lenderTrackRate(p, t, g, 4.75));
    if (a === null) {
      ok(b === null && c === null, `A ${p.key} ${t}: a price for a marked client only`);
      continue;
    }
    ok(a <= b! + 1e-9 && b! < c!, `A ${p.key} ${t}: grades out of order ${a} ${b} ${c}`);
    ok(a > 3.5 && c! < 17, `A ${p.key} ${t}: ${a} to ${c}`);
    const own = APPROVALS.lenders[p.key]?.[t as "prime" | "kz"];
    if (own && own.n >= 3 && p.use === "long") ok(Math.abs(a - (t === "prime" ? 4.75 : 0) - own.mid) < 1e-9, `A ${p.key} ${t}: ${a}, its approvals' middle is ${own.mid}`);
  }
}
ok(approvedPrice("harel/first", "insurer", "first", "kz", 4.7) === null, "A an insurer without approvals keeps its table");
ok(approvedPrice("pama/first", "nonbank", "first", "kz", 5.2)!.mid === APPROVALS.lien.first.kz.mid, "A a lender never seen is not cheaper than the middle of all");

/* B. all-purpose money only, each bank its own correction */
for (const bank of ["system", "Leumi", "Mizrahi Tefahot", "Jerusalem"] as const) {
  const p = __test.prepare({ master: [row({ amount: 900_000, rate: 5, purpose: "housing" })], market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE, age: 40, income: 40_000, propertyValue: 3_000_000, tier: "bank", bank } } as AutoMixInput, forecast, [], "bank") as never as { ctx: { pricing: { rate: (t: string, y: number, s: string) => { rate: number } } } };
  const r = (t: string, s: string) => p.ctx.pricing.rate(t, 20, s).rate;
  const before = market.allPurposePremium as Record<string, number>;
  // (No bank picked: the bank that holds the mortgage lends, and its own correction applies.)
  for (const t of ["klz", "kz", "prime"] as const) ok(Math.abs(r(t, "allPurpose") - r(t, "housing") - before[t] - allPurposeShift((bank === "system" ? "Leumi" : bank) as never, t)) < 0.011, `B ${bank} ${t}: all-purpose ${r(t, "allPurpose").toFixed(2)}, housing ${r(t, "housing").toFixed(2)}`);
}

/* C. a mortgage at a non-bank lender is a signal, not a refusal; a loan on its last instalment is no debt past due */
const atNonbank = [row({ source_bank: NONBANK, amount: 640_000, rate: 7.8, path_id: 1, months: 250, source_monthly: 5_180 } as never), row({ source_bank: NONBANK, amount: 200_000, rate: 5.4, path_id: 3, months: 250, source_monthly: 1_330 } as never), row({ group: "loan", amount: 130_000, rate: 8.5, months: 60, path_id: 1, source_monthly: 2_670 } as never), row({ group: "loan", amount: 35_000, rate: 9.6, months: 24, path_id: 1, source_monthly: 1_610 } as never)];
{
  const t = resolveTier(atNonbank, undefined, { ...DEFAULT_PROFILE });
  ok(t.tier !== "nonbank" && t.grade === "A" && !!t.signals?.some((s) => s.includes("המשכנתא היום אצל")), `C tier ${t.tier}, grade ${t.grade}, signals ${t.signals?.join("; ")}`);
}
const profileC = { age: 59, income: 14_000, propertyValue: 1_600_000 };
{
  const withLast = [...atNonbank, row({ group: "loan", amount: 1_050, rate: 11, months: 0, source_monthly: 1_051, loan_end_date: new Date().toISOString().slice(0, 10) } as never)];
  const unpaid = [...atNonbank, row({ group: "loan", amount: 21_000, rate: 11, months: 0, source_monthly: 1_051 } as never)];
  ok(build(withLast, profileC).bankFit?.grade === "A", "C a last instalment marks the client");
  ok(build(unpaid, profileC).bankFit?.grade === "B", "C an unpaid debt no longer marks the client");
}

/* D. one deal at a non-bank lender: everything it claims to repay is gone, once, and its lender's limits hold */
const C = build(atNonbank, profileC);
const one = C.proposals.filter((p) => p.status === "ok" && p.section === "together" && p.structure === "firstLien");
ok(one.length > 0, "D no single deal at a non-bank lender for a client past the bank's term");
for (const p of one) {
  const lent = sum(p.tranches.map((t) => t.amount));
  const moved = p.moves.filter((m) => m.action !== "keep");
  ok(Math.abs(lent - sum(moved.map((m) => m.balance)) - p.costs.prepaymentFees - p.costs.setup) <= 2, `D ${p.goal}: lends ${lent}`);
  ok(new Set(moved.map((m) => m.id)).size === moved.length, `D ${p.goal}: a debt repaid twice`);
  ok(!p.rows.some((r) => r.group === "mortgage" && r.source_type !== AUTOMIX_SOURCE), `D ${p.goal}: a first lien beside a mortgage it was to repay`);
  const kept = sum(p.rows.filter((r) => r.source_type !== AUTOMIX_SOURCE).map((r) => Number(r.amount)));
  ok(Math.abs(kept + sum(moved.map((m) => m.balance)) - sum(atNonbank.map((r) => Number(r.amount)))) <= 2, `D ${p.goal}: kept and moved are not the household's debts`);
  ok(!!p.lender && lent / 1_600_000 <= (p.lender.ltv ?? 1) + 0.005, `D ${p.goal}: LTV`);
  ok(p.tranches.every((t) => 59 + t.years <= p.lender!.ageEnd!), `D ${p.goal}: past ${p.lender!.name}'s age`);
  ok(p.checks.every((c) => c.ok), `D ${p.goal}: a failed check: ${p.checks.filter((c) => !c.ok).map((c) => c.label)}`);
  ok(p.metrics.monthly < C.today.monthly, `D ${p.goal}: raises the payment`);
}

/* E. why nothing lowers the payment: said only then, and the income it names does open an offer */
const lower = (r: ReturnType<typeof build>) => r.proposals.some((p) => p.status === "ok" && p.goal !== "savings" && p.goal !== "years" && p.goal !== "stable" && p.goal !== "togetherSavings" && p.goal !== "consolidateSavings" && p.metrics.monthly < r.today.monthly - 0.5);
ok(!C.findings.some((f) => f.id === "no-offer") && lower(C), "E an explanation for a client who has an offer");
for (const income of [6_000, 8_000, 9_500]) {
  const r = build(atNonbank, { ...profileC, income });
  const why = r.findings.find((f) => f.id === "no-offer");
  ok(!!why === !lower(r), `E income ${income}: ${why ? "explained beside an offer" : "nothing offered, and no reason"}`);
  const needs = why?.detail.match(/הכנסה נטו של כ-₪([\d,]+)/)?.[1];
  ok(!why || !!needs, `E income ${income}: no figure in "${why?.detail}"`);
  if (needs) {
    const at = Number(needs.replace(/,/g, ""));
    ok(at > income, `E income ${income}: told to bring ${at}`);
    ok(lower(build(atNonbank, { ...profileC, income: at })), `E income ${income}: told ₪${at} is enough, and at ₪${at} there is still nothing`);
  }
}

/* F. old reports, and the age past the figure banks print */
const dmy = (days: number) => {
  const d = new Date(Date.now() - days * 86_400_000);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};
const bankMortgage = [row({ amount: 700_000, rate: 6.5, months: 280, purpose: "housing" }), row({ amount: 300_000, rate: 5.9, path_id: 4, months: 280, purpose: "housing" })];
for (const [days, want] of [[10, null], [60, "medium"], [1_600, "high"]] as const) {
  const f = build(bankMortgage, { age: 45, income: 25_000, propertyValue: 2_500_000 }, report(dmy(days))).findings.find((x) => x.id === "report-age");
  ok((f?.severity ?? null) === want, `F a report ${days} days old: ${f?.severity ?? "nothing said"}`);
}
{
  const r = build(bankMortgage, { age: 57, income: 25_000, propertyValue: 2_500_000 });
  for (const p of r.proposals.filter((x) => x.status === "ok" && x.structure === "bank" && x.tranches.length)) {
    const end = 57 + Math.max(...p.tranches.map((t) => t.years));
    ok(end <= AGE_AT_END, `F ${p.goal}: ends at ${end}`);
    ok(end <= APPROVALS.bankAgeAsk || p.caveats.some((c) => c.includes(`בגיל ${end}`)), `F ${p.goal}: ends at ${end}, not said`);
  }
  for (const p of r.proposals.filter((x) => x.lender && x.status === "ok")) ok(!p.caveats.some((c) => c.includes("אישורים שהתקבלו במשרד") && c.includes("מלווה עד גיל")) || !!APPROVALS.lenders[p.lender!.key!]?.ageEnd, `F ${p.goal}: claims approvals from ${p.lender!.name}`);
}

/* G. what the independent review of 2026-12-19 caught */
const SECOND_NB = 'קרדיט 360 בע"מ';
const isOld = (r: ImportedLoan) => r.group === "mortgage" && r.source_type !== AUTOMIX_SOURCE && (r.source_bank === NONBANK || r.source_bank === SECOND_NB);
const bankOn = (r: ReturnType<typeof build>, at: string) => {
  for (const p of r.proposals) {
    if (p.status !== "ok") continue;
    const bankMoney = p.structure === "bank" || (p.twoLenders && p.tranches.some((x) => !x.lender));
    // A bank lends on a home whose first lien is a non-bank lender's only by repaying all of it.
    ok(!bankMoney || !p.rows.some(isOld), `G ${at} ${p.goal}: a bank's money beside a first lien of ${NONBANK}`);
    if (p.structure === "bank") ok(p.refinance !== "internal", `G ${at} ${p.goal}: called an internal refinance`);
  }
};
bankOn(build([row({ source_bank: NONBANK, amount: 500_000, rate: 4.2, months: 280 }), row({ source_bank: NONBANK, amount: 450_000, rate: 9.5, months: 280 })], { age: 40, income: 30_000, propertyValue: 2_500_000 }), "two tracks");
bankOn(build([row({ source_bank: NONBANK, amount: 700_000, rate: 5.2, months: 260 }), row({ group: "loan", amount: 250_000, rate: 9, months: 60, source_monthly: 5_190 } as never)], { age: 40, income: 30_000, propertyValue: 2_500_000 }), "with loans");
bankOn(C, "past the term");
// (Its second reading: a request for money, two non-bank lenders, a track with no stated rate.)
{
  const cash = build([row({ source_bank: NONBANK, amount: 700_000, rate: 3.2, months: 260 })], { age: 40, income: 30_000, propertyValue: 2_500_000, cashOut: 200_000 });
  bankOn(cash, "a request");
  ok(cash.proposals.some((p) => p.status === "ok"), "G a request: no offer at all");
  ok(!cash.dueNow || cash.proposals.filter((p) => p.status === "ok").every((p) => p.metrics.monthly >= 0.8 * cash.dueNow!.reference.monthly), "G a request: measured against a deal nobody offers");
}
bankOn(build([row({ source_bank: NONBANK, amount: 700_000, rate: 4.2, months: 260 }), row({ source_bank: SECOND_NB, amount: 250_000, rate: 11.5, months: 120 })], { age: 40, income: 30_000, propertyValue: 2_500_000 }), "two lenders");
bankOn(build([row({ source_bank: NONBANK, amount: 500_000, rate: 8.2, months: 260 }), row({ source_bank: NONBANK, amount: 200_000, rate: 0, months: 200, source_monthly: 1_300 } as never)], { age: 40, income: 30_000, propertyValue: 2_500_000 }), "a track with no rate");
{
  // The correction of the bank that lends, when no bank was picked by hand.
  for (const [name, id] of [["בנק ירושלים בע\"מ", "Jerusalem"], ['בנק מזרחי טפחות בע"מ', "Mizrahi Tefahot"], [BANK, "Leumi"]] as const) {
    const ctxOf = (bank: string) => (__test.prepare({ master: [row({ amount: 900_000, rate: 5, purpose: "housing", source_bank: name })], market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE, age: 40, income: 40_000, propertyValue: 3_000_000, bank } } as AutoMixInput, forecast, [], "bank") as never as { ctx: { pricing: { shiftBank: string; rate: (t: string, y: number, s: string) => { rate: number } } } }).ctx.pricing;
    const auto = ctxOf("system");
    ok(auto.shiftBank === id, `G ${id}: corrected as ${auto.shiftBank}`);
    for (const t of ["prime", "klz"]) ok(Math.abs(auto.rate(t, 20, "allPurpose").rate - ctxOf(id).rate(t, 20, "allPurpose").rate) < 0.15, `G ${id} ${t}: ${auto.rate(t, 20, "allPurpose").rate.toFixed(2)} alone, ${ctxOf(id).rate(t, 20, "allPurpose").rate.toFixed(2)} picked by hand`);
  }
}
{
  // A lender seen approving one track is not priced under its own table on the other.
  const second = NONBANK_LENDERS.tracks.find((p) => p.key === "mimunyashir/second")!;
  ok(lenderTrackRate(second, "prime", "A", 4.75)! - 4.75 >= second.quote.prime!.v, `G ${second.key}: prime + ${(lenderTrackRate(second, "prime", "A", 4.75)! - 4.75).toFixed(2)}, its table starts at ${second.quote.prime!.v}`);
  for (const p of NONBANK_LENDERS.tracks)
    for (const t of ["prime", "kz"] as const) {
      const at = lenderTrackRate(p, t, "A", 4.75);
      if (at !== null && p.quote[t] && !APPROVALS.lenders[p.key]?.[t]) ok(at - (t === "prime" ? 4.75 : 0) >= p.quote[t]!.v - 1e-9, `G ${p.key} ${t}: ${at.toFixed(2)}, under its own table with no approval behind it`);
    }
  // What a non-bank lender charged is no measure of a bank's premium.
  const t = resolveTier([row({ source_bank: NONBANK, amount: 900_000, rate: 8.9, path_id: 2, months: 330, source_start_date: "01/06/2024", source_orig_amount: 920_000 } as never)], undefined, { ...DEFAULT_PROFILE });
  ok(t.tier === "bank" && t.grade === "A", `G a clean client with a non-bank loan: ${t.tier}, grade ${t.grade}`);
  // A balance left from a loan that ended long ago is a debt that was not paid.
  const long = [...atNonbank, row({ group: "loan", amount: 1_900, rate: 11, months: 0, source_monthly: 2_000, loan_end_date: "2024-10-01", end_date: "2024-10-01" } as never)];
  ok(build(long, profileC).bankFit?.grade === "B", "G a balance two years past its end read as a last instalment");
  // A household's two reports, months apart: the row is read as of its own report, never the older of the two.
  const two = { ...report("18/12/2026"), clients: [...report("18/12/2026").clients, ...report("01/02/2025").clients] };
  const early = [...atNonbank, row({ group: "loan", amount: 1_900, rate: 11, months: 0, source_monthly: 2_000, loan_end_date: "2025-01-01", end_date: "2025-01-01" } as never)];
  ok(build(early, profileC, two).bankFit?.grade === "B", "G two reports: a balance long past its end read as of the older report");
  const own = early.map((l) => (l.months === 0 ? ({ ...l, source_refs: ["1|01/02/2025#7"] } as ImportedLoan) : l));
  ok(build(own, profileC, two).bankFit?.grade === "A", "G two reports: a last instalment not read as of its own report");
}
for (const [at, master, profile, flag] of [
  ["72, low income", [row({ amount: 700_000, rate: 6.5, months: 130, purpose: "housing" })], { age: 72, income: 9_000, propertyValue: 2_000_000 }],
  ["value and income", [row({ amount: 1_050_000, rate: 6.5, months: 240, purpose: "housing" }), row({ group: "loan", amount: 200_000, rate: 9, months: 50, source_monthly: 4_820 } as never)], { age: 44, income: 11_000, propertyValue: 1_500_000 }],
  ["at a non-bank lender, low income", [row({ source_bank: NONBANK, amount: 900_000, rate: 2.2, months: 260 }), row({ group: "loan", amount: 120_000, rate: 10, months: 60, source_monthly: 2_550 } as never)], { age: 40, income: 8_000, propertyValue: 2_500_000 }],
  ["arrears, cheap mortgage", [row({ amount: 2_000_000, rate: 1.5, months: 240, purpose: "housing" }), row({ group: "loan", amount: 250_000, rate: 12, months: 48, source_monthly: 6_580 } as never)], { age: 40, income: 20_000, propertyValue: 3_500_000 }, "arrears-now"],
  ["a premium client, low income", [row({ amount: 800_000, rate: 6.8, months: 200, purpose: "housing" })], { age: 50, income: 9_000, propertyValue: 2_000_000 }, "nonpayment"],
] as [string, ImportedLoan[], Partial<typeof DEFAULT_PROFILE>, string?][]) {
  const said = flag ? { ...report("18/12/2026"), flags: [{ id: flag, severity: "critical" }] } : undefined;
  const r = build(master, profile, said);
  const why = r.findings.find((f) => f.id === "no-offer")?.detail;
  ok(!!why === !lower(r), `G ${at}: ${why ? "a reason beside an offer" : "no offer and no reason"}`);
  if (!why) continue;
  // Every fact it says is missing, given, opens the offer it promises.
  const income = why.match(/הכנסה נטו של כ-₪([\d,]+)/)?.[1];
  const given = { ...profile, ...(income ? { income: Number(income.replace(/,/g, "")) } : {}), ...(why.includes("לווה נוסף צעיר יותר") ? { age: 45 } : {}), ...(why.includes("שווי נכס גבוה") ? { propertyValue: profile.propertyValue! * 1.5 } : {}) };
  const least = (x: ReturnType<typeof build>) => Math.min(...x.proposals.filter((p) => p.status === "ok" && ["payment", "consolidatePayment", "togetherPayment", "refiNonbank", "balanced", "consolidate", "together", "consolidateNonbank"].includes(p.goal)).map((p) => p.metrics.monthly));
  if (why.startsWith("חסר")) {
    // The payment it promises is the one the sheet shows with those facts in.
    const said1 = Number(why.match(/יורד לכ-₪([\d,]+)/)![1].replace(/,/g, ""));
    ok(Math.abs(least(build(master, given, said)) - said1) <= 1, `G ${at}: promises ₪${said1}, the sheet shows ₪${Math.round(least(build(master, given, said)))}`);
  } else for (const more of [{ income: profile.income! * 1.25 }, { income: profile.income! * 2 }, { income: profile.income! * 4, propertyValue: profile.propertyValue! * 1.5, age: Math.min(45, profile.age!) }]) ok(!lower(build(master, { ...profile, ...more }, said)), `G ${at}: "nothing opens", and ${JSON.stringify(more)} does`);
  ok(!income || given.income! > profile.income!, `G ${at}: an income no higher than the one entered`);
}

{
  // A lender whose minimum is met only with the state loan it would repay too is still looked at.
  const state = [row({ amount: 246_000, rate: 8, path_id: 1, months: 200 }), row({ amount: 60_000, rate: 3, path_id: 3, months: 200, source_eligibility: true, purpose: "housing" } as never)];
  const pf0 = { age: 40, income: 25_000, propertyValue: 1_400_000 };
  const low = (x: ReturnType<typeof build>) => x.proposals.find((p) => p.goal === "payment" && p.status === "ok")?.metrics.monthly ?? Infinity;
  const alone = low(buildAutoMix({ master: state, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE, ...pf0, tier: "nonbank" }, goals: ["payment"], onlyVariant: "firstLien", lowest: "goal" } as never as AutoMixInput));
  ok(Number.isFinite(alone), "G a locked state loan: no lender takes the first lien whole");
  ok(low(build(state, pf0)) <= alone + 150, `G a locked state loan: the lowest payment is ₪${Math.round(low(build(state, pf0)))}, a first lien alone ₪${Math.round(alone)}`);
  // The lowest combined line is never above the lowest refinance.
  const big = build([row({ amount: 3_980_000, rate: 6.2, path_id: 3, months: 240 }), row({ group: "loan", amount: 40_000, rate: 9, months: 48, source_monthly: 995 } as never)], { age: 59, income: 60_000, propertyValue: 9_000_000 });
  const m = (g: string) => big.proposals.find((p) => p.goal === g && p.status === "ok")?.metrics.monthly ?? Infinity;
  ok(!Number.isFinite(m("togetherPayment")) || m("togetherPayment") <= Math.min(m("payment"), m("consolidatePayment")) + 0.03 * big.today.monthly, `G a large loan: the lowest combined line ₪${Math.round(m("togetherPayment"))}, the refinance ₪${Math.round(m("payment"))}`);
  // On a clean file the override changes no yardstick.
  const plain = [row({ amount: 900_000, rate: 5, purpose: "housing" }), row({ group: "loan", amount: 120_000, rate: 10, months: 60, source_monthly: 2_550 } as never)];
  const pf = { age: 42, income: 32_000, propertyValue: 2_600_000, cashOut: 150_000 };
  const ref = (o: boolean) => build(plain, { ...pf, override: o }).dueNow?.reference.monthly;
  ok(Math.abs((ref(true) ?? 0) - (ref(false) ?? 0)) <= 1, `G the override on a clean file: measured against ₪${Math.round(ref(true) ?? 0)} and ₪${Math.round(ref(false) ?? 0)}`);
}

/* H. balloons: none of the bank approvals held one, so no offer to a client over 60 stands on one */
{
  const old = [row({ amount: 640_000, rate: 5.4, months: 130, purpose: "housing" }), row({ group: "loan", amount: 120_000, rate: 10, months: 60, source_monthly: 2_550 } as never)];
  const r = build(old, { age: 68, income: 24_000, propertyValue: 3_000_000 });
  const good = r.proposals.filter((p) => p.status === "ok" && p.tranches.length);
  ok(good.length > 0, "H at 68: no offer at all");
  for (const p of good) ok(!p.tranches.some((x) => x.schedule === 3 || x.schedule === 4) && p.metrics.monthly > 0, `H at 68, ${p.goal}: a balloon, ₪${Math.round(p.metrics.monthly)} a month`);
  ok(good.filter((p) => p.structure === "bank" && p.goal === "payment").every((p) => p.caveats.some((c) => c.includes("בלון"))), "H at 68: the lowest payment does not say what a balloon would do");
}

/* I. insolvency: the proceeding that stands, not the first one printed; a closed one is a mark and not a refusal */
{
  const rows = [row({ amount: 700_000, rate: 7.2, months: 260, purpose: "housing" }), row({ group: "loan", amount: 150_000, rate: 11, months: 60, source_monthly: 3_260 } as never)];
  const pf = { age: 44, income: 24_000, propertyValue: 2_200_000 };
  const shut = { "151-001": "1", "151-005": "05/11/2023", "151-015": ")", "151-018": "תאריך סגירה 18/11/2023" };
  const open = { "151-001": "2", "151-005": "05/11/2023", "151-015": "ניתן צו שיקום כלכלי", "151-016": "13/11/2025" };
  const withCases = (xs: object[]) => { const a = report("18/12/2026"); return { ...a, flags: [{ id: "insolvency", severity: "critical" }], legal: { ...a.legal, insolvency: xs } }; };
  const both = build(rows, pf, withCases([shut, open]));
  const stop = both.blocks.find((b) => b.id === "insolvency");
  ok(!!stop && stop.detail.includes("ניתן צו שיקום כלכלי") && !stop.detail.includes(")"), `I an open proceeding under a closed one: "${stop?.detail}"`);
  ok(both.proposals.every((p) => p.status !== "ok"), "I an open proceeding: an offer stands");
  const past = build(rows, pf, withCases([shut]));
  ok(!past.blocks.some((b) => b.id === "insolvency"), "I a closed proceeding refuses the client");
  ok(past.pricing.tier === "nonbank" && past.pricing.tierWhy.includes("18/11/2023"), `I a closed proceeding: priced as ${past.pricing.tier}`);
  ok(past.proposals.some((p) => p.status === "ok" && !!p.lender), "I a closed proceeding: no lender is tried");
}

/* J. the lowest payment goes as far into CPI-linked money as the approvals do, and says so; the other lines do not */
{
  const client = [row({ amount: 900_000, rate: 7.4, months: 200 }), row({ group: "loan", amount: 260_000, rate: 10.5, months: 60, source_monthly: 5_590 } as never)];
  const r = build(client, { age: 58, income: 21_000, propertyValue: 2_900_000 });
  const linkedOf = (p: (typeof r.proposals)[number]) => sum(p.tranches.filter((x) => x.track === "kz" || x.track === "mz").map((x) => x.amount)) / Math.max(1, sum(p.tranches.map((x) => x.amount)));
  const low = r.proposals.filter((p) => p.status === "ok" && ["payment", "consolidatePayment", "togetherPayment"].includes(p.goal));
  ok(low.length > 0, "J no lowest-payment line");
  for (const p of low) {
    if (p.structure === "bank") ok(linkedOf(p) <= 0.505, `J ${p.goal}: ${linkedOf(p).toFixed(2)} of a bank's loan CPI-linked`);
    if (linkedOf(p) > 0.34) ok(p.caveats.some((c) => c.includes("צמודים למדד") && /בעוד (5|10) שנים/.test(c)), `J ${p.goal}: ${linkedOf(p).toFixed(2)} CPI-linked and not said`);
  }
  for (const p of r.proposals.filter((x) => x.status === "ok" && ["balanced", "savings", "years", "stable", "consolidate", "consolidateSavings", "together", "togetherSavings"].includes(x.goal) && x.basis !== "payment"))
    ok(p.metrics.linkedShare <= 1 / 3 + 0.01, `J ${p.goal}: ${p.metrics.linkedShare.toFixed(2)} CPI-linked, past the engine's third`);
  // The price to ask for is named with the lender that gave it, is better than the line's own, and fits the client's age.
  const at = buildAutoMix({ master: client, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE, age: 58, income: 21_000, propertyValue: 2_900_000, tier: "nonbank" } } as AutoMixInput);
  for (const p of at.proposals.filter((x) => x.status === "ok" && x.lender && ["payment", "togetherPayment", "consolidatePayment"].includes(x.goal))) {
    const said = p.caveats.find((c) => c.includes("האמצע של האישורים"));
    if (!said) continue;
    const pay = Number(said.match(/ההחזר הוא כ-₪([\d,]+)/)?.[1]?.replace(/,/g, ""));
    ok(pay > 0 && pay <= p.metrics.monthly - 49, `J ${p.goal}: the price to ask for gives ₪${pay}, the line ₪${Math.round(p.metrics.monthly)}`);
  }
  // freesbe's ק"צ over 70% of the home costs more than under it.
  const f = NONBANK_LENDERS.tracks.find((x) => x.key === "freesbe/first")!;
  const at70 = (atLtv: number) => lenderTrackRate({ ...f, atLtv } as never, "kz", "A", 4.75)!;
  ok(at70(0.6) < at70(0.75), `J freesbe: ${at70(0.6)} at 60% of the home, ${at70(0.75)} at 75%`);
}

/* K. what the third independent review caught (2026-12-20) */
{
  // A bank, or a new first-lien lender, beside a non-bank lien that is past its term.
  const left = [row({ source_bank: NONBANK, amount: 600_000, rate: 9, path_id: 1, months: 240 }), row({ source_bank: NONBANK, amount: 60_000, rate: 9, path_id: 1, months: 0, loan_end_date: "2025-01-01" } as never)];
  const r = build(left, { age: 45, income: 40_000, propertyValue: 2_500_000 });
  for (const p of r.proposals.filter((x) => x.status === "ok" && x.tranches.length && x.structure !== "secondLien")) ok(!p.rows.some((x) => x.group === "mortgage" && Number(x.months) === 0 && Number(x.amount) > 0), `K ${p.goal}: new first-lien money beside a lien of ₪60,000 past its term`);
  ok(r.proposals.some((p) => /מועד פירעונה חלף/.test(p.note ?? "")), "K a lien past its term: no line says it stands in the way");
  const over = build(left, { age: 45, income: 40_000, propertyValue: 2_500_000, override: true });
  ok(over.proposals.some((p) => p.status === "ok" && !p.rows.some((x) => x.group === "mortgage" && Number(x.months) === 0)), "K built past it: nothing repays the lien");
  // The lowest mix is not the balanced one: no price on its relief, and all of it CPI-linked.
  const deep = build([row({ amount: 1_500_000, rate: 6.4, path_id: 1, months: 230 }), row({ group: "loan", amount: 160_000, rate: 4.5, months: 180, source_monthly: 1_224 } as never)], { age: 59, income: 60_000, propertyValue: 2_560_000 });
  const tog = deep.proposals.find((p) => p.goal === "together" && p.status === "ok");
  if (tog) ok((tog.stress[0].totalPaid - tog.stress[0].todayTotalPaid) <= 360 * (deep.today.monthly - tog.metrics.monthly) + 2_000 && tog.metrics.linkedShare <= 0.35, `K the balanced combined line: ${tog.metrics.linkedShare.toFixed(2)} CPI-linked, ₪${Math.round(tog.stress[0].totalPaid - tog.stress[0].todayTotalPaid)} more for ₪${Math.round(deep.today.monthly - tog.metrics.monthly)} a month`);
  // The lender to ask takes the loan as the line stands: here 83% of the home, past מימון ישיר's 80%.
  const high = build([row({ amount: 1_468_800, rate: 6.1, months: 250 }), row({ group: "loan", amount: 243_805, rate: 10, months: 60, source_monthly: 5_180 } as never)], { age: 45, income: 45_000, propertyValue: 2_160_000, cashOut: 79_000 });
  for (const p of high.proposals.filter((x) => x.status === "ok")) {
    const named = p.caveats.map((c) => c.match(/האמצע של האישורים במשרד\. (.+?) כבר אישר/)?.[1]).find(Boolean);
    const on = sum(p.rows.filter((l) => !l.is_guarantor && (l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE)).map((l) => Number(l.amount))) / 2_160_000;
    const product = NONBANK_LENDERS.tracks.find((x) => x.lender === named && x.lien === p.lender?.lien && x.use === "long" && x.purpose === "any");
    if (named) ok(!!product && on <= (product.ltv ?? 80) / (Number(product.ltv) > 1 ? 100 : 1) + 1e-6, `K ${p.goal}: ${named} named for a loan at ${on.toFixed(2)} of the home`);
  }
  // One line, one cost: a note measured on the loans alone does not stand on a line read on the household.
  const free = build([row({ amount: 900_000, rate: 5, months: 250, purpose: "housing" }), row({ group: "loan", amount: 260_000, rate: 12, months: 60, source_monthly: 5_784 } as never)], { age: 45, income: 45_000, propertyValue: 2_500_000, freeProperty: 1_500_000, cashOut: 150_000 });
  for (const p of free.proposals.filter((x) => x.status === "ok" && x.onFreeProperty)) {
    const own = Math.abs(p.stress[0].totalPaid - p.stress[0].todayTotalPaid);
    for (const c of p.caveats) for (const m of c.matchAll(/₪([\d,]+) יותר בסך הכול/g)) ok(Math.abs(Number(m[1].replace(/,/g, "")) - own) <= 2, `K ${p.goal} on the free property: "${c.slice(0, 120)}", the line's own is ₪${Math.round(own)}`);
  }
  // Asked twice in one session, the same sheet: no note written into what is remembered.
  const strip = (x: unknown) => JSON.stringify(x, (k, v) => (k === "ms" ? undefined : v));
  const two = [row({ amount: 900_000, rate: 6.6, months: 220, purpose: "housing" }), row({ group: "loan", amount: 180_000, rate: 11, months: 60, source_monthly: 3_914 } as never)];
  const pf2 = { age: 41, income: 33_000, propertyValue: 2_400_000 };
  const first = strip(build(two, pf2));
  ok(strip(build(two, pf2)) === first && strip(build(two, pf2)) === first, "K the same question twice gives two sheets");
}

/* L. nothing gets worse by changing lender, by a longer menu, or by the refinance's own costs (2026-12-20, against the live engine) */
{
  const paid = (p: { stress: { totalPaid: number }[] }) => p.stress[0].totalPaid;
  const worst = (p: { stress: { totalPaid: number }[] }) => Math.max(...p.stress.map((x) => x.totalPaid));
  // A mortgage at a non-bank lender: each line against the bank's own answer, asked alone.
  let moved = 0;
  for (const [amount, rate, path_id, months, age, value] of [
    [1_100_000, 6.4, 1, 250, 38, 2_600_000],
    [820_000, 7.2, 2, 200, 45, 1_500_000],
    [1_500_000, 6.1, 3, 300, 41, 2_900_000],
    [640_000, 8.1, 1, 180, 52, 1_400_000],
    [2_050_000, 6.9, 1, 320, 34, 3_600_000],
    [950_000, 5.4, 3, 264, 58, 2_100_000],
  ] as const) {
    const home = [row({ source_bank: NONBANK, amount, rate, path_id, months })];
    const pf = { age, income: 48_000, propertyValue: value };
    const auto = build(home, pf);
    const bank = build(home, { ...pf, tier: "bank" });
    ok(auto.ok && bank.ok, `L ${amount}: no sheet (${auto.ok ? "bank" : "auto"}): ${(auto as { reason?: string }).reason ?? (bank as { reason?: string }).reason}`);
    const step = Math.max(10_000, 0.02 * (paidToday(auto) - amount)) + 2;
    for (const goal of ["savings", "balanced", "years", "stable"] as const) {
      const x = auto.proposals.find((p) => p.goal === goal);
      const b = bank.proposals.find((p) => p.goal === goal);
      if (b?.status !== "ok") continue;
      ok(x?.status === "ok", `L ${amount} ${goal}: the bank's line went`);
      if (x?.status !== "ok") continue;
      if (x.lender) moved++;
      ok(paid(x) <= paid(b) + step && worst(x) <= worst(b) + step, `L ${amount} ${goal}: ₪${Math.round(paid(x) - paid(b))} more in all than the bank's line (worst case ₪${Math.round(worst(x) - worst(b))})`);
      if (goal === "balanced") ok(paid(x) <= paid(b) + 2 && x.metrics.monthly <= b.metrics.monthly + 1, `L ${amount} balanced: dearer than the bank's on payment or total`);
    }
  }
  ok(moved > 0, "L no line moved to another lender: the check sees nothing");
  // Three more years on the menu never end קיצור שנים a year later: at 56 to 60, against a client three years older.
  for (const [amount, rate, path_id, months, age] of [
    [900_000, 5.6, 1, 330, 56],
    [1_300_000, 5.9, 1, 344, 56],
    [1_300_000, 4.9, 2, 300, 58],
    [700_000, 6.3, 1, 270, 60],
  ] as const) {
    const home = [row({ amount, rate, path_id, months, purpose: "housing" }), row({ amount: amount / 4, rate: 3.2, path_id: 3, months: months - 60, purpose: "housing" })];
    const at = (a: number) => build(home, { age: a, income: 30_000, propertyValue: 2 * amount }).proposals.find((p) => p.goal === "years");
    const [own, older] = [at(age), at(age + 3)];
    if (older?.status === "ok") ok(own?.status === "ok" && own.metrics.months <= older.metrics.months + 12, `L at ${age} the debt ends after ${own?.metrics.months} months, at ${age + 3} after ${older.metrics.months}`);
  }
  // Both loans at the edge of the home: the pair stands, inside the second lender's share with the refinance's costs in.
  let pairs = 0;
  for (const share of [0.66, 0.68, 0.7]) {
    const value = Math.round(1_000_000 / share);
    const both = build(
      [row({ amount: 700_000, rate: 7.4, months: 215, purpose: "housing" }), row({ amount: 300_000, rate: 6.9, path_id: 1, months: 200, purpose: "housing" }), row({ group: "loan", amount: 62_000, rate: 12.5, months: 60, source_monthly: 1_395 } as never), row({ group: "loan", amount: 48_000, rate: 11.8, months: 48, source_monthly: 1_259 } as never), row({ group: "loan", amount: 21_000, rate: 13.2, months: 30, source_monthly: 826 } as never)],
      { age: 46, income: 34_000, propertyValue: value }
    );
    for (const p of both.proposals.filter((x) => x.status === "ok" && x.section === "together" && x.structure === "secondLien")) {
      pairs++;
      const on = sum(p.rows.filter((l) => !l.is_guarantor && (l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE)).map((l) => Number(l.amount)));
      ok(on <= (p.lender?.ltv ?? 0.8) * value + 1, `L ${share} ${p.goal}: ${(on / value).toFixed(4)} of the home at a lender that stops at ${p.lender?.ltv ?? 0.8}`);
    }
  }
  ok(pairs > 0, "L no two-lender line at the edge of the home");
}

for (const f of failures) console.log(`  x ${f}`);
console.log(`${checks} checks, ${failures.length} failures`);
process.exit(failures.length ? 1 : 0);
