// The lender book's data, followed through the engine (/aa111test), each step recomputed here apart from the engine's
// own helpers, so a slip in either shows:
//   A. prices    every long/senior product, every grade, every track: quote → typical → grade (tiers.ts lenderTrackRate)
//   B. fees      percent, fixed, minimum, cap, VAT (lenderFee, lenderPctFee, lenderFixedFee)
//   C. fit       the book's rules on synthetic clients (lenderFit): who it takes, amounts, value, LTV (senior by age), term
//   D. lines     real report households: every offered line priced at a named lender — its tranches' tracks, rates,
//                terms, the money lent, and the checks it carries, against that lender's product
//   E. senior    every senior row: LTV by the age table, the most it lends, whether today's debt fits
//
//   npx tsx --tsconfig tsconfig.json scripts/aa111-lender-flow-check.mts [--quick]
import fs from "node:fs";
import path from "node:path";
import { BOOK, SOURCES, ltvAtAge, isSenior, type Product, type Track } from "../app/aa111test/lib/automix/lender-book";
import { NONBANK_LENDERS, LADDER_SPREAD, lenderTrackRate, lenderFee, lenderPctFee, lenderFixedFee, lenderFit, lenderTracks, lenderYears, VAT, type Grade } from "../app/aa111test/lib/automix/tiers";
import { buildAutoMix, DEFAULT_PROFILE } from "../app/aa111test/lib/automix";
import { household, FIXTURE_SETS } from "./automix-fixtures.mts";
import { latestCurve } from "../app/aa107test/lib/market-boi";

const QUICK = process.argv.includes("--quick");
const fails: string[] = [];
let n = 0;
const ok = (cond: boolean, msg: string) => {
  n++;
  if (!cond) fails.push(msg);
};
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;

/* ---------------------------------------------------------------- A. prices */
// The rule, written out again: a quote's typical price is the quote plus its source's step (a range's high end and an
// "up to" as they are); a second-lien product without its own quote borrows its first lien's when the add is stated.
const stepOf = (from: keyof typeof SOURCES, track: Track) => (track === "prime" ? SOURCES[from].step.prime : SOURCES[from].step.fixed);
const typical = (p: Product, track: Track): number | null => {
  const own = p.quote[track];
  if (own) return own.kind === "range" || own.kind === "upTo" ? own.v : own.v + stepOf(own.from, track);
  if (p.lien === "second" && p.secondAdd) {
    const first = BOOK.find((x) => x.lender === p.lender && x.lien === "first" && x.use === p.use && x.purpose === p.purpose);
    const f = first?.quote[track];
    if (f) return (f.kind === "range" || f.kind === "upTo" ? f.v : f.v + stepOf(f.from, track)) + p.secondAdd.v;
  }
  return null;
};
const PRIME = 4.75;
for (const p of NONBANK_LENDERS.tracks)
  for (const g of ["A", "B", "C"] as Grade[])
    for (const t of ["prime", "kz", "klz"] as Track[]) {
      const ty = typical(p, t);
      const want = ty === null ? null : (t === "prime" ? PRIME + ty : ty) + LADDER_SPREAD[g];
      const got = lenderTrackRate(p, t, g, PRIME);
      ok(want === null ? got === null : got !== null && near(got, want), `A ${p.key} ${g} ${t}: engine ${got} vs ${want}`);
    }

/* ---------------------------------------------------------------- B. fees */
for (const p of NONBANK_LENDERS.tracks)
  for (const amount of [80_000, 150_000, 400_000, 1_500_000, 6_000_000]) {
    const stated = p.fee.pct !== null || p.fee.nis !== null;
    let nis = ((p.fee.pct ?? 0) / 100) * amount + (p.fee.nis ?? 0);
    if (p.fee.minNis) nis = Math.max(nis, p.fee.minNis);
    if (p.fee.maxNis) nis = Math.min(nis, p.fee.maxNis);
    if (p.fee.vat) nis *= 1 + VAT;
    const want = stated ? nis / amount : 0.01;
    ok(near(lenderFee(p, amount), want, 1e-9), `B ${p.key} ₪${amount}: fee ${lenderFee(p, amount)} vs ${want}`);
    // The solve's split adds up to the whole where no cap binds.
    if (stated && !(p.fee.maxNis && ((p.fee.pct ?? 0) / 100) * amount > p.fee.maxNis))
      ok(near(lenderPctFee(p, amount) + lenderFixedFee(p, amount) / amount, want, 1e-5), `B ${p.key} ₪${amount}: split ${lenderPctFee(p, amount)} + ${lenderFixedFee(p, amount)} ≠ ${want}`);
  }

