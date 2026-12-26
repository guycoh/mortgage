// The /aa115test Excel export.
//
// Read top to bottom the way the page reads: who this is, what the mix costs, how it splits by track and what is outside it, then every
// loan under its family with its own sum, closed by one total. The card debts, which are only reviewed, have a sheet of their own.
//
//   · THE BRAND IS IN TWO PLACES: the aubergine band that opens the sheet and the aubergine line that closes it. Between them the paper
//     is white, the headings stand on the page's ground, and one ember line runs under the names of the columns.
//   · ONE GRID for every block of the sheet, so a figure stands under the same name wherever it is.
//   · every sum is a live formula with its value stored, the headline figures too: they are the bottom line, not a second opinion of it
//   · money carries no ₪ in the rows, the mark is in the column's name; the figures stand on their units, as on the board
//   · no freeze panes and no auto-filter: this is a document to read and hand over, and nothing sticks while you scroll
//   · Arial, because it is the one family guaranteed to carry Hebrew glyphs on both Windows and macOS Excel
//
// Framework-free: no React, no `window`, so it can also be built headlessly.

import type { Border, CellValue, ConditionalFormattingRule, Workbook, Worksheet } from "exceljs";
import { priceLoan, todayPayment, type Assume } from "./price";
import { schedules } from "@/app/data/amortization_schedules";
import {
  ALL_PATH_IDS,
  FAMILY,
  PATH_LABEL,
  isSurety,
  reportedMonthly,
  perShekel as perShekelOf,
  type DebtGroup,
  type ImportedLoan,
} from "./credit";
import { lenderOf } from "./lenders";
import { rowYield } from "./yield";
import { cardItems, listedOnce, type CardDoc, type CardItem } from "./cards";
import type { ExtractedLoan } from "@/lib/credit-parser/loan-mapping";
import { LOGO_PNG, LOGO_SIZE } from "./excel-logo";

/* ------------------------------------------------------------------ palette */

const C = {
  white: "FFFFFFFF",
  plum: "FF3A0F2C",
  onPlum: "FFE0D0D8",
  ink: "FF1F1220",
  ink2: "FF57444F",
  ink3: "FF7D6975",
  ground: "FFF2EDF0",
  line: "FFECE4E9",
  line2: "FFD6C7CF",
  ember: "FFFF6A3D",
  tint: "FFFFF0E8",

  mortgage: "FF5B54D6",
  loan: "FFE07B39",
  /** Somebody else's debt, or debt with no schedule: no colour of its own. */
  aside: "FF9B8591",
  hot: "FFA64511",
} as const;

const TRACK_ARGB: Record<number, string> = {
  1: "FF1A56E0",
  2: "FF0B8A9A",
  3: "FF0A8A50",
  4: "FFA87200",
  5: "FFC2186B",
  6: "FFA21CAF",
  7: "FF4D7C0F",
};

/** Bank of Israel's published rate, the seed the board's own field also starts from. */
const DEFAULT_DISCOUNT = 4.5;

const FONT = "Arial";
const MONEY = "#,##0";
const SHEKEL = '"₪"#,##0';
const PCT = "0.00%";

/* ------------------------------------------------------------------ inputs */

export interface ExcelInput {
  mixName: string;
  loans: ImportedLoan[];
  annualInflation: Assume;
  /**
   * שיעור היוון — the rate ע.נ.נ discounts at.
   *
   * Optional so that only the surface which HAS the control has to pass it.
   * /aa102test owns the rail input and passes what the advisor set; anything
   * else exporting through here gets the published Bank of Israel rate, which
   * is where that input starts too.
   */
  annualDiscount?: number;
  /** Names and IDs from the imported reports, in import order. */
  clients: { name: string; id: string; reportDate?: string }[];
  /**
   * The credit reports behind the board, for what the mix itself does not
   * carry: the מינוס (עו"ש), drawn credit facilities that are not loan rows,
   * and the card list under the charts. Absent on a board reloaded from the
   * server — the report is not stored, so there is nothing to read.
   */
  reportDebts?: {
    docs: CardDoc[];
    /** The same by row, so that two listings of one debt are known for one. */
    rows?: string[][];
    /** `source_refs` of the master's rows — what the board already counts. */
    onMaster: string[];
    /** Exporting the master — the client's position today. */
    isMaster: boolean;
  };
}

type Col = {
  header: string;
  width: number;
  fmt?: "money" | "pct" | "int" | "date";
  /** Included in the subtotal and grand-total rows. */
  total?: boolean;
};

const COLS = [
  { header: "גוף מימון", width: 28 },
  { header: "מסלול", width: 18 },
  { header: "לוח סילוקין", width: 13 },
  // WHOSE DEBT THIS IS. A guarantee is not a smaller loan, it is somebody else's loan, so it has a column and not a word in the notes.
  { header: "מעמד", width: 9 },
  { header: "יתרה ₪", width: 15, fmt: "money", total: true },
  { header: "עוגן", width: 9.5, fmt: "pct" },
  { header: "תוספת", width: 9.5, fmt: "pct" },
  { header: "ריבית", width: 9.5, fmt: "pct" },
  { header: "תדירות", width: 9.5, fmt: "int" },
  { header: "חודשים", width: 9.5, fmt: "int" },
  { header: "תאריך סיום", width: 13, fmt: "date" },
  { header: "החזר חודשי ₪", width: 15, fmt: "money", total: true },
  // From here to the notes nothing is in any document: it is this engine's reading to the end of the loan, and the heading over it says
  // so. שת"פ is an annual EFFECTIVE rate, which is why it does not equal ריבית: 4.40% nominal is 4.49% effective.
  { header: 'סה"כ ריבית ₪', width: 15, fmt: "money", total: true },
  { header: "עלות כוללת ₪", width: 15, fmt: "money", total: true },
  { header: 'שת"פ', width: 9.5, fmt: "pct" },
  { header: "ע.נ.נ ₪", width: 14, fmt: "money" },
  { header: "הערות", width: 52 },
] satisfies Col[] as Col[];

/** What the columns belong to, over their names. */
const OVER: [string, number, number][] = [
  ["ההלוואה", 0, 4],
  ["תנאים ותקופה", 5, 10],
  ["תשלום", 11, 11],
  ["תחזית עד סוף התקופה", 12, 15],
  ["", 16, 16],
];

