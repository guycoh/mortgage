"use client";

// The editing surface: ONE continuous financial table.
//
// Mortgages and consumer loans used to live in two separate tables with two
// saturated headers. They are the same kind of object with the same columns, so
// they now share one grid and one interaction model. What tells them apart is
// a 3px coloured spine on the row's start edge, a worded chip (משכנתא /
// הלוואה), an icon and a faint tint — never colour on its own. A slim divider
// row keeps the two families scannable without breaking the table in half.
//
// Every field the old grid had is still here. The four rarely-touched ones
// (עוגן, תוספת, גרייס, חודשי גרייס) open in a sheet off the row's settings icon,
// so reaching them never reflows the grid.
//
// תדירות שינוי is on the grid rather than in that sheet: both document types now
// fill it on import, and how often a rate resets belongs next to the rate it
// resets — it is the difference between a 3% tranche that stays 3% and one that
// reprices next spring.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowCounterClockwise,
  ArrowsClockwise,
  Bank,
  CircleNotch,
  HandCoins,
  Plus,
  Sliders,
  ShieldWarning,
  Swap,
  Table as TableIcon,
  Trash,
  Warning,
} from "@phosphor-icons/react";
import { schedules } from "@/app/data/amortization_schedules";
import type { LoanPath } from "@/app/data/hooks/useLoanPaths";
import { anchorReading, asEcon, isGrant, priceLoan, todayPayment, type Assume } from "../lib/price";
import Select from "./Select";
import DateField from "./DateField";
import Cut, { type Slice } from "../../ui/Cut";
import Tip from "../../ui/Tip";
import RefiCards, { edgeOf, NewMark } from "../../ui/Refi";
import { BankIcon } from "./bankIcons";
import Money, { fmt } from "./Money";
import RowSettings from "./RowSettings";
import RowRadial from "./RowRadial";
import RowKey from "../../ui/RowKey";
import { annualIRR, rowYield } from "../lib/yield";
import RateAutoToggle from "./RateAutoToggle";
import { useFitInputs } from "../lib/fit-text";
import Btn from "./Btn";
import { settle, snap } from "../lib/transitions";
import Toaster, { type Toast, type ToastTone } from "./Toast";
import {
  FAMILY,
  PATH_IDS,
  PATH_SHORT,
  TRACK_HEX,
  boardMonthly,
  feeOf,
  indexationOf,
  isFxPath,
  isSurety,
  pathIdFromTrack,
  principalOf,
  rateHeat,
  reportedMonthly,
  type DebtGroup,
  type ImportedLoan,
} from "../lib/credit";
import { addMonths, monthsBetween, parseDate, startOfToday, toIso } from "../lib/dates";
import { PURPOSES, PURPOSE_LABEL_OF, defaultPurpose, isRefiPurpose, purposeFamily, type PurposeFamily, type PurposeId } from "../lib/purposes";
import { MORTGAGE_BANKS, OTHER_LENDERS, lenderOf } from "../lib/lenders";
import { isNonbankLender } from "@/app/aa115test/lib/nonbank";
import { freqLabel } from "@/lib/rate-frequency";
import type { AnchorResponse } from "@/lib/anchors/types";
import { provenanceOf, type Prov, type Repays } from "../lib/provenance";
import { fromOf, leftOf, refiPools } from "../lib/refi";

const ORDER: DebtGroup[] = ["mortgage", "loan"];

/**
 * THE SWEEP'S CLOCK.
 *
 * Under two seconds, and gone. A mark that lingers stops being feedback and
 * becomes a state the reader has to dismiss in their head — so the bloom is
 * fully clear well before anyone would reach to get rid of it.
 *
 * The 65ms stagger is the whole trick. Simultaneous is a flash and reads as an
 * error state; too slow and the reader loses that the rows are one event. At
 * 65ms four rows resolve in a fifth of a second — fast enough to be one
 * gesture, slow enough that the eye can follow it down the column.
 */
const FLASH_TOTAL_MS = 1900;
const FLASH_STAGGER_MS = 65;

/** Toast ids only have to be unique within a session, and monotonic for order. */
let toastSeq = 1;

const FAM_ICON = {
  mortgage: <Bank size={12} weight="fill" className="lgr-fam-ico" />,
  loan: <HandCoins size={12} weight="fill" className="lgr-fam-ico" />,
} as const;

/** The family's palette as CSS variables, for a row or for its subtotal bar. */
const famVarsOf = (key: DebtGroup): React.CSSProperties => {
  const fam = FAMILY[key];
  return {
    "--fam": fam.color,
    "--fam-text": fam.text,
    "--fam-tint": fam.tint,
    "--fam-tint-2": fam.tint2,
    "--fam-line": fam.line,
    "--fam-wash": fam.wash,
    "--fam-ring": fam.ring,
  } as React.CSSProperties;
};

/**
 * The guarantee section's bar — slate, not a third family colour and not a
 * warning colour. The two families are identity; this is a different KIND of
 * fact about the board, and a red or amber bar would read as "this debt is in
 * trouble" rather than "this debt is not the client's".
 */
const SURETY_VARS = {
  "--fam": "#64748b",
  "--fam-text": "#475569",
  "--fam-tint": "#eef1f5",
  "--fam-tint-2": "#e2e7ee",
  "--fam-line": "#d3dae3",
  "--fam-wash": "#f7f9fb",
  "--fam-ring": "rgba(100, 116, 139, 0.4)",
} as React.CSSProperties;

/** Fields whose change we mark with the corner tick. */
/** No field moved: the shared empty set rows without a provenance read. */
const NO_FIELDS: ReadonlySet<string> = new Set();

const TRACKED = [
  "amount",
  "rate",
  "months",
  "path_id",
  "amortization_schedule_id",
  "loan_end_date",
  "grace_type_id",
  "grace_months",
  "anchor",
  "anchor_margin",
  "change_frequency",
  "anchor_interval",
  "source_anchor",
  "is_guarantor",
  "indexation",
  "prepayment_fee",
  "purpose",
] as const;

type Baseline = Record<string, ImportedLoan>;

