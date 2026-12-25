// HOW MUCH OF IT EACH LENDER TOLERATES (owner, 2026-12-24: "some of them allow more than others and are tolerant to more
// problematic cases than others").
//
// acceptance.ts knows, per lender and mark, how often clients with that mark were taken. It cannot know the size: eleven
// returned payments and three, a file closed last month and one closed in 2021, were one mark and one answer. The answers on
// record are too few to split by size, and splitting them told approvals from refusals no better. What does speak of size is
// the lender itself. Here is what each one says it takes, of the regular mortgage or loan on a home alone: what it said of a
// balloon or a reverse mortgage is not its word on a mortgage.
//
//   no      its rule: such a client is not taken. A lender outside the banks is then no offer; a bank is said as low.
//   hardly  over the size it takes, or it was refused there for just that
//   case    it takes some, or on a condition (a second borrower, a lower share of the home)
//   yes     inside what it takes
// `firm`: its own people said it as how they work and no answer of theirs says otherwise, or their written answers show it. The
// rest was heard once, or is the office's own experience: it is read where the lender's answers are few (acceptance.ts).
// Every limit here was held against the answers on record, 2026-12-24, and what they contradict is not firm or is not here.
//
// Sources, 2025-06 to 2026-12: the lenders' own people on calls, their written answers and forms, and the law. Everything
// was read by one reader and checked by another against its source. The words are ours, the calls and the clients stay on the
// office's computer, and nothing here says how many were taken or refused.

import { SEEN_MONTHS, type Depth, type Sign } from "./record";

export type Verdict = "yes" | "case" | "hardly" | "no";
export type Tolerance = { as: Verdict; firm: boolean; /** The lender's limit, in a few words. */ say: string; /** Said of the good side of a limit: it can only help. */ lifts?: true; /** Past the size it is easy with: a case at most, and nothing more is said. */ caps?: true; /** The refusal over it as a whole sentence, where "it takes" and the limit do not make one. */ no?: string; /** Its answers on record are of clients on the other side of the limit: of this one they say little. */ apart?: true; /** What it says holds up to this share of the home, or under this many days overdue today. */ most?: { home?: number; days?: number }; /** A balloon's lender: said of the first lien alone. */ first?: true };
type On = { lien?: "first" | "second" };
type Rule = (d: Depth, on: On) => Tolerance | null;

const t = (as: Verdict, firm: boolean, say: string): Tolerance => ({ as, firm, say });
/** On the good side of what it asks for: heard once, and it can only help. */
const met = (say: string): Tolerance => ({ as: "case", firm: false, say, lifts: true });
/** Past the size it is easy with, and taken there too: never sure. */
const capped = (say: string): Tolerance => ({ as: "case", firm: true, say, caps: true });
const orElse = (x: Tolerance, no: string): Tolerance => ({ ...x, no });
/** Is the client past the limit? */
export const isPast = (x: Tolerance) => x.as === "hardly" || x.as === "no" || !!x.caps;
/** Five returned cheques in a year bring a bank's warning, which every bank sees; ten restrict the account. */
const WARNED_CHEQUES = 5;

const cheques = (d: Depth) => d.returns?.chequeCount ?? 0;
/** Months since the last returned payment. Not said: as if it were now. */
const lastReturn = (d: Depth) => d.returns?.since ?? 0;
const since = (x: { since: number | null } | undefined) => x?.since ?? null;
/** A limit of time: past it, or not yet. The report gives no date: it says nothing. */
const after = (x: { since: number | null } | undefined, months: number, past: Tolerance | null, early: Tolerance | null) => (since(x) === null ? null : since(x)! >= months ? past : early);

/* ------------------------------------------------------------------ the banks */