const SPAN = COLS.length;
/** The colour strip in column A, see buildSheet. */
const EDGE = 1;

/* ----------------------------------------------------------------- helpers */

const solid = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });

const thin = (argb: string) => ({ style: "thin" as const, color: { argb } });

/**
 * dd/mm/yyyy or yyyy-mm-dd → a real Excel date, so the column sorts.
 *
 * Built in UTC, not local time. ExcelJS writes the serial from the instant's UTC
 * parts, so a local midnight east of Greenwich lands on the previous day's 21:00
 * and every date in the sheet printed one day early — 01/06/2053 on the report
 * and on the board, 31/05/2053 in the export.
 */
function toDate(v?: string | null): Date | null {
  if (!v) return null;
  const part = String(v).split("T")[0];
  const sep = part.includes("-") ? "-" : "/";
  const bits = part.split(sep);
  if (bits.length !== 3) return null;
  const [a, b, c] = bits.map(Number);
  if ([a, b, c].some(Number.isNaN)) return null;
  const d =
    bits[0].length === 4
      ? new Date(Date.UTC(a, b - 1, c))
      : new Date(Date.UTC(c, b - 1, a));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Blank instead of a bare 0, so an empty cell reads as "no value". */
const num = (n: number) => (Math.round(n) !== 0 ? Math.round(n) : null);

/** A percentage column's value: Excel wants the fraction, absent stays absent. */
const pctOrNull = (v: number | string | null | undefined) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n / 100 : null;
};

const scheduleName = (id: number) => schedules.find((s) => s.id === id)?.schedule_name ?? "";

type Priced = { l: ImportedLoan; res: ReturnType<typeof priceLoan> };

/** Which column is which, by name, so inserting one cannot silently move a sum. */
const at = (header: string) => COLS.findIndex((c) => c.header.startsWith(header));
const CI = {
  lender: 0,
  track: at("מסלול"),
  schedule: at("לוח"),
  standing: at("מעמד"),
  amount: at("יתרה"),
  anchor: at("עוגן"),
  rate: at("ריבית"),
  months: at("חודשים"),
  monthly: at("החזר"),
  interest: at('סה"כ ריבית'),
  cost: at("עלות כוללת"),
  notes: at("הערות"),
} as const;

/**
 * The monthly this sheet reports: the document's own figure wherever it printed
 * one, and only otherwise the engine's.
 *
 * This is the difference between a reproduction and a re-derivation. The board
 * re-prices every row so an advisor can change one and watch the effect, and it
 * should — but re-pricing lands a percent or so off what the bank actually
 * charges (its instalment is struck on its own billing cycle at its own
 * effective rate), and on a tranche paying interest only it was landing 37%
 * off. A client checking this sheet against their bank statement must find the
 * bank's number on it.
 */
function monthlyOf(x: Priced): number {
  return reportedMonthly(x.l) ?? todayPayment(x.res);
}

/** The figure a totalled column carries on one row, before rounding. */
function cellValue(x: Priced, colIndex: number): number {
  if (colIndex === CI.amount) return Number(x.l.amount) || 0;
  if (colIndex === CI.monthly) return monthlyOf(x);
  if (colIndex === CI.interest) return x.res.totalInterest;
  return x.res.totalPaid;
}

/**
 * The cached result for a SUM over one of the totalled columns.
 *
 * ROUNDS PER ROW, then adds — because that is what the formula beside it will
 * do. Every money cell is written through `num()`, which rounds, so `SUM(M18:M31)`
 * adds fourteen ALREADY-ROUNDED shekels. Summing the raw values here and
 * rounding once at the end is a different number: the two disagreed by a shekel
 * on this report, so `13,870 + 20,999` came to `34,868`. Worse, the cached value
 * is only what the file *shows until Excel recalculates* — the first edit
 * anywhere would have quietly moved the total to the formula's answer.
 *
 * One rule for the whole sheet: what is stored is what Excel would compute.
 */
function columnTotal(rows: Priced[], colIndex: number): number {
  return rows.reduce((s, x) => s + Math.round(cellValue(x, colIndex)), 0);
}

/* --------------------------------------------- what the mix does not carry */

type Facility = { l: ExtractedLoan; clientName: string; refs: string[] };

const facilityKind = (l: ExtractedLoan) =>
  l.category === "overdraft" ? 'עו"ש (מינוס)' : l.category === "card" ? "מסגרת אשראי" : l.type || "התחייבות אחרת";

/**
 * Open debt the report lists and the mix does not carry as a row: the מינוס,
 * a drawn credit facility the board left as a monthly bill, anything else
 * revolving. It has no schedule, so it cannot be a priced row — but it is
 * owed all the same, and a sheet that leaves it out understates the client.
 *
 * "Not a row" is read off the master's `source_refs`, the same test the card
 * list uses: tick a facility in as a loan and it leaves this block.
 */
function openFacilities(rd: NonNullable<ExcelInput["reportDebts"]>): Facility[] {
  const onMaster = new Set(rd.onMaster);
  // (A joint account is listed on both spouses' reports, and is one account.)
  const out: Facility[] = listedOnce(rd.docs, (l) => l.balance > 0 && l.category !== "mortgage" && l.category !== "loan", rd.rows)
    .filter((x) => !x.refs.some((r) => onMaster.has(r)))
    .map((x) => ({ l: x.loan, clientName: x.clientName, refs: x.refs }));
  const rank = (l: ExtractedLoan) => (l.category === "overdraft" ? 0 : l.category === "card" ? 1 : 2);
  return out.sort(
    (a, b) =>
      Number(a.l.role === "guarantor") - Number(b.l.role === "guarantor") ||
      rank(a.l) - rank(b.l) ||
      b.l.balance - a.l.balance
  );
}

/* -------------------------------------------------------------------- sheet */

type Figure = number | { formula: string; result: number };

