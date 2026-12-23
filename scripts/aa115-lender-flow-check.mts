// The lender book's data, followed through the engine (/aa115test), each step recomputed here apart from the engine's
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
import { SOURCES, ltvAtAge, isSenior, type Product, type Track } from "../app/aa115test/lib/automix/lender-book";
import { NONBANK_LENDERS, LADDER_SPREAD, lenderTrackRate, lenderFee, lenderPctFee, lenderFixedFee, lenderFit, lenderTracks, lenderYears, VAT, type Grade } from "../app/aa115test/lib/automix/tiers";
import { AGE_AT_END, buildAutoMix, DEFAULT_PROFILE } from "../app/aa115test/lib/automix";
import { LENDERS as BOOK } from "../app/aa115test/lib/automix/said";
import { asStated } from "../app/aa115test/lib/automix/policies";
import { yearOf, signsOf } from "../app/aa115test/lib/automix/acceptance";
import { APPROVALS } from "../app/aa115test/lib/automix/approvals";
import { household, FIXTURE_SETS } from "./automix-fixtures.mts";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import { verifier } from "./automix-verify.mts";
import type { ImportedLoan } from "../app/aa102test/lib/credit";

const QUICK = process.argv.includes("--quick");
const argAfter = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
/** F: how many random households, and the seed that draws them (the same seed draws the same households). */
const FUZZ = Number(argAfter("--fuzz") ?? (QUICK ? 6 : 30));
const SEED = Number(argAfter("--seed") ?? 11);
/** F: rebuild only this household (its draws stay the seed's), and print its lines. */
const ONE = argAfter("--one") !== undefined ? Number(argAfter("--one")) : null;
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
// (Each product as it stands, and as its lender offers it to a client with a clean year and to one without: policies.ts.)
const year = (returns: number) => ({ returns, arrears: 0, overdue: false });
const AS: Product[] = NONBANK_LENDERS.tracks.flatMap((p) => [p, ...[0.5, 0.79].flatMap((ltv) => [0, 1].flatMap((r) => asStated(p, { lien: p.lien, ltv, value: 2_000_000, signs: [], year: year(r), grade: "A", ptiToday: 0.3, amount: 600_000 }).map((x) => x.product)))]);
for (const p of AS)
  for (const client of ["A", "B", "C"] as Grade[])
    for (const t of ["prime", "kz", "klz"] as Track[]) {
      // (Past the lender's usual share of the income: the next grade's price.)
      const g = p.dear ? ({ A: "B", B: "C", C: "C", D: "D" } as const)[client] : client;
      const ty = typical(p, t);
      const book = ty === null ? null : ty + LADDER_SPREAD[g];
      // And over it, the office's approvals (approvals.ts): its own middle with three households or more; with one or
      // two the dearer of its own and everyone's; unseen on this track, its table and never under everyone's middle. A
      // marked client at the dear end, half a point over the middle at least, and grade C the ladder's step above B.
      // What the lender says today (said.ts): one or two approvals that repeat its price, within a tenth, are its price, and
      // a price it states for a client who is not clean is the least such a client is asked.
      const q = p.quote[t];
      const says = q?.from === "said" ? q : undefined;
      const saysHigh = says?.high === undefined ? 0 : says.high + (says.kind === "from" ? stepOf("said", t) : 0);
      const seen = t === "klz" ? undefined : APPROVALS.lenders[p.key]?.[t];
      const all = t === "klz" ? null : APPROVALS.lien[p.lien][t];
      const reads = p.use === "long" && p.purpose === "any" && all !== null && (p.onlyTracks?.length ? (p.onlyTracks as string[]).includes(t) : true);
      let mid: number | null = null;
      let high = 0;
      if (reads && seen && seen.n >= 3) [mid, high] = [seen.mid, seen.high];
      else if (reads && p.kind === "nonbank" && seen && says && Math.abs(seen.mid - says.v) <= 0.1) [mid, high] = [Math.max(seen.mid, says.v), Math.max(seen.high, all!.high, saysHigh)];
      else if (reads && p.kind === "nonbank" && seen) [mid, high] = [Math.max(seen.mid, all!.mid), Math.max(seen.high, all!.high, saysHigh)];
      else if (reads && p.kind === "nonbank" && ty !== null) [mid, high] = [Math.max(ty, all!.mid), Math.max(Math.max(ty, all!.mid) + all!.high - all!.mid, saysHigh)];
      const rate = mid === null ? (book !== null && saysHigh && g !== "A" ? saysHigh + (g === "C" ? LADDER_SPREAD.C - LADDER_SPREAD.B : 0) : book) : g === "A" ? mid : Math.max(high, mid + 0.5) + (g === "C" ? LADDER_SPREAD.C - LADDER_SPREAD.B : 0);
      const want = rate === null ? null : (t === "prime" ? PRIME : 0) + rate;
      const got = lenderTrackRate(p, t, client, PRIME);
      ok(want === null ? got === null : got !== null && near(got, want), `A ${p.key} ${g} ${t}: engine ${got} vs ${want}`);
    }

