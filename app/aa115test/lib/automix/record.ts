// THE CLIENT'S RECORD, READ ONCE (owner, 2026-12-24). The grade, the marks the lenders are matched by, the price, the health
// level and every sentence about the client used to read the report each by its own windows and thresholds, and disagreed:
// a client late 30 months ago was priced above one late last month, one enforcement file was counted as two problems, and a
// restricted account printed in the report was read by nobody. Here the report becomes one list of dated facts. Everything
// else reads the list: acceptance.ts (the marks), tiers.ts (the grade, bank or non-bank), health.ts (the level and its reasons).
//
// How a fact is read:
//   now    something is open today: money overdue, a loan past its end and unpaid, an open enforcement file, a restricted
//          account, a proceeding. It is what a bank stops at first.
//   year   it happened, or a file was closed, in the twelve months before the report, and is over. (A report prints no figure
//          for its own month: the year is the twelve before it.)
//   past   it is older than that. `note`: said, and counted against nobody: older, or too little of it to be a mark.
//   Each report is read against its own date. In a couple, a newer report of one does not wipe out the other's year.
//   One event is one fact. The report prints an enforcement file, a proceeding and a restriction again as a "non-payment
//   record"; such a record is that event, and is a fact of its own only when nothing else in the report says it.

import type { Analysis, DebtLine } from "@/app/aa115test/_102/lib/analysis";
import { isNonbankLender } from "../nonbank";
import { insolvencyOf } from "./condition";

/** A mark on the credit report, as an underwriter reads it (acceptance.ts holds how each lender answered it). */
export type Sign = "ret" | "arr" | "arrm" | "morta" | "enf" | "enfc" | "ins" | "low" | "res" | "resx";
export type Month = { month: number; year: number };
export type FactKind =
  | "insolvency" | "insolvencyClosed"
  | "overdueHome" | "overdue" | "pastTerm" | "handled"
  | "enforcement" | "enforcementClosed"
  | "restricted" | "stayed" | "status"
  | "lateHome" | "late" | "returns"
  | "claim" | "cheques" | "record"
  | "writtenOff" // an account closed with a debt the lender gave up on, or did not get in full
  | "means"; // on the register of debtors of limited means
// (cheques: a bank's warning, with fewer months of them printed than make a mark)
export type Layer = "now" | "year" | "past";
export type Fact = {
  kind: FactKind;
  layer: Layer;
  /** Too small, too short or too old to be a mark: a note, never a reason. */
  note?: true;
  /** Whose report, by name, where more than one person's was read. */
  who: string | null;
  /** The lenders it is at, as the report names them. */
  at: string[];
  /** The last month of it, at any length (arrears, returned payments). */
  last?: Month;
  /** The date the report gives it (a file, a restriction, a record). */
  on?: string;
  /** Months of it in the year (or, for a past one, before it). */
  months?: number;
  /** Of them, the months of 60 days and more, where some were less. */
  deep?: number;
  /** What the accounts are, of the arrears: loan, card, overdraft. */
  of?: string[];
  /** A restriction in force: the day it is due to end. */
  ends?: string;
  /** The worst arrears, in days: the lower end of the report's range (30, 60, … 180). */
  days?: number;
  amount?: number;
  count?: number;
  /** Returned payments of the year: cheques among them, which can restrict an account, and debits. */
  cheques?: boolean;
  debits?: boolean;
  /** How many cheques came back in the year, where the report prints the count. */
  chequeCount?: number;
  /** A restriction the law calls severe, or a debt already in court. */
  severe?: true;
  /** The first month whose last twelve hold too little of it to be a mark. */
  clears?: Month;
  /** A proceeding that closed longer ago than a lender is shown (SEEN_MONTHS). */
  old?: true;
  /** Arrears of the year, all of them on accounts that were then closed unpaid: the write-off is the same event. */
  lost?: true;
  /** A debt closed unpaid before a proceeding ended: it is that proceeding's. */
  within?: true;
  /** On old arrears of the mortgage: 90 days or more, before the last year and inside what a lender is shown. */
  heavy?: { days: number; last: Month; at: string[] };
};
/** The arrears of the last twelve months, the mortgage's apart from every other account's. Worst month, in buckets of 30 days (0: none). */
export type Late = { home: number; other: number; /** How many instalments of the mortgage went unpaid at their time: the month's own, and each one its bucket grew by. */ missed: number; /** The last month the mortgage was ARREARS_BUCKET late or more. */ homeLast: Month | null };
/** The last twelve months as they are, for a lender that asks for none at all (policies.ts). */
export type Year = { returns: number; arrears: number; /** Late.missed. */ missed?: number; overdue: boolean; /** A restricted account in the report, in force or not. */ barred?: boolean };
/** One of the twelve months: the worst arrears of the mortgage and of every other account, in buckets of 30 days, and whether a payment came back. */
export type StripMonth = Month & { home: number; other: number; returned: boolean; /** The report holds something of this month, or of a later one. The last month or two before it are often not reported yet. */ told: boolean };
/**
 * HOW MUCH AND HOW LONG AGO (owner, 2026-12-24: "which of them allow more than others and are tolerant to more problematic
 * cases"). A mark says that something happened; a lender's own limit is on its size and its age: two months of arrears and
 * not six, a file that was closed a year ago and not last month. Read off the facts, so the two can never disagree.
 * `since`: whole months before the report. null: the report does not say. An absent field: there is none of it.
 */