const BANK: Partial<Record<Sign, Rule>> = {
  morta: () => t("no", true, "רק אחרי שהפיגור במשכנתא נסגר"),
  res: () => t("no", true, "רק אחרי שההגבלה מסתיימת"),
  // (90 days is where a bank writes a debt of its own down as one in arrears. It is no rule on taking another bank's client, and
  // some were taken; at 180 days they hardly were.)
  arrm: (d) =>
    (d.home?.days ?? 0) >= 180
      ? orElse(t("hardly", true, "בלי פיגור של חצי שנה במשכנתא בשנה האחרונה"), "פיגור של חצי שנה במשכנתא בשנה האחרונה")
      : (d.home?.days ?? 0) >= 90
        ? orElse(t("hardly", false, "פיגור של 90 יום במשכנתא מסווג אצל הבנקים כחוב בפיגור"), "פיגור של 90 יום במשכנתא בשנה האחרונה")
        : null,
  arr: (d) => (d.owed ? t("hardly", false, "רק אחרי שהפיגור של היום נסגר") : null),
  ret: (d) => (cheques(d) >= WARNED_CHEQUES ? capped("פחות מחמישה שיקים שחזרו בשנה") : null),
  enfc: (d) => after(d.closed, 6, null, t("hardly", false, "חצי שנה אחרי סגירת התיק")),
  ins: (d) => {
    if (d.proceeding) return t("no", true, "רק אחרי שההליך מסתיים");
    return after(d.discharged, 36, met("שלוש שנים אחרי ההפטר, בבנק שלא היה בין הנושים"), t("hardly", false, "שלוש שנים אחרי ההפטר"));
  },
  resx: (d) => after(d.unbarred, 12, null, t("hardly", false, "שנה אחרי סיום ההגבלה")),
};
const BANKS: Record<string, Partial<Record<Sign, Rule>>> = {
  "בנק ירושלים": {
    // (Standing orders it takes, many of them too; cheques bring a client near a restriction. Over the year.)
    ret: (d) => (cheques(d) >= WARNED_CHEQUES ? capped("עד ארבעה שיקים שחזרו בשנה") : null),
    arr: (d) => (d.owed ? t("no", true, "רק אחרי שהפיגור של היום נסגר") : (d.other?.days ?? 0) >= 120 ? t("hardly", false, "אחרי פיגור עמוק: עם לווה נוסף") : null),
    arrm: () => t("hardly", false, "שנה וחצי של תשלום תקין במשכנתא"),
    enf: () => t("no", true, "רק אחרי שהתיק נסגר"),
    enfc: (d) => after(d.closed, 12, met("שנה אחרי סגירת התיק"), t("hardly", false, "שנה אחרי סגירת התיק")),
    ins: (d) => {
      if (d.proceeding) return t("no", true, "רק אחרי שההליך מסתיים");
      return after(d.discharged, 24, met("כשנתיים אחרי ההפטר"), t("hardly", false, "כשנתיים אחרי ההפטר"));
    },
    resx: (d) => after(d.unbarred, 24, t("case", true, "שנתיים אחרי סיום ההגבלה"), t("hardly", true, "שנתיים אחרי סיום ההגבלה")),
  },
  "בנק לאומי": {
    ret: (d) => (lastReturn(d) <= 3 ? t("hardly", false, "שלושה חודשים בלי החזרות לפני הבקשה") : cheques(d) >= WARNED_CHEQUES ? BANK.ret!(d, {}) : { ...met("שלושה חודשים בלי החזרות לפני הבקשה"), apart: true }),
  },
  "בנק הפועלים": {
    ret: (d) => (lastReturn(d) < 6 ? t("hardly", false, "חצי שנה בלי החזרות") : cheques(d) >= WARNED_CHEQUES ? BANK.ret!(d, {}) : { ...met("חצי שנה בלי החזרות"), apart: true }),
    enf: () => t("no", true, "רק אחרי שהתיק נסגר"),
    enfc: (d) => after(d.closed, 6, met("אחרי שהתיק נסגר"), null),
  },
  "מזרחי טפחות": {
    enfc: (d) => after(d.closed, 12, null, t("hardly", false, "שנה אחרי סגירת התיק")),
  },
  "בנק דיסקונט": {
    enfc: (d) => after(d.closed, 12, null, t("hardly", false, "שנה אחרי סגירת התיק")),
  },
};

