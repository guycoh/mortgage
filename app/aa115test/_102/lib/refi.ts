// WHAT WENT INTO WHAT: which of today's debts each מחזור group of a proposal repays.
//
// The optimizer says it when the mix is made (repaysOf, kept on the mix): the debts its new money repaid, and for which purpose that
// money was lent. Money lent for one purpose is one sum, so a group's lines belong to all of its new rows together and never to one of
// them. A mix without that record is read off its rows by the engine's usual rule, and only where the sums bear it out: what cannot be
// told is not said.

import { isNonbankLender } from "@/app/aa115test/lib/nonbank";
import type { ImportedLoan } from "./credit";
import { AUTOMIX_SOURCE, provenanceOf, type Provenance, type Repays } from "./provenance";

export type RefiPurpose = "refi_housing" | "refi_renovation" | "refi_any";
export type RefiPool = {
  id: string;
  purpose: RefiPurpose;
  /** Today's debts the group repays, in the master's order. */
  lines: ImportedLoan[];
  /** The new rows that stand in their place. */
  rows: ImportedLoan[];
  /** Of the new money: what the client gets, and what is due today and stands in no line of the group (arrears, an open file). */
  cash: number;
  closes: number;
  /** The rows and the debts stand as the mix was made, and the group's sums are its own: what is over the debts is the deal's costs. */
  whole: boolean;
};

const amt = (l: ImportedLoan) => Math.max(0, Number(l.amount) || 0);
const total = (ls: ImportedLoan[]) => ls.reduce((s, l) => s + amt(l), 0);

/**
 * A new row as the board files it: money lent on the home is a משכנתא, whatever it repaid (owner, 2026-12-26: מחזור כל מטרה stands with
 * the mortgages). The engine names such a row after the debts it repays, and goes by that name in its own rules, so it is said here,
 * where a mix comes to the board.
 */
export const onTheHome = (l: ImportedLoan): ImportedLoan => (l.source_type === AUTOMIX_SOURCE && l.group === "loan" ? { ...l, group: "mortgage", repaid_loans: true } : l);

/** The record of a mix as it is made. `moved` is the engine's list; what is in it and on no row of the board is in `more`. */
export function repaysOf(rows: ImportedLoan[], master: ImportedLoan[], moved: { id: string; to: "housing" | "allPurpose" }[], more: { cash: number; closes: number }): Repays {
  const debts = moved.flatMap((m) => {
    const l = master.find((x) => String(x.id) === m.id);
    return l ? [{ id: l.id, to: m.to, balance: amt(l) }] : [];
  });
  return { debts, cash: Math.round(more.cash), closes: Math.round(more.closes), lent: lentOf(rows) };
}
/** The new money by purpose. */
function lentOf(rows: ImportedLoan[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of rows) if (!l.is_guarantor && String(l.purpose) in ELSE) out[String(l.purpose)] = (out[String(l.purpose)] ?? 0) + amt(l);
  return out;
}
/** A mix's rows as it is made, each carried debt with the master row it is. (Never one the mix repaid: of two debts alike to the shekel
 *  one may have stayed.) */
export function tied(rows: ImportedLoan[], master: ImportedLoan[], repays: Repays): ImportedLoan[] {
  const paid = new Set(repays.debts.map((d) => d.id));
  const of = provenanceOf(rows, master.filter((l) => !paid.has(l.id)))?.of;
  return rows.map((r) => {
    const p = of?.get(r.id);
    return p && p.kind !== "new" ? { ...r, kept_from: p.from.id } : r;
  });
}

const isRenovation = (l: ImportedLoan) => l.purpose === "renovation" || l.purpose === "refi_renovation";
/** Money for any purpose, as the engine files a debt (tiers.ts isAllPurpose): a home loan of a non-bank lender is that too, and a debt
 *  past its term, which is only ever repaid as one that is due. */
const ANY = new Set(["any", "refi_any", "business"]);
const isAny = (l: ImportedLoan) => l.group === "loan" || ANY.has(String(l.purpose ?? "")) || isNonbankLender(l.source_bank) || !(Number(l.months) > 0);
/** Where a debt went when the mix lends nothing for its own purpose: a balloon repays everything as one loan for any purpose, and a
 *  crumb of renovation money stays with the home's. Only where the money there is enough for it too: once the advisor has taken a new
 *  row off the mix, the debts it repaid went nowhere, and no other row says they did. */
