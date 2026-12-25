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
//   A mark is defined on the credit report exactly as record.ts reads it, so the evidence and the client are measured by
//   one rule, and the client's report is read as it stood on the day of the answer.
//   A lender's own mortgage customers are left out: a bank that reschedules its own late loan has not taken a late client.
//   Arrears on a mortgage are a mark of their own (2026-12-23): under one mark with a late overdraft or card, a bank that
//   took clients of the second kind was said to suit those of the first, whom banks hardly ever took.
//   Per lender and mark, how many clients with it were approved and how many refused. Few answers are pulled to 0.4: a lender
//   nobody with this mark was sent to is a case to ask about, not one that takes it and not one that refuses.
//   Where a lender approved many and hardly one had a mark that is common among the office's clients, the missing ones count
//   as refusals nobody wrote down (six at most): no bank refusal of an insolvent client is on record as often as it happens.
//   A client's score at a lender is the mean over the client's marks. It reads as a chance: on clients the table was not
//   built from, scores of 0.55 and up were approved three times in four, 0.36 to 0.55 a little over half, under 0.36 seldom.
//   Two other readings were tried on the same clients and told approvals from refusals less well: how rare the mark is among
//   those a lender approved, and the hardest mark alone.
// Refusals are written down less often than approvals, so "takes" is better supported than "refuses".
// What it does not know: which of two lenders that both take such clients will take this one. On clients the table was not
// built from, its order found the lender that said yes no more often than going by who approves most (2026-12-24). The level
// (takes, sometimes, hardly) is what the evidence supports.

import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import type { Product } from "./lender-book";
import { ACCEPTANCE_DATA } from "./acceptance-data";
import { depthOf, recordOf, type Depth, type Late, type Sign, type Year } from "./record";
import { SAID_MARKS, type SaidMark, type SaidOn } from "./said";
import { isPast, togetherOf, toleranceOf, type Tolerance } from "./tolerance";

/** Each mark in the few words a lender's row has room for. What stands behind it, with its months and sums, is health.ts. */
export const SIGN_WORDS: Record<Sign, string> = {
  ret: "החזרות תשלומים בשנה האחרונה",
  arr: "פיגור בהלוואה או בכרטיס",
  arrm: "פיגור במשכנתא בשנה האחרונה",
  morta: "פיגור במשכנתא היום",
  enf: "תיק פתוח בהוצאה לפועל",
  enfc: "תיק הוצאה לפועל שנסגר",
  ins: "הליך חדלות פירעון",
  low: "הליך משפטי או רישום על חוב שלא שולם",
  res: "חשבון מוגבל",
  resx: "הגבלה על חשבון שהסתיימה",
};
/** The marks, the last year and the arrears of this client's report (record.ts, where they are read). */
export const signsOf = (a: Analysis | null | undefined): Sign[] => recordOf(a).signs;
export const yearOf = (a: Analysis | null | undefined): Year | null => recordOf(a).year;
/** How much of each mark, and how long ago. */
export const sizeOfMarks = (a: Analysis | null | undefined): Depth => depthOf(recordOf(a));
export const lateOf = (a: Analysis | null | undefined): Late => recordOf(a).late;
export { ARREARS_BUCKET, RETURNS_MIN, type Late, type Sign, type Year } from "./record";

