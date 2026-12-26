// WHAT THE CLIENT NEEDS, AND THE BEST MIXES FOR IT (owner, 2026-12-26: "visually nice, but much smaller, much less text, concise,
// customer's hygiene, best mixes, so the user will know in 5-10 seconds to understand what the customer needs"). Which of the sheet's own
// offers they are, and the few words that tell each from the others. Nothing is solved or priced here: every figure is the offer's own.
//
// THE FIRST is the one the sheet opens on. THE NEXT TWO are other answers to the same client, and not the first one again a few shekels
// away: the lowest payment and the least paid in all, where they are not the first one's already, and then the best of the other deals
// (the loans alone, the mortgage alone). They stand in the order the engine weighs a payment against a saving (RELIEF_PRICE_MAX).
//   A payment lower still, at a price, is there where it is worth its price, or for whom the payments are past what a lender allows.
//   An offer its lender hardly gives to such a client comes only where there is no other.
//   A balloon is no answer to a client who has three mixes: it fills an empty place.

import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { owedOnly } from "@/app/aa115test/_102/lib/credit";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { isNonbankLender } from "@/app/aa115test/lib/nonbank";
import type { BalloonDeal } from "./balloon";
import type { Health } from "./health";
import { LOAD_EASY, LOAD_FULL } from "./health";
import { toneOfAccept } from "./match";
import { RELIEF_PRICE_MAX } from "./rules";
import { tabOf, type Tab } from "./tabs";
import type { DebtMove, Proposal } from "./types";