/* --------------------------------------------------------- outside the banks */

const OTHERS: Record<string, Partial<Record<Sign, Rule>>> = {
  "LOANS WISE": {
    // (A payment that came back once can be explained; paying another non-bank lender badly cannot.)
    morta: (d) => (d.owedHome?.nonbank ? t("no", true, "רק מי ששילם כסדר משכנתא חוץ בנקאית") : null),
    arrm: (d) => (!d.home?.nonbank ? null : d.home.months <= 1 ? t("case", true, "איחור אחד במשכנתא חוץ בנקאית, עם הסבר") : t("no", true, "רק מי ששילם כסדר משכנתא חוץ בנקאית")),
    // (An open arrears stopped it once, and it took others: its answers speak.)
    enf: () => t("yes", true, "סוגרים תיקים פתוחים מההלוואה"),
    enfc: () => t("yes", true, "מקבלים גם תיקים פתוחים"),
    ins: (d) => after(d.discharged, 12, met("שנה אחרי ההפטר"), null),
  },
  "מימון ישיר": {
    morta: () => t("no", true, "רק אחרי שהפיגור במשכנתא נסגר"),
    res: () => t("no", true, "רק אחרי שההגבלה מסתיימת"),
    resx: (d) => after(d.unbarred, 12, met("שנה אחרי סיום ההגבלה, במחיר גבוה יותר"), null),
    enf: (d) => (!d.files?.count ? null : d.files.count <= 2 ? t("yes", false, "עד שני תיקים פתוחים, שנסגרים מההלוואה") : t("hardly", false, "עד שני תיקים פתוחים, שנסגרים מההלוואה")),
    ins: (d) => after(d.discharged, 24, met("שנתיים אחרי ההפטר"), t("hardly", false, "שנתיים אחרי ההפטר")),
  },
  freesbe: {
    arr: (d, on) => {
      const year = d.other?.days ?? 0;
      const deep = t("hardly", true, "עד חודשיים של פיגור");
      if (on.lien === "second") return d.owed ? orElse(t("hardly", true, "בשעבוד שני: בלי פיגור פתוח"), "פיגור פתוח: מלווה רק בשעבוד ראשון") : year >= 90 ? deep : null;
      const days = Math.max(d.owed?.days ?? 0, year);
      // (Overdue today, and the report does not say for how long: nothing is known to be inside the limit.)
      if (days < 90 && (d.owed ? d.owed.days === null : !d.other)) return null;
      return days < 90 ? t("yes", true, "עד חודשיים של פיגור") : t("hardly", true, "עד חודשיים של פיגור");
    },
    morta: () => t("no", true, "רק אחרי שהפיגור במשכנתא נסגר"),
    res: () => t("no", true, "רק אחרי שההגבלה מסתיימת"),
    resx: (d) => after(d.unbarred, 12, met("שנה אחרי סיום ההגבלה, בלי החזרות מאז"), t("hardly", false, "שנה אחרי סיום ההגבלה")),
    ret: (d) => (cheques(d) >= WARNED_CHEQUES ? orElse(capped("פחות מחמישה שיקים שחזרו בשנה, או לווה נוסף"), "חמישה שיקים שחזרו בשנה: רק עם לווה נוסף") : null),
    enf: (d) => (!d.files?.count ? null : d.files.count <= 1 ? met("תיק אחד, שנסגר מההלוואה") : t("hardly", false, "תיק אחד, שנסגר מההלוואה")),
    ins: (d) => after(d.discharged, 12, met("שנה אחרי ההפטר, במימון נמוך"), t("hardly", false, "שנה אחרי ההפטר")),
  },
  אלבר: {
    morta: (_, on) => (on.lien === "second" ? t("no", true, "רק במקום המשכנתא שבפיגור, ולא בשעבוד שני") : t("yes", true, "סוגרים את הפיגור מההלוואה")),
    arrm: (d, on) => (on.lien === "second" || d.owedHome ? null : t("yes", true, "מקבלים גם משכנתא שבפיגור היום")),
    res: () => t("no", true, "רק אחרי שההגבלה מסתיימת"),
    resx: (d) => after(d.unbarred, 8, met("כשמונה חודשים אחרי סיום ההגבלה, עם לווה נוסף"), null),
    enf: () => t("yes", true, "סוגרים תיקים פתוחים מההלוואה"),
    enfc: () => t("yes", true, "מקבלים גם תיקים פתוחים"),
    // (It took clients early after a discharge, and refused some who had more than that beside it.)
    ins: () => t("case", true, "גם פחות משנתיים אחרי ההפטר"),
  },
  "ווי צ'ק": {
    enfc: (d) => after(d.closed, 12, null, t("hardly", false, "תיק שנסגר לפני יותר משנה")),
  },
  אמפא: {
    // (Until 2026-12-24 it stood by mistake as another lender's.)
    ret: (d) => ((d.returns?.months ?? 0) >= 6 || cheques(d) >= WARNED_CHEQUES ? t("hardly", true, "מעט החזרות בלבד") : null),
    res: () => t("no", true, "רק אחרי שההגבלה מסתיימת"),
  },
  פמה: {
    ret: () => t("case", true, "גם הרבה החזרות, במחיר גבוה יותר"),
  },
  "IBI קוואלטי": {
    enf: () => t("yes", true, "סוגרים את כל התיקים הפתוחים מההלוואה"),
    enfc: () => t("yes", true, "מקבלים גם תיקים פתוחים"),
    ins: () => met("אחרי ההפטר, במימון נמוך"),
  },
  קרדיטו: {
    res: () => t("hardly", false, "רק אחרי שההגבלה מסתיימת"),
  },
};

