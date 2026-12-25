// WHO WILL TAKE THIS CLIENT (owner, 2026-12-24: "the point, at the moment, is not to guide the customer on how to improve his
// state, it is to evaluate at which גוף he will be accepted, בנקאי, חוץ בנקאי, and which of them, because some of them allow
// more than others"). The health panel's answer, lender by lender and problem by problem.
//
// Nothing is decided here. A lender's row is the one the גופי מימון list shows (index.ts bankFitOf), so the panel, the list
// and the mixes can never tell three stories: the engine asks each lender for three things (the mortgage alone, everything
// at one lender, the loans behind the mortgage), and here a lender is said once, by the best of its answers.

import { BALLOON_MONTHS, balloonsFor, bookOf, type BalloonDeal, type BalloonFacts } from "./balloon";
import { BALLOON_TERMS } from "./balloon-book";
import { toneOf, toneOfAccept, type Tone } from "./match";
import type { Depth, Sign } from "./record";
import { BALLOON, type OpenSign } from "./tolerance";
import type { BankFit, LenderRow, MarkView } from "./types";

export type TakerTone = Tone | "no";
export type Taker = {
  name: string;
  kind: LenderRow["kind"];
  tone: TakerTone;
  /** It lends only behind the mortgage that stays: it refused the rest. */
  behind: boolean;
  /** The client's bank today. */
  own: boolean;
  /** Why not. null on one that takes the client. */
  why: string | null;
  /** The refusal is over the client's record, and not over the home, the sum, the age or the income. */
  record: boolean;
  /** Its answer by the report alone, whatever stopped it. null: it has none (a clean client). */
  report: Tone | null;
  /** Each problem at this lender. Empty for a client with none. */
  marks: MarkView[];
  /** What it says it takes, where this client meets it or is past it: the one past first. */
  limits: { say: string; past: boolean }[];
  /** What is behind the client's back and still makes it no sure thing here. */
  was?: string;
  /** Nothing is known of it with such a client. */
  unsure?: true;
};
export type Takers = {
  banks: Taker[];
  others: Taker[];
  /** Lenders of a short loan on the home, for a client with something open that no mortgage takes. Empty for the rest. */
  balloons: Taker[];
  /** The client's problems, the one that shuts the most lenders first. */
  signs: Sign[];
};

export const RANK: Record<TakerTone, number> = { high: 0, mid: 1, maybe: 2, low: 3, no: 4 };
/** A refusal that is about the client's record reads so (tiers.ts lenderFit, policies.ts, index.ts bankFitOf). */
const ABOUT_HOME = /^(?:שיעור מימון|הלוואה (?:מינימלית|מרבית)|שווי נכס|גיל |תקופה |משכנתא לגיל|מסלול אחד|יחס |התיק נקבע כחוץ בנקאי|לא נותרה הכנסה פנויה|שיעור המימון |לא נכנס בשעבוד שני מאחורי|החזר |ההחזר הנמוך ביותר |בתמהיל כזה |לא נותן תמהיל כזה|מלווה בפריים |מלווה רק מאחורי )/;

function limitsOf(r: LenderRow): Taker["limits"] {
  const out = new Map<string, boolean>();
  if (r.accept?.over) out.set(r.accept.over, true);
  for (const m of r.marks ?? []) if (m.limit && !out.has(m.limit)) out.set(m.limit, !!m.past);
  return Array.from(out, ([say, past]) => ({ say, past })).sort((a, b) => Number(b.past) - Number(a.past));
}

/**
 * What a balloon's lender says of the home, by the terms the balloons themselves are built on (balloon-book.ts, and the book under it):
 * in place of the mortgage or behind it, whichever it lends. null: the home holds it.
 */