/** The tools both sheets are drawn with, on a grid of their own. */
function sheetOf(wb: Workbook, name: string, cols: Col[]) {
  const ws = wb.addWorksheet(name, {
    views: [{ rightToLeft: true, showGridLines: false, zoomScale: 100 }],
    properties: { defaultRowHeight: 19, tabColor: { argb: C.plum } },
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      horizontalCentered: true,
      margins: { left: 0.35, right: 0.35, top: 0.4, bottom: 0.55, header: 0.2, footer: 0.25 },
    },
    headerFooter: { oddFooter: '&C&"Arial"&9&K7D6975&P / &N' },
  });
  const span = cols.length;
  // (On an RTL sheet "left" is the side a line is read from.)
  // Column A is the edge: a narrow strip that carries each block's colour, so the line that marks a block is a column of its own and never
  // runs through text. (A border on the label column could not do it: on an RTL sheet Excel draws a "right" border between A and B, across
  // any label spilling out of A, and a "left" one flush against the row headers, where it disappears.)
  // Every column index below is the logical one; cell/merge add the strip.
  ws.getColumn(1).width = 1.3;
  cols.forEach((c, i) => (ws.getColumn(i + 1 + EDGE).width = c.width));
  const s = {
    ws,
    span,
    r: 1,
    cell: (row: number, ci: number) => ws.getCell(row, ci + 1 + EDGE),
    merge: (row: number, from: number, to: number) => to > from && ws.mergeCells(row, from + 1 + EDGE, row, to + 1 + EDGE),
    edge: (row: number, argb: string) => void (ws.getCell(row, 1).fill = solid(argb)),
    fill(row: number, argb: string, from = 0, to = span - 1) {
      for (let ci = from; ci <= to; ci += 1) s.cell(row, ci).fill = solid(argb);
    },
    under(row: number, border: Partial<Border>, from = 0, to = span - 1) {
      for (let ci = from; ci <= to; ci += 1) s.cell(row, ci).border = { ...s.cell(row, ci).border, bottom: border };
    },
    put(row: number, ci: number, value: CellValue, look: { size?: number; bold?: boolean; color?: string; fmt?: string; center?: boolean; wrap?: boolean; flush?: boolean } = {}) {
      const c = s.cell(row, ci);
      c.value = value;
      c.font = { name: FONT, size: look.size ?? 10.5, bold: look.bold ?? false, color: { argb: look.color ?? C.ink } };
      c.alignment = { horizontal: look.center ? "center" : "right", vertical: "middle", indent: look.center || look.flush ? 0 : 1, wrapText: look.wrap };
      if (look.fmt) c.numFmt = look.fmt;
      return c;
    },
    air(height: number) {
      ws.getRow(s.r).height = height;
      s.r += 1;
    },
    /** The band that opens a sheet: the mark, whose it is, and what it is. */
    band(title: string, line: string) {
      const top = s.r;
      [38, 32, 24, 14].forEach((h, i) => {
        ws.getRow(top + i).height = h;
        s.edge(top + i, C.plum);
        s.fill(top + i, C.plum);
      });
      const id = wb.addImage({ base64: LOGO_PNG, extension: "png" });
      ws.addImage(id, { tl: { col: 1.12, row: top - 1 + 0.36 }, ext: { width: LOGO_SIZE.width, height: LOGO_SIZE.height }, editAs: "oneCell" });
      s.merge(top + 1, 0, span - 1);
      s.put(top + 1, 0, title, { size: 20, bold: true, color: C.white });
      s.merge(top + 2, 0, span - 1);
      s.put(top + 2, 0, line, { size: 11, color: C.onPlum });
      ws.getRow(top + 4).height = 3.5;
      s.edge(top + 4, C.ember);
      s.fill(top + 4, C.ember);
      s.r = top + 5;
    },
    /** The columns' names, on the ground, with the ember line under them. */
    names(list: { ci: number; header: string }[], height = 30) {
      s.edge(s.r, C.ground);
      s.fill(s.r, C.ground);
      for (const x of list) s.put(s.r, x.ci, x.header, { size: 10.5, bold: true, wrap: true });
      s.under(s.r, { style: "medium", color: { argb: C.ember } });
      ws.getRow(s.r).height = height;
      s.r += 1;
    },
    /** What the block under it is, and how many. */
    head(title: string, n: number, argb: string) {
      s.edge(s.r, argb);
      s.put(s.r, 0, { richText: [{ text: title, font: { name: FONT, size: 13, bold: true, color: { argb: C.ink } } }, { text: `   ${n}`, font: { name: FONT, size: 11, color: { argb: C.ink2 } } }] });
      s.under(s.r, thin(C.line2));
      ws.getRow(s.r).height = 30;
      s.r += 1;
    },
    /** A block's sum, on the ground. */
    sum(label: string, figures: { ci: number; value: Figure; fmt?: string }[], argb: string, note?: { ci: number; text: string }) {
      const row = s.r;
      s.edge(row, argb);
      s.fill(row, C.ground);
      s.put(row, 0, label, { size: 11, bold: true });
      for (const f of figures) s.put(row, f.ci, f.value, { size: 11, bold: true, fmt: f.fmt ?? MONEY });
      if (note?.text) s.put(row, note.ci, note.text, { size: 10, color: C.ink2 });
      ws.getRow(row).height = 26;
      s.r += 1;
      s.air(12);
      return row;
    },
    /** The bottom line. */
    total(label: string, figures: { ci: number; value: Figure }[], note?: { ci: number; text: string }) {
      const row = s.r;
      s.edge(row, C.plum);
      s.fill(row, C.plum);
      s.put(row, 0, label, { size: 13, bold: true, color: C.white });
      for (const f of figures) s.put(row, f.ci, f.value, { size: 13, bold: true, color: C.white, fmt: MONEY });
      if (note?.text) s.put(row, note.ci, note.text, { size: 10, color: C.onPlum });
      ws.getRow(row).height = 36;
      s.r += 1;
      s.air(14);
      return row;
    },
    /** A line of a block. */
    line(row: number, notes: string, width: number) {
      s.under(row, thin(C.line));
      ws.getRow(row).height = Math.max(1, Math.ceil(notes.length / (width * 1.06))) * 13.5 + 7;
    },
  };
  return s;
}

/** A track's name behind its colour, as in the board's list. */
const trackCell = (id: number): CellValue => ({
  richText: [
    { text: "■  ", font: { name: FONT, size: 10, color: { argb: TRACK_ARGB[id] ?? C.ink3 } } },
    { text: PATH_LABEL[id] ?? "", font: { name: FONT, size: 10.5, color: { argb: C.ink } } },
  ],
});

