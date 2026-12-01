// Several PDFs dropped at once: which of them are one letter, and in what order.
//
// An advisor's bank letter does not always arrive as one file. Mizrahi's
// payoff letter is often saved page-range by page-range, or forwarded as two
// attachments, and the reader needs the whole letter in one piece: the head
// page holds the תיק number and purpose, the part pages hold the tranches, and
// the summary page holds the totals every part is checked against. Read apart,
// the second file has no head and the first has no summary.
//
// So the drop is assembled before anything is parsed:
//
//   - Mizrahi prints, on EVERY page, a header with the letter's date and תיק
//     number and a footer "עמוד N מתוך M". That is a page's exact place in its
//     letter. Pages that share a header and a total are one letter, put back in
//     page order whatever the files were called or the order they were dropped
//     in; a page that appears twice is kept once; a page that is missing is
//     named, because a letter missing a part page is a letter missing debt.
//   - Other lenders print no such footer (Leumi numbers each appendix from 1),
//     so their files are joined by lender and name order: a file that does
//     not open on the lender's first page is the rest of the letter before it.
//   - A credit report dropped alongside is left alone for the credit reader.
//
// Two letters that are genuinely separate (two תיקים, two clients) come out as
// separate letters, so each still passes the board's own gates — "already
// loaded", "same household?" — one by one.

import type { RawPage } from "@/lib/credit-parser/types";
import { detectBank, opensLetter } from "./detect";
import { parseBankStatement } from "./index";
import { pageLines, pageText, norm } from "./text";
import type { BankId } from "./types";

export interface PdfPart {
  name: string;
  pages: RawPage[];
}

export type DropItem =
  | {
      kind: "letter";
      /** Indexes into the parts given, in the order their pages were used. */
      parts: number[];
      names: string[];
      /** The letter's pages, renumbered 1..n, ready for parseBankStatement. */
      pages: RawPage[];
      /** Which part and which of its pages each assembled page came from. */
      from: { part: number; page: number }[];
      /** Printed page numbers the letter says it has and the drop did not hold. */
      missing: number[];
      warnings: string[];
    }
  | { kind: "report"; part: number }
  | { kind: "unknown"; part: number };

/** Where a page sits in its letter, when the letter prints it. */
interface Mark {
  /** Same letter ⇔ same id: the header's date and תיק, and the page total. */
  id: string;
  n: number;
  of: number;
}

const FOOTER = /עמוד\s*(\d+)\s*מתוך\s*:?\s*(\d+)/;
// Mizrahi's header: "2026 / 11 / 03 440242921" (the תיק is absent on a letter
// that covers several files at once, so it is optional).
const HEADER = /^(\d{4})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})(?:\s+(\d{6,12}))?\s*$/;

export function pageMark(page: RawPage): Mark | null {
  const lines = pageLines(page).map((l) => l.text.trim());
  let foot: RegExpExecArray | null = null;
  for (const l of lines) foot = FOOTER.exec(l) ?? foot;
  if (!foot) return null;
  const head = lines.slice(0, 10).map((l) => HEADER.exec(l)).find(Boolean);
  if (!head) return null;
  const n = Number(foot[1]);
  const of = Number(foot[2]);
  if (!n || !of || n > of) return null;
  return { id: `${head[1]}-${head[2].padStart(2, "0")}-${head[3].padStart(2, "0")}|${head[4] ?? ""}|${of}`, n, of };
}

const sameText = (a: RawPage, b: RawPage) => norm(pageText(a)) === norm(pageText(b));

/** "3, 5–7" */
function ranges(ns: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < ns.length; i++) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    out.push(j > i ? `${ns[i]}–${ns[j]}` : `${ns[i]}`);
    i = j;
  }
  return out.join(", ");
}

interface Standalone {
  ok: boolean;
  client: string;
  date: string;
}