export type Depth = {
  /** Months of the year in which a payment came back. */
  returns?: { months: number; since: number | null; cheques: boolean; /** Cheques alone, how many. null: the report does not say. */ chequeCount: number | null };
  /** Late 60 days or more in the year: the worst, in how many months it was late at all, and the last month at 60 or more. */
  home?: { days: number; months: number; /** Of them, those of 60 days and more. */ deep: number; since: number | null; /** At a lender outside the banks: the next one asks how it was paid. */ nonbank: boolean; /** The lenders it was at. */ at: string[] };
  other?: { days: number; months: number; since: number | null; at: string[] };
  /** The mortgage 90 days late or more, not in the last year and inside what a lender is shown. */
  homePast?: { days: number; since: number; at: string[] };
  /** Overdue today. */
  owedHome?: { amount: number | null; days: number | null; nonbank: boolean };
  owed?: { amount: number | null; days: number | null };
  /** Enforcement files: open, and the last to close. */
  files?: { /** null: files are being worked and none is printed (the register of limited means). */ count: number | null; amount: number | null };
  closed?: { count: number; since: number | null };
  /** A proceeding: open, or since it was closed. */
  proceeding?: true;
  discharged?: { since: number | null };
  /** A restricted account today, or since the last one ended. */
  barred?: { severe: boolean };
  unbarred?: { severe: boolean; since: number | null };
  /** Claims in court and records of non-payment. */
  claims?: { count: number; since: number | null; /** ₪ a lender gave up on. */ lost?: number };
  /** How many different problems stand together: the mortgage, other loans, returned payments, enforcement, a proceeding, a claim, a restriction. */
  matters: number;
};
export type ClientRecord = {
  facts: Fact[];
  signs: Sign[];
  late: Late;
  year: Year | null;
  /** The newest report's date. null: no report, and nothing is said of the client. */
  asOf: Date | null;
  /** `asOf` was read off a report, and is not today's for want of one. */
  dated: boolean;
  /** Each report, whose and of when. */
  reports: { who: string; on: Date | null }[];
  /** The twelve months before the newest report, oldest first. */
  strip: StripMonth[];
  /** Old and heavy: three months of returned payments or 90 days of arrears over all the report prints. For a lender that states it takes a clean indicator alone. */
  heavyPast: boolean;
  /**
   * What counts against the client and is no mark, by the mark it is a lighter case of: a restriction that is stayed, a loan
   * past its term. A lender known to take the heavier case takes the lighter one (tiers.ts takesClient).
   */
  like: Sign[];
};

export const RETURNS_MIN = 3;
/** Buckets of 30 days: 2 is 60 to 89. (30 to 59 is not printed for every month of 2026: it is a note, and never a mark.) */
export const ARREARS_BUCKET = 2;
/** A restriction runs a year, a severe one two (חוק שיקים ללא כיסוי). */
const RESTRICTED_YEARS = 1;
const SEVERE_YEARS = 2;
/** A record that still runs is updated every month: one last touched longer ago than this is over. */
const UPDATED_DAYS = 45;
/** Between the day a restriction is due to end and the day the bureau says it ended. */
const END_SLACK_DAYS = 4;
/** Months back, of the report's own: the year is 1 to 12. (0, its own month, is never printed; it would count.) */
const YEAR = 12;
/** A loan this long past its end with money left on it was not paid; nearer than that, a last instalment may be on its way. */
const PAST_TERM_DAYS = 45;
/**
 * What a lender is shown goes three years back (חוק נתוני אשראי, 47; a closed file is reported once, when it closes). A file
 * or a claim that was over before that is told, and is no mark: the lender does not see it. The client's own full report does.
 */
export const SEEN_MONTHS = 36;
/** Less than this left on an ended loan is a rounding, not a debt. */
const PAST_TERM_LEAST = 1000;