/* ---------------------------------------------------------------- B. fees */
for (const p of AS)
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
  for (const oneTrack of [false, true]) {
  const rows = lenderFit({ ...a, fullYears: 30, prime: PRIME, oneTrack });
  for (const r of rows) {
    const p = r.product;
    const accepts = a.grade === "A" || p.accepts !== "green";
    const years = Math.min(p.years ?? 30, 30, (p.ageEnd ?? 80) - a.age);
    const cap = isSenior(p) ? (ltvAtAge(p, a.age) ?? NaN) / 100 : p.ltv === null ? null : p.ltv / 100;
    const out = !accepts || (!oneTrack && (p.onlyTracks?.length ?? 2) < 2) || (isSenior(p) && a.age < (p.minAge ?? 0)) || (p.minAmount !== null && a.amount < p.minAmount) || (a.lien === "first" && p.maxAmount !== null && a.amount > p.maxAmount) || (p.minValue !== null && a.value < p.minValue) || (cap !== null && !(a.ltv <= cap + 1e-9)) || years < 4 || (years < 5 && !p.quote.klz);
    ok(r.ok === !out, `C ${p.key} on ${JSON.stringify(a)}: engine ${r.ok ? "fits" : `out (${r.why})`}, rule says ${out ? "out" : "fits"}`);
    ok(r.years === Math.min(lenderYears(p, a.age), 30), `C ${p.key} years ${r.years}`);
  }
  }
}

