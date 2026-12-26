// WHAT A תמהיל אופטימלי DID TO THE MORTGAGE, row by row.
//
// The optimizer answers with a whole mix: some of today's debts carried over
// as they are, new tranches for the money that refinances the rest. On the
// board that arrived as one undifferentiated list, so the advisor had to hold
// the master in their head to see what the proposal actually changed (owner,
// 2026-11-28: "mark the new תמהיל rows so it is visually understandable what
// was touched, what is new, and what isn't").
//
// Everything here is read back from the rows themselves, nothing is stored:
// a new tranche carries source_type AUTOMIX_SOURCE (a saved column), and a
// carried debt keeps every source_* fact of the master row it came from. So
// the reading survives a save and a reload with no column of its own.
//
//   new       a tranche the optimizer wrote, or a row the advisor added after
//   kept      a master debt carried over, every term as the document has it
//   changed   a master debt carried over, then edited on this tab
//   closed    a master debt this mix refinances: on the master, not here

import { owedOnly, PATH_LABEL, type ImportedLoan } from "./credit";
import { PURPOSE_LABEL_OF, type PurposeId } from "./purposes";

/** source_type of every row the optimizer writes. The mark that a mix is its. */
export const AUTOMIX_SOURCE = "תמהיל אוטומטי";

export type Change = { label: string; was: string; now: string };

export type Prov =
  | { kind: "new" }
  | { kind: "kept"; from: ImportedLoan }
  | { kind: "changed"; from: ImportedLoan; changes: Change[]; fields: Set<string> };

/**
 * What a mix's new money repaid, said by the optimizer when the mix is made and
 * kept on the mix (lib/balloon-mix MixMarks). A debt that has no row here was
 * not always repaid: the advisor may have taken its row off since, or put the
 * debt on the master after.
 */
export type Repays = {
  /** Each repaid debt of the master, what it owed, and the purpose its money was lent for. */
  debts: { id: string; to: "housing" | "allPurpose"; balance: number }[];
  /** New money for any purpose that repaid no row of the board whole: what the client gets, and what is due today (arrears, debts the board does not list). */
  cash: number;
  closes: number;
  /** The new rows' sum by purpose, as made. */
  lent: Record<string, number>;
};

export type Provenance = {
  of: Map<string, Prov>;
  /** Master debts this mix pays off, in the master's order. */
  closed: ImportedLoan[];
  /** Master debts that are neither in this mix nor repaid by it (known only with Repays). */
  out: ImportedLoan[];
  counts: { new: number; kept: number; changed: number; closed: number };
};

const SCHEDULE: Record<number, string> = { 1: "שפיצר", 2: "קרן שווה", 3: "בלון חלקי", 4: "בלון מלא" };

const numOr = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const ils = (v: number | null) => (v === null ? "—" : `₪${Math.round(v).toLocaleString("he-IL")}`);
const pct = (v: number | null) => (v === null ? "—" : `${+v.toFixed(2)}%`);
const plain = (v: number | null) => (v === null ? "—" : String(+v.toFixed(2)));

/**
 * The terms a debt is priced on, each with the tolerance under which two
 * readings are the same fact. `field` names the ledger cell that shows it, so
 * the cell can carry the mark too.
 */
const TERMS: {
  field: string;
  label: string;
  read: (l: ImportedLoan) => number | null;
  same: (a: number | null, b: number | null) => boolean;
  show: (v: number | null) => string;
}[] = (() => {
  const eq = (tol: number) => (a: number | null, b: number | null) =>
    a === null || b === null ? a === b : Math.abs(a - b) <= tol;
  return [
    // A kept row's amount is the master's rounded to the shekel (foldMasterRow).
    { field: "amount", label: "סכום", read: (l) => numOr(l.amount), same: eq(1), show: ils },
    { field: "rate", label: "ריבית", read: (l) => numOr(l.rate), same: eq(0.005), show: pct },
    { field: "months", label: "חודשים", read: (l) => numOr(l.months), same: eq(0), show: plain },
    {
      field: "path_id",
      label: "מסלול",
      read: (l) => numOr(l.path_id),
      same: eq(0),
      show: (v) => (v === null ? "—" : PATH_LABEL[v] ?? String(v)),
    },
    {
      field: "amortization_schedule_id",
      label: "לוח סילוקין",
      read: (l) => numOr(l.amortization_schedule_id) ?? 1,
      same: eq(0),
      show: (v) => (v === null ? "—" : SCHEDULE[v] ?? String(v)),
    },
    { field: "anchor", label: "עוגן", read: (l) => numOr(l.anchor), same: eq(0.005), show: pct },
    { field: "anchor_margin", label: "תוספת", read: (l) => numOr(l.anchor_margin), same: eq(0.005), show: pct },
    {
      field: "anchor_interval",
      label: "תדירות שינוי",
      read: (l) => numOr(l.anchor_interval),
      same: eq(0),
      show: (v) => (v === null ? "—" : `${v} חודשים`),
    },
    {
      field: "grace",
      label: "גרייס",
      read: (l) =>
        Math.max(numOr(l.grace_full_months) ?? 0, numOr(l.grace_partial_months) ?? 0, numOr(l.grace_months) ?? 0),
      same: eq(0),
      show: (v) => (v ? `${v} חודשים` : "ללא"),
    },
  ];
})();

/** What the purpose column says, compared as the board's own id. */
const purposeOf = (l: ImportedLoan) => (typeof l.purpose === "string" ? l.purpose : "");

