// The mix PDF, page by page.
//
// Who it is for, the rows, what they add up to, the terms and a signature —
// nothing said twice, and nothing boxed: type, space and hairlines, with the
// board's violet kept for the one figure a client looks for. An ordinary mix is one page, so the client signs under
// the figures and under the terms; a long one carries its table over with the
// header repeated, and the closing block is never cut.

import { PDFDocument } from "pdf-lib";
import { A4, Pen, type Assets, type TextStyle } from "./pen";
import { ltr } from "./bidi";
import { wholeShares, type MixDoc, type MixDocRow } from "./doc";
import { FIRM, FOOT, TERMS, TERMS_TITLE } from "./terms";

export type MixPdfInput = {
  doc: MixDoc;
  client: string;
  title: string;
  date: Date;
  /** Print each track's rate. Off by default: the sample document states none. */
  rates: boolean;
  /** How many people sign: 0 leaves the signature out. */
  signers: 0 | 1 | 2;
};

const C = {
  ink: "#1c1c1e",
  ink2: "#3a3d45",
  violet: "#5b54d6",
  deep: "#4f46c8",
  hair: "#e2e3e8",
  rule: "#c9cbd2",
};

const M = 46;
const R = A4.w - M;
const L = M;
const W = R - L;
/** The last baseline a block may use; the footer sits below. */
const FLOOR = A4.h - 52;

/**
 * How tightly the page is set. A mix that would spill a few lines over is set
 * closer before it is given a second page: the figures, the terms and the
 * signature belong on one sheet whenever they can share it.
 */
type Set = { row: number; terms: number; lead: number; sign: number; gap: number; top: number };
const OPEN: Set = { row: 29, terms: 10, lead: 15.4, sign: 56, gap: 34, top: 42 };
const CLOSE: Set = { row: 20, terms: 8.8, lead: 13, sign: 40, gap: 18, top: 30 };
/** From open to close in eight steps; the first with the fewest pages is used. */
const STEPS = 8;
const between = (t: number): Set =>
  (Object.keys(OPEN) as (keyof Set)[]).reduce((o, key) => ({ ...o, [key]: OPEN[key] + (CLOSE[key] - OPEN[key]) * t }), {} as Set);

