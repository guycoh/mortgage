// WHO REALLY LENDS TO WHOM (owner, 2026-12-22: "we want to use them to build our acceptance database for each גוף מימון so
// we know where to optimize and route"; "more-fitting / more likely to accept, based on the customer").
//
// The book (lender-book.ts) says what a lender publishes. For most lenders it says nothing about a client with marks on the
// report, and the engine read that silence as "clean clients only". This file holds what happened instead: how often each
// lender approved, among the office's own cases, a client with each mark, and how often it refused one.
//
// The evidence, read only: credit reports, approvals in principle, executed deals, submissions and the operators' notes.
// THIS FILE AND ITS DATA GO TO A PUBLIC PLACE, so they hold scores and not one count (owner, 2026-12-23), and the screen
// says how strong the match is and never how many were taken or refused. Too little known is said as אולי. Past deals are evidence of who a lender takes, never of a good mix.
//
// How it is read:
//   A mark is defined on the credit report exactly as signsOf reads it here, so the evidence and the client are measured by
//   one rule.
//   Per lender and mark, how many clients with it were approved and how many refused. Few answers are pulled to 0.4: a lender
//   nobody with this mark was sent to is a case to ask about, not one that takes it and not one that refuses.
//   Where a lender approved many and hardly one had a mark that is common among the office's clients, the missing ones count
//   as refusals nobody wrote down (six at most): no bank refusal of an insolvent client is on record as often as it happens.
//   A client's score at a lender is the mean over the client's marks. It reads as a chance: on clients the table was not
//   built from, scores of 0.55 and up were approved three times in four, 0.36 to 0.55 a little over half, under 0.36 seldom.
//   Two other readings were tried on the same clients and told approvals from refusals less well: how rare the mark is among
//   those a lender approved, and the hardest mark alone.
// Refusals are written down less often than approvals, so "takes" is better supported than "refuses".

import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import type { Product } from "./lender-book";
import { ACCEPTANCE_DATA } from "./acceptance-data";
import { SAID_MARKS, type SaidMark, type SaidOn } from "./said";

/** A mark on the credit report, as an underwriter reads it. */
export type Sign = "ret" | "arr" | "morta" | "enf" | "enfc" | "ins" | "low" | "res";
export const SIGN_WORDS: Record<Sign, string> = {
  ret: "החזרות ב-3 חודשים ומעלה בשנה האחרונה",
  arr: "פיגור של 60 יום ומעלה בשנה האחרונה",
  morta: "פיגור במשכנתא היום",
  enf: 'תיק פתוח בהוצאה לפועל',
  enfc: 'תיק הוצאה לפועל שנסגר',
  ins: "הליך חדלות פירעון בדוח",
  low: "רישום על אי עמידה בתשלומים",
  res: "חשבון מוגבל",
};

/** Months between a report's date and a month (mm/yyyy): 0 is the report's own month. */
const back = (ref: Date, month: number, year: number) => (ref.getFullYear() - year) * 12 + ref.getMonth() + 1 - month;
const dateOf = (s: string | null | undefined): Date | null => {
  const m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(String(s ?? "").trim());
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
};
const READ = new WeakMap<object, Sign[]>();

/** The marks of this client's report. Empty: none, or no report. */
export function signsOf(a: Analysis | null | undefined): Sign[] {
  if (!a) return [];
  const had = READ.get(a);
  if (had) return had;
  const out: Sign[] = [];
  const dates = (a.clients ?? []).map((c) => dateOf(c.reportDate)).filter((d): d is Date => !!d);
  const ref = dates.length ? new Date(Math.max(...dates.map(Number))) : null;
  const b = a.behaviour;
  if (ref && b) {
    const recent = [...(b.checksReturnedWhen ?? []), ...(b.debitsDishonoredWhen ?? [])].filter((w) => {
      const m = /^(\d{1,2})\/(\d{4})$/.exec(w);
      const k = m ? back(ref, Number(m[1]), Number(m[2])) : -1;
      return k >= 0 && k < 12;
    }).length;
    if (recent >= RETURNS_MIN) out.push("ret");
    let worst = 0;
    for (const y of b.arrears ?? [])
      y.months.forEach((x, i) => {
        const k = back(ref, i + 1, Number(y.year));
        if (x && k >= 0 && k < 12) worst = Math.max(worst, x);
      });
    if (worst >= ARREARS_BUCKET) out.push("arr");
  }
  const overdue = (a.lines ?? []).filter((l) => l.role === "debtor" && l.section !== "inactive" && l.category === "mortgage").reduce((s, l) => s + (Number(l.overdue) || 0), 0);
  if (overdue > 0) out.push("morta");
  if ((a.legal?.executionOpen?.length ?? 0) > 0) out.push("enf");
  else if ((a.legal?.execution?.length ?? 0) > 0) out.push("enfc");
  if ((a.legal?.insolvency?.length ?? 0) > 0) out.push("ins");
  if ((a.legal?.nonPayment?.length ?? 0) > 0) out.push("low");
  if ((a.clients ?? []).some((c) => /מוגבל/.test(c.systemStatus ?? ""))) out.push("res");
  READ.set(a, out);
  return out;
}
/**
 * The report's last twelve months as they are, for a lender that asks for none at all (policies.ts): the marks above start
 * where a file gets heavy, at three months of returned payments and 60 days of arrears. null: no dated credit report.
 */
