// THE BALLOON DEALS OF A HOUSEHOLD (owner, 2026-12-24): for each lien and each kind of balloon, what every lender's own terms come to
// on this client's debts, and the best of them. Nothing is solved: a balloon is one loan at one price, so each is worked out in
// full and compared. The terms: balloon-book.ts and the lender book.
//
//   the loan     what it repays (the mortgage and the loans in the first lien, the loans alone behind the mortgage), what is due
//                today and stands on no loan (an open file, an overdue account: every one of these lenders closes them from the
//                loan), the money asked for, the fees of leaving the old loans, and its own file fee, all inside it
//   on the home  the debt at the balloon's END, with the interest that was added, and the mortgage ahead of it: that is what a sale
//                or a refinance has to cover, and what the lenders hold to their share
//   what it costs  everything paid until the end, over what was owed and asked for, priced by the board's own priceLoan on the
//                board's own assumptions: the mix that is made of it comes to the same figure there. The payment is the first
//                month's, and the lender's limits are read at today's rates
// The best is the surest lender first, and of two alike the cheaper. A lender whose price nobody stated is named and never the best.

import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { priceLoan, type Econ } from "@/app/aa115test/_102/lib/price";
import { AUTOMIX_SOURCE } from "@/app/aa115test/_102/lib/provenance";
import { BALLOON_TERMS, type BalloonKind, type BalloonTerms } from "./balloon-book";
import { typicalOf } from "./lender-book";
import { NONBANK, NONBANK_LENDERS } from "./tiers";

export type { BalloonKind } from "./balloon-book";
export type BalloonTone = "high" | "mid" | "maybe" | "low" | "no";
/** What the sheet's build hands over of the client (index.ts balloonFactsOf). */
export type BalloonFacts = {
  value: number;
  income: number | null;
  /** What another borrower pays of the mortgage while it stays, ₪ a month. */
  other: number;
  prime: number;
  inflation: number;
  /** The board's assumptions: the forecast, or the rates as they are for life. */
  econ: Econ;
  /** `grant`: a מענק מותנה among it, which nobody repays while its conditions hold. */
  mortgage: { balance: number; grant: number; fee: number; monthly: number; /** Its rows on the board that a balloon in the first lien repays. */ ids: string[] };
  loans: { balance: number; fee: number; monthly: number; count: number; ids: string[] };
  /** Due today and no row of the board: an open file, an overdue account. */
  due: { label: string; balance: number }[];
  /** What is overdue on the mortgage: brought current from a loan behind it. */
  arrears: number;
  /** The debt on the home where the mortgage stays, by the balloon's length in months: what is left of it then, and the interest it cost until then. */
  staying: Record<number, { balance: number; interest: number }>;
  /** Money asked for on top. */
  cash: number;
  /** How each lender takes such a client in each lien (toneKey), and its condition or its reason in a few words. */
  tones: Record<string, { tone: BalloonTone; why: string | null }>;
};
export type BalloonDeal = {
  id: string;
  lender: string;
  lien: "first" | "second";
  kind: BalloonKind;
  months: number;
  /** What is lent, its costs in it. */
  amount: number;
  /** A year, %, the index in it where the loan is linked. null: no price was stated. */
  rate: number | null;
  /** As the board writes it: over prime, fixed, or fixed and linked (its rate then without the index). */
  track: "prime" | "klz" | "kz";
  /** Its interest, ₪ a month (nothing on a full balloon). */
  interest: number | null;
  /** All the household pays a month until the end: with the mortgage, where it stays. */
  monthly: number | null;
  /** Repaid at the end, and that with the mortgage ahead of it as a share of the home. */
  end: number | null;
  endShare: number | null;
  /** The interest and the fees until the end. */
  cost: number | null;
  /** That, and the interest of the mortgage where it stays: what the household pays above its debts until the end, on any lien. */
  total: number | null;
  /** The file fee. Where nobody stated one: the usual. */
  fee: number;
  feeGuess?: true;
  /** Its payments to the income. */
  load: number | null;
  tone: BalloonTone;
  /** The client would pay more than half the income: a lender that never asks takes it, and it is the best only where nothing lighter is. */
  heavy?: true;
  /** Does this lender look at the income? null: nobody said. */
  asks: boolean | null;
  /** The limit holds only without what another borrower pays of the mortgage. */
  leans?: true;
  /** On what terms it takes a client with something open today. */
  says?: string;
  /** Why not. */
  why: string | null;
  exit: string | null;
};
export type BalloonSet = { lien: "first" | "second"; kind: BalloonKind; best: BalloonDeal | null; list: BalloonDeal[] };