/* ---------------------------------------------------------------- D, E. lines on real households */
const market = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa107test/lib/market-snapshot.json"), "utf8"));
const forecast = await latestCurve();
const TRACK_BY_PATH: Record<number, Track | "mlz" | "mz"> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };
/** Every line a build offers at a named lender, against that lender's product (D: report households; F: random ones). */
type Profile = { age: number | null; propertyValue: number | null } & Record<string, unknown>;
function checkLines(at: string, r: Extract<ReturnType<typeof buildAutoMix>, { ok: true }>, profile: Profile, analysis: Parameters<typeof signsOf>[0] = null): number {
  const prime = market.boi.prime;
  let count = 0;
  // MONEY IS CONSERVED on every offered line, independent of how its moves are labelled (Astra review 3: a debt lent
  // twice hid behind moves de-duplicated by id): what it lends = what it repays + the fees and costs it finances.
  for (const p of r.proposals) {
    if (p.status !== "ok") continue;
    const lent = p.tranches.reduce((a, t) => a + t.amount, 0);
    const moved = p.moves.filter((m) => m.action !== "keep").reduce((a, m) => a + m.balance, 0);
    const gap = lent - moved - p.costs.prepaymentFees - p.costs.setup;
    ok(Math.abs(gap) <= 2, `${at} ${p.goal}: lends ₪${Math.round(lent)} for ₪${Math.round(moved)} moved and ₪${Math.round(p.costs.prepaymentFees + p.costs.setup)} costs (gap ₪${Math.round(gap)})`);
  }
  for (const p of r.proposals) {
    if (p.status !== "ok" || !p.lender?.key || p.structure === "bank") continue;
    // (The product as the engine lends it: the book under the office's approvals, tiers.ts NONBANK_LENDERS.)
    const table = NONBANK_LENDERS.tracks.find((x) => x.key === p.lender!.key) ?? BOOK.find((x) => x.key === p.lender!.key);
    // (And under what its lender asks of this client, policies.ts: the one of its offers whose limits the line carries.)
    const deal = r.bankFit?.ask?.[table?.lien ?? "first"];
    const offers = !table ? [] : asStated(table, { lien: table.lien, ltv: deal?.ltv ?? null, value: profile.propertyValue, signs: signsOf(analysis), year: yearOf(analysis), grade: (r.bankFit?.grade ?? "A") as Grade, amount: deal?.amount, ptiToday: r.bankFit?.client?.pti ?? null }).map((x) => x.product);
    const prod = offers.find((x) => (x.pti ?? null) === (p.lender!.pti ?? null) && Math.abs((x.ltv ?? -1) / 100 - (p.lender!.ltv ?? -0.01)) < 1e-9) ?? offers[0] ?? table;
    ok(!!prod, `${at} ${p.goal}: lender ${p.lender.key} not in the book`);
    if (!prod) continue;
    count++;
    const where = `${at} ${p.goal} @${prod.key}`;
    // Which grade priced it: a non-bank tier's own, or the nested non-bank build's (the tier's grade either way).
    const grade = (r.bankFit?.grade ?? "A") as Grade;
    const menu = new Set(lenderTracks(prod));
    // Two lenders in one line (a bank מחזור or a bank איחוד beside a non-bank one): only the tranches the line names
    // as this lender's are its (composeLine tags them); the bank's part is priced as the bank's.
    const own = p.twoLenders ? p.tranches.filter((t) => t.lender === prod.key) : p.tranches;
    if (p.twoLenders) ok(own.length > 0 && p.tranches.every((t) => !t.lender || t.lender === prod.key), `${where}: a two-lender line whose tranches name ${Array.from(new Set(p.tranches.map((t) => t.lender ?? "the bank"))).join(", ")}`);
    let lent = 0;
    for (const t of own) {
      lent += t.amount;
      ok(menu.has(t.track as never), `${where}: a ${t.track} tranche, not on the lender's menu ${Array.from(menu).join("/")}`);
      const want = t.track === "prime" || t.track === "kz" || t.track === "klz" ? lenderTrackRate(prod, t.track, grade, prime) : null;
      // Equal to the lender's price, or lower where the Fair Credit ceiling cut it; a track it does not quote: the ladder.
      if (want !== null) ok(t.rate <= want + 0.01 && t.rate >= want - 3, `${where}: ${t.track} at ${t.rate.toFixed(2)}%, the lender's price is ${want.toFixed(2)}%`);
      const trackEnd = prod.trackAgeEnd?.[t.track as Track];
      const cap = Math.min(lenderYears(prod, profile.age), trackEnd && profile.age && !profile.override ? trackEnd - profile.age : Infinity);
      ok(t.years <= cap + 1e-9, `${where}: ${t.track} for ${t.years} years, the lender lends ${cap}`);
    }
    // The amount, both liens (the solve holds it: Spec.lendMin / lendMax), on a two-lender line the lender's part.
    ok(lent < 1 || ((prod.minAmount ?? 0) <= lent + 0.5 && lent <= (prod.maxAmount ?? Infinity) + 0.5), `${where}: lends ₪${Math.round(lent)}, the lender's size is ${prod.minAmount ?? 0}–${prod.maxAmount ?? "∞"}`);
    const pti = p.checks.find((c) => c.label.startsWith("שיעור החזר מהכנסה"));
    if (prod.pti && pti) ok(pti.rule.includes(`${Math.round(prod.pti * 100)}%`), `${where}: the PTI check reads "${pti.rule}", the lender's cap is ${prod.pti}`);
    // The lender's own LTV check (its policy, by name); a line without one shows the first LTV check it has.
    const ltvCheck = p.checks.find((c) => c.label.startsWith("שיעור מימון") && c.rule.includes(`מדיניות ${prod.lender}`)) ?? p.checks.find((c) => c.label.startsWith("שיעור מימון"));
    ok(new Set(p.checks.map((c) => c.label)).size === p.checks.length, `${where}: a check shown twice: ${p.checks.map((c) => c.label).filter((l, i, a) => a.indexOf(l) !== i).join("; ")}`);
    const cap = isSenior(prod) ? (ltvAtAge(prod, profile.age) ?? 0) / 100 : prod.ltv !== null ? prod.ltv / 100 : null;
    if (cap !== null && ltvCheck && profile.propertyValue) ok(ltvCheck.rule.includes(`${Math.round(cap * 100)}%`) || ltvCheck.rule.includes(`${(cap * 100).toFixed(1)}%`), `${where}: the LTV check reads "${ltvCheck.rule}", the lender's cap is ${cap}`);
    ok(near(p.lender.ltv ?? -1, cap ?? -1, 1e-9), `${where}: the line says LTV ${p.lender.ltv}, the book ${cap}`);
  }
  return count;
}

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
    lines += checkLines(`D ${s.id}/${tag}`, r, profile as Profile, h.analysis as never);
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