export type Year = { returns: number; arrears: number; overdue: boolean };
export function yearOf(a: Analysis | null | undefined): Year | null {
  const dates = (a?.clients ?? []).map((c) => dateOf(c.reportDate)).filter((d): d is Date => !!d);
  if (!a?.behaviour || !dates.length) return null;
  const ref = new Date(Math.max(...dates.map(Number)));
  const within = (month: number, year: number) => { const k = back(ref, month, year); return k >= 0 && k < 12; };
  return {
    returns: [...(a.behaviour.checksReturnedWhen ?? []), ...(a.behaviour.debitsDishonoredWhen ?? [])].filter((w) => {
      const m = /^(\d{1,2})\/(\d{4})$/.exec(w);
      return !!m && within(Number(m[1]), Number(m[2]));
    }).length,
    arrears: Math.max(0, ...(a.behaviour.arrears ?? []).flatMap((y) => y.months.map((x, i) => (x && within(i + 1, Number(y.year)) ? x : 0)))),
    overdue: (a.lines ?? []).some((l) => l.role === "debtor" && l.section !== "inactive" && Number(l.overdue) > 0),
  };
}
/**
 * Returned payments are all there is against the client, and too few in the last year for the mark (RETURNS_MIN), or older:
 * the grade is B for their number, and such clients were approved about as often as clean ones. Anything else that lowers
 * the grade (arrears of 90 days, a debt past its term, a stayed restriction) is not this.
 */
export function onlyReturns(a: Analysis | null | undefined): boolean {
  const y = yearOf(a);
  if (!a || !y || signsOf(a).length || y.arrears || y.overdue) return false;
  const flags = a.flags ?? [];
  return flags.some((f) => f.id === "checks" || f.id === "debits") && !flags.some((f) => f.id === "client-status" || (f.id === "arrears-history" && f.severity === "high"));
}
export const RETURNS_MIN = 3;
/** Buckets of 30 days: 2 is 60 to 89. */
export const ARREARS_BUCKET = 2;

export type AcceptLevel = "likely" | "case" | "unlikely";
export type Accept = {
  level: AcceptLevel;
  /** The score the lenders are ranked by, 0 to 1: what was only heard of (said.ts) counts here, and in no level or refusal. */
  p: number;
  /** The client's marks this was read on. */
  signs: Sign[];
  /** Every one of the marks has approvals enough behind it: a lender the book is silent on opens only then. */
  enough: boolean;
  /** One of the marks alone is one this lender refuses, with refusals to show for it. */
  refuses: boolean;
  /** The mark it takes least well. null for a clean client: nothing to explain. */
  why: string | null;
  /** Every mark at this lender, the one it takes least well first, with its own score. `thin`: too little is known to say more than אולי. */
  marks: { sign: Sign; word: string; p: number; thin: boolean }[];
  /** A mark too little is known about: why a lender the book is silent on stays shut. */
  fewWhy?: string;
};
export const LIKELY_MIN = ACCEPTANCE_DATA.levels.likely;
export const CASE_MIN = ACCEPTANCE_DATA.levels.case;
const DATA = ACCEPTANCE_DATA.lenders;
export const ACCEPTANCE_AS_OF = ACCEPTANCE_DATA.asOf;

/** How often a non-bank lender at each level said yes, on clients the table was not built from. */
export const CHANCE: Record<AcceptLevel, number> = ACCEPTANCE_DATA.chance;

/** The row a product is read from: a lender whose reverse mortgage and regular loan are different underwriters has two. */
export const evidenceName = (p: Pick<Product, "lender" | "use">) => (DATA[`${p.lender}/${p.use}`] ? `${p.lender}/${p.use}` : p.lender);