const nis = (x: number) => `₪${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
const pct = (x: number) => `${Math.round(100 * x)}%`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** 40 → 3.3 שנים, as the sheet says a term. */
const span = (months: number) => {
  const m = Math.round(Math.abs(months));
  if (m < 12) return m === 1 ? "חודש" : `${m} חודשים`;
  const y = Math.round((m / 12) * 10) / 10;
  return y === 1 ? "שנה" : y === 2 ? "שנתיים" : `${Number.isInteger(y) ? y : y.toFixed(1)} שנים`;
};

type Sure = "high" | "mid" | "maybe" | "low";
const SURE: Sure[] = ["high", "mid", "maybe", "low"];
/** Whose a mix is, and how sure its yes: of two lenders, the less sure one's. */
export function standing(p: Proposal): { lenders: string[]; tone: Sure | null } {
  const taker = p.who?.list.find((t) => t.mine) ?? null;
  const name = taker?.name ?? p.lender?.name ?? p.bankTo?.name ?? null;
  const first = p.twoLenders && p.bankTo && p.bankTo.name !== name ? p.bankTo.name : null;
  const tones = [taker?.tone, first && p.bankTo?.accept ? toneOfAccept(p.bankTo.accept) : null].filter((x): x is Sure => !!x && x !== "no");
  return { lenders: [first, name].filter((x): x is string => !!x), tone: tones.sort((x, y) => SURE.indexOf(y) - SURE.indexOf(x))[0] ?? null };
}

/** What is paid today, and what an offer pays: a month, in months, and in all. */
export type Pays = { monthly: number; months: number; paid: number };
export type Way = {
  id: string;
  tab: Tab | "balloon";
  p: Proposal | null;
  deal: BalloonDeal | null;
  pays: Pays;
  /** What the client gives up or takes on, a few words each: the two heaviest. */
  weigh: string[];
};
export type WaysAsk = {
  /** The offers that stand (each mix once), and every line of the sheet for its product. */
  offers: Proposal[];
  all: Proposal[];
  /** The one the sheet opens on, and the best of each product. */
  lead: string | null;
  best: Partial<Record<Tab, string>>;
  today: Pays;
  /** All that an offer comes to, its costs in it. */
  wholeOf: (p: Proposal) => number;
  /** Its payments month by month, on the board's forecast. */
  runOf: (p: Proposal) => number[];
  master: ImportedLoan[];
  income: number | null;
  age: number | null;
  /** What another borrower pays of today's mortgage: no payment of the client's. */
  other?: number;
  balloon?: BalloonDeal | null;
  /** Today is read with a loan that clears what is due, or that gives the money asked for: nothing is "as today" then. */
  against?: boolean;
  /** The money asked for comes only with a mix: a difference from today is then no price and no gain. */
  unlike?: boolean;
};

type Cand = { p: Proposal; tab: Tab; pays: Pays; doubt: number };
/** From here a difference is one a client would notice. */
const feltMonthly = (t: Pays) => Math.max(150, 0.03 * t.monthly);
const feltWhole = (t: Pays) => Math.max(5_000, 0.01 * t.paid);

export function choose(o: WaysAsk): Proposal[] {
  const { today } = o;
  const [m, w] = [feltMonthly(today), feltWhole(today)];
  const cs: Cand[] = o.offers.map((p) => ({ p, tab: tabOf(p, o.all), pays: { monthly: p.metrics.monthly, months: p.metrics.months, paid: o.wholeOf(p) }, doubt: { high: 0, mid: 0, maybe: 1, low: 2 }[standing(p).tone ?? "mid"] }));
  if (!cs.length) return [];
  const worth = (c: Cand) => c.pays.monthly + (c.pays.paid - today.paid) / RELIEF_PRICE_MAX;
  const byWorth = (a: Cand, b: Cand) => a.doubt - b.doubt || worth(a) - worth(b);
  const lead = cs.find((c) => c.p.goal === o.lead) ?? [...cs].sort(byWorth)[0];
  const out = [lead];
  const near = (a: Cand, b: Cand) => Math.abs(a.pays.monthly - b.pays.monthly) < m && Math.abs(a.pays.paid - b.pays.paid) < w;
  const add = (c: Cand | undefined) => {
    if (c && out.length < 3 && !out.includes(c) && !out.some((x) => near(c, x))) out.push(c);
  };
  // (What its lender hardly gives is no way out while there are others.)
  const sure = cs.filter((c) => c.doubt < 2 || c.doubt <= lead.doubt);
  const least = (of: (c: Cand) => number) => [...sure].sort((a, b) => of(a) - of(b) || a.doubt - b.doubt)[0];
  const pressed = !!o.income && (today.monthly - (o.other ?? 0)) / o.income > LOAD_FULL;
  const relief = least((c) => c.pays.monthly + (pressed || worth(c) < today.monthly ? 0 : 1e9));
  const saving = least((c) => c.pays.paid);
  const ends = [
    ...(relief.pays.monthly < lead.pays.monthly - m && (pressed || worth(relief) < today.monthly) ? [relief] : []),
    ...(saving.pays.paid < lead.pays.paid - w ? [saving] : []),
  ];
  ends.sort(byWorth).forEach(add);
  const tops = sure.filter((c) => !out.some((x) => x.tab === c.tab) && o.best[c.tab] === c.p.goal).sort(byWorth);
  tops.forEach(add);
  // (Of the same product one more only where it is better than each of those there in something.)
  const adds = (c: Cand) => !out.some((x) => x.pays.monthly <= c.pays.monthly + 1 && x.pays.paid <= c.pays.paid + 1);
  sure.filter((c) => o.best[c.tab] === c.p.goal || adds(c)).sort(byWorth).forEach((c) => adds(c) && add(c));
  cs.filter((c) => !sure.includes(c)).sort(byWorth).forEach(add);
  return out.map((c) => c.p);
}

/* ------------------------------------------------- the few words of each */

/** One name for one lender: the engine says "בנק לאומי" where the board says "לאומי". */
const calledAs = (name: string) => lenderOf(name).name || name;
/** What a month of each year comes to. (Its middle month: a debt that is repaid in one payment is no rise of the payment.) */
const byYear = (run: number[]) => Array.from({ length: Math.ceil(run.length / 12) }, (_, y) => run.slice(12 * y, 12 * y + 12).sort((a, b) => a - b)).map((x) => x[Math.floor(x.length / 2)]);

const VARIABLE = new Set([1, 4, 5, 6, 7]);
const LINKED = new Set([3, 5]);

/** What is said against a mix, the heaviest first. (What it saves or costs in all stands beside it as a figure.) */
function weighOf(p: Proposal, o: WaysAsk): string[] {
  const { today, master } = o;
  const m = feltMonthly(today);
  const pays = { monthly: p.metrics.monthly, months: p.metrics.months, paid: o.wholeOf(p) };
  const out: [number, string][] = [];
  // (The board's own debts: a file that is closed and the money asked for are no loans of the client's.)
  const byId = new Map(master.map((l) => [String(l.id), l]));
  const moved = (g: DebtMove["group"]) => p.moves.filter((x) => x.group === g && x.balance >= 1 && byId.has(String(x.id)));
  const [home, loans] = [moved("mortgage"), moved("loan")];
  const goes = home.some((x) => x.action !== "keep");

  if (!o.unlike) {
    const [more, later] = [pays.monthly - today.monthly, pays.months - today.months];
    if (more > m) out.push([95, `ההחזר עולה ב-${nis(more)}`]);
    else if (more > -m && !o.against) out.push([80, "ההחזר נשאר כמו היום"]);
    if (later >= 12) out.push([pays.paid > today.paid + feltWhole(today) ? 90 : 45, `נמשך ${span(later)} יותר`]);
  }
  const load = o.income ? (pays.monthly - (p.who?.co?.pays ?? 0)) / o.income : null;
  if (load !== null && load > LOAD_FULL + 0.005) out.push([85, `${o.income && (today.monthly - (o.other ?? 0)) / o.income > LOAD_FULL ? "עדיין" : "ההחזרים"} ${pct(load)} מההכנסה`]);

  // whose the mortgage is after it, and who must agree
  const holder = home.map((x) => String(byId.get(String(x.id))?.source_bank ?? "")).find(Boolean);
  const holds = holder ? calledAs(holder) : null;
  const lenders = standing(p).lenders.map(calledAs);
  // (Of two lenders the bank is the mortgage's: the other one's lien is the loans'.)
  const outside = p.structure === "firstLien" && !p.onFreeProperty && !p.twoLenders;
  if (goes && lenders[0] && lenders[0] !== holds) {
    if (outside && !(holder && isNonbankLender(holder))) out.push([75, "המשכנתא יוצאת מהבנק"]);
    else if (outside) out.push([55, "המשכנתא עוברת גוף"]);
    else if (p.refinance === "move") out.push([55, "המשכנתא עוברת לבנק אחר"]);
  }
  const ahead = goes && p.bankTo ? calledAs(p.bankTo.name) : holds;
  if (p.structure === "secondLien" && !p.onFreeProperty && !(ahead && lenders.includes(ahead))) out.push([62, `דרושה הסכמת ${ahead ?? "מי שמחזיק במשכנתא"}`]);

  // the rate, where it is more than the client has today
  const share = (rows: ImportedLoan[], on: Set<number>) => {
    const live = owedOnly(rows).filter((l) => Number(l.amount) > 0);
    return sum(live.filter((l) => on.has(Number(l.path_id))).map((l) => Number(l.amount))) / (sum(live.map((l) => Number(l.amount))) || 1);
  };
  const takes = (on: Set<number>, from: number) => (share(p.rows, on) >= from && share(p.rows, on) > share(master, on) + 0.05 ? share(p.rows, on) : null);
  const [variable, linked] = [takes(VARIABLE, 0.5), takes(LINKED, 1 / 3)];
  const ten = byYear(o.runOf(p))[9];
  if (variable) out.push([70, `${pct(variable)} בריבית משתנה`]);
  if (ten >= 1.08 * pays.monthly) out.push([68, `ההחזר ${nis(ten)} בעוד 10 שנים`]);
  if (linked) out.push([50, `${pct(linked)} צמוד למדד`]);

  if (goes && loans.length && loans.every((x) => x.action === "keep")) out.push([72, loans.length > 1 ? "ההלוואות נשארות" : "ההלוואה נשארת"]);
  if (loans.some((x) => x.action !== "keep")) out.push([40, `ההלוואות בשעבוד הנכס${p.onFreeProperty ? " הנוסף" : ""}`]);
  return out.sort((a, b) => b[0] - a[0]).slice(0, 2).map(([, x]) => x);
}

export function waysOf(o: WaysAsk): Way[] {
  const out = choose(o).map((p): Way => ({ id: p.goal, tab: tabOf(p, o.all), p, deal: null, pays: { monthly: p.metrics.monthly, months: p.metrics.months, paid: o.wholeOf(p) }, weigh: weighOf(p, o) }));
  // (A balloon under which the client pays no less is no relief.)
  const d = o.balloon;
  if (out.length < 3 && d && !d.heavy && d.monthly !== null && d.end !== null && d.monthly < o.today.monthly - feltMonthly(o.today))
    out.push({ id: d.id, tab: "balloon", p: null, deal: d, pays: { monthly: d.monthly, months: d.months, paid: d.total ?? 0 }, weigh: [`למכור או למחזר בעוד ${span(d.months)}`, ...(d.lien === "first" && owedOnly(o.master).some((l) => l.group !== "loan" && Number(l.amount) > 0 && l.source_bank && !isNonbankLender(l.source_bank)) ? ["המשכנתא יוצאת מהבנק"] : [])] });
  return out;
}

/* --------------------------------------------- the client, in two short lines */

export type Client = { needs: string; word: string; mood: "good" | "care" | "bad" | "unknown"; line: string };
/** What the client needs, and how the report reads. `load`: today's payments out of the income. */
export function clientOf(h: Health, o: { load: number | null; today: Pays; ways: Way[]; unlike?: boolean; /** Money the client asks for, and debt that is due now. */ asks?: number; due?: number }): Client {
  const [heavy, high] = [o.load !== null && o.load > LOAD_FULL, o.load !== null && o.load > LOAD_EASY];
  const outside = h.route === "nonbank" || h.route === "nonbankFirst";
  const saves = o.unlike ? 0 : Math.max(0, ...o.ways.filter((w) => w.p).map((w) => o.today.paid - w.pays.paid));
  // (A balloon eases for a while, and then all of it is due.)
  const eases = Math.max(0, ...o.ways.filter((w) => w.p).map((w) => o.today.monthly - w.pays.monthly));
  const needs =
    (o.asks ?? 0) >= 1 ? `צריך ${nis(o.asks!)} נוספים${heavy ? ", והחזר נמוך יותר" : outside ? ", מחוץ לבנק" : ""}`
    : (o.due ?? 0) >= 1 ? `צריך לסגור ${nis(o.due!)} שעומדים לפירעון`
    : heavy ? `צריך החזר נמוך יותר${outside ? ", מחוץ לבנק" : ""}`
    : outside ? "צריך פתרון מחוץ לבנק"
    : high ? "כדאי להוריד את ההחזר"
    : saves >= 0.05 * o.today.paid && saves >= 5_000 ? `אפשר לחסוך עד ${nis(saves)}`
    : eases >= feltMonthly(o.today) ? `אפשר להוריד עד ${nis(eases)} בחודש`
    : "המצב היום קרוב לטוב ביותר";
  const mood = h.level === "unknown" ? "unknown" : h.level === "ok" ? "good" : h.level === "explain" || h.level === "mixed" ? "care" : "bad";
  // (A report with nothing in it is said by what is not there.)
  const clean = h.level === "ok" && h.layers.every((x) => !x.reasons.length);
  // (The payments' weight is said over it: here the word is the report's own.)
  const word = h.level === "ok" ? "תקין" : h.word;
  return { needs, word, mood, line: h.level === "unknown" ? "לא ידוע איך הלקוח משלם" : clean ? `בלי פיגורים, החזרות או תיקים פתוחים${h.notes[0] ? `. ${h.notes[0]}` : ""}` : h.level === "ok" ? "רישומים קלים או ישנים בלבד" : h.line };
}
