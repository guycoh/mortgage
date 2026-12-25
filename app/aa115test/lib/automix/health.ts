// THE CLIENT'S FINANCIAL HEALTH (owner, 2026-12-24: "a multi-layer classifier of the customer's health that will also provide
// the list as to why it is ranked the way it is", "easy to see if he is a 'problematic' case or not").
//
// One level, taken from the report's conduct alone, the worst fact first (record.ts holds the facts, each event once):
//   ok          no mark at all. Light and old records are said and count for nothing.
//   explain     one matter that is over: returned payments, late payments, a closed file. A bank asks about it.
//   mixed       two such matters or more, or one that is heavy: 90 days late in the year, a lender's claim, an old restriction.
//   problem     something is open today: money overdue, an open file, a restricted account; or a proceeding that was closed.
//   insolvency  a proceeding is open. A state apart from the scale: nothing is offered before the trustee or the court agree.
//   unknown     no report was read. Never said as "in order".
// Between "over" and "open today" is where the banks' known answers stop. Hardly any client past it was sent to a bank, so it
// is what little is known and how banks work, and no measurement. Between explain and mixed it is a judgment that tells the
// advisor how much to prepare. Lenders outside the banks take clients of every level, so the level never ranks them: their
// own answers do (acceptance.ts).
//
// The repayments' weight and the home are layers of their own. They never change the level: a client who pays well and
// owes too much is another problem, with another answer.

import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { OPEN_SIGNS, type OpenSign } from "./tolerance";
import { depthOf, recordOf, type ClientRecord, type Depth, type Fact, type FactKind, type Layer, type Month, type Sign, type StripMonth } from "./record";

export type HealthLevel = "ok" | "explain" | "mixed" | "problem" | "insolvency" | "unknown";
export const LEVEL_WORDS: Record<HealthLevel, string> = {
  ok: "תקין",
  explain: "דורש הסבר",
  mixed: "מורכב",
  problem: "בעייתי",
  insolvency: "בהליך חדלות פירעון",
  unknown: "אין דוח אשראי",
};
const RANK: Record<HealthLevel, number> = { unknown: -1, ok: 0, explain: 1, mixed: 2, problem: 3, insolvency: 4 };
export const worse = (a: HealthLevel, b: HealthLevel) => (RANK[b] > RANK[a] ? b : a);

/** Arrears from here are what a bank must class as a debt in arrears. */
const HEAVY_DAYS = 90;
/** What one fact is worth by itself. */
export function weightOf(f: Fact): HealthLevel {
  if (f.note) return "ok";
  switch (f.kind) {
    case "insolvency":
      return "insolvency";
    case "overdueHome":
    case "overdue":
    case "handled":
    case "enforcement":
    case "means":
      return "problem";
    // (Past what a lender is shown, some banks take it: as a restriction that ended.)
    case "insolvencyClosed":
      return f.old ? "mixed" : "problem";
    case "restricted":
      return f.layer === "now" ? "problem" : "mixed";
    case "stayed":
    case "claim":
    case "writtenOff":
      return "mixed";
    case "lateHome":
    case "late":
      return (f.days ?? 0) >= HEAVY_DAYS ? "mixed" : "explain";
    default:
      return "explain";
  }
}
/** The level of a list of facts: its worst one, and two matters that ask for an explanation are more than one. */
export function levelOfFacts(facts: Fact[]): HealthLevel {
  const own = facts.map(weightOf);
  const worst = own.reduce(worse, "ok" as HealthLevel);
  return worst === "explain" && own.filter((x) => x === "explain").length > 1 ? "mixed" : worst;
}
export const levelOf = (r: ClientRecord): HealthLevel => (r.asOf ? levelOfFacts(r.facts) : "unknown");