const BRIDGE_ROW: Record<string, string> = { "IBI קוואלטי": "IBI" };
function homeStops(name: string, fit: BankFit): string | null {
  if (!fit.home) return null;
  const { value, all, mortgage } = fit.home;
  const rows = BALLOON_TERMS.filter((t) => t.lender === name && (t.lien === "first" || mortgage)).map((t) => {
    const b = bookOf(t);
    return { min: t.minValue ?? b?.minValue ?? 0, ltv: Math.max(t.ltv ?? b?.ltv ?? 65, t.part ? 0 : t.fullLtv ?? 0) };
  });
  const why = rows.map((r) => (value < r.min ? `שווי נכס מינימלי ${nis(r.min)}` : 100 * all > r.ltv + 0.05 ? `שיעור מימון ${Math.round(100 * all)}%, מעל ${r.ltv}%` : null));
  return !why.length || why.some((x) => x === null) ? null : why[0];
}
const nis = (x: number) => `₪${Math.round(x).toLocaleString("en-US")}`;

/** Who gives a balloon to a client with these open today: the answer to the one it takes least well, inside what it lends on a home. */
function balloonsOf(fit: BankFit, open: OpenSign[], words: Map<string, string>, depth: Depth | undefined, facts: BalloonFacts | null): Taker[] {
  if (!open.length) return [];
  // (With the client's figures typed the balloons are worked out: a lender gives here where one of its own is given there, and only there.)
  const deals = new Map<string, BalloonDeal[]>();
  if (facts) for (const months of BALLOON_MONTHS) for (const s of balloonsFor(facts, { months })) for (const d of s.list) deals.set(d.lender, [...(deals.get(d.lender) ?? []), d]);
  const out: Taker[] = [];
  for (const [name, takes] of Object.entries(BALLOON)) {
    const said = open.map((s) => ({ s, x: takes[s] }));
    // (One that said nothing of any of them is no answer.)
    if (said.every((q) => !q.x)) continue;
    const tones = said.map(({ x }): TakerTone => (!x ? "maybe" : x.as === "yes" ? (x.firm ? "high" : "mid") : x.firm ? "mid" : "maybe"));
    // (What it says with a figure in it is held to the client's own: tolerance.ts Tolerance.most.)
    const over = said.find(({ x }) => (x?.most?.home !== undefined && !!fit.home && fit.home.all > x.most.home + 0.0005) || (x?.most?.days !== undefined && (depth?.owedHome?.days ?? 0) >= x.most.days))?.x;
    const mine = (deals.get(name) ?? []).slice().sort((a, b) => RANK[a.tone] - RANK[b.tone]);
    const stop = mine.length ? (mine[0].tone === "no" ? mine[0].why ?? "לא נותן ללקוח כזה" : null) : homeStops(name, fit) ?? over?.say ?? null;
    const listed = fit.bridges.some((b) => b.name === (BRIDGE_ROW[name] ?? name));
    // (With no value typed nobody can say that the home holds it.)
    const worst = tones.reduce((a, b) => (RANK[b] > RANK[a] ? b : a));
    const tone: TakerTone = stop ? "no" : mine.length ? mine[0].tone : (!fit.home || !listed) && RANK[worst] < RANK.maybe ? "maybe" : worst;
    const p = { high: 0.7, mid: 0.5, maybe: 0.4, low: 0.2, no: 0 };
    out.push({
      name, kind: "nonbank", tone, behind: false, own: false, why: stop && `בלון: ${stop}`, record: false, report: null,
      marks: said.map(({ s }, i) => ({ sign: s, word: words.get(s) ?? "", p: p[tones[i]], thin: tones[i] === "maybe" })),
      limits: Array.from(new Set(said.flatMap(({ x }) => (x ? [x.say] : [])))).map((say) => ({ say, past: false })),
    });
  }
  return out.map((x, i) => ({ x, i })).sort((a, b) => RANK[a.x.tone] - RANK[b.x.tone] || a.i - b.i).map((q) => q.x);
}

