"use client";

// תמהיל אופטימלי — the sheet, /aa111test's own copy (2026-12-12): /aa110test's
// sheet plus גבולות תמהיל (MixBounds.tsx), with its own visual hierarchy and no
// opening search animation. Class prefix .mx-* (sheet.css), so nothing here can
// touch /aa110test's sheet (app/aa105test/components/AutoMix, .mx-*). The engine
// is /aa111test's own since 2026-12-12 (app/aa111test/lib/automix, forked from
// app/aa105test/lib/automix for the גופי מימון book: lender-book.ts, the מי מלווה
// pane in Lenders.tsx), so the live board and /aa110test are untouched by it.
//
// One question, asked of the document on the board: what is the best mix this
// client can actually get today? The answer depends on what "best" means, so
// the sheet is a comparison first: today's mix on the top line and one line per
// goal under it, in the same three figures the board's read-out carries
// (החזר חודשי, תקופה, ריבית והצמדה) plus the mix's colour signature. Picking a
// line opens that mix underneath — what moves, what stays, the new money, why,
// and what must be checked before it is filed. "יצירת התמהיל" lands it on the
// board as an ordinary proposal tab.
//
// The sheet computes nothing itself: every figure is the engine's
// (lib/automix), which prices through the board's own priceLoan.

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUp, Bank, CaretDown, HandCoins, Plus, Warning, X } from "@phosphor-icons/react";
import Btn from "@/app/aa115test/_102/components/Btn";
import Select from "@/app/aa115test/_102/components/Select";
import { TRACK_HEX, owedOnly, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { AUTOMIX_SOURCE } from "@/app/aa115test/_102/lib/provenance";
import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import type { Forecast } from "@/app/aa115test/_102/lib/forecast";
import { readProfile } from "@/app/aa115test/_102/lib/profile-cache";
import type { AbilityProfile } from "@/app/api/simulator/ability-profile/route";
import { BANKS, TRACK_PATH, TRACK_SHORT, type BankId, type MarketSnapshot, type TrackKey } from "@/app/aa107test/lib/market";
import fallback from "@/app/aa107test/lib/market-snapshot.json";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import type { AnchorResultRow } from "@/lib/anchors/types";
import { askAnchors, askMarket } from "@/app/aa115test/lib/rates";
import type { HelperShare, SolveReply, SolveRequest } from "./automix.worker";
import { DEFAULT_PROFILE, HELPER_PARTS, type HelperPart, type AutoMixInput, type AutoMixResult, type ClientProfile, type DebtMove, type GoalId, type Headroom, type MixMetrics, type PricingTier, type NewTranche, type Proposal, type TrackShare } from "@/app/aa115test/lib/automix/types";
import { boundsBroken, propertyShares, type MixBounds } from "@/app/aa115test/lib/automix/bounds";
import { TABS, tabOf, type Tab } from "@/app/aa115test/lib/automix/tabs";
import { BoundsComposer, BoundsList, BoundsVs, conflictOf, toEngine, type PctBounds } from "./MixBounds";
import { LenderCard, LendersPane, WhoLends } from "./Lenders";
import Flow from "../ui/Flow";
import { Facts, Pop, Products } from "../ui/Optimizer";
import "./sheet.css";

type Props = {
  master: ImportedLoan[];
  forecast: Forecast | null;
  forecastOn: boolean;
  inflation: number;
  discountRate: number;
  clientName?: string;
  /** The board's reading of the credit report(s) — arrears, enforcement, the reported collateral. null for a bank letter. */
  analysis: Analysis | null;
  /** The client's Fireberry card (read-only) — where income, property value and age come from. null = no client. */
  profileUrl?: string | null;
  onApply: (made: { rows: ImportedLoan[]; name: string; target: number }[]) => void;
  onClose: () => void;
  /** "credis": the redesigned board (app/aa111test/ui). One row of facts with
   *  their labels above, and the chosen mix drawn against today's. */
  design?: "credis";
};

/** The goals a bounded build solves: the מחזור lines (איחוד leaves the mortgage, and its mix, as it is). */
const BOUNDED_GOALS: GoalId[] = ["balanced", "payment", "years", "savings", "stable"];

/* ---------------------------------------------------------------- figures */

const int = (x: number) => Math.round(Math.abs(x)).toLocaleString("he-IL");

/** ₪ leads the digits, pinned by a bidi isolate (see Money.tsx for why). */
function Nis({ v, signed = false, className = "" }: { v: number; signed?: boolean; className?: string }) {
  const r = Math.round(v);
  const sign = r < 0 ? "−" : signed && r > 0 ? "+" : "";
  return (
    <span className={`mx-num ${className}`} dir="ltr">
      {sign}
      <i>₪</i>
      {int(r)}
    </span>
  );
}

/**
 * A sentence from the engine, with every money figure and percentage pinned
 * left-to-right. Inside Hebrew a bare "−₪1,878" is reordered by the bidi
 * algorithm (the minus is a neutral and jumps to the far side of the digits);
 * an isolate per figure keeps sign, ₪ and digits in reading order. A plain
 * hyphen is NOT a sign here — "מ-₪11,420" is a Hebrew prefix and must stay
 * attached to its letter — so only a true minus (U+2212) or a plus is taken in.
 */
const FIGURE = /([−+]?₪\s?\d+(?:,\d+)*(?:\.\d+)?|[−+]?\d+(?:,\d+)*(?:\.\d+)?%)/g;
function Rich({ text }: { text: string }) {
  const parts = text.split(FIGURE);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <span key={i} className="mx-num" dir="ltr">
            {p}
          </span>
        ) : (
          p
        )
      )}
    </>
  );
}

/* On the redesigned sheet the lead keeps its place from mix to mix, so its
   figures roll: only the digits that differ turn. A number rolls inside an
   isolate of its own, never as part of a Hebrew line. */