/* ---------------------------------------------------------------- C. fit */
const asks = [
  { grade: "A" as Grade, lien: "first" as const, ltv: 0.45, amount: 900_000, age: 45, value: 2_000_000 },
  { grade: "A" as Grade, lien: "first" as const, ltv: 0.62, amount: 1_200_000, age: 52, value: 1_900_000 },
  { grade: "B" as Grade, lien: "first" as const, ltv: 0.7, amount: 700_000, age: 60, value: 1_000_000 },
  { grade: "A" as Grade, lien: "first" as const, ltv: 0.3, amount: 600_000, age: 74, value: 2_000_000 },
  { grade: "A" as Grade, lien: "second" as const, ltv: 0.55, amount: 180_000, age: 40, value: 1_500_000 },
  { grade: "C" as Grade, lien: "second" as const, ltv: 0.78, amount: 450_000, age: 50, value: 900_000 },
  { grade: "A" as Grade, lien: "second" as const, ltv: 0.5, amount: 120_000, age: 82, value: 1_200_000 },
];
for (const a of asks) {
  const rows = lenderFit({ ...a, fullYears: 30, prime: PRIME });
  for (const r of rows) {
    const p = r.product;
    const accepts = a.grade === "A" || p.accepts !== "green";
    const years = Math.min(p.years ?? 30, 30, (p.ageEnd ?? 80) - a.age);
    const cap = isSenior(p) ? (ltvAtAge(p, a.age) ?? NaN) / 100 : p.ltv === null ? null : p.ltv / 100;
    const out = !accepts || (p.onlyTracks?.length ?? 2) < 2 || (isSenior(p) && a.age < (p.minAge ?? 0)) || (p.minAmount !== null && a.amount < p.minAmount) || (a.lien === "first" && p.maxAmount !== null && a.amount > p.maxAmount) || (p.minValue !== null && a.value < p.minValue) || (cap !== null && !(a.ltv <= cap + 1e-9)) || years < 4 || (years < 5 && !p.quote.klz);
    ok(r.ok === !out, `C ${p.key} on ${JSON.stringify(a)}: engine ${r.ok ? "fits" : `out (${r.why})`}, rule says ${out ? "out" : "fits"}`);
    ok(r.years === Math.min(lenderYears(p, a.age), 30), `C ${p.key} years ${r.years}`);
  }
}