/** Where to go first. The engine prices the file the same way (tiers.ts), and a check holds the two together. */
export type Route = "bank" | "bankDoubt" | "both" | "nonbankFirst" | "nonbank" | "none" | "unknown";
export function routeOf(r: ClientRecord): Route {
  const level = levelOf(r);
  if (level === "mixed") return homeLateHeavy(r) ? "nonbankFirst" : "both";
  return ({ ok: "bank", explain: "bankDoubt", problem: "nonbank", insolvency: "none", unknown: "unknown" } as const)[level];
}
/** The mortgage was 90 days late or more in the last year, and is not today. */
export const homeLateHeavy = (r: ClientRecord): boolean => r.facts.some((f) => f.kind === "lateHome" && !f.note && (f.days ?? 0) >= HEAVY_DAYS);

export type Mood = "good" | "care" | "bad" | "unknown";
export type Reason = { kind: FactKind; weight: HealthLevel; title: string; /** The title inside its layer, which already says when. */ short: string; detail: string; /** What to ask or bring. */ ask: string | null; /** When it leaves the last year. */ until: string | null; /** Whose, where two people's reports were read. */ who: string | null };
export type LayerId = "now" | "year" | "past" | "load" | "home" | "age";
export type HealthLayer = { id: LayerId; title: string; mood: Mood; /** The layer in a few words. */ say: string; reasons: Reason[] };
/** One of the client's problems as a lender is asked about it: a few words, and how much of it or how long ago. */
export type Problem = { sign: Sign; word: string; size: string };
export type Health = {
  level: HealthLevel;
  word: string;
  /** The reason in one line, the worst first. */
  line: string;
  /** What it means for where the file goes. */
  means: string;
  route: Route;
  layers: HealthLayer[];
  /** What to do, in order. `field`: a figure to type on the sheet. */
  todo: { text: string; field?: "income" | "propertyValue" | "age" }[];
  /** Said once what is open is settled, where that changes the level. */
  after: string | null;
  /** The report's own words that are no matter of conduct: pressure on credit lines, a guaranteed loan in arrears. */
  notes: string[];
  strip: StripMonth[];
  /** What the lenders are asked about (takers.ts). */
  problems: Problem[];
  /** Of these, what is open today and no mortgage is given over: a balloon may be (tolerance.ts BALLOON). */
  open: OpenSign[];
  /** How much of each and how long ago. */
  depth: Depth;
  asOf: string | null;
  /** The report is older than STALE_DAYS. */
  stale: boolean;
};
export type HealthAsk = {
  analysis: Analysis | null | undefined;
  /** The borrower's age and the longest term a bank gives at it, in years. null: not known. */
  age?: { age: number; years: number } | null;
  /** Every monthly payment against the income, and the same as a bank counts it. null: the income is not known. */
  load?: { all: number; bank: number | null } | null;
  /** The mortgage, and every debt, against the home's value. null: the value is not known. */
  home?: { mortgage: number; all: number } | null;
  today?: Date;
};

export const STALE_DAYS = 60;
export const LOAD_EASY = 0.4;
export const LOAD_FULL = 0.5;
export const HOME_EASY = 0.5;
export const HOME_FULL = 0.75;
/** Years a bank still gives: from here the term does not press the payment, and under the second it does. */
export const TERM_EASY = 20;
export const TERM_SHORT = 10;

const nis = (x: number) => `₪${Math.round(x).toLocaleString("en-US")}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const mm = (m: Month) => `${String(m.month).padStart(2, "0")}/${m.year}`;
const dd = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const days = (n: number) => (n >= 180 ? "180 יום ומעלה" : `${n} עד ${n + 29} יום`);
/** The accounts arrears are on, as the advisor calls them. */
const ACCOUNT: Record<string, string> = { loan: "בהלוואה", card: "בכרטיס אשראי", overdraft: 'בחשבון עו"ש' };
const where = (of?: string[]): string => {
  const xs = Array.from(new Set((of ?? []).map((x) => ACCOUNT[x] ?? "בהלוואה")));
  return xs.length ? (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} ו${xs[xs.length - 1]}` : xs[0]) : "בהלוואה או בכרטיס";
};
const months = (n: number) => (n === 1 ? "בחודש אחד" : n === 2 ? "בחודשיים" : `ב-${n} חודשים`);
const list = (xs: (string | null | undefined | false | 0)[]) => xs.filter(Boolean).join(", ");
/** Two lenders by name, and the rest as a number: a line of names is read by nobody. */
const names = (all: string[], xs = Array.from(new Set(all.map((x) => lenderOf(x).name || x)))) => (xs.length > 2 ? `${xs.slice(0, 2).join(", ")} ועוד ${xs.length - 2}` : xs.join(", "));
const monthOf = (d?: string) => /(\d{1,2})[/.](\d{4})/.exec(d ?? "")?.slice(1, 3).join("/") ?? null;

