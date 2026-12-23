// A PAGE OF THE CLIENT'S DOCUMENT, AS ITS OWN LAYOUT.
//
// The sheet that follows the file on /aa111test is drawn from the text positions
// the reader extracts anyway: every word is a bar where it is printed, and no
// word can be read. So the page the advisor sees being read is the client's own,
// and a debt can be shown leaving the line it is printed on.

import type { RawPage } from "@/lib/credit-parser/types";

/** Page units: A4 in PDF points. Any other size is fitted to it. */
export const PW = 595;
export const PH = 842;

/** One printed line: where it starts, where it ends, its baseline from the top. */
export type Line = { x: number; y: number; w: number; text: string };
export type Paper = { words: string; figures: string; lines: Line[] };

const n1 = (v: number) => Math.round(v * 10) / 10;
const bar = (x: number, y: number, w: number, h = 5.4) => `M${n1(x)} ${n1(y - h)}h${n1(w)}v${h}h${n1(-w)}z`;

export function paperOf(page: RawPage): Paper {
  // the page is as wide as what is printed on it. A few letters carry a stray
  // item of thousands of points, which would squeeze the rest to one edge.
  const printed = page.items.filter((i) => i.str.trim() && i.w > 0);
  const reach = (v: number[]) => {
    const up = v.sort((a, b) => a - b);
    const most = up[Math.floor((up.length - 1) * 0.97)] ?? 0;
    return Math.min(up[up.length - 1] ?? 0, most * 1.25);
  };
  const right = Math.max(PW, reach(printed.map((i) => i.x + i.w)) + 24);
  const top = Math.max(PH, reach(printed.map((i) => i.y)) + 30);
  const kx = PW / right;
  const ky = PH / top;

  const rows = new Map<number, { x: number; w: number; str: string }[]>();
  for (const i of printed) {
    if (i.x < 0 || i.x + i.w > right) continue;
    const y = Math.round(((top - i.y) * ky) / 3) * 3;
    if (y < 8 || y > PH - 4) continue;
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push({ x: i.x * kx, w: i.w * kx, str: i.str });
  }

  let words = "";
  let figures = "";
  const lines: Line[] = [];
  Array.from(rows.entries())
    .sort((a, b) => a[0] - b[0])
    .forEach(([y, items]) => {
      items.sort((a, b) => a.x - b.x);
      let run: { x: number; end: number; num: boolean } | null = null;
      const flush = () => {
        if (!run) return;
        const d = bar(run.x, y, Math.max(2, run.end - run.x));
        if (run.num) figures += d;
        else words += d;
      };
      for (const i of items) {
        const num = /\d/.test(i.str);
        if (run && run.num === num && i.x - run.end < 5) run.end = Math.max(run.end, i.x + i.w);
        else {
          flush();
          run = { x: i.x, end: i.x + i.w, num };
        }
      }
      flush();
      const x = items[0].x;
      const end = Math.min(PW - 14, Math.max(...items.map((i) => i.x + i.w)));
      lines.push({ x, y, w: Math.max(4, end - x), text: items.map((i) => i.str).join(" ") });
    });
  return { words, figures, lines };
}

/** The fullest `max` pages of a long document, in its own order. */
export function sample(pages: Paper[], max: number): Paper[] {
  if (pages.length <= max) return pages;
  const full = [...pages].sort((a, b) => b.lines.length - a.lines.length).slice(0, max);
  return pages.filter((p) => full.includes(p));
}

/**
 * Where each debt is printed: the page that shows most of the balances, and a
 * line on it for every debt. One whose balance is not printed there as such
 * (a sum the reader derived, a page that is not shown) takes a free line.
 */
export function printedAt(papers: Paper[], amounts: number[]): { page: number; hits: number; lines: Line[] } {
  const said = amounts.map((a) => Math.round(a).toLocaleString("en-US"));
  const find = (p: Paper) => {
    const used = new Set<number>();
    return said.map((s) => {
      if (s.length < 3) return null;
      // the balance is printed more than once; a line of its own, clear of the others
      const clear = (l: Line) => !Array.from(used).some((u) => Math.abs(p.lines[u].y - l.y) < 12);
      const at = p.lines.findIndex((l, i) => !used.has(i) && l.text.includes(s) && clear(l));
      if (at < 0) return null;
      used.add(at);
      return p.lines[at];
    });
  };
  let page = 0;
  let best: (Line | null)[] = [];
  let hits = -1;
  papers.forEach((p, i) => {
    const f = find(p);
    const n = f.filter(Boolean).length;
    if (n > hits) [page, best, hits] = [i, f, n];
  });
  // the free lines keep clear of the ones already found, and of each other
  const need = best.filter((l) => !l).length;
  const kept = best.filter((l): l is Line => !!l).map((l) => l.y);
  const all = [...(papers[page]?.lines ?? [])].filter((l) => l.w > PW * 0.18);
  let free: Line[] = [];
  for (const gap of [22, 17, 13]) {
    const ys = [...kept];
    free = all.filter((l) => {
      if (ys.some((y) => Math.abs(y - l.y) < gap)) return false;
      ys.push(l.y);
      return true;
    });
    if (free.length >= need) break;
  }
  let k = 0;
  return {
    page,
    hits: Math.max(0, hits),
    lines: said.map((_, i) => {
      const hit = best[i];
      if (hit) return hit;
      const j = Math.floor(((k++ + 0.5) * free.length) / Math.max(need, 1));
      return (free.length >= need ? free[Math.min(j, free.length - 1)] : undefined) ?? { x: 60, y: 200 + ((i * 23) % 520), w: PW - 120, text: "" };
    }),
  };
}

/* ------------------------------------------------------------ the blank ones */
/** A document nobody has dropped yet: a heading, the client's lines, a table. */
function blank(seed: number, rows: number, cols: number[]): Paper {
  let words = "";
  let figures = "";
  const lines: Line[] = [];
  const r = (i: number) => {
    const v = Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };
  const end = PW - 54;
  words += bar(end - 190, 84, 190, 13);
  for (let i = 0; i < 3; i++) words += bar(end - (120 + r(i) * 90), 118 + i * 17, 120 + r(i) * 90, 6);
  figures += bar(54, 84, 84, 7);
  const y0 = 214;
  const step = Math.min(38, (PH - y0 - 70) / rows);
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * step;
    let x = end;
    cols.forEach((c, j) => {
      const w = c * (0.55 + r(i * 7 + j) * 0.4);
      const d = bar(x - w, y, w, 7);
      if (j === 0) words += d;
      else figures += d;
      x -= c + 14;
    });
    lines.push({ x: 54, y, w: end - 54, text: "" });
  }
  return { words, figures, lines };
}

export const BLANK: Paper[] = [
  blank(3, 15, [150, 78, 64, 64, 64]),
  blank(8, 12, [120, 96, 96, 96]),
  blank(5, 16, [170, 70, 70, 100]),
  blank(11, 13, [130, 60, 60, 60, 80]),
];