/** A share as a bar in its own colour, with its figure on it. */
function shareBar(ws: Worksheet, ref: string, argb: string) {
  ws.addConditionalFormatting({
    ref,
    rules: [{ type: "dataBar", priority: 1, gradient: false, border: false, showValue: true, minLength: 0, maxLength: 100, cfvo: [{ type: "num", value: 0 }, { type: "num", value: 1 }], color: { argb } } as unknown as ConditionalFormattingRule],
  });
}

const pale = (argb: string) => `FF${[2, 4, 6].map((i) => Math.round(parseInt(argb.slice(i, i + 2), 16) * 0.42 + 255 * 0.58).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

/**
 * The people the documents name, each once: two documents of one client are one client, and a couple's letter names two.
 *
 * Mizrahi puts a comma between them. The other banks print both names as one run of words, with two ID numbers or none, so such a run is
 * read against the people the other documents name, and what is left of it is the one they do not. An ID is tied to a name only where
 * nothing else is possible.
 */
function peopleOf(input: ExcelInput) {
  type Person = { name: string; words: string[]; id?: string };
  const people: Person[] = [];
  const wordsOf = (x: string) => x.split(" ").sort();
  const docs = input.clients.map((c) => ({
    names: (c.name ?? "").split(/[,،·]/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean),
    ids: (c.id ?? "").split(/[^\d]+/).filter(Boolean).map((x) => x.replace(/^0+/, "").padStart(9, "0")),
  }));
  const add = (name: string, id?: string) => {
    const words = wordsOf(name);
    const met = people.find((p) => p.words.join(" ") === words.join(" ") || (id && p.id === id));
    if (met) met.id ??= id;
    else people.push({ name, words, id });
  };
  const inside = (few: string[], many: string[]) => {
    const left = [...many];
    return few.every((w) => left.includes(w) && left.splice(left.indexOf(w), 1)) ? left : null;
  };
  const single = docs.filter((d) => d.names.length === 1).map((d) => ({ ...d, words: wordsOf(d.names[0]) }));
  /** Two people in one run of words: by its two IDs, or because another document's client is only a part of it. */
  const isRun = (d: (typeof docs)[number]) =>
    d.names.length === 1 && (d.ids.length > 1 || (!d.ids.length && single.some((o) => (inside(o.words, wordsOf(d.names[0])) ?? []).length > 1)));
  const runs = docs.filter(isRun);
  for (const d of docs) if (!runs.includes(d)) d.names.forEach((n) => add(n, d.names.length === 1 ? d.ids[0] : undefined));
  for (const d of runs) {
    let left = d.names[0].split(" ");
    const met = people.filter((p) => {
      const rest = inside(p.words, left);
      if (rest) for (const w of p.words) left.splice(left.indexOf(w), 1);
      return !!rest;
    });
    const free = d.ids.filter((id) => !met.some((p) => p.id === id));
    if (left.length > 1) add(left.join(" "), met.length && free.length === 1 ? free[0] : undefined);
  }
  const tied = new Set(people.map((p) => p.id));
  const loose = [...new Set(docs.flatMap((d) => d.ids))].filter((id) => !tied.has(id));
  return {
    names: people.map((p) => p.name),
    ids: [...people.flatMap((p) => (p.id ? [`${people.length > 1 ? `${p.name} ` : ""}ת״ז ${p.id}`] : [])), ...loose.map((id) => `ת״ז ${id}`)],
  };
}

/** What a sheet opens with: whose it is and which mix, and what else is known. (Today's mortgage is named after its client by the board: nameFor.) */
function openingOf(input: ExcelInput) {
  const { names, ids } = peopleOf(input);
  const full = input.mixName.trim();
  const own = input.reportDebts?.isMaster === false ? null : /^(משכנתא נוכחית) · (.+)$/.exec(full);
  const title = names.join(" ו") || own?.[2] || full || "תמהיל";
  const mix = own?.[1] ?? full;
  return { title, mix: mix === title ? "" : mix, ids: ids.join(", ") };
}

function buildSheet(wb: Workbook, input: ExcelInput): void {
  const { loans, annualInflation, annualDiscount = DEFAULT_DISCOUNT } = input;
  const s = sheetOf(wb, "תמהיל", COLS);
  const { ws } = s;

  /* ------------------------------------------------------------ figures --- */
  // Priced once, split once, above every row that prints: the headline figures and the table at the bottom are the same arithmetic.
  const per = loans.map((l) => ({ l, res: priceLoan(l, annualInflation) }));
  // The split that governs the whole sheet, see isSurety in ./credit.
  const owed = per.filter((x) => !isSurety(x.l));
  const sureties = per.filter((x) => isSurety(x.l));
  const totalAmount = columnTotal(owed, CI.amount);

  // From the report, beside the mix: the מינוס and drawn facilities.
  const rd = input.reportDebts;
  const facilities = rd ? openFacilities(rd) : [];
  const ownFacilities = facilities.filter((f) => f.l.role !== "guarantor");
  const facilityAmount = ownFacilities.reduce((sum, f) => sum + Math.round(f.l.balance), 0);
  const multiDoc = (rd?.docs.length ?? 0) > 1;

  // החזר לשקל, through the one definition in ./credit: the sheet, the board and the comparison print it under the same name, so they
  // cannot divide by different denominators. It is NOT cost / amount: a row with no term pays nothing, and leaving its balance in the
  // denominator makes a mix look cheaper the more unschedulable debt it carries.
  const perShekel = perShekelOf(
    owed.map((x) => x.l),
    annualInflation
  ).value;

  /* --------------------------------------------------------- the top --- */
  const opening = openingOf(input);
  s.band(opening.title, [opening.mix, opening.ids, `הופק ב־${today()}`].filter(Boolean).join("     "));
  s.air(14);

  // The board's own five figures, in its order. Their values are written once the bottom line has its place.
  const KPI: { label: string; from: number; to: number; ci?: number }[] = [
    { label: "החזר חודשי", from: 0, to: 0, ci: CI.monthly },
    { label: "סכום התמהיל", from: 1, to: 2, ci: CI.amount },
    { label: 'סה"כ ריבית', from: 3, to: 5, ci: CI.interest },
    { label: "עלות כוללת", from: 6, to: 8, ci: CI.cost },
    { label: "החזר לשקל", from: 9, to: 10 },
  ];
  const kpiRow = s.r + 1;
  KPI.forEach((k, i) => {
    s.merge(kpiRow - 1, k.from, k.to);
    s.put(kpiRow - 1, k.from, k.label, { size: 10.5, color: C.ink2 });
    s.merge(kpiRow, k.from, k.to);
    if (i) for (const row of [kpiRow - 1, kpiRow]) s.cell(row, k.from).border = { left: thin(C.line2) };
  });
  ws.getRow(kpiRow - 1).height = 18;
  ws.getRow(kpiRow).height = 34;
  const kpis = (grand: number) =>
    KPI.forEach((k, i) => {
      // (A board of nothing but guarantees has no cost of its own: no figure, not a zero.)
      const value: CellValue = !totalAmount ? "—" : k.ci === undefined ? perShekel : grand ? { formula: `${colLetter(k.ci + 1)}${grand}`, result: columnTotal(owed, k.ci) } : columnTotal(owed, k.ci);
      s.put(kpiRow, k.from, value, { size: i ? 18 : 24, bold: true, fmt: k.ci === undefined ? "0.00" : SHEKEL });
      if (i) s.cell(kpiRow, k.from).border = { left: thin(C.line2) };
    });
  s.r = kpiRow + 1;
  s.air(18);

  /* ------------------------------------- the mix by track, and what is outside it --- */
  // The client's own mix: a composition that counts a guaranteed loan describes a mix the client cannot refinance.
  const tracks = [...ALL_PATH_IDS]
    .map((id) => {
      const rows = owed.filter((x) => x.l.path_id === id);
      return { id, amount: columnTotal(rows, CI.amount), monthly: columnTotal(rows, CI.monthly), count: rows.length };
    })
    .filter((t) => t.amount > 0);
  // What the headline figures leave out is said beside them, not found forty rows down.
  const outside: { name: string; amount: number; monthly: number | null }[] = [
    ...(sureties.length ? [{ name: `ערבויות (${sureties.length})`, amount: columnTotal(sureties, CI.amount), monthly: columnTotal(sureties, CI.monthly) }] : []),
    ...(ownFacilities.length ? [{ name: `מינוס ומסגרות מנוצלות (${ownFacilities.length})`, amount: facilityAmount, monthly: null }] : []),
  ];
  if (tracks.length || outside.length) {
    const top = s.r;
    const rule = (from: number, to: number) => s.under(top + 1, { style: "thin", color: { argb: C.ink } }, from, to);
    if (tracks.length) {
      s.put(top, 0, "הרכב התמהיל", { size: 13, bold: true });
      ["מסלול", "יתרה ₪", "חלק", "מסלולים", "החזר חודשי ₪"].forEach((h, ci) => s.put(top + 1, ci, h, { size: 10, color: C.ink2 }));
      rule(0, 4);
      tracks.forEach((t, i) => {
        const row = top + 2 + i;
        s.put(row, 0, trackCell(t.id));
        s.put(row, 1, t.amount, { fmt: MONEY, bold: true });
        s.put(row, 2, totalAmount ? t.amount / totalAmount : 0, { fmt: "0%" });
        shareBar(ws, `${colLetter(3)}${row}`, pale(TRACK_ARGB[t.id]));
        s.put(row, 3, t.count, { color: C.ink2 });
        s.put(row, 4, t.monthly, { fmt: MONEY });
        s.under(row, thin(C.line), 0, 4);
        ws.getRow(row).height = 21;
      });
    }
    if (outside.length) {
      s.put(top, 6, "לא נכלל בתמהיל", { size: 13, bold: true });
      s.merge(top + 1, 6, 9);
      s.put(top + 1, 10, "יתרה ₪", { size: 10, color: C.ink2 });
      s.put(top + 1, 11, "החזר חודשי ₪", { size: 10, color: C.ink2 });
      rule(6, 11);
      outside.forEach((o, i) => {
        const row = top + 2 + i;
        s.merge(row, 6, 9);
        s.put(row, 6, o.name);
        s.put(row, 10, o.amount, { fmt: MONEY, bold: true });
        s.put(row, 11, o.monthly ?? "—", { fmt: MONEY });
        s.under(row, thin(C.line), 6, 11);
        ws.getRow(row).height = 21;
      });
    }
    ws.getRow(top).height = 24;
    ws.getRow(top + 1).height = 20;
    s.r = top + 2 + Math.max(tracks.length, outside.length);
    s.air(20);
  }

  /* --------------------------------------------------- the loans -------- */
  const overRow = s.r;
  s.edge(overRow, C.ground);
  s.fill(overRow, C.ground);
  OVER.forEach(([name, from, to], i) => {
    s.merge(overRow, from, to);
    if (name) s.put(overRow, from, name, { size: 10, color: C.ink2 });
    if (i) for (const row of [overRow, overRow + 1]) s.cell(row, from).border = { left: thin(C.line2) };
  });
  ws.getRow(overRow).height = 22;
  s.r += 1;
  s.names(COLS.map((c, ci) => ({ ci, header: c.header })), 26);
  OVER.forEach(([, from], i) => i && (s.cell(overRow + 1, from).border = { ...s.cell(overRow + 1, from).border, left: thin(C.line2) }));
  // printed on more than one page, the names come again
  ws.pageSetup.printTitlesRow = `${overRow}:${overRow + 1}`;

  const famOf = (l: ImportedLoan): DebtGroup => (l.group === "loan" ? "loan" : "mortgage");
  const groups: DebtGroup[] = ["mortgage", "loan"];

  /** One loan. */
  const writeRow = (x: Priced, argb: string): void => {
    const { l, res } = x;
    const row = s.r;
    const ry = rowYield(Number(l.amount) || 0, res, annualDiscount);
    const g = famOf(l);
    // The master's split and its exit cost ride in the notes rather than as
    // columns of their own: the sheet's twelve-column strips and totals are
    // laid out for the balance, and these are facts ABOUT the balance — how
    // much of it is linkage, what leaving costs, or on a copy, that the fee
    // was folded in. The balance column stays the balance either way.
    const idx = Math.round(Number(l.indexation) || 0);
    const fee = Math.round(Number(l.prepayment_fee) || 0);
    const folded = Math.round(Number(l.fee_folded) || 0);
    const freq = (l.source_frequency ?? "").trim();
    const reported = reportedMonthly(l);
    const notes = [
      l.is_shared ? "מופיע בשני הדוחות" : "",
      // A card facility on the loan side. The report files it as מסגרת אשראי
      // מתחדשת; the board counts it as a loan because it is being repaid in
      // instalments at interest (lib/cards#instalmentCredit) — say so, or the
      // reader is left guessing why one facility is a loan and another is not.
      l.group === "loan" && /מסגרת|כרטיס/.test(l.source_type ?? "")
        ? "מסגרת אשראי שנכללה בתמהיל כהלוואה"
        : "",
      res.isIndexed ? "צמוד מדד" : "",
      // Say which rows are NOT the document. Silence on a reproduction reads as
      // "this came from the report", so the exceptions are the ones that speak:
      // a debt the report priced at nothing, and a row edited away from what it
      // was imported as.
      reported === null && Number(l.source_monthly) > 0
        ? "השורה נערכה — ההחזר חושב מחדש ואינו הסכום שבדוח"
        : reported === null && !freq
          ? "הדוח לא ציין החזר חודשי — הסכום כאן מחושב"
          : "",
      // A non-monthly debt still has to be priced monthly (the engine knows no
      // other cadence), so the sheet says so instead of letting the column pass
      // for something the bank printed. The yearly figure is the one the client
      // will recognise from their account.
      freq
        ? `תשלום ${freq}, כ-₪${Math.round(res.monthlyPayment * 12).toLocaleString("he-IL")} לשנה; ההחזר החודשי כאן הוא שקילות חודשית, לא סכום שהבנק דיווח`
        : "",
      idx > 0 ? `מזה הצמדת קרן ₪${idx.toLocaleString("he-IL")}` : "",
      fee > 0 ? `הפרשי היוון ₪${fee.toLocaleString("he-IL")}` : "",
      folded > 0 ? `כולל הפרשי היוון ₪${folded.toLocaleString("he-IL")}` : "",
    ]
      .filter(Boolean)
      .join("; ");

    const values: (CellValue)[] = [
      // The document's own wording, kept in full: this column is the audit trail, and the board is where the name is short.
      lenderOf(l.source_bank).full || "—",
      trackCell(l.path_id),
      scheduleName(l.amortization_schedule_id),
      isSurety(l) ? "ערב" : "חייב",
      num(Number(l.amount) || 0),
      // Both anchor fields are percentages; blank stays blank, because 0% and "not anchored" are different facts about a row.
      pctOrNull(l.anchor),
      pctOrNull(l.anchor_margin),
      (Number(l.rate) || 0) / 100,
      // Months, so the column sorts like the number it is.
      Number(l.anchor_interval) > 0 ? Number(l.anchor_interval) : null,
      Number(l.months) || null,
      toDate(l.loan_end_date ?? l.end_date),
      // (The same figure the sums add. With the engine's own first instalment here, an indexed row stood ₪5 off its total.)
      num(monthlyOf(x)),
      num(res.totalInterest),
      num(res.totalPaid),
      // null keeps a row that cannot be measured blank rather than claiming 0%.
      ry.irr === null ? null : ry.irr / 100,
      ry.npv === null ? null : Math.round(ry.npv),
      notes || null,
    ];
    // a high rate is the one thing the sheet flags, same rule as the screen
    const rate = Number(l.rate) || 0;
    const hot = g === "loan" || l.repaid_loans ? rate >= 10 : rate >= 6.5;
    const lead: number[] = [CI.amount, CI.monthly];
    values.forEach((v, ci) => {
      const fmt = COLS[ci].fmt;
      const isHot = hot && ci === CI.rate;
      s.put(row, ci, v, {
        size: ci === CI.notes ? 10 : 10.5,
        bold: lead.includes(ci) || isHot,
        color: isHot ? C.hot : ci === CI.lender || ci === CI.rate || lead.includes(ci) ? C.ink : C.ink2,
        fmt: fmt === "money" ? MONEY : fmt === "pct" ? PCT : fmt === "int" ? MONEY : fmt === "date" ? "dd/mm/yyyy" : undefined,
        wrap: ci === CI.notes,
      });
    });
    s.edge(row, argb);
    s.line(row, notes, COLS[CI.notes].width);
    s.r += 1;
  };

  const sums = (rows: Priced[], first: number, last: number) =>
    COLS.flatMap((c, ci) => (c.total ? [{ ci, value: { formula: `SUM(${colLetter(ci + 1)}${first}:${colLetter(ci + 1)}${last})`, result: columnTotal(rows, ci) } }] : []));

  // Each family's own rows, so the bottom line can sum THEM and skip the sums between them: a single first..last span would count every
  // mortgage twice.
  const dataRanges: [number, number][] = [];
  for (const g of groups) {
    const rows = owed.filter((x) => famOf(x.l) === g);
    if (!rows.length) continue;
    const argb = g === "mortgage" ? C.mortgage : C.loan;
    s.head(FAMILY[g].plural, rows.length, argb);
    const first = s.r;
    rows.forEach((x) => writeRow(x, argb));
    dataRanges.push([first, s.r - 1]);
    s.sum(`סה"כ ${FAMILY[g].plural}`, sums(rows, first, s.r - 1), argb);
  }

  /* ---------------------------------------------------- the bottom line --- */
  // On the master, the מינוס and drawn facilities close the client's position under a second total; the loans' own total then stands on
  // the ground, so the sheet still has exactly one bottom line.
  const closesWithFacilities = !!rd?.isMaster && ownFacilities.length > 0 && dataRanges.length > 0;
  let grandRow = 0;
  if (dataRanges.length) {
    // the raw rows of each family, never the sums between them, and never the guarantees, which are not the client's to repay
    const figures = COLS.flatMap((c, ci) => {
      const L = colLetter(ci + 1);
      return c.total ? [{ ci, value: { formula: `SUM(${dataRanges.map(([a, b]) => `${L}${a}:${L}${b}`).join(",")})`, result: columnTotal(owed, ci) } }] : [];
    });
    grandRow = closesWithFacilities ? s.sum('סה"כ משכנתאות והלוואות', figures, C.plum) : s.total('סה"כ התמהיל', figures);
  }
  kpis(grandRow);

  /* ------------------------------------------- מינוס ומסגרות מנוצלות --- */
  // On the SAME grid as the loans, each figure under the column that means the same thing.
  const money0 = (n: number) => `₪${Math.round(n).toLocaleString("en-US")}`;
  if (facilities.length) {
    s.head("מינוס ומסגרות מנוצלות", facilities.length, C.aside);
    s.edge(s.r, C.aside);
    (
      [
        [CI.lender, "גוף מימון"],
        [CI.track, "סוג"],
        [CI.schedule, "מסגרת ₪"],
        [CI.standing, "מעמד"],
        [CI.amount, "יתרה מנוצלת ₪"],
        [CI.anchor, "ניצול"],
        [CI.rate, "ריבית"],
        [CI.monthly, "תשלום בדוח ₪"],
        [CI.notes, "הערות"],
      ] as [number, string][]
    ).forEach(([ci, h]) => s.put(s.r, ci, h, { size: 10, color: C.ink2 }));
    s.under(s.r, thin(C.line2));
    ws.getRow(s.r).height = 21;
    s.r += 1;
    const first = s.r;
    facilities.forEach(({ l, clientName }) => {
      const row = s.r;
      const use = l.limit > 0 ? l.balance / l.limit : null;
      const over = use !== null && use > 1;
      const rate = l.interest !== "" && Number.isFinite(Number(l.interest)) ? Number(l.interest) / 100 : null;
      const notes = [
        l.role === "guarantor" ? "ערב, אינו נכלל בסיכום" : "",
        over ? "חריגה מהמסגרת" : "",
        l.overdue > 0 ? `בפיגור ${money0(l.overdue)}` : "",
        multiDoc && clientName ? clientName : "",
      ]
        .filter(Boolean)
        .join("; ");
      s.put(row, CI.lender, lenderOf(l.source).full || "—");
      s.put(row, CI.track, facilityKind(l), { color: C.ink2 });
      s.put(row, CI.schedule, l.limit > 0 ? Math.round(l.limit) : null, { fmt: MONEY, color: C.ink2 });
      s.put(row, CI.standing, l.role === "guarantor" ? "ערב" : "חייב", { color: C.ink2 });
      s.put(row, CI.amount, Math.round(l.balance), { fmt: MONEY, bold: true });
      s.put(row, CI.anchor, use, { fmt: "0%", bold: over, color: over ? C.hot : C.ink2 });
      s.put(row, CI.rate, rate, { fmt: PCT, color: C.ink2 });
      s.put(row, CI.monthly, l.knownPayment > 0 ? Math.round(l.knownPayment) : null, { fmt: MONEY });
      s.put(row, CI.notes, notes || null, { size: 10, color: C.ink2, wrap: true });
      s.edge(row, C.aside);
      s.line(row, notes, COLS[CI.notes].width);
      s.r += 1;
    });
    const last = s.r - 1;
    const L = colLetter(CI.amount + 1);
    const S = colLetter(CI.standing + 1);
    // SUMIF on מעמד, so a guaranteed account can sit in the list without being added to what the client owes.
    const facRow = s.sum('סה"כ מינוס ומסגרות', [{ ci: CI.amount, value: { formula: `SUMIF(${S}${first}:${S}${last},"חייב",${L}${first}:${L}${last})`, result: facilityAmount } }], C.aside);
    // The client's whole position: what the mix schedules plus what sits open.
    if (closesWithFacilities && grandRow)
      s.total('סה"כ חובות הלקוח', [{ ci: CI.amount, value: { formula: `${L}${grandRow}+${L}${facRow}`, result: totalAmount + facilityAmount } }], { ci: CI.monthly, text: "למינוס ולמסגרות אין החזר קבוע" });
  }

  /* ------------------------------------------------------ guarantees ---- */
  // AFTER the bottom line, deliberately: the total closed, and this is something else.
  if (sureties.length) {
    for (const g of ["mortgage", "loan"] as const) {
      const rows = sureties.filter((x) => famOf(x.l) === g);
      if (!rows.length) continue;
      s.head(`הלקוח ערב, ${FAMILY[g].plural}`, rows.length, C.aside);
      const first = s.r;
      rows.forEach((x) => writeRow(x, C.aside));
      s.sum(`סה"כ ערבויות, ${FAMILY[g].plural}, לא בסיכום`, sums(rows, first, s.r - 1), C.aside, { ci: CI.notes, text: "חוב של אחר, שהבנק בוחן באישור אשראי" });
    }
  }
}