/** One fact, in the advisor's words. */
export function reasonOf(f: Fact, r: ClientRecord, today?: Date): Reason {
  const at = f.at.length ? names(f.at) : null;
  // (An old report: the month it leaves the year has already come, and a new one is what will show it.)
  const gone = !!f.clears && !!today && f.clears.year * 12 + f.clears.month <= today.getFullYear() * 12 + today.getMonth() + 1;
  const until = !f.clears ? null : f.kind === "returns" ? (gone ? "אם לא חזרו עוד, בדוח חדש יהיו פחות מ-3 חודשים כאלה בשנה" : `אם לא יחזרו עוד, מ-${mm(f.clears)} יישארו פחות מ-3 חודשים כאלה בשנה`) : gone ? "אם לא קרה שוב, בדוח חדש זה כבר לא יופיע בשנה האחרונה" : `אם לא יקרה שוב, יצא מהשנה האחרונה ב-${mm(f.clears)}`;
  const out = (title: string, detail: string, ask: string | null): Reason => ({ kind: f.kind, weight: weightOf(f), title, short: title.replace(/ (בשנה האחרונה|לפני יותר משנה)$/, ""), detail, /* (A note asks for nothing.) */ ask: f.note ? null : ask, until, who: f.who });
  const last = f.last ? `האחרון ב-${mm(f.last)}` : null;
  switch (f.kind) {
    case "insolvency":
      return out("הליך חדלות פירעון פתוח", list([f.on && `מ-${f.on}`]) || "ההליך עדיין פתוח לפי הדוח", "לברר את מצב ההליך ומי הנאמן: אשראי חדש רק באישור שלו או של בית המשפט");
    case "insolvencyClosed":
      return out("הליך חדלות פירעון שנסגר", f.on ? `נסגר ב-${f.on}` : "נסגר לפי הדוח", "להביא את צו ההפטר או את אישור הסגירה");
    case "overdueHome":
      return out(
        "המשכנתא בפיגור היום",
        list([f.amount && nis(f.amount), f.days && days(f.days), at]),
        (f.days ?? 0) >= 180 || f.severe ? "דחוף: המלווה יכול להתחיל במימוש הנכס. לשלם את הפיגור או להגיע להסדר לפני כל פנייה" : "לשלם את הפיגור במשכנתא לפני הפנייה, ולהביא אישור"
      );
    case "overdue":
      return out(`פיגור היום ${where(f.of)}`, list([f.amount && nis(f.amount), f.days && days(f.days), at, f.severe && "כבר בהליך משפטי"]), "לשלם את הפיגור לפני הפנייה, ולהביא אישור");
    case "pastTerm":
      return out(f.count && f.count > 1 ? `${f.count} הלוואות שהסתיימו ולא נפרעו` : "הלוואה שהסתיימה ולא נפרעה", list([f.on && `הסתיימה ב-${f.on}`, f.amount && `נשארו ${nis(f.amount)}`, at]), "לברר אם נשאר חוב בהלוואה שהסתיימה, ולסגור אותו");
    case "handled":
      return f.severe
        ? out("הלוואה בטיפול ההוצאה לפועל", list([f.amount && nis(f.amount), at]), "לקבל יתרה לסילוק, ולסגור או להגיע להסדר")
        : out("הלוואה שלא שולם בה אף תשלום", list([f.amount && nis(f.amount), at]), "לברר למה לא שולם אף תשלום בהלוואה, ולהסדיר לפני הפנייה");
    case "enforcement":
      return out(f.count && f.count > 1 ? `${f.count} תיקים פתוחים בהוצאה לפועל` : "תיק פתוח בהוצאה לפועל", list([f.amount && `חוב של ${nis(f.amount)}`, f.on && `מ-${f.on}`]) || "התיק עדיין פתוח לפי הדוח", f.count && f.count > 1 ? "לקבל יתרות לסילוק מההוצאה לפועל, ולסגור את התיקים או להגיע להסדר" : "לקבל יתרה לסילוק מההוצאה לפועל, ולסגור את התיק או להגיע להסדר");
    case "restricted":
      return f.layer === "now"
        ? out(f.severe ? "חשבון מוגבל חמור" : "חשבון מוגבל", list([f.on && `מ-${f.on}`, f.ends && `אמורה להסתיים ב-${f.ends}`]) || "לפי הרישום בדוח", "לברר בבנק אם ההגבלה עדיין בתוקף ומתי היא מסתיימת")
        : out(f.severe ? "הגבלה חמורה על חשבון שהסתיימה" : "הגבלה על חשבון שהסתיימה", f.on ? `הסתיימה ב-${f.on}` : "לפי הרישום בדוח", "לוודא בבנק שההגבלה הוסרה");
    case "stayed":
      return out("הגבלה מעוכבת על חשבון", "לפי סטטוס הלקוח בדוח", "לברר למה ההגבלה עוכבה ועד מתי");
    case "status":
      return out("סטטוס לקוח לא רגיל בדוח", f.at[0] ?? "", "לברר מה המשמעות של סטטוס הלקוח בדוח");
    case "enforcementClosed":
      return out(f.count && f.count > 1 ? `${f.count} תיקי הוצאה לפועל שנסגרו` : "תיק הוצאה לפועל שנסגר", f.on ? `${f.count && f.count > 1 ? "האחרון נסגר" : "נסגר"} ב-${f.on}` : "לא פתוח היום לפי הדוח", f.count && f.count > 1 ? "להביא אישורים על סגירת התיקים" : "להביא אישור על סגירת התיק");
    case "lateHome":
    case "late": {
      const home = f.kind === "lateHome";
      const what = home ? "פיגור במשכנתא" : f.layer === "past" ? "פיגור בהלוואה, בכרטיס או בחשבון" : `פיגור ${where(f.of)}`;
      if (f.layer === "past") return out(`${what} לפני יותר משנה`, list([f.days && `הגיע ל-${days(f.days)}`, f.months && months(f.months), last]), null);
      if (f.note) return out(`${what} של עד חודשיים`, list([months(f.months ?? 1), last]), null);
      const open = r.facts.some((x) => x.kind === (home ? "overdueHome" : "overdue") || (x.kind === "handled" && !home === !x.of?.includes("mortgage")));
      const said = out(`${what} בשנה האחרונה`, list([`הגיע ל-${days(f.days ?? 60)}`, f.months && months(f.months), last, at, !open && "שולם מאז"]), open ? null : home ? "לברר למה המשכנתא לא שולמה בזמן, ולהביא אישור שהפיגור נסגר" : `לברר למה היה פיגור ${where(f.of)}, ולהביא אישור שהוא נסגר`);
      // (Not paid yet: there is no month it leaves the year in.)
      return open ? { ...said, until: null } : said;
    }
    case "returns": {
      const what = f.cheques && f.debits ? "שיקים והוראות קבע שחזרו" : f.cheques ? "שיקים שחזרו" : "הוראות קבע שחזרו";
      if (f.layer === "past") return out("תשלומים שחזרו לפני יותר משנה", list([months(f.months ?? 1), last]), null);
      const latest = f.last ? `${f.cheques ? "האחרון" : "האחרונה"} ב-${mm(f.last)}` : "";
      if (f.note) return out(`${what} ${months(f.months ?? 1)}`, latest, null);
      return out(`${what} ${months(f.months ?? 1)}`, latest, "לברר למה תשלומים חזרו ואם זה הפסיק, ולהביא תדפיסי חשבון של שלושה חודשים");
    }
    case "cheques":
      if (f.note) return out("אזהרה ישנה מהבנק על שיקים שחזרו", list([f.on && `מ-${f.on}`, at]), null);
      return out("אזהרה מהבנק על שיקים שחזרו", list([f.on && `מ-${f.on}`, at, f.months && `תשלומים חזרו ${months(f.months)}`]), "לברר כמה שיקים חזרו ואם זה הפסיק: עוד החזרות מביאות להגבלת החשבון");
    case "claim":
      return out("הליך משפטי של מלווה על חוב", list([at, f.on && `דווח ב-${f.on}`]), `לברר מול ${at ?? "המלווה"} אם החוב שבהליך המשפטי הוסדר, ולהביא אישור`);
    case "writtenOff":
      return out(f.amount ? "חוב שמלווה מחק" : "חשבון שנסגר בלי ששולם במלואו", list([f.amount && nis(f.amount), at, f.on && `נסגר ב-${f.on}`, f.within && "חלק מהליך חדלות הפירעון"]), `לברר מול ${at ?? "המלווה"} איך נסגר החוב, ולהביא אישור`);
    case "means":
      return out("רשום כחייב מוגבל באמצעים", f.on ? `במרשם ההוצאה לפועל, נכון ל-${f.on}` : "במרשם ההוצאה לפועל", "לברר בהוצאה לפועל אם הרישום עדיין בתוקף");
    case "record":
      return out("רישום על אי עמידה בתשלומים", list([at, f.on && `דווח ב-${f.on}`]), "לברר מה מקור הרישום ואם החוב הוסדר");
  }
}