const int = (n: number) => Math.round(n).toLocaleString("en-US");
const years = (months: number) => {
  const y = months / 12;
  if (y === 1) return "שנה";
  if (y === 2) return "שנתיים";
  // past ten Hebrew counts in the singular: 30 שנה
  return Number.isInteger(y) ? `${y} ${y > 10 ? "שנה" : "שנים"}` : `${y.toFixed(1)} שנים`;
};
const dateOf = (d: Date) => `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;

/** A figure with a smaller, lighter ₪ on its left, the way the board sets money. `x` is its right edge. */
const markOf = (st: TextStyle) => ({ size: st.size * (st.size > 14 ? 0.56 : 0.78), gap: st.size * (st.size > 14 ? 0.14 : 0.2) });
const moneyWidth = (p: Pen, value: string, st: TextStyle) => p.width(value, st) + markOf(st).gap + p.width("₪", { size: markOf(st).size, weight: "medium" });
function money(p: Pen, value: string, x: number, y: number, st: TextStyle, mark: string = C.ink2) {
  const w = p.text(value, x, y, st);
  p.text("₪", x - w - markOf(st).gap, y, { size: markOf(st).size, weight: "medium", color: mark });
  return moneyWidth(p, value, st);
}

/* ---------------------------------------------------------------- blocks */

async function masthead(p: Pen, o: MixPdfInput, assets: Assets, k: Set): Promise<number> {
  const logo = await p.pdf.embedPng(assets.logo);
  const h = 36;
  p.image(logo, R - (h * logo.width) / logo.height, k.top, (h * logo.width) / logo.height, h);
  p.text(dateOf(o.date), L, k.top + 23, { size: 10.5, color: C.ink2 }, "left");

  let y = k.top + 52 + k.gap;
  const name = o.client.trim();
  const title = o.title.trim() || "תמהיל משכנתא";
  const head = name || title;
  const st = p.fit(head, W, { size: 25, weight: "semi", track: -0.015 }, 15);
  p.text(p.clip(head, W, st), R, y, st);
  if (name) {
    y += 21;
    const sub: TextStyle = { size: 13, weight: "medium", color: C.deep };
    p.text(p.clip(title, W, sub), R, y, sub);
  }
  return y + k.gap;
}

/** `gives`: the column that is cut short when the table would not fit. */
type Col = { head: string; cell: (r: MixDocRow) => string; strong?: boolean; gives?: boolean };

/** The rows. Starts a new page when one is full, and repeats its header there. */
function table(p: Pen, o: MixPdfInput, y: number, next: () => number, k: Set): { y: number; lastX: number } {
  const d = o.doc;
  const dash = "—";
  const cols: Col[] = [
    { head: "מסלול", cell: (r) => r.track, strong: true },
    ...(d.rows.some((r) => r.lender) ? [{ head: "גוף מימון", cell: (r: MixDocRow) => r.lender || dash, gives: true }] : []),
    { head: "לוח סילוקין", cell: (r) => r.schedule || dash },
    { head: "סכום", cell: (r) => int(r.amount) },
    { head: "תקופה", cell: (r) => `${r.months} חודשים` },
    ...(d.rows.some((r) => r.grace) ? [{ head: "גרייס", cell: (r: MixDocRow) => r.grace || dash }] : []),
    ...(o.rates ? [{ head: "ריבית", cell: (r: MixDocRow) => (r.grant ? dash : ltr(`${r.rate.toFixed(2)}%`)) }] : []),
    { head: "החזר ראשון", cell: (r) => (r.grant ? dash : int(r.first)) },
    { head: "החזר לשקל", cell: (r) => (r.grant || !r.perShekel ? dash : r.perShekel.toFixed(2)) },
  ];

  // Columns take what their content needs and share the rest; a crowded table
  // steps its type down before it would ever cut a figure; only a lender's name
  // is cut, and only past what any lender is called.
  const DOT = 12;
  const measure = (size: number) => cols.map((c, i) =>
      Math.max(
        p.width(c.head, { size: size - 1, weight: "semi" }),
        ...d.rows.map((r) => Math.min(c.gives ? 110 : W, p.width(c.cell(r), { size, weight: c.strong ? "semi" : "regular" }) + (i === 0 ? DOT : 0)))
      )
    );
  const fits = (w: number[]) => w.reduce((s, v) => s + v, 0) + 11 * (cols.length - 1) <= W;
  let size = 11;
  let natural = measure(size);
  while (!fits(natural) && size > 7.5) natural = measure((size -= 0.5));
  if (!fits(natural)) {
    const over = natural.reduce((s, v) => s + v, 0) + 11 * (cols.length - 1) - W;
    const give = cols.findIndex((c) => c.gives);
    if (give >= 0) natural[give] = Math.max(34, natural[give] - over);
  }
  const spare = Math.max(0, W - natural.reduce((s, w) => s + w, 0)) / Math.max(1, cols.length - 1);
  const right = cols.map((_, i) => R - natural.slice(0, i).reduce((s, w) => s + w + spare, 0));
  const ROW = k.row;

  const header = (top: number) => {
    cols.forEach((c, i) => p.text(c.head, right[i], top + 10, { size: size - 1, weight: "semi", color: C.ink2 }));
    p.line(L, top + 18, R, top + 18, C.rule, 0.8);
    return top + 18;
  };

  y = header(y);
  const families = d.rows.some((r) => r.family === "loan") && d.rows.some((r) => r.family === "mortgage");
  let family = "";
  d.rows.forEach((r, i) => {
    const opens = families && r.family !== family;
    const lastRow = i === d.rows.length - 1;
    if (y + ROW * (opens ? 2 : 1) > FLOOR) y = header(next());
    if (opens) {
      family = r.family;
      p.text(r.family === "loan" ? "הלוואות" : "משכנתא", R, y + ROW * 0.66, { size: size - 0.5, weight: "bold", color: r.family === "loan" ? "#b4541a" : C.deep });
      p.line(L, y + ROW, R, y + ROW, C.hair);
      y += ROW;
    }
    cols.forEach((c, n) => {
      const x = n === 0 ? right[n] - DOT : right[n];
      const st: TextStyle = { size, weight: c.strong ? "semi" : "regular", color: C.ink };
      p.text(c.gives ? p.clip(c.cell(r), natural[n] + 0.5, st) : c.cell(r), x, y + ROW * 0.655, st);
    });
    p.box(R - 7, y + ROW * 0.655 - 7, 7, 7, { fill: r.color, r: 2 });
    y += ROW;
    if (!lastRow) p.line(L, y, R, y, C.hair);
  });
  p.line(L, y, R, y, C.rule, 0.8);
  return { y, lastX: right[right.length - 1] };
}

/** How far the summary runs: four figures, the tracks line when there is more than one track, the cost. */
const summaryH = (d: MixDoc) => 33 + (d.tracks.length > 1 ? 33 : 0) + 30 + (d.unpriced ? 16 : 0);

/** What the rows add up to: four figures in a row, how they split, and the cost to the end. */
function summary(p: Pen, o: MixPdfInput, y: number, lastX: number): number {
  const d = o.doc;
  const label: TextStyle = { size: 9.5, color: C.ink2 };
  const fig: TextStyle = { size: 15, weight: "regular", track: -0.015 };
  const cells = [
    { label: "החזר חודשי ראשון", value: int(d.first), shekels: true, st: { ...fig, weight: "medium", color: C.deep } as TextStyle },
    { label: "סכום ההלוואה", value: int(d.amount), shekels: true, st: fig },
    { label: "תקופת ההלוואה", value: years(d.months), shekels: false, st: fig },
    { label: "החזר לשקל", value: d.perShekel.toFixed(2), shekels: true, st: fig },
  ];
  // Both tables end on החזר לשקל, so the last figure stands under its column; the
  // ones between share the air evenly.
  const widths = cells.map((c) => Math.max(p.width(c.label, label), c.shekels ? moneyWidth(p, c.value, c.st) : p.width(c.value, c.st)));
  const n = cells.length - 1;
  const end = Math.max(lastX, L + widths[n]);
  const air = (R - end - widths.slice(0, n).reduce((s, w) => s + w, 0)) / n;
  let x = R;
  cells.forEach((c, i) => {
    p.text(c.label, x, y + 8, label);
    if (c.shekels) money(p, c.value, x, y + 28, c.st, i ? C.ink2 : C.violet);
    else p.text(c.value, x, y + 28, c.st);
    x -= widths[i] + air;
  });
  y += 33;

  if (d.tracks.length > 1) {
    const shares = wholeShares(d.tracks.map((t) => t.pct));
    let at = R;
    d.tracks.forEach((t, i) => {
      const last = i === d.tracks.length - 1;
      const w = last ? at - L : Math.max(2, (t.pct / 100) * W);
      p.box(at - w + (last ? 0 : 1.5), y + 13, w - (last ? 0 : 1.5), 2.4, { fill: t.color, r: [last ? 1.2 : 0, i ? 0 : 1.2, i ? 0 : 1.2, last ? 1.2 : 0] });
      at -= w;
    });
    // one line whatever the number of tracks: the type gives before the line does
    const gap = 15;
    const key: TextStyle = { size: 9, color: C.ink2 };
    const wide = () => d.tracks.reduce((s, t, i) => s + 9 + p.width(t.label, key) + 4 + p.width(`${shares[i]}%`, key), gap * (d.tracks.length - 1));
    while (key.size > 6.5 && wide() > W) key.size -= 0.25;
    at = R;
    d.tracks.forEach((t, i) => {
      p.box(at - 5, y + 23.4, 5, 5, { fill: t.color, r: 1.4 });
      const w = p.text(t.label, at - 9, y + 28.6, key);
      at -= 9 + w + 4 + p.text(`${shares[i]}%`, at - 9 - w - 4, y + 28.6, { ...key, color: C.ink }) + gap;
    });
    y += 33;
  }

  // the cost to the end, said once and quietly
  p.line(L, y + 10, R, y + 10, C.hair);
  const st: TextStyle = { size: 10, color: C.ink2 };
  const part = (edge: number, name: string, value: number, strong = false, base = y + 27) => {
    const w = p.text(name, edge, base, strong ? { ...st, color: C.ink } : st);
    return w + 5 + money(p, int(value), edge - w - 5, base, { ...st, color: C.ink, weight: strong ? "medium" : "regular" });
  };
  let edge = R - part(R, "עלות כוללת", d.totalPaid, true) - 26;
  edge -= part(edge, "קרן", d.principal) + 18;
  edge -= part(edge, "ריבית והצמדה", d.cost) + 18;
  if (d.grant > 0) part(edge, "מענק מותנה, אינו נכלל בעלות", d.grant);
  if (!d.unpriced) return y + 30;
  // a debt with no term is in none of these sums, and the client is told
  part(R, d.unpriced === 1 ? "לא נכלל במסמך: חוב אחד ללא תקופה, בסך" : `לא נכללו במסמך: ${d.unpriced} חובות ללא תקופה, בסך`, d.unpricedAmount, false, y + 43);
  return y + 46;
}

/** From the rule over the terms to their first line. */
const TERMS_HEAD = 41;

const setTerms = (p: Pen, k: Set) => p.wrap(TERMS, W, { size: k.terms });

function drawTerms(p: Pen, lines: string[], y: number, k: Set, ruled: boolean): number {
  if (ruled) p.line(L, y, R, y, C.rule, 0.8);
  p.text(TERMS_TITLE, R, y + 21, { size: 12.5, weight: "semi" });
  lines.forEach((ln, i) => p.text(ln, R, y + TERMS_HEAD + i * k.lead, { size: k.terms, color: C.ink2 }));
  return y + TERMS_HEAD + (lines.length - 1) * k.lead;
}

/** A line to sign on; two people sign side by side. */
function signature(p: Pen, o: MixPdfInput, base: number) {
  const gap = 34;
  const cell = (W - gap) / 2;
  for (let s = 0; s < o.signers; s++) {
    const x = R - s * (cell + gap);
    const w = p.text("חתימה", x, base, { size: 11, weight: "semi" });
    p.line(x - w - 10, base + 2.5, x - cell, base + 2.5, C.ink2, 0.7);
  }
}

/* -------------------------------------------------------------- document */

/** Free text as the faces can set it: one code per letter, and no vowel points. */
const plain = (s: string) => s.normalize("NFC").replace(/[\u0591-\u05bd\u05bf-\u05c7]/g, "").replace(/\s+/g, " ");

async function compose(o: MixPdfInput, assets: Assets, k: Set): Promise<Pen> {
  const pdf = await PDFDocument.create();
  const p = new Pen(pdf, assets);
  p.addPage();

  // Every page after the first opens on the name, so a loose sheet says whose it is.
  const next = () => {
    p.addPage();
    const st: TextStyle = { size: 10.5, weight: "semi" };
    const name = o.client.trim() || o.title.trim();
    if (name) p.text(p.clip(name, W - 90, st), R, 50, st);
    p.text(dateOf(o.date), L, 50, { size: 10, weight: "medium", color: C.ink2 }, "left");
    p.line(L, 61, R, 61, C.rule, 0.8);
    return 80;
  };

  let y = await masthead(p, o, assets, k);
  const rows = table(p, o, y, next, k);
  y = rows.y + k.gap * 0.8;
  if (y + summaryH(o.doc) > FLOOR) y = next();
  y = summary(p, o, y, rows.lastX) + k.gap;

  // the terms and the signature under them are one block, never parted
  const lines = setTerms(p, k);
  const closing = TERMS_HEAD + (lines.length - 1) * k.lead + (o.signers ? k.sign : 0);
  // a page that opens on the terms already has its rule, under the name
  const opens = y + closing > FLOOR;
  if (opens) y = next() - 16;
  // On one page they stand at its foot, where a document is signed.
  else if (p.pages.length === 1) y = FLOOR - closing;
  y = drawTerms(p, lines, y, k, !opens);
  if (o.signers) signature(p, o, y + k.sign);

  // one sheet says it all; several each say what they are and where they belong
  if (p.pages.length > 1) {
    p.pages.forEach((page, i) => {
      p.page = page;
      const foot: TextStyle = { size: 8.6, color: C.ink2 };
      p.text(FOOT, R, A4.h - 28, foot);
      p.text(`עמוד ${i + 1} מתוך ${p.pages.length}`, L, A4.h - 28, foot, "left");
    });
  }
  return p;
}

export async function drawMixPdf(o: MixPdfInput, assets: Assets): Promise<{ bytes: Uint8Array; pages: number; missing: string[] }> {
  o = { ...o, client: plain(o.client), title: plain(o.title) };
  let p = await compose(o, assets, OPEN);
  for (let i = 1; i <= STEPS && p.pages.length > 1; i++) {
    const closer = await compose(o, assets, between(i / STEPS));
    // closer type is only worth it when it saves a page
    if (closer.pages.length < p.pages.length) p = closer;
  }
  const pdf = p.pdf;
  await p.finish();
  pdf.setTitle([o.title.trim() || "תמהיל משכנתא", o.client.trim()].filter(Boolean).join(" - "));
  pdf.setAuthor(FIRM);
  pdf.setCreator("מורגי");
  pdf.setProducer("מורגי");
  pdf.setLanguage("he-IL");
  pdf.setCreationDate(o.date);
  return { bytes: await pdf.save(), pages: p.pages.length, missing: Object.keys(p.missing) };
}