function standalone(pages: RawPage[]): Standalone {
  try {
    const st = parseBankStatement(pages);
    return { ok: st.tranches.length > 0, client: norm(st.client.name ?? ""), date: st.statementDate ?? "" };
  } catch {
    return { ok: false, client: "", date: "" };
  }
}

/**
 * Sort a drop into letters, credit reports and files nothing here can read.
 *
 * `isReport` says whether a file is a credit report (the caller owns that
 * reader). Items come back in the order their first file appears by name.
 */
export function assembleDrop(parts: PdfPart[], isReport: (pages: RawPage[]) => boolean): DropItem[] {
  const order = parts
    .map((_, i) => i)
    .sort((a, b) => parts[a].name.localeCompare(parts[b].name, "he", { numeric: true }));
  const rank = new Map(order.map((i, r) => [i, r]));

  type Info = { i: number; bank: BankId | null; marks: (Mark | null)[] | null };
  const info: Info[] = order.map((i) => {
    const pages = parts[i].pages;
    const det = detectBank(pages);
    const marks = pages.map(pageMark);
    // A part counts as marked only when every page is, all of one letter, in
    // rising order — a part that restarts its numbering is not Mizrahi's footer.
    const all = marks.every(Boolean) && marks.length > 0;
    const one = all && marks.every((m) => m!.id === marks[0]!.id);
    const rising = all && marks.every((m, k) => k === 0 || m!.n > marks[k - 1]!.n);
    return { i, bank: det?.bank ?? null, marks: all && one && rising ? marks : null };
  });

  type Group = {
    first: number; // rank of its first part, for the final order
    parts: number[];
    // marked letters: printed page n → the page and where it came from
    byN?: Map<number, { page: RawPage; part: number; at: number }>;
    of?: number;
    dupes: number;
    bank?: BankId | null;
    head?: Standalone;
  };
  const groups: Group[] = [];
  const items: { first: number; item: DropItem }[] = [];

  /* --- 1. Pages that carry their place in the letter. --------------------- */
  const marked = new Map<string, Group[]>();
  for (const p of info) {
    if (!p.marks) continue;
    const id = p.marks[0]!.id;
    const pages = parts[p.i].pages;
    const fits = (g: Group) =>
      p.marks!.every((m, k) => {
        const held = g.byN!.get(m!.n);
        return !held || sameText(held.page, pages[k]);
      });
    let g = (marked.get(id) ?? []).find(fits);
    if (!g) {
      g = { first: rank.get(p.i)!, parts: [], byN: new Map(), of: p.marks[0]!.of, dupes: 0 };
      marked.set(id, [...(marked.get(id) ?? []), g]);
      groups.push(g);
    }
    g.parts.push(p.i);
    p.marks.forEach((m, k) => {
      if (g!.byN!.has(m!.n)) g!.dupes++;
      else g!.byN!.set(m!.n, { page: pages[k], part: p.i, at: pages[k].page });
    });
  }

  /* --- 2. Lenders that print no place: join by lender. -------------------- */
  const loose = info.filter((p) => !p.marks);
  const fragments: Info[] = [];
  for (const p of loose) {
    if (!p.bank) {
      if (isReport(parts[p.i].pages)) items.push({ first: rank.get(p.i)!, item: { kind: "report", part: p.i } });
      else fragments.push(p);
      continue;
    }
    const me = standalone(parts[p.i].pages);
    const last = [...groups].reverse().find((g) => !g.byN && g.bank === p.bank);
    // A file that cannot stand alone — or follows a letter that could not —
    // joins it. Past that, a piece cut from the middle of a letter often reads
    // like a letter of its own (the parts it holds are complete), so "reads"
    // decides nothing: what decides is whether the file OPENS a letter, i.e.
    // starts on the lender's first page. Leumi prints a letter per loan, the
    // same client on the same day, and those stay apart because each opens.
    // A lender with no first-page marker (Jerusalem, FIBI) falls back to the
    // letterhead: a file without the client's name continues the letter
    // before it, and one naming the same client on the same day joins it.
    const opens = opensLetter(parts[p.i].pages, p.bank);
    const join =
      !!last &&
      (!me.ok ||
        !last.head!.ok ||
        (opens === null
          ? // no letterhead = a continuation (FIBI p.2+ reads a stray date)
            !me.client ||
            (me.client === last.head!.client && (!me.date || !last.head!.date || me.date === last.head!.date))
          : !opens));
    if (join) {
      last!.parts.push(p.i);
      if (!last!.head!.ok && me.ok) last!.head = me;
    } else groups.push({ first: rank.get(p.i)!, parts: [p.i], dupes: 0, bank: p.bank, head: me });
  }

  // A file no lender's form recognises and no credit reader claims is most
  // likely the tail of a letter (its boilerplate and signature pages). It joins
  // the one footer-less letter in the drop; with none or several, it cannot be
  // placed and is reported as unreadable rather than guessed into one.
  // With no footer-less letter at all, the pieces may be the letter itself,
  // cut where no single piece holds both the form's title and a data page
  // (Poalim: the title on p.1, the parts from p.2). Read together they are
  // tried as one letter.
  const unplaced = groups.filter((g) => !g.byN);
  const together = fragments.length > 1 && !unplaced.length
    ? detectBank(fragments.flatMap((f) => parts[f.i].pages).map((pg, k) => ({ ...pg, page: k + 1 })))
    : null;
  if (together) {
    groups.push({ first: rank.get(fragments[0].i)!, parts: fragments.map((f) => f.i), dupes: 0, bank: together.bank });
  } else {
    for (const f of fragments) {
      if (unplaced.length === 1) unplaced[0].parts.push(f.i);
      else items.push({ first: rank.get(f.i)!, item: { kind: "unknown", part: f.i } });
    }
  }

  /* --- 3. Each letter's pages, in order, renumbered. --------------------- */
  for (const g of groups) {
    const from: { part: number; page: number }[] = [];
    const src: RawPage[] = [];
    const missing: number[] = [];
    if (g.byN) {
      const ns = [...g.byN.keys()].sort((a, b) => a - b);
      for (const n of ns) {
        const e = g.byN.get(n)!;
        src.push(e.page);
        from.push({ part: e.part, page: e.at });
      }
      for (let n = 1; n <= g.of!; n++) if (!g.byN.has(n)) missing.push(n);
      // Files ordered by the page they start at, which is how they were used.
      g.parts.sort((a, b) => {
        const fa = from.findIndex((x) => x.part === a);
        const fb = from.findIndex((x) => x.part === b);
        return (fa < 0 ? 1e9 : fa) - (fb < 0 ? 1e9 : fb);
      });
    } else {
      g.parts.sort((a, b) => rank.get(a)! - rank.get(b)!);
      for (const i of g.parts)
        for (const pg of parts[i].pages) {
          src.push(pg);
          from.push({ part: i, page: pg.page });
        }
    }
    const pages = src.map((pg, k) => ({ ...pg, page: k + 1 }));
    const names = g.parts.map((i) => parts[i].name);
    const warnings: string[] = [];
    if (missing.length) {
      warnings.push(
        `חסרים במכתב עמודים ${ranges(missing)} מתוך ${g.of} — ייתכן שחלק מההלוואות או מהסיכום לא נקלטו. יש לגרור את כל קובצי המכתב יחד.`
      );
    }
    if (g.parts.length > 1) {
      warnings.push(
        `המכתב הורכב מ-${g.parts.length} קבצים${g.byN ? " לפי מספרי העמודים שבו" : ""}: ${names.join(" · ")}${g.dupes ? ` (${g.dupes} עמודים כפולים נקראו פעם אחת)` : ""}.`
      );
    } else if (g.dupes) {
      warnings.push(`${g.dupes} עמודים כפולים נקראו פעם אחת.`);
    }
    items.push({ first: g.first, item: { kind: "letter", parts: g.parts, names, pages, from, missing, warnings } });
  }

  return items.sort((a, b) => a.first - b.first).map((x) => x.item);
}