/** Lenders that say how many problems they take together. */
const TOGETHER: Record<string, Rule> = {
  // (Said by its own person as one or two and no more; its answers since are both.)
  freesbe: (d) => (d.matters >= 3 ? t("hardly", false, "עד שתי בעיות יחד") : null),
  // (Each of the two alone it takes well.)
  "מימון ישיר": (d) => (d.owed && d.returns && lastReturn(d) < 6 ? orElse(capped("פיגור פתוח יחד עם החזרות: עם לווה נוסף"), "פיגור פתוח יחד עם החזרות: רק עם לווה נוסף") : null),
  "LOANS WISE": (d) => (d.matters >= 4 ? t("hardly", false, "לא הרבה בעיות קשות יחד") : null),
};
const BANK_TOGETHER: Rule = (d) => (d.matters >= 3 ? t("hardly", false, "עד שתי בעיות יחד") : null);

/**
 * A proceeding or a restriction that was over more than three years before the report. What a lender is shown does not hold it
 * (record.ts SEEN_MONTHS), but lenders ask about these two with no limit of time, and one that lost money in it remembers.
 */
function longPast(sign: Sign, d: Depth): Tolerance | null {
  const n = sign === "resx" ? since(d.unbarred) : sign === "ins" && !d.proceeding ? since(d.discharged) : null;
  return n !== null && n >= SEEN_MONTHS ? { ...met("עברו יותר משלוש שנים"), apart: true } : null;
}