/* ---------------------------------------------------------------- F. random households, any report */
// Not fitted to the report corpus: seeded random households (mortgage tracks, consumer loans, value, income, age) with
// any mix of the report's signals the tier reads (tiers.ts resolveTierCore), through the same line checks as D, the
// proof's invariants (automix-verify), and the tier's own rules said again here:
//   the grade from the flags · a restricted account gets no lender of the book · a bank tier's signals get their
//   card and a non-bank מחזור beside the bank's · every line at a named lender holds that lender's product.
const V = verifier(market, forecast, {lowest: true, bankAge: AGE_AT_END });
{
  let st = SEED >>> 0;
  const rnd = () => {
    st = (st + 0x6d2b79f5) >>> 0;
    let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const chance = (p: number) => rnd() < p;
  const between = (a: number, b: number) => a + (b - a) * rnd();
  const logU = (a: number, b: number) => Math.round(Math.exp(between(Math.log(a), Math.log(b))));
  const BANKS = ['בנק הפועלים בע"מ', 'בנק לאומי לישראל בע"מ', 'בנק מזרחי טפחות בע"מ', 'בנק דיסקונט לישראל בע"מ', 'הבנק הבינלאומי הראשון לישראל בע"מ'];
  const CONSUMER = ["מקס איט פיננסים", "כרטיסי אשראי לישראל", "ישראכרט", "מימון ישיר", 'בנק לאומי לישראל בע"מ'];
  let seq = 0;
  const mortgageRow = (bank: string): ImportedLoan => {
    const path_id = pick([1, 1, 2, 2, 3, 4, 5]);
    const linked = path_id === 3 || path_id === 5;
    return { id: `f${++seq}`, mix_id: "m", group: "mortgage", path_id, amount: logU(40_000, 1_800_000), rate: Math.round(between(linked ? 1 : 2, linked ? 5 : 7.5) * 100) / 100, months: Math.floor(between(36, 360)), amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, anchor_margin: path_id === 1 || path_id === 4 || path_id === 5 ? Math.round(between(-1, 2) * 100) / 100 : null, source_bank: bank } as unknown as ImportedLoan;
  };
  const loanRow = (): ImportedLoan =>
    ({ id: `f${++seq}`, mix_id: "m", group: "loan", path_id: pick([1, 2, 2]), amount: logU(5_000, 400_000), rate: Math.round(between(4, 16) * 100) / 100, months: Math.floor(between(12, 120)), amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, anchor_margin: null, source_bank: pick(CONSUMER) }) as unknown as ImportedLoan;
  // The report's flags as the board's analysis gives them (id, severity, title), any combination.
  const SOFT = [
    { id: "checks", title: 'שיקים שחזרו (אכ"מ)' },
    { id: "debits", title: "הוראות קבע שלא כובדו" },
    { id: "arrears-history", title: "היסטוריית פיגורים" },
    { id: "shopping", title: "ריבוי פניות בזמן קצר" },
  ];
  const STATUS = ["חשבון מוגבל", "הגבלה מעוכבת", "לקוח בהסדר"];
  type F = { id: string; severity?: string; title?: string };
  for (let k = 0; k < FUZZ; k++) {
    const bank = pick(BANKS);
    const nm = chance(0.1) ? 0 : 1 + Math.floor(rnd() * 4);
    const nl = chance(0.25) ? 0 : 1 + Math.floor(rnd() * 5);
    const master = [...Array.from({ length: nm }, () => mortgageRow(bank)), ...Array.from({ length: nl }, loanRow)];
    if (!master.length) master.push(loanRow());
    const flags: F[] = [];
    for (const f of SOFT) if (chance(0.25)) flags.push({ ...f, severity: f.id !== "shopping" && chance(0.4) ? "high" : "medium" });
    if (chance(0.15)) flags.push({ id: "client-status", title: pick(STATUS) });
    if (chance(0.08)) flags.push({ id: pick(["remark-nopay", "remark-enforced"]), title: "הערה בדוח" });
    if (chance(0.08)) flags.push({ id: "arrears-now" });
    if (chance(0.06)) flags.push({ id: "execution" });
    if (chance(0.06)) flags.push({ id: "nonpayment", severity: "critical" });
    if (chance(0.05)) flags.push({ id: "execution-closed" });
    if (chance(0.04)) flags.push({ id: "insolvency" });
    const analysis = { flags, totals: { overdue: 0 }, behaviour: { arrearsMonths: 0 }, legal: { insolvency: [], executionOpen: [], executionDebt: 0 }, mortgage: { collateralValue: 0 }, lines: [] };
    const mort = master.filter((l) => l.group === "mortgage").reduce((a, l) => a + Number(l.amount), 0);
    const loans = master.filter((l) => l.group === "loan").reduce((a, l) => a + Number(l.amount), 0);
    const profile = {
      ...DEFAULT_PROFILE,
      income: chance(0.85) ? logU(6_000, 80_000) : null,
      propertyValue: mort > 0 ? (chance(0.85) ? Math.round((mort + loans) / between(0.25, 0.9) / 10_000) * 10_000 : null) : chance(0.4) ? logU(600_000, 5_000_000) : null,
      age: chance(0.85) ? Math.floor(between(25, 88)) : null,
      tier: chance(0.75) ? ("auto" as const) : pick(["bank", "nonbank"] as const),
      override: chance(0.15),
      consolidate: chance(0.85),
    };
    const input = { master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, analysis, profile } as never as Parameters<typeof buildAutoMix>[0];
    const at = `F${k}`;
    if (ONE !== null && k !== ONE) continue;
    let r: ReturnType<typeof buildAutoMix>;
    try {
      r = buildAutoMix(input);
    } catch (e) {
      ok(false, `${at}: threw ${(e as Error).message?.slice(0, 160)}`);
      continue;
    }
    if (!r.ok) continue;
    if (ONE !== null) {
      console.log(JSON.stringify({ profile, flags, today: r.today.monthly, master: master.map((l) => [l.group, l.path_id, l.amount, l.rate, l.months]) }));
      for (const p of r.proposals) console.log(p.goal, p.status, "basis", p.basis, "monthly", Math.round(p.metrics.monthly), "fP", p.stress[0] ? Math.round(p.stress[0].totalPaid - p.stress[0].todayTotalPaid) : null, "lender", p.lender?.key, p.structure, "|", p.reasons.length, p.reasons.map((x) => x.slice(0, 60)).join(" / "));
    }
    V.verify(at, input as never, r as never);
    lines += checkLines(at, r, profile as Profile);
    // The grade, from the flags alone (tiers.ts resolveTierCore), where the advisor left the tier to the report.
    const has = (id: string) => flags.some((f) => f.id === id);
    const status = flags.find((f) => f.id === "client-status")?.title ?? "";
    const restricted = /מוגבל/.test(status);
    const stayed = !restricted && /מעוכב/.test(status);
    const high = flags.some((f) => ["checks", "debits", "arrears-history"].includes(f.id) && f.severity === "high");
    const grade = has("insolvency") ? "D" : has("arrears-now") || has("execution") || restricted || has("remark-nopay") || has("remark-enforced") ? "C" : has("nonpayment") || has("execution-closed") || stayed || high ? "B" : "A";
    if (r.bankFit) ok(r.bankFit.grade === grade, `${at}: grade ${r.bankFit.grade}, the flags say ${grade} (${flags.map((f) => f.id + (f.severity === "high" ? "!" : "")).join(", ")})`);
    // A restricted account: no lender of the book writes it.
    if (restricted) ok(!r.proposals.some((p) => p.status === "ok" && p.lender?.key), `${at}: a restricted account offered at ${r.proposals.find((p) => p.status === "ok" && p.lender?.key)?.lender?.key}`);
    // A bank tier with signals says them on a card of their own, one sentence the card can hold.
    const signalled = flags.some((f) => SOFT.some((x) => x.id === f.id)) || stayed || (!!status && !restricted);
    const bankTier = r.bankFit?.verdict !== "nonbank";
    if (profile.tier === "auto" && signalled && bankTier && grade !== "C" && grade !== "D") {
      const card = r.findings.find((f) => f.id === "bank-signals");
      ok(!!card, `${at}: a bank tier with report signals and no card for them`);
    }
    // Every lender line's tranches stay inside the lender's size even where its picks were tried (the alts are
    // stripped from the result unless asked; a line shown is one of them).
    ok(r.proposals.every((p) => !p.alts?.length), `${at}: alternatives left on a line`);
  }
  for (const f of V.failures) fails.push(`F ${f}`);
}

/* ---------------------------------------------------------------- G. סכום גיוס נוסף */
// The client's request for more money (ClientProfile.cashOut), on report households and random ones: every offered
// line lends it; גיוס הסכום is the household's reference (the cheapest way a lender writes it, the mortgage kept) and
// says where; every line at a named lender holds that lender's product; the proof's invariants hold.
{
  let st = (SEED * 7 + 3) >>> 0;
  const rnd = () => {
    st = (st + 0x6d2b79f5) >>> 0;
    let t = st;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const cases = QUICK ? ["r01"] : ["r01", "r04", "r06", "r03"];
  const N = QUICK ? 2 : 8;
  const runs: { at: string; master: ImportedLoan[]; analysis: unknown }[] = [];
  const unavailable: string[] = [];
  const withFlags = (a: unknown, flags: { id: string; severity?: string; title?: string }[]) => {
    const x = (a ?? { flags: [], totals: { overdue: 0 }, behaviour: { arrearsMonths: 0 }, legal: { insolvency: [], executionOpen: [], executionDebt: 0 }, mortgage: { collateralValue: 0 }, lines: [] }) as { flags: unknown[] };
    return { ...x, flags: [...(x.flags ?? []), ...flags] };
  };
  for (const id of cases) {
    const s = FIXTURE_SETS.find((x) => x.id === id)!;
    const h = await household(s.id, s.files);
    runs.push({ at: `G ${id}`, master: h.master, analysis: h.analysis });
    runs.push({ at: `G ${id} mortgage-only`, master: h.master.filter((l) => l.group === "mortgage"), analysis: h.analysis });
    if (!QUICK) {
      // The report's own warnings: a restricted account (no lender of the book), and returned debits (grade B, the bank kept).
      runs.push({ at: `G ${id} restricted`, master: h.master, analysis: withFlags(h.analysis, [{ id: "client-status", title: "חשבון מוגבל" }]) });
      runs.push({ at: `G ${id} debits`, master: h.master, analysis: withFlags(h.analysis, [{ id: "debits", severity: "high", title: "הוראות קבע שלא כובדו" }]) });
    }
  }
  for (const r of runs)
    for (let k = 0; k < N / 4 + 1; k++) {
      const mort = r.master.filter((l) => l.group === "mortgage" && !l.is_guarantor).reduce((a, l) => a + Number(l.amount || 0), 0);
      const cash = Math.round((100_000 + rnd() * 900_000) / 1000) * 1000;
      const value = Math.round(((mort + cash) / (0.35 + rnd() * 0.55)) / 10_000) * 10_000;
      const profile = { ...DEFAULT_PROFILE, cashOut: cash, propertyValue: value, age: Math.floor(28 + rnd() * 45), income: Math.round((15_000 + rnd() * 50_000) / 100) * 100 };
      const input = { master: r.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, analysis: r.analysis, profile } as never as Parameters<typeof buildAutoMix>[0];
      const at = `${r.at} #${k} (₪${cash.toLocaleString("en-US")} on ₪${value.toLocaleString("en-US")}, age ${profile.age}, income ₪${profile.income})`;
      let res: ReturnType<typeof buildAutoMix>;
      try {
        res = buildAutoMix(input);
      } catch (e) {
        ok(false, `${at}: threw ${(e as Error).message?.slice(0, 160)}`);
        continue;
      }
      if (!res.ok) continue;
      V.verify(at, input as never, res as never);
      lines += checkLines(at, res, profile as Profile);
      ok(!!res.dueNow && res.dueNow.items.some((x) => x.kind === "cash" && x.balance === cash), `${at}: the request is not in dueNow`);
      for (const p of res.proposals)
        if (p.status === "ok") ok(p.moves.some((m) => m.id === "cash-out" && m.action !== "keep"), `${at} ${p.goal}: an offered line that does not lend the ₪${cash}`);
      const line = res.proposals.find((p) => p.goal === "cashOut");
      ok(!!line, `${at}: no גיוס הסכום line`);
      if (line && line.status === "ok" && res.dueNow) {
        // An offer: it is the household's reference, says where, and keeps the mortgage unless it is a first lien.
        ok(Math.abs(line.metrics.monthly - res.dueNow.reference.monthly) <= 1, `${at}: גיוס הסכום ₪${Math.round(line.metrics.monthly)} vs the reference ₪${Math.round(res.dueNow.reference.monthly)}`);
        ok(line.moves.filter((m) => m.group === "mortgage").every((m) => m.action === "keep") || line.structure === "firstLien", `${at}: גיוס הסכום moves the mortgage on a ${line.structure}`);
        ok(/הדרך הזולה ביותר לגייס את הסכום/.test(line.reasons.join(" ")), `${at}: גיוס הסכום does not say where`);
      } else if (line) {
        // Not offered: it says why, and no other line raises the money either (the request is in every offered line).
        ok(!!line.note && /לא ייתן|מוגבל|גבול|מעל|יחס|גיל/.test(line.note), `${at}: גיוס הסכום ${line.status} without a reason: ${line.note ?? "(none)"}`);
        unavailable.push(`${at}: ${(line.note ?? "").slice(0, 160)}`);
      }
    }
  // A split that wins, held fixed (Astra review 4: the suite never produced one): r01's mortgage alone, ₪900,000 on
  // ₪3.6M at 50 and ₪40,000: the bank to its all-purpose cap, a second lien the rest, money conserved on its rows.
  {
    const s0 = FIXTURE_SETS.find((x) => x.id === "r01")!;
    const h0 = await household(s0.id, s0.files);
    const master = h0.master.filter((l) => l.group === "mortgage");
    const profile = { ...DEFAULT_PROFILE, cashOut: 1_000_000, propertyValue: 4_000_000, age: 50, income: 40_000 };
    const input0 = { master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, analysis: h0.analysis, profile } as never as Parameters<typeof buildAutoMix>[0];
    const res = buildAutoMix(input0);
    const at = "G split r01 mortgage-only ₪1,000,000 on ₪4,000,000";
    if (res.ok) {
      V.verify(at, input0 as never, res as never);
      lines += checkLines(at, res, profile as Profile);
      const line = res.proposals.find((p) => p.goal === "cashOut");
      ok(!!line && line.status === "ok" && !!line.twoLenders, `${at}: no winning split (${line?.status} ${line?.structure})`);
      if (line) {
        const bankPart = line.tranches.filter((t) => !t.lender).reduce((a, t) => a + t.amount, 0);
        const nbPart = line.tranches.filter((t) => t.lender).reduce((a, t) => a + t.amount, 0);
        ok(bankPart > 0 && nbPart > 0, `${at}: parts ₪${bankPart} bank / ₪${nbPart} non-bank`);
        const cashMove = line.moves.find((m) => m.id === "cash-out");
        ok(!!cashMove && Math.abs(cashMove.balance - 1_000_000) <= 1, `${at}: the request moves ₪${cashMove?.balance}`);
        ok(!!res.dueNow && Math.abs(line.metrics.monthly - res.dueNow.reference.monthly) <= 1, `${at}: line ₪${Math.round(line.metrics.monthly)} vs reference ₪${Math.round(res.dueNow?.reference.monthly ?? 0)}`);
      }
    } else ok(false, `${at}: no build`);
  }
  for (const f of V.failures) if (!fails.includes(`F ${f}`)) fails.push(`G ${f}`);
  console.log(`G: ${unavailable.length} requests no lender writes:`);
  for (const u of unavailable) console.log("   " + u);
}

console.log(`${n + V.passed()} checks: prices ${NONBANK_LENDERS.tracks.length} products × 3 grades × 3 tracks, fees, fit on ${asks.length} clients, ${lines} offered lines at named lenders, senior rows.`);
if (fails.length) {
  console.log(`\n${fails.length} FAILED:`);
  for (const f of fails.slice(0, 60)) console.log("  " + f);
  process.exit(1);
}
console.log("the book's figures reach every price, fee, rule and line as the book states them.");