function changesOf(row: ImportedLoan, from: ImportedLoan): { changes: Change[]; fields: Set<string> } {
  const changes: Change[] = [];
  const fields = new Set<string>();
  for (const t of TERMS) {
    const a = t.read(from);
    const b = t.read(row);
    if (t.same(a, b)) continue;
    fields.add(t.field);
    changes.push({ label: t.label, was: t.show(a), now: t.show(b) });
  }
  if ((row.group === "loan") !== (from.group === "loan")) {
    fields.add("group");
    changes.push({ label: "סוג", was: from.group === "loan" ? "הלוואה" : "משכנתא", now: row.group === "loan" ? "הלוואה" : "משכנתא" });
  }
  if (purposeOf(row) !== purposeOf(from)) {
    fields.add("purpose");
    const name = (p: string) => PURPOSE_LABEL_OF[p as PurposeId] ?? "—";
    changes.push({ label: "מטרה", was: name(purposeOf(from)), now: name(purposeOf(row)) });
  }
  return { changes, fields };
}

/**
 * Which master debt a row is. The facts the document printed and nobody types:
 * lender, its own wording of type, track and anchor, the printed charge. Two
 * tranches of one loan can share all of them, so matching is one-to-one and
 * an exact copy is preferred before an edited one (see provenanceOf).
 */
const identity = (l: ImportedLoan, group = true) =>
  [
    group ? l.group ?? "mortgage" : "",
    l.is_guarantor ? "g" : "",
    l.source_bank ?? "",
    l.source_type ?? "",
    l.source_track ?? "",
    l.source_anchor ?? "",
    l.source_monthly ?? "",
  ].join("|");

/**
 * Read a proposal against the master. Null unless the proposal is the
 * optimizer's: a mix the advisor built by hand has no "what the optimizer
 * changed" to show, and marking every row of it חדש would be noise.
 */
export function provenanceOf(rows: ImportedLoan[], master: ImportedLoan[] | null | undefined, repays?: Repays | null): Provenance | null {
  if (!master || !rows.some((r) => r.source_type === AUTOMIX_SOURCE)) return null;

  const of = new Map<string, Prov>();
  const pool = master.filter((l) => (Number(l.amount) || 0) > 0 || l.is_guarantor);
  const used = new Set<string>();
  const paid = repays ? new Set(repays.debts.map((d) => d.id)) : null;
  const keep = (row: ImportedLoan, from: ImportedLoan) => {
    used.add(from.id);
    const diff = changesOf(row, from);
    of.set(row.id, diff.changes.length ? { kind: "changed", from, ...diff } : { kind: "kept", from });
  };
  // The rows that say which debt they are.
  const byId = new Map(pool.map((m) => [m.id, m]));
  for (const row of rows) {
    const from = row.kept_from ? byId.get(row.kept_from) : undefined;
    // (A guarantee that has since turned out to be owed is not in the mix as what it is.)
    if (from && !used.has(from.id) && !!from.is_guarantor === !!row.is_guarantor) keep(row, from);
  }
  // The rest are read by what the document printed. A row typed onto the board
  // is no debt of the master: it prints nothing, and once the mix's own rows
  // say which they are, a row that does not is one the advisor added.
  const said = !!repays || rows.some((r) => r.kept_from);
  const carried = rows.filter((r) => r.source_type !== AUTOMIX_SOURCE && !of.has(r.id) && !(said && !r.kept_from) && !(!r.source_type && !(Number(r.amount) > 0)));
  const far = (a: ImportedLoan, b: ImportedLoan) => [Math.abs((Number(a.amount) || 0) - (Number(b.amount) || 0)), Math.abs((Number(a.rate) || 0) - (Number(b.rate) || 0)), Math.abs((Number(a.months) || 0) - (Number(b.months) || 0))];

  // An exact copy first, then the same debt edited: with two look-alike
  // tranches, the one still matching its twin to the shekel must claim it.
  // Last, a debt whose סוג was changed here: it is still that debt, and was
  // read as new money beside a debt paid off.
  for (const pass of ["exact", "edited", "refiled"] as const) {
    for (const row of carried) {
      if (of.has(row.id) || (pass === "refiled" && !row.source_type)) continue;
      const key = identity(row, pass !== "refiled");
      const alike = pool.filter((m) => !used.has(m.id) && !paid?.has(m.id) && identity(m, pass !== "refiled") === key && (pass !== "exact" || !changesOf(row, m).changes.length));
      // (Of two tranches that print the same, the one nearer to the row.)
      const from = alike.map((m) => ({ m, d: far(row, m) })).sort((x, y) => x.d[0] - y.d[0] || x.d[1] - y.d[1] || x.d[2] - y.d[2])[0]?.m;
      if (from) keep(row, from);
    }
  }
  for (const row of rows) if (!of.has(row.id)) of.set(row.id, { kind: "new" });

  const gone = owedOnly(pool).filter((m) => !used.has(m.id) && (Number(m.amount) || 0) > 0);
  const closed = paid ? gone.filter((m) => paid.has(m.id)) : gone;
  const out = paid ? gone.filter((m) => !paid.has(m.id)) : [];
  const counts = { new: 0, kept: 0, changed: 0, closed: closed.length };
  for (const row of rows) {
    if (row.is_guarantor) continue; // guarantees travel with every mix; not a decision
    counts[of.get(row.id)!.kind]++;
  }
  return { of, closed, out, counts };
}
