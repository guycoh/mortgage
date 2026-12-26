// WHERE THE MONEY GOES, from today's debts into a proposal's tracks.
//
// The band on the board (Flow.tsx) and the one in the optimizer draw the same
// thing, so the arithmetic lives here once, in shekels, with no drawing in it.

import { ALL_PATH_IDS, owedOnly, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { provenanceOf, type Repays } from "@/app/aa115test/_102/lib/provenance";
import { leftOf } from "@/app/aa115test/_102/lib/refi";

export type Seg = { path: number; amount: number };
/** Money that was in track `from` today and sits in track `to` in the mix.
 *  `kept`: the same debt carried over. Otherwise it was refinanced. */
export type Link = { from: number; to: number; amount: number; kept: boolean };

const amt = (l: ImportedLoan) => Math.max(0, Number(l.amount) || 0);

/** One segment per track, always in the tracks' own order: a track keeps its
 *  place from mix to mix, so two mixes can be compared by eye. */
export function bandOf(rows: ImportedLoan[]): Seg[] {
  const per = new Map<number, number>();
  for (const l of owedOnly(rows)) per.set(l.path_id, (per.get(l.path_id) ?? 0) + amt(l));
  return ALL_PATH_IDS.filter((p) => (per.get(p) ?? 0) > 0).map((p) => ({ path: p, amount: per.get(p)! }));
}

const add = (m: Map<number, number>, k: number, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/** Spread one pool over the other in proportion: money refinanced together is
 *  one sum, and no shekel of it belongs to a particular new tranche. */
function pour(out: Map<number, number>, into: Map<number, number>): Link[] {
  const sum = (m: Map<number, number>) => Array.from(m.values()).reduce((s, v) => s + v, 0);
  const whole = Math.max(sum(out), sum(into));
  if (!whole) return [];
  const links: Link[] = [];
  out.forEach((a, from) =>
    into.forEach((b, to) => {
      const amount = (a * b) / whole;
      if (amount >= 1) links.push({ from, to, amount, kept: false });
    })
  );
  return links;
}

/**
 * The optimizer's own mixes say row by row what was carried over and what was
 * paid off (lib/provenance). A mix the advisor cut by hand does not, so there
 * the money that is in the same track in both is read as having stayed.
 */
export type Money = {
  kept: Link[];
  /** What left each track of today to be refinanced, and what each track of the mix took of new money. */
  out: Map<number, number>;
  into: Map<number, number>;
};
export function moneyOf(rows: ImportedLoan[], today: ImportedLoan[], repays?: Repays | null): Money {
  const now = owedOnly(rows);
  const was = owedOnly(today);
  // (A debt that is neither in the mix nor repaid by it has no strip: its money went nowhere.)
  const prov = provenanceOf(now, was, repays);
  const kept = new Map<string, Link>();
  const out = new Map<number, number>();
  const into = new Map<number, number>();

  if (prov) {
    for (const l of leftOf(now, prov, repays).closed) add(out, l.path_id, amt(l));
    for (const l of now) {
      const p = prov.of.get(l.id);
      if (!p || p.kind === "new") {
        add(into, l.path_id, amt(l));
        continue;
      }
      const same = Math.min(amt(l), amt(p.from));
      const key = `${p.from.path_id}-${l.path_id}`;
      const at = kept.get(key);
      if (at) at.amount += same;
      else kept.set(key, { from: p.from.path_id, to: l.path_id, amount: same, kept: true });
      if (amt(l) > same) add(into, l.path_id, amt(l) - same);
      if (amt(p.from) > same) add(out, p.from.path_id, amt(p.from) - same);
    }
  } else {
    const a = new Map(bandOf(was).map((s) => [s.path, s.amount]));
    const b = new Map(bandOf(now).map((s) => [s.path, s.amount]));
    for (const p of ALL_PATH_IDS) {
      const x = a.get(p) ?? 0;
      const y = b.get(p) ?? 0;
      const same = Math.min(x, y);
      if (same > 0) kept.set(`${p}`, { from: p, to: p, amount: same, kept: true });
      if (x > same) add(out, p, x - same);
      if (y > same) add(into, p, y - same);
    }
  }
  return { kept: Array.from(kept.values()).filter((l) => l.amount >= 1), out, into };
}
export const linksOf = ({ kept, out, into }: Money): Link[] => [...kept, ...pour(out, into)];

export type Ribbon = Link & { a0: number; a1: number; b0: number; b1: number };

/**
 * Each link as a strip from the upper band to the lower one, as fractions of
 * `scale` shekels measured from the start edge. Inside a segment, what was kept
 * lies first and the rest follows in the tracks' order, so strips do not cross
 * more than they must.
 */
export function ribbonsOf(links: Link[], was: Seg[], now: Seg[], scale: number, scaleWas = scale): Ribbon[] {
  const starts = (segs: Seg[]) => {
    let x = 0;
    const m = new Map<number, number>();
    for (const s of segs) {
      m.set(s.path, x);
      x += s.amount;
    }
    return m;
  };
  const A = starts(was);
  const B = starts(now);
  const order = [...links].sort((p, q) => Number(q.kept) - Number(p.kept) || p.from - q.from || p.to - q.to);
  const out: Ribbon[] = [];
  for (const l of order) {
    const a = A.get(l.from);
    const b = B.get(l.to);
    if (a === undefined || b === undefined) continue;
    out.push({ ...l, a0: a / scaleWas, a1: (a + l.amount) / scaleWas, b0: b / scale, b1: (b + l.amount) / scale });
    A.set(l.from, a + l.amount);
    B.set(l.to, b + l.amount);
  }
  return out;
}