/** What this lender says of this mark at this size. null: it said nothing of it, and its answers speak alone. */
export function toleranceOf(lender: string, kind: "bank" | "nonbank" | "insurer", sign: Sign, d: Depth | undefined, on: On = {}): Tolerance | null {
  if (!d) return null;
  const bank = kind === "bank";
  const own = (bank ? BANKS : OTHERS)[lender]?.[sign]?.(d, on) ?? null;
  // Its own "never" stands however old the matter is, and its own word on such an age stands before what is said of all: that
  // nobody is shown it any more makes no lender take it. For the banks the three years are what the office is told by them.
  const old = longPast(sign, d);
  if (own?.as === "no" || (own && old && !isPast(own))) return bank && old && own.as !== "no" ? { ...own, firm: true, lifts: true, as: "case" } : own;
  if (old) return bank ? { ...old, firm: true } : old;
  return own ?? (bank ? BANK[sign]?.(d, on) ?? null : null);
}
/** What this lender says of all the client's problems together. */
export function togetherOf(lender: string, kind: "bank" | "nonbank" | "insurer", d: Depth | undefined): Tolerance | null {
  if (!d) return null;
  return TOGETHER[lender]?.(d, {}) ?? (kind === "bank" ? BANK_TOGETHER(d, {}) : null);
}

/* ------------------------------------------------------------------ balloons */

/**
 * Lenders of a short loan on the home, until it is sold, refinanced or the matter is closed. They take what no mortgage does
 * while it is open: files, a proceeding, a restricted account, a mortgage in arrears. It is no mortgage and no mix of ours; it
 * answers "who takes this client at all". Only what they or the office said of these four, of their balloon alone; what a
 * lender only writes on its own site is heard, and not held.
 */
export type OpenSign = "morta" | "enf" | "ins" | "res";
export const OPEN_SIGNS: OpenSign[] = ["ins", "res", "enf", "morta"];
const yes = (say: string) => t("yes", true, say);
const heard = (say: string) => t("yes", false, say);
export const BALLOON: Record<string, Partial<Record<OpenSign, Tolerance>>> = {
  קרגו: { morta: yes("סוגרים את הפיגור מההלוואה"), enf: yes("סוגרים את כל התיקים מההלוואה"), res: yes("הכסף עובר לחשבון אחר, שלא מוגבל"), ins: yes("עם החלטה של בית המשפט") },
  "פתרונות אשראי": { enf: yes("עם הסדר ומכתב כוונות מכל נושה"), res: yes("גם חשבון מוגבל"), ins: yes("החוב לנאמן נסגר מההלוואה"), morta: heard("סוגרים את הפיגור מההלוואה") },
  "קרן גשרים": { enf: yes("עד מכירת הנכס"), ins: heard("עד מכירת הנכס"), res: heard("גם חשבון מוגבל, לפעמים עם ערב") },
  OBLIGO: { ins: yes("סוגרים את ההליך מההלוואה"), enf: heard("סוגרים תיקים פתוחים מההלוואה"), morta: { ...heard("בשעבוד ראשון, עם לווה נוסף"), first: true } },
  DOI: { enf: heard("סוגרים את התיקים מההלוואה"), morta: heard("ללקוח שכבר בדרך החוצה מהקושי"), ins: heard("סוגרים את ההליך, עד מכירת הנכס") },
  "טופ מימון": { enf: heard("סוגרים את התיקים מההלוואה"), ins: heard("גם בהליך פתוח"), res: heard("אחרי שיחת היכרות עם כל לווה"), morta: { ...t("case", false, "עד חצי שנה של פיגור"), most: { days: 180 } } },
  "IBI קוואלטי": { enf: heard("סוגרים את כל התיקים הפתוחים מההלוואה"), res: heard("גם חשבון מוגבל"), morta: { ...t("case", true, "בשעבוד ראשון, או אחרי שהפיגור שולם"), first: true } },
  MIF: { enf: t("case", true, "כשיש דרך יציאה שאינה רק מכירת הבית"), ins: t("case", false, "עם לווה נוסף מהמשפחה"), res: t("case", false, "אחרי שיחה והסבר") },
  מכלול: { res: { ...t("case", false, "עם ערב, עד 70% מימון"), most: { home: 0.7 } } },
  "מגן קרדיט": { enf: heard("כשיש סכום מדויק לסגירה") },
};