export const BALLOON_MONTHS = [12, 24, 36, 60] as const;
const VAT = 0.18;
const PTI = 0.5;
const RANK: Record<BalloonTone, number> = { high: 0, mid: 1, maybe: 2, low: 3, no: 4 };
const nis = (x: number) => `₪${Math.round(x).toLocaleString("en-US")}`;
const pct = (x: number) => `${Math.round(100 * x)}%`;
const over = (x: number, cap: number) => (pct(x) === pct(cap) ? `${(Math.ceil(x * 1000 - 1e-6) / 10).toFixed(1)}%, מעל ${pct(cap)}` : `${pct(x)}, מעל ${pct(cap)}`);
const span = (m: number) => (m === 12 ? "שנה" : m === 24 ? "שנתיים" : m % 12 === 0 ? `${m / 12} שנים` : `${m} חודשים`);

export const toneKey = (lender: string, lien: "first" | "second") => `${lender}|${lien}`;
export const bookOf = (t: BalloonTerms) => (t.key ? NONBANK_LENDERS.bridges.find((p) => p.key === t.key) ?? null : null);

/** The yearly price of the loan, %: over prime or fixed, as a typical client gets it. An index-linked rate carries the index. */
function rateOf(t: BalloonTerms, kind: BalloonKind, f: BalloonFacts, share: number): { rate: number; track: BalloonDeal["track"] } | null {
  const q = bookOf(t)?.quote ?? {};
  const margin = kind === "full" && t.fullPrime !== undefined ? t.fullPrime : t.prime !== undefined ? t.prime : t.fixed !== undefined ? undefined : q.prime ? typicalOf(q.prime, "prime") : undefined;
  if (margin === null) return null;
  const vat = t.vatOnRate ? 1 + VAT : 1;
  if (margin !== undefined) {
    // (A dearer price above a share of the home is on the part above it.)
    const up = t.above && share > t.above.ltv / 100 ? (t.above.prime - margin) * (1 - t.above.ltv / 100 / share) : 0;
    return { rate: (f.prime + margin + up) * vat, track: "prime" };
  }
  if (t.fixed !== undefined) return { rate: t.fixed * vat, track: "klz" };
  if (q.klz) return { rate: typicalOf(q.klz, "klz") * vat, track: "klz" };
  if (q.kz) return { rate: (typicalOf(q.kz, "kz") + f.inflation) * vat, track: "kz" };
  return null;
}

