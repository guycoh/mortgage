// WHAT A DEAL IS CALLED: its lien in the office's words, and those that refuse it, by the reason that stops them. Nothing is solved or
// priced here.

import type { MixTaker, Proposal } from "./types";

/**
 * THE LIEN, in the office's words (owner, 2026-12-24: "are we not showing דרגה ראשונה דרגה שנייה now?"): in place of the mortgage or as
 * the only loan on a home it is the first, behind a mortgage that stays at another lender the second. The bank that holds the
 * mortgage lends more on the lien it has already.
 */
export const lienOf = (p: Proposal): { short: string; full: string } => {
  const same = (x: string) => ({ short: x, full: x });
  if (p.onFreeProperty) return { short: "דרגה ראשונה", full: p.twoLenders ? "דרגה ראשונה על כל נכס" : "דרגה ראשונה על הנכס הנוסף" };
  if (p.twoLenders) return { short: "ראשונה ושנייה", full: "דרגה ראשונה ושנייה" };
  return same(p.structure === "secondLien" ? "דרגה שנייה" : "דרגה ראשונה");
};
const pc = (x: number) => `${Math.round(100 * x)}%`;
const short = (name: string) => name.replace(/^ה?בנק ה?/, "").replace(/ טפחות$/, "");
/** One reason to say no, and whose it is; `shares`: each one's payment out of the income, the nearest to its limit first. */
export type Refusal = { key: string; names: string[]; shares: (string | null)[] | null; who: string; why: string };
/** Those that do not take a mix, by the reason that stops them: the banks and then the others. */
export function groupsOf(no: MixTaker[]): Refusal[] {
  const out: Refusal[] = [];
  const count = (xs: MixTaker[], bank: boolean) => (xs.length <= 2 ? xs.map((x) => short(x.name)).join(", ") : bank ? `${xs.length} בנקים` : `${xs.length} חוץ בנקאיים`);
  for (const bank of [true, false]) {
    const mine = no.filter((t) => (t.kind === "bank") === bank);
    const by = new Map<string, MixTaker[]>();
    // (What is in the client's report stops each at its own thing: said one by one, and together where they are many.)
    const many = new Set(mine.filter((t) => t.stop === "record").map((t) => t.why)).size > 4;
    for (const t of mine) {
      const k = t.stop === "record" && !many ? `record:${t.why}` : t.stop ?? "other";
      by.set(k, [...(by.get(k) ?? []), t]);
    }
    for (const [stop, xs] of Array.from(by).sort((a, b) => b[1].length - a[1].length)) {
      const loads = xs.map((t) => t.load ?? 0).filter((x) => x > 0);
      const caps = xs.map((t) => t.cap);
      // (Just over the limit is said to the tenth: "50%, and the limit is 50%" is no reason.)
      const near = xs.some((t) => t.load && t.load > t.cap && pc(t.load) === pc(t.cap));
      const over = (x: number) => (near ? `${(100 * x).toFixed(1).replace(/\.0$/, "")}%` : pc(x));
      const range = (ys: number[], say: (x: number) => string) => {
        const [lo, hi] = [say(Math.min(...ys)), say(Math.max(...ys))];
        return lo === hi ? lo : `${lo} עד ${hi}`;
      };
      const same = new Set(xs.map((t) => t.why)).size === 1 ? xs[0].why : null;
      const why =
        stop === "load" && loads.length
          ? `ההחזר ${range(loads, over)} מההכנסה, והגבול ${range(caps, pc)}`
          : same ?? ({ share: "שיעור המימון גבוה מהמותר אצלם", sum: "סכום ההלוואה מחוץ לתחום שלהם", age: "הגיל או התקופה", record: "לא מקבלים לקוח עם דוח כזה", other: "לא נותנים תמהיל כזה" } as Record<string, string>)[stop];
      const by = [...xs].sort((a, b) => (a.load ?? 0) - (b.load ?? 0));
      out.push({ key: `${bank}-${stop}`, names: by.map((t) => t.name), shares: stop === "load" ? by.map((t) => (t.load ? over(t.load) : null)) : null, who: count(xs, bank), why: why ?? "" });
    }
  }
  return out;
}
