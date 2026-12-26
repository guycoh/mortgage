"use client";

// תמהיל אופטימלי, the screen (owner, 2026-12-24: "take best practices from modern high quality interfaces like one zero, pepper ...
// build it much nicer and cleaner"; "the point of the screen is to build and solve the customer's situation and display it organized").
//
// THE OWNER'S LAYOUT (2026-12-25): the client today and what was typed of them on two plates at the top; under them the תמהילים of
// the open kind on one side, and on the white sheet beside them the open one, its lines and who gives it, in that order.
//
//   useSolve.ts        what is asked, solved and answered
//   optimal/Ask        the three facts no document says, in a small window before the screen
//   optimal/Today      the client today
//   optimal/Options    the תמהילים of the open kind of deal
//   optimal/Panel      the open one: its figures, its lines, its lenders; a balloon's lenders
//   optimal/More       the file behind it
//   optimal/Summary    where the client stands and the three ways out, once the mixes are built
//
// CLOSED IS NOT GONE. The screen stays as it was left and opens again as it was: nothing is asked or built twice, unless the debts
// on the board changed meanwhile.
//
// THE SAVING is on all that is paid until the end, the deal's own costs in it: the figure the comparison card shows for the same mix.
// (Where more money is asked for, today is read with the cheapest loan that gives it; the card has no such loan in its first column, and
// says that the money is not counted.) A balloon is read until its end, on the same assumptions the board prices with.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Plus, Warning, X } from "@phosphor-icons/react";
import Select from "@/app/aa115test/_102/components/Select";
import { owedOnly, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { MixMarks } from "@/app/aa115test/_102/lib/balloon-mix";
import { AUTOMIX_SOURCE } from "@/app/aa115test/_102/lib/provenance";
import { repaysOf, tied } from "@/app/aa115test/_102/lib/refi";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { atPayment, mixFigures } from "@/app/aa115test/_102/lib/compare-metrics";
import { BANKS, TRACK_PATH, TRACKS, type BankId, type TrackKey } from "@/app/aa107test/lib/market";
import { typedRow } from "@/app/aa115test/lib/automix/econ";
import { boundsBroken, boundWords } from "@/app/aa115test/lib/automix/bounds";
import { balloonExtra, balloonRows, balloonsFor, type BalloonDeal, type BalloonFacts, type BalloonSet } from "@/app/aa115test/lib/automix/balloon";
import { keptRow } from "@/app/aa115test/lib/automix/kept";
import { lienOf } from "@/app/aa115test/lib/automix/deal";
import { healthOf } from "@/app/aa115test/lib/automix/health";
import { bankOnFree } from "@/app/aa115test/lib/automix/match";
import { clientOf, standing, waysOf, type Way as WayOut } from "@/app/aa115test/lib/automix/paths";
import { TABS, tabOf, type Tab } from "@/app/aa115test/lib/automix/tabs";
import type { ClientProfile, DebtMove, GoalId, MixMetrics, PricingTier, Proposal } from "@/app/aa115test/lib/automix/types";
import { HealthKey } from "../ui/Health";
import { called, Diff, Figure, inkOf, Logo, Mark, Nis, Num, optionKeys, Pc, Pop, Rich, Roll, Saved, Segment, span, inSpan, toSpan, trackName, type Tone } from "../ui/optimal/bits";
import { Ask, moreOf, NEEDED, SIGN, type FactKey } from "../ui/optimal/Ask";
import { Sign } from "../ui/optimal/Sign";
import { CredisMark } from "../brand/Credis";
import { Today, type Fate, type Owed, type TodayRow } from "../ui/optimal/Today";
import { Options, Waiting, type Option } from "../ui/optimal/Options";
import { BalloonTable, balloonName, Givers, Head, kindName, lienName, Mix, setKey, type Fact, type Stays } from "../ui/optimal/Panel";
import { More, type DebtLine } from "../ui/optimal/More";
import { Summary, type SumDay, type SumWay } from "../ui/optimal/Summary";
import { LendersPane } from "./Lenders";
import type { PctBounds } from "./MixBounds";
import { useSolve, type Lien, type SolveInput } from "./useSolve";
import "./sheet.css";
import "../ui/optimal.css";

type Props = SolveInput & { /** On the screen, or put away as it was left. */ open: boolean; onApply: (made: Made[]) => void; onClose: () => void };
type Made = { rows: ImportedLoan[]; name: string; target: number } & MixMarks;
type Kind = Tab | "balloon";
const KIND: Record<Kind, string> = { refi: "מחזור משכנתא", consolidate: "איחוד הלוואות", together: "מחזור ואיחוד", balloon: "בלון" };
const ONE: Record<Tab, string> = { refi: "מחזור המשכנתא", consolidate: "איחוד ההלוואות", together: "מחזור ואיחוד" };
const FACT: Record<string, string> = { propertyValue: "שווי הנכס", income: "הכנסה נטו", age: "גיל הלווה הצעיר" };
const TERMS = [
  { id: 12, label: "שנה" },
  { id: 24, label: "שנתיים" },
  { id: 36, label: "3 שנים" },
  { id: 60, label: "5 שנים" },
];
const LIENS: { id: Lien; label: string }[] = [
  { id: null, label: "שתי הדרגות" },
  { id: "first", label: "רק ראשונה" },
  { id: "second", label: "רק שנייה" },
];
const DISCOUNTS = [0, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5];
const TIER: Record<PricingTier, string> = { bank: "בנק, תנאי שוק", bankPremium: "בנק, בתוספת סיכון", nonbank: "חוץ בנקאי" };
/** Which mix opens when the engine recommends none: the order its own recommendation walks, the lowest payment last. */
const OPEN_ORDER: GoalId[] = ["cashOut", "balanced", "savings", "stable", "years", "together", "togetherSavings", "consolidate", "consolidateSavings", "consolidateNonbank", "steady", "togetherSteady", "payment", "togetherPayment", "consolidatePayment", "refiNonbank"];
const REVERSE = "reverse";

/** A goal's name among its own kind: the kind is on the tab over it. */
const nameOf = (label: string) => called(label === "איחוד הלוואות" || label === "איחוד וגיוס" ? label : label.replace(/^(מחזור ואיחוד|איחוד וגיוס|איחוד הלוואות|איחוד),? (?=\S)/, ""));
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Where on the window an element stands, as the cut the screen opens from and closes into. */
function cutAt(selector: string, row = selector): string | null {
  const r = document.querySelector(selector)?.getBoundingClientRect();
  const y = document.querySelector(row)?.getBoundingClientRect();
  if (!r?.width || !y) return null;
  const w = document.documentElement.clientWidth;
  return `inset(${y.top}px ${w - r.right}px ${window.innerHeight - y.bottom}px ${r.left}px round 12px)`;
}

/** The debts of a mix as its file lists them: the small ones of one lender, track and decision on one line (Proposal.moveGroups). */
function debtLines(p: Proposal): DebtLine[] {
  const byId = new Map(p.moves.map((m) => [m.id, m]));
  const groups = p.moveGroups
    ? p.moveGroups.map((g) => ({ key: g.ids.join("+"), label: g.label, of: g.ids.map((id) => byId.get(id)).filter((m): m is DebtMove => !!m), balance: g.balance, fee: g.fee, why: g.why, out: g.action !== "keep" }))
    : p.moves.map((m) => ({ key: m.id, label: m.label, of: [m], balance: m.balance, fee: m.fee, why: m.why, out: m.action !== "keep" }));
  return groups
    .filter((g) => g.of.length > 0)
    .sort((a, b) => Number(b.out) - Number(a.out))
    .map(({ of, ...g }) => {
      const rates = of.map((m) => m.rate).filter((r) => r > 0);
      const [lo, hi] = [Math.min(...rates), Math.max(...rates)];
      const months = of.map((m) => m.months);
      return { ...g, group: of[0].group, rate: !rates.length ? "" : lo === hi ? `${lo.toFixed(2)}%` : `${lo.toFixed(2)}–${hi.toFixed(2)}%`, left: Math.min(...months) === Math.max(...months) ? span(months[0]) : `עד ${span(Math.max(...months))}`, guess: of.some((m) => m.fee > 0 && m.feeEstimated) };
    });
}

/** The same debts are the same question, whatever list they come in: the board makes its rows anew when a mix is added beside them. */
function useSame<T>(v: T): T {
  const held = useRef({ v, key: "" });
  if (held.current.v !== v || !held.current.key) {
    const key = JSON.stringify(v) ?? "";
    if (key !== held.current.key) held.current = { v, key };
  }
  return held.current.v;
}

/** (Put away, it follows nothing the board does.) */
const Optimal = memo(Screen, (a, b) => !a.open && !b.open);
export default Optimal;

function Screen(props: Props) {
  const { open: shown, forecast, forecastOn, inflation, clientName, analysis, onApply, onClose } = props;
  const master = useSame(props.master);
  const s = useSolve({ ...props, master });
  const { profile, set, setProfile, result, liens, setLiens, bounds, setBounds, boundsKey, solvedBounds, bres } = s;
  const reduce = useReducedMotion();

  /* ---------------------------------------------------- opening and closing */
  // THE SCREEN IS ITS KEY, GROWN: it opens out of the תמהיל אופטימלי key and closes back into it, or, when a mix was made, into that
  // mix's tab.
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const after = useRef<(() => void) | null>(null);
  const made = useRef(false);
  const host = useRef<HTMLDivElement>(null);
  const from = useRef<string | null>(null);
  const arrived = useCallback(() => {
    const go = after.current;
    after.current = null;
    go?.();
  }, []);
  const leave = (go: () => void, into: "key" | "tab" = "key") => {
    const el = scrim.current;
    if (reduce || !el) return go();
    if (after.current) return;
    const at = into === "tab" ? cutAt(".cr-mix-tab[data-on]", ".cr-mix-tabs") : cutAt(".cr-optimize");
    if (at) el.style.setProperty("--mx-from", at);
    el.dataset.leaving = into;
    after.current = go;
    window.setTimeout(arrived, 480);
  };
  /** From the questions to the screen: the window fills with its mark ("in"), and the screen opens out of it, uncovered ("out"). */
  const [turn, setTurn] = useState<"in" | "out" | null>(null);
  const door = useRef<HTMLDivElement>(null);
  const cover = useRef<HTMLDivElement>(null);
  // (One mark all the way: the whole one goes to where it then turns while the mixes are built.)
  useLayoutEffect(() => {
    if (turn !== "out") return;
    const to = scrim.current?.querySelector(".op-build > .cs")?.getBoundingClientRect();
    const own = cover.current?.querySelector<SVGElement>(".cs");
    const at = own?.getBoundingClientRect();
    if (!own || !at || !to?.width) return;
    own.style.setProperty("--to", `translate(${to.left + to.width / 2 - at.left - at.width / 2}px, ${to.top + to.height / 2 - at.top - at.height / 2}px) scale(${to.height / at.height})`);
  }, [turn]);
  const close = () => {
    if (!gate) return turn === "in" ? undefined : leave(onClose);
    const el = door.current;
    if (reduce || !el) return onClose();
    if (el.dataset.leaving !== undefined) return;
    el.dataset.leaving = "";
    window.setTimeout(onClose, 170);
  };
  const back = useRef<() => boolean>(() => false);
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });
  // (Opened again, it grows out of its key again.)
  useLayoutEffect(() => {
    if (!shown) return;
    from.current = cutAt(".cr-optimize");
    const ask = door.current;
    const key = document.querySelector(".cr-optimize")?.getBoundingClientRect();
    if (ask) {
      // (The window grows out of the same key: the point it grows from is the key's middle, in the window's own box.)
      delete ask.dataset.leaving;
      const box = ask.firstElementChild as HTMLElement;
      if (key?.width) ask.style.setProperty("--ask-from", `${key.left + key.width / 2 - (window.innerWidth - box.offsetWidth) / 2}px ${key.top + key.height / 2 - (window.innerHeight - box.offsetHeight) / 2}px`);
    }
    const el = scrim.current;
    if (!el) return;
    delete el.dataset.leaving;
    if (from.current) el.style.setProperty("--mx-from", from.current);
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    made.current = false;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector('[role="listbox"]')) return;
      if (!back.current()) closeNow.current();
    };
    window.addEventListener("keydown", onKey);
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.dataset.optimizer = "";
    // (The page behind is out of reach of the Tab key. What opens later, a list of a select, is not among these.)
    const behind = Array.from(document.body.children).filter((x): x is HTMLElement => x instanceof HTMLElement && x !== host.current && !x.inert && x.tagName !== "SCRIPT");
    behind.forEach((x) => (x.inert = true));
    const asks = sheet.current?.matches("[data-ask]") ? Array.from(sheet.current.querySelectorAll<HTMLInputElement>(".op-q:not([data-more]) input")).find((x) => !x.value) ?? sheet.current.querySelector<HTMLElement>(".op-key[data-big]") : null;
    if (asks) asks.focus({ preventScroll: true });
    else if (!sheet.current?.contains(document.activeElement)) sheet.current?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = was;
      delete document.documentElement.dataset.optimizer;
      behind.forEach((x) => (x.inert = false));
      // (Back to the key it opened from, or to the tab of what was made.)
      document.querySelector<HTMLElement>(made.current ? ".cr-mix-tab[data-on] > [role=tab]" : ".cr-optimize")?.focus({ preventScroll: true });
    };
  }, [shown]);

  /* ------------------------------------------------------------ the client */
  const owed = useMemo(() => owedOnly(master), [master]);
  const live = (l: ImportedLoan) => !l.is_guarantor && (Number(l.amount) || 0) > 0;
  const hasMortgage = useMemo(() => master.some((l) => live(l) && l.group !== "loan"), [master]);
  const hasLoans = useMemo(() => master.some((l) => live(l) && l.group === "loan"), [master]);
  const keyOf = (l: Pick<ImportedLoan, "source_bank" | "group">) => `${lenderOf(l.source_bank).name || l.source_bank || "גוף לא ידוע"}|${l.group === "loan" ? "loan" : "mortgage"}`;
  const debts = useMemo((): Owed[] => {
    const by = new Map<string, Owed>();
    for (const l of owed) {
      const balance = Number(l.amount) || 0;
      if (balance <= 0) continue;
      const key = keyOf(l);
      const had = by.get(key) ?? { key, name: key.split("|")[0], source: String(l.source_bank ?? ""), group: l.group === "loan" ? ("loan" as const) : ("mortgage" as const), balance: 0, n: 0 };
      had.balance += balance;
      had.n += 1;
      by.set(key, had);
    }
    return Array.from(by.values()).sort((a, b) => Number(a.group === "loan") - Number(b.group === "loan") || b.balance - a.balance);
  }, [owed]);
  /** What is paid today, as the board states it: there before any answer. */
  const paysNow = useMemo(() => total(owed.map((l) => ((Number(l.amount) || 0) > 0 ? typedRow(l, inflation).monthly : 0))), [owed, inflation]);
  const econ = useMemo(() => ({ inflation, forecast: forecastOn ? forecast : null }), [inflation, forecast, forecastOn]);
  const run = useMemo(() => mixFigures(owed, econ, props.discountRate), [owed, econ, props.discountRate]);

  /* ----------------------------------------------------------- the answers */
  const all = useMemo(() => result?.proposals ?? [], [result]);
  const offered = useMemo(() => all.filter((p) => !p.sameAs), [all]);
  const usable = useMemo(() => offered.filter((p) => p.status === "ok"), [offered]);
  const kindOf = useCallback((p: Proposal): Tab => tabOf(p, all), [all]);
  const kinds = useMemo(() => TABS.filter((t) => (t === "refi" ? hasMortgage : t === "consolidate" ? hasLoans : hasMortgage && hasLoans)), [hasMortgage, hasLoans]);
  const [tab, setTab] = useState<Kind | null>(null);
  const [picked, setPicked] = useState<Partial<Record<Tab, string>>>({});
  const lead = usable.find((p) => p.goal === result?.recommended) ?? usable.find((p) => p.goal === result?.lead) ?? OPEN_ORDER.map((g) => usable.find((p) => p.goal === g)).find(Boolean) ?? null;
  // (While lines are on their way the open kind stays open: every figure typed threw the operator back to the first.)
  const last = useRef<Kind | null>(null);
  // (And a kind the client has no more is no kind: the loans can be taken off the board while the screen is put away.)
  const there = (k: Kind | null) => (k && (k === "balloon" || kinds.includes(k)) ? k : null);
  const kind: Kind = there(tab) ?? (result?.provisional ? there(last.current) : null) ?? (lead ? kindOf(lead) : there(last.current) ?? kinds[0] ?? "balloon");
  useEffect(() => {
    if (result && !result.provisional) last.current = kind;
  }, [result, kind]);
  const needs = (result?.consolidationNeeds ?? []).filter((k) => !(Number(profile[k]) > 0) && !(k === "propertyValue" && Number(profile.freeProperty) > 0));
  const coming = !!result?.provisional && kind !== "refi" && kind !== "balloon" && !needs.length && !usable.some((p) => kindOf(p) === kind);

  /* --------------------------------------------------- what a mix comes to */
  /** The answer is about these debts. (Edited on the board while the screen was away, today is the board's own figure until the next.) */
  const same = !result || s.solvedFor === master;
  const due = same ? result?.dueNow ?? null : null;
  const onForecast = (m: MixMetrics) => (forecastOn && m.outlook ? m.outlook : null);
  const paidOf = (m: MixMetrics) => onForecast(m)?.totalPaid ?? m.totalPaid;
  const costsOf = (p: Proposal) => (p.costs.financed ? 0 : p.costs.prepaymentFees + p.costs.setup);
  const wholeOf = (p: Proposal) => paidOf(p.metrics) + costsOf(p);
  /** Debt that is due now is no part of today's payment: every option is read against today with the cheapest loan that clears it. */
  const against = due && !due.cashUnwritten ? { monthly: due.reference.monthly, months: due.reference.months, paid: forecastOn && due.reference.outlookPaid != null ? due.reference.outlookPaid : due.reference.totalPaid } : null;
  const cash = due ? total(due.items.filter((x) => x.kind === "cash").map((x) => x.balance)) : 0;
  const today = same ? result?.today ?? null : null;
  const day = against ?? (today ? { monthly: today.monthly, months: today.months, paid: paidOf(today) } : { monthly: paysNow, months: run?.months ?? 0, paid: run?.totalPaid ?? 0 });
  /** The money asked for comes only inside a deal that repays the mortgage: against today that is longer and dearer, which is no price of the deal. */
  const unlike = !!due?.cashUnwritten;

  /* ---------------------------------------------------------------- bounds */
  const [within, setWithin] = useState(true);
  /** (Bounds that cannot hold together are bounds all the same: nothing is offered as if they were not typed.) */
  const bound = (!!boundsKey || !!s.boundsConflict) && liens !== "second";
  const inBounds = bound && kind === "refi" && within;
  const raws = offered.filter((p) => kindOf(p) === "refi" && p.goal !== "steady" && (p.section ?? "refi") === "refi");
  /** Each goal inside the bounds. Where its own answer holds them already, that is its answer: a bound that does not bind costs nothing. */
  const bounded = useMemo(() => {
    if (!bres || !solvedBounds) return [];
    return raws.flatMap((p) => {
      const goals = [p.goal, ...all.filter((q) => q.sameAs === p.goal && (q.section ?? "refi") === "refi").map((q) => q.goal)];
      const lines = goals.map((g) => bres.proposals.find((q) => q.goal === g)).filter((q): q is Proposal => !!q);
      return lines
        .filter((q) => !(q.sameAs && lines.some((x) => x.goal === q.sameAs)))
        .map((q) => {
          const raw = all.find((x) => x.goal === q.goal) ?? null;
          const fits = raw && raw.status === "ok" && raw.rows.length > 0 && boundsBroken(raw.rows, solvedBounds).length === 0 ? raw : null;
          return { p: fits ?? q, raw, same: !!fits, ok: !!fits || q.status === "ok", note: q.note ?? "אין תמהיל בגבולות האלה" };
        });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bres, solvedBounds, all, offered]);

  /* ----------------------------------------------------------- the options */
  const held = s.boundsConflict ? [] : bounded.filter((b) => b.ok).map((b) => b.p);
  const mine: Proposal[] = kind === "balloon" ? [] : inBounds ? held : usable.filter((p) => kindOf(p) === kind);
  const rv = result?.reverse ?? null;
  const rvYes = (rv?.lenders ?? []).filter((l) => l.ltv !== null && rv!.share !== null && 100 * rv!.share <= l.ltv).sort((a, b) => a.floor - b.floor);
  const rvHere = rvYes.length > 0 && !inBounds && !result?.provisional && kind === (kinds.includes("together") ? "together" : kinds[kinds.length - 1]);
  const pick = kind === "balloon" ? null : picked[kind] ?? null;
  const reverse = rvHere && (pick === REVERSE || !mine.length);
  const current: Proposal | null =
    kind === "balloon" || reverse
      ? null
      : mine.find((p) => p.goal === pick) ?? mine.find((p) => p.goal === result?.recommended) ?? mine.find((p) => p.goal === result?.best?.[kind]) ?? OPEN_ORDER.map((g) => mine.find((p) => p.goal === g)).find(Boolean) ?? mine[0] ?? null;

  /* -------------------------------------------------------------- balloons */
  // (The facts of the last whole answer, while the next is on its way.)
  const lastFacts = useRef<BalloonFacts | null>(null);
  useEffect(() => {
    if (result && !result.provisional) lastFacts.current = result.balloon ?? null;
  }, [result]);
  const facts = result?.provisional ? lastFacts.current : result?.balloon ?? null;
  const [months, setMonths] = useState(24);
  const [balKey, setBalKey] = useState<string | null>(null);
  const [balAt, setBalAt] = useState<string | null>(null);
  const sets = useMemo((): BalloonSet[] => {
    if (!facts) return [];
    const sure = { high: 0, mid: 1, maybe: 2, low: 3, no: 4 } as const;
    const budget = Number(profile.budget) || 0;
    const at = ({ best: d }: BalloonSet) => (d ? [d.heavy ? 1 : 0, budget && d.monthly! > budget + 0.5 ? 1 : 0, sure[d.tone], d.total!] : [2, 0, 0, 0]);
    // The best of them first: one the income can carry and the payment asked for holds, at the surest lender, for the least in all.
    return balloonsFor(facts, { months, ...(liens ? { liens } : {}) }).sort((a, b) => at(a).map((x, i) => x - at(b)[i]).find((x) => x) ?? 0);
  }, [facts, months, liens, profile.budget]);
  const live2 = sets.filter((x) => x.best);
  const balSet = live2.find((x) => setKey(x) === balKey) ?? live2[0] ?? sets[0] ?? null;
  const dealIn = (x: BalloonSet): BalloonDeal | null => (x === balSet ? x.list.find((d) => d.id === balAt && d.tone !== "no" && d.cost !== null) ?? x.best : x.best);
  const bal = kind === "balloon" && balSet ? dealIn(balSet) : null;
  const balLead = live2[0]?.best ?? null;

  /* ----------------------------------------------------------- what stands */
  const reported = useMemo(() => healthOf({ analysis }), [analysis]);
  const health = result?.health ?? reported;
  const blocks = result?.blocks ?? [];
  const open = blocks.filter((b) => !b.overridden);
  const lifted = blocks.filter((b) => b.overridden);
  const canLift = open.filter((b) => !b.law);
  const said = (result?.findings ?? []).filter((f) => f.lead);
  const refused = offered.length > 0 && offered.every((p) => p.status === "unavailable");
  const failed = !!s.failed && !s.busy;
  /** Nothing can be offered as things stand: a real obstacle, and not that nothing improves on today. */
  const stopped = !failed && !!result?.ok && !result.provisional && !usable.length && !liens && !needs.length && (open.length > 0 || (refused && new Set(offered.map((p) => p.note)).size === 1));
  const halted = stopped && kind !== "balloon";
  const gate = !s.started && !failed && !(stopped && health.route === "none");
  /** (The first answer on the screen is the answer to what was typed, not to the blanks before it.) */
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    if (!gate && result && !s.stale) setAnswered(true);
  }, [gate, result, s.stale]);

  /* ------------------------------------------------------------- the board */
  // A new line on today's anchor carries where that anchor came from, as a row עדכון עוגנים has refreshed does.
  const stamp = (r: ImportedLoan): ImportedLoan => {
    const t = (Object.keys(TRACK_PATH) as TrackKey[]).find((k) => TRACK_PATH[k] === Number(r.path_id));
    const a = t === "prime" || t === "mlz" || t === "mz" ? s.anchorMeta[t] : undefined;
    if (r.source_type !== AUTOMIX_SOURCE || !a || typeof a.anchor !== "number" || Math.abs(Number(r.anchor) - a.anchor) > 0.005) return r;
    return { ...r, anchor_asof: a.effectiveAt, anchor_source: a.familyLabel, anchor_family: a.family, anchor_verified: a.verified, anchor_stale: a.stale, anchor_cadence: a.cadence };
  };
  const file = (mixes: Made[]) => {
    if (after.current || made.current || !mixes.length) return;
    made.current = true;
    flushSync(() => onApply(mixes));
    requestAnimationFrame(() => requestAnimationFrame(() => leave(onClose, "tab")));
  };
  /** (Said of a mix that was built inside the bounds, wherever it is filed from.) */
  const labelOf = (p: Proposal) => (bounded.some((b) => b.p === p && !b.same) ? `${called(p.label)} בגבולות` : called(p.label));
  /** Money the mix lends over the debts the board prices: what was asked for, and what is due and stands in no priced row. (One that is
   *  called in full is priced already, and a row's arrears are lent only where the row itself stays.) */
  const raisedBy = (p: Proposal) => {
    const of = (cash: boolean) => total((due?.items ?? []).filter((x) => x.kind !== "called" && (x.kind === "cash") === cash).map((x) => x.balance));
    const closes = of(false) + total(p.moves.filter((m) => m.action === "keep").map((m) => m.cure ?? 0));
    const cash = of(true);
    return cash + closes >= 1 ? { cash, closes } : undefined;
  };
  /** Which of today's debts the mix repays, as the engine says it: the board tells them under its new rows. */
  const repaidBy = (p: Proposal) => {
    const moved = p.moves.filter((m) => m.action !== "keep").map((m) => ({ id: String(m.id), to: m.segment, balance: m.balance }));
    const board = new Set(master.map((l) => String(l.id)));
    const cash = new Set((due?.items ?? []).filter((x) => x.kind === "cash").map((x) => String(x.id)));
    const over = (own: boolean) => total(moved.filter((m) => !board.has(m.id) && cash.has(m.id) === own).map((m) => m.balance));
    return repaysOf(p.rows, master, moved, { cash: over(true), closes: over(false) + total(p.moves.filter((m) => m.action === "keep").map((m) => m.cure ?? 0)) });
  };
  const madeOf = (p: Proposal): Made => {
    const repays = repaidBy(p);
    return { rows: tied(p.rows, master, repays).map(stamp), name: labelOf(p), target: p.target, raised: raisedBy(p), repays };
  };
  const create = (ps: Proposal[]) => file(ps.map(madeOf));
  const madeOfBalloon = (d: BalloonDeal): Made[] => {
    if (!facts) return [];
    const rows = balloonRows(master, d, facts, keptRow);
    const ids = [...(d.lien === "first" ? facts.mortgage.ids : []), ...facts.loans.ids];
    const repays = repaysOf(rows, master, ids.map((id) => ({ id: String(id), to: "allPurpose" as const })), { cash: facts.cash, closes: total(facts.due.map((x) => x.balance)) + (d.lien === "second" ? facts.arrears : 0) });
    return [{ rows: tied(rows, master, repays).map(stamp), name: balloonName(d), target: Math.round(total(owedOnly(rows).map((r) => Number(r.amount) || 0))), balloon: true, raised: { cash: facts.cash, closes: balloonExtra(facts, d, master) - facts.cash }, repays }];
  };
  const createBalloon = (d: BalloonDeal) => file(madeOfBalloon(d));

  /* ---------------------------------------------------------------- panes */
  const [more, setMore] = useState(false);
  const [prices, setPrices] = useState(false);
  useEffect(() => {
    if (shown) return;
    setMore(false);
    setSum(false);
    setTurn(null);
  }, [shown]);
  // (Once the screen was there its client is not asked again in a window: after a failed build, the next figure typed brought it up.)
  useEffect(() => {
    if (shown && !gate) s.setStarted(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, gate]);
  // (The keyboard goes with the eye: into the screen that answered the questions, into the prices, and back.)
  const asking = gate || turn === "in";
  useEffect(() => {
    if (shown && !asking && document.activeElement === document.body) sheet.current?.focus({ preventScroll: true });
  }, [shown, asking]);
  const camefrom = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!prices) return;
    camefrom.current = document.activeElement as HTMLElement | null;
    sheet.current?.querySelector<HTMLElement>(".op-prices .mx-tool")?.focus({ preventScroll: true });
    return () => (camefrom.current?.isConnected && camefrom.current !== document.body ? camefrom.current : sheet.current)?.focus({ preventScroll: true });
  }, [prices]);
  const [sum, setSum] = useState(false);
  back.current = () => {
    if (sum) return setSum(false), true;
    if (more) return setMore(false), true;
    if (prices) return setPrices(false), true;
    return false;
  };
  const go = (k: Kind, option?: string) => {
    setTab(k);
    setPrices(false);
    if (option && k !== "balloon") setPicked((x) => ({ ...x, [k]: option }));
  };
  const toField = (k: string) => sheet.current?.querySelector<HTMLInputElement>(`[data-field="${k}"] input`)?.focus();

  /* ------------------------------------------------------------- the words */
  const optionOf = (p: Proposal): Option => {
    const { lenders, tone } = standing(p);
    const whole = wholeOf(p);
    const b = inBounds ? bounded.find((x) => x.p === p) : null;
    const also = all.filter((q) => q.sameAs === p.goal).map((q) => nameOf(q.label));
    const plain = unlike || p.goal === "cashOut";
    const kept = total(p.moves.filter((m) => m.action === "keep").map((m) => m.balance));
    const ink = new Map<string, number>();
    for (const x of p.tranches) ink.set(inkOf(x.track), (ink.get(inkOf(x.track)) ?? 0) + x.amount);
    return {
      id: p.goal,
      name: nameOf(p.label),
      tag: !inBounds && result?.recommended === p.goal ? "מומלץ" : null,
      lenders,
      lien: lienOf(p).short,
      tone,
      also: also.length ? `זהה ל${also.join(" ול")}` : null,
      monthly: p.metrics.monthly,
      second: span(p.metrics.months),
      under: plain ? <span className="op-diff"><Nis v={whole} /></span> : <Saved v={day.paid - whole} of={day.paid} />,
      parts: [...Array.from(ink, ([c, v]) => ({ ink: c, v })), ...(kept > 0 ? [{ ink: "var(--op-stay)", v: kept }] : [])],
      versus: b ? b.same ? "כבר בתוך הגבולות" : b.raw?.rows.length ? <>ללא גבולות <Nis v={b.raw.metrics.monthly} /></> : null : undefined,
    };
  };
  /** Today until the balloon's end, with the loan that gives the money asked for where today is read with it. */
  const base = (() => {
    if (!run) return null;
    const at = atPayment(run, months);
    const over = against ? due!.reference.over?.[months] : undefined;
    // (With no such loan what is due stays owed as it is: a row past its term, an open file.)
    const idle = against ? 0 : total(owed.filter((l) => !(Number(l.months) > 0)).map((l) => Number(l.amount) || 0)) + total((facts?.due ?? []).map((x) => x.balance));
    return { balance: (months >= run.months ? 0 : at.balance) + (over?.balance ?? 0) + idle, costSoFar: at.costSoFar + (over?.interest ?? 0) };
  })();
  const then = base?.costSoFar ?? 0;
  const balloonOption = (x: BalloonSet): Option => {
    const d = dealIn(x)!;
    const left = x.lien === "second" ? total(debts.filter((o) => o.group === "mortgage").map((o) => o.balance)) : 0;
    return {
      id: setKey(x),
      name: kindName(x.kind),
      tag: x === live2[0] && live2.length > 1 && d.id === x.best!.id ? "הכי טוב" : null,
      lenders: [d.lender],
      lien: lienName(x.lien),
      tone: d.tone,
      monthly: d.monthly!,
      heavy: d.heavy ? `${Math.round(100 * d.load!)}% מההכנסה` : null,
      second: <Nis v={d.end!} />,
      under: then ? <Saved v={then - d.total!} of={then} /> : null,
      parts: [{ ink: inkOf(d.track), v: d.amount }, ...(left > 0 ? [{ ink: "var(--op-stay)", v: left }] : [])],
    };
  };
  const reverseOption: Option = {
    id: REVERSE,
    name: "משכנתא הפוכה",
    lenders: rvYes.slice(0, 1).map((l) => l.lender),
    lien: "דרגה ראשונה",
    tone: null,
    monthly: 0,
    second: "עד המכירה",
    under: <span className="op-diff">הריבית נצברת</span>,
    parts: [{ ink: "var(--op-ink)", v: 1 }],
  };
  const items: Option[] = kind === "balloon" ? live2.map(balloonOption) : [...mine.map(optionOf), ...(rvHere ? [reverseOption] : [])];
  const openId = kind === "balloon" ? (balSet?.best ? setKey(balSet) : null) : reverse ? REVERSE : current?.goal ?? null;
  // (The sheet stays from mix to mix, and each opens at its top.)
  useLayoutEffect(() => {
    sheet.current?.querySelector(".op-scroll")?.scrollTo(0, 0);
  }, [openId]);

  const rows: TodayRow[] =
    kind === "balloon" && !gate
      ? [
          { label: "החזר חודשי", value: <Nis v={day.monthly} /> },
          { label: `יתרת החוב בעוד ${span(months)}`, value: <Nis v={base?.balance ?? 0} /> },
          { label: `ריבית (${span(months)})`, value: <Nis v={base?.costSoFar ?? 0} /> },
        ]
      : [
          { label: "החזר חודשי", value: <Nis v={day.monthly} /> },
          { label: "תקופה", value: span(day.months) },
          { label: "עלות כוללת", value: <Nis v={day.paid} /> },
        ];
  const note = against ? (
    <>
      אחרי סילוק <Nis v={due!.total} /> {cash >= due!.total - 1 ? "שמבקשים לגייס" : "שעומדים לפירעון"}
    </>
  ) : null;
  /** Rows no mix moves and no build prices: a debt past its term that stays as it is. */
  const skipped = useMemo(() => new Set((same ? result?.skipped ?? [] : []).map((x) => x.id)), [same, result]);
  /** What the open option leaves of each debt: every row on the board that it does not repay. */
  const fate: Fate = useMemo(() => {
    if (gate) return null;
    const out = new Map<string, number>();
    const stay = (l: ImportedLoan, v = Number(l.amount) || 0) => out.set(keyOf(l), (out.get(keyOf(l)) ?? 0) + v);
    if (reverse) return out;
    if (kind === "balloon") {
      if (!bal || !facts) return null;
      const repaid = new Set([...(bal.lien === "first" ? facts.mortgage.ids : []), ...facts.loans.ids]);
      for (const l of owed) if (!repaid.has(String(l.id))) stay(l);
      return out;
    }
    if (!current) return null;
    const moves = new Map(current.moves.map((m) => [String(m.id), m]));
    for (const l of owed) {
      const m = moves.get(String(l.id));
      if (m ? m.action === "keep" : skipped.has(String(l.id))) stay(l, m?.balance);
    }
    return out;
  }, [gate, kind, bal, facts, reverse, current, owed, skipped]);
  const stays: Stays = (() => {
    const kept = current?.moves.filter((m) => m.action === "keep") ?? [];
    const moved = new Set(current?.moves.map((m) => String(m.id)));
    const left = total(owed.filter((l) => skipped.has(String(l.id)) && !moved.has(String(l.id))).map((l) => Number(l.amount) || 0));
    const balance = total(kept.map((m) => m.balance)) + left;
    if (!current || balance < 1) return null;
    const monthly = Math.max(0, current.metrics.monthly - total(current.tranches.map((t) => t.monthly)));
    if (left >= 1 || !kept.length) return { monthly, balance, what: "ללא שינוי" };
    const loans = kept.filter((m) => m.group !== "mortgage").length;
    return { monthly, balance, what: loans === kept.length ? (loans === 1 ? "הלוואה ללא שינוי" : "הלוואות ללא שינוי") : loans ? "ללא שינוי" : "משכנתא ללא שינוי" };
  })();

  /* ------------------------------------------------------- nothing to open */
  const inOther = lead && kindOf(lead) !== kind ? lead : null;
  const alone = kind === "refi" || kind === "consolidate" ? result?.alone?.[kind] ?? null : null;
  const whyNone = Array.from(new Set(offered.filter((p) => kind !== "balloon" && kindOf(p) === kind && p.section !== "cash").map((p) => p.note).filter((x): x is string => !!x)));
  const carries = balLead && !balLead.heavy && balLead.monthly! < day.monthly - 0.5 && health.route !== "none" ? balLead : null;
  const Way = ({ k }: { k: "other" | "balloon" | "liens" }) =>
    k === "liens" ? (
      <button type="button" className="op-key" onClick={() => setLiens(null)}>
        להציג את שתי הדרגות
      </button>
    ) : k === "other" && inOther ? (
      <button type="button" className="op-key" onClick={() => go(kindOf(inOther), inOther.goal)}>
        {KIND[kindOf(inOther)]}, <Nis v={inOther.metrics.monthly} /> בחודש
      </button>
    ) : k === "balloon" && carries ? (
      <button type="button" className="op-key" data-plain={!!inOther || undefined} onClick={() => (setBalKey(null), setBalAt(null), go("balloon"))}>
        {balloonName(carries)}, <Nis v={carries.monthly!} /> בחודש
      </button>
    ) : null;
  const none = (() => {
    if (kind === "balloon") {
      const missing = (["propertyValue", "income"] as const).filter((k) => !(Number(profile[k]) > 0));
      if (missing.length)
        return { title: "כדי לחשב בלון צריך שווי נכס והכנסה", body: null, keys: <button type="button" className="op-key" onClick={() => toField(missing[0])}>להשלים את הנתונים</button> };
      const other = facts ? TERMS.find((t) => t.id !== months && balloonsFor(facts, { months: t.id, ...(liens ? { liens } : {}) }).some((x) => x.best)) : null;
      return {
        title: `לא נמצא גוף שצפוי לאשר בלון ${toSpan(months)}${liens ? ` ב${lienName(liens)}` : ""}`,
        body: null,
        keys: (
          <>
            {other && (
              <button type="button" className="op-key" onClick={() => setMonths(other.id)}>
                בלון {toSpan(other.id)}
              </button>
            )}
            {liens && <Way k="liens" />}
          </>
        ),
      };
    }
    if (liens === "second" && kind !== "consolidate") return { title: `${ONE[kind]} הוא תמיד בדרגה ראשונה`, body: null, keys: <Way k="liens" /> };
    if (inBounds) return { title: s.boundsConflict ? "הגבולות לא יכולים להתקיים יחד" : "לא נמצא תמהיל משתלם בתוך הגבולות", body: <Rich text={s.boundsConflict ?? s.bresFailed ?? bounded[0]?.note ?? ""} />, keys: <button type="button" className="op-key" onClick={() => setBounds({})}>להסיר את הגבולות</button> };
    if (kind !== "refi" && needs.length)
      return {
        title: `כדי לבנות ${KIND[kind]} חסרים נתונים`,
        body: needs.map((k) => FACT[k]).join(", ").replace(/, ([^,]*)$/, " ו$1"),
        keys: <button type="button" className="op-key" onClick={() => toField(needs[0])}>להשלים את הנתונים</button>,
      };
    /** Not that nothing pays off: that nobody gives it to a client with this income, age or home. */
    const lacks = !usable.length && said.some((f) => f.id === "no-offer");
    const title = alone ? `${ONE[kind]} לבדו לא מספיק` : liens ? `לא נמצא ${KIND[kind]} ב${lienName(liens)}` : lacks ? `לא נמצא גוף שצפוי לאשר ${KIND[kind]}` : `לא נמצא ${KIND[kind]} משתלם כעת`;
    const body = alone ? (
      <>
        {alone.stays === "loans" ? "ההלוואות שנשארות עולות" : "המשכנתא שנשארת עולה"} ללקוח <Nis v={alone.monthly} /> בחודש, <Pc v={100 * alone.share} /> מההכנסה, ולא נשאר מספיק להלוואה החדשה.
      </>
    ) : (
      <Rich text={liens ? "לא נמצא גוף שצפוי לאשר אותו בתנאים האלה." : (!usable.length ? said.find((f) => f.id === "no-offer")?.detail : null) ?? whyNone[0] ?? (kind === "together" ? "לא נמצאה עסקה שמשלבת מחזור ואיחוד וטובה יותר מאחד מהם לבדו." : "אף מטרה לא משפרת את המצב של היום בתנאים האלה.")} />
    );
    return { title, body, keys: <>{liens ? <Way k="liens" /> : <Way k="other" />}{!usable.length && <Way k="balloon" />}</> };
  })();

  /* ----------------------------------------------- the client and the ways */
  // THE SUMMARY comes by itself once, when the whole answer to what was just typed is there and nobody has gone to work on the screen
  // meanwhile. After that it is its key's.
  // (A refinance held to bounds is there as it is on the screen: inside them.)
  const held3 = bound && within;
  const whole3 = !gate && !!result?.ok && !result.provisional && !s.stale && same && !halted && !failed && !(held3 && (s.bresBusy || (!bres && !s.bresFailed && !s.boundsConflict)));
  const income = Number(profile.income) || null;
  /** What another borrower pays of the mortgage: never more than all of it. */
  const his = Math.min(Number(profile.coPays) || 0, total(owed.filter((l) => l.group !== "loan" && Number(l.amount) > 0).map((l) => typedRow(l, inflation).monthly)));
  const outs = useMemo((): WayOut[] => {
    if (!whole3) return [];
    return waysOf({
      offers: held3 ? [...usable.filter((p) => kindOf(p) !== "refi"), ...held] : usable,
      all,
      lead: result!.recommended ?? result!.lead ?? null,
      best: result!.best ?? {},
      today: day,
      wholeOf,
      runOf: (p) => mixFigures(owedOnly(p.rows), econ, props.discountRate)?.payments ?? [],
      master,
      income,
      age: Number(profile.age) || null,
      other: his,
      balloon: balLead,
      against: !!against,
      unlike,
    });
    // (The figures under these are the answer's own.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [whole3, usable, all, result, econ, master, balLead, profile, held3, bounded]);
  const sumWays = useMemo(
    (): SumWay[] =>
      outs.map((w) => {
        const both = { id: w.id, monthly: w.pays.monthly, months: w.pays.months, weigh: w.weigh };
        if (w.deal) {
          const d = w.deal;
          const stay = d.lien === "second" ? total(debts.filter((x) => x.group === "mortgage").map((x) => x.balance)) : 0;
          const after = d.lien === "second" ? mixFigures(owed.filter((l) => l.group !== "loan"), econ, props.discountRate)?.payments.slice(d.months) ?? [] : [];
          return { ...both, name: kindName(d.kind), lien: lienName(d.lien), behind: d.lien === "second", lenders: [d.lender], tone: d.tone, paid: null, end: d.end, run: [...Array.from({ length: d.months }, () => d.monthly ?? 0), ...after], parts: [{ ink: inkOf(d.track), name: trackName(d.track), v: d.amount }, ...(stay > 0 ? [{ ink: "var(--op-stay)", name: "ללא שינוי", v: stay }] : [])] };
        }
        const p = w.p!;
        const by = new Map<TrackKey, number>();
        for (const t of p.tranches) by.set(t.track, (by.get(t.track) ?? 0) + t.amount);
        const kept = total(p.moves.filter((m) => m.action === "keep").map((m) => m.balance));
        return {
          ...both,
          ...standing(p),
          name: `${kinds.length > 1 && p.section !== "cash" ? `${ONE[w.tab as Tab]}, ` : ""}${nameOf(p.label)}`,
          behind: p.structure === "secondLien" && !p.onFreeProperty,
          // (What is a hundredth of it tells nothing here.)
          parts: [...Array.from(by, ([t, v]) => ({ ink: inkOf(t), name: trackName(t), v })).sort((a, b) => b.v - a.v), ...(kept > 0 ? [{ ink: "var(--op-stay)", name: "ללא שינוי", v: kept }] : [])].filter((x, _, xs) => x.v >= 0.02 * total(xs.map((y) => y.v))),
          best: !held3 && result?.recommended === p.goal,
          plain: p.goal === "cashOut",
          lien: lienOf(p).short,
          paid: w.pays.paid,
          run: mixFigures(owedOnly(p.rows), econ, props.discountRate)?.payments ?? [],
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [outs],
  );
  /** Today's own payments out of the income, as the health beside the name says it. */
  const load = income ? (paysNow - his) / income : null;
  // (Debt that is due now is no part of today's payments year by year: what each mix is read against then has no picture.)
  const sumDay = useMemo((): SumDay => ({ ...day, share: against ? null : load, run: against ? null : run?.payments ?? null, note }), [outs]); // eslint-disable-line react-hooks/exhaustive-deps
  const asked = useRef(false);
  const ready = whole3 && sumWays.length > 0 && !turn && shown;
  useEffect(() => {
    if (!ready || !asked.current) return;
    // (The screen is seen for a moment first: the summary is over it, and not in its place. A press meanwhile is work begun.)
    const t = window.setTimeout(() => {
      if (!asked.current) return;
      asked.current = false;
      setSum(true);
    }, reduce ? 0 : 260);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);
  useEffect(() => {
    if (!sum || ready) return;
    // (The answer is being worked out again, on prices that came late: with it the summary comes back.)
    asked.current = shown;
    setSum(false);
  }, [sum, ready]);
  const openWay = (id: string) => {
    const w = outs.find((x) => x.id === id);
    setSum(false);
    if (!w) return;
    if (w.deal) {
      const set = sets.find((x) => x.list.some((d) => d.id === w.deal!.id));
      if (set) setBalKey(setKey(set));
      setBalAt(null);
      return go("balloon");
    }
    go(w.tab as Tab, w.id);
  };
  const addWays = (ids: string[]) => file(ids.flatMap((id) => outs.filter((w) => w.id === id).flatMap((w) => (w.p ? [madeOf(w.p)] : madeOfBalloon(w.deal!)))));

  /* --------------------------------------------------------------- the top */
  const extra = moreOf({ loans: hasLoans, mortgage: hasMortgage });
  const given = extra.filter((d) => profile[d.key] != null);
  const facts2 = (
    <section className="op-facts" aria-label="נתוני הלקוח">
      {NEEDED.map((d) => (
        <label key={d.key}>
          <span>{d.label}</span>
          <Figure id={d.key} label={d.label} max={d.max} money={!d.max} value={(profile[d.key] as number | null) ?? null} onSet={(v) => set(d.key, v)} need={!(Number(profile[d.key]) > 0)} />
        </label>
      ))}
      <Pop label="נתונים נוספים" value={given.length ? given.length : undefined}>
        {extra.map((d) => (
          <label key={d.key} className="op-kv" title={d.hint}>
            <span>{d.label}</span>
            <Figure id={d.key} label={d.label} value={(profile[d.key] as number | null | undefined) ?? null} onSet={(v) => set(d.key, v)} />
          </label>
        ))}
      </Pop>
    </section>
  );

  const priced = result?.ok ? result.pricing : null;
  const terms = [priced && priced.tier === "nonbank" ? "חוץ בנקאי" : s.ownBank ?? BANKS.find((b) => b.id === profile.bank)?.label, profile.negotiated ? `הנחה ${profile.negotiated.toFixed(2)}%` : null].filter(Boolean).join(", ");
  const tierOptions = [{ value: "auto", label: priced ? `לפי הדוח: ${TIER[priced.tier]}` : "לפי הדוח" }, ...(Object.keys(TIER) as PricingTier[]).map((t) => ({ value: t, label: TIER[t] }))];
  const boundsWord = [liens ? lienName(liens) : null, ...(solvedBounds ? TRACKS.filter((x) => solvedBounds[x]).map((x) => boundWords(x, solvedBounds[x]!)) : []), s.boundsConflict ? "לא אפשריים" : null].filter(Boolean).join(", ") || "שתי הדרגות";
  const setBound = (t: TrackKey, side: "min" | "max", v: number | null) =>
    setBounds((b: PctBounds) => {
      const was = b[t] ?? { min: null, max: null };
      const now = { ...was, [side]: v };
      const { [t]: _gone, ...rest } = b;
      void _gone;
      return now.min === null && now.max === null ? rest : { ...b, [t]: now };
    });
  const every = inBounds ? mine.filter((p) => p.status === "ok") : usable;
  const best = (k: Kind): number | null => {
    if (k === "balloon") return balLead?.monthly ?? null;
    const of = k === "refi" && bound && within ? held : usable.filter((p) => kindOf(p) === k);
    const p = of.find((x) => x.goal === result?.recommended) ?? of.find((x) => x.goal === result?.best?.[k]) ?? OPEN_ORDER.map((g) => of.find((x) => x.goal === g)).find(Boolean) ?? of[0];
    return p ? p.metrics.monthly : null;
  };
  const tabs = (
    <div className="op-kinds" role="tablist" aria-label="סוג העסקה" onKeyDown={optionKeys}>
      {([...kinds, "balloon"] as Kind[]).map((k) => {
        const v = best(k);
        const asks = k === "balloon" ? !(Number(profile.propertyValue) > 0) || !(Number(profile.income) > 0) : k !== "refi" && needs.length > 0;
        const wait = v === null && !asks && (!result || !!result.provisional || s.stale || (k === "refi" && bound && within && s.bresBusy));
        return (
          <button key={k} type="button" role="tab" aria-selected={k === kind} tabIndex={k === kind ? 0 : -1} data-kind={k} data-empty={(v === null && !wait && !asks) || undefined} aria-busy={wait || undefined} onClick={() => go(k)}>
            {k === kind && <motion.i layoutId="op-kind" transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.28, bounce: 0.06 }} aria-hidden />}
            <span>{KIND[k]}</span>
            <b>{v !== null ? <Nis v={v} /> : wait ? " " : asks ? "חסרים נתונים" : "אין הצעה"}</b>
          </button>
        );
      })}
    </div>
  );
  const choice =
    kind === "balloon" ? (
      <Segment id="term" label="אורך הבלון" items={TERMS} value={months} onPick={(m) => (setMonths(m), setBalAt(null))} />
    ) : kind === "refi" && bound ? (
      <Segment id="within" label="גבולות" items={[{ id: 1, label: "בגבולות" }, { id: 0, label: "ללא גבולות" }]} value={within ? 1 : 0} onPick={(v) => setWithin(v === 1)} />
    ) : null;
  const tools = (
      <div className="op-tools">
        <button type="button" className="op-quiet sm-key" disabled={!whole3 || !sumWays.length} onClick={() => setSum(true)}>
          <CredisMark size={16} />
          סיכום
        </button>
        {kind !== "balloon" && (
          <Pop label="תנאי הריבית" value={terms} wide>
            <div className="op-terms">
              <label>
                <span>בנק</span>
                <Select variant="input" ariaLabel="הבנק שלפיו מתומחר הכסף החדש" value={profile.bank} options={s.ownBank ? [{ value: "system", label: s.ownBank }] : BANKS.map((b) => ({ value: b.id, label: b.label }))} onChange={(v) => set("bank", v as BankId)} minWidth={170} />
              </label>
              <label>
                <span>הנחה בריבית</span>
                <Select variant="input" ariaLabel="הנחה בריבית על הכסף החדש" value={String(profile.negotiated || 0)} options={DISCOUNTS.map((d) => ({ value: String(d), label: d ? `${d.toFixed(2)}%` : "ללא" }))} onChange={(v) => set("negotiated", Number(v))} minWidth={110} />
              </label>
              <label>
                <span>מי מלווה</span>
                <Select variant="input" ariaLabel="סוג המלווה שלפיו מתומחר הכסף החדש" value={profile.tier} options={tierOptions} onChange={(v) => set("tier", v as ClientProfile["tier"])} minWidth={210} />
              </label>
            </div>
            {priced && (
              <table>
                <thead>
                  <tr>
                    <th>מסלול</th>
                    <th>10 שנים</th>
                    <th>20 שנים</th>
                    <th>30 שנים</th>
                  </tr>
                </thead>
                <tbody>
                  {priced.rows.map((r) => (
                    <tr key={r.track}>
                      <td>
                        <Mark track={r.track} />
                        {trackName(r.track)}
                      </td>
                      <td><Pc v={r.rate10} d={2} /></td>
                      <td><Pc v={r.rate20} d={2} /></td>
                      <td><Pc v={r.rate30} d={2} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {priced?.tierWhy && (
              <p>
                <Rich text={priced.tierWhy} />
              </p>
            )}
          </Pop>
        )}
        <Pop label="גבולות תמהיל" value={boundsWord}>
          <h3>דרגה</h3>
          <Segment
            id="lien"
            label="דרגה"
            items={LIENS}
            value={liens}
            onPick={(v) => {
              setLiens(v);
              setPrices(false);
              // (Behind the mortgage there is only an איחוד: the choice opens it.)
              if (v === "second" && kind !== "balloon" && hasLoans) setTab("consolidate");
            }}
          />
          {hasMortgage && liens !== "second" && (
            <>
              <h3>מסלולים במחזור משכנתא</h3>
              {TRACKS.map((t) => (
                <div key={t} className="op-kv">
                  <span>
                    <Mark track={t} />
                    {trackName(t)}
                  </span>
                  <label>
                    לפחות <Figure id={`min-${t}`} label={`${trackName(t)}, לפחות, באחוזים`} money={false} max={100} value={bounds[t]?.min ?? null} onSet={(v) => (setBound(t, "min", v), setWithin(true), setTab("refi"))} />%
                  </label>
                  <label>
                    עד <Figure id={`max-${t}`} label={`${trackName(t)}, עד, באחוזים`} money={false} max={100} value={bounds[t]?.max ?? null} onSet={(v) => (setBound(t, "max", v), setWithin(true), setTab("refi"))} />%
                  </label>
                </div>
              ))}
              {(s.boundsConflict || s.bresFailed) && <p data-tone="bad" role="alert">{s.boundsConflict ?? s.bresFailed}</p>}
            </>
          )}
          {canLift.length > 0 && (
            <>
              <h3>מה מגביל את הלקוח</h3>
              <p>{canLift.map((b) => b.title).join(", ")}</p>
              <button type="button" className="op-key" data-plain onClick={() => set("override", true)}>
                לבנות בכל זאת
              </button>
            </>
          )}
          {(liens || Object.keys(bounds).length > 0) && (
            <button type="button" className="op-link" onClick={() => (setBounds({}), setLiens(null))}>
              להסיר את כל הגבולות
            </button>
          )}
        </Pop>
      </div>
  );

  /* ------------------------------------------------------------- the sheet */
  const waits = (!result || !answered) && !failed;
  const working = s.stale || (inBounds && s.bresBusy);
  /** (While the next answer is on its way an empty list is no verdict: only what the typed facts themselves lack is said at once.) */
  const lacking = kind === "balloon" ? !(Number(profile.propertyValue) > 0) || !(Number(profile.income) > 0) : needs.length > 0;
  const skeleton = waits || coming || (kind === "balloon" && !facts && !!result?.provisional) || (inBounds && !bres && !s.bresFailed && !s.boundsConflict) || (s.stale && !items.length && !lacking);
  const nothing = !skeleton && !items.length;
  const name = current ? `${kind !== "balloon" && kinds.length > 1 && current.section !== "cash" ? `${ONE[kind as Tab]}, ` : ""}${nameOf(current.label)}` : "";
  const tag = items.find((x) => x.id === openId)?.tag ?? null;
  const pays = (v: number): Fact => ({ label: "החזר חודשי", value: <Roll v={v} />, under: <Diff v={v - day.monthly} of={day.monthly} free={unlike} /> });
  const wait = s.busy || (inBounds && s.bresBusy);
  const foot = (make: () => void) => (
    <footer className="op-foot">
      <button type="button" className="op-key" disabled={wait} onClick={make}>
        <Plus size={16} weight="bold" aria-hidden />
        הוספה ללוח
      </button>
      {current && every.length > 1 && (
        <button type="button" className="op-key" data-plain disabled={wait} onClick={() => create([current, ...every.filter((p) => p !== current)])}>
          {every.length === 2 ? "הוספת שני התמהילים" : `הוספת כל ${every.length} התמהילים`}
        </button>
      )}
    </footer>
  );
  const whole = current ? wholeOf(current) : 0;
  const panel = current ? (
    <>
      <div className="op-mid">
        <div className="op-scroll">
          <Head
            name={name}
            tag={tag}
            facts={[
              pays(current.metrics.monthly),
              { label: "תקופה", value: span(current.metrics.months), under: <Diff v={current.metrics.months - day.months} unit="months" free /> },
              { label: "עלות כוללת", value: <Roll v={whole} />, under: unlike || current.goal === "cashOut" ? null : <Diff v={whole - day.paid} of={day.paid} /> },
            ]}
          >
            <button type="button" className="op-link" onClick={() => setMore(true)}>
              פירוט התמהיל
            </button>
          </Head>
          <Mix p={current} stays={stays} />
        </div>
        {foot(() => create([current]))}
      </div>
      <Givers key={`${current.goal}${inBounds}`} p={current} waiting={!current.who && (s.busy || s.bresBusy)} onPrices={result?.bankFit ? () => setPrices(true) : undefined} />
    </>
  ) : bal && facts ? (
    <div className="op-mid" data-wide>
      <div className="op-scroll">
        <Head
          name={balloonName(bal)}
          tag={tag}
          facts={[
            pays(bal.monthly!),
            { label: "סכום ההלוואה", value: <Roll v={bal.amount} /> },
            { label: "לפירעון בסוף", value: <Roll v={bal.end!} />, under: bal.lien === "second" ? <span className="op-diff">לא כולל משכנתא</span> : null },
            { label: `ריבית ועמלות (${span(months)})`, value: <Roll v={bal.total!} />, under: then ? <Diff v={bal.total! - then} of={then} /> : null },
          ]}
        />
        <BalloonTable key={openId} set={balSet!} open={bal.id} onPick={(d) => setBalAt(d.id)} costWord={`עלות (${span(months)})`} />
      </div>
      {foot(() => createBalloon(bal))}
    </div>
  ) : reverse && rv ? (
    <div className="op-mid" data-wide>
      <div className="op-scroll">
        <Head
          name="משכנתא הפוכה"
          facts={[pays(0), { label: "תקופה", value: "עד המכירה" }, { label: "סכום", value: <Nis v={rv.owed} /> }]}
        />
        <section className="op-givers" data-balloon aria-label="גופי המימון למשכנתא הפוכה">
          <table>
            <thead>
              <tr>
                <th>גוף מימון</th>
                <th>ריבית מ-</th>
                <th>עד</th>
                <th>סכום אפשרי</th>
              </tr>
            </thead>
            <tbody>
              {rvYes.map((l) => (
                <tr key={l.lender}>
                  <td>
                    <span className="op-who">
                      <Logo name={l.lender} size={28} />
                      {l.lender}
                    </span>
                  </td>
                  <td><Pc v={l.floor} d={1} /></td>
                  <td><Num>{l.ltv}%</Num> משווי הנכס</td>
                  <td>{profile.propertyValue ? <Nis v={(Number(profile.propertyValue) * l.ltv!) / 100} /> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  ) : null;

  /** Whoever began to work on the screen is not stopped by a summary. */
  const worked = () => void (asked.current = false);
  const answer = () => {
    // (The screen grows out of the window that asked. The mixes are being built since the last answer was typed: the mark is finished over that, and nobody waits for it.)
    asked.current = true;
    from.current = cutAt(".op-door > .op")?.replace("round 12px", "round 28px") ?? null;
    s.setStarted(true);
    setPrices(false);
    if (reduce || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // (By the clock and not by the end of an animation: one that is switched off never ends, and the cover would stay.)
    setTurn("in");
    window.setTimeout(() => setTurn((x) => (x ? "out" : x)), 460);
    window.setTimeout(() => setTurn(null), 460 + 680);
  };
  const screen = (
    <div
      ref={scrim}
      className="mx-scrim"
      data-covered={turn === "out" || undefined}
      style={from.current ? ({ "--mx-from": from.current } as React.CSSProperties) : undefined}
      onAnimationEnd={(e) => e.target === e.currentTarget && e.animationName === "mx-close" && arrived()}
    >
      <section ref={sheet} className="mx-sheet op" data-design="credis" role="dialog" aria-modal="true" aria-label="תמהיל אופטימלי" tabIndex={-1} data-ms={result ? Math.round(result.ms) : undefined} onPointerDownCapture={worked} onKeyDownCapture={worked}>
        <header className="op-top" inert={!!more || sum}>
          <h1>
            <CredisMark size={26} />
            <span>{clientName || "תמהיל אופטימלי"}</span>
          </h1>
          {/* (Said with the first answer: the report alone reads as sound where the payments against the income are not.) */}
          {!waits && <HealthKey health={health} waiting={!result?.health} fit={result?.bankFit ?? null} offers={usable.length > 0} balloon={facts} onLenders={halted || !result?.bankFit ? undefined : () => setPrices(true)} />}
          {!halted &&
            said
              .filter((f) => f.id !== "no-offer")
              .slice(0, 1)
              .map((f) => (
                <Pop key={f.id} label={f.title} warn start>
                  <p>
                    <Rich text={f.detail} />
                  </p>
                </Pop>
              ))}
          {!failed && !halted && tools}
          <button type="button" className="op-x" onClick={close} aria-label="סגירה">
            <X size={17} weight="bold" aria-hidden />
          </button>
        </header>
        <div className="op-deck" inert={!!more || sum}>
          <Today rows={rows} note={note} debts={debts} fate={fate} />
          {facts2}
        </div>
        {lifted.length > 0 && !halted && (
          <div className="op-over" role="status" inert={!!more || sum}>
            <Warning size={17} weight="fill" aria-hidden />
            <p>
              נבנה למרות {lifted.map((b) => b.title).join(", ")}. <Rich text={lifted[0].condition} />
            </p>
            <button type="button" className="op-link" onClick={() => set("override", false)}>
              ביטול
            </button>
          </div>
        )}
        <main className="op-main" inert={!!more || sum} data-one={failed || halted || undefined}>
          {failed ? (
            <section className="op-stop" role="status">
              <h2>לא ניתן לבנות תמהיל</h2>
              <p>
                <Rich text={s.failed!} />
              </p>
            </section>
          ) : halted ? (
            <section className="op-stop" role="status" aria-label="חסמים לאישור" aria-busy={s.stale || undefined}>
              <h2>{open.length + said.length === 1 ? "חסם לאישור" : "חסמים לאישור"}</h2>
              <ul>
                {[...said, ...open].map((b) => (
                  <li key={b.id}>
                    <b>{b.title}</b>
                    <span>
                      <Rich text={b.detail} />
                    </span>
                  </li>
                ))}
                {!said.length && !open.length && whyNone.slice(0, 1).map((x) => <li key={x}><Rich text={x} /></li>)}
              </ul>
              {health.route === "none" ? (
                <p>{health.means}</p>
              ) : (
                <div>
                  <Way k="balloon" />
                  {s.stale ? (
                    <button type="button" className="op-key" disabled>
                      בונה תמהילים
                    </button>
                  ) : profile.override ? (
                    <>
                      <span>גם אחרי העקיפה אין תמהיל שמלווה כזה רשאי לתת.</span>
                      <button type="button" className="op-key" data-plain onClick={() => set("override", false)}>
                        ביטול העקיפה
                      </button>
                    </>
                  ) : (
                    <button type="button" className="op-key" data-plain={!!carries || undefined} disabled={s.busy} onClick={() => set("override", true)}>
                      לבנות בכל זאת
                    </button>
                  )}
                  <label className="op-tier">
                    <span>מי מלווה</span>
                    <Select variant="input" ariaLabel="סוג המלווה" value={profile.tier} options={tierOptions} onChange={(v) => set("tier", v as ClientProfile["tier"])} minWidth={210} />
                  </label>
                </div>
              )}
            </section>
          ) : (
            <>
              <div className="op-side" data-kind={kind}>
                {tabs}
                {choice}
                {skeleton ? <Waiting /> : nothing ? null : <Options items={items} open={openId} onPick={(id) => (setPrices(false), kind === "balloon" ? (setBalKey(id), setBalAt(null)) : setPicked((x) => ({ ...x, [kind]: id })))} was={day.monthly} plain={unlike} busy={working} label={KIND[kind]} heads={kind === "balloon" ? ["החזר חודשי", "לפירעון בסוף"] : ["החזר חודשי", "תקופה ועלות"]} />}
              </div>
              {prices && result?.bankFit ? (
                <div className="op-panel op-prices">
                  <LendersPane
                    key={`${kind}${current?.onFreeProperty ? "-free" : ""}`}
                    fit={result.bankFit}
                    senior={result.senior}
                    product={kind === "balloon" ? "refi" : kind}
                    onFree={!!current?.onFreeProperty}
                    lien={bal ? bal.lien : current?.structure === "secondLien" || (kind === "consolidate" && current?.structure !== "firstLien") ? "second" : "first"}
                    onBack={() => setPrices(false)}
                    mixLender={current?.lender?.key}
                    mixBank={current?.onFreeProperty ? (bankOnFree(current) ? `bank:${bankOnFree(current)!.id}` : undefined) : current?.bankTo || current?.priceBank ? `bank:${current.bankTo?.id ?? current.priceBank}` : undefined}
                  />
                </div>
              ) : (
                <section className="op-panel" data-busy={working || undefined} data-none={nothing || undefined} aria-label={name || KIND[kind]}>
                  {skeleton ? (
                    <div className="op-build" data-wait role="status">
                      <Sign loop tone="light" size={104} />
                      <p>בונה תמהילים</p>
                    </div>
                  ) : nothing ? (
                    <div className="op-none">
                      <h2>{none.title}</h2>
                      {none.body && <p>{none.body}</p>}
                      <div>{none.keys}</div>
                      {kind === "balloon" && balSet && <BalloonTable set={balSet} open={null} onPick={() => {}} costWord="" />}
                    </div>
                  ) : (
                    <div key={current ? `mix${kind}` : bal ? "balloon" : "reverse"} className="op-swap">
                      {panel}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
        <AnimatePresence>
          {more && current && (
            <More
              p={current}
              name={name}
              onClose={() => setMore(false)}
              debts={debtLines(current)}
              headroom={s.headroom}
              higher={kind === "refi" && !inBounds}
              budget={profile.budget}
              onBudget={(v) => (setMore(false), set("budget", v))}
              onCut={(v) => (setMore(false), set("negotiated", v))}
              cutAt={profile.negotiated || 0}
              not={(inBounds ? bounded.filter((b) => !b.ok).map((b) => ({ name: nameOf(b.p.label), why: b.note })) : offered.filter((p) => p.status !== "ok" && kindOf(p) === kind).map((p) => ({ name: nameOf(p.label), why: p.note ?? "אין שיפור ממשי מול המצב היום" })))}
              yard={due ? "קו ההשוואה" : "היום"}
            />
          )}
        </AnimatePresence>
        <AnimatePresence>{sum && sumWays.length > 0 && <Summary name={clientName ?? ""} client={clientOf(health, { load, today: day, ways: outs, unlike, asks: cash, due: due ? due.total - cash : 0 })} day={sumDay} ways={sumWays} plain={unlike} busy={s.busy} onAdd={addWays} onOpen={openWay} onClose={() => setSum(false)} />}</AnimatePresence>
        {turn === "out" && (
          <div ref={cover} className="op-cover" aria-hidden>
            <Sign on={[true, true, true, true]} size={SIGN} />
          </div>
        )}
      </section>
    </div>
  );
  const body = (
    <div ref={host} className="lgr-vars" dir="rtl" hidden={!shown}>
      {asking ? (
        <div ref={door} className="op-door" data-turn={turn ?? undefined} onPointerDown={(e) => e.target === e.currentTarget && close()}>
          <section ref={sheet} className="mx-sheet op" data-design="credis" data-ask role="dialog" aria-modal="true" aria-label="נתונים לתמהיל אופטימלי" tabIndex={-1}>
            <Ask name={clientName ?? ""} profile={profile} onSet={(k: FactKey, v) => set(k, v)} onGo={answer} onClose={close} loans={hasLoans} mortgage={hasMortgage} landing={turn === "in"} />
          </section>
        </div>
      ) : (
        <>
          {turn === "out" && <div className="op-door" data-behind aria-hidden />}
          {screen}
        </>
      )}
    </div>
  );
  void setProfile;
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