const ROLL: EffectTiming = { duration: 460, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
function Roll({ v, digits = 0 }: { v: number; digits?: number }) {
  return <NumberFlow value={v} locales="he-IL" format={{ maximumFractionDigits: digits }} spinTiming={ROLL} transformTiming={ROLL} opacityTiming={ROLL} />;
}
function RollNis({ v, signed = false, className = "" }: { v: number; signed?: boolean; className?: string }) {
  const r = Math.round(v);
  return (
    <span className={`mx-num ${className}`} dir="ltr">
      {r < 0 ? "−" : signed && r > 0 ? "+" : ""}
      <i>₪</i>
      <Roll v={Math.abs(r)} />
    </span>
  );
}
/** span(), with its number rolling. */
function RollSpan({ months }: { months: number }) {
  const m = Math.round(Math.abs(months));
  const y = Math.round((m / 12) * 10) / 10;
  if (m < 12 || y === 1 || y === 2) return <>{span(months)}</>;
  return (
    <>
      <Roll v={y} digits={1} /> שנים
    </>
  );
}

/** Where on the window an element stands, as the cut the sheet opens from and closes into. */
function cutAt(selector: string, row = selector): string | null {
  const r = document.querySelector(selector)?.getBoundingClientRect();
  // a tab that is still arriving is already in its row
  const y = document.querySelector(row)?.getBoundingClientRect();
  if (!r?.width || !y) return null;
  const w = document.documentElement.clientWidth;
  return `inset(${y.top}px ${w - r.right}px ${window.innerHeight - y.bottom}px ${r.left}px round 12px)`;
}

/** 266 → "22.2 שנים"; under a year → "8 חודשים". */
function span(months: number): string {
  const m = Math.round(Math.abs(months));
  if (m < 12) return m === 1 ? "חודש" : `${m} חודשים`;
  const y = Math.round((m / 12) * 10) / 10;
  if (y === 1) return "שנה";
  if (y === 2) return "שנתיים";
  return `${Number.isInteger(y) ? y : y.toFixed(1)} שנים`;
}

const pct = (x: number, d = 2) => `${x.toFixed(d)}%`;
/** "2026-10" → "10/2026": the month the published rates describe. */
const asOfLabel = (s: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(s);
  return m ? `${m[2]}/${m[1]}` : s;
};
const share = (x: number) => `${Math.round(x * 100)}%`;

/**
 * The new money by what it refinances, when it holds renovation money beside
 * other money (owner, 2026-12-07): מחזור לדיור, מחזור לשיפוץ, מחזור כל מטרה.
 * A tranche's renovation part pays its share of the tranche's payment (same
 * rate, same term). Empty when the money is all of one purpose.
 */
function byPurpose(tranches: NewTranche[]): { label: string; fam: string; amount: number; monthly: number; from: number; share: number }[] {
  const reno = tranches.reduce((s, t) => s + (t.renovation ?? 0), 0);
  const all = tranches.reduce((s, t) => s + t.amount, 0);
  if (reno <= 0 || reno >= all) return [];
  const part = (t: NewTranche, a: number) => (t.amount > 0 ? (t.monthly * a) / t.amount : 0);
  const out = [
    { label: "מחזור לדיור", fam: "housing", of: (t: NewTranche) => (t.segment === "housing" ? t.amount - (t.renovation ?? 0) : 0) },
    { label: "מחזור לשיפוץ", fam: "renovation", of: (t: NewTranche) => t.renovation ?? 0 },
    { label: "מחזור כל מטרה", fam: "any", of: (t: NewTranche) => (t.segment === "allPurpose" ? t.amount : 0) },
  ]
    .map((g) => ({
      label: g.label,
      fam: g.fam,
      amount: tranches.reduce((s, t) => s + g.of(t), 0),
      monthly: tranches.reduce((s, t) => s + part(t, g.of(t)), 0),
      from: 0,
      share: 0,
    }))
    .filter((g) => g.amount > 0);
  // Share bars that tile the new money, start edge to end.
  let at = 0;
  for (const g of out) {
    g.from = at / all;
    g.share = g.amount / all;
    at += g.amount;
  }
  return out;
}

/**
 * A change against today. Less is better for all three headline figures, so a
 * negative delta reads as the gain (green) and a positive one as the price
 * (red); zero is said as a word rather than as a coloured "₪0".
 */
function Delta({ v, kind, up = false, roll = false, plain = false }: { v: number; kind: "money" | "months"; up?: boolean | "side"; roll?: boolean; /** A difference that is no gain or loss: the client also gets money. */ plain?: boolean }) {
  const r = Math.round(v);
  const tone = r === 0 || plain ? "flat" : r < 0 ? "good" : "bad";
  // `up`: a bounded line's change against the line above it, not against today.
  // A different shape (a pill with an arrow to that line), so the reference is
  // read at a glance and never from a sentence.
  return (
    <span className={up ? "mx-delta mx-delta-up" : "mx-delta"} data-tone={tone}>
      {/* "side": the line it is measured against stands beside it (ללא גבולות מול בגבולות), not above: the pill, no arrow. */}
      {up === true && <ArrowUp size={10} weight="bold" aria-hidden />}
      {r === 0 ? (
        "ללא שינוי"
      ) : kind === "money" ? (
        roll ? <RollNis v={r} signed /> : <Nis v={r} signed />
      ) : (
        <>
          {r < 0 ? "פחות" : "עוד"} {roll ? <RollSpan months={r} /> : span(r)}
        </>
      )}
    </span>
  );
}

/**
 * An engine sentence that can run long (a bounded line's "no gain" note): its
 * first sentence on screen, the rest one press away. Never cut, never lost.
 */
function Clause({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const m = /^([\s\S]+?\.)\s+(\S[\s\S]*)$/.exec(text);
  if (!m) return <Rich text={text} />;
  return (
    <>
      <Rich text={m[1]} />
      {open && (
        <>
          {" "}
          <Rich text={m[2]} />
        </>
      )}{" "}
      <button type="button" className="mx-more mx-more-in" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "פחות" : "עוד"}
      </button>
    </>
  );
}

/**
 * The chosen mix's pane on the redesigned sheet. It stays where it is while the
 * choice moves from goal to goal, so what moved on it is what changed: from the
 * second mix on it carries data-moved (its digits roll, its changed cells are
 * washed once) and it is read again from its top.
 */
function Detail({ at, keep, ...rest }: { at: string; keep: boolean } & React.ComponentProps<"section">) {
  const el = useRef<HTMLElement>(null);
  const [first] = useState(at);
  const [moved, setMoved] = useState(false);
  if (!moved && at !== first) setMoved(true);
  useLayoutEffect(() => {
    if (keep && el.current) el.current.scrollTop = 0;
  }, [at, keep]);
  return <section ref={el} data-moved={(keep && moved) || undefined} {...rest} />;
}

/** The redesigned sheet while the first answer is being worked out: the same
 *  screen not yet filled, every ghost where its figure will stand, and the band
 *  being cut and cut again. */
function Wait() {
  return (
    <div className="mx-split mx-wait" role="status" aria-label="בונה תמהילים">
      <div className="mx-side">
        <div className="mx-prods" aria-hidden />
        <section className="mx-goals" aria-hidden>
          <div className="mx-grid mx-grid-h">
            <span>מטרה והרכב</span>
            <span>החזר חודשי</span>
            <span>תקופה</span>
            <span>ריבית והצמדה</span>
          </div>
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <span key={k} className={k ? "mx-grid mx-goal" : "mx-grid mx-today"}>
              <span className="mx-goal-name">
                <b style={{ width: 104, height: 15 }} />
                <i />
              </span>
              {[66, 54, 88].map((w) => (
                <span key={w} className="mx-cell">
                  <b style={{ width: w, height: 17 }} />
                  <i style={{ width: w * 0.7, height: 10 }} />
                </span>
              ))}
            </span>
          ))}
        </section>
      </div>
      <section className="mx-detail" aria-hidden>
        <div className="mx-col">
          <div className="mx-ghost">
            <b style={{ width: 120, height: 26 }} />
            <div className="mx-lead-figs">
              <b style={{ width: 190, height: 42 }} />
              <b style={{ width: 84, height: 24 }} />
              <b style={{ width: 128, height: 24 }} />
            </div>
          </div>
          <div className="cr-ghost">
            {[1, 2, 3, 4, 5].map((t) => (
              <span key={t} style={{ "--track": `var(--t${t})` } as React.CSSProperties} />
            ))}
          </div>
          <div className="mx-ghost mx-ghost-rows">
            {[0, 1, 2, 3].map((k) => (
              <i key={k} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

/**
 * A secondary block of the detail, behind its own heading (checks, the rate
 * cut, stress, the caveats). The open ones stay open from mix to mix.
 */
function Disclosure({
  id,
  title,
  meta,
  open,
  onToggle,
  inline = false,
  children,
}: {
  id: string;
  title: string;
  meta?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Inside a section (the rest of "למה התמהיל הזה"): the same row, not a heading of its own. */
  inline?: boolean;
  children: React.ReactNode;
}) {
  const body = `mx-acc-${id}`;
  const Head = inline ? "div" : "h3";
  return (
    <section className={inline ? "mx-acc mx-acc-in" : "mx-acc"} data-open={open || undefined}>
      <Head className="mx-acc-h">
        <button type="button" aria-expanded={open} aria-controls={open ? body : undefined} onClick={onToggle}>
          <CaretDown size={12} weight="bold" aria-hidden />
          <span className="mx-acc-t">{title}</span>
          {meta}
        </button>
      </Head>
      {open && (
        <div id={body} className="mx-acc-body">
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * One line of "מה משתנה": a debt, or the small debts of one lender, track and
 * decision that the engine folded together (Proposal.moveGroups). The sums and
 * the sentence are the engine's; the members are the debts themselves.
 */
type Line = { key: string; label: string; members: DebtMove[]; balance: number; fee: number; why: string };
function linesOf(p: Pick<Proposal, "moves" | "moveGroups"> | null, keep: boolean): Line[] {
  if (!p) return [];
  const mine = (a: DebtMove["action"]) => (a === "keep") === keep;
  if (!p.moveGroups) return p.moves.filter((m) => mine(m.action)).map((m) => ({ key: m.id, label: m.label, members: [m], balance: m.balance, fee: m.fee, why: m.why }));
  const byId = new Map(p.moves.map((m) => [m.id, m]));
  return p.moveGroups
    .filter((g) => mine(g.action))
    .map((g) => ({ key: g.ids.join("+"), label: g.label, members: g.ids.map((id) => byId.get(id)).filter((m): m is DebtMove => !!m), balance: g.balance, fee: g.fee, why: g.why }))
    .filter((l) => l.members.length > 0);
}
/** The rate of a line: one figure, or the span between its debts. */
function Rates({ of, none = "—" }: { of: DebtMove[]; none?: string }) {
  const rs = of.map((m) => m.rate).filter((r) => r > 0);
  if (!rs.length) return <>{none}</>;
  const lo = Math.min(...rs);
  const hi = Math.max(...rs);
  return <span dir="ltr">{lo === hi ? pct(lo) : `${lo.toFixed(2)}–${pct(hi)}`}</span>;
}
/** What is left on a line: one term, or the longest of its debts. */
function left(of: DebtMove[]): string {
  const ms = of.map((m) => m.months);
  const hi = Math.max(...ms);
  return Math.min(...ms) === hi ? span(hi) : `עד ${span(hi)}`;
}

/** The heading over each product's lines (Proposal.section), shown when the file has more than one. */
const SECTION_HEAD: Record<NonNullable<Proposal["section"]>, { title: string; sub: string }> = {
  refi: { title: "מחזור המשכנתא", sub: "המשכנתא בלבד, וההלוואות הצרכניות נשארות כמות שהן" },
  consolidate: { title: "איחוד הלוואות", sub: "ההלוואות הצרכניות בלבד, כנגד נכס בבעלות הלקוח. המשכנתא נשארת כמות שהיא" },
  together: { title: "מחזור ואיחוד", sub: "המשכנתא וההלוואות הצרכניות יחד, בעסקה אחת בבנק או בשתי הלוואות" },
  cash: { title: "הסכום הנוסף", sub: "המשכנתא נשארת כמות שהיא, והסכום נלקח בדרך הזולה ביותר שמלווה ייתן" },
};

/** WHICH PRODUCT A LINE IS (owner, 2026-12-05: "unclear whether what we offer
 *  is איחוד or מחזור"). Every goal line, every section head and the detail's
 *  title carry it, in the two families' own colours: מחזור in the mortgage
 *  violet with the bank glyph, איחוד in the loan orange with the coins glyph,
 *  and the two together with both. */
type Sect = NonNullable<Proposal["section"]>;
const NEED_LABEL = { propertyValue: "שווי הנכס", income: "הכנסה נטו", age: "גיל" } as const;
/** The three products of the sheet (tabs.ts), as the strip names them. */
const PROD_NAME: Record<Tab, string> = { refi: "מחזור משכנתא", consolidate: "איחוד הלוואות", together: "מחזור ואיחוד" };
const PROD_LABEL: Record<Sect, string> = { refi: "מחזור משכנתא", consolidate: "איחוד הלוואות", together: "מחזור + איחוד", cash: "גיוס" };
function ProdGlyph({ sect, size = 13 }: { sect: Sect; size?: number }) {
  return (
    <span className="mx-prod-ico" aria-hidden>
      {sect !== "consolidate" && sect !== "cash" && <Bank size={size} weight="bold" data-fam="mortgage" />}
      {sect !== "refi" && <HandCoins size={size} weight="bold" data-fam={sect === "cash" ? "cash" : "loan"} />}
    </span>
  );
}
function ProdTag({ sect }: { sect: Sect }) {
  return (
    <span className="mx-prod" data-sect={sect}>
      <ProdGlyph sect={sect} size={12} />
      {PROD_LABEL[sect]}
    </span>
  );
}

/** A goal's name on its own product's list: the product is the list's, so the line does not say it again. */
const goalName = (label: string) => label === "איחוד הלוואות" ? label : label.replace(/^(מחזור ואיחוד|איחוד הלוואות|איחוד),? (?=\S)/, "");

/** Which mix opens when the engine recommends none: the order its own recommendation walks, the lowest payment last. */
const OPEN_ORDER: GoalId[] = ["cashOut", "balanced", "savings", "stable", "years", "together", "togetherSavings", "consolidate", "consolidateSavings", "consolidateNonbank", "steady", "togetherSteady", "payment", "togetherPayment", "consolidatePayment", "refiNonbank"];

/**
 * WHAT THE BARS MEASURE: the mortgage after the move, by track, the base the
 * bounds hold (bounds.ts propertyShares: every row the property secures, the new
 * money of either segment included; consumer loans the mix leaves as they are
 * are not part of it). The engine's own shares count every owed row, so on a file
 * with consumer loans a bounded mix read "מ"צ 24%" against a "מ"צ ≥30%" bound it
 * held (r04). A file with no mortgage falls back to the engine's shares.
 */
function mixOf(rows: ImportedLoan[], m: MixMetrics): TrackShare[] {
  const { total, on } = propertyShares(rows);
  if (!(total > 0)) return m.shares;
  return (Object.keys(on) as TrackKey[])
    .filter((t) => on[t] > 0)
    .map((t) => ({ track: t, amount: Math.round(on[t]), share: on[t] / total }))
    .sort((a, b) => TRACK_PATH[a.track] - TRACK_PATH[b.track]);
}

/** The mix's colour signature — share of the mortgage per track (mixOf). */
function MixBar({ shares }: { shares: TrackShare[] }) {
  const label = shares.map((s) => `${TRACK_SHORT[s.track]} ${share(s.share)}`).join(", ");
  return (
    <span className="mx-bar" role="img" aria-label={`הרכב המשכנתא: ${label}`} title={`הרכב המשכנתא: ${label}`}>
      {shares.map((s) => (
        <i key={s.track} style={{ flexGrow: Math.max(s.share, 0.012), background: TRACK_HEX[TRACK_PATH[s.track]] }} />
      ))}
    </span>
  );
}

function TrackName({ track, pathId }: { track?: TrackKey; pathId?: number }) {
  const id = pathId ?? (track ? TRACK_PATH[track] : 0);
  const key = track ?? (Object.keys(TRACK_PATH) as TrackKey[]).find((k) => TRACK_PATH[k] === id);
  return (
    <span className="mx-track">
      <i style={{ background: TRACK_HEX[id] ?? "#9a9da6" }} />
      {key ? TRACK_SHORT[key] : "—"}
    </span>
  );
}

/* ------------------------------------------------------------ small parts */

function NumField({
  label,
  value,
  onChange,
  placeholder,
  unit,
  width,
  max,
  field,
  need,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  unit?: string;
  width: number;
  max?: number;
  /** The profile field this is, for the line that sends the advisor here (toNeed). */
  field?: string;
  /** Still empty, and an איחוד cannot be built without it (AutoMixResult.consolidationNeeds). */
  need?: boolean;
}) {
  // Typed as text so thousands separators can be shown; parsed on every key.
  const shown = value === null ? "" : unit === "₪" ? Math.round(value).toLocaleString("en-US") : String(value);
  return (
    <label className="mx-field" data-field={field} data-need={need || undefined} title={need ? "נדרש לחישוב איחוד הלוואות" : undefined}>
      <span>{label}</span>
      <span className="mx-input" style={{ width }}>
        {/* The ₪ belongs to a figure: an empty field shows none. */}
        {unit === "₪" && (value !== null || !!placeholder) && <i>₪</i>}
        <input
          inputMode="numeric"
          dir="ltr"
          value={shown}
          placeholder={placeholder ?? ""}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "");
            if (!digits) return onChange(null);
            const n = Number(digits);
            onChange(max ? Math.min(n, max) : n);
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
      </span>
    </label>
  );
}

const SEV_LABEL = { high: "יקר", medium: "לטיפול", info: "לידיעה" } as const;

/** The discounts the sheet offers on every track of the new money, percentage points (ClientProfile.negotiated). */
const DISCOUNTS = [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];

/** Who would lend the new money — decides the price of every new shekel. */
const TIER_LABEL: Record<PricingTier, string> = {
  bank: "בנק, תנאי שוק",
  bankPremium: "בנק, בתוספת סיכון",
  nonbank: "חוץ־בנקאי",
};
const TIER_OPTIONS = [{ value: "auto", label: "לפי הדוח" }, ...(Object.keys(TIER_LABEL) as PricingTier[]).map((t) => ({ value: t, label: TIER_LABEL[t] }))];

/* ------------------------------------------------------------------ sheet */

/** A 26-tranche mortgage closes a long list; the first few name the move, the rest fold. */
const CLOSED_SHOWN = 6;
const FINDINGS_SHOWN = 3;
/** "למה התמהיל הזה": the reasons on screen before the rest fold behind "עוד". */
const REASONS_SHOWN = 2;
/** (חיסכון בהחזר יציב, when recommended, has two sentences no advisor may miss: why it is, and what it costs more in all.) */
const reasonsShown = (p: Proposal) => REASONS_SHOWN + ((p.goal === "steady" || p.goal === "togetherSteady") && p.reasons[1]?.startsWith("מומלץ") ? 1 : 0);

export default function AutoMix({ master, forecast, forecastOn, inflation, discountRate, clientName, analysis, profileUrl, onApply, onClose, design }: Props) {
  const owedMaster = useMemo(() => owedOnly(master), [master]);
  const reduce = useReducedMotion();
  // THE SHEET IS ITS KEY, GROWN (design): it opens out of the תמהיל אופטימלי key
  // and closes back into it, or, when a mix was made, into the tab of that mix.
  const scrim = useRef<HTMLDivElement>(null);
  const onArrival = useRef<(() => void) | null>(null);
  const [from] = useState(() => (design ? cutAt(".cr-optimize") : null));
  const arrived = useCallback(() => {
    const go = onArrival.current;
    onArrival.current = null;
    go?.();
  }, []);
  const leave = (go: () => void, into: "key" | "tab" = "key") => {
    const el = scrim.current;
    if (!design || reduce || !el) return go();
    if (onArrival.current) return;
    const at = into === "tab" ? cutAt(".cr-mix-tab[data-on]", ".cr-mix-tabs") : cutAt(".cr-optimize");
    if (at) el.style.setProperty("--mx-from", at);
    el.dataset.leaving = into;
    onArrival.current = go;
    window.setTimeout(arrived, 480); // the animation's own end comes first; this is for a window that does not draw
  };
  const close = () => leave(onClose);
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });
  const [market, setMarket] = useState<MarketSnapshot>(fallback as unknown as MarketSnapshot);
  const [marketReady, setMarketReady] = useState(false);
  /** Today's anchors for new money (null while the request is out); see the effect below. */
  const [anchorsToday, setAnchorsToday] = useState<AutoMixInput["anchorsToday"] | null>(null);
  const [anchorMeta, setAnchorMeta] = useState<Partial<Record<"prime" | "mlz" | "mz", AnchorResultRow>>>({});
  // The bank starts at the client's own every time. It used to be remembered
  // across clients (localStorage), so a Mizrahi file opened after a Hapoalim
  // one was priced as a move to Hapoalim and its new lines said הפועלים (owner,
  // 2026-11-28: "that should never happen or exist").
  const [profile, setProfile] = useState<ClientProfile>(() => ({ ...DEFAULT_PROFILE, bank: "system" }));
  /**
   * The bank that holds the mortgage, when one does: its name, as the sheet
   * shows it. Then the new money is refinanced there and the picker offers
   * nothing else. "system" carries it (the engine's internal refinance at the
   * incumbent, priced on that bank's own record), so its label is the bank's.
   */
  const ownBank = useMemo(() => {
    const names = new Set(
      master.filter((l) => !l.is_guarantor && l.group !== "loan" && (Number(l.amount) || 0) > 0).map((l) => lenderOf(l.source_bank).name)
    );
    const [only] = Array.from(names);
    return names.size === 1 && only && BANKS.some((b) => b.label === only) ? only : null;
  }, [master]);
  const [result, setResult] = useState<AutoMixResult | null>(null);
  // What more the client could get with the answer on screen (index.ts headroomOf): solved after it, apart.
  const [headroom, setHeadroom] = useState<Headroom | null>(null);
  const [headroomBusy, setHeadroomBusy] = useState(false);
  const solvedInput = useRef<AutoMixInput | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  // No opening animation (owner, 2026-12-12): the skeleton stands in until the first answer.
  const solving = !result && !(failed && !busy);
  const [picked, setPicked] = useState<GoalId | null>(null);
  /** The open line is the bounded answer of `picked` (גבולות תמהיל), not the optimizer's own. */
  const [pickedBounded, setPickedBounded] = useState(false);
  /** The product whose goals the list shows (design); null = the one the open mix belongs to. */
  const [product, setProduct] = useState<Tab | null>(null);
  const [boundsOpen, setBoundsOpen] = useState(false);
  /** The goals that give nothing today, with their reasons (design: one row until opened). */
  const [deadOpen, setDeadOpen] = useState(false);
  const [keptOpen, setKeptOpen] = useState(false);
  const [allOpen, setAllOpen] = useState(false);
  /** The folded line whose debts are listed under it. */
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  /** The detail's secondary blocks the advisor opened (they stay open from mix to mix). */
  const [more, setMore] = useState<Record<string, boolean>>({});
  const flip = (k: string) => setMore((m) => ({ ...m, [k]: !m[k] }));
  const sheet = useRef<HTMLElement>(null);

  // The market the new money is priced on. The bundled snapshot is always an
  // answer; the stored/live one replaces it when it arrives.
  useEffect(() => {
    let alive = true;
    askMarket()
      .then((s) => alive && setMarket(s))
      .catch(() => {})
      .finally(() => alive && setMarketReady(true));
    // A stale stored snapshot makes the route rebuild from the Bank of Israel,
    // which can take many seconds. The bundled snapshot answers meanwhile.
    const t = window.setTimeout(() => alive && setMarketReady(true), 2500);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, []);

  // What the card already knows fills the fields nobody has typed in yet. The
  // youngest borrower sets the term; the household's whole net income sets PTI.
  useEffect(() => {
    if (!profileUrl) return;
    let alive = true;
    readProfile<AbilityProfile>(profileUrl)
      .then((c) => {
        if (!alive || !c?.linked) return;
        const ages = [c.age1, c.age2].filter((a): a is number => !!a && a > 0);
        const income = [c.income1, c.income2, c.extraIncome1, c.extraIncome2].reduce<number>((a, x) => a + (x && x > 0 ? x : 0), 0);
        setProfile((p) => ({
          ...p,
          propertyValue: p.propertyValue ?? (c.propertyValue && c.propertyValue > 0 ? c.propertyValue : null),
          age: p.age ?? (ages.length ? Math.min(...ages) : null),
          income: p.income ?? (income > 0 ? income : null),
        }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profileUrl]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A listbox of ours that is open owns Esc.
      if (e.key === "Escape" && !document.querySelector('[role="listbox"]')) closeNow.current();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // the strip kept for the page's scrollbar takes the colour beside it (optimizer.css)
    document.documentElement.dataset.optimizer = "";
    sheet.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      delete document.documentElement.dataset.optimizer;
    };
  }, []);

  // THE SOLVER RUNS IN A WORKER (automix.worker.ts): a large report takes about
  // a second for all goals, and the sheet must keep painting and typing while
  // it does. One worker for the life of the sheet; every request carries an id
  // and only the newest one's answer is taken. If a worker cannot be had (an
  // old browser, a blocked script, data that will not clone) the same engine
  // runs on the main thread instead — slower to the eye, identical in result.
  const worker = useRef<Worker | null>(null);
  const noWorker = useRef(false);
  const seq = useRef(0);
  /** The request the shown result answers: a provisional answer to an older question is dimmed like any other. */
  const [shownFor, setShownFor] = useState(0);
  /** The main worker is solving a request it has not answered yet. */
  const inFlight = useRef(false);
  /** The workers that serve an answer already shown (its ladder, its bounded build): a new question ends them. */
  const sideWorkers = useRef(new Set<Worker>());
  const spawn = () => new Worker(new URL("./automix.worker.ts", import.meta.url), { type: "module" });
  useEffect(() => {
    try {
      worker.current = spawn();
    } catch {
      noWorker.current = true;
    }
    const side = sideWorkers.current;
    return () => {
      worker.current?.terminate();
      worker.current = null;
      for (const w of side) w.terminate();
      side.clear();
    };
  }, []);

  // TODAY'S ANCHORS, from the source עדכון עוגנים reads, before anything is
  // solved: the mix is priced as of today, and its tab already carries today's
  // anchors (owner, 2026-11-28). One question for the three tracks new money is
  // written on. A 5-year bond anchor is a published family, the same at every
  // bank with a rule on record, so the client's own lender is asked when it has
  // one, else a bank that does; a value is taken only from the family the
  // engine's spread is measured over. Failing or slow (3 s), the engine's own
  // market anchors stand, as before.
  useEffect(() => {
    let alive = true;
    const WANT = { prime: "prime", mlz: "bond_unlinked", mz: "bond_linked" } as const;
    askAnchors(master)
      .then((d) => {
        if (!alive) return;
        const out: NonNullable<AutoMixInput["anchorsToday"]> = {};
        const meta: Partial<Record<"prime" | "mlz" | "mz", AnchorResultRow>> = {};
        for (const r of d.rows ?? []) {
          const t = r.rowId as keyof typeof WANT;
          if (!(t in WANT) || r.status !== "RESOLVED" || typeof r.anchor !== "number" || r.family !== WANT[t]) continue;
          out[t] = r.anchor;
          meta[t] = r;
        }
        setAnchorMeta(meta);
        setAnchorsToday(out);
      })
      .catch(() => alive && setAnchorsToday({}));
    const t = window.setTimeout(() => alive && setAnchorsToday((x) => x ?? {}), 3000);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [master]);

  // Solve after the frame that shows the sheet, and after a pause in typing.
  useEffect(() => {
    if (!marketReady || anchorsToday === null) return;
    setBusy(true);
    const id = ++seq.current;
    const input: AutoMixInput = { master, market, forecast, forecastOn, inflation, discountRate, profile, analysis, anchorsToday };
    const settle = (reply: SolveReply) => {
      if (reply.id !== seq.current) return; // answered an older question
      // The main lines, while the rest is solved: shown, and the build stays in flight (actions wait for the whole).
      if (reply.partial && reply.result?.ok) {
        solvedInput.current = input;
        setResult(reply.result);
        setShownFor(id);
        setFailed(null);
        return;
      }
      inFlight.current = false;
      if (reply.result) {
        solvedInput.current = input;
        setResult(reply.result);
        setShownFor(id);
        setFailed(reply.result.ok ? null : reply.result.reason ?? "לא ניתן לבנות תמהיל מהנתונים שבדוח");
      } else {
        setResult(null);
        setFailed(reply.error || "החישוב נכשל");
      }
      setBusy(false);
    };
    const onMain = () =>
      import("@/app/aa115test/lib/automix")
        .then((m) => settle({ id, result: m.buildAutoMix(input) }))
        .catch((e) => settle({ id, error: e instanceof Error ? e.message : "החישוב נכשל" }));
    const t = window.setTimeout(
      () => {
        // A new question: the answers being worked out for the old one are dropped, not waited for. A worker cannot
        // be interrupted, and one still solving made this request queue behind it (a large household takes 15–20 s
        // a build: an age or a value typed with pauses queued a full build per pause, and the answer wanted came
        // last). The old answer's ladder and bounded build stop too: they took the CPU the new solve needs.
        for (const sw of sideWorkers.current) sw.terminate();
        sideWorkers.current.clear();
        if (inFlight.current && worker.current && !noWorker.current) {
          worker.current.terminate();
          try {
            worker.current = spawn();
          } catch {
            worker.current = null;
            noWorker.current = true;
          }
        }
        const w = worker.current;
        if (!w || noWorker.current) return void onMain();
        inFlight.current = true;
        w.onmessage = (e: MessageEvent<SolveReply>) => settle(e.data);
        w.onerror = () => {
          noWorker.current = true;
          if (id === seq.current) void onMain();
        };
        try {
          // A household with a mortgage and loans: its two largest nested builds in workers of their own, beside this
          // one, where the machine has the cores and the memory for them (automix.worker.ts). What each made is passed
          // on, and the helper ends: it keeps nothing the next question needs.
          const cores = typeof navigator === "undefined" ? 0 : navigator.hardwareConcurrency ?? 0;
          const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
          const owed = master.filter((l) => !l.is_guarantor && (Number(l.amount) || 0) > 0);
          const both = owed.some((l) => l.group === "loan") && owed.some((l) => l.group !== "loan");
          const helpers: HelperPart[] = [];
          if (both && cores >= 4 && memory >= 4)
            for (const part of HELPER_PARTS) {
              let h: Worker;
              try {
                h = spawn();
              } catch {
                break;
              }
              const side = sideWorkers.current;
              side.add(h);
              const pass = (given: HelperShare["given"]) => {
                h.terminate();
                side.delete(h);
                if (id === seq.current) w.postMessage({ id, part, given } satisfies HelperShare);
              };
              h.onmessage = (e: MessageEvent<SolveReply>) => pass(e.data.given ?? null);
              h.onerror = () => pass(null);
              h.postMessage({ id, input, part } satisfies SolveRequest);
              helpers.push(part);
            }
          const request: SolveRequest = { id, input, helpers };
          w.postMessage(request);
        } catch {
          noWorker.current = true;
          void onMain();
        }
      },
      result ? 450 : 40
    );
    return () => window.clearTimeout(t);
    // `result` only chooses the delay; it must not re-run the solve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [master, market, marketReady, anchorsToday, forecast, forecastOn, inflation, discountRate, profile, analysis]);

  // WHAT MORE THE CLIENT COULD GET, in a worker of its own: the ladder builds the goals at three more budgets
  // (a few seconds on a large household), and a keystroke's new solve must never queue behind it. A new answer
  // ends the old question (the worker is dropped, not asked to stop). No worker, no ladder: it is an extra.
  useEffect(() => {
    setHeadroom(null);
    const input = solvedInput.current;
    if (!result?.ok || result.provisional || !input || noWorker.current) return setHeadroomBusy(false);
    let w: Worker;
    try {
      w = spawn();
    } catch {
      return setHeadroomBusy(false);
    }
    const side = sideWorkers.current;
    side.add(w);
    const end = () => {
      w.terminate();
      side.delete(w);
    };
    setHeadroomBusy(true);
    w.onmessage = (e: MessageEvent<SolveReply>) => {
      setHeadroom(e.data.headroom ?? null);
      setHeadroomBusy(false);
      end();
    };
    w.onerror = () => {
      setHeadroomBusy(false);
      end();
    };
    try {
      const request: SolveRequest = { id: 0, input, headroomFor: result };
      w.postMessage(request);
    } catch {
      setHeadroomBusy(false);
      end();
    }
    return end;
  }, [result]);

  // גבולות תמהיל. The composer's bounds (whole percents), the engine's form of them, and why none can be met.
  const [bounds, setBounds] = useState<PctBounds>({});
  const engineBounds = useMemo(() => toEngine(bounds), [bounds]);
  const boundsConflict = useMemo(() => conflictOf(bounds), [bounds]);
  // Solved after a pause in typing ("2" on the way to "20" is not a question).
  const [boundsKey, setBoundsKey] = useState("");
  useEffect(() => {
    const k = engineBounds && !boundsConflict ? JSON.stringify(engineBounds) : "";
    const t = window.setTimeout(() => setBoundsKey(k), k ? 450 : 0);
    return () => window.clearTimeout(t);
  }, [engineBounds, boundsConflict]);
  const [bres, setBres] = useState<AutoMixResult | null>(null);
  const [bresBusy, setBresBusy] = useState(false);
  const [bresFailed, setBresFailed] = useState<string | null>(null);
  /**
   * ללא גבולות מול בגבולות: every goal's own answer beside its bounded one, in the detail pane. It opens by
   * itself when new bounds are answered (that answer is what the advisor asked for), not when the same bounds
   * are solved again for new client facts; the bounds band's button brings it back; opening a line leaves it.
   */
  const [compareOpen, setCompareOpen] = useState(false);
  const comparedFor = useRef("");
  /** מי מלווה (Lenders.tsx): the lender view in the detail pane; the band's גופי מימון button opens it, opening a line leaves it. */
  const [lendersOpen, setLendersOpen] = useState(false);
  // THE BOUNDED BUILD, in a worker of its own, on the very input the answer on screen was solved from: every
  // מחזור goal again, inside the bounds. A new answer or new bounds end the old question (the worker is dropped).
  useEffect(() => {
    if (!boundsKey) {
      setBres(null);
      setBresBusy(false);
      setBresFailed(null);
      setPickedBounded(false);
      setCompareOpen(false);
      comparedFor.current = "";
      return;
    }
    // (A new answer makes the old bounded lines another household's: they go, never filed against it. Astra speed
    // review 2, P1: a picked bounded line of the old inputs stayed filable while the new bounded build ran.)
    setBres(null);
    const input = solvedInput.current;
    if (!result?.ok || result.provisional || !input) return;
    const request: SolveRequest = { id: 0, input: { ...input, bounds: JSON.parse(boundsKey), goals: BOUNDED_GOALS } };
    let alive = true;
    setBresBusy(true);
    setBresFailed(null);
    const key = boundsKey;
    const done = (r: AutoMixResult | null, error?: string) => {
      if (!alive) return;
      setBres(r?.ok ? r : null);
      if (r?.ok && comparedFor.current !== key) {
        comparedFor.current = key;
        setCompareOpen(true);
      }
      setBresFailed(r && !r.ok ? r.reason ?? "אין תמהיל בגבולות האלה" : error ? "החישוב בגבולות נכשל" : null);
      setBresBusy(false);
    };
    const onMain = () =>
      import("@/app/aa115test/lib/automix")
        .then((m) => done(m.buildAutoMix(request.input)))
        .catch((e) => done(null, e instanceof Error ? e.message : "failed"));
    let w: Worker | null = null;
    if (!noWorker.current)
      try {
        w = spawn();
      } catch {
        w = null;
      }
    if (!w) {
      void onMain();
      return () => {
        alive = false;
      };
    }
    const wk = w;
    const side = sideWorkers.current;
    side.add(wk);
    const end = () => {
      wk.terminate();
      side.delete(wk);
    };
    wk.onmessage = (e: MessageEvent<SolveReply>) => {
      done(e.data.result ?? null, e.data.error);
      end();
    };
    wk.onerror = () => {
      done(null, "worker");
      end();
    };
    try {
      wk.postMessage(request);
    } catch {
      end();
      void onMain();
    }
    return () => {
      alive = false;
      end();
    };
  }, [result, boundsKey]);

  const set = <K extends keyof ClientProfile>(k: K, v: ClientProfile[K]) => setProfile((p) => ({ ...p, [k]: v }));

  const offered = useMemo(() => (result?.proposals ?? []).filter((p) => !p.sameAs), [result]);
  /** Does the client's home carry a bank mortgage today (a first lien elsewhere replaces it, or stands alone)? */
  const hasMortgage = useMemo(() => master.some((l) => !l.is_guarantor && l.group === "mortgage" && (Number(l.amount) || 0) > 0), [master]);
  const usable = useMemo(() => offered.filter((p) => p.status === "ok"), [offered]);
  // The open line: the advisor's pick while it still exists, else the recommendation.
  const firstChoice: Proposal | null = useMemo(() => {
    const byId = (id: GoalId | null) => usable.find((p) => p.goal === id) ?? null;
    return byId(picked) ?? byId(result?.recommended ?? null) ?? byId(result?.lead ?? null) ?? OPEN_ORDER.map(byId).find(Boolean) ?? usable[0] ?? null;
  }, [usable, picked, result]);
  // THREE PRODUCTS, ONE AT A TIME (design; owner, 2026-12-22): מחזור, איחוד, and both. The list shows the lines of one,
  // its best on top (AutoMixResult.best), and the sheet opens on the product that holds the best of all. The mix beside
  // the list is always one of the lines on screen.
  const tabIn = useCallback((p: Proposal): Tab => tabOf(p, result?.proposals ?? []), [result]);
  const sects = useMemo(() => TABS.filter((t) => offered.some((p) => tabIn(p) === t)), [offered, tabIn]);
  /** Both together can be asked for: a mortgage and an איחוד beside it, on the sheet or on their way. */
  const bothAsked = hasMortgage && profile.consolidate !== false && (sects.includes("consolidate") || !!result?.provisional);
  const sect: Tab | null = !design ? null : product && (sects.includes(product) || (product === "together" && bothAsked)) ? product : firstChoice ? tabIn(firstChoice) : sects[0] ?? null;
  /** The best line of a product: the engine's, or the recommendation while the build is still on its way. */
  const bestIn = useCallback(
    (t: Tab): Proposal | null => {
      const id = result?.best?.[t] ?? result?.recommended ?? null;
      return usable.find((p) => p.goal === id && tabIn(p) === t) ?? null;
    },
    [result, usable, tabIn],
  );
  const shown = useMemo(() => {
    if (!sect) return offered;
    const mine = offered.filter((p) => tabIn(p) === sect);
    const top = bestIn(sect);
    return top ? [top, ...mine.filter((p) => p !== top)] : mine;
  }, [offered, sect, tabIn, bestIn]);
  const rawCurrent: Proposal | null = useMemo(() => {
    if (!sect || (firstChoice && tabIn(firstChoice) === sect)) return firstChoice;
    const byId = (id: GoalId | null) => shown.find((p) => p.goal === id && p.status === "ok") ?? null;
    return bestIn(sect) ?? byId(result?.mostSaving ?? null) ?? OPEN_ORDER.map(byId).find(Boolean) ?? null;
  }, [firstChoice, sect, shown, result, tabIn, bestIn]);
  // BOUNDS THAT DO NOT BIND CHANGE NOTHING. When a goal's own answer already
  // holds every bound, it is that goal's bounded answer too: the bounded build
  // runs its own search and can end on another mix there, a little worse on the
  // goal's measure (corpus: L05 מאוזן ₪31 a month for ₪4,009, r01+r02 stability
  // ₪190 more rise), and a bound that does not bind may never cost the client.
  const solvedBounds = useMemo(() => (boundsKey ? (JSON.parse(boundsKey) as MixBounds) : null), [boundsKey]);
  const rawFits = (g: GoalId): Proposal | null => {
    const raw = (result?.proposals ?? []).find((x) => x.goal === g);
    return raw && raw.status === "ok" && raw.rows.length > 0 && solvedBounds && boundsBroken(raw.rows, solvedBounds).length === 0 ? raw : null;
  };
  // A bounded line picked: its mix, named as the tab it would make ("מאוזן בגבולות").
  const boundedCurrent: Proposal | null = useMemo(() => {
    if (!pickedBounded || !picked || !bres) return null;
    const q = rawFits(picked) ?? bres.proposals.find((x) => x.goal === picked && (x.status === "ok" || x.status === "no-gain"));
    return q ? { ...q, label: `${q.label} בגבולות` } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedBounded, picked, bres, result, solvedBounds]);
  const current: Proposal | null = boundedCurrent ?? rawCurrent;
  /** Which line is open. */
  const openKey = current ? `${current.goal}${boundedCurrent ? "~b" : ""}` : "";
  // The open line is kept in sight inside the list, with today above it (the head and today stay in place).
  const seen = useRef(false);
  useEffect(() => {
    if (!design || !openKey) return;
    sheet.current?.querySelector('.mx-goal[data-on]')?.scrollIntoView({ block: "nearest", behavior: seen.current && !reduce ? "smooth" : "auto" });
    seen.current = true;
  }, [design, openKey, result, reduce]);
  const currentMix = useMemo(() => (current ? mixOf(current.rows, current.metrics) : []), [current]);
  /** The optimizer's own answer for the goal of the bounded line that is open. */
  const rawTwin = boundedCurrent ? (result?.proposals ?? []).find((p) => p.goal === boundedCurrent.goal) ?? null : null;
  /**
   * Mixes are offered and the engine recommends none of them: each buys its goal
   * at a price in the forecast, and the lowest payment is recommended only for a
   * budget typed under today's. Said in one line, so a missing badge is not read
   * as an oversight.
   */
  // What opens a saving the goals cannot reach today (AutoMixResult.unlock): a higher budget, and the income
  // the payment-to-income cap needs, each a button that sets it.
  const unlockLine = result?.unlock ? (
    <div className="mx-unlock">
      <p>
        בהחזר של <b><Nis v={result.unlock.monthly} /></b> בחודש{result.unlock.income ? <> ובהכנסה של <b><Nis v={result.unlock.income} /></b> לפחות</> : null}, התמהיל חוסך <b><Nis v={result.unlock.saving} /></b> בסך התשלומים, לפי התחזית.
      </p>
      <Btn className="lgr-btn lgr-btn-sm" onClick={() => set("budget", result.unlock!.budget)}>
        חישוב בהחזר של <Nis v={result.unlock.budget} />
      </Btn>
      {result.unlock.income ? (
        <Btn className="lgr-btn lgr-btn-sm" onClick={() => set("income", result.unlock!.income!)}>
          חישוב בהכנסה של <Nis v={result.unlock.income} />
        </Btn>
      ) : null}
    </div>
  ) : null;
  // משכנתא הפוכה (AutoMixResult.reverse): for a client of 58 and over whom no goal relieves.
  const rv = result?.reverse ?? null;
  const reverseLine = rv ? (
    <div className="mx-unlock">
      <p>
        {rv.age < 60 ? <>בעוד {60 - rv.age === 1 ? "שנה" : "שנתיים"}, מגיל 60, </> : null}
        <b>משכנתא הפוכה</b> {rv.age < 60 ? "תאפשר" : "מאפשרת"} לפרוע את החובות בהלוואה על הבית שאין בה החזר חודשי: הריבית נצברת ונפרעת במכירת הנכס.{" "}
        בטבלת גופי המימון:{" "}
        {rv.lenders.map((l, i) => (
          <span key={l.lender}>
            {i ? ", " : ""}
            {l.lender} ({l.kind}{l.ltv ? `, עד ${l.ltv}% משווי הנכס` : ""}, מגיל {l.minAge}, ריבית מינימום {l.floor}%)
          </span>
        ))}
        .{" "}
        {rv.share !== null ? (
          <>
            החובות היום, <b><Nis v={rv.owed} /></b>, הם {Math.round(rv.share * 100)}% משווי הנכס{rv.fits === true ? ", בתוך המסגרת הגבוהה בטבלה" : rv.fits === false ? ", מעל המסגרת הגבוהה בטבלה, וחלק מהם יישאר" : ""}.{" "}
          </>
        ) : null}
        השיעור שמלווה נותן עולה עם הגיל, ואת הסכום בודקים בכלי משכנתא הפוכה.
      </p>
    </div>
  ) : null;
  const unadvised = useMemo(() => {
    if (!result?.ok || result.provisional || result.recommended || usable.length === 0) return null;
    const dearer = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) > 0;
    if (usable.every(dearer)) return "dearer";
    return usable.some((p) => !dearer(p) && p.pace && !p.pace.sound) ? "pace" : "payment";
  }, [result, usable]);
  /** Goals that reached the same mix as the line shown — named on that line. */
  const twins = (p: Proposal) => (result?.proposals ?? []).filter((q) => q.sameAs === p.goal).map((q) => q.label);

  // Every goal refused for the same reason (insolvency, nothing to refinance):
  // one sentence says it better than six identical lines.
  const blocked = useMemo(() => {
    if (!result?.ok || usable.length > 0 || !offered.length) return null;
    const notes = Array.from(new Set(offered.map((p) => p.note).filter(Boolean)));
    return notes.length === 1 ? (notes[0] as string) : null;
  }, [result, usable, offered]);

  // What stands in the way, and what the advisor chose to build past.
  const blocks = result?.blocks ?? [];
  const openBlocks = blocks.filter((b) => !b.overridden);
  const lifted = blocks.filter((b) => b.overridden);
  /** Some standing block is the lender's own law: no override lifts that one. */
  const canLift = openBlocks.some((b) => !b.law);
  /**
   * Nothing can be offered as things stand: the sheet shows why, and the way
   * past it. Only a real obstacle stops the sheet: a block in the document, or
   * every goal refused. "Nothing improves it" is not one: a mortgage already at
   * or under the market has nothing to build past, and offering "בנייה בכל זאת"
   * there led to "no lender may write such a mix" for a client in good standing.
   */
  const refused = offered.length > 0 && offered.every((p) => p.status === "unavailable");
  const stopped = !failed && !!result?.ok && usable.length === 0 && (openBlocks.length > 0 || (!!blocked && refused));
  /** What the engine found to say first (Finding.lead): why nothing lowers the payment, a report too old to stand on. */
  const leads = (result?.findings ?? []).filter((f) => f.lead);
  /** No goal improves it and nothing moves: every debt with the engine's reason for leaving it. */
  const keptAll = useMemo(() => {
    if (usable.length > 0) return [];
    const p = offered.find((q) => q.status === "no-gain" && q.moves.length > 0 && q.moves.every((m) => m.action === "keep"));
    return linesOf(p ?? null, true);
  }, [usable, offered]);

  // DEBT DUE NOW. Today's החזר חודשי does not carry it, so a plain "versus
  // today" would show every honest mix as a rise. The engine measures each goal
  // against today's mix PLUS the cheapest loan that clears the due debt; the
  // sheet shows that reference as its own line and takes its differences from
  // it. The reference's cost is read back from a proposal (same balance, so the
  // difference in total paid IS the difference in interest and indexation).
  //
  // ריבית והצמדה is read on the board's forecast whenever the board runs on
  // one: the same BoI path the comparison card, the charts and the engine's own
  // choice of mix price on. The typed read-out (rates as entered, CPI at the
  // board's one %) freezes today's variable rates for 30 years, so on a
  // mortgage with prime or מ"צ in it the two disagree by six figures (לוי,
  // 02/12/2026: חיסכון מקסימלי saved ₪111,479 here and ₪223,590 on the card
  // once applied). One board, one figure under one name.
  const due = result?.dueNow ?? null;
  /** What the engine's comparisons are read from: today's loans, or (money asked for, debt due) the yardstick it names. */
  const yard = due?.cashUnwritten ? (due.yardstick === "deal" ? "העסקה בהחזר הנמוך" : due.yardstick === "costly" ? "קו ההשוואה" : "ההערכה") : due ? "קו ההשוואה" : null;
  const yardHead = due?.cashUnwritten ? (due.yardstick === "deal" ? "בעסקה בהחזר הנמוך" : due.yardstick === "costly" ? "בקו ההשוואה" : "לפי ההערכה") : due ? "בקו ההשוואה" : "היום";
  /** What a line pays above that yardstick over its life, in the forecast. */
  const extraOf = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0);
  /** The only thing "due" is the client's own request for more money (סכום גיוס נוסף), not a debt called in. */
  const cashOnly = !!due && due.items.length > 0 && due.items.every((x) => x.kind === "cash") && due.cures.length === 0;
  /** The part of the due total that is the client's request for more money (shown apart from debt called in). */
  const cashAsk = due ? due.items.filter((x) => x.kind === "cash").reduce((t, x) => t + x.balance, 0) : 0;
  const onForecast = (m: MixMetrics) => (forecastOn && m.outlook ? m.outlook : null);
  const costOf = (m: MixMetrics) => onForecast(m)?.totalCost ?? m.totalCost;
  const paidOf = (m: MixMetrics) => onForecast(m)?.totalPaid ?? m.totalPaid;
  // (No lender writes the request: the engine's yardstick is no offer, so the lines are read against today.)
  const refPaid = due && !due.cashUnwritten ? (forecastOn && due.reference.outlookPaid != null ? due.reference.outlookPaid : due.reference.totalPaid) : 0;
  const reference = useMemo(() => {
    if (!due || due.cashUnwritten) return null;
    const p = usable[0];
    return {
      monthly: due.reference.monthly,
      months: due.reference.months,
      totalPaid: refPaid,
      totalCost: p ? costOf(p.metrics) - (paidOf(p.metrics) - refPaid) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, usable, forecastOn, refPaid]);
  /** A goal's differences: against the reference when debt is due now, else against today. */
  const versus = (p: Proposal) =>
    // (גיוס הסכום IS the reference: against it every figure reads "no change". It is read against today: what the
    // money costs.)
    reference && p.goal !== "cashOut"
      ? { monthly: p.metrics.monthly - reference.monthly, months: p.metrics.months - reference.months, cost: paidOf(p.metrics) - reference.totalPaid }
      : { monthly: p.delta.monthly, months: p.delta.months, cost: result?.today ? costOf(p.metrics) - costOf(result.today) : p.delta.totalCost };

  /**
   * גבולות תמהיל. Under each מחזור line, the same goal built inside the bounds (and each goal folded into that
   * line, a line of its own unless the bounds fold it too): its figures, and against the line above, what the bounds
   * cost or give. Against today only where the line above has no mix to compare with.
   */
  /**
   * The bounded lines under one מחזור goal: the goal and each goal folded into it, a line of its own unless the
   * bounds fold it too. Each is the goal's own answer where that already holds every bound (rawFits).
   */
  const linesFor = (p: Proposal) => {
    if (!bres) return [];
    const group = [p.goal, ...(result?.proposals ?? []).filter((q) => q.sameAs === p.goal && (q.section ?? "refi") === "refi").map((q) => q.goal)];
    const lines = group.map((g) => bres.proposals.find((q) => q.goal === g)).filter((q): q is Proposal => !!q);
    return lines
      .filter((q) => !(q.sameAs && lines.some((x) => x.goal === q.sameAs)))
      .map((q0) => {
        const fit = rawFits(q0.goal);
        const q = fit ?? q0;
        return { q0, q, fit, also: lines.filter((x) => x.sameAs === q0.goal).map((x) => x.label), can: q.status === "ok" || q.status === "no-gain", note: q.note ?? "אין תמהיל בגבולות האלה" };
      });
  };
  /**
   * One reason for every bounded line that cannot be built (r06: "₪8,563 above the budget" under two goals, r07:
   * מ"צ is not offered, under six): said once, in full, under the ruler, and those lines say only לא זמין.
   */
  const sharedNote = (() => {
    if (!bres || !boundsKey || bresBusy) return null;
    const notes = offered.filter((p) => (p.section ?? "refi") === "refi").flatMap((p) => linesFor(p).filter((l) => !l.can).map((l) => l.note));
    return notes.length >= 2 && notes.every((n) => n === notes[0]) ? notes[0] : null;
  })();

  /**
   * One bounded line beside the optimizer's own answer for the same goal, as the list's pair and the comparison
   * both read it: is there an answer without bounds to set it against, is it that very answer (the bounds do not
   * bind), and what the bounds change (against today where there is no answer without them).
   */
  const pairOf = ({ q, fit, can }: ReturnType<typeof linesFor>[number]) => {
    const raw = (result?.proposals ?? []).find((x) => x.goal === q.goal) ?? null;
    const rawOk = !!raw && raw.status !== "unavailable" && raw.rows.length > 0;
    const same =
      !!fit || (rawOk && can && Math.abs(raw!.metrics.monthly - q.metrics.monthly) < 0.5 && Math.abs(paidOf(raw!.metrics) - paidOf(q.metrics)) < 0.5 && raw!.metrics.months === q.metrics.months);
    const d = rawOk ? { monthly: q.metrics.monthly - raw!.metrics.monthly, months: q.metrics.months - raw!.metrics.months, cost: costOf(q.metrics) - costOf(raw!.metrics) } : versus(q);
    return { raw, rawOk, same, d };
  };
  /** The detail pane holds ללא גבולות מול בגבולות, not a mix: no line in the list is open. */
  const comparing = compareOpen && !lendersOpen && !!boundsKey && (!!bres || bresBusy);
  const lending = lendersOpen && !!result?.ok && !!result.bankFit;
  const openLineAt = (g: GoalId, bounded: boolean) => {
    setPicked(g);
    setProduct(null);
    setPickedBounded(bounded);
    setCompareOpen(false);
    setLendersOpen(false);
    setKeptOpen(false);
    setAllOpen(false);
    setOpenLine(null);
  };

  /**
   * גבולות תמהיל. Under each מחזור line, the same goal built inside the bounds: its figures, and against the line
   * above, what the bounds cost or give. Against today only where the line above has no mix to compare with.
   */
  /** The sheet reaching out to take the chosen row (design): one plate, travelling from goal to goal. */
  const plate = (key: string) =>
    design && (
      <motion.span
        layoutId="mx-plate"
        layout="position"
        layoutDependency={key}
        className="mx-plate"
        aria-hidden
        transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.34, bounce: 0.12 }}
      />
    );
  const boundedRows = (p: Proposal) => {
    if (!bres)
      return bresBusy ? (
        <div className="mx-grid mx-goal mx-bgoal mx-bgoal-wait" aria-hidden>
          <span />
          <span className="mx-goal-name">
            <i className="mx-radio" />
            <b>בגבולות</b>
          </span>
          <span className="mx-bd-sk" />
          <span className="mx-bd-sk" />
          <span className="mx-bd-sk" />
        </div>
      ) : null;
    return linesFor(p).map((line) => {
      const { q, also, can, note } = line;
      const { rawOk, same, d } = pairOf(line);
      const on = !!boundedCurrent && boundedCurrent.goal === q.goal && !comparing;
      // "Already within the bounds" is said once, on one quiet line: the figures would only repeat the line above.
      const sub = !can || same ? null : q.status === "no-gain" ? "לא משתלם מול היום" : also.length ? `זהה גם ל${also.join(" ול")}` : null;
      return (
        <button
          key={`b-${q.goal}`}
          type="button"
          role="radio"
          aria-checked={on}
          disabled={!can}
          className="mx-grid mx-goal mx-bgoal"
          data-on={on || undefined}
          data-status={q.status}
          data-same={same || undefined}
          data-bounded
          data-busy={bresBusy || undefined}
          data-monthly={Math.round(q.metrics.monthly)}
          data-interest={Math.round(q.metrics.totalInterest)}
          title={!can || same ? undefined : rawOk ? "ההפרש מול התמהיל ללא גבולות שמעליו" : "ההפרש מול המצב היום"}
          onClick={() => openLineAt(q.goal, true)}
        >
          <span aria-hidden />
          <span className="mx-goal-name">
            <i className="mx-radio" aria-hidden />
            <b>{q.goal === p.goal ? "בגבולות" : `${q.label} בגבולות`}</b>
            {sub && <span className="mx-goal-meta">{sub}</span>}
            {can && !same && <MixBar shares={mixOf(q.rows, q.metrics)} />}
          </span>
          {!can ? (
            /* A reason of its own is new and actionable: on screen in full, never cut. One shared by every such line is under the ruler. */
            <span className="mx-none">
              <b className="mx-none-st">לא זמין</b>
              {note !== sharedNote && (
                <span className="mx-none-why">
                  <Rich text={note} />
                </span>
              )}
            </span>
          ) : same ? (
            <span className="mx-none mx-same">התמהיל ללא גבולות כבר עומד בהם</span>
          ) : (
            <>
              <span className="mx-cell">
                <Nis v={q.metrics.monthly} className="mx-fig" />
                <Delta v={d.monthly} kind="money" up={rawOk} />
              </span>
              <span className="mx-cell">
                <span className="mx-fig">{span(q.metrics.months)}</span>
                <Delta v={d.months} kind="months" up={rawOk} />
              </span>
              <span className="mx-cell">
                <Nis v={costOf(q.metrics)} className="mx-fig" />
                <Delta v={d.cost} kind="money" up={rawOk} />
              </span>
            </>
          )}
          {on && plate(`${q.goal}~b`)}
        </button>
      );
    });
  };

  // WHAT AN איחוד STILL LACKS (owner, 2026-12-18: always from the value, the age and the income the user gives): the empty
  // fields are marked, and the איחוד line names them and leads to the first. A field just filled is no longer missing,
  // whatever the answer on screen says.
  const needs = (profile.consolidate ? result?.consolidationNeeds ?? [] : []).filter((k) => !(Number(profile[k]) > 0) && !(k === "propertyValue" && Number(profile.freeProperty) > 0));
  const toNeed = () => sheet.current?.querySelector<HTMLInputElement>(`[data-field="${needs[0]}"] input`)?.focus();
  const hasLoans = master.some((l) => !l.is_guarantor && l.group === "loan" && (Number(l.amount) || 0) > 0);
  /** Products still being built: they hold their place on the strip, so the list under it does not move when they land. */
  const factsIn = (Number(profile.propertyValue) > 0 || Number(profile.freeProperty) > 0) && Number(profile.income) > 0 && Number(profile.age) > 0;
  const coming: Tab[] =
    design && result?.provisional && hasLoans && profile.consolidate && sects.includes("refi")
      ? (!factsIn ? (["consolidate"] as Tab[]) : (["consolidate", "together"] as Tab[])).filter((s) => !sects.includes(s))
      : [];
  /** The strip: every product of the file. Both together waits for the same facts as איחוד, and says so when opened. */
  const strip = TABS.filter((t) => sects.includes(t) || coming.includes(t) || (t === "together" && hasMortgage && sects.includes("consolidate")));
  const today = result?.today ?? null;

  const moves = current?.moves ?? [];
  const leaving = moves.filter((m) => m.action !== "keep");
  const staying = moves.filter((m) => m.action === "keep");
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  /** The same debts as the sheet lists them: small ones of one lender and track on one line. */
  const closing = useMemo(() => linesOf(current, false), [current]);
  const kept = useMemo(() => linesOf(current, true), [current]);
  const charged = leaving.filter((m) => m.fee > 0);
  const allEstimated = charged.length > 0 && charged.every((m) => m.feeEstimated);

  // A new tranche on today's anchor carries where that anchor came from, as a
  // row עדכון עוגנים has refreshed does: its date and family, so the tab says
  // "נכון ל־" and a press of the button finds it already current.
  const stamp = (r: ImportedLoan): ImportedLoan => {
    const t = (Object.keys(TRACK_PATH) as TrackKey[]).find((k) => TRACK_PATH[k] === Number(r.path_id));
    const a = t === "prime" || t === "mlz" || t === "mz" ? anchorMeta[t] : undefined;
    if (r.source_type !== AUTOMIX_SOURCE || !a || typeof a.anchor !== "number" || Math.abs(Number(r.anchor) - a.anchor) > 0.005) return r;
    return { ...r, anchor_asof: a.effectiveAt, anchor_source: a.familyLabel, anchor_family: a.family, anchor_verified: a.verified, anchor_stale: a.stale, anchor_cadence: a.cadence };
  };
  /**
   * ללא גבולות מול בגבולות. Every מחזור goal on one line: the optimizer's own answer, then the same goal inside
   * the bounds, the same three figures under the same heads, and under the bounded ones what the bounds change
   * (the pill with the arrow, as in the list). Each side opens its mix. A goal the bounds unfold from another is
   * a line of its own; a bounded side that is the answer without bounds, or cannot be built, says so in words.
   */
  const compareView = () => {
    // (חיסכון בהחזר יציב is read beside the saving, never built inside bounds.)
    const refi = offered.filter((p) => (p.section ?? "refi") === "refi" && p.goal !== "steady");
    type Line = ReturnType<typeof linesFor>[number];
    const rows: { key: GoalId; line: Line | null }[] = refi.flatMap((p) =>
      bres ? linesFor(p).map((line): { key: GoalId; line: Line | null } => ({ key: line.q.goal, line })) : [{ key: p.goal, line: null }]
    );
    const nameOf = (g: GoalId) => (result?.proposals ?? []).find((x) => x.goal === g)?.label ?? g;
    return (
      <section className="mx-detail mx-cmp-pane" data-busy={bresBusy || undefined} aria-label="ללא גבולות מול בגבולות" key="compare">
        <div className="mx-col">
          <header className="mx-lead mx-cmp-lead">
            <h2 className="mx-detail-h">
              <span className="mx-lead-name">ללא גבולות מול בגבולות</span>
            </h2>
            {solvedBounds && <BoundsList value={solvedBounds} />}
            {/* Every bounded line that cannot be built shares one reason: said here, once, while this is open (the band holds it otherwise). */}
            {sharedNote && !bresBusy && (
              <p className="mx-cmp-why">
                <Rich text={sharedNote} />
              </p>
            )}
          </header>
          <div className="mx-cmp">
            <div className="mx-cmp-hd">
              <span />
              <span className="mx-cmp-grp">
                ללא גבולות
              </span>
              <span className="mx-cmp-grp" data-b>
                בגבולות
              </span>
            </div>
            <div className="mx-cmp-keys" aria-hidden>
              <span>מטרה</span>
              <span>החזר חודשי</span>
              <span>תקופה</span>
              <span>ריבית והצמדה</span>
              <span data-b>החזר חודשי</span>
              <span>תקופה</span>
              <span>ריבית והצמדה</span>
            </div>
            {rows.map(({ key, line }) => {
              const g = key;
              const raw = (result?.proposals ?? []).find((x) => x.goal === g) ?? null;
              const pair = line ? pairOf(line) : null;
              const rawOk = !!raw && raw.status !== "unavailable" && raw.rows.length > 0;
              const rawOpen = !!raw && raw.status === "ok";
              const q = line?.q ?? null;
              const wait = !line || bresBusy;
              return (
                <div className="mx-cmp-row" key={key} data-goal={g}>
                  <span className="mx-cmp-name">
                    <b>{nameOf(g)}</b>
                    {result?.recommended === g && rawOpen && <em>מומלץ</em>}
                  </span>
                  <button
                    type="button"
                    className="mx-cmp-side"
                    aria-disabled={!rawOpen || undefined}
                    aria-label={`${nameOf(g)} ללא גבולות`}
                    title={rawOpen ? "פתיחת התמהיל ללא גבולות" : raw?.status === "no-gain" ? "לא משתלם מול היום" : undefined}
                    onClick={() => rawOpen && openLineAt(g, false)}
                  >
                    {rawOk ? (
                      <>
                        <Nis v={raw!.metrics.monthly} className="mx-cmp-fig" />
                        <span className="mx-cmp-fig">{span(raw!.metrics.months)}</span>
                        <Nis v={costOf(raw!.metrics)} className="mx-cmp-fig" />
                        <span className="mx-cmp-foot">
                          <MixBar shares={mixOf(raw!.rows, raw!.metrics)} />
                          {raw!.status === "no-gain" && <span className="mx-cmp-st">לא משתלם מול היום</span>}
                        </span>
                      </>
                    ) : (
                      <span className="mx-cmp-none">
                        <b>לא זמין</b>
                      </span>
                    )}
                  </button>
                  {wait ? (
                    <span className="mx-cmp-side" data-b aria-busy>
                      <span className="mx-bd-sk" />
                      <span className="mx-bd-sk" />
                      <span className="mx-bd-sk" />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="mx-cmp-side"
                      data-b
                      aria-disabled={!line.can || undefined}
                      aria-label={`${nameOf(g)} בגבולות`}
                      data-monthly={line.can ? Math.round(q!.metrics.monthly) : undefined}
                      data-interest={line.can ? Math.round(q!.metrics.totalInterest) : undefined}
                      data-same={pair!.same || undefined}
                      title={line.can ? "פתיחת התמהיל בגבולות" : undefined}
                      onClick={() => line.can && openLineAt(g, true)}
                    >
                      {!line.can ? (
                        <span className="mx-cmp-none">
                          <b>לא זמין</b>
                          {line.note !== sharedNote && (
                            <span>
                              <Rich text={line.note} />
                            </span>
                          )}
                        </span>
                      ) : pair!.same ? (
                        <span className="mx-cmp-none mx-cmp-same">התמהיל ללא גבולות כבר עומד בהם</span>
                      ) : (
                        <>
                          <span className="mx-cell">
                            <Nis v={q!.metrics.monthly} className="mx-cmp-fig" />
                            <Delta v={pair!.d.monthly} kind="money" up={pair!.rawOk && "side"} />
                          </span>
                          <span className="mx-cell">
                            <span className="mx-cmp-fig">{span(q!.metrics.months)}</span>
                            <Delta v={pair!.d.months} kind="months" up={pair!.rawOk && "side"} />
                          </span>
                          <span className="mx-cell">
                            <Nis v={costOf(q!.metrics)} className="mx-cmp-fig" />
                            <Delta v={pair!.d.cost} kind="money" up={pair!.rawOk && "side"} />
                          </span>
                          <span className="mx-cmp-foot">
                            <MixBar shares={mixOf(q!.rows, q!.metrics)} />
                            {q!.status === "no-gain" && <span className="mx-cmp-st">לא משתלם מול היום</span>}
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  };
  /** The bounded lines a comparison can file at once: built, and not the answer without bounds again. */
  const boundedToFile: Proposal[] =
    comparing && bres && !bresBusy
      ? offered
          .filter((p) => (p.section ?? "refi") === "refi")
          .flatMap((p) => linesFor(p))
          .filter((l) => l.can && l.q.status === "ok" && !pairOf(l).same)
          .map((l) => ({ ...l.q, label: `${l.q.label} בגבולות` }))
      : [];

  const creating = useRef(false);
  const create = (ps: Proposal[]) => {
    if (onArrival.current || creating.current) return;
    const made = ps.map((p) => ({ rows: p.rows.map(stamp), name: p.label, target: p.target }));
    if (!design) return onApply(made);
    // the board behind is already the new mix's when the window starts to close: it closes into that tab, by its name
    creating.current = true;
    flushSync(() => onApply(made));
    // once that board has been drawn, so that nothing holds up the closing
    requestAnimationFrame(() => requestAnimationFrame(() => leave(onClose, "tab")));
  };

  // איחוד הלוואות opens or closes a whole product in the list, so it sits on the
  // list's own toolbar, beside גבולות תמהיל, not at the far end of the fields.
  const consolidateSwitch = hasLoans ? (
    <button
      type="button"
      className="mx-switch"
      role="switch"
      aria-checked={profile.consolidate}
      onClick={() => set("consolidate", !profile.consolidate)}
      title="איחוד ההלוואות הצרכניות בהלוואה בביטחון הנכס, בבנק או אצל מלווה חוץ בנקאי. מחזור המשכנתא לא נוגע בהן בכל מקרה."
    >
      <span aria-hidden>
        <i />
      </span>
      איחוד הלוואות
    </button>
  ) : null;

  /** The open mix's three figures against today (or the due-now reference), for the detail's lead. */
  const leadVs = current ? versus(current) : null;
  /**
   * The money asked for comes only inside a deal that repays the mortgage: against today every mix is longer and dearer
   * by that money, which is no price of the mix. The payment's difference is shown, and not as a loss.
   */
  const unlike = !!design && !!due?.cashUnwritten;

  /** How the new money is priced: bank, discount, lender. */
  const pricing = !stopped && (
    <div className="mx-pricing" role="group" aria-label="תמחור הכסף החדש">
      <label className="mx-field">
        <span>בנק</span>
        <Select
          variant="input"
          className="mx-sel"
          ariaLabel="הבנק שלפיו מתומחר הכסף החדש"
          value={profile.bank}
          options={ownBank ? [{ value: "system", label: ownBank }] : BANKS.map((b) => ({ value: b.id, label: b.label }))}
          onChange={(v) => set("bank", v as BankId)}
          style={{ width: 136 }}
          minWidth={170}
        />
      </label>
      <label className="mx-field" title="הנחה שהבנק נותן על הריבית בכל מסלולי הכסף החדש, בנקודות האחוז. התמהילים נבנים מחדש לפיה.">
        <span>הנחה בריבית</span>
        <Select
          variant="input"
          className="mx-sel"
          ariaLabel="הנחה בריבית על הכסף החדש"
          value={String(profile.negotiated || 0)}
          options={DISCOUNTS.map((d) => ({ value: String(d), label: d ? `${d.toFixed(2)}%` : "ללא" }))}
          onChange={(v) => set("negotiated", Number(v))}
          style={{ width: 84 }}
          minWidth={110}
        />
      </label>
      <label className="mx-field" title={result?.pricing.tierWhy}>
        <span>מי מלווה</span>
        <Select
          variant="input"
          className="mx-sel"
          ariaLabel="סוג המלווה שלפיו מתומחר הכסף החדש"
          value={profile.tier}
          options={TIER_OPTIONS.map((o) =>
            o.value === "auto" && result?.ok ? { ...o, label: `לפי הדוח: ${TIER_LABEL[result.pricing.tier]}` } : o
          )}
          onChange={(v) => set("tier", v as ClientProfile["tier"])}
          style={{ width: 214 }}
          minWidth={210}
        />
      </label>
    </div>
  );

  // A goal that gives nothing today is no choice. Beside real ones they are one row that opens to the reasons
  // (design); with bounds on each keeps its place, since its bounded line may well be a mix.
  const elsewhere = !!design && !!sect && usable.length > 0 && !shown.some((p) => p.status === "ok");
  const folded =
    design && !boundsKey && (elsewhere || shown.some((p) => p.status === "ok")) ? shown.filter((p) => p.status !== "ok" && !(p.goal === "consolidate" && needs.length > 0)) : [];
  /** Every goal on the list lends outside the banks: said once by the open mix, not on each line. */
  const allNonbank = (() => {
    const ok = shown.filter((p) => p.status === "ok");
    return ok.length > 0 && ok.every((p) => p.structure && p.structure !== "bank" && p.twoLenders === ok[0].twoLenders);
  })();
  /** Why both together has no line of its own to give a reason: what the two products alone came to. */
  const whyNoBoth = () => {
    const [refi, loans] = (["refi", "consolidate"] as Tab[]).map((t) => usable.some((p) => p.section !== "cash" && tabIn(p) === t));
    if (refi && loans) return "לא נמצא שילוב של מחזור ואיחוד שטוב יותר מאחד מהם לבדו.";
    if (refi) return "איחוד ההלוואות לא מביא שיפור כאן, ולא נמצאה עסקה אחת לשניהם שטובה יותר מהמחזור לבדו.";
    if (loans) return "מחזור המשכנתא לא מביא שיפור כאן, ולא נמצאה עסקה אחת לשניהם שטובה יותר מהאיחוד לבדו.";
    return "לא נמצאה עסקה שמשלבת מחזור ואיחוד ומביאה שיפור.";
  };
  /** Why a product has no line: the engine's reasons, each once, the most common first. */
  // (Not while lines are still on their way: a product with none yet is not one with none.)
  const whyNone = elsewhere && !result?.provisional
    ? shown.length === 0 && sect === "together"
      ? [whyNoBoth()]
      : Array.from(new Set(shown.filter((p) => p.section !== "cash").map((p) => p.note).filter((t): t is string => !!t))).slice(0, 2)
    : [];
  const nameIn = (p: Proposal) => (strip.length > 1 ? goalName(p.label) : p.label);

  /** What the open mix closes, and what it leaves. */
  const closingTable = leaving.length > 0 && (
                        <table className="mx-table">
                          <thead>
                            <tr>
                              <th>נסגר במחזור</th>
                              <th>יתרה</th>
                              <th>ריבית</th>
                              <th>נותרו</th>
                              <th>עמלת פירעון{allEstimated ? " (הערכה)" : ""}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(allOpen ? closing : closing.slice(0, CLOSED_SHOWN)).map((l) => {
                              const m = l.members[0];
                              const many = l.members.length > 1;
                              const open = many && openLine === l.key;
                              const estimated = l.members.some((x) => x.fee > 0 && x.feeEstimated);
                              return (
                                <Fragment key={l.key}>
                                  <tr title={l.why}>
                                    <td>
                                      <span className="mx-fam" data-f={m.group} />
                                      {many ? (
                                        <button type="button" className="mx-fold" aria-expanded={open} onClick={() => setOpenLine(open ? null : l.key)}>
                                          {l.label}
                                          <span className="mx-fold-n">{l.members.length} מסלולים</span>
                                          <CaretDown size={11} weight="bold" />
                                        </button>
                                      ) : (
                                        l.label
                                      )}
                                      {l.members.some((x) => x.id === "cash-out") ? (
                                        <span className="mx-tag">גיוס נוסף</span>
                                      ) : (
                                        l.members.some((x) => x.due) && <span className="mx-tag" data-tone="neg">לפירעון מיידי</span>
                                      )}
                                    </td>
                                    <td>
                                      <Nis v={l.balance} />
                                    </td>
                                    <td className="mx-n">
                                      <Rates of={l.members} />
                                    </td>
                                    <td className="mx-n">{left(l.members)}</td>
                                    <td>{l.fee > 0 ? <Nis v={l.fee} /> : "—"}{l.fee > 0 && estimated && !allEstimated ? <sup>הערכה</sup> : null}</td>
                                  </tr>
                                  {open &&
                                    l.members.map((x) => (
                                      <tr key={x.id} className="mx-sub" title={x.why}>
                                        <td>{x.label}</td>
                                        <td>
                                          <Nis v={x.balance} />
                                        </td>
                                        <td className="mx-n">{x.rate > 0 ? pct(x.rate) : "—"}</td>
                                        <td className="mx-n">{span(x.months)}</td>
                                        <td>{x.fee > 0 ? <Nis v={x.fee} /> : "—"}</td>
                                      </tr>
                                    ))}
                                </Fragment>
                              );
                            })}
                          </tbody>
                          {closing.length > CLOSED_SHOWN && (
                            <tfoot>
                              <tr>
                                <td>
                                  <button type="button" className="mx-more" onClick={() => setAllOpen((v) => !v)}>
                                    {allOpen ? "הצגת פחות" : `עוד ${closing.length - CLOSED_SHOWN}`}
                                  </button>
                                </td>
                                <td>
                                  <Nis v={sum(leaving.map((m) => m.balance))} />
                                </td>
                                <td />
                                <td />
                                <td>{sum(leaving.map((m) => m.fee)) > 0 ? <Nis v={sum(leaving.map((m) => m.fee))} /> : null}</td>
                              </tr>
                            </tfoot>
                          )}
                        </table>
                      );
  const keptList = staying.length > 0 && (
                        <div className="mx-kept">
                          <button type="button" className="mx-kept-h" aria-expanded={keptOpen} onClick={() => setKeptOpen((v) => !v)}>
                            <CaretDown size={12} weight="bold" />
                            <b>{staying.length === 1 ? "מסלול אחד נשאר כמו שהוא" : `${staying.length} מסלולים נשארים כמו שהם`}</b>
                            <Nis v={sum(staying.map((m) => m.balance))} />
                          </button>
                          {keptOpen && (
                            <ul>
                              {kept.map((l) => {
                                const cure = sum(l.members.map((x) => x.cure ?? 0));
                                return (
                                  <li key={l.key}>
                                    <span>
                                      <span className="mx-fam" data-f={l.members[0].group} />
                                      {l.label}
                                      {l.members.length > 1 && <span className="mx-fold-n">{l.members.length} מסלולים</span>}
                                    </span>
                                    <span className="mx-n">
                                      <Rates of={l.members} none="" />
                                    </span>
                                    <Nis v={l.balance} />
                                    <p>
                                      {cure > 0 ? (
                                        <>
                                          פיגור של <Nis v={cure} /> מוסדר מהכסף החדש.{" "}
                                        </>
                                      ) : null}
                                      <Rich text={l.why} />
                                    </p>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      );

  /** What a higher payment would give, and what the report shows: under the list, in both looks. */
  const ladder = current && (headroomBusy || (headroom && headroom.rungs.length > 0)) && (
                <section className="mx-ladder" aria-label="החזר חודשי גבוה יותר" aria-busy={headroomBusy || undefined}>
                  <h3 title="כל שקל נוסף בהחזר מקצר את ההלוואה וחוסך ריבית. מה כל מסגרת נותנת, לפי תחזית בנק ישראל.">החזר חודשי גבוה יותר</h3>
                  {headroom && headroom.rungs.length > 0 ? (
                    <>
                      <table className="mx-table mx-ladder-t">
                        <thead>
                          <tr>
                            <th>מסגרת חודשית</th>
                            <th>חיסכון מקסימלי</th>
                            <th>קיצור שנים</th>
                            <th aria-label="פעולה" />
                          </tr>
                        </thead>
                        <tbody>
                          {[{ budget: headroom.base, extra: 0, ...headroom.at }, ...headroom.rungs].map((r, i, rows) => (
                            <tr key={r.budget} data-base={r.extra === 0 || undefined}>
                              <td>
                                <Nis v={r.budget} />
                                <span className="mx-ladder-extra">{r.extra === 0 ? (profile.budget ? "שהוקלדה" : "כמו היום") : <Nis v={r.extra} signed />}</span>
                              </td>
                              {/* An empty cell under a filled one is "no better than above" (—), not "none". */}
                              <td>{r.savings ? <>חוסך <Nis v={r.savings.saving} /></> : <span className="mx-ladder-none">{rows.slice(0, i).some((x) => x.savings) ? "—" : "אין"}</span>}</td>
                              <td>
                                {r.years ? (
                                  <>
                                    {span(r.years.months)} פחות
                                    {/* קיצור שנים may take up to 10% over today's payment: the row says what it pays. */}
                                    {r.years.monthly > r.budget + 0.5 && (
                                      <span className="mx-ladder-extra">
                                        בהחזר <Nis v={r.years.monthly} />
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span className="mx-ladder-none">{rows.slice(0, i).some((x) => x.years) ? "—" : "אין"}</span>
                                )}
                              </td>
                              <td>
                                {r.extra > 0 && (
                                  <Btn className="lgr-btn lgr-btn-sm" onClick={() => set("budget", r.budget)}>
                                    חישוב
                                  </Btn>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {headroom.ptiCap !== null && headroom.ptiCap < Math.ceil((headroom.base * 1.2) / 100) * 100 && (
                        <p className="mx-quiet">
                          לפי ההכנסה נטו, ההחזר מוגבל ל-<Nis v={headroom.ptiCap} />, מחצית ממנה (הוראה 329).
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="mx-quiet">בודקים מה החזר גבוה יותר היה נותן…</p>
                  )}
                </section>
              );
  /** (Design: what must be said first stands alone, the rest one press away.) */
  const findingsShown = design && leads.length ? leads.length : FINDINGS_SHOWN;
  const findings = (result?.findings ?? []).length > 0 && (
                <section className="mx-findings" aria-label="מה הדוח מראה">
                  <h3>מה הדוח מראה</h3>
                  <ul>
                    {(findOpen ? (result?.findings ?? []) : (result?.findings ?? []).slice(0, findingsShown)).map((f) => (
                      <li key={f.id} data-sev={f.severity}>
                        <span className="mx-sev">{f.lead ? "חשוב" : SEV_LABEL[f.severity]}</span>
                        <span className="mx-finding">
                          <b>
                            <Rich text={f.title} />
                          </b>
                          <span>
                            <Rich text={f.detail} />
                          </span>
                        </span>
                        {f.annualCost ? (
                          <span className="mx-finding-cost">
                            <Nis v={f.annualCost} /> בשנה
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  {(result?.findings ?? []).length > findingsShown && (
                    <button type="button" className="mx-more" onClick={() => setFindOpen((v) => !v)}>
                      {findOpen ? "הצגת פחות" : `עוד ${(result?.findings ?? []).length - findingsShown} ממצאים`}
                    </button>
                  )}
                </section>
              );

  const boundsShown = boundsOpen || Object.keys(bounds).length > 0;
  /** The terms the new money is priced on, as the head's key says them. */
  const termsLine = [ownBank ?? BANKS.find((b) => b.id === profile.bank)?.label, profile.negotiated ? `הנחה ${profile.negotiated.toFixed(2)}%` : null].filter(Boolean).join(", ");
  const rates = result?.ok ? (
    <div className="mx-rates-in">
      <h4>ריביות לכסף חדש, נכון ל{asOfLabel(result.pricing.asOf)}</h4>
      <table className="mx-table">
        <thead>
          <tr>
            <th>מסלול</th>
            <th>10 שנים</th>
            <th>20 שנים</th>
            <th>30 שנים</th>
          </tr>
        </thead>
        <tbody>
          {result.pricing.rows.map((r) => (
            <tr key={r.track}>
              <td>
                <TrackName track={r.track} />
              </td>
              <td className="mx-n">{pct(r.rate10)}</td>
              <td className="mx-n">{pct(r.rate20)}</td>
              <td className="mx-n">{pct(r.rate30)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.pricing.tierWhy && (
        <p>
          <Rich text={result.pricing.tierWhy} />
        </p>
      )}
      {result.pricing.notes.length > 0 && (
        <Disclosure id="terms" inline title="מאיפה הריביות" open={!!more.terms} onToggle={() => flip("terms")}>
          {result.pricing.notes.map((n, i) => (
            <p key={i}>
              <Rich text={n} />
            </p>
          ))}
        </Disclosure>
      )}
    </div>
  ) : null;

  /** A table figure (design): washed once when it is not the one that stood there before. */
  const tick = (k: string | number, figure: React.ReactNode) =>
    design ? (
      <span className="mx-tick" key={k}>
        {figure}
      </span>
    ) : (
      figure
    );

  const body = (
    <div
      ref={scrim}
      className="mx-scrim lgr-vars"
      dir="rtl"
      style={from ? ({ "--mx-from": from } as React.CSSProperties) : undefined}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
      onAnimationEnd={(e) => e.target === e.currentTarget && e.animationName === "mx-close" && arrived()}
    >
      <motion.section
        ref={sheet}
        className="mx-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="תמהיל אופטימלי"
        tabIndex={-1}
        data-empty={((failed && !busy) || stopped) || undefined}
        data-ms={result ? Math.round(result.ms) : undefined}
        data-design={design}
        initial={reduce || design ? false : { opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      >
        {/* THE CHROME: who, and what the document cannot say, on one quiet
            off-white surface. The client's facts are the row the advisor fills;
            how the new money is priced (bank, discount, lender) is set-and-leave,
            so it rides the title line. */}
        <header className="mx-head">
          <h2>תמהיל אופטימלי</h2>
          {clientName && <span className="mx-who">{clientName}</span>}
          {!design ? (
            pricing
          ) : stopped ? null : (
            <div className="mx-tools">
              <Pop label="תנאי הריבית" value={termsLine}>
                {pricing}
                {result?.ok && rates}
              </Pop>
              <button type="button" className="mx-tool" aria-pressed={boundsShown} disabled={!result?.ok} onClick={() => (boundsShown ? (setBounds({}), setBoundsOpen(false)) : (setProduct("refi"), setBoundsOpen(true)))}>
                גבולות תמהיל
              </button>
              {/* always in its place, so the other keys do not move when the answer lands */}
              <button type="button" className="mx-tool" aria-pressed={lending} disabled={!result?.bankFit} onClick={() => (setCompareOpen(false), setLendersOpen((v) => !v))}>
                גופי מימון
              </button>
            </div>
          )}
          <button type="button" className="mx-x" onClick={close} aria-label="סגירה">
            <X size={16} weight="bold" />
          </button>
        </header>

        <div className="mx-body">
          {/* WHAT THE DOCUMENT CANNOT SAY. Everything here is optional; a field
              left empty is a rule not checked, never a number invented. */}
          {/* (With nothing to offer they stay: the missing fact is often one of them, and it is corrected here.) */}
          {design ? (
            <Facts
              profile={profile}
              today={today?.monthly ?? null}
              hasLoans={hasLoans}
              onSet={(k, v) => set(k, v)}
              onConsolidate={() => set("consolidate", !profile.consolidate)}
            />
          ) : (
          <section className="mx-profile" aria-label="נתוני הלקוח">
            <NumField
              label="החזר חודשי רצוי"
              unit="₪"
              width={108}
              value={profile.budget}
              placeholder={today ? Math.round(today.monthly).toLocaleString("en-US") : ""}
              onChange={(v) => set("budget", v)}
            />
            <NumField label="הכנסה נטו" field="income" need={needs.includes("income")} unit="₪" width={100} value={profile.income} onChange={(v) => set("income", v)} />
            <NumField label="שווי הנכס" field="propertyValue" need={needs.includes("propertyValue")} unit="₪" width={120} value={profile.propertyValue} onChange={(v) => set("propertyValue", v)} />
            <NumField label="סכום גיוס נוסף" unit="₪" width={112} value={profile.cashOut ?? null} onChange={(v) => set("cashOut", v)} />
            {hasLoans && (
              <NumField label="נכס נוסף ללא משכנתא" unit="₪" width={120} value={profile.freeProperty ?? null} onChange={(v) => set("freeProperty", v)} />
            )}
            <NumField label="גיל הלווה הצעיר" field="age" need={needs.includes("age")} width={52} max={99} value={profile.age} onChange={(v) => set("age", v)} />
            {/* With no comparison on screen, the switch has no toolbar to sit in: it stays with the facts. */}
            {failed && !busy && consolidateSwitch}
          </section>
          )}

          {failed && !busy ? (
            <p className="mx-empty" role="status">
              <Warning size={18} weight="fill" />
              <span>
                <Rich text={failed} />
              </span>
            </p>
          ) : stopped && result ? (
            /* NOTHING CAN BE OFFERED AS THINGS STAND. The sheet says what is in
               the way, in the document's own facts, and then offers the one
               thing an advisor can still do: build the best case past it. */
            <section className="mx-stop" role="status" aria-label="מה עומד בדרך">
              {design ? <h2>{openBlocks.length + leads.length === 1 ? "דבר אחד עומד בדרך" : "מה עומד בדרך"}</h2> : <h3>מה עומד בדרך</h3>}
              {openBlocks.length + leads.length > 0 ? (
                <ul className="mx-blocks">
                  {/* The engine's own answer first: the fact that is missing, and what the payment would be with it. */}
                  {leads.map((f) => (
                    <li key={f.id}>
                      <Warning size={16} weight="fill" />
                      <span>
                        <b>{f.title}</b>
                        <span>
                          <Rich text={f.detail} />
                        </span>
                      </span>
                    </li>
                  ))}
                  {openBlocks.map((b) => (
                    <li key={b.id}>
                      <Warning size={16} weight="fill" />
                      <span>
                        <b>{b.title}</b>
                        <span>
                          <Rich text={b.detail} />
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mx-stop-note">
                  <Rich text={blocked ?? ""} />
                </p>
              )}
              {profile.override ? (
                <div className="mx-stop-act">
                  <p>גם אחרי העקיפה אין תמהיל שמלווה כזה רשאי לתת. אפשר לנסות סוג מלווה אחר.</p>
                  <label className="mx-field">
                    <span>מי מלווה</span>
                    <Select
                      variant="input"
                      ariaLabel="סוג המלווה שלפיו מתומחר הכסף החדש"
                      value={profile.tier}
                      options={TIER_OPTIONS.map((o) =>
                        o.value === "auto" && result?.ok ? { ...o, label: `לפי הדוח: ${TIER_LABEL[result.pricing.tier]}` } : o
                      )}
                      onChange={(v) => set("tier", v as ClientProfile["tier"])}
                      style={{ width: 196 }}
                      minWidth={210}
                    />
                  </label>
                  <Btn className="lgr-btn" onClick={() => set("override", false)} disabled={busy}>
                    ביטול העקיפה
                  </Btn>
                </div>
              ) : (
                <div className="mx-stop-act">
                  <p>אפשר לבנות בכל זאת את התרחיש המיטבי: התמהיל שמלווה מהסוג הנבחר עדיין נותן במצב הזה, עם התנאים להגשתו.</p>
                  <label className="mx-field">
                    <span>מי מלווה</span>
                    <Select
                      variant="input"
                      ariaLabel="סוג המלווה שלפיו מתומחר הכסף החדש"
                      value={profile.tier}
                      options={TIER_OPTIONS.map((o) =>
                        o.value === "auto" && result?.ok ? { ...o, label: `לפי הדוח: ${TIER_LABEL[result.pricing.tier]}` } : o
                      )}
                      onChange={(v) => set("tier", v as ClientProfile["tier"])}
                      style={{ width: 196 }}
                      minWidth={210}
                    />
                  </label>
                  <Btn className="lgr-btn lgr-btn-primary" onClick={() => set("override", true)} disabled={busy}>
                    {busy ? "בונה…" : "בנייה בכל זאת"}
                  </Btn>
                </div>
              )}
            </section>
          ) : !result && design ? (
            <Wait />
          ) : !result ? (
            <div className="mx-skel" role="status" aria-label="בונה תמהילים">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <span key={i} />
              ))}
            </div>
          ) : (
            <div className="mx-split">
              <motion.div className="mx-side" layoutScroll>
              {/* BUILT PAST A BLOCK. Said first and in full: every figure below
                  assumes these were overcome, and each names what that takes. */}
              {lifted.length > 0 && (
                <section className="mx-over" aria-label="נבנה למרות חסמים">
                  <header>
                    <b>תרחיש מיטבי, נבנה למרות {lifted.length === 1 ? "חסם אחד" : `${lifted.length} חסמים`} בדוח</b>
                    <button type="button" className="mx-more" onClick={() => set("override", false)}>
                      ביטול
                    </button>
                  </header>
                  <ul>
                    {lifted.map((b) => (
                      <li key={b.id}>
                        <b>{b.title}.</b> <Rich text={b.condition} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {lifted.length === 0 && canLift && (
                <section className="mx-over" data-open aria-label="חסמים בדוח">
                  <header>
                    <b>{openBlocks.filter((b) => !b.law).map((b) => b.title).join(", ")}</b>
                    <button type="button" className="mx-more" onClick={() => set("override", true)}>
                      בנייה בכל זאת
                    </button>
                  </header>
                </section>
              )}
              {/* Said only when the blocks above do not already say it. */}
              {lifted.length === 0 && result.pricing.tier !== "bank" && result.pricing.tierWhy && (
                <p className="mx-tier">
                  <b>הכסף החדש מתומחר כ{TIER_LABEL[result.pricing.tier]}.</b> {design ? <Clause text={result.pricing.tierWhy} /> : <Rich text={result.pricing.tierWhy} />}
                </p>
              )}
              {design && strip.length > 1 && sect && (
                <Products
                  value={sect}
                  items={strip.map((s) => {
                    const top = bestIn(s);
                    return {
                      id: s,
                      label: PROD_NAME[s],
                      icon: <ProdGlyph sect={s} size={16} />,
                      best: !coming.length && !!top && top.goal === result.recommended,
                      coming: coming.includes(s),
                      line: top ? (
                        <>
                          <Nis v={top.metrics.monthly} /> בחודש
                        </>
                      ) : s !== "refi" && needs.length > 0 ? (
                        "חסרים נתונים"
                      ) : coming.length ? null : (
                        "אין הצעה"
                      ),
                      none: !top,
                    };
                  })}
                  onPick={(s) => {
                    setProduct(s);
                    setPicked(null);
                    setPickedBounded(false);
                    setCompareOpen(false);
                    setLendersOpen(false);
                    setOpenLine(null);
                  }}
                />
              )}
              {!design && result.bankFit && (
                <WhoLends
                  fit={result.bankFit}
                  senior={result.senior}
                  open={lending}
                  onOpen={() => {
                    setCompareOpen(false);
                    setLendersOpen((v) => !v);
                  }}
                />
              )}

              {(!design || (boundsShown && sect === "refi")) && (
              <BoundsComposer
                value={bounds}
                onChange={setBounds}
                busy={bresBusy}
                failed={bresFailed}
                conflict={boundsConflict}
                note={sharedNote && !comparing ? <Rich text={sharedNote} /> : null}
                aside={design ? null : consolidateSwitch}
                compare={
                  bres
                    ? {
                        open: comparing,
                        onOpen: () => {
                          setLendersOpen(false);
                          setCompareOpen(true);
                        },
                      }
                    : null
                }
              />
              )}

              {/* THE COMPARISON. Today on top, one line per goal, same columns.
                  Each goal and its bounded line are one group; the open line is
                  the one filled thing in the list. */}
              <section className="mx-goals" data-busy={(busy && !(result?.provisional && shownFor === seq.current)) || undefined} aria-label="בחירת מטרה">
                <div className="mx-grid mx-grid-h" aria-hidden>
                  <span />
                  <span title="הפס שמתחת לכל מטרה: חלק כל מסלול ביתרה">מטרה והרכב</span>
                  <span>החזר חודשי</span>
                  <span>תקופה</span>
                  <span
                    title={
                      forecastOn
                        ? "כל מה שישולם מעבר לקרן: ריבית והצמדה למדד, לפי תחזית בנק ישראל, כמו בהשוואת התמהילים"
                        : "כל מה שישולם מעבר לקרן: ריבית והצמדה למדד, לפי האינפלציה שבלוח"
                    }
                  >
                    ריבית והצמדה
                  </span>
                </div>
                {today && (
                  <div className="mx-grid mx-today" data-monthly={Math.round(today.monthly)} data-interest={Math.round(today.totalInterest)}>
                    <span />
                    <span className="mx-goal-name">
                      <b>המצב היום</b>
                      {unlike && (
                        <span className="mx-goal-meta">
                          בלי <Nis v={cashAsk} /> הנוספים
                        </span>
                      )}
                      <MixBar shares={mixOf(master, today)} />
                    </span>
                    <span className="mx-cell">
                      <Nis v={today.monthly} className="mx-fig" />
                    </span>
                    <span className="mx-cell">
                      <span className="mx-fig">{span(today.months)}</span>
                    </span>
                    <span className="mx-cell">
                      <Nis v={costOf(today)} className="mx-fig" />
                    </span>
                  </div>
                )}
                {due && reference && !due.cashUnwritten && (
                  <div
                    className="mx-grid mx-today mx-ref"
                    title={
                      cashOnly
                        ? "התמהיל של היום ועוד הסכום הנוסף, בדרך הזולה ביותר שמלווה ייתן אותו. מולו נמדדת כל מטרה, וגיוס הסכום עצמו נמדד מול היום."
                        : "התמהיל של היום ועוד ההלוואה בהחזר הנמוך ביותר שמסלקת את החוב שעומד לפירעון. מולו נמדדת כל מטרה."
                    }
                  >
                    <span />
                    <span className="mx-goal-name">
                      <b>
                        {cashOnly ? (
                          <>
                            היום, ועוד גיוס של <Nis v={due.total} />
                          </>
                        ) : (
                          <>
                            היום, אחרי סילוק <Nis v={due.total - cashAsk} /> שעומדים לפירעון מיידי
                            {cashAsk > 0 && (
                              <>
                                {" "}
                                ועוד גיוס של <Nis v={cashAsk} />
                              </>
                            )}
                          </>
                        )}
                      </b>
                    </span>
                    <span className="mx-cell">
                      <Nis v={reference.monthly} className="mx-fig" />
                    </span>
                    <span className="mx-cell">
                      <span className="mx-fig">{span(reference.months)}</span>
                    </span>
                    <span className="mx-cell">{reference.totalCost !== null && <Nis v={reference.totalCost} className="mx-fig" />}</span>
                  </div>
                )}
                <div role="radiogroup" aria-label="מטרת התמהיל">
                  {(folded.length ? shown.filter((p) => !folded.includes(p)) : shown).map((p, i) => {
                    const on = current?.goal === p.goal && !boundedCurrent && !comparing && !lending;
                    const ok = p.status === "ok";
                    // a goal folded away under "לא משתלם היום" is not named as this one's twin
                    const also = design ? (result?.proposals ?? []).filter((q) => q.sameAs === p.goal && !folded.includes(q)).map((q) => goalName(q.label)) : twins(p);
                    // מחזור and איחוד are two products (Proposal.section): each opens under its own heading.
                    const sect = p.section ?? "refi";
                    // every product opens under its own head, even when the file has one
                    const head = !design && (i === 0 || (offered[i - 1].section ?? "refi") !== sect) ? SECTION_HEAD[sect] : null;
                    const note = p.note ?? (p.status === "no-gain" ? "אין שיפור ממשי מול המצב היום" : "לא זמין ללקוח הזה");
                    const missing = p.goal === "consolidate" && !ok ? needs.map((k) => NEED_LABEL[k]) : [];
                    return (
                      <Fragment key={p.goal}>
                        {head && (
                          <div className="mx-sect" data-sect={sect} role="presentation" title={head.sub}>
                            <ProdGlyph sect={sect} size={15} />
                            <b>{head.title}</b>
                          </div>
                        )}
                        {design && i === 1 && ok && bestIn(tabIn(p)) && <p className="mx-rest">אפשרויות נוספות</p>}
                        <div className="mx-ggroup" data-off={!ok || undefined} data-top={(design && ok && i === 0 && p === bestIn(tabIn(p))) || undefined}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={on}
                            /* aria-disabled, not disabled: a disabled button swallows the hover that shows its title, and the title is where the engine says why. */
                            aria-disabled={(!ok && !missing.length) || undefined}
                            data-needs={missing.length > 0 || undefined}
                            className="mx-grid mx-goal"
                            data-on={on || undefined}
                            data-status={p.status}
                            data-monthly={Math.round(p.metrics.monthly)}
                            data-interest={Math.round(p.metrics.totalInterest)}
                            title={ok ? p.tagline : note}
                            onClick={() => (ok ? openLineAt(p.goal, false) : missing.length ? toNeed() : undefined)}
                          >
                            <span className="mx-radio" aria-hidden />
                            <span className="mx-goal-name">
                              <b>
                                {design ? nameIn(p) : p.label}
                                {result.recommended === p.goal && ok && <em>מומלץ</em>}
                                {design && ok && i === 0 && result.recommended !== p.goal && p === bestIn(tabIn(p)) && shown.filter((q) => q.status === "ok").length > 1 && (
                                  <em className="mx-top" title={extraOf(p) > 1 ? `הטוב מבין התמהילים במוצר הזה. בסך התשלומים הוא עולה ₪${Math.round(extraOf(p)).toLocaleString("en-US")} יותר ${yard ? `מ${yard}` : "מהיום"}, לפי תחזית בנק ישראל` : "הטוב מבין התמהילים במוצר הזה"}>
                                    {extraOf(p) > 1 ? "הטוב מביניהם" : "הכי משתלם"}
                                  </em>
                                )}
                                {ok && (sect === "refi" || sect === "cash") && p.structure && p.structure !== "bank" && !(design && allNonbank) && (
                                  <em className="mx-nb" title={p.bankRefused ? `הבנק: ${p.bankRefused}` : p.lender?.name}>
                                    {p.twoLenders ? "בנק + חוץ בנקאי" : "חוץ בנקאי"}
                                  </em>
                                )}
                                {result.mostSaving === p.goal && ok && (
                                  <em className="mx-most" title={`החיסכון הגדול ביותר בסך התשלומים מול ${yard ?? "היום"}, לפי תחזית בנק ישראל`}>
                                    הכי חוסך
                                  </em>
                                )}
                              </b>
                              {ok && also.length > 0 && <span className="mx-goal-meta">זהה גם ל{also.join(" ול")}</span>}
                              {ok && <MixBar shares={mixOf(p.rows, p.metrics)} />}
                            </span>
                            {ok ? (
                              <>
                                <span className="mx-cell">
                                  <Nis v={p.metrics.monthly} className="mx-fig" />
                                  <Delta v={versus(p).monthly} kind="money" plain={unlike} />
                                </span>
                                <span className="mx-cell">
                                  <span className="mx-fig">{span(p.metrics.months)}</span>
                                  {!unlike && <Delta v={versus(p).months} kind="months" />}
                                </span>
                                <span className="mx-cell">
                                  <Nis v={costOf(p.metrics)} className="mx-fig" />
                                  {!unlike && <Delta v={versus(p).cost} kind="money" />}
                                </span>
                              </>
                            ) : (
                              <span className="mx-none" title={note}>
                                <b className="mx-none-st">{missing.length ? (design ? "ייבנה אחרי השלמת הנתונים" : `להשלמה: ${missing.join(", ")}`) : p.status === "no-gain" ? "לא משתלם" : "לא זמין"}</b>
                                {design && !missing.length && (
                                  <span className="mx-none-why">
                                    <Rich text={note} />
                                  </span>
                                )}
                              </span>
                            )}
                            {on && plate(p.goal)}
                          </button>
                          {boundsKey && sect === "refi" && p.goal !== "steady" && boundedRows(p)}
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
                {folded.length > 0 && (
                  <div className="mx-dead" data-open={deadOpen || undefined}>
                    <button type="button" aria-expanded={deadOpen} onClick={() => setDeadOpen((v) => !v)}>
                      <span>
                        <b>
                          {folded.every((p) => p.status === "unavailable")
                            ? folded.length === 1 ? "לא זמין" : "לא זמינים"
                            : folded.length === 1 ? "לא משתלם היום" : "לא משתלמים היום"}
                        </b>
                        {!deadOpen && <span>{folded.map(nameIn).join(", ")}</span>}
                      </span>
                      <CaretDown size={13} weight="bold" aria-hidden />
                    </button>
                    {deadOpen && (
                      <dl>
                        {folded.map((p) => (
                          <div key={p.goal}>
                            <dt>{nameIn(p)}</dt>
                            <dd>
                              <Rich text={p.note ?? (p.status === "no-gain" ? "אין שיפור ממשי מול המצב היום" : "לא זמין ללקוח הזה")} />
                            </dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                )}
                {result?.provisional && !coming.length && (
                  <p className="mx-pending" role="status">
                    <i aria-hidden />
                    עוד שורות בדרך: איחוד ההלוואות והמלווים החוץ בנקאיים
                  </p>
                )}
                {current && !headroom?.rungs.some((r) => r.savings) && unlockLine}
                {current && reverseLine}
                {unlike && usable.length > 0 && !elsewhere && (
                  <p className="mx-unadvised">
                    {due?.yardstick === "costly" ? (
                      <>
                        הלוואה נפרדת על <Nis v={cashAsk} /> יקרה ביחס לסכום, בגלל העלויות החד־פעמיות
                      </>
                    ) : (
                      <>
                        אף מלווה לא ייתן <Nis v={cashAsk} /> נוספים לבדם
                      </>
                    )}
                    {due?.yardstick === "costly"
                      ? ". התמהילים כאן כוללים את הסכום."
                      : !hasMortgage
                      ? ", ולכן הוא מגיע כאן רק יחד עם איחוד ההלוואות."
                      : usable.every((p) => !p.moves.some((m) => m.group === "mortgage" && m.action === "keep"))
                        ? " לצד המשכנתא, ולכן כל הצעה כאן פורעת גם אותה."
                        : " לצד המשכנתא, ולכן הוא מגיע כאן רק כחלק מעסקה רחבה יותר."}
                  </p>
                )}
                {unadvised && !unlike && (
                  <p className="mx-unadvised">
                    {unadvised === "dearer"
                      ? `אין כאן תמהיל מומלץ: ${usable.length === 1 ? "התמהיל שמוצע עולה" : "כל תמהיל שמוצע עולה"} יותר ${reference ? "מקו ההשוואה" : "מהיום"} בסך התשלומים, לפי תחזית בנק ישראל.`
                      : unadvised === "pace"
                      ? "אין כאן תמהיל מומלץ: החיסכון שמוצג בא מהחזר שנשאר גבוה לאורך זמן, ואותו החזר על ההלוואות של היום חוסך יותר."
                      : "אין כאן תמהיל מומלץ: ההחזר הנמוך מומלץ רק כשמסגרת ההחזר שהוקלדה נמוכה מההחזר של היום."}
                  </p>
                )}
              </section>

              {design ? (
                <div className="mx-accs mx-side-accs">
                  {ladder && (
                    <Disclosure id="ladder" title="החזר חודשי גבוה יותר" open={!!more.ladder} onToggle={() => flip("ladder")}>
                      {ladder}
                    </Disclosure>
                  )}
                  {findings && (
                    <Disclosure
                      id="findings"
                      title="מה הדוח מראה"
                      meta={<span className="mx-acc-n" data-tone="quiet">{result.findings.length}</span>}
                      open={more.findings ?? leads.length > 0}
                      onToggle={() => setMore((m) => ({ ...m, findings: !(m.findings ?? leads.length > 0) }))}
                    >
                      {findings}
                    </Disclosure>
                  )}
                </div>
              ) : (
                <>
                  {ladder}
                  {findings}
                </>
              )}
              </motion.div>

              {lending && <LendersPane key={sect} fit={result!.bankFit!} senior={result!.senior} product={sect} lien={current?.structure === "secondLien" || (sect === "consolidate" && current?.structure !== "firstLien") ? "second" : "first"} mixLender={current?.lender?.key} mixBank={current?.priceBank ? `bank:${current.priceBank}` : undefined} />}
              {comparing && compareView()}
              {current && !comparing && !lending && (
                <Detail
                  key={design ? "mix" : openKey}
                  at={openKey}
                  keep={!!design}
                  className="mx-detail"
                  data-busy={busy || (!!boundedCurrent && bresBusy) || undefined}
                  aria-label={`פירוט: ${current.label}`}
                >
                  <div className="mx-col">
                    {/* THE LEAD: what the open mix is, before any table. Its name and
                        product, its three figures against today (an unbounded line;
                        a bounded one has them in its table) and its make-up. A
                        summary, not a hero: the figures sit at the title's size. */}
                    <header className="mx-lead">
                      {/* The goal in one line rides the title's hover: the name, the tags and the figures say the rest. */}
                      <h2
                        className="mx-detail-h"
                        title={
                          current.tagline
                            ? `${current.tagline}${!boundedCurrent && twins(current).length > 0 ? ` (זהה גם ל${twins(current).join(" ול")})` : ""}`
                            : undefined
                        }
                      >
                        <span className="mx-lead-name">{current.label}</span>
                        <span className="mx-lead-tags">
                          {(!design || strip.length === 1) && <ProdTag sect={current.section ?? "refi"} />}
                          {design && result.recommended === current.goal && !boundedCurrent && <span className="mx-best">מומלץ</span>}
                          {design && allNonbank && !current.lender && current.structure && current.structure !== "bank" && (
                            <span className="mx-tag">{current.twoLenders ? "בנק ומלווה חוץ בנקאי" : "מלווה חוץ בנקאי"}</span>
                          )}
                          {current.structure === "bank" && current.refinance && current.priceBank && !current.onFreeProperty && (
                            <span className="mx-tag" data-tone="bank" title={current.section === "consolidate" ? current.structureWhy : undefined}>
                              {current.section === "consolidate" || current.section === "cash" ? "כל מטרה בבנק" : current.refinance === "internal" ? "מחזור פנימי" : "מעבר בנק"}
                              {current.priceBank !== "system" ? `, ${BANKS.find((b) => b.id === current.priceBank)?.label ?? ""}` : ""}
                            </span>
                          )}
                          {current.onFreeProperty && (
                            <span className="mx-tag" data-tone={current.structure === "bank" ? "bank" : undefined} title={current.structureWhy}>
                              {current.structure === "bank" ? "שעבוד ראשון על הנכס הנוסף, בבנק" : "שעבוד ראשון על הנכס הנוסף"}
                            </span>
                          )}
                          {current.structure && current.structure !== "bank" && !current.onFreeProperty && (
                            <span className="mx-tag" title={current.structureWhy}>
                              {current.structure === "secondLien" ? "שעבוד שני, מאחורי המשכנתא הקיימת" : hasMortgage ? "שעבוד ראשון, במקום המשכנתא הקיימת" : "שעבוד ראשון על הנכס"}
                            </span>
                          )}
                          {current.lender && current.structure !== "bank" && <span className="mx-tag">{current.lender.name}</span>}
                        </span>
                      </h2>
                      {/* A bounded line's three figures are in the table under the lead, beside the unbounded ones and the difference. */}
                      {leadVs && !boundedCurrent && (
                        <NumberFlowGroup>
                        <dl className="mx-lead-figs" title={reference && current.goal !== "cashOut" ? "השינוי מול קו ההשוואה: היום, אחרי סילוק החוב שעומד לפירעון" : "השינוי מול המצב היום"}>
                          <div>
                            <dt>החזר חודשי</dt>
                            <dd>
                              {design ? <RollNis v={current.metrics.monthly} className="mx-lead-v" /> : <Nis v={current.metrics.monthly} className="mx-lead-v" />}
                              <Delta v={leadVs.monthly} kind="money" roll={!!design} plain={unlike} />
                            </dd>
                          </div>
                          <div>
                            <dt>תקופה</dt>
                            <dd>
                              <span className="mx-lead-v mx-n">{design ? <RollSpan months={current.metrics.months} /> : span(current.metrics.months)}</span>
                              {!unlike && <Delta v={leadVs.months} kind="months" roll={!!design} />}
                            </dd>
                          </div>
                          <div>
                            <dt>ריבית והצמדה</dt>
                            <dd>
                              {design ? <RollNis v={costOf(current.metrics)} className="mx-lead-v" /> : <Nis v={costOf(current.metrics)} className="mx-lead-v" />}
                              {!unlike && <Delta v={leadVs.cost} kind="money" roll={!!design} />}
                            </dd>
                          </div>
                        </dl>
                        </NumberFlowGroup>
                      )}
                      {design && (
                        <div className="mx-lead-flow">
                          <Flow rows={owedOnly(current.rows)} today={owedMaster} id={`${current.goal}${boundedCurrent ? "~b" : ""}`} compact />
                        </div>
                      )}
                      {!design && currentMix.length > 0 && (
                        <div className="mx-lead-mix">
                          <MixBar shares={currentMix} />
                          <ul className="mx-legend" aria-hidden>
                            {currentMix.map((s) => (
                              <li key={s.track}>
                                <i style={{ background: TRACK_HEX[TRACK_PATH[s.track]] }} />
                                {TRACK_SHORT[s.track]}
                                <b className="mx-n">{share(s.share)}</b>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </header>

                    {boundedCurrent && (
                      <>
                        {boundedCurrent.status === "no-gain" && boundedCurrent.note && (
                          <p className="mx-bd-nogain">
                            <Clause text={boundedCurrent.note} />
                          </p>
                        )}
                        <BoundsVs raw={rawTwin} bounded={boundedCurrent} value={bounds} costOf={costOf} paidOf={paidOf} />
                      </>
                    )}

                    <section className="mx-sec">
                      <h3>הכסף החדש</h3>
                      {current.tranches.length > 0 ? (
                        <table className="mx-table">
                          <thead>
                            <tr>
                              <th>מסלול</th>
                              <th>סכום</th>
                              <th>תקופה</th>
                              <th>ריבית</th>
                              <th>החזר חודשי</th>
                            </tr>
                          </thead>
                          <tbody>
                            {current.tranches.map((t, i) => (
                              <tr key={`${t.track}-${t.segment}-${i}`}>
                                <td>
                                  <TrackName track={t.track} />
                                  {t.segment === "allPurpose" && <span className="mx-tag">כל מטרה</span>}
                                  {t.schedule && (
                                    <span className="mx-tag" title={t.schedule === 3 ? "ריבית בלבד כל חודש, הקרן נפרעת בסוף התקופה" : "בלי תשלום חודשי, הקרן והריבית נפרעות בסוף התקופה"}>
                                      {t.schedule === 3 ? "בלון חלקי" : "בלון מלא"}
                                    </span>
                                  )}
                                </td>
                                <td>{tick(Math.round(t.amount), <Nis v={t.amount} />)}</td>
                                <td className="mx-n">{tick(t.years, span(t.years * 12))}</td>
                                <td className="mx-n">{tick(t.rate, pct(t.rate))}</td>
                                <td>{tick(Math.round(t.monthly), <Nis v={t.monthly} />)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            {byPurpose(current.tranches).map((g) => (
                              <tr
                                key={g.label}
                                className="mx-purpose"
                                data-pp={g.fam}
                                style={{ "--pp-from": `${(g.from * 100).toFixed(3)}%`, "--pp-w": `${(g.share * 100).toFixed(3)}%` } as React.CSSProperties}
                              >
                                <td>
                                  <span className="mx-pp">
                                    <i className="mx-pp-mark" aria-hidden />
                                    {g.label}
                                  </span>
                                </td>
                                <td>
                                  <Nis v={g.amount} />
                                </td>
                                <td colSpan={2}>
                                  <span className="mx-pp-rail" aria-hidden>
                                    <i />
                                  </span>
                                </td>
                                <td>
                                  <Nis v={g.monthly} />
                                </td>
                              </tr>
                            ))}
                            <tr>
                              <td>סה״כ</td>
                              <td>
                                {tick(Math.round(sum(current.tranches.map((t) => t.amount))), <Nis v={sum(current.tranches.map((t) => t.amount))} />)}
                              </td>
                              <td />
                              <td />
                              <td>
                                {tick(Math.round(sum(current.tranches.map((t) => t.monthly))), <Nis v={sum(current.tranches.map((t) => t.monthly))} />)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      ) : (
                        <p className="mx-quiet">אין כסף חדש בתמהיל הזה.</p>
                      )}

                      {(current.costs.prepaymentFees > 0 || current.costs.setup > 0) && (
                        <dl className="mx-costs">
                          {current.costs.prepaymentFees > 0 && (
                            <div>
                              <dt>עמלות פירעון מוקדם{current.costs.feesEstimated ? " (הערכה)" : ""}</dt>
                              <dd>
                                <Nis v={current.costs.prepaymentFees} />
                              </dd>
                            </div>
                          )}
                          {current.costs.setup > 0 && (
                            <div>
                              <dt>עלויות פתיחה (טיפוסי)</dt>
                              <dd>
                                <Nis v={current.costs.setup} />
                              </dd>
                            </div>
                          )}
                          <div>
                            <dt>{current.costs.financed ? "העלויות כלולות בסכום ההלוואה החדשה" : "העלויות משולמות מהכיס, מחוץ לתמהיל"}</dt>
                            <dd>{current.costs.breakEvenMonths !== null ? `מוחזרות תוך ${span(current.costs.breakEvenMonths)}` : ""}</dd>
                          </div>
                        </dl>
                      )}
                    </section>

                    {current.lender && current.structure && current.structure !== "bank" && (
                      <LenderCard lender={current.lender} lien={current.structure} refused={current.bankRefused} onAll={result?.bankFit ? () => (setCompareOpen(false), setLendersOpen(true)) : undefined} />
                    )}

                    {!design && (
                      <section className="mx-sec">
                        <h3>מה משתנה</h3>
                        {closingTable}
                        {keptList}
                      </section>
                    )}

                    <section className="mx-sec">
                      <h3>למה התמהיל הזה</h3>
                      {/* The first two say why; the rest, one press away, behind the same counted row as the caveats. */}
                      <ul className="mx-reasons">
                        {current.reasons.slice(0, reasonsShown(current)).map((r, i) => (
                          <li key={i}>
                            <Rich text={r} />
                          </li>
                        ))}
                      </ul>
                      {current.reasons.length > reasonsShown(current) && (
                        <Disclosure
                          id="reasons"
                          inline
                          title="עוד"
                          meta={<span className="mx-acc-n" data-tone="quiet">{current.reasons.length - reasonsShown(current)}</span>}
                          open={!!more.reasons}
                          onToggle={() => flip("reasons")}
                        >
                          <ul className="mx-reasons">
                            {current.reasons.slice(reasonsShown(current)).map((r, i) => (
                              <li key={i}>
                                <Rich text={r} />
                              </li>
                            ))}
                          </ul>
                        </Disclosure>
                      )}
                    </section>

                    {/* SECONDARY: what the advisor checks before filing, each behind its
                        own heading. Every sentence is one press away; the heading says
                        how many, or whether a rule is broken, so nothing is hidden. */}
                    <div className="mx-accs">
                      {design && closingTable && (
                        <Disclosure
                          id="moves"
                          title="מה נסגר ומה נשאר"
                          meta={<span className="mx-acc-n" data-tone="quiet">{leaving.length === 1 ? "נסגר מסלול אחד" : `נסגרים ${leaving.length}`}</span>}
                          open={!!more.moves}
                          onToggle={() => flip("moves")}
                        >
                          {closingTable}
                          {keptList}
                        </Disclosure>
                      )}
                      {current.caveats.length > 0 && (
                        <Disclosure id="caveats" title="לבדוק לפני הגשה" meta={<span className="mx-acc-n">{current.caveats.length}</span>} open={!!more.caveats} onToggle={() => flip("caveats")}>
                          <ul className="mx-caveats">
                            {current.caveats.map((c, i) => (
                              <li key={i}>
                                <Rich text={c} />
                              </li>
                            ))}
                          </ul>
                        </Disclosure>
                      )}

                      {current.checks.length > 0 && (
                        <Disclosure
                          id="checks"
                          title="כללי בנק ישראל"
                          meta={
                            <span className="mx-acc-st" data-ok={current.checks.every((c) => c.ok)}>
                              {current.checks.every((c) => c.ok) ? "עומד" : "חורג"}
                            </span>
                          }
                          open={!!more.checks}
                          onToggle={() => flip("checks")}
                        >
                          <ul className="mx-checks">
                            {current.checks.map((c) => (
                              <li key={c.label} data-ok={c.ok} title={c.rule}>
                                <span>{c.label}</span>
                                <b>{c.value}</b>
                                <em>{c.ok ? "עומד" : "חורג"}</em>
                              </li>
                            ))}
                          </ul>
                        </Disclosure>
                      )}

                      {(() => {
                        // What a lower rate is worth on THIS mix: its own new money re-priced (index.ts headroomOf).
                        const c = boundedCurrent ? undefined : headroom?.cuts[current.goal];
                        if (!c || !c.tracks.length) return null;
                        const fmt = (x: number) => x.toFixed(2).replace(/0$/, "");
                        return (
                          <Disclosure id="cut" title="הנחה בריבית" open={!!more.cut} onToggle={() => flip("cut")}>
                            <p className="mx-quiet">מה שווה ללקוח הנחה של {fmt(c.step)}% במסלול אחד, בתמהיל הזה, לפי התחזית:</p>
                            <table className="mx-table mx-cut-t">
                              <thead>
                                <tr>
                                  <th>מסלול</th>
                                  <th>סכום</th>
                                  <th>החזר חודשי</th>
                                  <th>סך התשלומים</th>
                                </tr>
                              </thead>
                              <tbody>
                                {c.tracks.map((t) => (
                                  <tr key={t.track}>
                                    <td>
                                      <TrackName track={t.track} />
                                    </td>
                                    <td>
                                      <Nis v={t.amount} />
                                    </td>
                                    <td data-tone="good">
                                      <Nis v={-t.monthly} />
                                    </td>
                                    <td data-tone="good">
                                      <Nis v={-t.paid} />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                              <tfoot>
                                <tr>
                                  <td>{fmt(c.all.cut)}% בכל המסלולים</td>
                                  <td />
                                  <td>
                                    <Nis v={-c.all.monthly} />
                                  </td>
                                  <td>
                                    <Nis v={-c.all.paid} />
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                            {(profile.negotiated || 0) < c.all.cut && (
                              <Btn className="lgr-btn lgr-btn-sm mx-cut-btn" onClick={() => set("negotiated", c.all.cut)}>
                                בניית התמהילים בהנחה של {fmt(c.all.cut)}%
                              </Btn>
                            )}
                          </Disclosure>
                        );
                      })()}

                      {current.stress.length > 0 && (
                        <Disclosure id="stress" title="אם הכלכלה תשתנה" open={!!more.stress} onToggle={() => flip("stress")}>
                          <table className="mx-table mx-stress">
                            <thead>
                              <tr>
                                <th>תרחיש</th>
                                <th>החזר בשיא</th>
                                <th>{yardHead}</th>
                                <th>סך התשלומים</th>
                                <th>{yardHead}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {current.stress.map((s) => (
                                <tr key={s.id}>
                                  <td>{s.label}</td>
                                  <td data-tone={s.peakMonthly <= s.todayPeakMonthly ? "good" : "bad"}>
                                    <Nis v={s.peakMonthly} />
                                  </td>
                                  <td className="mx-was">
                                    <Nis v={s.todayPeakMonthly} />
                                  </td>
                                  <td data-tone={s.totalPaid <= s.todayTotalPaid ? "good" : "bad"}>
                                    <Nis v={s.totalPaid} />
                                  </td>
                                  <td className="mx-was">
                                    <Nis v={s.todayTotalPaid} />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </Disclosure>
                      )}
                    </div>
                  </div>
                </Detail>
              )}
              {design && !current && !comparing && !lending && (sect === "consolidate" || sect === "together") && needs.length > 0 ? (
                <section className="mx-detail mx-ask-pane" aria-label={PROD_NAME[sect]}>
                  <div>
                    <h2>{sect === "together" ? "כדי לבנות מחזור ואיחוד" : "כדי לבנות איחוד הלוואות"}</h2>
                    <p>נדרשים {needs.map((k) => (k === "age" ? "גיל הלווה הצעיר" : NEED_LABEL[k])).join(", ").replace(/, ([^,]*)$/, " ו$1")}. האיחוד נשען על הנכס, ולכן אי אפשר לחשב אותו בלי הנתונים האלה.</p>
                    <Btn className="lgr-btn" onClick={toNeed}>
                      השלמת הנתונים
                    </Btn>
                  </div>
                </section>
              ) : !current && !comparing && !lending && elsewhere && sect && firstChoice ? (
                /* Nothing in this product, and a deal in another: why, in the engine's words, and the way there. */
                <section className="mx-detail mx-ask-pane" data-busy={busy || undefined} aria-label={PROD_NAME[sect]}>
                  <div>
                    <h2>{result?.provisional ? `${PROD_NAME[sect]} עדיין בחישוב` : `אין הצעה ל${PROD_NAME[sect]}`}</h2>
                    {whyNone.map((t) => (
                      <p key={t}>
                        <Rich text={t} />
                      </p>
                    ))}
                    <Btn className="lgr-btn" onClick={() => openLineAt(firstChoice.goal, false)}>
                      אל {PROD_NAME[tabIn(firstChoice)]}, <Nis v={firstChoice.metrics.monthly} /> בחודש
                    </Btn>
                  </div>
                </section>
              ) : !current && !comparing && !(design && lending) && (
                <section className="mx-detail" data-busy={busy || undefined} aria-label="אין מחזור שמשתלם היום">
                  <div className="mx-col">
                    <header className="mx-lead">
                      <h2 className="mx-detail-h">
                        <span className="mx-lead-name">{sect === "consolidate" ? "אין איחוד שמשתלם היום" : "אין מחזור שמשתלם היום"}</span>
                      </h2>
                      {/* (The engine looked for what would open an offer: its answer stands in place of the general one.) */}
                      <p className="mx-lead-desc">
                        אף מטרה לא מביאה שיפור ממשי בתנאים האלה.{" "}
                        <Rich text={leads.find((f) => f.id === "no-offer")?.detail ?? "שינוי בנתוני הלקוח או בסוג המלווה יכול לשנות את התמונה."} />
                      </p>
                    </header>
                    {unlockLine}
                    {reverseLine}
                    {keptAll.length > 0 && (
                      <section className="mx-sec">
                        <h3>למה כל חוב נשאר</h3>
                        <div className="mx-kept mx-kept-open">
                          <ul>
                            {keptAll.map((l) => (
                              <li key={l.key}>
                                <span>
                                  <span className="mx-fam" data-f={l.members[0].group} />
                                  {l.label}
                                  {l.members.length > 1 && <span className="mx-fold-n">{l.members.length} מסלולים</span>}
                                </span>
                                <span className="mx-n">
                                  <Rates of={l.members} none="" />
                                </span>
                                <Nis v={l.balance} />
                                <p>
                                  <Rich text={l.why} />
                                </p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </section>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>

        <footer className="mx-foot">
          {!design && result?.ok && !stopped && (
            <details className="mx-rates">
              <summary>
                <CaretDown size={11} weight="bold" />
                ריביות לכסף חדש: {TIER_LABEL[result.pricing.tier]}, {BANKS.find((b) => b.id === result.pricing.bank)?.label}, נכון ל-{asOfLabel(result.pricing.asOf)}
              </summary>
              <div className="mx-rates-pop">
                <table className="mx-table">
                  <thead>
                    <tr>
                      <th>מסלול</th>
                      <th>10 שנים</th>
                      <th>20 שנים</th>
                      <th>30 שנים</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.pricing.rows.map((r) => (
                      <tr key={r.track}>
                        <td>
                          <TrackName track={r.track} />
                        </td>
                        <td className="mx-n">{pct(r.rate10)}</td>
                        <td className="mx-n">{pct(r.rate20)}</td>
                        <td className="mx-n">{pct(r.rate30)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {result.pricing.tierWhy && <p>{result.pricing.tierWhy}</p>}
                {result.pricing.notes.map((n, i) => (
                  <p key={i}>{n}</p>
                ))}
              </div>
            </details>
          )}
          <span className="mx-foot-acts">
            {stopped && !design && (
              <Btn className="lgr-btn" onClick={close}>
                סגירה
              </Btn>
            )}
            {usable.length > 1 && (
              <Btn className="lgr-btn" onClick={() => create(usable)} disabled={busy}>
                יצירת כל {usable.length} התמהילים
              </Btn>
            )}
            {!stopped && comparing && boundedToFile.length > 0 && (
              <Btn className="lgr-btn lgr-btn-primary" onClick={() => create(boundedToFile)} disabled={busy || bresBusy}>
                <Plus size={14} weight="bold" />
                {boundedToFile.length === 1 ? `יצירת התמהיל: ${boundedToFile[0].label}` : `יצירת ${boundedToFile.length} התמהילים בגבולות`}
              </Btn>
            )}
            {!stopped && !comparing && (
              <Btn className="lgr-btn lgr-btn-primary" onClick={() => current && create([current])} disabled={busy || !current || (!!boundedCurrent && bresBusy)}>
                <Plus size={14} weight="bold" />
                {current ? `יצירת התמהיל: ${current.label}` : "יצירת התמהיל"}
              </Btn>
            )}
          </span>
        </footer>
      </motion.section>
    </div>
  );

  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