export const dateOf = (s: string | null | undefined): Date | null => {
  const m = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(String(s ?? "").trim());
  return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null;
};
/** Months between a report's date and a month: 0 is the report's own month. */
const back = (ref: Date, m: Month) => (ref.getFullYear() - m.year) * 12 + ref.getMonth() + 1 - m.month;
const since = (ref: Date, d: Date) => (ref.getFullYear() - d.getFullYear()) * 12 + ref.getMonth() - d.getMonth() - (ref.getDate() < d.getDate() ? 1 : 0);
const num = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[₪,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
/** Three months late: a debt a bank writes down as one in arrears. */
const HEAVY_BUCKET = 3;
const later = (a: Month | undefined, b: Month) => (!a || b.year * 12 + b.month > a.year * 12 + a.month ? b : a);
/** The first month whose year no longer holds this one. */
const outOfYear = (m: Month): Month => (m.month === 12 ? { month: 1, year: m.year + 2 } : { month: m.month + 1, year: m.year + 1 });
const DAY = 86_400_000;
const daysTo = (a: Date, b: Date) => (Number(a) - Number(b)) / DAY;
const written = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const ARREARS_GRID = "היסטוריית פיגורים";
const isReturns = (label: string) => label.includes("שיקים שחזרו") || label.includes("הוראות לחיוב חשבון שלא");
const EMPTY: ClientRecord = { facts: [], signs: [], late: { home: 0, other: 0, missed: 0, homeLast: null }, year: null, asOf: null, dated: false, reports: [], strip: [], heavyPast: false, like: [] };

/** On one loan, over the twelve months: 1, 2, 3, 4, 4 is five unpaid instalments, a lone 4 is four, and six separate 1s are six. */
function missedOn(rows: { year: string; months: (string | null)[] }[], ref: Date): number {
  const at = new Map<number, number>();
  for (const r of rows) r.months.forEach((x, i) => at.set(back(ref, { month: i + 1, year: Number(r.year) }), Number(x) || 0));
  let n = 0;
  for (let k = YEAR; k >= 0; k--) {
    const b = at.get(k) ?? 0;
    if (b) n += Math.max(1, b - (at.get(k + 1) ?? 0));
  }
  return n;
}

/**
 * What a non-payment record of the bureau's list is. By who reported it, and by its words after that: a cell can carry the
 * words of the row beside it.
 */
type Np = "enforcement" | "insolvency" | "restricted" | "cheques" | "claim" | "record";
export function npKind(n: { source?: string; description?: string }): Np {
  const [source, says] = [String(n.source ?? ""), String(n.description ?? "").replace(/\s+/g, " ")];
  // (A claim says so itself. Its lender's name can be unread, and the row then carries the source of the one above it.)
  if (/בית משפט|בשלו/.test(says) && !/מוגבל/.test(says)) return "claim";
  if (/הוצאה לפועל/.test(source)) return "enforcement";
  if (/הממונה|חדלות|כונס/.test(source)) return "insolvency";
  if (/מוגבלים|בנק ישראל/.test(source) || /מוגבל/.test(says)) return "restricted";
  if (/שיקים/.test(says)) return "cheques";
  if (/בית משפט|הליכים|בשלו/.test(says)) return "claim";
  return "record";
}

const DEPTHS = new WeakMap<ClientRecord, Depth>();
/** The size and the age of everything that counts against this client. */
export function depthOf(r: ClientRecord): Depth {
  const had = DEPTHS.get(r);
  if (had) return had;
  const asOf = r.asOf ?? new Date();
  const day = (on: string | undefined) => {
    const d = dateOf(on);
    return d ? Math.max(0, since(asOf, d)) : null;
  };
  const month = (m: Month | undefined) => (m ? Math.max(0, back(asOf, m)) : null);
  const d: Depth = { matters: new Set(r.signs.map((s) => ({ ret: "ret", arr: "arr", arrm: "home", morta: "home", enf: "enf", enfc: "enf", ins: "ins", low: "low", res: "res", resx: "res" })[s])).size };
  // (An account that was late in the year and then closed unpaid is one matter, and not arrears and a write-off.)
  const lost = r.facts.some((f) => f.kind === "writtenOff" && !f.note) ? r.facts.filter((f) => !f.note && f.lost) : [];
  for (const f of lost) if (!r.facts.some((x) => !x.note && !x.severe && (f.kind === "lateHome" ? x.kind === "overdueHome" : x.kind === "overdue" || x.kind === "handled"))) d.matters--;
  const outside = (f: Fact) => f.at.length > 0 && f.at.some((n) => isNonbankLender(n));
  for (const f of r.facts) {
    if (f.kind === "lateHome" && f.heavy) d.homePast = { days: f.heavy.days, since: Math.max(0, back(asOf, f.heavy.last)), at: f.heavy.at };
    if (f.note) continue;
    // (`clears` is a year and a month after the last month that counts.)
    const heavy = f.clears ? Math.max(0, back(asOf, f.clears) + 13) : month(f.last);
    if (f.kind === "returns" || f.kind === "cheques") d.returns = { months: f.months ?? 0, since: month(f.last) ?? day(f.on), cheques: !!f.cheques, chequeCount: f.chequeCount ?? null };
    if (f.kind === "lateHome" || f.kind === "late") {
      const x = { days: f.days ?? 60, months: f.months ?? 1, since: heavy, at: f.at };
      if (f.kind === "late") d.other = x;
      else d.home = { ...x, deep: f.deep ?? x.months, nonbank: outside(f) };
    }
    if (f.kind === "overdueHome") d.owedHome = { amount: f.amount ?? null, days: f.days ?? null, nonbank: outside(f) };
    // (A loan nobody ever paid on is overdue today, and the report does not say by how much or for how long.)
    if (f.kind === "overdue" || (f.kind === "handled" && !f.severe && !d.owed)) d.owed = { amount: f.kind === "overdue" ? f.amount ?? null : null, days: f.days ?? null };
    if (f.kind === "enforcement" || (f.kind === "handled" && f.severe)) d.files = { count: f.count ?? 1, amount: f.amount ?? null };
    if (f.kind === "means" && !d.files) d.files = { count: null, amount: null };
    if (f.kind === "enforcementClosed") d.closed = { count: f.count ?? 1, since: day(f.on) };
    if (f.kind === "insolvency") d.proceeding = true;
    if (f.kind === "insolvencyClosed") d.discharged = { since: day(f.on) };
    if (f.kind === "restricted") {
      if (f.layer === "now") d.barred = { severe: !!f.severe };
      else d.unbarred = { severe: !!f.severe, since: day(f.on) };
    }
    // (The nearest of them, where there is more than one kind.)
    if (f.kind === "claim" || f.kind === "record" || f.kind === "writtenOff") {
      const [had, now] = [d.claims?.since, day(f.on)];
      d.claims = { count: (d.claims?.count ?? 0) + (f.count ?? 1), since: had === undefined ? now : had === null || now === null ? null : Math.min(had, now), ...(f.kind === "writtenOff" && f.amount ? { lost: f.amount } : d.claims?.lost ? { lost: d.claims.lost } : {}) };
    }
  }
  DEPTHS.set(r, d);
  return d;
}

const READ = new WeakMap<object, ClientRecord>();

/** The facts of this client's report or reports. No report: no facts, and nothing is said of the client (asOf null). */
export function recordOf(a: Analysis | null | undefined): ClientRecord {
  if (!a) return EMPTY;
  const had = READ.get(a);
  if (had) return had;
  const out = read(a);
  READ.set(a, out);
  return out;
}

function read(a: Analysis): ClientRecord {
  const clients = a.clients ?? [];
  const reports = clients.map((c) => ({ who: String(c.name ?? "").trim(), on: dateOf(c.reportDate) }));
  const dated = reports.filter((r): r is { who: string; on: Date } => !!r.on);
  // Nothing with a date and nothing in it (another document, read as a report): no report, and never a clean client. A report
  // that does hold something and whose date could not be read is read as today's: an open file must not vanish with it.
  const holds = !!a.lines?.length || [a.legal?.execution, a.legal?.executionOpen, a.legal?.insolvency, a.legal?.nonPayment, a.legal?.limitedMeans, a.writtenOff].some((x) => !!x?.length) || clients.some((x) => /מוגבל|מעוכב/.test(x.systemStatus ?? ""));
  if (!dated.length && !holds) return { ...EMPTY, reports };
  const asOf = dated.length ? new Date(Math.max(...dated.map((r) => Number(r.on)))) : new Date();
  const several = new Set(reports.map((r) => r.who)).size > 1;
  /** The report a line came from. One two people's reports both print is read at the newer of them. */
  const refOf = (l: Pick<DebtLine, "reportedBy">): Date => {
    const own = dated.filter((r) => (l.reportedBy ?? []).includes(r.who)).map((r) => Number(r.on));
    return own.length ? new Date(Math.max(...own)) : asOf;
  };
  const whoOf = (ls: Pick<DebtLine, "reportedBy">[]): string | null => {
    if (!several) return null;
    const names = Array.from(new Set(ls.flatMap((l) => l.reportedBy ?? [])));
    return names.length === 1 ? names[0] : null;
  };
  const kinds = (ls: Pick<DebtLine, "category">[]) => Array.from(new Set(ls.map((l) => String(l.category))));
  const banks = (ls: Pick<DebtLine, "bank">[]) => Array.from(new Set(ls.map((l) => l.bank).filter(Boolean)));
  const facts: Fact[] = [];
  const signs = new Set<Sign>();
  const own = (a.lines ?? []).filter((l) => l.role === "debtor" && l.section !== "inactive");
  const legal = a.legal;

  /* ------------------------------------------------------------ open today */
  const ins = insolvencyOf(legal?.insolvency);
  if (ins.open.length) {
    signs.add("ins");
    const r = ins.open[0];
    facts.push({ kind: "insolvency", layer: "now", who: null, at: [], on: String(r["151-016"] ?? r["151-010"] ?? r["151-005"] ?? "") || undefined, count: ins.open.length });
  }
  for (const [kind, ls] of [["overdueHome", own.filter((l) => l.category === "mortgage")], ["overdue", own.filter((l) => l.category !== "mortgage")]] as const) {
    const late = ls.filter((l) => num(l.overdue) > 0 || !!l.arrearsRange);
    if (!late.length) continue;
    signs.add(kind === "overdueHome" ? "morta" : "arr");
    const days = Math.max(0, ...late.map((l) => Number(/\d+/.exec(l.arrearsRange ?? "")?.[0] ?? 0)));
    const inCourt = late.some((l) => (/קיים הליך משפטי/.test(l.status ?? "") && !/אין הליך משפטי/.test(l.status ?? "")) || (l.remarks ?? []).some((r) => r.includes("הוצאה לפועל")));
    facts.push({ kind, layer: "now", who: whoOf(late), at: banks(late), of: kinds(late), amount: Math.round(late.reduce((s, l) => s + num(l.overdue), 0)) || undefined, ...(days ? { days } : {}), count: late.length, ...(inCourt ? { severe: true as const } : {}) });
  }
  // A loan whose term is over and that still owes: nobody prints it as late, and every lender asks for it first.
  const over = own.filter((l) => {
    if (l.category !== "loan" && l.category !== "mortgage") return false;
    if (num(l.overdue) > 0) return false;
    const end = dateOf(l.endDate);
    // (Paid after its end, and lately: it is being paid out, and the date is the old one.)
    const paid = dateOf(l.lastPaid);
    if (end && paid && paid > end && daysTo(refOf(l), paid) <= 2 * UPDATED_DAYS) return false;
    return !!end && num(l.balance) >= PAST_TERM_LEAST && (Number(refOf(l)) - Number(end)) / 86_400_000 > PAST_TERM_DAYS;
  });
  if (over.length)
    // (No mark of its own: how lenders answer it is not known, and the mix repays it either way.)
    facts.push({ kind: "pastTerm", layer: "now", who: whoOf(over), at: banks(over), amount: Math.round(over.reduce((s, l) => s + num(l.balance), 0)), on: over.map((l) => l.endDate).sort((x, y) => Number(dateOf(x)) - Number(dateOf(y)))[0], count: over.length });
  // Enforcement files, each once: two reports can both print one, the newer as it stands now.
  const byNumber = new Map<string, Record<string, string>>();
  (legal?.execution ?? []).forEach((c, i) => {
    const key = c["197-003"] || `#${i}`;
    const had = byNumber.get(key);
    if (!had || Number(dateOf(c["197-001"]) ?? 0) > Number(dateOf(had["197-001"]) ?? 0)) byNumber.set(key, c);
  });
  const files = Array.from(byNumber.values());
  // (As analysis.ts reads one: closed only with a closing date and nothing left owing.)
  const isOpen = (c: Record<string, string>) => !c["197-013"] || num(c["197-009"]) > 0;
  const open = files.filter(isOpen);
  const byDate = (xs: (string | undefined)[]) => xs.filter((x): x is string => !!dateOf(x)).sort((x, y) => Number(dateOf(x)) - Number(dateOf(y)));
  if (open.length) {
    signs.add("enf");
    facts.push({ kind: "enforcement", layer: "now", who: null, at: [], amount: Math.round(open.reduce((t, c) => t + num(c["197-009"] || c["197-007"]), 0)) || undefined, count: open.length, on: byDate(open.map((c) => c["197-006"] ?? c["197-010"]))[0] });
  }
  // On the register of debtors of limited means: enforcement is at work today, whether or not its files are printed. (The
  // registrar may restrict the account over it, and does not have to: a restriction is read where the report says one.)
  const means = legal?.limitedMeans ?? [];
  if (means.length) {
    signs.add("enf");
    facts.push({ kind: "means", layer: "now", who: null, at: [], on: byDate(means.map((x) => x.on)).pop() });
  }
  const remarked = (words: string) => own.filter((l) => (l.remarks ?? []).some((r) => r.includes(words)));
  // (A loan in enforcement's hands beside an open file is that file; one with no payment at all and overdue is said as overdue.)
  const atCourt = open.length ? [] : remarked("הוצאה לפועל");
  const told = (l: DebtLine) => num(l.overdue) > 0 || !!l.arrearsRange;
  const unpaid = remarked("לא התקבל כל תשלום").filter((l) => !told(l) && !atCourt.includes(l) && !(l.remarks ?? []).some((r) => r.includes("הוצאה לפועל")));
  for (const [xs, severe] of [[atCourt, true], [unpaid, false]] as const) {
    if (!xs.length) continue;
    signs.add(severe ? "enf" : "arr");
    // (Overdue, it is told above, with its sum and as already in court.)
    const ls = xs.filter((l) => !told(l));
    if (!ls.length) continue;
    facts.push({ kind: "handled", layer: "now", who: whoOf(ls), at: banks(ls), of: kinds(ls), count: ls.length, ...(severe ? { severe: true as const } : {}), amount: Math.round(ls.reduce((t, l) => t + num(l.balance), 0)) || undefined });
  }

  /* ----------------------------------- the bureau's list of non-payment records */
  // (`ref`: the report that prints it, by its own date. By the newer report of a couple, a restriction in force on the older
  // one had not been updated for months, and was read as over.)
  const np = (legal?.nonPayment ?? []).map((n) => ({ n, kind: npKind(n), on: dateOf(n.reportDate), ref: dateOf(n.pulledOn) ?? asOf }));
  const newest = (xs: typeof np) => xs.slice().sort((x, y) => Number(y.on ?? 0) - Number(x.on ?? 0))[0];
  const barred = np.filter((x) => x.kind === "restricted");
  const said = clients.filter((c) => /מוגבל/.test(c.systemStatus ?? ""));
  /** A file closed in the year, or before it. One with no closing date is of nobody knows when: before. */
  const when = (on: string | undefined): Layer => {
    const d = dateOf(on);
    return d && since(asOf, d) < 12 ? "year" : "past";
  };
  // A restriction's record: its number is the day it began, and its date is the last monthly update while it runs, and the day
  // it ended once it has. (Read as the day it began, clients long out of it were "restricted today".)
  const bars = barred.map(({ n, on, ref }) => {
    const severe = /חמור/.test(n.description ?? "");
    const at = /^\s*(\d{4})\D(\d{1,2})\D(\d{1,2})/.exec(String(n.id ?? ""));
    const start = at ? new Date(Number(at[1]), Number(at[2]) - 1, Number(at[3])) : null;
    const end = start && new Date(start.getFullYear() + (severe ? SEVERE_YEARS : RESTRICTED_YEARS), start.getMonth(), start.getDate());
    const over = !!on && (daysTo(ref, on) > UPDATED_DAYS || (!!end && Math.abs(daysTo(on, end)) <= END_SLACK_DAYS && on <= ref));
    return { severe, stayed: /מעוכב/.test(n.description ?? ""), start, end, on, over };
  });
  const runs = bars.filter((x) => !x.over && !x.stayed).sort((x, y) => Number(y.start ?? 0) - Number(x.start ?? 0));
  if (runs.length || said.length) {
    signs.add("res");
    const x = runs[0];
    facts.push({ kind: "restricted", layer: "now", who: null, at: [], on: x?.start ? written(x.start) : undefined, ...(x?.end && x.end > asOf ? { ends: written(x.end) } : {}), ...(runs.some((q) => q.severe) ? { severe: true as const } : {}) });
  } else if (bars.some((x) => !x.stayed)) {
    // (Over, it is a mark of its own: lenders that take no restricted account do take one that was.)
    signs.add("resx");
    const x = bars.filter((q) => !q.stayed).sort((p, q) => Number(q.on ?? 0) - Number(p.on ?? 0))[0];
    facts.push({ kind: "restricted", layer: when(x.on ? written(x.on) : undefined), who: null, at: [], on: x.on ? written(x.on) : undefined, ...(x.severe ? { severe: true as const } : {}) });
  }
  const stayed = clients.filter((c) => /מעוכב/.test(c.systemStatus ?? ""));
  if ((stayed.length || bars.some((x) => x.stayed && !x.over)) && !signs.has("res")) facts.push({ kind: "stayed", layer: "year", who: several && stayed.length ? stayed[0].name : null, at: [] });
  const other = clients.filter((c) => c.systemStatus && !/רגיל|תקין|מוגבל|מעוכב/.test(c.systemStatus));
  if (other.length) facts.push({ kind: "status", layer: "year", who: several ? other[0].name : null, at: [other[0].systemStatus] });

  /* ------------------------------------------------------------- the year */
  if (ins.closed.length) {
    signs.add("ins");
    // (Of several, the last to close.)
    const on = byDate(ins.closed.map((x) => x.on)).pop() ?? ins.closed[0].on;
    if (!ins.open.length) facts.push({ kind: "insolvencyClosed", layer: when(on), who: null, at: [], on, ...(dateOf(on) && since(asOf, dateOf(on)!) >= SEEN_MONTHS ? { old: true as const } : {}) });
  }
  // (A file's own record beside no file the report prints: it was a file, and is over.)
  const filed = np.filter((x) => x.kind === "enforcement");
  const shutFiles = files.filter((c) => !isOpen(c));
  if (!files.length && filed.length) {
    // (By the newest record's date, as a printed file is by its closing. One with no date is of nobody knows when.)
    const on = byDate(filed.map((x) => x.n.reportDate)).pop();
    const long = !!on && filed.every((x) => x.on && since(x.ref, x.on) >= SEEN_MONTHS);
    if (!means.length && !long) signs.add("enfc");
    facts.push({ kind: "enforcementClosed", layer: when(on), ...(means.length || long ? { note: true as const } : {}), who: null, at: [], count: filed.length, on });
  }
  if (shutFiles.length) {
    const shut = byDate(shutFiles.map((c) => c["197-013"])).pop();
    const last = dateOf(shut);
    const long = !!last && since(asOf, last) >= SEEN_MONTHS && !filed.some((x) => !x.on || since(x.ref, x.on) < SEEN_MONTHS);
    if (!open.length && !means.length && !long) signs.add("enfc");
    // (Beside an open one it is told, and is no matter of its own.)
    facts.push({ kind: "enforcementClosed", layer: when(shut), ...(open.length || means.length || long ? { note: true as const } : {}), who: null, at: [], count: shutFiles.length, on: shut });
  }
  const late: Late = { home: 0, other: 0, missed: 0, homeLast: null };
  let known = false;
  const side0 = () => ({ lines: [] as Pick<DebtLine, "category" | "bank" | "reportedBy">[], last: undefined as Month | undefined, heavy: undefined as Month | undefined, /** Badly late on an account that was not closed unpaid. */ stands: false, months: new Set<string>(), deep: new Set<string>(), old: undefined as Month | undefined, oldWorst: 0, oldMonths: new Set<string>() });
  const seen = { home: side0(), other: side0() };
  let worst = 0;
  const strip: StripMonth[] = Array.from({ length: 12 }, (_, i) => {
    const at = new Date(asOf.getFullYear(), asOf.getMonth() - YEAR + i, 1);
    return { month: at.getMonth() + 1, year: at.getFullYear(), home: 0, other: 0, returned: false, told: true };
  });
  const cell = (m: Month) => strip.find((x) => x.month === m.month && x.year === m.year);
  const paint = (m: Month, side: "home" | "other", bucket: number) => {
    const c = cell(m);
    if (c) c[side] = Math.max(c[side], bucket);
  };
  // (And on an account since closed: paid off or refinanced, it was late all the same.)
  const shutLate = (a.closedLate ?? []).map((x) => ({ category: x.category, bank: x.bank, reportedBy: [x.reportedBy], grids: x.grids, lost: !!x.lost }));
  type Account = Pick<DebtLine, "category" | "bank" | "reportedBy" | "grids"> & { lost?: boolean };
  let oldHome: NonNullable<Fact["heavy"]> | null = null;
  for (const l of [...(own as Account[]), ...shutLate]) {
    const ref = refOf(l);
    const home = l.category === "mortgage";
    const side = home ? seen.home : seen.other;
    for (const g of l.grids ?? []) {
      if (!g.label.includes(ARREARS_GRID)) continue;
      known = true;
      if (home) late.missed = Math.max(late.missed, missedOn(g.rows, ref));
      for (const row of g.rows)
        row.months.forEach((x, i) => {
          const bucket = Number(x) || 0;
          const m = { month: i + 1, year: Number(row.year) };
          const k = back(ref, m);
          if (!bucket || k < 0) return;
          if (k > YEAR) {
            side.old = later(side.old, m);
            side.oldWorst = Math.max(side.oldWorst, bucket);
            side.oldMonths.add(`${m.year}-${m.month}`);
            if (home && bucket >= HEAVY_BUCKET && k <= SEEN_MONTHS) oldHome = { days: Math.max(oldHome?.days ?? 0, bucket * 30), last: later(oldHome?.last, m), at: Array.from(new Set([...(oldHome?.at ?? []), l.bank].filter(Boolean))) };
            return;
          }
          worst = Math.max(worst, bucket);
          paint(m, home ? "home" : "other", bucket);
          if (home) late.home = Math.max(late.home, bucket);
          else late.other = Math.max(late.other, bucket);
          if (!side.lines.includes(l)) side.lines.push(l);
          side.months.add(`${m.year}-${m.month}`);
          side.last = later(side.last, m);
          if (bucket >= ARREARS_BUCKET) {
            side.deep.add(`${m.year}-${m.month}`);
            side.heavy = later(side.heavy, m);
            if (!l.lost) side.stands = true;
            if (home) late.homeLast = later(late.homeLast ?? undefined, m);
          }
        });
    }
  }
  // (A reading kept without its accounts: late, and nobody knows on what.)
  if (!known)
    for (const y of a.behaviour?.arrears ?? [])
      y.months.forEach((x, i) => {
        const m = { month: i + 1, year: Number(y.year) };
        const k = back(asOf, m);
        if (!x || k < 0) return;
        if (k > YEAR) return void ((seen.other.old = later(seen.other.old, m)), seen.other.oldMonths.add(`${m.year}-${m.month}`), (seen.other.oldWorst = Math.max(seen.other.oldWorst, x)));
        worst = Math.max(worst, x);
        paint(m, "other", x);
        late.other = Math.max(late.other, x);
        seen.other.months.add(`${m.year}-${m.month}`);
        seen.other.last = later(seen.other.last, m);
        if (x >= ARREARS_BUCKET) (seen.other.heavy = later(seen.other.heavy, m)), (seen.other.stands = true);
      });
  for (const [kind, sign, side, bucket] of [["lateHome", "arrm", seen.home, late.home], ["late", "arr", seen.other, late.other]] as const) {
    const of = kinds(side.lines);
    if (bucket >= ARREARS_BUCKET) {
      signs.add(sign);
      facts.push({ kind, layer: "year", who: whoOf(side.lines), at: banks(side.lines), of, days: bucket * 30, months: side.months.size, ...(side.deep.size && side.deep.size < side.months.size ? { deep: side.deep.size } : {}), last: side.last, clears: side.heavy && outOfYear(side.heavy), ...(side.stands ? {} : { lost: true as const }) });
    } else if (bucket > 0) facts.push({ kind, layer: "year", note: true, who: whoOf(side.lines), at: banks(side.lines), of, days: 30, months: side.months.size, last: side.last });
    if (side.old) facts.push({ kind, layer: "past", note: true, who: null, at: [], days: side.oldWorst * 30, months: side.oldMonths.size, last: side.old, ...(kind === "lateHome" && oldHome ? { heavy: oldHome } : {}) });
  }
  // Returned payments: each month once, whichever came back in it. By the account's own report where the accounts are kept.
  const back12 = new Set<string>();
  const older = new Set<string>();
  const cheques = new Set(a.behaviour?.checksReturnedWhen ?? []);
  const debits = new Set(a.behaviour?.debitsDishonoredWhen ?? []);
  const placed = new Set<string>();
  let chequeCount: number | undefined;
  const put = (w: string, ref: Date) => {
    const m = /^(\d{1,2})\/(\d{4})$/.exec(w);
    if (!m) return;
    const k = back(ref, { month: Number(m[1]), year: Number(m[2]) });
    if (k >= 0 && k <= YEAR) back12.add(w);
    else if (k > YEAR) older.add(w);
    placed.add(w);
  };
  // (Cheques by the account: the bank's warning is over five in one account, and two people's accounts are not one.)
  // (And on an account that holds nothing any more: seven cheques that came back are seven, whatever is owed on it today.)
  for (const l of [...own, ...(a.closedReturns ?? []).map((x) => ({ reportedBy: [x.reportedBy], grids: x.grids }))]) {
    let mine = 0;
    for (const g of l.grids ?? [])
      if (isReturns(g.label))
        for (const row of g.rows)
          row.months.forEach((x, i) => {
            if (!(Number(x) > 0)) return;
            put(`${String(i + 1).padStart(2, "0")}/${row.year}`, refOf(l));
            const k = back(refOf(l), { month: i + 1, year: Number(row.year) });
            if (g.label.includes("שיקים שחזרו") && k >= 0 && k <= YEAR) mine += Number(x);
          });
    if (mine) chequeCount = Math.max(chequeCount ?? 0, mine);
  }
  for (const w of [...Array.from(cheques), ...Array.from(debits)]) if (!placed.has(w)) put(w, asOf);
  const monthOf = (w: string): Month => ({ month: Number(w.slice(0, -5)), year: Number(w.slice(-4)) });
  const sorted = Array.from(back12).map(monthOf).sort((x, y) => y.year * 12 + y.month - (x.year * 12 + x.month));
  for (const m of sorted) {
    const c = cell(m);
    if (c) c.returned = true;
  }
  // How far the report reaches: the last month with a payment in it, one made or one that came back. (A grid of arrears prints
  // the late months alone. By it, every month after the last late one was "not reported yet", though the loan was being paid.)
  let reach: Month | undefined = sorted[0];
  for (const l of own) {
    const paid = dateOf(l.lastPaid);
    if (paid) reach = later(reach, { month: paid.getMonth() + 1, year: paid.getFullYear() });
    for (const g of l.grids ?? []) if (!g.label.includes(ARREARS_GRID)) for (const row of g.rows) row.months.forEach((x, i) => (x !== null && x !== "" ? (reach = later(reach, { month: i + 1, year: Number(row.year) })) : undefined));
  }
  if (reach) for (const m of strip) m.told = !!m.home || !!m.other || m.year * 12 + m.month <= reach.year * 12 + reach.month;
  // A bank's warning over cheques that came back is the same event as the cheques, and stands for them where the months are not printed.
  const warned = np.filter((x) => x.kind === "cheques");
  const warnedNow = warned.filter((x) => !x.on || since(x.ref, x.on) < 12);
  const earlier = Array.from(older).filter((w) => !back12.has(w)).map(monthOf).sort((x, y) => y.year * 12 + y.month - (x.year * 12 + x.month));
  const of = () => ({ ...(chequeCount !== undefined ? { chequeCount } : {}), cheques: warnedNow.length > 0 || Array.from(cheques).some((w) => back12.has(w)), debits: Array.from(debits).some((w) => back12.has(w)) });
  if (sorted.length >= RETURNS_MIN || warnedNow.length) {
    signs.add("ret");
    const enough = sorted.length >= RETURNS_MIN;
    facts.push({ kind: enough ? "returns" : "cheques", layer: "year", who: null, at: enough ? [] : Array.from(new Set(warnedNow.map((x) => x.n.source).filter(Boolean))), months: sorted.length || undefined, last: sorted[0], on: warnedNow.length ? newest(warnedNow).n.reportDate : undefined, ...(enough ? { clears: outOfYear(sorted[RETURNS_MIN - 1]) } : {}), ...of() });
  } else if (sorted.length) facts.push({ kind: "returns", layer: "year", note: true, who: null, at: [], months: sorted.length, last: sorted[0], ...of() });
  if (earlier.length) facts.push({ kind: "returns", layer: "past", note: true, who: null, at: [], months: earlier.length, last: earlier[0] });
  const oldWarnings = warned.filter((x) => !warnedNow.includes(x));
  if (oldWarnings.length) facts.push({ kind: "cheques", layer: "past", note: true, who: null, at: Array.from(new Set(oldWarnings.map((x) => x.n.source).filter(Boolean))), on: newest(oldWarnings).n.reportDate });

  // The records nothing above has said.
  const alone = {
    claim: np.filter((x) => x.kind === "claim"),
    record: np.filter((x) => x.kind === "record" || (x.kind === "insolvency" && !ins.open.length && !ins.closed.length)),
  };
  for (const kind of ["claim", "record"] as const) {
    const xs = alone[kind];
    if (!xs.length) continue;
    const recent = xs.some((x) => !x.on || since(x.ref, x.on) < SEEN_MONTHS);
    if (recent) signs.add("low");
    // (By the date it was reported; one with no date may be of this year.)
    const last = newest(xs);
    facts.push({ kind, layer: last.on ? when(last.n.reportDate) : "year", ...(recent ? {} : { note: true as const }), who: null, at: Array.from(new Set(xs.map((x) => x.n.source).filter((x) => !!x && !/מוגבלים|^בע"מ$/.test(x.trim())))), on: last.n.reportDate, count: xs.length });
  }

  // A debt a lender gave up on, or closed without getting it all: over, and every lender reads it as one that was not paid.
  // (Closed before a proceeding ended, it is a debt of that proceeding, and no matter of its own: a client who was discharged stood
  // worse for the accounts the discharge was given on.)
  const ended = [...ins.closed.map((x) => dateOf(x.on)), ...ins.open.map(() => asOf)].filter((x): x is Date => !!x);
  const until = ended.length ? new Date(Math.max(...ended.map(Number))) : null;
  const ofIt = (x: { on: string }) => { const d = dateOf(x.on); return !!d && !!until && d <= until; };
  const inside = (a.writtenOff ?? []).filter(ofIt);
  if (inside.length) facts.push({ kind: "writtenOff", layer: when(byDate(inside.map((x) => x.on)).pop()), note: true, within: true, who: null, at: Array.from(new Set(inside.map((x) => x.bank).filter(Boolean))), amount: Math.round(inside.reduce((t, x) => t + x.amount, 0)) || undefined, count: inside.length, on: byDate(inside.map((x) => x.on)).pop() });
  const lost = (a.writtenOff ?? []).filter((x) => !ofIt(x));
  if (lost.length) {
    const dates = byDate(lost.map((x) => x.on));
    const last = dateOf(dates[dates.length - 1]);
    const recent = !last || since(asOf, last) < SEEN_MONTHS;
    // (What was closed before that a lender no longer sees; the sum told is of those it does.)
    const seenNow = recent ? lost.filter((x) => { const d = dateOf(x.on); return !d || since(asOf, d) < SEEN_MONTHS; }) : lost;
    if (recent) signs.add("low");
    facts.push({ kind: "writtenOff", layer: last ? when(dates[dates.length - 1]) : "year", ...(recent ? {} : { note: true as const }), who: null, at: Array.from(new Set(seenNow.map((x) => x.bank).filter(Boolean))), amount: Math.round(seenNow.reduce((t, x) => t + x.amount, 0)) || undefined, count: seenNow.length, on: dates[dates.length - 1] });
  }

  const order: Sign[] = ["ret", "arr", "arrm", "morta", "enf", "enfc", "ins", "low", "res", "resx"];
  return {
    facts,
    signs: order.filter((s) => signs.has(s)),
    late,
    year: a.behaviour ? { returns: back12.size, arrears: worst, missed: late.missed, overdue: facts.some((f) => f.kind === "overdue" || f.kind === "overdueHome"), ...(facts.some((f) => f.kind === "restricted") ? { barred: true } : {}) } : null,
    asOf,
    dated: dated.length > 0,
    reports,
    strip,
    like: [
      ...(!signs.has("res") && !signs.has("resx") && facts.some((f) => f.kind === "stayed") ? (["resx"] as Sign[]) : []),
      ...(!signs.has("arr") && facts.some((f) => f.kind === "pastTerm") ? (["arr"] as Sign[]) : []),
    ],
    heavyPast: sorted.length + earlier.length >= RETURNS_MIN || Math.max(seen.home.oldWorst, seen.other.oldWorst) >= 3,
  };
}