/* ---------------------------------------------------------- כרטיסי אשראי --- */

const CARD_COLS: Col[] = [
  { header: "גוף מימון", width: 34 },
  { header: "סוג", width: 28 },
  { header: "יתרה ₪", width: 15 },
  { header: "מסגרת ₪", width: 15 },
  { header: "ניצול", width: 17 },
  { header: "חיוב חודשי ₪", width: 16 },
  { header: "ריבית", width: 11 },
  { header: "חודשים", width: 11 },
  { header: "הערות", width: 58 },
];

/** The board's card list, every line of it, in the board's own three groups: what the advisor counted as a loan, and what was left out. */
function buildCards(wb: Workbook, input: ExcelInput): void {
  const rd = input.reportDebts;
  const cards: CardItem[] = rd ? cardItems(rd.docs, rd.rows) : [];
  if (!rd || !cards.length) return;
  const on = new Set(rd.onMaster);
  const multiDoc = rd.docs.length > 1;
  const s = sheetOf(wb, "כרטיסי אשראי", CARD_COLS);
  const { ws } = s;
  s.band(openingOf(input).title, ["כרטיסי אשראי", `הופק ב־${today()}`].join("     "));
  s.air(14);
  s.names(CARD_COLS.map((c, ci) => ({ ci, header: c.header })), 28);
  ws.pageSetup.printTitlesRow = `${s.r - 1}:${s.r - 1}`;
  const surety = (it: CardItem) => it.loan.role === "guarantor";
  // The same debts may stand on the first sheet too: how much of each sum does, and where, is worked out from the rows that sheet has.
  const refsOf = (ls: ImportedLoan[]) => new Set(ls.flatMap((l) => l.source_refs ?? []));
  const places: [string, Set<string>][] = [
    ["כהלוואות", refsOf(input.loans.filter((l) => !isSurety(l)))],
    ["בערבויות", refsOf(input.loans.filter(isSurety))],
    ["במינוס ובמסגרות", new Set(openFacilities(rd).filter((f) => f.l.role !== "guarantor").flatMap((f) => f.refs))],
  ];
  const saidOf = (items: CardItem[]) => {
    const total = (of: CardItem[]) => of.reduce((t, it) => t + Math.round(it.loan.balance), 0);
    const there = places.map(([where, refs]) => ({ where, sum: total(items.filter((it) => it.refs.some((r) => refs.has(r)))) })).filter((x) => x.sum > 0);
    if (!there.length) return "";
    if (there.length === 1 && there[0].sum === total(items)) return `כבר כלול בגיליון התמהיל, ${there[0].where}`;
    return `מתוכם כבר בגיליון התמהיל: ${there.map((x) => `₪${x.sum.toLocaleString("en-US")} ${x.where}`).join(", ")}`;
  };
  const isOn = (it: CardItem) => it.refs.some((r) => on.has(r));
  const groups: [string, CardItem[], string][] = [
    [rd.isMaster ? "בטבלה, כהלוואה" : "במשכנתא הנוכחית, כהלוואה", cards.filter(isOn), C.ember],
    ["מחוץ לטבלה", cards.filter((it) => !isOn(it) && !surety(it)), C.aside],
    ["הלקוח ערב", cards.filter((it) => !isOn(it) && surety(it)), C.aside],
  ];
  for (const [title, items, argb] of groups) {
    if (!items.length) continue;
    s.head(title, items.length, argb);
    const first = s.r;
    items.forEach((it) => {
      const l = it.loan;
      const row = s.r;
      const use = l.limit > 0 ? l.balance / l.limit : null;
      const rate = l.interest !== "" && Number.isFinite(Number(l.interest)) ? Number(l.interest) / 100 : null;
      const notes = [
        l.overdue > 0 ? `בפיגור ₪${Math.round(l.overdue).toLocaleString("en-US")}` : "",
        it.suggested && !isOn(it) ? "מומלץ להוסיף כהלוואה" : "",
        it.kind === "facility" ? it.reason.replace(/\s+[—–]\s+/g, ", ") : "",
        multiDoc && it.clientName ? it.clientName : "",
      ]
        .filter(Boolean)
        .join("; ");
      s.put(row, 0, lenderOf(l.source).full || "—");
      s.put(row, 1, it.kind === "loan" ? "הלוואה מחברת כרטיסי אשראי" : "מסגרת מתחדשת", { color: C.ink2 });
      s.put(row, 2, Math.round(l.balance), { fmt: MONEY, bold: true });
      s.put(row, 3, l.limit > 0 ? Math.round(l.limit) : null, { fmt: MONEY, color: C.ink2 });
      s.put(row, 4, use, { fmt: "0%", bold: (use ?? 0) > 1, color: (use ?? 0) > 1 ? C.hot : C.ink });
      if (use !== null) shareBar(ws, `${colLetter(5)}${row}`, argb === C.ember ? "FFFFC2A8" : "FFD6C7CF");
      s.put(row, 5, l.knownPayment > 0 ? Math.round(l.knownPayment) : null, { fmt: MONEY });
      s.put(row, 6, rate, { fmt: PCT, color: C.ink2 });
      s.put(row, 7, Number(l.months) || null, { fmt: MONEY, color: C.ink2 });
      s.put(row, 8, notes || null, { size: 10, color: C.ink2, wrap: true });
      s.edge(row, argb);
      s.line(row, notes, CARD_COLS[8].width);
      s.r += 1;
    });
    const last = s.r - 1;
    const sumOf = (ci: number, of: (it: CardItem) => number) => ({ ci, value: { formula: `SUM(${colLetter(ci + 1)}${first}:${colLetter(ci + 1)}${last})`, result: items.reduce((t, it) => t + Math.round(of(it)), 0) } });
    s.sum(`סה"כ ${title}`, [sumOf(2, (it) => it.loan.balance), sumOf(5, (it) => Math.max(0, it.loan.knownPayment))], argb, { ci: 8, text: saidOf(items) });
  }
}