/** The order reasons are said in: what stops a bank today first, and what the client can settle before what must pass. */
const ORDER: FactKind[] = ["insolvency", "overdueHome", "overdue", "enforcement", "means", "handled", "restricted", "insolvencyClosed", "lateHome", "claim", "writtenOff", "late", "returns", "cheques", "enforcementClosed", "stayed", "pastTerm", "record", "status"];
const inOrder = (a: Reason, b: Reason) => RANK[b.weight] - RANK[a.weight] || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind);

/** Who takes such a client, in a sentence. (Not what the client should do: owner, 2026-12-24. Lender by lender it is takers.ts.) */
const MEANS: Record<Route, string> = {
  bank: "בנק מקבל לקוח כזה. מה שיקבע הוא הנכס, הגיל וההכנסה.",
  bankDoubt: "חלק מהבנקים מקבלים לקוח כזה, עם הסבר. גם מלווים חוץ בנקאיים מקבלים.",
  both: "על הגבול: בנק אולי יקבל, ומלווים חוץ בנקאיים מקבלים חלק מהלקוחות כאלה.",
  nonbankFirst: "בנק כמעט לא מקבל אחרי פיגור כזה במשכנתא. חלק מהמלווים החוץ בנקאיים מקבלים.",
  nonbank: "בנק בדרך כלל לא מקבל כשמשהו פתוח היום. חלק מהמלווים החוץ בנקאיים מקבלים.",
  none: "אשראי חדש רק באישור הנאמן או בית המשפט.",
  unknown: "בלי דוח אשראי אי אפשר לדעת איך הלקוח מתנהל, ומי יקבל אותו.",
};
const openOf = (d: Depth): OpenSign[] => {
  const is: Record<OpenSign, boolean> = { ins: !!d.proceeding, res: !!d.barred, enf: !!d.files, morta: !!d.owedHome };
  return OPEN_SIGNS.filter((s) => is[s]);
};
/** (A restriction that is all there is cannot be settled by paying.) */
const meansOf = (r: ClientRecord, route: Route): string => {
  if (route !== "nonbank") return MEANS[route];
  const open = r.facts.filter((f) => weightOf(f) === "problem");
  if (open.every((f) => f.kind === "insolvencyClosed")) return "אחרי חדלות פירעון שנסגרה בנק בדרך כלל לא מקבל בשנים הראשונות. חלק מהמלווים החוץ בנקאיים מקבלים.";
  if (open.every((f) => f.kind === "restricted" || f.kind === "insolvencyClosed")) return "בנק בדרך כלל לא מקבל כל עוד ההגבלה בתוקף, ומעט מלווים חוץ בנקאיים מקבלים.";
  return MEANS.nonbank;
};