export default function Ledger({
  loans,
  paths,
  annualInflation,
  annualDiscount,
  baseline,
  isBase = false,
  target = null,
  onTarget,
  onChange,
  onSchedule,
  tools,
  master,
  repays,
  clear = false,
  liens = false,
  slot,
}: {
  loans: ImportedLoan[];
  paths: LoanPath[];
  annualInflation: Assume;
  /** שיעור היוון — the board-wide rate ע.נ.נ discounts each row's payments at. */
  annualDiscount: number;
  /** Row values as of the last load / import / save — drives the change marks. */
  baseline: Baseline;
  /**
   * The master mix — what the client owes today. Its amounts are imported fact,
   * so אחוז reads there and never writes: you do not re-slice a mortgage that
   * already exists. Allocation by percentage belongs to a תמהיל חדש or a copy.
   */
  isBase?: boolean;
  /** גובה התמהיל — the figure אחוז is a percentage OF. Null until it is set. */
  target?: number | null;
  onTarget?: (value: number | null) => void;
  onChange: (loans: ImportedLoan[]) => void;
  onSchedule: (loan: ImportedLoan) => void;
  /**
   * Actions on the whole mix, set in the sheet's own header after the add
   * buttons (/aa105test). Absent on /aa102test, where they sit on the strip.
   */
  tools?: React.ReactNode;
  /**
   * The master's rows, on a proposal. A תמהיל אופטימלי tab reads itself
   * against them: which debts it carries untouched, which it closes, what is
   * new money (lib/provenance). Any other mix ignores it.
   */
  master?: ImportedLoan[] | null;
  /** What the mix's new money repaid, as the optimizer said when it made it (lib/provenance Repays). */
  repays?: Repays | null;
  /**
   * The clear sheet (/aa107test): an empty field shows a dash instead of the
   * shape of a zero, so a fixed-rate row's unused עוגן reads as "none", not as 0.00.
   */
  clear?: boolean;
  /**
   * /aa111test: a home loan held by a non-bank lender on a home where a bank also holds a mortgage sits behind it, a
   * second lien (דרגה שנייה); the lender cell says so. Also names the non-bank lenders the shared registry does not know.
   */
  liens?: boolean;
  /**
   * /aa111test: the header's controls go into this element (the board's own bar,
   * which stays on screen) instead of a header of the table's. null while that
   * bar is mounting, undefined on the boards that keep the header.
   */
  slot?: HTMLElement | null;
}) {
  const slotted = slot !== undefined;
  /** /aa111test: the sheet whose column names carry the units, so the rows hold figures only (ui/table.css). */
  const credis = slotted && clear;
  /** The rate being typed, "field:row". Every other one rests at two decimals there, so the points line up. */
  const [typing, setTyping] = useState<string | null>(null);
  const atRest = (field: string, id: string, v: number | null | undefined) => {
    if (!credis || typing === `${field}:${id}` || v === null || v === undefined || !Number.isFinite(Number(v))) return v ?? "";
    return Number(v).toFixed(Math.max(2, (String(v).split(".")[1] ?? "").length));
  };
  const ph = (shape: string) => (clear ? "—" : shape);
  /**
   * The bank that holds the home's first lien (liens only): the first owed mortgage row at a bank. A non-bank home loan
   * beside it is registered behind it. No bank mortgage, no second lien to mark (a non-bank lender alone is first).
   */
  const firstLienBank = useMemo(() => {
    if (!liens) return null;
    const bank = loans.find((l) => l.group === "mortgage" && !l.repaid_loans && !l.is_guarantor && (Number(l.amount) || 0) > 0 && l.source_bank && lenderOf(l.source_bank).kind === "bank" && !isNonbankLender(l.source_bank));
    return bank ? lenderOf(bank.source_bank).name : null;
  }, [liens, loans]);
  /** The clear sheet adds three read-outs after החזר חודשי; every full-width row spans them. */
  const COLS = clear ? 16 : 14;
  const [armed, setArmed] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [anchorBusy, setAnchorBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  /**
   * THE SWEEP.
   *
   * Which rows just changed, and when. `at` is a nonce, not a clock: it keys the
   * overlay so pressing the button twice replays the light rather than leaving a
   * finished animation mounted and inert. `ids` is ordered top-to-bottom, and the
   * index in it is the row's place in the stagger — which is what turns "four
   * numbers changed" into one legible event travelling down the mix instead of
   * four unrelated flashes.
   */
  const [flash, setFlash] = useState<{ ids: string[]; at: number } | null>(null);
  /** The ריבית field that just became automatic — replays the refresh mark on it. */
  const [ratePulse, setRatePulse] = useState<{ id: string; at: number } | null>(null);
  /** Every figure in the grid fits its box on a laptop too — see lib/fit-text. */
  const gridRef = useRef<HTMLDivElement>(null);
  useFitInputs(gridRef, [loans, isBase]);
  useEffect(() => {
    if (!ratePulse) return;
    const t = setTimeout(() => setRatePulse(null), FLASH_TOTAL_MS + 100);
    return () => clearTimeout(t);
  }, [ratePulse]);
  /* While a percent cell has focus the field shows what was TYPED, not what the
     amount rounds back to — otherwise "2" becomes "2.0" under the caret and the
     next keystroke lands in the wrong place. */
  const [pctDraft, setPctDraft] = useState<{ id: string; text: string } | null>(null);
  const today = startOfToday();

  const patch = (id: string, next: Partial<ImportedLoan>) =>
    onChange(loans.map((l) => (l.id === id ? { ...l, ...next } : l)));

  /** Raise a toast. Three on screen at once is the ceiling; older ones drop. */
  const toast = (tone: ToastTone, message: string, detail?: string, ttl = 5200) =>
    setToasts((prev) => [...prev.slice(-2), { id: toastSeq++, tone, message, detail, ttl }]);

  const dismissToast = useCallback(
    (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)),
    []
  );

  // The sweep unmounts once it has finished. Leaving a completed animation in the
  // tree costs a compositor layer per row for nothing, and — more to the point —
  // a `data-flash` that never clears would leave the wells tinted green forever.
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), FLASH_TOTAL_MS + flash.ids.length * FLASH_STAGGER_MS);
    return () => clearTimeout(t);
  }, [flash]);

  const remove = (id: string) => {
    onChange(loans.filter((l) => l.id !== id));
    setArmed(null);
  };

  /** The row just added, so the slotted board can bring it into view. */
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (!slotted || !added.current) return;
    const row = gridRef.current?.querySelector<HTMLElement>(`[data-row="${added.current}"]`);
    if (!row) return;
    added.current = null;
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [slotted, loans]);

  /** Enter moves down the column and Shift+Enter up it, as in a spreadsheet. */
  const moveByEnter = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const from = e.target as HTMLElement;
    if (e.key !== "Enter" || from.tagName !== "INPUT") return;
    const cell = from.closest("td");
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLTableRowElement>("tr.lgr-row"));
    const at = rows.indexOf(from.closest("tr") as HTMLTableRowElement);
    if (!cell || at < 0) return;
    const nth = Array.from(cell.querySelectorAll("input")).indexOf(from as HTMLInputElement);
    const next = rows[at + (e.shiftKey ? -1 : 1)]?.cells[cell.cellIndex]?.querySelectorAll("input")[nth];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  const add = (group: DebtGroup) => {
    const id = crypto.randomUUID();
    added.current = id;
    onChange([
      ...loans,
      {
        id,
        mix_id: loans[0]?.mix_id ?? "",
        path_id: paths[0]?.id ?? 1,
        amount: 0,
        rate: 0,
        months: 0,
        amortization_schedule_id: schedules[0]?.id ?? 1,
        grace_type_id: 1,
        grace_months: 0,
        loan_end_date: null,
        end_date: null,
        group,
        purpose: defaultPurpose(group),
      },
    ]);
  };

  /* --- תאריך סיום and חודשים describe one fact, so they move together ---
     The anchor for the conversion is the row's OWN frame — end minus months —
     not today. An imported row carries a term measured from its report's
     date; anchoring the sync on today silently rewrote that term the moment
     either cell was touched (on a 14-month-old report, editing the end date
     snapped 74 months back to 60 — the exact bug the import just fixed).
     A hand-made row has no dates yet, and there the anchor IS today. */
  const anchorOf = (l: ImportedLoan): Date => {
    const end = parseDate(l.loan_end_date ?? l.end_date);
    const m = Number(l.months) || 0;
    return end && m > 0 ? addMonths(end, -m) : today;
  };
  const setTerm = (id: string, months: number) => {
    const l = loans.find((x) => x.id === id);
    const m = Math.max(0, Math.round(months) || 0);
    const iso = l && m > 0 ? toIso(addMonths(anchorOf(l), m)) : null;
    patch(id, { months: m, loan_end_date: iso, end_date: iso });
  };
  const setEnd = (id: string, iso: string | null) => {
    const l = loans.find((x) => x.id === id);
    const d = iso ? parseDate(iso) : null;
    patch(id, {
      loan_end_date: iso,
      end_date: iso,
      months: l && d ? Math.max(0, monthsBetween(anchorOf(l), d)) : 0,
    });
  };

  /* --- תדירות שינוי: months are the value, the wording is derived from them --- */
  // The grid edits the number. `change_frequency` is a text column other pages
  // read, so it is kept in step rather than left to contradict the integer beside
  // it — one fact, written once, in both shapes.
  const setFreq = (id: string, raw: string) => {
    const months = raw === "" ? null : Math.max(0, Math.round(Number(raw))) || null;
    patch(id, {
      anchor_interval: months,
      change_frequency: freqLabel(months),
      // A new reset period is a new loan's calendar, not the document's.
      reset_fresh: true,
    } as Partial<ImportedLoan>);
  };

  /* --- THE MASTER'S MONEY: יתרת קרן + הצמדת קרן = the balance -------------
     Two cells, one fact. `amount` is the balance every calculation reads and
     it is what the two cells add up to — so editing either one rewrites the
     amount, and the other cell holds still. Typing a principal keeps the
     linkage the letter printed; typing the linkage keeps the principal. See
     principalOf in lib/credit for why the split is stored as the indexation. */
  const digits = (raw: string) => Number(raw.replace(/[^\d]/g, "")) || 0;
  const setPrincipal = (id: string, raw: string) => {
    const l = loans.find((x) => x.id === id);
    if (!l) return;
    patch(id, { amount: digits(raw) + indexationOf(l) });
  };
  const setIndexation = (id: string, raw: string) => {
    const l = loans.find((x) => x.id === id);
    if (!l) return;
    // Empty is empty — a cleared cell means "the letter printed no linkage",
    // which is null in the column and 0 in the arithmetic. principalOf treats
    // both the same, so the balance is unchanged either way.
    const idx = raw.trim() === "" ? null : digits(raw);
    patch(id, { indexation: idx, amount: principalOf(l) + (idx ?? 0) });
  };
  /** הפרשי היוון — a stated cost, part of no balance; null when cleared. */
  const setFee = (id: string, raw: string) =>
    patch(id, { prepayment_fee: raw.trim() === "" ? null : digits(raw) });

  /** The interval in the words an advisor would say, under the figure. */
  const freqNote = (loan: ImportedLoan) => {
    const m = Number(loan.anchor_interval);
    if (loan.anchor_interval === null || loan.anchor_interval === undefined || !Number.isFinite(m) || m <= 0)
      return "";
    if (m === 1) return "כל חודש";
    if (m % 12 === 0) return `${m / 12} שנ׳`;
    return `${m} ח׳`;
  };

  /* --- מסלול: an anchor is priced for ONE track, so changing the track voids it -
     An anchor is the published rate of the family the track is priced off —
     BOI's prime for פריים, the CPI-linked bond curve for מ"צ. Change the track
     and the number in the cell is a rate belonging to a track this row no
     longer is; keeping it, with "עוגן עדכני · ריבית פריים · נכון ל־.." on its
     tooltip, states a fact about prime on a מ"צ row and calls it current.

     So the value and its provenance are dropped together, and the cell says
     what is true: this row has no anchor until one is fetched or typed. The
     dropped figure is not lost — it is named in the note, which is where an
     advisor can read it and decide, rather than a number still sitting in a
     field pretending to price the row.

     ריבית and תוספת are NOT touched. The rate is what the whole mix is costed
     on and blanking it would silently rewrite the client's mortgage; the
     margin is the lender's spread over whatever the anchor is, which is a term
     of the deal rather than a property of the index. */
  const setPath = (id: string, pathId: number) => {
    const l = loans.find((x) => x.id === id);
    if (!l || Number(l.path_id) === pathId) return;
    const before = Number(l.anchor);
    const hadAnchor = l.anchor !== null && l.anchor !== undefined && Number.isFinite(before);
    // Nothing to void on a row that was never anchored — and no warning to
    // raise on one either. Switching a blank row's track is just switching it.
    //
    // The note counts as something to void. Every sentence this cell can carry
    // is about ONE track — "ריבית קבועה — אינה נגזרת מעוגן", "אין כלל תמחור
    // מתועד עבור…" — so a row that keeps its note across a track change is a
    // row explaining itself in terms of a track it no longer is.
    const carries =
      hadAnchor ||
      l.anchor_asof !== undefined ||
      l.anchor_original !== undefined ||
      !!l.anchor_void ||
      !!l.anchor_note;
    // A row on a new track is a new loan: the reset calendar it inherited from
    // the document (next-reset date, opening date) belonged to the old one, so
    // the forecast resets it one full interval out — see firstResetOf.
    // Automatic ריבית survives the switch. The track change clears the anchor,
    // and a row with no anchor reads as "typed" — so an automatic row used to
    // turn manual here and keep the old track's rate beside the new sum.
    const keepAuto = canAuto(l) ? { rate_auto: rateAuto(l) } : {};
    if (!carries) {
      patch(id, { path_id: pathId, reset_fresh: true, ...keepAuto } as Partial<ImportedLoan>);
      return;
    }
    // A fixed track is not priced off anything published, so it is not missing
    // an anchor — it has none by definition, and an amber field telling an
    // advisor to go and fetch one would be the page inventing a problem. The
    // wording is the resolver's own, so the cell says the same thing whether
    // the answer came from the track picker or from the button.
    //
    // A מט"ח track IS anchored, off a foreign money-market rate, and that is
    // just as absent from the registry — so it is not amber either: pointing
    // the advisor at עדכון עוגנים would point them at a button whose only
    // possible answer is "unsupported".
    const anchored =
      pathId !== PATH_IDS.fixedLinked && pathId !== PATH_IDS.fixedUnlinked && !isFxPath(pathId);
    const from = PATH_SHORT[Number(l.path_id)] ?? "המסלול הקודם";
    const to = PATH_SHORT[pathId] ?? "המסלול החדש";
    patch(id, {
      path_id: pathId,
      reset_fresh: true,
      ...keepAuto,
      anchor: null,
      anchor_void: anchored || undefined,
      anchor_note: isFxPath(pathId)
        ? 'מסלול מט"ח — העוגן נקבע בשוק המטבע ואינו מתפרסם בטבלאות בנק ישראל'
        : !anchored
        ? "ריבית קבועה — אינה נגזרת מעוגן"
        : hadAnchor
          ? `העוגן הקודם (${before.toFixed(2)}%) תומחר למסלול ${from} — לחצו עדכון עוגנים כדי לתמחר את ${to}`
          : `אין עוגן למסלול ${to} — לחצו עדכון עוגנים`,
      // Nothing left to restore: what שחזור would put back is the previous
      // track's anchor, which is the exact number this just removed.
      anchor_original: undefined,
      anchor_asof: undefined,
      anchor_source: undefined,
      anchor_family: undefined,
      anchor_verified: undefined,
      anchor_stale: undefined,
      anchor_cadence: undefined,
    } as Partial<ImportedLoan>);
  };

  /* --- עוגן: the name is the value, its margin is the note underneath --- */
  const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(2)}%`;

  /**
   * Is the row still on the track its document described?
   *
   * `source_anchor` is the document's NAME for the anchor ("ריבית פריים"), and
   * the tooltip leads with it. Once the advisor moves the row to another track
   * that name describes the report, not the row — so it is stated only while
   * the two still agree. The document's own words stay on the row either way;
   * the settings sheet prints them under "מהדוח:", where they are attributed.
   */
  const onDocTrack = (loan: ImportedLoan) =>
    !loan.source_track ||
    pathIdFromTrack(loan.source_track, loan.group !== "loan") === Number(loan.path_id);

  /**
   * One of the two rate fields in the עוגן cell.
   *
   * Empty means absent, not zero: a fixed-rate row has no anchor and no margin,
   * and writing 0 into either would claim it is anchored at nothing. So the value
   * clears to null rather than to 0 — which also keeps the numeric columns
   * nullable in the database, the way they are declared.
   */
  /* --- ריבית אוטומטית: עוגן + תוספת, on a proposal's variable rows ---------
     The master is what the client owes, and its rate is the one the document
     printed — never recomputed. A proposal is being designed, and on a prime or
     bond-anchored track its rate IS the anchor plus the margin; typing the sum
     by hand is the step that goes stale. A fixed track has no anchor to add to,
     so it has no switch either. */
  const canAuto = (l: ImportedLoan) => !isBase && [1, 4, 5].includes(Number(l.path_id));
  /** עוגן + תוספת. The anchor is required; an empty margin is a margin of 0. */
  const sumOf = (a: unknown, m: unknown): number | null => {
    if (a === null || a === undefined || a === "") return null;
    const x = Number(a);
    const y = m === null || m === undefined || m === "" ? 0 : Number(m);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return Math.max(0, Math.round((x + y) * 100) / 100);
  };
  /** Explicit when the advisor flipped it; otherwise read off the row — a rate
   *  that already is the sum (or no rate yet) is automatic, a different one was
   *  typed and stays typed. A reload therefore never rewrites a typed rate. */
  const rateAuto = (l: ImportedLoan) => {
    if (!canAuto(l)) return false;
    if (l.rate_auto !== undefined) return l.rate_auto;
    const sum = sumOf(l.anchor, l.anchor_margin);
    const rate = Number(l.rate) || 0;
    return !rate || (sum !== null && Math.abs(rate - sum) < 0.005);
  };
  /** A typed rate that is not the sum of the boxes beside it — the sum, or null when it agrees. */
  const rateMismatch = (l: ImportedLoan): number | null => {
    if (!canAuto(l) || rateAuto(l)) return null;
    const sum = sumOf(l.anchor, l.anchor_margin);
    const rate = Number(l.rate) || 0;
    return sum !== null && rate > 0 && Math.abs(rate - sum) >= 0.005 ? sum : null;
  };
  const toggleAuto = (l: ImportedLoan) => {
    const on = !rateAuto(l);
    const sum = sumOf(l.anchor, l.anchor_margin);
    patch(l.id, { rate_auto: on, ...(on && sum !== null ? { rate: sum } : {}) } as Partial<ImportedLoan>);
    if (on) {
      // The value just became the sum — mark it the way a refreshed anchor is marked.
      setRatePulse({ id: l.id, at: Date.now() });
    } else {
      // Manual means "I will type it" — so the field is ready for the keystroke.
      setRatePulse(null);
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLInputElement>(`input[data-rate-for="${l.id}"]`);
        el?.focus();
        el?.select();
      });
    }
  };

  const numField = (
    loan: ImportedLoan,
    key: "anchor" | "anchor_margin",
    label: string,
    placeholder: string
  ) => (
    <input
      className="lgr-cell lgr-num-in"
      type="number"
      step="0.01"
      aria-label={label}
      title={label}
      // An anchor dropped by a track change is not an empty field — it is a
      // field with something missing, and the row cannot be priced until it is
      // answered. Amber says so from across the desk; the reason is one hover
      // away on the cell, see anchorTip.
      data-state={key === "anchor" && loan.anchor_void ? "warn" : undefined}
      // A placeholder that repeats the column header ("עוגן" over the עוגן
      // column) tells nobody anything; it also made an empty field look filled
      // from two feet away. The shape of the number that belongs here does the
      // work instead, at 40% so it can never be mistaken for a typed value.
      placeholder={ph(placeholder)}
      value={atRest(key, loan.id, loan[key])}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => setTyping(null)}
      onChange={(e) => {
        const v = e.target.value === "" ? null : Number(e.target.value);
        if (credis) setTyping(`${key}:${loan.id}`);
        // On an automatic row ריבית IS עוגן + תוספת, so typing either box
        // reprices it; a half-filled pair leaves nothing to add, and the rate
        // empties rather than keeping a sum that is no longer true.
        const auto = rateAuto(loan);
        const sum = sumOf(key === "anchor" ? v : loan.anchor, key === "anchor_margin" ? v : loan.anchor_margin);
        patch(loan.id, {
          [key]: v,
          ...(auto ? { rate: sum ?? 0, rate_auto: true } : {}),
          // Typing an anchor IS the answer to "this row has no anchor for its
          // track" — so the warning and its note go with the keystroke rather
          // than outliving the thing they asked for.
          ...(key === "anchor" && loan.anchor_void
            ? { anchor_void: undefined, anchor_note: undefined }
            : {}),
        } as Partial<ImportedLoan>);
      }}
    />
  );

  /**
   * The margin the engine really resets this row on, when the printed anchor
   * hides part of it (Mizrahi's built-in, lib/builtin); null when the printed
   * margin is the whole of it. Read through the engine's own anchorReading, so
   * the grid states the figure priceLoan uses: the settled one from the letter,
   * or the history estimate on a row that has none (a board saved before the
   * column, or a hand-typed bond row).
   */
  const builtInOf = (loan: ImportedLoan): { builtIn: number; margin: number } | null => {
    const f = asEcon(annualInflation).forecast;
    const settled = loan.built_in_margin !== undefined;
    if (!settled && !f?.history) return null;
    const r = f ? anchorReading(loan, f) : null;
    const typedMargin = Number(loan.anchor_margin);
    if (r && r.builtIn > 0.001) return { builtIn: r.builtIn, margin: r.margin };
    // No forecast on the board but a settled figure: say it from the row alone.
    const b = Number(loan.built_in_margin);
    if (!r && settled && b > 0.001 && Number.isFinite(typedMargin)) return { builtIn: b, margin: typedMargin + b };
    return null;
  };

  /** The sum spelled out, for the cell's tooltip: anchor + margin = the rate. */
  const anchorTip = (loan: ImportedLoan) => {
    // A row the refresh declined to price says why, and says it here rather than
    // anywhere that would make the grid taller. It is the only place the reason
    // exists, so it comes first.
    if (loan.anchor_note) return loan.anchor_note;
    if (loan.anchor === null && loan.anchor_margin === null)
      return "המסמך לא ציין עוגן לשורה הזו";
    const parts = [(onDocTrack(loan) && loan.source_anchor) || "עוגן"];
    if (loan.anchor !== null && Number.isFinite(Number(loan.anchor)))
      parts.push(`${Number(loan.anchor).toFixed(2)}%`);
    if (loan.anchor_margin !== null && Number.isFinite(Number(loan.anchor_margin)))
      parts.push(`תוספת ${signed(Number(loan.anchor_margin))}`);
    parts.push(`סה"כ ${(Number(loan.rate) || 0).toFixed(2)}%`);
    // The letter's anchor hides part of the margin (lib/builtin). The cells keep
    // the letter's two numbers, so the reason the forecast resets higher than
    // עוגן + תוספת has to be said where those numbers are read.
    const hidden = builtInOf(loan);
    if (hidden)
      parts.push(
        `העוגן במכתב כולל תוספת מובנית של ${hidden.builtIn.toFixed(2)}%, ולכן התוספת בפועל היא ${hidden.margin.toFixed(2)}% ובכל עדכון הריבית תהיה העוגן החדש ועוד תוספת זו`
      );
    // Where a refreshed anchor came from and how old it is. Both are the point of
    // the button: the value is only worth anything if you can see its date, and an
    // unverified source has to say so rather than borrow the credibility of one
    // that was checked against the bank's own price list.
    if (loan.anchor_asof) {
      const [y, m, d] = loan.anchor_asof.split("-");
      parts.push(
        `${loan.anchor_stale ? "העוגן האחרון שפורסם" : "עוגן עדכני"} · ${loan.anchor_source ?? "מקור"} · נכון ל־${d}/${m}/${y}`
      );
      // The cadence is what makes the date mean something: "נכון ל־01/07" says
      // little until you know the curve republishes monthly, and that a figure
      // dated the 1st is the current one for weeks after.
      if (loan.anchor_cadence) parts.push(`מתעדכן ${loan.anchor_cadence}`);
      if (loan.anchor_verified === false) parts.push("המקור טרם אומת מול פרסום הבנק");
    }
    return parts.join(" · ");
  };

  /** Why the cell says what it says — the report's own wording, where there was one. */
  const freqTip = (loan: ImportedLoan) => {
    const m = Number(loan.anchor_interval);
    if (loan.anchor_interval === null || !Number.isFinite(m) || m <= 0)
      return loan.source_track
        ? `המסמך לא ציין תדירות שינוי · מהדוח: ${loan.source_track}`
        : "ריק = הריבית אינה מתעדכנת במחזור קבוע";
    return `הריבית מתעדכנת כל ${m} חודשים${loan.source_track ? ` · מהדוח: ${loan.source_track}` : ""}`;
  };

  /* ------------------------------------------------------------- grouping */
  // Rows with no family (hand-added before an import) sit with the mortgages,
  // which is what the base mix means by default.
  const famOf = (l: ImportedLoan): DebtGroup => (l.group === "loan" ? "loan" : "mortgage");

  /**
   * THREE SECTIONS, TWO OF WHICH ARE THE CLIENT'S.
   *
   * Guarantees are still rows on this board — they are imported fact, they are
   * saved with the mix, and an advisor has to be able to correct one. What they
   * are not is part of any total: see isSurety in lib/credit. So they get a
   * section of their own, last, whose subtotal is stated and then left out of
   * סה"כ — the same shape the Excel export takes, so the sheet and the screen
   * can never quote different numbers at each other.
   */
  const sections = useMemo(() => {
    // ROUNDED PER ROW, then added — because that is what the reader does. Every
    // row prints its payment through Money, which rounds, so a subtotal that
    // sums the raw values and rounds once at the end can miss the column above
    // it by a shekel: 13,870 + 20,999 came to 34,868. The Excel export is forced
    // into the same rule by its SUM() formulas, so this also keeps the sheet and
    // the screen from quoting different numbers at each other.
    const of = (rows: ImportedLoan[]) => ({
      rows,
      amount: rows.reduce((s, l) => s + Math.round(Number(l.amount) || 0), 0),
      monthly: rows.reduce((s, l) => s + Math.round(boardMonthly(l, todayPayment(priceLoan(l, annualInflation)))), 0),
      // The master's two extra sums. `amount` above is already principal +
      // indexation, so the balance is not re-added; these are the parts the
      // master's own columns foot — how much of it is linkage, and what leaving
      // it all would cost.
      indexation: rows.reduce((s, l) => s + indexationOf(l), 0),
      fee: rows.reduce((s, l) => s + feeOf(l), 0),
      ...(clear ? readoutsOf(rows, annualInflation) : NO_READOUTS),
    });
    const owed = loans.filter((l) => !isSurety(l));
    return [
      ...ORDER.map((key) => ({ key, ...of(owed.filter((l) => famOf(l) === key)) })),
      { key: "surety" as const, ...of(loans.filter(isSurety)) },
    ];
  }, [loans, annualInflation, clear]);

  /** The client's own — never the guarantees. */
  const grand = useMemo(() => {
    const own = sections.filter((s) => s.key !== "surety");
    return {
      amount: own.reduce((s, g) => s + g.amount, 0),
      monthly: own.reduce((s, g) => s + g.monthly, 0),
      indexation: own.reduce((s, g) => s + g.indexation, 0),
      fee: own.reduce((s, g) => s + g.fee, 0),
      ...(clear ? readoutsOf(own.flatMap((g) => g.rows), annualInflation) : NO_READOUTS),
    };
  }, [sections, annualInflation, clear]);

  const surety = sections[sections.length - 1];
  /** CREDIS: each section's money by track, laid one after another where it stands in the whole mix (Cut). */
  const cuts = useMemo(() => {
    const all: Slice[] = [];
    let at = 0;
    const of = new Map<string, Slice[]>();
    for (const g of sections) {
      if (g.key === "surety") continue;
      const by = new Map<number, number>();
      for (const l of g.rows) by.set(l.path_id, (by.get(l.path_id) ?? 0) + Math.round(Number(l.amount) || 0));
      const own = [...by].filter(([, v]) => v > 0).sort((a, b) => a[0] - b[0]).map(([path, amount]) => ({ path, amount, at: (at += amount) - amount }));
      of.set(g.key, own);
      all.push(...own);
    }
    return { of, all, sum: at };
  }, [sections]);

  /**
   * A section's rows by purpose, said just above that section's subtotal when
   * it holds מחזור לשיפוץ beside other money (owner, 2026-12-07): how much is
   * refinanced as renovation and how much as housing, with each part's own
   * rate and החזר לשקל. Rounded per row, as the sections are.
   */
  /**
   * A new row's purpose, on a תמהיל אופטימלי tab of the clear sheet: its מטרה
   * cell is drawn in the purpose's colour, and the cells of one purpose that
   * follow each other join into one capsule down the column (owner,
   * 2026-12-07: "the colour to the cell itself, not the entire row").
   */
  const newPurpose = (l: ImportedLoan | undefined): string | null =>
    clear && !credis && l && prov?.of.get(l.id)?.kind === "new" ? (typeof l.purpose === "string" && l.purpose ? l.purpose : "unknown") : null;
  const purposeRun = (rows: ImportedLoan[], i: number): { pp: PurposeFamily; run: "only" | "start" | "mid" | "end" } | null => {
    const me = newPurpose(rows[i]);
    if (!me) return null;
    const up = newPurpose(rows[i - 1]) === me;
    const down = newPurpose(rows[i + 1]) === me;
    return { pp: purposeFamily(me), run: up && down ? "mid" : up ? "end" : down ? "start" : "only" };
  };

  const purposeSums = useMemo(() => {
    type Sum = {
      id: string; label: string; fam: PurposeFamily; refi: boolean; count: number;
      amount: number; monthly: number; from: number; share: number; irr: number | null; perShekel: number | null;
    };
    const out = new Map<string, Sum[]>();
    for (const sec of sections) {
      if (sec.key === "surety" || !sec.rows.some((l) => l.purpose === "refi_renovation")) continue;
      const by = new Map<string, Sum & { rows: ImportedLoan[] }>();
      for (const l of sec.rows) {
        const id = typeof l.purpose === "string" && l.purpose ? l.purpose : "unknown";
        const g = by.get(id) ?? {
          id, label: PURPOSE_LABEL_OF[id as PurposeId] || "לא זוהה", fam: purposeFamily(id), refi: isRefiPurpose(id),
          count: 0, amount: 0, monthly: 0, from: 0, share: 0, irr: null, perShekel: null, rows: [],
        };
        g.rows.push(l);
        g.count += 1;
        g.amount += Math.round(Number(l.amount) || 0);
        g.monthly += Math.round(boardMonthly(l, todayPayment(priceLoan(l, annualInflation))));
        by.set(id, g);
      }
      if (by.size < 2) continue;
      // The money the mix refinances first, then what stays; each by size. The
      // share bars tile the section in that order, start edge to end.
      const list = [...by.values()].sort((a, b) => Number(b.refi) - Number(a.refi) || b.amount - a.amount);
      const total = list.reduce((s, g) => s + Math.max(0, g.amount), 0) || 1;
      let at = 0;
      out.set(
        sec.key,
        list.map(({ rows, ...g }) => {
          const r = clear ? readoutsOf(rows, annualInflation) : NO_READOUTS;
          const sum = { ...g, ...r, from: at / total, share: Math.max(0, g.amount) / total };
          at += Math.max(0, g.amount);
          return sum;
        })
      );
    }
    return out;
  }, [sections, annualInflation, clear]);

  /* ---------------------------------------------------- מה השתנה מהמשכנתא */
  // On a תמהיל אופטימלי tab every row says where it stands against the
  // mortgage the client has today, and the debts it pays off are listed under
  // the mix so the eye can see what left. Null everywhere else.
  const prov = useMemo(() => (isBase ? null : provenanceOf(loans, master, repays)), [isBase, loans, master, repays]);
  /** CREDIS: which of the closed debts each מחזור row stands for (lib/refi). */
  const pools = useMemo(() => refiPools(credis ? loans : [], credis ? prov : null, repays), [credis, loans, prov, repays]);
  /** A row's payment as the sheet prints it. */
  const payOf = useCallback((l: ImportedLoan) => Math.round(boardMonthly(l, todayPayment(priceLoan(l, annualInflation)))), [annualInflation]);
  /** The מחזור rows that follow one another for one purpose are one plate down the column: where this row lies in it. */
  const plateOf = (rows: ImportedLoan[], i: number) => {
    const pool = pools.get(rows[i].id);
    if (!pool) return null;
    const same = (l: ImportedLoan | undefined) => !!l && pools.get(l.id) === pool;
    let from = i;
    let to = i;
    while (same(rows[from - 1])) from--;
    while (same(rows[to + 1])) to++;
    return { pool, k: i - from, n: to - from + 1, run: `${pool.id}:${rows[from].id}` };
  };
  /** CREDIS: new rows that follow one another stand on one plate across the sheet, a plate for each מחזור. Where a row lies on it. */
  const freshOf = (rows: ImportedLoan[], i: number): "only" | "first" | "mid" | "last" | undefined => {
    const fresh = (l: ImportedLoan | undefined) => !!l && !l.is_guarantor && prov?.of.get(l.id)?.kind === "new";
    if (!credis || !fresh(rows[i])) return undefined;
    const same = (l: ImportedLoan | undefined) => fresh(l) && pools.get(l!.id) === pools.get(rows[i].id);
    const [up, down] = [same(rows[i - 1]), same(rows[i + 1])];
    return up && down ? "mid" : up ? "last" : down ? "first" : "only";
  };
  /** The closed debts' figures, read as the master reads them; and today's debts
   *  that the mix neither has nor repaid (lib/refi leftOf). */
  const { closed, out } = useMemo(() => {
    const lines = (ls: ImportedLoan[]) => ls.map((l) => ({ loan: l, monthly: payOf(l) }));
    const left = leftOf(loans, prov, credis ? repays : null, pools);
    return { closed: lines(left.closed), out: lines(left.out) };
  }, [prov, pools, loans, repays, credis, payOf]);

  /* ------------------------------------------------------------------ אחוז */
  // THE PERCENT HAS TO BE A PERCENT OF SOMETHING THAT HOLDS STILL.
  // Dividing by the running total is the trap: typing 25 moves the numerator
  // and the denominator together, so the row never lands on 25 and the figure
  // argues with what was just typed. גובה התמהיל is set once and does not move
  // while rows are being allocated against it, so it is the divisor whenever it
  // exists. With none set the column still READS — as a share of the mix as it
  // stands — it just cannot be written, which is the honest state rather than
  // an input that silently does nothing.
  const base = Number(target) || 0;
  const denom = base || grand.amount;
  /** Writable only on a proposal, and only once there is a total to divide by. */
  const canWritePct = !isBase && !!onTarget && base > 0;
  const remaining = base ? base - grand.amount : 0;

  const setPct = (id: string, raw: string) => {
    if (!base) return;
    const pct = Number(raw);
    if (raw === "" || !Number.isFinite(pct)) return;
    patch(id, { amount: Math.max(0, Math.round((pct / 100) * base)) });
  };

  const dirtyOf = (loan: ImportedLoan) => {
    const base = baseline[loan.id];
    if (!base) return new Set<string>(); // a row added after the snapshot
    const out = new Set<string>();
    for (const k of TRACKED) {
      const a = loan[k as keyof ImportedLoan] ?? null;
      const b = base[k as keyof ImportedLoan] ?? null;
      if (String(a) !== String(b)) out.add(k);
    }
    return out;
  };

  const addBtns = (size: "sm" | "md" = "sm") => (
    <div className="v5-join flex items-center gap-1.5" role="group" aria-label="הוספת שורה">
      {ORDER.map((key) => (
        <Btn
          key={key}
          className={`lgr-btn lgr-btn-fam ${size === "sm" ? "lgr-btn-sm" : ""}`}
          data-role="add"
          style={
            {
              "--fam": FAMILY[key].color,
              "--fam-text": FAMILY[key].text,
              "--fam-tint": FAMILY[key].tint,
              "--fam-tint-2": FAMILY[key].tint2,
              "--fam-line": FAMILY[key].line,
              "--fam-ring": FAMILY[key].ring,
              "--fam-wash": FAMILY[key].wash,
            } as React.CSSProperties
          }
          onClick={() => add(key)}
        >
          <Plus size={13} weight="bold" />
          {FAMILY[key].label}
        </Btn>
      ))}
    </div>
  );

  /** Add a row from the bottom, so a long list never sends you back up. */
  const addRow = (
    <tr className="lgr-addrow">
      <td colSpan={COLS}>
        <div className="lgr-addrow-in">
          {addBtns()}
          <span className="lgr-addrow-hint">הוספת שורה ריקה לתמהיל</span>
        </div>
      </td>
    </tr>
  );

  const sheetLoan = sheet ? loans.find((l) => l.id === sheet.id) : null;

  /* ------------------------------------------------- עדכון עוגנים ------- */
  /**
   * Replace each variable row's anchor with what that anchor is worth NOW.
   *
   * The anchor on an imported row is the one that priced the tranche on the day
   * it was taken — 0.97% on a five-year track struck in 2022. To ask what
   * recycling that tranche would cost you need the same anchor today, and the
   * two are different facts about the same track rather than a correction of one
   * by the other. So the original is kept on the row and can be put back.
   *
   * One request for the whole mix. The server holds the published tables; the
   * board sends only what prices a row — lender, track, reset period — and gets
   * a verdict per row. Anything it will not price is left exactly as it was,
   * because a made-up anchor walks straight into a repayment schedule.
   */
  const refreshAnchors = async () => {
    if (anchorBusy) return;
    setAnchorBusy(true);
    setFlash(null);
    try {
      const res = await fetch("/api/simulator/anchors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: loans.map((l) => ({
            rowId: l.id,
            // The registry is keyed by the short name, not the document's legal
            // one: "הבנק הבינלאומי הראשון לישראל בע\"מ" is הבינלאומי here.
            bank: l.source_bank ? lenderOf(l.source_bank).name : "",
            pathId: Number(l.path_id) || 0,
            resetMonths:
              l.anchor_interval === null || l.anchor_interval === undefined
                ? null
                : Number(l.anchor_interval) || null,
          })),
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const data: AnchorResponse = await res.json();

      const byId = new Map(data.rows.map((r) => [r.rowId, r]));
      const changed: string[] = [];
      let updated = 0;
      let eligible = 0;
      /** Rows that came back with a real anchor — whether or not it moved. */
      let resolved = 0;
      /** Why rows could not be priced, one entry each, for the message. */
      const reasons: string[] = [];

      const next = loans.map((l) => {
        const r = byId.get(l.id);
        if (!r) return l;
        // NOT_APPLICABLE is a fixed row, which was never a candidate. Only the
        // rows that SHOULD have priced count towards "3 מתוך 4".
        if (r.status !== "NOT_APPLICABLE") eligible++;
        if (r.status !== "RESOLVED" || r.anchor === undefined) {
          if (r.status !== "NOT_APPLICABLE" && r.reason) reasons.push(r.reason);
          // A row that could not be priced keeps no claim to currency. Leaving
          // "נכון ל־" and a family label on it lets a stamp from an earlier run
          // — an earlier TRACK, even — outlive the answer that produced it.
          return {
            ...l,
            anchor_note: r.reason ?? undefined,
            anchor_asof: undefined,
            anchor_source: undefined,
            anchor_family: undefined,
            anchor_verified: undefined,
            anchor_stale: undefined,
            anchor_cadence: undefined,
          };
        }
        resolved++;
        const before = Number(l.anchor);
        const had = l.anchor !== null && l.anchor !== undefined && Number.isFinite(before);
        // SAME NUMBER IS NOT SAME ANCHOR. "Already current" is a claim about the
        // row's own anchor, so it holds only where the row was priced off the
        // same published table last time. Two families worth 4.10% today are
        // still two families, and a row that has just moved between them has
        // been RE-priced — which is the change the sweep and the count are for.
        const sameFamily = !l.anchor_family || l.anchor_family === r.family;
        if (had && sameFamily && Math.abs(before - r.anchor) < 0.0005) {
          // Already current. Not a change, and not a failure either.
          return {
            ...l,
            anchor_asof: r.effectiveAt,
            anchor_source: r.familyLabel,
            anchor_family: r.family,
            anchor_verified: r.verified,
            anchor_stale: r.stale,
            anchor_cadence: r.cadence,
            anchor_void: undefined,
            anchor_note: undefined,
          };
        }
        updated++;
        // Collected in row order, because the stagger reads down the board.
        changed.push(l.id);
        return {
          ...l,
          // Written once. Pressing the button twice must not overwrite the
          // client's own anchor with the previous refresh's value.
          anchor_original: l.anchor_original !== undefined ? l.anchor_original : (had ? before : null),
          anchor: r.anchor,
          // ריבית follows the new anchor ONLY on a row whose rate is automatic
          // (עוגן + תוספת). A rate the advisor typed is theirs: the refresh
          // moves the anchor beside it and leaves the rate alone — the field
          // turns red if the two now disagree, which is the point.
          ...(canAuto(l) ? { rate_auto: rateAuto(l) } : {}),
          rate: rateAuto(l) ? sumOf(r.anchor, l.anchor_margin) ?? l.rate : l.rate,
          anchor_asof: r.effectiveAt,
          anchor_source: r.familyLabel,
          anchor_family: r.family,
          anchor_verified: r.verified,
          anchor_stale: r.stale,
          anchor_cadence: r.cadence,
          // The row has an anchor for its current track again, which is exactly
          // what the void was waiting for.
          anchor_void: undefined,
          anchor_note: undefined,
        };
      });

      onChange(next);

      // The light only fires on rows that actually moved. Sweeping a row whose
      // anchor was already current would be the animation telling a small lie.
      if (changed.length) setFlash({ ids: changed, at: Date.now() });

      // THREE OUTCOMES, AND THEY ARE NOT THE SAME SENTENCE.
      //
      // `updated` moved, `resolved − updated` were checked and already right,
      // and `eligible − resolved` could not be priced at all. The message used
      // to run the last two together: a mix where nothing resolved said
      // "העוגנים כבר עדכניים" — the button reporting success for rows it never
      // got an answer for, which is exactly what a row that has just changed
      // track looks like from here. Whatever is said, no row is left claiming a
      // currency the refresh did not establish (see the write above).
      const current = resolved - updated;
      const missed = eligible - resolved;
      // Only what the advisor can act on. How old our cache is, is our problem —
      // the button's whole promise is that pressing it gives the current anchor,
      // and reporting our own staleness to the person who just pressed it makes
      // them audit our plumbing instead of reading their client's mortgage.
      // Freshness is enforced upstream; see docs/mortgage-anchor-sources.md.
      const wasCurrent =
        current === 0 ? "" : current === 1 ? "עוגן אחד כבר היה עדכני" : `${current} עוגנים כבר היו עדכניים`;
      const notPriced =
        missed === 0
          ? ""
          : `${missed === 1 ? "שורה אחת" : `${missed} שורות`} ללא שינוי — חסר מידע לזיהוי העוגן`;

      if (eligible === 0) {
        toast("neutral", "אין בתמהיל מסלולים הנגזרים מעוגן", "כל השורות בריבית קבועה");
      } else if (resolved === 0) {
        // Nothing came back. The reason is the whole message — it is the only
        // thing that tells the advisor what to fill in to get an answer. The
        // commonest one, not the first: with four rows short of a תדירות שינוי
        // and one from a lender with no rule on record, the sentence should be
        // about the four. Each row still carries its own on its tooltip.
        const tally = new Map<string, number>();
        for (const why of reasons) tally.set(why, (tally.get(why) ?? 0) + 1);
        const commonest = Array.from(tally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
        toast(
          "neg",
          eligible === 1 ? "לא נמצא עוגן מפורסם לשורה" : `לא נמצא עוגן מפורסם ל־${eligible} השורות`,
          commonest
        );
      } else if (updated === 0) {
        // The headline already says every anchor that answered was current, so
        // the second line is only what did not.
        toast("neutral", "העוגנים כבר עדכניים", notPriced || undefined);
      } else {
        toast(
          "pos",
          updated === 1 ? "עודכן עוגן אחד לפי בנק ישראל" : `עודכנו ${updated} עוגנים לפי בנק ישראל`,
          [wasCurrent, notPriced].filter(Boolean).join(" · ") || undefined
        );
      }
    } catch {
      toast("neg", "לא ניתן היה לקבל עוגנים עדכניים", "השורות נותרו ללא שינוי");
    } finally {
      setAnchorBusy(false);
    }
  };

  /** Put every refreshed row back to the anchor its document stated. */
  const restoreAnchors = () => {
    onChange(
      loans.map((l) => {
        if (l.anchor_original === undefined) return l;
        const back = l.anchor_original;
        return {
          ...l,
          anchor: back,
          rate: rateAuto(l) && back !== null ? sumOf(back, l.anchor_margin) ?? l.rate : l.rate,
          anchor_original: undefined,
          anchor_asof: undefined,
          anchor_source: undefined,
          anchor_family: undefined,
          anchor_verified: undefined,
          anchor_stale: undefined,
          anchor_cadence: undefined,
          anchor_note: undefined,
        };
      })
    );
    setFlash(null);
    toast("neutral", "הוחזרו העוגנים מהמסמך", "הריביות חושבו מחדש מהתוספת המקורית");
  };

  const refreshed = loans.filter((l) => l.anchor_original !== undefined).length;

  /** A row's place in the sweep, or -1 if it did not change on this run. */
  const flashOrder = (id: string) => (flash ? flash.ids.indexOf(id) : -1);

  /* What can be done to the whole mix: in the table's own header, or in the
     bar the board gives it (slot). */
  const controls = (
    <>
        {/* גובה התמהיל, and what is left of it. Only on a proposal: the master
            mix is a balance, not a budget, and giving it a target would invite
            editing the client's actual debt to fit a round number. */}
        {!isBase && onTarget && (
          <div className="lgr-target">
            <label className="lgr-target-field">
              <span>גובה התמהיל</span>
              <input
                className="lgr-cell lgr-num-in"
                inputMode="numeric"
                placeholder={ph("0")}
                aria-label="גובה התמהיל"
                value={target ? Number(target).toLocaleString("he-IL") : ""}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => onTarget(Number(e.target.value.replace(/[^\d]/g, "")) || null)}
              />
            </label>
            {base > 0 && (
              <span
                className="lgr-target-left"
                data-over={remaining < 0 || undefined}
                data-done={remaining === 0 || undefined}
                title={
                  remaining < 0
                    ? "שויך יותר מגובה התמהיל"
                    : remaining > 0
                      ? "נותר לשייך למסלולים"
                      : "התמהיל משויך במלואו"
                }
              >
                יתרה לשיוך
                <b>{remaining.toLocaleString("he-IL")}</b>
              </span>
            )}
          </div>
        )}

        {/* עדכון עוגנים.
            PROPOSALS ONLY. The master mix is what the client owes today, read off
            their documents — replacing its anchors with this month's would
            overwrite the record with a simulation and leave nothing to compare
            against. On a copy the same act is the whole question: what would this
            tranche cost if it repriced now?

            CREDIS has it over the עוגן column itself (SheetHead), its name on a
            tag (owner, 2026-12-25); what stays up here is the way back, once
            there is one. */}
        {!isBase && (!credis || (refreshed > 0 && !anchorBusy)) && (
          <div className="lgr-anchor-bar">
            {!credis && (
            <Btn className="lgr-btn lgr-btn-sm" data-role="act" data-tone="amber" onClick={refreshAnchors} disabled={anchorBusy}>
              {anchorBusy ? (
                <CircleNotch size={13} weight="bold" className="lgr-spin" />
              ) : (
                <ArrowsClockwise size={13} weight="bold" />
              )}
              עדכון עוגנים
            </Btn>
            )}
            {/* Only once there is something to go back TO. An always-present
                restore implies the board is in a state that needs undoing. */}
            <AnimatePresence initial={credis}>
              {refreshed > 0 && !anchorBusy && (
                <motion.div
                  initial={{ opacity: 0, x: 6, scale: 0.96 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 6, scale: 0.96, transition: { duration: 0.14 } }}
                  transition={snap}
                >
                  <Btn className="lgr-btn lgr-btn-sm" data-role="act" title={credis ? "החזרת העוגנים שהיו לפני העדכון" : undefined} aria-label="שחזור עוגנים" onClick={restoreAnchors}>
                    <ArrowCounterClockwise size={credis ? 18 : 13} weight={credis ? "duotone" : "bold"} />
                    {credis ? "שחזור עוגנים" : "שחזור"}
                  </Btn>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div className="ms-auto">{addBtns()}</div>
        {tools}
    </>
  );

  /* ------------------------------------------------------------------- ui */
  return (
    // No clipping on this card on purpose: `overflow: hidden` would make it the
    // containing block for the table's sticky header and totals bar, and a box
    // that never scrolls pins them in place — they would slide away with the
    // page instead of holding. Visible overflow hands them the page as their
    // scroller, which is the point now that the list is not boxed.
    <section className="lgr-card">
      {slotted ? (
        slot && createPortal(controls, slot)
      ) : (
        <header className="lgr-head">
          <h2 className="lgr-title">התחייבויות בתמהיל</h2>
          <span className="lgr-count">{loans.length}</span>
          {controls}
        </header>
      )}

    {/* The key to the row marks, in the marks' own shapes, with how many
        of each: the whole proposal read against today in one line. Its own
        band under the header, not in it: the header is full at 1917px and
        the key pushed the mix's tools onto a second line. */}
      {prov && (
        <div className="lgr-prov-key" role="note" aria-label="מה השתנה מהמשכנתא הנוכחית">
          {prov.counts.new > 0 && (
            <span className="lgr-prov" data-k="new">{credis && <NewMark />}חדש <b>{prov.counts.new}</b></span>
          )}
          {prov.counts.kept > 0 && (
            <span className="lgr-prov" data-k="kept">ללא שינוי <b>{prov.counts.kept}</b></span>
          )}
          {prov.counts.changed > 0 && (
            <span className="lgr-prov" data-k="changed">שונה <b>{prov.counts.changed}</b></span>
          )}
          {closed.length > 0 && (
            <span className="lgr-prov" data-k="closed">ממוחזר <b>{closed.length}</b></span>
          )}
        </div>
      )}


      {loans.length === 0 ? (
        <div className="lgr-empty">
          <span
            className="grid size-10 place-items-center rounded-lg border"
            style={{ borderColor: "var(--line-2)", color: "var(--lgr-4)" }}
          >
            <Bank size={19} />
          </span>
          התמהיל ריק — גררו דוח אשראי למעלה, או הוסיפו שורה ידנית.
          <div className="mt-1">{addBtns("md")}</div>
        </div>
      ) : (
        // The board is as tall as the debts are many. A report with forty
        // liabilities used to become a small scrolling window inside a
        // full-height page — two scrollbars fighting, and no way to see the
        // list whole. The page is the only scroller now; the header and the
        // totals bar stay put on their own.
        <div ref={gridRef} className="lgr-grid-fit" onKeyDown={slotted ? moveByEnter : undefined}>
          <table className="lgr-table" data-mix={credis ? (isBase ? "today" : "proposal") : undefined}>
            <colgroup>
              {/* Fourteen columns summing to 100. תאריך סיום is the one that must
                  not be squeezed: a ten-character date plus the calendar button
                  is the widest fixed content in the grid, and shaving it is what
                  put the button on top of the digits. It gets 10% here, and the
                  button's space is reserved in padding rather than hoped for —
                  see .lgr-date-in.

                  גוף מימון costs 9.5%, and 2.5 of those came back out of סכום:
                  the lender used to ride inside the amount cell as a 14px disc
                  with a 26px reserved lane and another 34px for its tags, on a
                  cell that also had to hold a six-figure number. Giving the
                  lender its own column hands סכום back to the money. The rest is
                  half a point each off six columns that were carrying slack. */}
              {/* THE MASTER IS THE SAME SHEET WITH ITS MONEY TAKEN APART.
                  A payoff letter prints the balance as יתרת קרן and הצמדת קרן,
                  and prices leaving it as הפרשי היוון. On the master those are
                  the row's facts, so the סכום column becomes a pair — the two
                  parts, joined the way עוגן / תוספת are — and the fee gets a
                  column of its own beside it. אחוז leaves the master: a share
                  the mix cannot be re-cut by is a reading, and it still reads,
                  as the figure beside the meter under the family chip. Both
                  layouts are fourteen columns, so every colSpan below holds.
                  Where the master narrows a column it narrows the ones that
                  were carrying slack — never תאריך סיום, see .lgr-date-in. */}
              {/* THE MASTER'S BUDGET, MEASURED RATHER THAN GUESSED.
                  6.75% gave סוג 72px of usable cell and the family chip needs
                  91 — so "משכנתא" hung 19px into מטרה, printing the chip over
                  the purpose beside it. Nothing in the row had slack to lend:
                  measured at 1280px every other column sat within 0–4px of its
                  content. The room came from the controls instead — an in-grid
                  select was spending 44px of chrome on a 32px word (see
                  .lgr-cell.lgr-sel-btn) — which pays for סוג's chip and for
                  מטרה to hold nine of its eleven values whole. */}
              {/* FOURTEEN COLUMNS, and the widths are the measured ones.
                  שת"פ / ע.נ.נ lived here for a while and its 6% came out of the
                  three columns that carry words — סוג read "משכ…", מטרה "כל מט…",
                  גוף מימון "הבינ…". Both figures are read-outs rather than
                  inputs, so they belong in the row sheet beside גרייס, and the
                  6% goes back where it was taken from.

                  The control chrome stays trimmed (theme.css: the in-grid select
                  at 5/4 with a 2px gap, the lender inset at 6px, the family chip
                  at 6px). It was never the column's to spend, and it is what
                  lets these widths hold at 1280px with room over the measurement
                  — which this font stack needs, because Hebrew paints wider than
                  it measures (CLAUDE.md §8). */}
              {(credis
                ? // the clear sheet's columns, re-measured for 34px wells 7px off their
                  // lines at 1536: the names are one line each and no figure is cut
                  isBase
                  ? [6.05, 6.44, 7.76, 11.18, 5.65, 5.91, 5.92, 7.5, 5.19, 4.01, 6.71, 7.43, 6.9, 4.87, 5.65, 2.83].map((w) => `${w}%`)
                  : [6.11, 7.43, 8.43, 7.63, 4.6, 6.04, 6.05, 7.82, 5.79, 5.06, 6.71, 7.43, 6.97, 5.06, 5.79, 3.08].map((w) => `${w}%`)
                : clear
                ? isBase
                  ? [6.75, 6.5, 7.75, 11.5, 4.75, 5.75, 6.25, 8.75, 4.75, 4, 4.75, 8, 7, 5.5, 5, 3].map((w) => `${w}%`)
                  : [6.75, 7.5, 8, 10, 4.75, 6, 6.25, 8.75, 4.75, 4, 4.75, 8, 7, 5.5, 5, 3].map((w) => `${w}%`)
                : isBase
                ? [
                    "8.5%", // סוג — the family chip, with headroom over "משכנתא"
                    "7.5%", // מטרה — "כל מטרה" measures 41px and paints wider
                    "9%", // גוף מימון — "מזרחי טפחות", the longest name the registry gives
                    "12.25%", // יתרת קרן / הצמדת קרן — 11.75 clipped "230,835"
                    "5.5%", // הפרשי היוון — a fee figure under a two-line header
                    "6.25%", // מסלול — "פריים" with its dot and caret
                    "7%", // לוח סילוקין — "בלון חלקי" is the value that sets it
                    "9.25%", // עוגן / תוספת — the split header needs the width
                    "4.75%", // ריבית % — "6.63" was losing its last digit at 4.5
                    "4.25%", // תדירות שינוי
                    "4.6%", // חודשים — the input and its "26.8 שנ׳" caption
                    "9.5%", // תאריך סיום — ten characters plus the calendar button
                    "6.25%", // החזר חודשי — the totals row's ₪ figure sets this
                    "5.4%", // actions — three hover-only glyphs
                  ]
                : [
                    "8.5%", // סוג
                    "7.75%", // מטרה — a select; "קבוצת רכישה" is the value that sets it
                    "9%", // גוף מימון
                    "10%", // סכום
                    "6%", // אחוז
                    "6.75%", // מסלול
                    "7%", // לוח סילוקין
                    "9.25%", // עוגן / תוספת
                    "5%", // ריבית %
                    "5%", // תדירות שינוי
                    "4.6%", // חודשים
                    "9.5%", // תאריך סיום
                    "6.25%", // החזר חודשי
                    "5.4%", // actions
                  ]
              ).map((w, i) => (
                <col key={i} style={{ width: w }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {credis ? (
                  <SheetHead today={isBase} anchors={isBase ? undefined : { busy: anchorBusy, go: refreshAnchors }} />
                ) : (
                  <>
                    <th>סוג</th>
                    {/* מטרת ההלוואה, beside the type it qualifies: "משכנתא" says what
                        the debt is, "כל מטרה" says what it was for, and the second
                        changes how the first reads. */}
                    <th>מטרה</th>
                    <th>גוף מימון</th>
                    {isBase ? (
                      <>
                        {/* The balance, in the two parts the bank prints it in.
                            The header splits on the pair's own grid so each word
                            sits over the box it names — the same device as עוגן /
                            תוספת, and for the same reason. */}
                        <th title="יתרת קרן + הצמדת קרן = היתרה שכל חישוב מבוסס עליה">
                          <span className="lgr-th-pair lgr-th-pair-money">
                            <span>יתרת קרן</span>
                            <span className="lgr-th-pair-b">הצמדת קרן</span>
                          </span>
                        </th>
                        {/* Wrapped, not widened: the 15th column left this header a
                            few pixels short and the grid has no slack to take from
                            (measured — every other column sits at 0 px of spare).
                            The header row is already two lines tall for תדירות שינוי
                            and שת"פ/ע.נ.נ, so a second line here costs nothing. */}
                        <th title="עמלת פרעון מוקדם — מה עולה לצאת מהמסלול היום. אינה חלק מהיתרה; נכללת בהעתק רק אם בוחרים ״שכפול עם עמלות״">
                          <span className="lgr-th-2">
                            הפרשי
                            <br />
                            היוון
                          </span>
                        </th>
                      </>
                    ) : (
                      <>
                        <th>סכום</th>
                        {/* the same fact as סכום in the other unit, so it sits beside it
                            rather than at the far edge of the grid */}
                        <th>אחוז</th>
                      </>
                    )}
                    <th>מסלול</th>
                    <th>
                      <span className="lgr-th-2">
                        לוח
                        <br />
                        סילוקין
                      </span>
                    </th>
                    {/* one header for the paired field, so both halves are named and
                        the margin's unit is stated once instead of per row */}
                    {/* One <th> over a paired cell, split on the same 1fr/56px grid the
                        pair uses, so "תוספת" sits over the תוספת box instead of trailing
                        off the end of the column. It leads ריבית now: the parts are
                        read before the total they add up to. */}
                    <th>
                      <span className="lgr-th-pair">
                        <span>עוגן %</span>
                        <span className="lgr-th-pair-b">תוספת %</span>
                      </span>
                    </th>
                    <th>ריבית %</th>
                    <th title="תדירות שינוי הריבית, בחודשים">
                      <span className="lgr-th-2">
                        תדירות
                        <br />
                        שינוי
                      </span>
                    </th>
                    <th>חודשים</th>
                    <th>תאריך סיום</th>
                    {/* the unit lives in the header, so it is stated once instead of
                        once per row — and the figures below keep a clean right edge */}
                    <th>החזר חודשי</th>
                    {clear && (
                      <>
                        <th title="שיעור התשואה הפנימי של לוח התשלומים, שנתי אפקטיבי">שת״פ</th>
                        <th title="סך כל התשלומים לכל שקל של יתרה">
                          <span className="lgr-th-2">
                            החזר
                            <br />
                            לשקל
                          </span>
                        </th>
                      </>
                    )}
                  </>
                )}
                <th />
              </tr>
            </thead>

            <AnimatePresence initial={false} mode="popLayout">
            <tbody>
              {sections.map((g) => {
                if (!g.rows.length) return null;
                const isSuretySection = g.key === "surety";

                return (
                  <Fragment key={g.key}>
                    {/* WHERE THE CLIENT'S LEDGER ENDS.
                        The guarantee block used to run on from the loans as if
                        it were a third family, and with the grand total below it
                        the eye had no reason to stop. So the mix is closed first
                        — its add-row, then a band of the page itself showing
                        through the card — and the guarantees open afterwards
                        under a heading of their own. The heading is the word and
                        nothing else: the bar below it already carries the
                        "לא נכלל בסה"כ" chip, the grand total says ללא ערבויות,
                        and every row is tagged ערב, so a sentence here was the
                        fourth statement of one fact. */}
                    {isSuretySection && (
                      <>
                        {!slotted && addRow}
                        <tr className="lgr-sec-gap" aria-hidden>
                          <td colSpan={COLS} />
                        </tr>
                        <tr className="lgr-surety-head">
                          <td colSpan={COLS}>
                            <div className="lgr-surety-head-in">
                              <ShieldWarning size={14} weight="fill" />
                              <span className="lgr-surety-head-t">ערבויות</span>
                            </div>
                          </td>
                        </tr>
                      </>
                    )}
                    {g.rows.map((loan, ri) => {
                      // THE FAMILY IS THE ROW'S, NOT THE SECTION'S. The guarantee
                      // section holds both families at once — a guaranteed
                      // mortgage is still a mortgage, and its chip, its spine and
                      // its rate thresholds all have to say so.
                      const key = famOf(loan);
                      const fam = FAMILY[key];
                      const famVars = {
                        "--fam": fam.color,
                        "--fam-text": fam.text,
                        "--fam-tint": fam.tint,
                        "--fam-tint-2": fam.tint2,
                        "--fam-line": fam.line,
                        "--fam-wash": fam.wash,
                        "--fam-ring": fam.ring,
                      } as React.CSSProperties;

                      const res = priceLoan(loan, annualInflation);
                      const dirty = dirtyOf(loan);
                      const amount = Number(loan.amount) || 0;
                      const months = Number(loan.months) || 0;
                      const end = parseDate(loan.loan_end_date ?? loan.end_date);
                      // a priced row with no term cannot be amortized at all
                      const noTerm = amount > 0 && months <= 0;
                      // an already-elapsed end date is stale data, not a blocker
                      const stale = !!end && end < today;
                      const flag = noTerm ? "err" : stale ? "warn" : undefined;
                      // החזר חודשי: the document's own charge while the row is
                      // the debt it described — see boardMonthly. The engine's
                      // figure (next month's) is one hover away, not gone.
                      const pay = boardMonthly(loan, todayPayment(res));
                      const payFromDoc = months > 0 && reportedMonthly(loan) !== null;
                      // A guarantee is no share of the mix, because it is not in
                      // the mix — the column says so rather than quoting a
                      // percentage of a total this row is not part of.
                      const share = isSuretySection || !denom ? 0 : (amount / denom) * 100;
                      // (New money that repaid loans is judged as the loans were: no mark where the optimizer brought a rate down.)
                      const heat = rateHeat(loan.rate, loan.repaid_loans ? "loan" : key);
                      // Who the debt is with. Null on a hand-added row, which is
                      // exactly the distinction the column is there to draw:
                      // a named lender means the row is imported fact.
                      const known = loan.source_bank ? lenderOf(loan.source_bank) : null;
                      const lender =
                        known && liens && known.kind !== "nonbank" && isNonbankLender(loan.source_bank)
                          ? { ...known, kind: "nonbank" as const, kindLabel: "חוץ־בנקאי" }
                          : known;
                      // Behind the bank's mortgage on the same home: a non-bank home loan beside a bank one.
                      const behind =
                        liens && loan.group === "mortgage" && !loan.is_guarantor && lender?.kind === "nonbank" ? firstLienBank : null;
                      // A row that came out of שכפול עם עמלות says so. Its balance
                      // is bigger than the master's by exactly the עמלת פרעון
                      // מוקדם, and that is provenance — which is what this
                      // column is — so it rides with ערב and משותף rather than
                      // as a note squeezed under a nine-digit figure.
                      const feeTag =
                        (loan.fee_folded ?? 0) > 0 ? (
                          <span
                            className="lgr-tag lgr-tag-fee"
                            title={`הסכום כולל הפרשי היוון של ${loan.fee_folded!.toLocaleString("he-IL")} ₪ מהמשכנתא הנוכחית`}
                          >
                            כולל עמלה
                          </span>
                        ) : null;
                      // Where this row stands against today's mortgage, on a
                      // תמהיל אופטימלי tab. Provenance again, so it is this
                      // column's to say. Guarantees travel with every mix and
                      // are no decision of it: they carry no mark.
                      const p: Prov | undefined = isSuretySection ? undefined : prov?.of.get(loan.id);
                      const moved = p?.kind === "changed" ? p.fields : NO_FIELDS;
                      const provTag = !p ? null : p.kind === "new" ? (
                        <span className="lgr-prov" data-k="new" title="כסף חדש בתמהיל, לא חלק מהמשכנתא הנוכחית">
                          {credis && <NewMark />}
                          חדש
                        </span>
                      ) : p.kind === "kept" ? (
                        <span className="lgr-prov" data-k="kept" title="נשאר מהמשכנתא הנוכחית, בדיוק בתנאיו היום">
                          ללא שינוי
                        </span>
                      ) : (
                        <span
                          className="lgr-prov"
                          data-k="changed"
                          title={[
                            "מהמשכנתא הנוכחית, ושונה בתמהיל הזה:",
                            ...p.changes.map((c) => `${c.label}: ${c.now} (היום ${c.was})`),
                          ].join("\n")}
                        >
                          שונה
                        </span>
                      );

                      const ppRun = purposeRun(g.rows, ri);
                      const plate = plateOf(g.rows, ri);
                      const edge = plate && edgeOf(plate.pool.lines, plate.k, plate.n);

                      return (
                        <motion.tr
                          key={loan.id}
                          layout="position"
                          className="lgr-row"
                          data-row={loan.id}
                          data-path={loan.path_id}
                          style={edge ? ({ ...famVars, "--nw-edge": edge } as React.CSSProperties) : famVars}
                          data-fresh-row={freshOf(g.rows, ri)}
                          data-flag={flag}
                          data-surety={isSuretySection || undefined}
                          data-prov={p?.kind}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={settle}
                        >
                          {/* --- סוג: spine + the family control --- */}
                          <td>
                            <Select
                              variant="chip"
                              value={key}
                              onChange={(v) => patch(loan.id, { group: v as DebtGroup })}
                              ariaLabel="סוג ההתחייבות"
                              minWidth={148}
                              options={ORDER.map((k) => ({
                                value: k,
                                label: FAMILY[k].label,
                                icon: FAM_ICON[k],
                                tone: FAMILY[k].color,
                              }))}
                            />
                            {/* On the master the אחוז column has given its
                                width to the money, so the share is stated
                                here, in figures, beside the meter that was
                                already drawing it. */}
                            <div className="lgr-share-line mt-0.5" data-labelled={isBase || undefined}>
                              <div className="lgr-share" title={`${share.toFixed(1)}% מהתמהיל`}>
                                <span style={{ width: `${Math.min(100, share)}%` }} />
                              </div>
                              {isBase && !isSuretySection && (
                                <span className="lgr-share-pct" title="חלקו של המסלול במשכנתא הקיימת">
                                  {share ? `${share.toFixed(share >= 10 ? 0 : 1)}%` : "—"}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* --- מטרה: WHAT THE MONEY WAS FOR ---
                              Read, never edited: this is the document's claim,
                              and a purpose typed over it would be indistinguish-
                              able from one the bank printed.

                              The wording is the source's own, because the four
                              lenders each have their own and an advisor is
                              reading against the letter in front of them —
                              "רכישת דירה יד שניה" from מזרחי, "הלוואה לדיור
                              לרכישה" from הפועלים, "לווה פרטי-מגורים" from
                              לאומי. A חיווי אשראי row carries the report's much
                              coarser 201-017 instead, and a hand-added row
                              carries nothing at all, which the dash says.

                              זכאות rides here as a tag rather than a column of
                              its own: it is a different axis (whose money) but
                              it only ever qualifies a purpose, and it is true of
                              a handful of tranches in a file. */}
                          {/* EDITED NOW, on the board's own list (lib/purposes).
                              The document's wording is not lost: it is what
                              the import classified from, and it stays on the
                              cell's tooltip as "מהמסמך: …" so a reader can
                              check the classification against the letter. */}
                          <td
                            className="lgr-purpose-cell"
                            data-pp={ppRun?.pp}
                            data-pp-run={ppRun?.run}
                            data-rf={plate?.run}
                            data-rf-pool={plate?.pool.id}
                            data-rf-first={(plate && plate.k === 0) || undefined}
                          >
                            <div
                              className="lgr-well"
                              data-dirty={dirty.has("purpose") || undefined} data-moved={moved.has("purpose") || undefined}
                              // The chosen value leads, because two of the
                              // eleven are longer than any column this sheet
                              // can spare ("שעבוד קיים לטובת נרכש" wants 140px)
                              // and ride as an ellipsis. The hover is then the
                              // only place the whole value exists.
                              title={plate?.pool.lines.length ? undefined : [
                                "מטרת ההלוואה",
                                (loan.purpose && PURPOSE_LABEL_OF[loan.purpose as PurposeId]) || "לא סווגה",
                                loan.source_purpose ? `מהמסמך: ${loan.source_purpose}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            >
                              <Select
                                value={loan.purpose ?? null}
                                onChange={(v) => patch(loan.id, { purpose: v as PurposeId })}
                                options={PURPOSES.map((p) => ({ value: p.id, label: p.label }))}
                                ariaLabel="מטרת ההלוואה"
                                placeholder="—"
                                minWidth={200}
                              />
                              {plate && plate.k === 0 && plate.pool.lines.length > 0 && <span className="rf-for">{fromOf(plate.pool.lines)}</span>}
                              {loan.source_eligibility && (
                                <span className="lgr-note" title="הלוואת זכאות — כספי המדינה">
                                  זכאות
                                </span>
                              )}
                              {isGrant(loan) && (
                                <span className="lgr-note" title="מענק מותנה: ללא החזר חודשי, נמחל בתום התקופה כל עוד תנאיו מתקיימים. לא נכלל בהחזר ובעלויות, ותמהיל אופטימלי לא ממחזר אותו.">
                                  מענק
                                </span>
                              )}
                            </div>
                          </td>

                          {/* --- גוף מימון: WHERE THE ROW CAME FROM ---
                              The report names its own sources, one per
                              transaction block, and until now the only thing on
                              screen was a 14px disc riding inside the amount
                              cell with the full legal name on hover. That works
                              for the five banks an advisor can recognise blind
                              and for nobody else: a third of the rows in a real
                              חיווי אשראי come from מימון ישיר, כלמוביל, טריא or
                              a card company, none of which have a mark anyone
                              knows, and a hover is not a reading.

                              So the lender is a column, and the mark went back
                              to being a bullet beside its own name. Under it,
                              when there is something to say, the kind of body it
                              is and how the client is attached to the debt —
                              both facts about provenance, which is what this
                              column is. Banks say nothing there: "בנק" under
                              "לאומי" is a line spent on nothing.

                              A row with no lender is a row somebody typed. The
                              dash says so, which the grid could not before. */}
                          <td>
                            {!loan.source_type ? (
                              /* A row typed onto the board: no document names its
                                 lender, so the advisor picks one from the
                                 registry's own names. Stored in source_bank, so
                                 from here on it is like any imported row. */
                              <Select
                                value={loan.source_bank ? lenderOf(loan.source_bank).name : ""}
                                onChange={(v) => patch(loan.id, { source_bank: v ? String(v) : undefined })}
                                placeholder="בחרו גוף"
                                ariaLabel="גוף מימון"
                                options={[
                                  ...MORTGAGE_BANKS,
                                  ...(loan.group === "loan" ? OTHER_LENDERS : []),
                                ].map((name) => ({
                                  value: name,
                                  label: name,
                                  icon: <BankIcon source={name} size={16} />,
                                }))}
                              />
                            ) : lender ? (
                              <div className="lgr-lender" title={lender.full}>
                                <span className="lgr-lender-id">
                                  <BankIcon source={loan.source_bank} size={18} />
                                  <span className="lgr-lender-name">{lender.name}</span>
                                </span>
                                {(lender.kindLabel || loan.is_guarantor || loan.is_shared || feeTag || provTag || behind) && (
                                  <span className="lgr-lender-meta">
                                    {provTag}
                                    {behind && (
                                      <span className="lgr-tag lgr-tag-lien" title={`שעבוד מדרגה שנייה: נרשם אחרי המשכנתא של ${behind} על אותו נכס`}>
                                        <svg viewBox="0 0 10 9" width="10" height="9" aria-hidden="true" focusable="false">
                                          <rect x="0.75" y="0.75" width="8.5" height="2.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.1" />
                                          <rect x="0.2" y="5.3" width="9.6" height="3.5" rx="1.2" fill="currentColor" />
                                        </svg>
                                        דרגה שנייה
                                      </span>
                                    )}
                                    {lender.kindLabel && (
                                      <span className="lgr-lender-kind" data-kind={lender.kind}>{lender.kindLabel}</span>
                                    )}
                                    {feeTag}
                                    {loan.is_guarantor && (
                                      <span className="lgr-tag lgr-tag-guarantor" title="הלקוח ערב לחוב הזה — הוא לא מחזיר אותו">
                                        ערב
                                      </span>
                                    )}
                                    {loan.is_shared && (
                                      <span
                                        className="lgr-tag lgr-tag-shared"
                                        title={
                                          loan.shared_with?.length
                                            ? `החוב מופיע גם בדוח של ${loan.shared_with.join(", ")} — נספר פעם אחת`
                                            : "החוב מופיע ביותר מדוח אחד — נספר פעם אחת"
                                        }
                                      >
                                        משותף
                                      </span>
                                    )}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="lgr-lender">
                                {/* A new tranche has no lender yet: the mark
                                    takes the dash's place and says why. */}
                                {provTag ?? (
                                  <span className="lgr-lender-none" title="שורה שנוספה ידנית — אין לה מקור בדוח">
                                    —
                                  </span>
                                )}
                                {feeTag && <span className="lgr-lender-meta">{feeTag}</span>}
                              </div>
                            )}
                          </td>

                          {isBase ? (
                            <>
                              {/* --- יתרת קרן / הצמדת קרן: THE BALANCE, IN THE
                                  BANK'S TWO PARTS. One well, two fields, and the
                                  amount every calculation reads is their sum —
                                  see setPrincipal / setIndexation. The
                                  principal keeps the bold of the old סכום cell:
                                  it is still the figure the eye lands on first.
                                  The sum is spelled out on the hover — not as a
                                  note, because both boxes are full of digits
                                  and a 10px figure over either is a collision —
                                  and it is what the group bar and the totals
                                  row foot under this column. --- */}
                              <td>
                                <div
                                  className="lgr-well"
                                  data-dirty={dirty.has("amount") || dirty.has("indexation") || undefined} data-moved={moved.has("amount") || moved.has("indexation") || undefined}
                                  title={
                                    indexationOf(loan) > 0
                                      ? `יתרת קרן ${principalOf(loan).toLocaleString("he-IL")} + הצמדת קרן ${indexationOf(loan).toLocaleString("he-IL")} = ${amount.toLocaleString("he-IL")}`
                                      : "יתרת קרן — ללא הצמדה על הקרן"
                                  }
                                >
                                  <div className="lgr-pair lgr-pair-money">
                                    <input
                                      className="lgr-cell lgr-num-in font-bold"
                                      value={principalOf(loan) ? principalOf(loan).toLocaleString("he-IL") : ""}
                                      placeholder={ph("0")}
                                      aria-label="יתרת קרן"
                                      inputMode="numeric"
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) => setPrincipal(loan.id, e.target.value)}
                                    />
                                    <input
                                      className="lgr-cell lgr-num-in"
                                      value={indexationOf(loan) ? indexationOf(loan).toLocaleString("he-IL") : ""}
                                      placeholder={ph("0")}
                                      aria-label="הצמדת קרן"
                                      inputMode="numeric"
                                      onFocus={(e) => e.currentTarget.select()}
                                      onChange={(e) => setIndexation(loan.id, e.target.value)}
                                    />
                                  </div>
                                </div>
                              </td>

                              {/* --- הפרשי היוון: what leaving costs. A stated
                                  cost, not a balance — it prices nothing here.
                                  It is the figure שכפול עם עמלות folds into the
                                  copy, and the column exists so that choice is
                                  made on numbers that are on the sheet. --- */}
                              <td>
                                <div
                                  className="lgr-well"
                                  data-dirty={dirty.has("prepayment_fee") || undefined} data-moved={moved.has("prepayment_fee") || undefined}
                                  title={
                                    feeOf(loan) > 0
                                      ? isGrant(loan)
                                        ? `עמלת פרעון מוקדם ${feeOf(loan).toLocaleString("he-IL")} — המחיר של פירעון המענק. המענק נשאר בכל תמהיל, ולכן העמלה אינה נוספת לקרן בשכפול`
                                        : `עמלת פרעון מוקדם ${feeOf(loan).toLocaleString("he-IL")} — תתווסף לקרן בשכפול עם עמלות`
                                      : "עמלת פרעון מוקדם — לא הוזנה"
                                  }
                                >
                                  <input
                                    className="lgr-cell lgr-num-in lgr-fee-in"
                                    value={feeOf(loan) ? feeOf(loan).toLocaleString("he-IL") : ""}
                                    placeholder={ph("0")}
                                    aria-label="הפרשי היוון — עמלת פרעון מוקדם"
                                    inputMode="numeric"
                                    onFocus={(e) => e.currentTarget.select()}
                                    onChange={(e) => setFee(loan.id, e.target.value)}
                                  />
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                          {/* --- סכום --- */}
                          <td>
                            <div className="lgr-well" data-dirty={dirty.has("amount") || undefined} data-moved={moved.has("amount") || undefined}>
                              <input
                                className="lgr-cell lgr-num-in font-bold"
                                value={amount ? amount.toLocaleString("he-IL") : ""}
                                placeholder={ph("0")}
                                aria-label="סכום"
                                inputMode="numeric"
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) =>
                                  patch(loan.id, { amount: Number(e.target.value.replace(/[^\d]/g, "")) || 0 })
                                }
                              />
                            </div>
                          </td>

                          {/* --- אחוז: the same money, expressed against גובה
                              התמהיל. Derived, never stored — a percent column
                              that is saved alongside the amount it describes is
                              a second copy of one fact, and the two drift the
                              moment either is edited on its own. --- */}
                          <td>
                            {canWritePct ? (
                              <div className="lgr-well" data-dirty={dirty.has("amount") || undefined} data-moved={moved.has("amount") || undefined}>
                                <input
                                  className="lgr-cell lgr-num-in"
                                  type="number"
                                  step="0.1"
                                  min="0"
                                  placeholder={ph("0.0")}
                                  aria-label="אחוז מגובה התמהיל"
                                  title="אחוז מגובה התמהיל — הקלדה כאן קובעת את הסכום"
                                  value={
                                    pctDraft?.id === loan.id
                                      ? pctDraft.text
                                      : share
                                        ? share.toFixed(1)
                                        : ""
                                  }
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => {
                                    setPctDraft({ id: loan.id, text: e.target.value });
                                    setPct(loan.id, e.target.value);
                                  }}
                                  onBlur={() => setPctDraft(null)}
                                />
                              </div>
                            ) : (
                              <span
                                className="lgr-pct-ro"
                                title={
                                  isBase
                                    ? "חלקו של המסלול במשכנתא הקיימת"
                                    : "הזינו גובה תמהיל כדי לשייך באחוזים"
                                }
                              >
                                {share ? `${share.toFixed(1)}%` : "—"}
                              </span>
                            )}
                          </td>
                            </>
                          )}

                          {/* --- מסלול --- */}
                          <td>
                            <div className="lgr-well" data-dirty={dirty.has("path_id") || undefined} data-moved={moved.has("path_id") || undefined}>
                              <Select
                                value={loan.path_id}
                                // Through setPath, not patch: the anchor beside
                                // it is priced for the track being left behind.
                                onChange={(v) => setPath(loan.id, Number(v))}
                                options={paths.map((p) => ({
                                  value: p.id,
                                  label: PATH_SHORT[p.id] ?? p.name,
                                  dot: TRACK_HEX[p.id],
                                }))}
                                ariaLabel="מסלול"
                                minWidth={150}
                              />
                            </div>
                          </td>

                          {/* --- לוח סילוקין --- */}
                          <td>
                            <div className="lgr-well" data-dirty={dirty.has("amortization_schedule_id") || undefined} data-moved={moved.has("amortization_schedule_id") || undefined}>
                              <Select
                                value={loan.amortization_schedule_id}
                                onChange={(v) => patch(loan.id, { amortization_schedule_id: Number(v) })}
                                options={schedules.map((s) => ({ value: s.id, label: s.schedule_name }))}
                                ariaLabel="לוח סילוקין"
                              />
                            </div>
                          </td>

                          {/* --- עוגן / תוספת: two rates, both numeric ---
                              The pair is the ריבית cell that FOLLOWS it, taken
                              apart: anchor + margin = the rate. Reading order is
                              now the arithmetic's own order — the two operands,
                              then the sum — instead of the total arriving before
                              anything it is made of. Both typed, so a hand-added
                              row can price an anchor as fully as an imported one.
                              The lender's own name for the anchor is words, so it
                              stays off the grid and rides on the cell's tooltip
                              and the row's settings sheet. */}
                          <td>
                            <div
                              className="lgr-well"
                              data-dirty={dirty.has("anchor") || dirty.has("anchor_margin") || undefined} data-moved={moved.has("anchor") || moved.has("anchor_margin") || undefined}
                              // The state the wash rides on. CSS owns the border
                              // and the ink here, Motion owns the light — the two
                              // never write the same property. See lib/transitions.
                              data-flash={flashOrder(loan.id) >= 0 || undefined}
                              title={anchorTip(loan)}
                            >
                              {/* THE RING.
                                  It arrives a little larger than the field and
                                  contracts onto its border, holds, then releases
                                  outward as it fades — the shape of something
                                  landing on the box and letting go, which is
                                  what "this one just changed" looks like. The
                                  border is the right surface for it: a wash
                                  behind the digits competes with them, an
                                  outline traces the thing that changed.

                                  Keyed on the run so a second press replays it
                                  rather than leaving a finished animation
                                  mounted. */}
                              {flashOrder(loan.id) >= 0 && flash && (
                                <span
                                  key={`${loan.id}:${flash.at}`}
                                  className="lgr-flash-halo"
                                  aria-hidden
                                  style={
                                    {
                                      "--flash-delay": `${flashOrder(loan.id) * FLASH_STAGGER_MS}ms`,
                                      "--flash-dur": `${FLASH_TOTAL_MS}ms`,
                                    } as React.CSSProperties
                                  }
                                />
                              )}
                              <div className="lgr-pair">
                                {numField(loan, "anchor", "ריבית העוגן באחוזים", "0.00")}
                                {numField(loan, "anchor_margin", "תוספת מעל העוגן באחוזים", "0.00")}
                              </div>
                              {/* What the document said, beside what the anchor is
                                  worth now. The field holds the current value, so
                                  the note only has to state the one it replaced —
                                  "0.97 →" reads into the box beside it. Absolute,
                                  like every other note here, so a refreshed row is
                                  never a taller row. */}
                              {loan.anchor_original !== undefined && loan.anchor_original !== null ? (
                                <span className="lgr-note lgr-note-num lgr-note-was">
                                  {Number(loan.anchor_original).toFixed(2)} →
                                </span>
                              ) : (
                                /* THE MARGIN THE BANK REALLY CHARGES. A Mizrahi
                                   letter hides part of the margin in its anchor
                                   (lib/builtin); the two boxes keep the letter's
                                   numbers, and every reset runs on this one. It
                                   sat only in the tooltip, so a board read beside
                                   SmartNPV (which prints the full margin) looked
                                   wrong on every such row. The refreshed-anchor
                                   note above takes the same corner and wins; the
                                   tooltip still says it there. (CREDIS: in the
                                   tooltip only, owner 2026-12-26.) */
                                !credis && builtInOf(loan) !== null && (
                                  <span className="lgr-note lgr-note-builtin">
                                    בפועל <b className="lgr-note-num">{builtInOf(loan)!.margin.toFixed(2)}</b>
                                  </span>
                                )
                              )}
                            </div>
                          </td>

                          {/* --- ריבית: the sum of the two boxes before it, and
                              it warms as the rate climbs, per family --- */}
                          <td>
                            <div
                              className="lgr-well"
                              data-dirty={dirty.has("rate") || undefined} data-moved={moved.has("rate") || undefined}
                              data-auto={rateAuto(loan) || undefined}
                              data-mismatch={rateMismatch(loan) !== null || undefined}
                            >
                              {/* The same mark the anchor refresh leaves: on the
                                  pair it says "the anchor moved", here "so the rate
                                  did" — and on a toggle to automatic, "this is the
                                  sum now". */}
                              {((ratePulse?.id === loan.id && rateAuto(loan)) ||
                                (flashOrder(loan.id) >= 0 && flash && rateAuto(loan))) && (
                                <span
                                  key={ratePulse?.id === loan.id ? `p:${ratePulse.at}` : `f:${flash?.at}`}
                                  className="lgr-flash-halo"
                                  aria-hidden
                                  style={
                                    {
                                      "--flash-delay":
                                        ratePulse?.id === loan.id ? "0ms" : `${flashOrder(loan.id) * FLASH_STAGGER_MS + 140}ms`,
                                      "--flash-dur": `${FLASH_TOTAL_MS}ms`,
                                    } as React.CSSProperties
                                  }
                                />
                              )}
                              {canAuto(loan) && (
                                <RateAutoToggle
                                  on={rateAuto(loan)}
                                  anchor={loan.anchor === null || loan.anchor === undefined || !Number.isFinite(Number(loan.anchor)) ? null : Number(loan.anchor)}
                                  margin={loan.anchor_margin === null || loan.anchor_margin === undefined ? null : Number(loan.anchor_margin)}
                                  rate={Number(loan.rate) || 0}
                                  onToggle={() => toggleAuto(loan)}
                                />
                              )}
                              <input
                                className="lgr-cell lgr-num-in"
                                type="number"
                                step="0.01"
                                min={0}
                                readOnly={rateAuto(loan)}
                                data-rate-for={loan.id}
                                tabIndex={rateAuto(loan) ? -1 : undefined}
                                aria-label="ריבית באחוזים"
                                data-heat={heat ?? undefined}
                                title={
                                  rateMismatch(loan) !== null
                                    ? `הריבית שהוזנה (${Number(loan.rate).toFixed(2)}%) שונה מעוגן + תוספת (${rateMismatch(loan)!.toFixed(2)}%)`
                                    : heat === "hot"
                                    ? `ריבית גבוהה ל${fam.label}`
                                    : heat === "warm"
                                      ? `ריבית גבוהה מהממוצע ל${fam.label}`
                                      : undefined
                                }
                                value={atRest("rate", loan.id, loan.rate || null)}
                                placeholder={ph("0.00")}
                                onFocus={(e) => e.currentTarget.select()}
                                onBlur={() => setTyping(null)}
                                onChange={(e) => {
                                  if (rateAuto(loan)) return;
                                  if (credis) setTyping(`rate:${loan.id}`);
                                  patch(loan.id, { rate: Number(e.target.value) || 0 });
                                }}
                              />
                            </div>
                          </td>

                          {/* --- תדירות שינוי, in months ---
                              A number, not a phrase: the interval is arithmetic and
                              the column is read alongside ריבית and עוגן, which are
                              also numbers. The words the documents use ("כל 5 שנים",
                              "עדכ':3 חודשים", "תדירות שינוי הריבית בחודשים") all
                              reduce to the same integer, and the human phrasing is
                              still derived from it for the database and the export.
                              Blank means the rate does not reset on a fixed cycle —
                              which the מסלול column already distinguishes between a
                              fixed rate and a variable one the document left open. */}
                          <td>
                            <div
                              className="lgr-well"
                              data-dirty={dirty.has("anchor_interval") || undefined} data-moved={moved.has("anchor_interval") || undefined}
                              title={freqTip(loan)}
                            >
                              <input
                                className="lgr-cell lgr-num-in"
                                type="number"
                                min={0}
                                step={1}
                                aria-label="תדירות שינוי הריבית, בחודשים"
                                placeholder={ph("0")}
                                value={loan.anchor_interval ?? ""}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setFreq(loan.id, e.target.value)}
                              />
                              {freqNote(loan) && <span className="lgr-note">{freqNote(loan)}</span>}
                            </div>
                          </td>

                          {/* --- חודשים (synced with the end date) --- */}
                          <td>
                            <div className="lgr-well" data-dirty={dirty.has("months") || undefined} data-moved={moved.has("months") || undefined}>
                              <input
                                className="lgr-cell lgr-num-in"
                                type="number"
                                min={0}
                                aria-label="מספר חודשים"
                                data-state={noTerm ? "err" : undefined}
                                value={months || ""}
                                placeholder={ph("0")}
                                onFocus={(e) => e.currentTarget.select()}
                                onChange={(e) => setTerm(loan.id, Number(e.target.value))}
                              />
                              {months > 0 &&
                                (credis ? (
                                  <span className="lgr-note lgr-note-years">{(months / 12).toFixed(1)}</span>
                                ) : (
                                  <span className="lgr-note">{(months / 12).toFixed(1)} שנ׳</span>
                                ))}
                            </div>
                          </td>

                          {/* --- תאריך סיום --- */}
                          <td>
                            <div className="lgr-well" data-dirty={dirty.has("loan_end_date") || undefined} data-moved={moved.has("loan_end_date") || undefined}>
                              <DateField
                                value={loan.loan_end_date ?? loan.end_date}
                                onChange={(iso) => setEnd(loan.id, iso)}
                                state={stale ? "warn" : undefined}
                                hint={months > 0 ? `${months} חודשים מהיום` : "בחירת תאריך תקבע גם את מספר החודשים"}
                              />
                            </div>
                          </td>

                          {/* --- החזר חודשי (calculated: no well, but a well's box
                              so the note underneath cannot move the figure) --- */}
                          <td>
                            <div className="lgr-paycell">
                              {noTerm ? (
                                <span
                                  className="flex flex-1 items-center justify-end gap-1 px-1 text-[11.5px] font-bold"
                                  style={{ color: "var(--neg)" }}
                                  title="לשורה יש יתרה אבל אין תקופה — הזינו חודשים או תאריך סיום"
                                >
                                  <Warning size={13} weight="fill" />
                                  חסרה תקופה
                                </span>
                              ) : (
                                <Money
                                  value={pay}
                                  className="lgr-pay"
                                  style={{ color: "var(--ink)" }}
                                  title={
                                    payFromDoc
                                      ? `החיוב כפי שמופיע במסמך · מחושב לחודש הבא: ₪${fmt(res.monthlyPayment)}`
                                      : undefined
                                  }
                                />
                              )}
                              {/* CREDIS: the track already says which rows follow the index; only what needs a hand is written here. */}
                              {((res.isIndexed && !credis) || stale) && (
                                <span className="lgr-note lgr-note-pay">
                                  {stale && <span className="lgr-note-stale">תאריך עבר</span>}
                                  {res.isIndexed && !credis && <span>צמוד מדד</span>}
                                </span>
                              )}
                            </div>
                          </td>

                          {clear && <ReadoutCells loan={loan} res={res} grant={isGrant(loan)} bare={credis} />}

                          {/* --- actions --- */}
                          <td>
                            {clear ? (
                              <div className="flex items-center justify-center">
                                {credis ? (
                                  <RowKey
                                    what={key === "loan" ? "loan" : "track"}
                                    onSettings={(rect) => setSheet({ id: loan.id, rect })}
                                    onSchedule={() => onSchedule(loan)}
                                    onDelete={() => remove(loan.id)}
                                  />
                                ) : (
                                  <RowRadial
                                    onSettings={(rect) => setSheet({ id: loan.id, rect })}
                                    onSchedule={() => onSchedule(loan)}
                                    onDelete={() => remove(loan.id)}
                                  />
                                )}
                              </div>
                            ) : (
                            <div className="flex items-center justify-end gap-0.5 pe-0.5">
                              <Btn
                                className="lgr-act lgr-tip"
                                data-tip="שדות נוספים"
                                aria-label="שדות נוספים"
                                aria-expanded={sheet?.id === loan.id}
                                onClick={(e) =>
                                  setSheet(
                                    sheet?.id === loan.id
                                      ? null
                                      : { id: loan.id, rect: e.currentTarget.getBoundingClientRect() }
                                  )
                                }
                              >
                                <Sliders size={14} />
                              </Btn>
                              <Btn
                                className="lgr-act lgr-tip"
                                data-tip="לוח סילוקין"
                                onClick={() => onSchedule(loan)}
                                aria-label="לוח סילוקין של השורה"
                              >
                                <TableIcon size={14} />
                              </Btn>
                              <Btn
                                className="lgr-act lgr-tip"
                                data-danger="true"
                                data-armed={armed === loan.id || undefined}
                                data-tip={armed === loan.id ? "לחצו שוב לאישור" : "מחיקה"}
                                onClick={() => (armed === loan.id ? remove(loan.id) : setArmed(loan.id))}
                                onBlur={() => setArmed((a) => (a === loan.id ? null : a))}
                                aria-label={armed === loan.id ? "אישור מחיקה" : "מחיקת השורה"}
                              >
                                <Trash size={14} weight={armed === loan.id ? "fill" : "regular"} />
                              </Btn>
                            </div>
                            )}
                          </td>
                        </motion.tr>
                      );
                    })}

                    {/* THE SECTION'S SUBTOTAL, under the rows it totals.
                        It used to head the group, which meant reading a sum
                        before the figures it came from and, on a section of
                        eight rows, meant the sum had scrolled away by the time
                        you reached the end of them. A total belongs after its
                        addends — the same order the grand total already sits
                        in at the foot of the table.

                        Its two figures sit in the real סכום and החזר חודשי
                        cells rather than floating in a spanned row: hand-tuned
                        widths could never land on the same pixel as the rows
                        above them, and a ledger whose three levels of total
                        each hang at a different offset is unreadable. */}
                    {(purposeSums.get(g.key) ?? []).map((p, i, all) => (
                      <tr
                        key={`pp-${p.id}`}
                        className="lgr-purpose-sum"
                        data-pp={p.fam}
                        data-refi={p.refi || undefined}
                        data-first={i === 0 || undefined}
                        data-last={i === all.length - 1 || undefined}
                        style={{ "--pp-from": `${(p.from * 100).toFixed(3)}%`, "--pp-w": `${(p.share * 100).toFixed(3)}%` } as React.CSSProperties}
                      >
                        <td colSpan={3}>
                          <span className="lgr-pp-label">
                            <i className="lgr-pp-mark" aria-hidden />
                            <span className="lgr-pp-name">{p.label}</span>
                            <span className="lgr-pp-count" title={p.count === 1 ? "מסלול אחד" : `${p.count} מסלולים`}>
                              {p.count}
                            </span>
                          </span>
                        </td>
                        <td>
                          <Money value={p.amount} className="lgr-purpose-sum-fig" />
                        </td>
                        <td>
                          <span className="lgr-pct-ro lgr-purpose-sum-pct">{denom ? `${Math.round((p.amount / denom) * 100)}%` : ""}</span>
                        </td>
                        <td colSpan={7}>
                          <span className="lgr-pp-rail" aria-hidden>
                            <i />
                          </span>
                        </td>
                        <td>
                          <Money value={p.monthly} className="lgr-purpose-sum-fig" />
                        </td>
                        {clear && <ReadoutTotals r={p} className="lgr-purpose-sum-fig" />}
                        <td />
                      </tr>
                    ))}
                    <tr
                      className="lgr-groupbar"
                      data-surety={isSuretySection || undefined}
                      style={isSuretySection ? SURETY_VARS : famVarsOf(g.key as DebtGroup)}
                    >
                      {/* Spans סוג + גוף מימון. A bar names a section rather
                          than describing one row, so it is not bound to the סוג
                          column's 9% — and "בערבות · 1 · לא נכלל בסה"כ" is three
                          things wide. The lender column has nothing to subtotal
                          anyway: counting distinct lenders here would be a
                          statistic nobody asked this bar for. */}
                      <td colSpan={3}>
                        <div className="lgr-groupbar-in">
                          <span className="lgr-groupbar-title">
                            {isSuretySection ? (
                              <ShieldWarning size={12} weight="fill" className="lgr-fam-ico" />
                            ) : (
                              FAM_ICON[g.key as DebtGroup]
                            )}
                            {isSuretySection ? "בערבות" : FAMILY[g.key as DebtGroup].plural}
                          </span>
                          <span className="lgr-count">{g.rows.length}</span>
                        </div>
                      </td>
                      {/* The balance under the pair — it is the pair's sum, and
                          the linkage inside it is stated on the hover. On the
                          master the second cell is the section's exit cost. */}
                      <td>
                        <Money
                          value={g.amount}
                          className="lgr-groupbar-sum"
                          title={
                            isBase && g.indexation > 0
                              ? `מזה הצמדת קרן ${g.indexation.toLocaleString("he-IL")} ₪`
                              : undefined
                          }
                        />
                      </td>
                      <td>
                        {isBase ? (
                          g.fee > 0 && !isSuretySection ? (
                            <Money value={g.fee} className="lgr-groupbar-sum lgr-fee-sum" title="סך עמלות הפרעון המוקדם בקבוצה" />
                          ) : null
                        ) : (
                          <span className="lgr-pct-ro lgr-groupbar-sum">
                            {isSuretySection || !denom ? "" : `${((g.amount / denom) * 100).toFixed(0)}%`}
                          </span>
                        )}
                      </td>
                      <td colSpan={7}>
                        {credis && !isSuretySection && (
                          <Cut slices={cuts.of.get(g.key) ?? []} whole={Math.max(denom, cuts.sum)} say={isBase && sections.filter((x) => x.key !== "surety" && x.rows.length).length > 1} />
                        )}
                      </td>
                      <td>
                        <Money
                          value={g.monthly}
                          className="lgr-groupbar-sum"
                          style={{ color: isSuretySection ? "var(--lgr-2)" : FAMILY[g.key as DebtGroup].text }}
                        />
                      </td>
                      {clear && <ReadoutTotals r={g} className="lgr-groupbar-sum" />}
                      <td />
                    </tr>
                    {isSuretySection && (
                      <tr className="lgr-sec-gap" aria-hidden>
                        <td colSpan={COLS} />
                      </tr>
                    )}
                  </Fragment>
                );
              })}

              {/* With no guarantees the add-row still closes the list, exactly
                  as before. With them it moves up, above the break — adding a
                  row to "the mix" belongs with the mix. */}
              {!surety.rows.length && !slotted && addRow}

              {/* WHAT THIS MIX PAYS OFF. The debts of today's mortgage that the
                  optimizer refinanced do not appear among the mix's rows, and
                  until now they simply vanished: the eye had to find them by
                  their absence. They are listed here, after the mix and outside
                  its totals like the guarantees, read-only (they are the
                  master's rows, edited there), their money struck: the amount
                  and the payment that leave when this mix is taken. */}
              {[{ name: "ממוחזר בתמהיל הזה", list: closed, paid: true }, { name: "לא בתמהיל הזה", list: out, paid: false }].map(({ name, list, paid }) => list.length > 0 && (
                <Fragment key={name}>
                  <tr className="lgr-sec-gap" aria-hidden>
                    <td colSpan={COLS} />
                  </tr>
                  <tr className="lgr-gone-head">
                    <td colSpan={3}>
                      <div className="lgr-surety-head-in">
                        {paid && <Swap size={14} weight="bold" />}
                        <span className="lgr-surety-head-t">{name}</span>
                        <span className="lgr-count">{list.length}</span>
                      </div>
                    </td>
                    <td>
                      <Money
                        value={list.reduce((s, c) => s + Math.round(Number(c.loan.amount) || 0), 0)}
                        className="lgr-gone-sum"
                        title={paid ? "היתרה שנפרעת מהכסף החדש" : undefined}
                      />
                    </td>
                    <td colSpan={8} />
                    <td>
                      <Money
                        value={list.reduce((s, c) => s + c.monthly, 0)}
                        className="lgr-gone-sum"
                        title={paid ? "ההחזר החודשי שיורד מהמשכנתא הנוכחית" : undefined}
                      />
                    </td>
                    {clear && <td colSpan={2} />}
                    <td />
                  </tr>
                  {list.map(({ loan: l, monthly }) => {
                    const k = famOf(l);
                    const lender = l.source_bank ? lenderOf(l.source_bank) : null;
                    const end = parseDate(l.loan_end_date ?? l.end_date);
                    return (
                      <tr key={l.id} className="lgr-gone" data-out={!paid || undefined} style={famVarsOf(k)}>
                        <td>
                          <span className="lgr-gone-fam">
                            {FAM_ICON[k]}
                            {FAMILY[k].label}
                          </span>
                        </td>
                        <td className="lgr-gone-t">
                          {(l.purpose && PURPOSE_LABEL_OF[l.purpose as PurposeId]) || "—"}
                        </td>
                        <td>
                          {lender ? (
                            <span className="lgr-lender-id" title={lender.full}>
                              <BankIcon source={l.source_bank} size={16} />
                              <span className="lgr-gone-t">{lender.name}</span>
                            </span>
                          ) : (
                            <span className="lgr-gone-t">—</span>
                          )}
                        </td>
                        <td>
                          <Money value={Math.round(Number(l.amount) || 0)} className="lgr-gone-fig" />
                        </td>
                        <td />
                        <td className="lgr-gone-t">
                          <span className="lgr-gone-track" style={{ background: TRACK_HEX[l.path_id] }} />
                          {PATH_SHORT[l.path_id] ?? ""}
                        </td>
                        <td colSpan={2} />
                        <td className="lgr-gone-n">{Number(l.rate) ? (credis ? Number(l.rate).toFixed(2) : `${+Number(l.rate).toFixed(2)}`) : "—"}</td>
                        <td />
                        <td className="lgr-gone-n">{Number(l.months) || "—"}</td>
                        <td className="lgr-gone-n">
                          {end ? end.toLocaleDateString("en-GB") : "—"}
                        </td>
                        <td>
                          <Money value={monthly} className="lgr-gone-fig" />
                        </td>
                        {clear && <td colSpan={2} />}
                        <td />
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
            </AnimatePresence>

            <tfoot>
              <tr>
                <td colSpan={3}>
                  <span className="lgr-total-label">
                    {surety.rows.length ? "סה״כ של הלקוח" : "סה״כ"}
                    {surety.rows.length > 0 && <em className="lgr-total-sub">ללא ערבויות</em>}
                  </span>
                </td>
                <td>
                  <Money
                    value={grand.amount}
                    className="lgr-total-fig"
                    title={
                      isBase && grand.indexation > 0
                        ? `יתרת קרן ${(grand.amount - grand.indexation).toLocaleString("he-IL")} + הצמדת קרן ${grand.indexation.toLocaleString("he-IL")}`
                        : undefined
                    }
                  />
                </td>
                {isBase ? (
                  // The master's second money column foots to the whole exit
                  // cost — the number שכפול עם עמלות will add to the copy.
                  <td>
                    {grand.fee > 0 && (
                      <Money
                        value={grand.fee}
                        className="lgr-total-fig lgr-fee-sum"
                        title="סך עמלות הפרעון המוקדם — יתווסף לקרן בשכפול עם עמלות"
                      />
                    )}
                  </td>
                ) : (
                  /* Over-allocation states itself here: with a target set this
                     reads 108%, which is the same news as a negative יתרה לשיוך
                     said in the column the rows were typed in. */
                  <td>
                    <span className="lgr-pct-ro lgr-total-fig" data-over={base > 0 && grand.amount > base ? true : undefined}>
                      {denom ? `${Math.round((grand.amount / denom) * 100)}%` : ""}
                    </span>
                  </td>
                )}
                <td colSpan={7}>
                  {credis ? (
                    <Cut slices={cuts.all} whole={Math.max(denom, cuts.sum)} say={isBase && sections.filter((x) => x.key !== "surety" && x.rows.length).length > 1} />
                  ) : (
                  <div className="flex flex-wrap items-center gap-1.5 px-1">
                    {sections
                      .filter(
                        (g): g is (typeof sections)[number] & { key: DebtGroup } =>
                          g.key !== "surety" && g.rows.length > 0
                      )
                      .map((g) => (
                        <span
                          key={g.key}
                          className="lgr-chip"
                          style={{
                            borderColor: FAMILY[g.key].line,
                            background: FAMILY[g.key].tint,
                            color: FAMILY[g.key].text,
                          }}
                        >
                          {FAM_ICON[g.key]}
                          {FAMILY[g.key].plural}
                          <span className="lgr-fig" style={{ opacity: 0.75 }}>
                            {denom ? Math.round((g.amount / denom) * 100) : 0}%
                          </span>
                        </span>
                      ))}
                  </div>
                  )}
                </td>
                <td>
                  <Money value={grand.monthly} className="lgr-total-fig" hot />
                </td>
                {clear && <ReadoutTotals r={grand} className="lgr-total-fig" />}
                <td />
              </tr>
            </tfoot>
          </table>
          {pools.size > 0 && <RefiCards grid={gridRef} pools={pools} payOf={payOf} />}
        </div>
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {sheet && sheetLoan && (
        <RowSettings
          loan={sheetLoan}
          anchorRect={sheet.rect}
          dirty={dirtyOf(sheetLoan)}
          annualInflation={annualInflation}
          annualDiscount={annualDiscount}
          onPatch={(next) => patch(sheetLoan.id, next)}
          onClose={() => setSheet(null)}
        />
      )}
    </section>
  );
}

/* ---------------------------------------------------- the clear sheet's read-outs */

/**
 * שת"פ and החזר לשקל for a set of rows, measured off the same
 * schedules the board prices (priceLoan), so they agree with the row sheet's
 * שת"פ and the read-out's החזר לשקל. A מענק מותנה is not repaid and stays out
 * of all three, exactly as perShekel leaves it out. The mix's שת"פ is the IRR
 * of the rows' payment streams added month by month against their balances.
 */
const NO_READOUTS = { irr: null as number | null, perShekel: null as number | null };

function readoutsOf(rows: ImportedLoan[], annualInflation: Assume) {
  let paid = 0;
  let principal = 0;
  const stream: number[] = [];
  for (const l of rows) {
    if (isGrant(l)) continue;
    const res = priceLoan(l, annualInflation);
    const sched = res.schedule ?? [];
    if (res.totalPaid > 0) {
      paid += res.totalPaid;
      principal += Math.round(Number(l.amount) || 0);
      sched.forEach((m, i) => (stream[i] = (stream[i] ?? 0) + m.payment));
    }
  }
  const flows = Array.from(stream, (v) => v ?? 0);
  return {
    irr: principal > 0 ? annualIRR(principal, flows) : null,
    perShekel: principal > 0 ? paid / principal : null,
  };
}

const pctTxt = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : `${v.toFixed(2)}%`);
const ratioTxt = (v: number | null) => (v === null || !Number.isFinite(v) || v <= 0 ? "—" : v.toFixed(2));

function ReadoutCells({ loan, res, grant, bare }: { loan: ImportedLoan; res: ReturnType<typeof priceLoan>; grant: boolean; bare: boolean }) {
  const amount = Number(loan.amount) || 0;
  const ry = grant || !amount ? null : rowYield(amount, res, 0);
  const ratio = grant || !amount || !(res.totalPaid > 0) ? null : res.totalPaid / amount;
  return (
    <>
      <td>
        <span className="lgr-ro lgr-ro-num" title="שת״פ: שנתי אפקטיבי">
          {bare ? pctTxt(ry?.irr ?? null).replace("%", "") : pctTxt(ry?.irr ?? null)}
        </span>
      </td>
      <td>
        <span className="lgr-ro lgr-ro-num" title="סך התשלומים לכל שקל של יתרה">
          {ratioTxt(ratio)}
        </span>
      </td>
    </>
  );
}

/**
 * /aa111test's column names: one line each, a unit said once and set apart from
 * the word, and two names over the two halves of a paired field. data-lead marks
 * the figure each block of columns is read for.
 */
function SheetHead({ today, anchors }: { today: boolean; /** עדכון עוגנים stands over the column it fills. */ anchors?: { busy: boolean; go: () => void } }) {
  const unit = (u: string) => <i className="lgr-u">{u}</i>;
  return (
    <>
      <th>סוג</th>
      <th>מטרה</th>
      <th>גוף מימון</th>
      {today ? (
        <>
          <th data-lead="" title="יתרת קרן + הצמדת קרן = היתרה שכל חישוב מבוסס עליה">
            <span className="lgr-th-pair lgr-th-pair-money">
              <span>יתרת קרן{unit("₪")}</span>
              <span className="lgr-th-pair-b">הצמדת קרן</span>
            </span>
          </th>
          <th title="עמלת פרעון מוקדם: מה עולה לצאת מהמסלול היום. אינה חלק מהיתרה, ונכללת בהעתק רק אם בוחרים ״שכפול עם עמלות״">הפרשי היוון</th>
        </>
      ) : (
        <>
          <th data-lead="">סכום{unit("₪")}</th>
          <th>אחוז</th>
        </>
      )}
      <th>מסלול</th>
      <th>לוח סילוקין</th>
      <th>
        <span className="lgr-th-pair lgr-th-pair-rate">
          <span className="lgr-th-anchor">
            <span title="עוגן + תוספת = ריבית, באחוזים">עוגן</span>
            {anchors && (
              <Tip say="עדכון עוגנים">
                <button type="button" className="lgr-anchor-key" aria-label="עדכון עוגנים" aria-busy={anchors.busy} onClick={() => !anchors.busy && anchors.go()}>
                  <ArrowsClockwise size={16} weight="bold" />
                </button>
              </Tip>
            )}
          </span>
          <span className="lgr-th-pair-b" title="עוגן + תוספת = ריבית, באחוזים">תוספת</span>
        </span>
      </th>
      <th data-lead="" title="ריבית שנתית, באחוזים">ריבית{unit("%")}</th>
      <th title="תדירות שינוי הריבית, בחודשים">תדירות</th>
      <th data-lead="" title="התקופה שנותרה, בחודשים ובשנים">
        <span className="lgr-th-pair lgr-th-pair-term">
          <span>חודשים</span>
          <span className="lgr-th-pair-b">שנים</span>
        </span>
      </th>
      <th>תאריך סיום</th>
      <th data-lead="">החזר חודשי{unit("₪")}</th>
      <th title="שיעור התשואה הפנימי של לוח התשלומים, שנתי אפקטיבי">שת״פ{unit("%")}</th>
      <th title="סך כל התשלומים לכל שקל של יתרה">החזר לשקל</th>
    </>
  );
}

function ReadoutTotals({ r, className }: { r: { irr: number | null; perShekel: number | null }; className: string }) {
  return (
    <>
      <td>
        <span className={`${className} lgr-ro-num`}>{r.irr === null ? "" : pctTxt(r.irr)}</span>
      </td>
      <td>
        <span className={`${className} lgr-ro-num`}>{r.perShekel === null ? "" : ratioTxt(r.perShekel)}</span>
      </td>
    </>
  );
}