/* ---------------------------------------------------------------- D, E. lines on real households */
const market = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa107test/lib/market-snapshot.json"), "utf8"));
const forecast = await latestCurve();
const TRACK_BY_PATH: Record<number, Track | "mlz" | "mz"> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };
let lines = 0;
const sets = QUICK ? FIXTURE_SETS.filter((s) => ["r01", "r04"].includes(s.id)) : FIXTURE_SETS;
for (const s of sets) {
  const h = await household(s.id, s.files);
  const owed = h.master.filter((l) => !l.is_guarantor);
  const mort = owed.filter((l) => l.group !== "loan").reduce((x, l) => x + Number(l.amount || 0), 0);
  const base = { master: h.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, analysis: h.analysis } as never as Parameters<typeof buildAutoMix>[0];
  const m = buildAutoMix({ ...base, profile: { ...DEFAULT_PROFILE } }).today.monthly;
  const profiles = {
    bank: { ...DEFAULT_PROFILE, income: Math.max(4000, Math.round(m / 0.3 / 100) * 100), propertyValue: mort > 0 ? Math.round(mort / 0.5 / 10_000) * 10_000 : null, age: 42 },
    nonbank: { ...DEFAULT_PROFILE, tier: "nonbank" as const, income: Math.max(4000, Math.round(m / 0.33 / 100) * 100), propertyValue: mort > 0 ? Math.round(mort / 0.5 / 10_000) * 10_000 : null, age: 50 },
    ...(QUICK ? {} : { senior: { ...DEFAULT_PROFILE, income: Math.max(4000, Math.round(m / 0.4 / 100) * 100), propertyValue: mort > 0 ? Math.round(mort / 0.3 / 10_000) * 10_000 : 2_000_000, age: 74 } }),
  };
  for (const [tag, profile] of Object.entries(profiles)) {
    const r = buildAutoMix({ ...base, profile } as never);
    if (!r.ok) continue;
    const prime = market.boi.prime;
    for (const p of r.proposals) {
      if (p.status !== "ok" || !p.lender?.key || p.structure === "bank") continue;
      const prod = BOOK.find((x) => x.key === p.lender!.key);
      ok(!!prod, `D ${s.id}/${tag} ${p.goal}: lender ${p.lender.key} not in the book`);
      if (!prod) continue;
      lines++;
      const where = `D ${s.id}/${tag} ${p.goal} @${prod.key}`;
      // Which grade priced it: a non-bank tier's own, or the nested non-bank build's (the tier's grade either way).
      const grade = (r.bankFit?.grade ?? "A") as Grade;
      const menu = new Set(lenderTracks(prod));
      // Two lenders in one line (a bank מחזור beside a non-bank איחוד): only the non-bank part's tranches are its.
      const own = p.twoLenders ? p.tranches.filter((t) => t.segment === "allPurpose") : p.tranches;
      let lent = 0;
      for (const t of own) {
        lent += t.amount;
        ok(menu.has(t.track as never), `${where}: a ${t.track} tranche, not on the lender's menu ${Array.from(menu).join("/")}`);
        const want = t.track === "prime" || t.track === "kz" || t.track === "klz" ? lenderTrackRate(prod, t.track, grade, prime) : null;
        // Equal to the lender's price, or lower where the Fair Credit ceiling cut it; a track it does not quote: the ladder.
        if (want !== null) ok(t.rate <= want + 0.01 && t.rate >= want - 3, `${where}: ${t.track} at ${t.rate.toFixed(2)}%, the lender's price is ${want.toFixed(2)}%`);
        const cap = Math.min(lenderYears(prod, profile.age), prod.trackAgeEnd?.[t.track as Track] ? prod.trackAgeEnd[t.track as Track]! - profile.age : Infinity);
        ok(t.years <= cap + 1e-9, `${where}: ${t.track} for ${t.years} years, the lender lends ${cap}`);
      }
      if (!p.twoLenders) ok(lent < 1 || ((prod.minAmount ?? 0) <= lent + 0.5 && lent <= (prod.maxAmount ?? Infinity) + 0.5), `${where}: lends ₪${Math.round(lent)}, the lender's size is ${prod.minAmount ?? 0}–${prod.maxAmount ?? "∞"}`);
      const pti = p.checks.find((c) => c.label.startsWith("שיעור החזר מהכנסה"));
      if (prod.pti && pti) ok(pti.rule.includes(`${Math.round(prod.pti * 100)}%`), `${where}: the PTI check reads "${pti.rule}", the lender's cap is ${prod.pti}`);
      const ltvCheck = p.checks.find((c) => c.label.startsWith("שיעור מימון"));
      const cap = isSenior(prod) ? (ltvAtAge(prod, profile.age) ?? 0) / 100 : prod.ltv !== null ? prod.ltv / 100 : null;
      if (cap !== null && ltvCheck && profile.propertyValue) ok(ltvCheck.rule.includes(`${Math.round(cap * 100)}%`) || ltvCheck.rule.includes(`${(cap * 100).toFixed(1)}%`), `${where}: the LTV check reads "${ltvCheck.rule}", the lender's cap is ${cap}`);
      ok(near(p.lender.ltv ?? -1, cap ?? -1, 1e-9), `${where}: the line says LTV ${p.lender.ltv}, the book ${cap}`);
    }
    // E. senior rows
    if (r.senior)
      for (const row of r.senior.rows) {
        const prod = BOOK.find((x) => x.key === row.key)!;
        const share = ltvAtAge(prod, profile.age);
        if (row.ok) {
          ok(near(row.ltv ?? -1, (share ?? -100) / 100, 1e-9), `E ${s.id}/${tag} ${row.key}: LTV ${row.ltv} vs table ${share}`);
          if (r.senior.value && row.maxLoan !== null) {
            const mortgageLeft = h.master.filter((l) => !l.is_guarantor && l.group === "mortgage").reduce((x, l) => x + Math.max(0, Number(l.amount) || 0), 0);
            let max = Math.max(0, (share! / 100) * r.senior.value - ((prod as { lessMortgage?: boolean }).lessMortgage ? mortgageLeft : 0));
            if (prod.maxAmount) max = Math.min(max, prod.maxAmount);
            ok(Math.abs(row.maxLoan - max) <= 1, `E ${s.id}/${tag} ${row.key}: max ₪${row.maxLoan} vs ₪${Math.round(max)}`);
          }
        }
      }
    void TRACK_BY_PATH;
  }
}

console.log(`${n} checks: prices ${NONBANK_LENDERS.tracks.length} products × 3 grades × 3 tracks, fees, fit on ${asks.length} clients, ${lines} offered lines at named lenders, senior rows.`);
if (fails.length) {
  console.log(`\n${fails.length} FAILED:`);
  for (const f of fails.slice(0, 60)) console.log("  " + f);
  process.exit(1);
}
console.log("the book's figures reach every price, fee, rule and line as the book states them.");
