// WHO FLIES WHERE. Each new debt's own share of the band, and the line of the
// client's document it is printed on. Arithmetic only: the two stages that draw
// it (scene.ts in 3D, flat.ts without a graphics card) read the same plan.

import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { bandOf } from "./mixflow";
import { BLANK, printedAt, type Line, type Paper } from "./paper";

/** Debts drawn in flight. The rest are slivers the band shows when it opens. */
const MOST = 40;

/** `a` and `b`: where the debt starts and ends on the band, 0..1 from its start edge. */
export type Debt = { path: number; amount: number; a: number; b: number; line: Line };
/** One document: the page its debts are on, and those debts from the top down. */
export type Sheet = { pages: Paper[]; page: Paper; debts: Debt[] };

export function planFlight(rows: ImportedLoan[], known: Set<string>, papers: (Paper[] | null)[]): Sheet[] | null {
  const segs = bandOf(rows);
  const total = segs.reduce((s, x) => s + x.amount, 0);
  if (!total) return null;

  const fresh: Omit<Debt, "line">[] = [];
  let start = 0;
  for (const seg of segs) {
    let at = start;
    rows
      .filter((r) => r.path_id === seg.path && Number(r.amount) > 0)
      // what was on the board keeps its place, the new debts come after it
      .sort((a, b) => Number(known.has(b.id)) - Number(known.has(a.id)) || Number(b.amount) - Number(a.amount))
      .forEach((r) => {
        const amount = Number(r.amount);
        if (!known.has(r.id)) fresh.push({ path: seg.path, amount, a: at / total, b: Math.min(1, (at + amount) / total) });
        at += amount;
      });
    start += seg.amount;
  }
  const fly = fresh.sort((x, y) => y.amount - x.amount).slice(0, MOST);
  if (!fly.length) return null;

  // which document each is printed in; one the reader derived goes with the first
  const docs = papers.map((p) => p ?? []);
  const owner = fly.map((f) => {
    const said = Math.round(f.amount).toLocaleString("en-US");
    return Math.max(0, docs.findIndex((ps) => ps.some((p) => p.lines.some((l) => l.text.includes(said)))));
  });
  return docs.map((own, i) => {
    const mine = fly.filter((_, k) => owner[k] === i);
    const pages = own.length ? own : BLANK;
    const at = printedAt(pages, mine.map((f) => f.amount));
    return {
      pages,
      page: pages[at.page],
      debts: mine.map((f, k) => ({ ...f, line: at.lines[k] })).sort((x, y) => x.line.y - y.line.y),
    };
  });
}