export type AcceptLevel = "likely" | "case" | "unlikely";
export type Accept = {
  level: AcceptLevel;
  /** The score the lenders are ranked by, 0 to 1: what was only heard of (said.ts) counts here, and in no level or refusal. */
  p: number;
  /**
   * What a mix sent there risks: 0 it takes such clients, 1 some of them, 2 hardly any. By the level, and by what its own
   * people say where the answers are too few for one: a lender heard to take hardly any is shown as אולי, and a mix does
   * not go there for a better price (2026-12-24: הראל led for clients with open files while the list put it last).
   */
  doubt: 0 | 1 | 2;
  /** The client's marks this was read on. */
  signs: Sign[];
  /** Every one of the marks has approvals enough behind it: a lender the book is silent on opens only then. */
  enough: boolean;
  /** One of the marks alone is one this lender refuses, with refusals to show for it. */
  refuses: boolean;
  /** A bank known to refuse one of them: said as low, however little is known of the others. */
  shut?: true;
  /** The mark it takes least well. null for a clean client: nothing to explain. */
  why: string | null;
  /** Every mark at this lender, the one it takes least well first, with its own score. `thin`: too little is known to say more than אולי. */
  marks: { sign: Sign; word: string; p: number; thin: boolean; /** The lender's own limit on it (tolerance.ts), and whether this client is past it. */ limit?: string; past?: true }[];
  /** The rule by which it does not take this client, in its own terms: said before any reading of the answers. */
  rule?: string;
  /** Past its limit on one of them, where no rule shuts it. */
  over?: string;
  /** No mark of the year, and still behind the client's back: a mortgage badly late before it (index.ts bankTakes). */
  was?: string;
  /** The refusal over it, as a sentence of its own. */
  overWhy?: string;
  /** That limit is one it holds to, and was not heard once. */
  held?: true;
  /** A mark too little is known about: why a lender the book is silent on stays shut. */
  fewWhy?: string;
  /** Read as the client's own bank (ownBank). */
  own?: true;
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
const HEAVY: Sign[] = ["arr", "arrm", "morta", "enf", "ins", "res"];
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

/**
 * What the lender says of a mark at THIS size and age (tolerance.ts), beside what its answers say of the mark at any: eleven
 * returned payments are not three.
 *   A rule settles it, and past a limit its own people hold to, the mark is one it hardly takes.
 *   A condition it holds to ("a month or two of arrears") keeps the mark a case: taken by some, never surely.
 *   The rest is read where its answers are few: they are then half and half. Where they are many they speak, and what was
 *   heard moves only the strength, a quarter of the way: clients past a limit heard once were taken there again and again.
 */
const LIMIT_SCORE = { hardly: 0.3, case: 0.45, yes: 0.6 } as const;
function withLimit(x: { m: number; f: string; strength: number }, l: Tolerance | null): { m: number; f: string; strength: number } {
  if (!l) return x;
  const thin = x.f.includes("t") || x.f.includes("n") || !!l.apart;
  if (l.as === "no") return { m: Math.min(x.m, 0.1), f: "kr", strength: Math.min(x.strength, 0.1) };
  const at = LIMIT_SCORE[l.as];
  if (l.as === "hardly" && l.firm) return { m: Math.min(x.m, at), f: "k", strength: Math.min(x.strength, at) };
  if (l.caps) return { ...x, m: Math.min(LIKELY_MIN - 0.01, x.m), strength: Math.min(LIKELY_MIN - 0.01, x.strength) };
  if (l.as === "case" && l.firm && l.lifts) return x.m >= at ? { ...x, f: thin ? "ke" : x.f.includes("e") ? x.f : `${x.f}e` } : { m: at, f: "ke", strength: Math.max(x.strength, at) };
  if (l.as === "case" && l.firm) return { m: Math.min(LIKELY_MIN - 0.01, Math.max(x.m, at)), f: thin ? "ke" : x.f, strength: Math.min(LIKELY_MIN - 0.01, Math.max(x.strength, at)) };
  // Toward the limit and never past it: what lifts never lowers, what lowers never lifts.
  const toward = (v: number, w: number) => (l.as === "yes" || l.lifts ? Math.max(v, v + (at - v) * w) : Math.min(v, v + (at - v) * w));
  // (Past a limit it is a case and no more, and shuts nobody. And the strength stays in the band of the level: with one mark
  // alone a client cannot read two answers in one row.)
  if (!thin) {
    const m = l.as === "hardly" ? Math.min(x.m, LIKELY_MIN - 0.01) : x.m;
    const s = toward(x.strength, 0.25);
    return { ...x, m, strength: m >= LIKELY_MIN ? Math.max(LIKELY_MIN, s) : m >= CASE_MIN ? Math.min(LIKELY_MIN - 0.001, Math.max(CASE_MIN, s)) : Math.min(CASE_MIN - 0.001, s) };
  }
  if (l.as === "yes" && l.firm) return { m: Math.max(x.m, at), f: "ke", strength: Math.max(x.strength, at) };
  // (What is said of every lender alike lifts one that is known to take less, and is no news of one known to take as much.)
  if (l.apart && l.lifts && x.m >= at && !x.f.includes("t") && !x.f.includes("n")) return x;
  return { m: toward(x.m, 0.5), f: l.apart ? "t" : x.f, strength: toward(x.strength, 0.5) };
}

/**
 * What is over is never worse than the same thing still open: a closed file and an open one, a restriction that ended and one in
 * force, a mortgage that was late and one that is. The answers are few, and at many lenders they came out the other way round.
 * (On clients the table was not built from, holding to this order tells yes from no better. 2026-12-24.)
 */
const STILL_OPEN: Partial<Record<Sign, Sign>> = { enfc: "enf", resx: "res", arrm: "morta" };
const IS_OVER: Partial<Record<Sign, Sign>> = { enf: "enfc", res: "resx", morta: "arrm" };
type Cell = readonly [number, string];
function readCell(cell: (s: Sign) => Cell | undefined, sign: Sign, none: Cell): Cell {
  const own = cell(sign);
  // (Never answered with it open: no better than what it said of the same thing when over.)
  const open = (s: Sign): Cell => { const [x, over] = [cell(s) ?? none, cell(IS_OVER[s]!)]; return x[1].includes("n") && over && over[0] < x[0] ? over : x; };
  if (IS_OVER[sign]) return open(sign);
  if (!STILL_OPEN[sign]) return own ?? none;
  const still = open(STILL_OPEN[sign]!);
  return !own || still[0] > own[0] ? still : own;
}

/** How likely this lender is to take this client, by what it did with others like them. */
export function acceptOf(p: Pick<Product, "lender" | "use" | "kind" | "accepts">, signs: Sign[], on: SaidOn = {}): Accept {
  const row = DATA[evidenceName(p)];
  // A clean client is no evidence for one lender over another: among the office's clean clients whom one lender approved and
  // another refused, no lender stood out. What decides there is the property, the age and the income, and the book has those.
  if (!signs.length) return { level: "likely", p: 1, doubt: 0, signs, enough: false, refuses: false, why: null, marks: [] };
  // One that publishes that it takes refused borrowers starts from its word.
  const red = p.accepts === "red";
  const start = red ? ACCEPTANCE_DATA.prior.red : ACCEPTANCE_DATA.prior.other;
  const read = signs.map((sign) => {
    const [m, f] = readCell((s) => row?.[s] ?? (p.kind === "bank" ? ACCEPTANCE_DATA.bank[s] : undefined), sign, [start, "tn"]);
    const limit = p.use === "long" ? toleranceOf(p.lender, p.kind, sign, on.depth, on) : null;
    return { sign, limit, ...withLimit(withSaid(p, sign, m, f, on), limit) };
  });
  const all = p.use === "long" ? togetherOf(p.lender, p.kind, on.depth) : null;
  const worst = read.reduce((a, b) => (b.m < a.m ? b : a), read[0]);
  const least = Math.min(...read.map((x) => x.strength));
  // (Never far over the mark it takes worst: by the mean alone, a client with an open file and three lighter problems beside
  // it stood better at a bank than one with the file alone. On clients the table was not built from it tells yes from no as
  // well as the mean. 2026-12-24.)
  const one = withLimit({ m: Math.min(read.reduce((t, x) => t + x.m, 0) / read.length, worst.m + OVER_WORST), f: "t", strength: Math.min(read.reduce((t, x) => t + x.strength, 0) / read.length, least + OVER_WORST) }, all);
  const [score, strength] = [one.m, one.strength];
  // A bank is said as low and never as refusing: what it writes in a form it sometimes looks past, and the advisor may know why.
  const no = [...read.map((x) => x.limit), all].find((x) => x?.as === "no");
  const past = [...read.map((x) => x.limit), all].filter((x): x is Tolerance => !!x && isPast(x));
  const over = past.find((x) => x.firm) ?? past[0];
  // "Likely" asks for every mark to be one the lender takes, so a mark more never makes a lender surer; and one refusal is no
  // policy against a lender that publishes that it reviews such clients.
  const known = !!all || p.accepts === "green" || read.some((x) => x.m < CASE_MIN && x.f.includes("k"));
  const mean = levelOf(score);
  // A bank that is known to refuse one of them refuses the client, whatever else is in the report. A lender outside the banks
  // weighs them together: there the same rule was wrong as often as right.
  const shut = p.kind === "bank" && (read.some((x) => x.m < CASE_MIN && x.f.includes("k") && !x.f.includes("n")) || !!no || (!!all && all.firm));
  // (Nor is it said higher than on its worst mark alone, known or not: one problem more is no help.)
  const level: AcceptLevel = shut || (p.kind === "bank" && worst.m < CASE_MIN) ? "unlikely" : mean === "likely" && worst.m < LIKELY_MIN ? "case" : mean === "unlikely" && !known ? "case" : mean;
  const few = read.filter((x) => !x.f.includes("e"));
  return {
    level,
    p: strength,
    // (A bank by its worst mark alone: by the mean, a client with a claim in court had a mix recommended at a bank once payments
    // came back as well, and none without them. A lender outside the banks weighs them together.)
    // (What the sheet calls אולי is not chosen as sure: a mark with few answers behind it took a deal from the bank at a dearer price.)
    doubt: Math.max(doubtBy(level, p.kind === "bank" ? Math.min(least, strength) : strength), !shut && read.some((x) => x.f.includes("t")) ? 1 : 0) as 0 | 1 | 2,
    signs,
    enough: !few.length,
    refuses: read.some((x) => x.m < CASE_MIN && x.f.includes("r")),
    ...(shut ? { shut: true as const } : {}),
    ...(no && p.kind !== "bank" ? { rule: no.say } : {}),
    ...(no || over ? { over: (no ?? over)!.say, ...((no ?? over)!.no ? { overWhy: (no ?? over)!.no! } : {}), ...((no ?? over)!.firm ? { held: true as const } : {}) } : {}),
    why: SIGN_WORDS[worst.sign],
    marks: read
      .slice()
      .sort((x, y) => x.strength - y.strength)
      .map((x) => ({ sign: x.sign, word: SIGN_WORDS[x.sign], p: Math.round(x.strength * 1000) / 1000, thin: x.f.includes("t") && !(shut && x.m < CASE_MIN && x.f.includes("k")), ...(x.limit ? { limit: x.limit.say, ...(isPast(x.limit) ? { past: true as const } : {}) } : {}) })),
    fewWhy: SIGN_WORDS[(few.find((x) => x.f.includes("n")) ?? few[0] ?? worst).sign],
  };
}
/** How far the mean of a client's marks may stand over the worst of them. */
const OVER_WORST = 0.1;
const doubtBy = (level: AcceptLevel, p: number): 0 | 1 | 2 => (level === "likely" ? 0 : level === "unlikely" || p < CASE_MIN ? 2 : 1);
/**
 * A client's own bank: one step surer. It knows them, and took its own customers with marks more often than other banks took
 * them. Not where the mark is on the mortgage it holds (that bank is the one that was not paid), nor with something open
 * today, money overdue, or late in the year at this very bank (`owes`), a file, a proceeding, a restriction, nor where the bank
 * refuses such clients or they are past a limit of its own (`over`). And it is one step: what is weak or little known becomes a
 * case and keeps its אולי.
 */
const NOT_EASED: Sign[] = ["arrm", "morta", "enf", "ins", "res", "resx"];
export function ownBank(a: Accept, owes = false): Accept {
  if (owes || !a.signs.length || a.level === "likely" || a.refuses || a.over || a.signs.some((s) => NOT_EASED.includes(s))) return a;
  const known = a.p >= CASE_MIN && !a.marks.some((m) => m.thin);
  const level: AcceptLevel = a.level === "case" && known ? "likely" : "case";
  const p = Math.max(a.p, level === "likely" ? LIKELY_MIN : CASE_MIN);
  // (One problem alone: what the bank says of it and what it says of the client are one answer.)
  const marks = a.marks.length === 1 ? a.marks.map((m) => ({ ...m, p: Math.max(m.p, p) })) : a.marks;
  return { ...a, level, p, marks, doubt: doubtBy(level, p), ...(known ? { own: true as const } : {}) };
}
const levelOf = (p: number): AcceptLevel => (p >= LIKELY_MIN ? "likely" : p >= CASE_MIN ? "case" : "unlikely");

/** How a bank answered clients with these marks, by the name the evidence files it under. */
export const acceptBank = (name: string, signs: Sign[], depth?: Depth): Accept => acceptOf({ lender: name, use: "long", kind: "bank", accepts: "green" }, signs, { depth });