function dealOf(t: BalloonTerms, kind: BalloonKind, months: number, f: BalloonFacts): BalloonDeal | null {
  const longest = t[kind];
  if (!longest) return null;
  const p = bookOf(t);
  const first = t.lien === "first";
  const owed = (first ? f.mortgage.balance : f.arrears) + f.loans.balance + f.due.reduce((a, d) => a + d.balance, 0) + f.cash;
  const need = owed + (first ? f.mortgage.fee : 0) + f.loans.fee;
  const ahead = first ? 0 : f.mortgage.balance;
  // (Nobody stated a fee: the usual one is taken, as the mixes take it. At nothing, the one that said nothing was the cheapest.)
  const told = t.fee ?? p?.fee ?? null;
  const feeGuess = !told || (told.pct == null && told.nis == null) ? { feeGuess: true as const } : {};
  const fee = feeGuess.feeGuess ? { pct: 100 * NONBANK.openingFee, nis: null, src: null } as NonNullable<BalloonTerms["fee"]> : told!;
  const vat = fee.vat ? 1 + VAT : 1;
  const share = ((fee.pct ?? 0) / 100) * (fee.perYear ? Math.max(1, Math.ceil(months / 12)) : 1) * vat;
  const flat = (fee.nis ?? 0) * vat;
  // (Its own fee is lent too: the loan is what it repays, over what the fee takes of it.)
  let amount = (need + flat) / (1 - share);
  if (amount - need < (fee.minNis ?? 0)) amount = need + fee.minNis!;
  const base = { id: `${t.lender}|${t.lien}|${kind}`, lender: t.lender, lien: t.lien, kind, months, amount: Math.round(amount), fee: Math.round(amount - need), exit: t.exit ?? null, track: "prime" as BalloonDeal["track"], asks: t.income, ...feeGuess };
  const none = { rate: null, interest: null, monthly: null, end: null, endShare: null, cost: null, total: null, load: null };
  const no = (why: string): BalloonDeal => ({ ...base, ...none, tone: "no", why });
  const min = t.min ?? p?.minAmount ?? 0;
  const max = t.max ?? p?.maxAmount ?? Infinity;
  const least = t.minValue ?? p?.minValue ?? 0;
  if (f.value < least) return no(`שווי נכס מינימלי ${nis(least)}`);
  if (amount < min) return no(`הלוואה מינימלית ${nis(min)}`);
  if (amount > max) return no(`הלוואה מרבית ${nis(max)}`);
  if (months > longest) return no(`נותן עד ${span(longest)}`);
  if (t.least && months < t.least) return no(`לפחות ${span(t.least)}`);
  // (The interest of a full balloon may carry the debt past the lender's own share of the home, up to a share it names for that; and one
  // that lends less of the home on a full balloon does so from its first day.)
  const ltv = t.ltv ?? p?.ltv ?? 65;
  const cap = kind === "full" ? Math.min(ltv, t.fullLtv ?? Infinity) : ltv;
  const endCap = kind === "full" ? t.fullLtv ?? ltv : ltv;
  const said = f.tones[toneKey(t.lender, t.lien)] ?? { tone: "maybe" as BalloonTone, why: null };
  const start = (ahead + amount) / f.value;
  if (start > cap / 100 + 0.0005) return no(`שיעור מימון ${over(start, cap / 100)}`);
  const price = rateOf(t, kind, f, start);
  if (price === null) return said.tone === "no" ? no(said.why ?? "לא מקבל לקוח כזה") : { ...base, ...none, tone: "maybe", why: null };
  // (To the hundredth, as it is shown and as the board's row holds it: the sheet and the board then come to one figure.)
  const rate = Math.round(price.rate * 100) / 100;
  const { track } = price;
  // (Linked to the index: the interest is on the rate without it, and what is owed grows with it every month, as the board prices
  // such a row.)
  const i = (rate - (track === "kz" ? f.inflation : 0)) / 1200;
  const g = track === "kz" ? 1 + f.inflation / 1200 : 1;
  // (By then the mortgage ahead of it is lower. The lender holds the sum at today's rates to its share.)
  const left = first ? 0 : f.staying[months]?.balance ?? ahead;
  const held = (left + amount * g ** months * (kind === "full" ? (1 + i) ** months : 1)) / f.value;
  if (held > endCap / 100 + 0.0005) return no(`בסוף הבלון שיעור המימון ${over(held, endCap / 100)}`);
  const interest = kind === "full" ? 0 : amount * i;
  const run = priceLoan(rowOf({ amount: base.amount, rate, track, months, kind }, f) as never, f.econ);
  const last = run.schedule[run.schedule.length - 1];
  const end = kind === "full" ? last.payment : last.principal;
  const monthly = interest + (first ? 0 : f.mortgage.monthly);
  const load = f.income ? (monthly - (first ? 0 : f.other)) / f.income : null;
  const most = p?.pti ?? PTI;
  const heavy = load !== null && load > PTI + 0.002 ? { heavy: true as const } : {};
  // (A grant that is repaid is money the client would not have paid: it is a cost.)
  const cost = Math.round(run.totalPaid - (owed - (first ? f.mortgage.grant : 0)));
  const priced = { ...base, ...heavy, track, rate, interest: Math.round(interest), monthly: Math.round(monthly), end: Math.round(end), endShare: (left + end) / f.value, cost, total: cost + Math.round(first ? 0 : f.staying[months]?.interest ?? 0), load };
  if (said.tone === "no") return { ...priced, tone: "no", why: said.why ?? "לא מקבל לקוח כזה" };
  // (A full balloon asks for nothing itself. Behind a mortgage that goes on being paid, that payment is held to the income as any is.)
  if (t.income === true && load !== null && load > most + 0.002) return { ...priced, tone: "no", why: `ההחזר יהיה ${over(load, most).replace(",", " מההכנסה,")}` };
  // (Nobody said whether it looks at the income: past half of it, that is אולי. And where it holds only without what another borrower
  // pays, as on the mixes.)
  const leans = !first && f.other > 0 && !!f.income && monthly / f.income > most + 0.002 ? { leans: true as const } : {};
  const unsure = (t.income === null && load !== null && load > most) || (leans.leans && t.income !== false);
  return { ...priced, ...leans, ...(said.why ? { says: said.why } : {}), tone: unsure && RANK[said.tone] < RANK.maybe ? "maybe" : said.tone, why: null };
}