const ELSE: Record<RefiPurpose, RefiPurpose[]> = {
  refi_housing: ["refi_housing", "refi_renovation", "refi_any"],
  refi_renovation: ["refi_renovation", "refi_housing", "refi_any"],
  refi_any: ["refi_any", "refi_housing", "refi_renovation"],
};

/** Each new מחזור row's group, by the row's id. A mix the advisor cut by hand has none (provenanceOf is null there). */
export function refiPools(rows: ImportedLoan[], prov: Provenance | null, repays?: Repays | null): Map<string, RefiPool> {
  const of = new Map<string, RefiPool>();
  if (!prov) return of;
  const pools = new Map<RefiPurpose, RefiPool>();
  for (const l of rows) {
    if (l.is_guarantor || prov.of.get(l.id)?.kind !== "new") continue;
    const p = l.purpose as RefiPurpose;
    if (!(p in ELSE)) continue;
    const pool = pools.get(p) ?? { id: p, purpose: p, lines: [], rows: [], cash: 0, closes: 0, whole: false };
    pool.rows.push(l);
    pools.set(p, pool);
  }
  if (!pools.size) return of;

  const said = new Map((repays?.debts ?? []).map((d) => [d.id, d]));
  const purposeOf = (l: ImportedLoan): RefiPurpose => {
    const to = said.get(l.id)?.to ?? (isAny(l) ? "allPurpose" : "housing");
    return to === "allPurpose" ? "refi_any" : isRenovation(l) ? "refi_renovation" : "refi_housing";
  };
  const lost = new Map<RefiPurpose, ImportedLoan[]>();
  for (const l of prov.closed) {
    const p = purposeOf(l);
    if (pools.has(p)) pools.get(p)!.lines.push(l);
    else lost.set(p, [...(lost.get(p) ?? []), l]);
  }
  for (const [p, lines] of Array.from(lost)) {
    const to = ELSE[p].map((x) => pools.get(x)).find((x) => x && total(x.rows) >= total(x.lines) + total(lines) - 1);
    to?.lines.push(...lines);
  }

  const now = lentOf(rows);
  /** Every debt repaid from this money is still on the master. */
  const all = (to: "housing" | "allPurpose") => !!repays && repays.debts.filter((d) => d.to === to).length === prov.closed.filter((l) => said.get(l.id)?.to === to).length;
  // (Housing money is parted into home and renovation by rounded shares, so there what is over the debts is not only that part's costs.)
  const parted = pools.has("refi_housing") && pools.has("refi_renovation");
  for (const pool of Array.from(pools.values())) {
    // Without the record, new money that does not cover the debts says that one of them was not repaid by it, and not which.
    if (!repays && total(pool.rows) < total(pool.lines) - 1) pool.lines = [];
    if (repays) {
      if (pool.purpose === "refi_any") {
        // (Taken off the new money by hand, the client's own share goes first: raisedNow, lib/balloon-mix.)
        const fell = Math.max(0, (repays.lent.refi_any ?? 0) - (now.refi_any ?? 0));
        pool.cash = Math.max(0, repays.cash - fell);
        pool.closes = Math.max(0, repays.closes - Math.max(0, fell - repays.cash));
      }
      pool.whole =
        !(parted && pool.purpose !== "refi_any") &&
        Math.abs((repays.lent[pool.purpose] ?? 0) - (now[pool.purpose] ?? 0)) < 1 &&
        pool.lines.every((l) => Math.abs((said.get(l.id)?.balance ?? NaN) - amt(l)) < 1) &&
        all(pool.purpose === "refi_any" ? "allPurpose" : "housing");
    }
    for (const part of partsOf(pool)) for (const l of part.rows) of.set(l.id, part);
  }
  return of;
}

/**
 * Money for any purpose may be two deals: the bank's, for the mortgages of any purpose, and another lender's beside it, for the loans.
 * They are told apart where the new money for each covers the old mortgages and the old loans; where one of them could not
 * have repaid its own kind, where a loan is small enough for the bank to have taken it with the mortgage and the other lender's costs
 * to hide it, or where there is money of the client's in one of the two, they are said together.
 */
function partsOf(pool: RefiPool): RefiPool[] {
  const loans = (l: ImportedLoan) => l.group === "loan" || !!l.repaid_loans;
  const cut = (ls: ImportedLoan[]) => [ls.filter((l) => !loans(l)), ls.filter(loans)] as const;
  const [rm, rl] = cut(pool.rows);
  const [lm, ll] = cut(pool.lines);
  if (pool.cash + pool.closes >= 1 || !rm.length || !rl.length || !lm.length || !ll.length || total(rm) < total(lm) - 1 || total(rl) < total(ll) - 1 || Math.min(...ll.map(amt)) <= 0.1 * total(rl)) return [pool];
  return [
    { ...pool, id: `${pool.id}-mortgage`, lines: lm, rows: rm },
    { ...pool, id: `${pool.id}-loan`, lines: ll, rows: rl },
  ];
}