/**
 * The facts once what can be settled is settled: files closed, and arrears paid. Paid arrears stay in the year they were in,
 * and a loan that was in enforcement's hands leaves a closed matter behind it.
 */
function settled(facts: Fact[]): Fact[] {
  const was = (f: Fact, kind: "late" | "lateHome"): Fact => ({ ...f, kind, layer: "year", days: Math.max(30, f.days ?? 30), ...((f.days ?? 30) < 60 ? { note: true as const } : {}) });
  const then = facts
    .filter((f) => f.kind !== "pastTerm")
    .map((f): Fact => {
      if (f.kind === "enforcement" || (f.kind === "handled" && f.severe)) return { ...f, kind: "enforcementClosed", layer: "year", note: undefined };
      if (f.kind === "overdueHome") return was(f, "lateHome");
      if (f.kind === "overdue") return was(f, "late");
      // (A loan nobody paid anything on: how late it is, the report does not say. Late enough to be asked about.)
      return f.kind === "handled" ? { ...f, kind: "late", layer: "year", days: 60 } : f;
    });
  // One matter of each kind: the heaviest.
  const by = new Map<FactKind, Fact>();
  for (const f of then) {
    const had = by.get(f.kind);
    if (!had || RANK[weightOf(f)] > RANK[weightOf(had)]) by.set(f.kind, f);
  }
  return Array.from(by.values());
}