/** Logical column → sheet letter, past the edge strip: 1 → B. */
function colLetter(n: number): string {
  let s = "";
  let x = n + EDGE;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - m) / 26);
  }
  return s;
}

/* --------------------------------------------------------------- workbook */

export function workbookFileName(input: ExcelInput): string {
  const who = peopleOf(input).names.join(" + ");
  const d = new Date();
  const stamp = `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
  const safe = (who || input.mixName || "תמהיל").replace(/[\\/:*?"<>|]/g, " ").slice(0, 60);
  return `תמהיל - ${safe} - ${stamp}.xlsx`;
}

export async function buildMixWorkbook(input: ExcelInput): Promise<Workbook> {
  // Dynamic: ExcelJS is ~1MB, and nobody should pay for it until they click.
  // The bundler resolves the package's `browser` build (a UMD bundle) and hoists
  // its exports, while Node hands back the CJS namespace under `default` — so
  // take whichever half of the interop actually carries the constructor.
  const mod = await import("exceljs");
  const ExcelJS = ("Workbook" in mod ? mod : (mod as { default: typeof mod }).default) as typeof mod;
  const wb = new ExcelJS.Workbook();

  wb.creator = "credis";
  wb.lastModifiedBy = "credis";
  wb.created = new Date();
  wb.modified = new Date();
  wb.title = `תמהיל ${input.mixName}`;
  wb.subject = peopleOf(input).names.join(" + ") || "תמהיל משכנתא";

  buildSheet(wb, input);
  buildCards(wb, input);
  return wb;
}

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Builds the workbook and hands it to the user. Everything happens in the tab —
 * the credit report never leaves the browser, which is the promise the intake
 * bay makes.
 */
export async function exportMixToExcel(input: ExcelInput): Promise<void> {
  const wb = await buildMixWorkbook(input);
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: XLSX_MIME }));

  const a = document.createElement("a");
  a.href = url;
  a.download = workbookFileName(input);
  document.body.appendChild(a);
  a.click();
  a.remove();

  // Safari needs the object URL to outlive the click before it is reclaimed.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