/** Every balloon this household can have, by lien and kind: the best of each, and all the lenders in order. */
export function balloonsFor(f: BalloonFacts, o: { months: number; liens?: "first" | "second" }): BalloonSet[] {
  const out: BalloonSet[] = [];
  for (const lien of ["first", "second"] as const) {
    if (o.liens && o.liens !== lien) continue;
    // (Behind a mortgage that is there, and with something to lend for.)
    if (lien === "second" && (!(f.mortgage.balance > 0) || !(f.loans.balance + f.cash + f.arrears + f.due.length > 0))) continue;
    for (const kind of ["part", "full"] as const) {
      const list = BALLOON_TERMS.filter((t) => t.lien === lien)
        .map((t) => dealOf(t, kind, o.months, f))
        .filter((d): d is BalloonDeal => !!d)
        .sort((a, b) => RANK[a.tone] - RANK[b.tone] || Number(a.cost === null) - Number(b.cost === null) || (a.cost ?? 0) - (b.cost ?? 0) || a.amount - b.amount);
      // (The fee nobody stated is a guess: of two alike, the one that said its own comes first.)
      if (!list.length) continue;
      out.push({ lien, kind, best: list.find((d) => d.tone !== "no" && d.cost !== null && !d.heavy) ?? list.find((d) => d.tone !== "no" && d.cost !== null) ?? null, list });
    }
  }
  return out;
}

/** The loan itself as the board prices it. */
function rowOf(d: { amount: number; rate: number | null; track: BalloonDeal["track"]; months: number; kind: BalloonKind }, f: Pick<BalloonFacts, "prime" | "inflation">) {
  const rate = Math.round(100 * ((d.rate ?? 0) - (d.track === "kz" ? f.inflation : 0))) / 100;
  return {
    path_id: d.track === "prime" ? 1 : d.track === "klz" ? 2 : 3, amount: d.amount, rate, months: d.months, amortization_schedule_id: d.kind === "part" ? 3 : 4, grace_type_id: 1, grace_months: 0,
    anchor: d.track === "prime" ? f.prime : null, anchor_margin: d.track === "prime" ? Math.round((rate - f.prime) * 100) / 100 : null, anchor_interval: null,
  };
}
/** Money in the deal over the debts the board prices today: what the client asked for, and what was due and paid nothing. */
export const balloonExtra = (f: BalloonFacts, d: Pick<BalloonDeal, "lien">, master: ImportedLoan[]) => {
  const repaid = new Set([...(d.lien === "first" ? f.mortgage.ids : []), ...f.loans.ids]);
  return f.cash + f.due.reduce((a, x) => a + x.balance, 0) + (d.lien === "second" ? f.arrears : 0) + master.filter((l) => repaid.has(String(l.id)) && !(Number(l.months) > 0)).reduce((a, l) => a + (Number(l.amount) || 0), 0);
};

/** The deal as board rows: the balloon, and behind it the mortgage that stays. */
export function balloonRows(master: ImportedLoan[], d: BalloonDeal, f: Pick<BalloonFacts, "prime" | "inflation" | "mortgage" | "loans">, keep: (l: ImportedLoan, id: string) => ImportedLoan): ImportedLoan[] {
  const end = new Date();
  end.setMonth(end.getMonth() + d.months);
  const iso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  // (Whatever the balloon does not repay stays on the board, a debt with no term written too.)
  const repaid = new Set([...(d.lien === "first" ? f.mortgage.ids : []), ...f.loans.ids]);
  const kept = master.filter((l) => l.is_guarantor || ((Number(l.amount) || 0) > 0 && !repaid.has(String(l.id)))).map((l, i) => keep(l, `keep-b${i + 1}`));
  return [
    ...kept,
    {
      ...rowOf(d, f), id: "balloon-1", mix_id: kept[0]?.mix_id ?? "automix",
      group: d.lien === "first" && master.some((l) => l.group === "mortgage" && !l.is_guarantor) ? "mortgage" : "loan",
      purpose: "refi_any", loan_end_date: iso, end_date: iso, source_type: AUTOMIX_SOURCE, source_bank: d.lender,
    } as unknown as ImportedLoan,
  ];
}