const SHORT: Record<Sign, string> = { ret: "החזרות", arr: "פיגור באשראי", arrm: "פיגור במשכנתא", morta: "המשכנתא בפיגור", enf: "הוצל״פ פתוח", enfc: "הוצל״פ סגור", ins: "חדלות פירעון", low: "תביעה או רישום", res: "חשבון מוגבל", resx: "הגבלה שנגמרה" };
const ago = (n: number | null | undefined): string => (n === null || n === undefined ? "" : n < 1 ? "החודש" : n === 1 ? "לפני חודש" : n === 2 ? "לפני חודשיים" : n < 12 ? `לפני ${n} חודשים` : n < 24 ? "לפני שנה" : n < 36 ? "לפני שנתיים" : `לפני ${Math.floor(n / 12)} שנים`);
/** How much of it, or how long ago, in as few words as a column has room for. */
export function sizeOf(sign: Sign, d: Depth): string {
  const late = (x: Depth["other"]) => (x ? (x.days >= 180 ? "180 יום ומעלה" : `עד ${x.days + 29} יום`) : "");
  const owes = (x: Depth["owed"]) => (x?.amount ? `${nis(x.amount)} היום` : x ? "היום" : "");
  switch (sign) {
    case "ret":
      return d.returns?.months ? months(d.returns.months) : "אזהרה מהבנק";
    case "arrm":
      return late(d.home);
    case "arr":
      return owes(d.owed) || late(d.other);
    case "morta":
      return owes(d.owedHome);
    case "enf":
      return !d.files ? "" : d.files.count === null ? "מוגבל באמצעים" : d.files.count > 1 ? `${d.files.count} תיקים` : d.files.amount ? nis(d.files.amount) : "תיק אחד";
    case "enfc":
      return ago(d.closed?.since) || (d.closed && d.closed.count > 1 ? `${d.closed.count} תיקים` : "");
    case "ins":
      return d.proceeding ? "פתוח" : ago(d.discharged?.since) || "נסגר";
    case "low":
      return d.claims?.lost ? `${nis(d.claims.lost)} נמחקו` : ago(d.claims?.since);
    case "res":
      return d.barred?.severe ? "חמור" : "היום";
    case "resx":
      return ago(d.unbarred?.since);
  }
}

const TITLES: Record<LayerId, string> = { now: "היום", year: "השנה האחרונה", past: "לפני יותר משנה", load: "עומס ההחזר", home: "הנכס", age: "הגיל" };
const MOOD: Record<HealthLevel, Mood> = { unknown: "unknown", ok: "good", explain: "care", mixed: "care", problem: "bad", insolvency: "bad" };