/**
 * Today's debts as the mix as it now stands leaves them: `closed`, repaid by its new money, and `out`, which it neither has nor repaid (a
 * row the advisor took off it, a debt put on the master since, one whose new money is gone from the mix). The table and the band both say
 * it, so it is settled here. New money that no longer covers the debts it repaid lost some of them: those that no group stands for, unless
 * there are new rows outside the groups that may (the advisor cut that money again, in rows of his own).
 */
export function leftOf(rows: ImportedLoan[], prov: Provenance | null, repays?: Repays | null, pools = refiPools(rows, prov, repays)): { closed: ImportedLoan[]; out: ImportedLoan[] } {
  const closed = prov?.closed ?? [];
  const out = prov?.out ?? [];
  const fresh = rows.filter((l) => !l.is_guarantor && prov?.of.get(l.id)?.kind === "new");
  if (!repays || total(fresh) >= total(closed) - 1) return { closed, out };
  const held = new Set(Array.from(pools.values()).flatMap((p) => p.lines.map((l) => l.id)));
  const lost = closed.filter((l) => !held.has(l.id));
  if (total(fresh.filter((l) => !pools.has(l.id))) >= total(lost) / 2) return { closed, out };
  return { closed: closed.filter((l) => held.has(l.id)), out: [...out, ...lost] };
}

/** "14 מסלולים", "הלוואה אחת": what the lines are, counted. */
export function countOf(lines: ImportedLoan[]): string {
  const n = lines.length;
  const loans = lines.filter((l) => l.group === "loan").length;
  if (!loans) return n === 1 ? "מסלול אחד" : `${n} מסלולים`;
  if (loans === n) return n === 1 ? "הלוואה אחת" : `${n} הלוואות`;
  return `${n} חובות`;
}
/** The same after "from", as a plate says it under its name: "מ-14 מסלולים", "מהלוואה אחת". */
export const fromOf = (lines: ImportedLoan[]) => (lines.length === 1 ? `מ${countOf(lines)}` : `מ-${countOf(lines)}`);

/** The words about the lines, by how many they are and what they are. */
export function wordsOf(lines: ImportedLoan[]) {
  const one = lines.length === 1;
  const loans = lines.every((l) => l.group === "loan");
  return {
    moved: one ? (loans ? "שממוחזרת" : "שממוחזר") : loans ? "שממוחזרות" : "שממוחזרים",
    repaid: one ? (loans ? "נפרעת" : "נפרע") : loans ? "נפרעות" : "נפרעים",
    instead: one ? (loans ? "במקומה" : "במקומו") : loans ? "במקומן" : "במקומם",
    balance: one ? "יתרה" : "יתרות",
  };
}
const INTO: Record<RefiPurpose, string> = { refi_housing: "לדיור", refi_renovation: "לשיפוץ", refi_any: "לכל מטרה" };
/** The group in one line: "14 מסלולים שממוחזרים לדיור". */
export const sayPool = (pool: RefiPool) => `${countOf(pool.lines)} ${wordsOf(pool.lines).moved} ${INTO[pool.purpose]}`;

/** What the new money is over the debts it repaid, and what it is for, as far as it is known. null: nothing over. */
export function sayOver(pool: RefiPool): string | null {
  const w = wordsOf(pool.lines);
  const n = (v: number) => Math.round(v).toLocaleString("he-IL");
  const over = Math.round(total(pool.rows)) - Math.round(total(pool.lines));
  if (over <= -1) return `${n(-over)} מתחת ל${w.balance}`;
  if (over < 1) return null;
  const cash = Math.min(pool.cash, over);
  const closes = Math.min(pool.closes, over - cash);
  const rest = over - cash - closes;
  const parts = [cash >= 1 && `${n(cash)} ללקוח`, closes >= 1 && `${n(closes)} לסכומים שעומדים לפירעון היום`, rest >= 1 && (pool.whole ? `${n(rest)} עלויות` : `${n(rest)} מעל ה${w.balance}`)].filter((x): x is string => !!x);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} ו-${parts[parts.length - 1]}` : parts[0];
  return parts.length === 1 && !pool.whole && rest >= 1 ? list : `כולל ${list}`;
}