/** Marks heavy enough to put a report in grade C by themselves: money owed and unpaid, an open file, insolvency, a restricted account. */
const HEAVY: Sign[] = ["arr", "morta", "enf", "ins", "res"];
/**
 * Do the marks this table knows explain the grade? A grade C that comes from something else (a remark that enforcement was
 * taken, arrears of under 60 days) is a client the evidence says nothing about.
 */
export const explainsGrade = (signs: Sign[], grade: "A" | "B" | "C" | "D") => (grade === "C" ? signs.some((s) => HEAVY.includes(s)) : signs.length > 0);

/**
 * What the lender itself says of a mark (said.ts), as a score: read only where its answers here are too few to speak, half
 * and half with the few there are. A rule it states settles the mark: it opens the lender ("yes", "case") or shuts it ("no").
 * Something heard once settles nothing: the mark stays אולי, and who is solved and who is refused is as it was.
 */
const SAID_SCORE: Record<SaidMark, number> = { yes: 0.6, case: 0.45, maybe: 0.42, hardly: 0.3, no: 0.1 };
function withSaid(p: Pick<Product, "lender" | "use">, sign: Sign, m: number, f: string, on: SaidOn): { m: number; f: string; strength: number } {
  const x = p.use === "long" && f.includes("t") ? SAID_MARKS[p.lender]?.[sign] : undefined;
  const as = typeof x === "object" ? (x.only(on) ? x.as : undefined) : x;
  if (!as) return { m, f, strength: m };
  if (as === "no") return { m: Math.min(m, SAID_SCORE.no), f: "kr", strength: Math.min(m, SAID_SCORE.no) };
  const score = f.includes("n") ? SAID_SCORE[as] : (m + SAID_SCORE[as]) / 2;
  return as === "yes" || as === "case" ? { m: score, f: "ke", strength: score } : { m, f, strength: score };
}

/** How likely this lender is to take this client, by what it did with others like them. */
export function acceptOf(p: Pick<Product, "lender" | "use" | "kind" | "accepts">, signs: Sign[], on: SaidOn = {}): Accept {
  const row = DATA[evidenceName(p)];
  // A clean client is no evidence for one lender over another: among the office's clean clients whom one lender approved and
  // another refused, no lender stood out. What decides there is the property, the age and the income, and the book has those.
  if (!signs.length) return { level: "likely", p: 1, signs, enough: false, refuses: false, why: null, marks: [] };
  // One that publishes that it takes refused borrowers starts from its word.
  const red = p.accepts === "red";
  const start = red ? ACCEPTANCE_DATA.prior.red : ACCEPTANCE_DATA.prior.other;
  const read = signs.map((sign) => {
    const [m, f, r] = row?.[sign] ?? [start, "tn", start];
    return { sign, ...withSaid(p, sign, red ? r ?? m : m, f, on) };
  });
  const score = read.reduce((t, x) => t + x.m, 0) / read.length;
  const strength = read.reduce((t, x) => t + x.strength, 0) / read.length;
  const worst = read.reduce((a, b) => (b.m < a.m ? b : a), read[0]);
  // "Likely" asks for every mark to be one the lender takes, so a mark more never makes a lender surer; and one refusal is no
  // policy against a lender that publishes that it reviews such clients.
  const known = p.accepts === "green" || read.some((x) => x.m < CASE_MIN && x.f.includes("k"));
  const mean = levelOf(score);
  const level: AcceptLevel = mean === "likely" && worst.m < LIKELY_MIN ? "case" : mean === "unlikely" && !known ? "case" : mean;
  const few = read.filter((x) => !x.f.includes("e"));
  return {
    level,
    p: strength,
    signs,
    enough: !few.length,
    refuses: read.some((x) => x.m < CASE_MIN && x.f.includes("r")),
    why: SIGN_WORDS[worst.sign],
    marks: read
      .slice()
      .sort((x, y) => x.strength - y.strength)
      .map((x) => ({ sign: x.sign, word: SIGN_WORDS[x.sign], p: Math.round(x.strength * 1000) / 1000, thin: x.f.includes("t") })),
    fewWhy: SIGN_WORDS[(few.find((x) => x.f.includes("n")) ?? few[0] ?? worst).sign],
  };
}
const levelOf = (p: number): AcceptLevel => (p >= LIKELY_MIN ? "likely" : p >= CASE_MIN ? "case" : "unlikely");

/** How a bank answered clients with these marks, by the name the evidence files it under. */
export const acceptBank = (name: string, signs: Sign[]): Accept => acceptOf({ lender: name, use: "long", kind: "bank", accepts: "green" }, signs);