export function healthOf(o: HealthAsk): Health {
  const r = recordOf(o.analysis);
  const depth = depthOf(r);
  const own = levelOf(r);
  // THE SHOWN LEVEL, by size where the level of the facts is one for all sizes. (The prices and the choice of bank or not stay on
  // the facts' own level: tiers.ts.) A mortgage half a year late, or late in half the year, and lately, is no "על הגבול"; and one
  // badly late before the last year is a thing a bank asks about.
  const bad = depth.home && (depth.home.days >= 180 || depth.home.deep >= 6) && (depth.home.since ?? 0) <= 6;
  const level: HealthLevel = (own === "mixed" || own === "explain") && bad ? "problem" : own === "ok" && depth.homePast ? "explain" : own;
  const route = routeOf(r);
  const known = level !== "unknown";
  const today = o.today ?? new Date();
  const reasons = r.facts.map((f) => ({ layer: f.layer, x: reasonOf(f, r, today) }));
  const of = (layer: Layer) => reasons.filter((q) => q.layer === layer).map((q) => q.x).sort(inOrder);
  const owes = r.facts.some((f) => ["overdue", "overdueHome", "handled"].includes(f.kind));
  const CLEAR: Record<Layer, string> = { now: "אין פיגור, תיק פתוח או הגבלה", year: owes ? "לא מופיעים חודשים קודמים של פיגור" : "בלי פיגורים ובלי החזרות", past: "לא מופיע רישום ישן" };
  const conduct: HealthLayer[] = (["now", "year", "past"] as const).map((id) => {
    const rs = of(id);
    const worst = rs.reduce((w, x) => worse(w, x.weight), "ok" as HealthLevel);
    return { id, title: TITLES[id], mood: known ? MOOD[worst] : "unknown", say: !known ? "אין דוח אשראי" : rs.length ? rs.map((x) => x.title).join(", ") : CLEAR[id], reasons: rs };
  });

  const { load, home } = o;
  const loadMood: Mood = !load ? "unknown" : load.all > LOAD_FULL || (load.bank ?? 0) > LOAD_FULL ? "bad" : load.all > LOAD_EASY ? "care" : "good";
  const loadSay = !load
    ? "חסרה הכנסה"
    : (load.bank ?? 0) > LOAD_FULL
      ? `כל ההחזרים היום הם ${pct(load.all)} מההכנסה. בחישוב של בנק ${pct(load.bank!)}, מעל ${pct(LOAD_FULL)}: בנק לא ייתן אשראי שלא מוריד את ההחזר`
      : load.all > LOAD_FULL
        ? `כל ההחזרים היום הם ${pct(load.all)} מההכנסה. רוב המלווים החוץ בנקאיים עוצרים ב-${pct(LOAD_FULL)}, ולכן צריך להוריד את ההחזר`
        : `כל ההחזרים היום הם ${pct(load.all)} מההכנסה`;
  const homeMood: Mood = !home ? "unknown" : home.all > HOME_FULL ? "bad" : home.all > HOME_EASY ? "care" : "good";
  const homeSay = !home ? "חסר שווי נכס" : home.all - home.mortgage < 0.005 ? `המשכנתא היא ${pct(home.mortgage)} משווי הנכס` : home.mortgage < 0.005 ? `ההלוואות הן ${pct(home.all)} משווי הנכס` : `המשכנתא היא ${pct(home.mortgage)} משווי הנכס, ועם ההלוואות ${pct(home.all)}`;
  const { age } = o;
  const ageMood: Mood = !age ? "unknown" : age.years >= TERM_EASY ? "good" : age.years >= TERM_SHORT ? "care" : "bad";
  const ageSay = !age ? "חסר גיל" : age.years >= 30 ? `גיל ${age.age}, אפשר עד 30 שנה` : age.years > 0 ? `גיל ${age.age}, בנק נותן עד ${age.years} שנים` : `גיל ${age.age}, מעל הגיל שבו בנק מסיים משכנתא`;
  const layers: HealthLayer[] = [...conduct, { id: "load", title: TITLES.load, mood: loadMood, say: loadSay, reasons: [] }, { id: "home", title: TITLES.home, mood: homeMood, say: homeSay, reasons: [] }, { id: "age", title: TITLES.age, mood: ageMood, say: ageSay, reasons: [] }];

  const all = reasons.map((q) => q.x).sort(inOrder);
  const heavy = all.filter((x) => x.weight !== "ok");
  const light = all.filter((x) => x.weight === "ok");
  // (Late in the year and late today, on the same side, is one story: the headline tells it once.)
  const open = new Set(heavy.map((x) => x.kind));
  // (And a proceeding is the level's own name.)
  const told = heavy.filter((x) => x.kind !== "insolvency" && !(x.kind === "lateHome" && open.has("overdueHome")) && !(x.kind === "late" && open.has("overdue")));
  const flags = o.analysis?.flags ?? [];
  const notes = (["guaranteed-behaviour", "revolving", "card-rolled", "shopping"] as const)
    .map((id) => (flags.find((f) => f.id === id) as { title?: string } | undefined)?.title)
    .filter((x): x is string => !!x);
  const line = !known
    ? "גררו דוח אשראי כדי לראות איך הלקוח מתנהל"
    : level === "insolvency" && !told.length
      ? "אשראי חדש רק באישור הנאמן או בית המשפט"
      : !heavy.length && depth.homePast
      ? "פיגור של 90 יום ומעלה במשכנתא לפני יותר משנה"
      : heavy.length
      ? told.slice(0, 2).map((x) => x.title).join(", ") + (told.length > 3 ? ` ועוד ${told.length - 2} סיבות` : told.length > 2 ? " ועוד סיבה אחת" : "")
      : loadMood === "bad"
        ? `${pct(load!.all)} מההכנסה, הדוח תקין`
        : light.length
          ? "רישומים קלים או ישנים בלבד"
          : notes[0] ?? "לא נמצאו בדוח סימנים שמפריעים לבנק";

  const later = settled(r.facts);
  const next = levelOfFacts(later);
  const after = own === "problem" && RANK[next] < RANK.problem ? `אחרי שמסדירים את מה שפתוח היום, הרמה תהיה "${LEVEL_WORDS[next]}". הדוח מתעדכן רק אחרי שהמלווה מדווח.` : null;
  const oldest = r.reports.map((x) => x.on).filter((d): d is Date => !!d).sort((a, b) => Number(a) - Number(b))[0] ?? null;
  const stale = !!oldest && (Number(today) - Number(oldest)) / 86_400_000 > STALE_DAYS;
  const todo: Health["todo"] = [
    ...(known && !r.dated ? [{ text: "לא נקרא תאריך הדוח: לבדוק שהוא עדכני" }] : []),
    ...(stale ? [{ text: `הדוח מ-${dd(oldest!)}: להוציא דוח חדש לפני הפנייה` }] : []),
    ...all.flatMap((x) => (x.ask ? [{ text: x.ask }] : [])),
    ...(!known ? [{ text: "להוציא דוח אשראי" }] : []),
    ...(!load ? [{ text: "להזין הכנסה", field: "income" as const }] : []),
    ...(!home ? [{ text: "להזין שווי נכס", field: "propertyValue" as const }] : []),
    ...(!age ? [{ text: "להזין את גיל הלווה הצעיר", field: "age" as const }] : []),
  ];
  // (A report in order under payments the client cannot carry: the word on the client is the payments'.)
  const word = level === "ok" && loadMood === "bad" ? "יחס החזר גבוה" : LEVEL_WORDS[level];
  return { level, word, line, means: meansOf(r, route), route, layers, todo, after, notes, strip: r.strip, open: openOf(depth), depth, problems: r.signs.map((sign) => ({ sign, word: SHORT[sign], size: sizeOf(sign, depthOf(r)) })), asOf: r.asOf && r.dated ? dd(r.asOf) : null, stale };
}