/** Bank or not, in one sentence, by the answers themselves: it can say nothing the table does not. */
const BANK_SAYS: Record<TakerTone, string> = {
  high: "בנק מקבל לקוח כזה.",
  mid: "חלק מהבנקים מקבלים לקוח כזה.",
  maybe: "לא ידוע אם בנק יאשר לקוח כזה.",
  low: "בנק כמעט לא מקבל לקוח כזה.",
  no: "בנק בדרך כלל לא מקבל לקוח כזה.",
};
const OTHERS_SAY: Record<TakerTone, string> = {
  high: "יש מלווים חוץ בנקאיים שמקבלים.",
  mid: "חלק מהמלווים החוץ בנקאיים מקבלים.",
  maybe: "לא ידוע אם מלווה חוץ בנקאי יאשר.",
  low: "גם מלווה חוץ בנקאי כמעט לא מקבל.",
  no: "גם מלווה חוץ בנקאי לא מקבל.",
};
/** What stops a whole side that refuses, where it is not the client's record: the home, the sum, the age or the income. */
const CAUSES: [RegExp, string][] = [
  [/^התיק נקבע כחוץ בנקאי/, ""],
  [/^שיעור מימון|^שיעור המימון/, "שיעור המימון"],
  [/^שווי נכס/, "שווי הנכס"],
  [/^הלוואה (?:מינימלית|מרבית)/, "סכום ההלוואה"],
  [/^גיל |^משכנתא לגיל|^תקופה /, "הגיל"],
  [/הכנסה פנויה|^יחס |^ההחזר הנמוך ביותר |^בתמהיל כזה /, "ההכנסה"],
];
export function stoppedBy(xs: Taker[]): string | null {
  if (!xs.length || xs.some((x) => x.tone !== "no" || x.record)) return null;
  // (The commonest of them.)
  const count = new Map<string, number>();
  for (const x of xs) {
    const c = CAUSES.find(([r]) => r.test(x.why ?? ""));
    if (c) count.set(c[1], (count.get(c[1]) ?? 0) + 1);
  }
  return Array.from(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
/** The whole side takes such a report badly, or part of it does: then the home or the income is not all that stands in the way. */
const weak = (xs: Taker[]): "all" | "some" | null => (xs.length && xs.every((x) => x.report === "low") ? "all" : xs.some((x) => x.report === "low") ? "some" : null);
export function sentenceOf(t: Takers): string {
  const best = (xs: Taker[]) => xs[0]?.tone ?? "no";
  const [bank, other] = [best(t.banks), best(t.others)];
  const [homeB, homeO] = [stoppedBy(t.banks), stoppedBy(t.others)];
  const balloon = t.balloons.some((x) => x.tone !== "no");
  const bankSays = homeB === "" ? "התיק נקבע כחוץ בנקאי." : homeB ? (weak(t.banks) === "all" ? `בנק כמעט לא מקבל לקוח כזה, וגם ${homeB} עוצר.` : weak(t.banks) ? `בבנק עוצר ${homeB}.` : `בבנק עוצר ${homeB}, ולא הדוח.`) : BANK_SAYS[bank];
  if (bank === "no" && other === "no") {
    if (homeB && homeO && (weak(t.banks) || weak(t.others))) return `${bankSays} ${homeB === homeO ? "גם אצל מלווה חוץ בנקאי" : `אצל מלווה חוץ בנקאי עוצר ${homeO}`}.${balloon ? " יש מי שנותן בלון." : ""}`;
    if (homeB && homeO) return homeB === homeO ? `מה שעוצר כאן הוא ${homeB}, ולא הדוח.` : `בבנק עוצר ${homeB}, ואצל מלווה חוץ בנקאי ${homeO}. לא הדוח.`;
    if (homeO) return `${bankSays} אצל מלווה חוץ בנקאי עוצר ${homeO}.${balloon ? " יש מי שנותן בלון." : ""}`;
    return balloon ? "אף מלווה לא נותן משכנתא במצב הזה. יש מי שנותן בלון." : "אף מלווה שאנחנו מכירים לא מקבל לקוח כזה.";
  }
  // (A bank that takes the client, and nobody outside: the second half would be no news.)
  if (bank === "high" && (other === "low" || other === "no")) return BANK_SAYS.high;
  const otherSays = homeO ? `אצל מלווה חוץ בנקאי עוצר ${homeO}.` : OTHERS_SAY[other];
  // ("גם" only after a bank that says no too.)
  return `${bankSays} ${(bank === "low" || bank === "no") && homeB === null ? otherSays : otherSays.replace(/^גם /, "")}${balloon && (other === "maybe" || other === "low") ? " יש גם מי שנותן בלון." : ""}`;
}

/** A lender of whom too little is known to say more than אולי, on every one of the client's problems. */
export const isVague = (t: Taker) => t.tone === "maybe" && !t.own && (t.unsure || (!t.limits.length && t.marks.every((m) => m.thin)));

export function takersOf(fit: BankFit, open: OpenSign[] = [], depth?: Depth, facts: BalloonFacts | null = null): Takers {
  const by = new Map<string, Taker>();
  const see = (rows: LenderRow[], behind: boolean) => {
    for (const r of rows) {
      // (A lender for the third age is another product, with its own table.)
      if (r.senior) continue;
      // (Left out for want of knowing, and over nothing else: that is אולי.)
      const tone: TakerTone = r.ok ? toneOf(r) : r.unsure ? "maybe" : "no";
      const at: Taker = { name: r.name, kind: r.kind, tone, behind, own: !!r.own, why: tone === "no" ? r.why : null, record: tone === "no" && !ABOUT_HOME.test(r.why ?? ""), report: r.accept ? toneOfAccept(r.accept) : null, marks: r.marks ?? [], limits: limitsOf(r), ...(r.accept?.was ? { was: r.accept.was } : {}), ...(!r.ok && r.unsure ? { unsure: true as const } : {}) };
      const had = by.get(r.name);
      if (!had || RANK[tone] < RANK[had.tone]) by.set(r.name, { ...at, own: at.own || !!had?.own, /* (Only behind: it refused the rest.) */ behind: behind && (!had || had.tone === "no") });
      else if (at.own) had.own = true;
    }
  };
  if (fit.whole) see(fit.whole.rows, false);
  // (And on the client's other property, where a mix can stand.)
  if (fit.free) see(fit.free.rows, false);
  see([...fit.banks, ...fit.lenders.first], false);
  see([...fit.behind, ...fit.lenders.second], true);
  const all = Array.from(by.values());
  // The order among those alike is the list's own (match.ts), kept by a stable sort.
  const order = (xs: Taker[]) => xs.map((x, i) => ({ x, i })).sort((a, b) => RANK[a.x.tone] - RANK[b.x.tone] || a.i - b.i).map((q) => q.x);
  const hard = new Map<Sign, number>();
  for (const t of all) for (const m of t.marks) hard.set(m.sign as Sign, (hard.get(m.sign as Sign) ?? 0) + m.p);
  return {
    banks: order(all.filter((t) => t.kind === "bank")),
    others: order(all.filter((t) => t.kind !== "bank")),
    balloons: balloonsOf(fit, open, new Map(all.flatMap((t) => t.marks.map((m) => [m.sign, m.word] as const))), depth, facts),
    signs: Array.from(hard).sort((a, b) => a[1] - b[1]).map(([s]) => s),
  };
}

/** One side of the question in a word: the best answer on it, and who gives it. */
export function sideOf(xs: Taker[]): { tone: TakerTone; names: string[]; more: number } {
  const best = xs[0]?.tone ?? "no";
  const alike = xs.filter((x) => x.tone === best);
  return { tone: best, names: best === "no" ? [] : alike.slice(0, 3).map((x) => x.name), more: best === "no" ? 0 : Math.max(0, alike.length - 3) };
}
