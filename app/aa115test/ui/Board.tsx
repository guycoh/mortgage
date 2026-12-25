"use client";

// THE CREDIS BOARD (/aa111test, 2026-12-22).
//
// Same state, same table, same engines as the other boards: Simulator owns all
// of it and hands the pieces in. What changes is the order they are met in.
//
//   1  who          the client, their documents, what can be read from them
//   2  which mix    today and the proposals, and the optimizer
//   3  what it is   the payment, the sums, and the mix drawn as one band
//   4  one view     the debts, the comparison, the years ahead, the cards
//
// The old page stacked all four and ran 3,165px; here the first three fit above
// the table's first row and the fourth is chosen. Colour belongs to the money
// (tracks, debt families, better and worse); the tool itself is ink.

import { startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CaretDown, ChartBar, CircleNotch, Copy, DotsThreeVertical, FilePdf, PencilSimple, Plus, Stethoscope, Trash, UserFocus, X } from "@phosphor-icons/react";
import Bay, { type BayState } from "@/app/aa115test/_102/components/Bay";
import { BankIcon } from "@/app/aa115test/_102/components/bankIcons";
import Btn from "@/app/aa115test/_102/components/Btn";
import { PATH_LABEL, type ImportSummary, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { docEntries, householdNames } from "@/app/aa115test/_102/lib/docs";
import Assume from "./Assume";
import Flow from "./Flow";
import Intake, { useReading, type Reading } from "./Intake";
import Notice, { split, type Told } from "./Notice";
import OptimizeKey from "./OptimizeKey";
import Pass from "./Pass";
import Plate from "./Plate";
import Question, { type Asked } from "./Question";
import ToneKey from "./ToneKey";
import Upload from "./Upload";
import { Journey, JourneyContext, useJourney } from "./journey";
import "./font.css";
import "./credis.css";
import "./tabs.css";
import "./optimizer.css";
import "./table.css";
import "./keys.css";
import "./cards.css";
import "./windows.css";

export type BoardMix = { id: string; name: string; rows: number; base: boolean };
type View = "debts" | "compare" | "years" | "cards";

const TRAVEL = { type: "spring" as const, stiffness: 460, damping: 38 };
const COUNT: EffectTiming = { duration: 520, easing: "cubic-bezier(0.2, 0, 0, 1)" };

export type BoardProps = {
  brand: ReactNode;
  tools: ReactNode;
  lead: ReactNode;
  save: ReactNode;
  /** One of the other instruments is open: it takes the page under the bar. */
  other: ReactNode;

  /** A question it has to ask, and the news it has to tell. */
  asked: Asked | null;
  notice: { kind: "ok" | "err" | "note"; text: string; n?: number } | null;
  onNotice: () => void;

  ready: boolean;
  /** Nothing on any mix yet: the page asks for the documents. */
  blank: boolean;
  client: string;
  reports: ImportSummary[];
  /** Documents already read are still on their way onto the board (a forecast is fetched, or the board has a question). */
  importing?: boolean;
  readings: ReactNode;
  onImport: (s: ImportSummary) => void;
  onReset: () => void;
  onOpenDoc: (i: number) => void;

  mixes: BoardMix[];
  activeId: string | null;
  masterId: string | null;
  onPick: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onAdd: () => void;
  onOptimize: () => void;
  canOptimize: boolean;

  /** The active mix's owed rows, and today's when the mix is a proposal. */
  rows: ImportedLoan[];
  today: ImportedLoan[] | null;
  todayMonthly: number;
  totals: { amount: number; monthly: number; interest: number; perShekel: number | null };

  inflation: number;
  onInflation: (v: number) => void;
  discount: number;
  onDiscount: (v: number) => void;
  forecast: { on: boolean; label: string; onToggle: (on: boolean) => void; onOpen?: () => void };

  table: (slot: HTMLElement | null) => ReactNode;
  comparison: ReactNode;
  timeline: ReactNode;
  cards: ReactNode;
  cardCount: number;
};

/* ------------------------------------------------------------------ pieces */

/** A figure that counts to its new value; a dash while there is nothing. On a
 *  new board it stands at zero until the debts have landed, then counts up. */
function Figure({ value, digits = 0, empty }: { value: number | null; digits?: number; empty: boolean }) {
  const hold = useJourney((m) => m.first && (m.phase === "air" || m.phase === "fly"));
  const shown = hold ? 0 : (value ?? 0);
  return (
    <span className="cr-num" data-empty={empty || !value || hold || undefined}>
      <span className="cr-cur">₪</span>
      <NumberFlow
        value={digits ? shown : Math.round(shown)}
        locales="he-IL"
        format={digits ? { minimumFractionDigits: digits, maximumFractionDigits: digits } : undefined}
        spinTiming={COUNT}
        transformTiming={COUNT}
      />
    </span>
  );
}

/** "ישראל וישראלה ישראלי" */
function household(reports: ImportSummary[], fallback: string): string {
  const names = householdNames(reports);
  if (!names.length) return fallback || "לקוח חדש";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ו${names[1]}`;
  return `${names[0]}, ${names[1]} ועוד ${names.length - 2}`;
}

const TRACKS = [1, 2, 3, 4, 5];

/* ------------------------------------------------------------ the empty band */
/** The five tracks a mortgage can be cut into, not yet filled. It stands where
 *  the band will, until the first debts are on it. */
function Ghost({ empty }: { empty: boolean }) {
  const waits = useJourney((m) => m.first && m.phase !== null);
  if (!empty && !waits) return null;
  return (
    <div className="cr-ghost" aria-hidden>
      {TRACKS.map((t) => (
        <span key={t} style={{ "--track": `var(--t${t})` } as React.CSSProperties}>
          {PATH_LABEL[t]}
        </span>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- documents */
function Documents({ reports, bay, onOpen }: { reports: ImportSummary[]; bay: BayState; onOpen: (i: number) => void }) {
  const docs = docEntries(reports);
  const people = householdNames(reports).length;
  return (
    <ul className="cr-docs">
      {docs.map((d, i) => (
        <li key={i}>
          <button type="button" className="cr-doc" onClick={() => onOpen(d.doc)} disabled={!reports[d.doc]?.file} title={d.fileName}>
            {d.kind === "bank" && <BankIcon source={d.lender} size={16} />}
            <span>{d.kind === "credit" ? "חיווי אשראי" : d.title}</span>
            {d.kind === "credit" && people > 1 && <span>{d.title}</span>}
            <time>{d.date}</time>
          </button>
        </li>
      ))}
      <li>
        <button type="button" className="cr-doc" data-add onClick={bay.pick} disabled={bay.busy} aria-busy={bay.busy}>
          {bay.busy ? <CircleNotch size={14} weight="bold" className="animate-spin" /> : <Plus size={15} weight="bold" />}
          {bay.busy ? "קורא מסמך" : "הוספת מסמך"}
        </button>
      </li>
    </ul>
  );
}

/* ------------------------------------------------------------------- mixes */
/** The tab answers at once and the board follows: a mix is a table of thirty
 *  rows to draw, and the ground under the chosen word must not wait for it. */
function useAim<T>(at: T, go: (to: T) => void): [T, (to: T) => void] {
  const [aim, setAim] = useState(at);
  const [was, setWas] = useState(at);
  if (was !== at) {
    setWas(at);
    setAim(at);
  }
  return [
    aim,
    (to) => {
      setAim(to);
      startTransition(() => go(to));
    },
  ];
}

function MixTabs(p: BoardProps) {
  const [aim, pick] = useAim(p.activeId, (id) => id && p.onPick(id));
  const still = useReducedMotion();
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  // As many tabs as the row holds with their names readable: today, the open mix, and the rest in their order. Those past the room are
  // under one key at the end, by their whole names. (Twelve names of three letters ran over the optimizer's key and took its presses.)
  const row = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const read = () => setWide(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [list, setList] = useState(false);
  const wideOf = (m: BoardProps["mixes"][number]) => Math.min(300, (m.id === aim || m.base ? 70 : 42) + 9.2 * (m.base ? m.name.split("·")[0].trim() : m.name).length);
  const space = wide - 2 * 28 - 216 - 62;
  /** At their full size the names and the key of an empty mix would not fit: they stand closer before one is folded away. */
  const tight = wide > 0 && p.mixes.reduce((a, m) => a + 63 + 10.6 * (m.base ? m.name.split("·")[0].trim() : m.name).length, 0) > wide - 2 * 28 - 216 - 134;
  const shown = useMemo(() => {
    if (!wide || p.mixes.reduce((a, m) => a + wideOf(m), 0) <= space) return p.mixes;
    let left = space - 104 - p.mixes.filter((m) => m.base || m.id === aim).reduce((a, m) => a + wideOf(m), 0);
    return p.mixes.filter((m) => {
      if (m.base || m.id === aim) return true;
      left -= wideOf(m);
      return left >= 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.mixes, aim, wide]);
  const rest = p.mixes.filter((m) => !shown.includes(m));

  useEffect(() => {
    if (!menu && !list) return;
    const off = (e: KeyboardEvent) => e.key === "Escape" && (setMenu(null), setList(false));
    window.addEventListener("keydown", off);
    return () => window.removeEventListener("keydown", off);
  }, [menu, list]);

  const step = (id: string, by: number) => {
    const i = shown.findIndex((m) => m.id === id);
    const next = shown[(i + by + shown.length) % shown.length];
    pick(next.id);
    refs.current.get(next.id)?.focus();
  };

  return (
    <div className="cr-mixes" ref={row} data-tight={tight || undefined}>
      <div className="cr-mix-tabs" role="tablist" aria-label="תמהילים">
        <Plate at={aim} bleed live={editing !== null && editing === aim} />
        {/* the tabs the page opens with are already there; only a new one arrives */}
        <AnimatePresence initial={false}>
        {shown.map((m) => {
          const on = m.id === aim;
          // the client is already the page's title
          const label = m.base ? m.name.split("·")[0].trim() : m.name;
          return (
            <motion.div
              key={m.id}
              layout="position"
              className="cr-mix-tab"
              data-on={on || undefined}
              data-base={m.base || undefined}
              style={{ "--ch": Math.min(label.length, 9) } as React.CSSProperties}
              initial={still ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={still ? { duration: 0 } : TRAVEL}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(m.id);
              }}
            >
              {editing === m.id ? (
                <input
                  autoFocus
                  className="cr-mix-name"
                  value={m.name}
                  aria-label="שם התמהיל"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => p.onRename(m.id, e.target.value)}
                  onBlur={() => setEditing(null)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && setEditing(null)}
                />
              ) : (
                <button
                  type="button"
                  role="tab"
                  ref={(el) => {
                    if (el) refs.current.set(m.id, el);
                    else refs.current.delete(m.id);
                  }}
                  aria-selected={on}
                  tabIndex={on ? 0 : -1}
                  title={m.name}
                  onClick={() => pick(m.id)}
                  onDoubleClick={() => setEditing(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft") step(m.id, 1);
                    else if (e.key === "ArrowRight") step(m.id, -1);
                    else if (e.key === "F2") setEditing(m.id);
                    else return;
                    e.preventDefault();
                  }}
                >
                  <span className="cr-mix-label" data-text={label}>
                    {label}
                  </span>
                </button>
              )}
              <button
                type="button"
                className="cr-mix-more"
                aria-label={`פעולות על ${m.name}`}
                aria-expanded={menu === m.id}
                onClick={() => setMenu(menu === m.id ? null : m.id)}
              >
                <DotsThreeVertical size={18} weight="bold" />
              </button>
              <AnimatePresence>
                {menu === m.id && (
                  <>
                    <div className="cr-veil" onClick={() => setMenu(null)} onContextMenu={(e) => (e.preventDefault(), setMenu(null))} />
                    <motion.div
                      className="cr-menu"
                      role="menu"
                      initial={{ opacity: 0, y: -6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.1 } }}
                      transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
                    >
                      <button type="button" role="menuitem" onClick={() => (setEditing(m.id), setMenu(null))}>
                        <PencilSimple size={16} /> שינוי שם
                      </button>
                      <button type="button" role="menuitem" onClick={() => (setMenu(null), p.onDuplicate(m.id))}>
                        <Copy size={16} /> שכפול
                      </button>
                      {!m.base && (
                        <button type="button" role="menuitem" data-danger onClick={() => (setMenu(null), p.onDelete(m.id))}>
                          <Trash size={16} /> מחיקה
                        </button>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>
      {rest.length > 0 && (
        <div className="cr-mix-rest">
          <button type="button" aria-haspopup="menu" aria-expanded={list} onClick={() => setList((v) => !v)}>
            עוד {rest.length}
            <CaretDown size={12} weight="bold" aria-hidden />
          </button>
          <AnimatePresence>
            {list && (
              <>
                <div className="cr-veil" onClick={() => setList(false)} />
                <motion.div className="cr-menu" role="menu" aria-label="שאר התמהילים" initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}>
                  {rest.map((m) => (
                    <button key={m.id} type="button" role="menuitem" onClick={() => (setList(false), pick(m.id))}>
                      {m.name}
                    </button>
                  ))}
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </div>
      )}
      <button type="button" className="cr-mix-add" title="תמהיל ריק" aria-label="תמהיל ריק" onClick={p.onAdd}>
        <Plus size={15} weight="bold" /> תמהיל ריק
      </button>
      <OptimizeKey onClick={p.onOptimize} disabled={!p.canOptimize} />
    </div>
  );
}

/* ------------------------------------------------------------------- views */
function ViewTabs({ views, at, onShow }: { views: { id: View; label: string; n?: number }[]; at: View; onShow: (v: View) => void }) {
  const [aim, pick] = useAim(at, onShow);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div className="cr-views" role="tablist" aria-label="תצוגות">
      <Plate at={aim} bleed />
      {views.map((v, i) => (
        <button
          key={v.id}
          ref={(el) => {
            tabs.current[i] = el;
          }}
          type="button"
          role="tab"
          aria-selected={aim === v.id}
          tabIndex={aim === v.id ? 0 : -1}
          onClick={() => pick(v.id)}
          onKeyDown={(e) => {
            const by = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            const n = (i + by + views.length) % views.length;
            pick(views[n].id);
            tabs.current[n]?.focus();
          }}
        >
          <span className="cr-tab-t" data-text={v.label}>
            {v.label}
          </span>
          {v.n !== undefined && <b>{v.n}</b>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------- the first landing */
/** The client, the mixes and the figures. The first documents land here as one
 *  movement (Intake): the band waits for the debts, and the figures count up as
 *  they arrive. Its children are not drawn again for it. */
function Stage({ children }: { children: ReactNode }) {
  const hold = useJourney((m) => m.first && m.phase !== null);
  return (
    <div className="cr-stage" data-hold={hold || undefined}>
      {children}
    </div>
  );
}

/** The rows follow the debts in. Written straight on the sheet: the table under
 *  it is the heaviest thing on the board. */
function useFollow(sheet: React.RefObject<HTMLElement | null>) {
  const journey = useContext(JourneyContext);
  useLayoutEffect(() => {
    let id = 0;
    const tell = () => {
      const { phase, first } = journey.get();
      const el = sheet.current;
      if (!el || !first) return;
      clearTimeout(id);
      if (phase === "air" || phase === "fly") el.dataset.rows = "wait";
      else if (el.dataset.rows) {
        el.dataset.rows = "in";
        id = window.setTimeout(() => delete el.dataset.rows, 1100);
      }
    };
    tell();
    const off = journey.on(tell);
    return () => {
      off();
      clearTimeout(id);
    };
  }, [journey, sheet]);
}

/** What can be read from a document, before there is one. */
function Waiting() {
  return (
    <span className="v5-join" role="group" aria-label="קריאות המסמך">
      {(
        [
          ["סיכום ללקוח", UserFocus],
          ["ניתוח חיווי", Stethoscope],
          ["מפת עלויות", ChartBar],
          ["צפייה במסמך", FilePdf],
        ] as const
      ).map(([label, Icon]) => (
        <button key={label} type="button" className="lgr-btn lgr-btn-sm" data-role="read" disabled title="נפתח אחרי העלאת מסמך">
          <Icon size={18} weight="duotone" />
          {label}
        </button>
      ))}
    </span>
  );
}

/** The bar over the table keeps its tools in one row: they give way a step at a time until they fit (keys.css, data-fit). */
function useFit(slot: HTMLElement | null) {
  useLayoutEffect(() => {
    const bar = slot?.closest<HTMLElement>(".cr-viewbar");
    if (!slot || !bar) return;
    const fit = () => {
      if (slot.hidden) return;
      for (let n = 0; n <= 5; n++) {
        bar.dataset.fit = String(n);
        const wide = Array.from(slot.children).map((x) => (x as HTMLElement).offsetWidth).filter(Boolean);
        if (wide.reduce((s, w) => s + w + 10, 0) + 6 <= slot.clientWidth) return;
      }
    };
    fit();
    const size = new ResizeObserver(fit);
    const watch = () => {
      size.disconnect();
      size.observe(bar);
      for (const x of [...Array.from(bar.children), ...Array.from(slot.children)]) size.observe(x);
    };
    watch();
    const kids = new MutationObserver(() => (watch(), fit()));
    kids.observe(bar, { childList: true });
    kids.observe(slot, { childList: true, subtree: true });
    return () => {
      size.disconnect();
      kids.disconnect();
    };
  }, [slot]);
}

/* -------------------------------------------------------------------- desk */
function Desk({ bay, open, onManual, onLift, ...p }: BoardProps & { bay: BayState; open: boolean; onManual: () => void; onLift: (on: boolean) => void }) {
  const [view, setView] = useState<View>("debts");
  const [turned, setTurned] = useState(false);
  const [pinned, setPinned] = useState<number | null>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [stuck, setStuck] = useState(false);
  const edge = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  useFollow(sheet);
  useFit(slot);

  // The empty board has every key in its place. What needs rows waits for them;
  // adding a row by hand opens the table under the upload area.
  useEffect(() => {
    if (!open || !slot) return;
    slot.addEventListener("click", onManual);
    return () => slot.removeEventListener("click", onManual);
  }, [open, slot, onManual]);
  useEffect(() => void slot?.querySelector(".v5-sheet-tools")?.toggleAttribute("inert", open));
  useEffect(() => {
    if (open) setView("debts");
  }, [open]);

  const active = p.mixes.find((m) => m.id === p.activeId);
  const empty = !p.totals.amount && !p.totals.monthly;
  const pin = pinned !== null && p.rows.some((l) => l.path_id === pinned) ? pinned : null;

  // The bar over the table stays on screen; once the figures have scrolled away
  // it carries the one that changes as rows are edited.
  useEffect(() => {
    const el = edge.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (pin === null) return;
    const off = (e: KeyboardEvent) => e.key === "Escape" && setPinned(null);
    window.addEventListener("keydown", off);
    return () => window.removeEventListener("keydown", off);
  }, [pin]);

  const views: { id: View; label: string; n?: number }[] = [
    { id: "debts", label: "התחייבויות", n: open ? undefined : active?.rows },
    { id: "compare", label: "השוואה" },
    { id: "years", label: "לאורך השנים" },
    ...(p.cards ? [{ id: "cards" as const, label: "כרטיסי אשראי", n: p.cardCount }] : []),
  ];
  const at = views.some((v) => v.id === view) ? view : "debts";

  const show = (v: View) => {
    setView(v);
    setTurned(true);
    // from deep in the table the next view would open below its own top
    if (stuck) sheet.current?.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  };

  const pick = (path: number) => {
    const next = pin === path ? null : path;
    setPinned(next);
    if (next === null) return;
    if (at !== "debts") setView("debts");
    requestAnimationFrame(() => {
      const rows = Array.from(document.querySelectorAll<HTMLElement>(`.cr-view .lgr-row[data-path="${next}"]`));
      const seen = rows.some((r) => {
        const b = r.getBoundingClientRect();
        return b.top > 120 && b.bottom < window.innerHeight;
      });
      if (rows[0] && !seen) rows[0].scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    });
  };

  const gap = p.today ? Math.round(p.totals.monthly) - Math.round(p.todayMonthly) : 0;

  return (
    <>
      <Stage>
        <div className="cr-desk">
        <section className="cr-who">
          <div className="cr-who-main">
            <h1 title={p.client}>{household(p.reports, p.client)}</h1>
            {!open && <Documents reports={p.reports} bay={bay} onOpen={p.onOpenDoc} />}
          </div>
          <div className="cr-readings">
            {p.reports.length > 0 ? p.readings : <Waiting />}
            {p.reports.length > 0 && (
              <button type="button" className="cr-reset" onClick={p.onReset}>
                איפוס
              </button>
            )}
          </div>
        </section>

        <MixTabs {...p} />
        </div>

        <section className="cr-figs" aria-label="סיכום התמהיל">
          <div className="cr-fig" data-hero>
            <span>החזר חודשי</span>
            <div className="cr-hero-line">
              <Figure value={p.totals.monthly} empty={empty} />
              <AnimatePresence initial={false}>
                {p.today && gap !== 0 && !empty && p.todayMonthly > 0 && (
                  <motion.span
                    key="gap"
                    className="cr-gap"
                    data-better={gap < 0 || undefined}
                    initial={{ opacity: 0, x: 8 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.1 } }}
                    transition={{ duration: 0.28, delay: 0.18, ease: [0.2, 0, 0, 1] }}
                  >
                    <NumberFlow value={Math.abs(gap)} locales="he-IL" prefix="₪" spinTiming={COUNT} transformTiming={COUNT} />
                    {gap < 0 ? " פחות מהיום" : " יותר מהיום"}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          </div>
          <div className="cr-fig">
            <span>סכום התמהיל</span>
            <Figure value={p.totals.amount} empty={empty} />
          </div>
          <div className="cr-fig">
            <span>סה״כ ריבית</span>
            <Figure value={p.totals.interest} empty={empty} />
          </div>
          <div className="cr-fig">
            <span>החזר לשקל</span>
            <Figure value={p.totals.perShekel} digits={2} empty={empty} />
          </div>
        </section>

        <div className="cr-seat" data-empty={!p.totals.amount || undefined}>
          <Flow rows={p.rows} today={p.today} pinned={pin} onPick={pick} id={p.activeId ?? ""} />
          <Ghost empty={!p.totals.amount} />
        </div>
      </Stage>

      <div ref={edge} className="cr-edge" />
      <Pass id={p.activeId} ids={p.mixes.map((m) => m.id)} sheet={sheet} />
      <div ref={sheet} className="cr-sheet" data-blank={open || undefined}>
        <div className="cr-viewbar" data-blank={open || undefined} data-stuck={stuck || undefined} data-pinned={pin !== null || undefined}>
          <ViewTabs views={views} at={at} onShow={show} />
          <AnimatePresence initial={false}>
            {stuck && !empty && (
              <motion.div
                key="held"
                className="cr-held"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6, transition: { duration: 0.1 } }}
                transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
              >
                <span>{active?.base ? active.name.split("·")[0].trim() : active?.name}</span>
                <Figure value={p.totals.monthly} empty={empty} />
              </motion.div>
            )}
            {pin !== null && at === "debts" && stuck && (
              <motion.button
                key="pin"
                type="button"
                className="cr-pin"
                style={{ "--track": `var(--t${pin})` } as React.CSSProperties}
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.1 } }}
                transition={TRAVEL}
                onClick={() => setPinned(null)}
                aria-label={`הסרת הסימון של ${PATH_LABEL[pin]}`}
              >
                {PATH_LABEL[pin]}
                <X size={12} weight="bold" />
              </motion.button>
            )}
          </AnimatePresence>
          <div ref={setSlot} className="cr-slot" hidden={at !== "debts"} />
        </div>

        <div key={at} className="cr-view lgr-board" data-view={at} data-in={turned || undefined} data-pin={at === "debts" && pin !== null ? pin : undefined}>
          {at === "debts" ? (
            p.ready && p.table(slot)
          ) : open ? null : at === "years" ? (
            p.timeline
          ) : at === "cards" ? (
            p.cards
          ) : p.mixes.length > 1 ? (
            p.comparison
          ) : (
            <div className="cr-none">
              <h2>אין עדיין תמהיל להשוות אליו</h2>
              <div>
                <OptimizeKey onClick={p.onOptimize} disabled={!p.canOptimize} />
                <Btn className="cr-key" onClick={() => p.activeId && p.onDuplicate(p.activeId)}>
                  שכפול התמהיל הזה
                </Btn>
              </div>
            </div>
          )}
        </div>
        <Upload open={open} bay={bay} headed={at === "debts"} onManual={onManual} onLift={onLift} />
      </div>
    </>
  );
}

/** The board's own news. */
const news = (p: BoardProps): Told | null => p.notice && { ...split(p.notice.text), tone: p.notice.kind, ttl: p.notice.kind === "err" ? 7000 : 4200, onClose: p.onNotice };

/* ------------------------------------------------------------------- board */
/** The page under the bar: the board, and the document on its way to it. */
function Main({ p, bay, start, reading, onManual }: { p: BoardProps; bay: BayState; start: boolean; reading: Reading | null; onManual: () => void }) {
  const [lift, setLift] = useState(false);
  // documents are the client's own debts, so they are weighed against today's
  const owed = p.today ?? p.rows;
  const { trouble, pick, clearError } = bay;
  // a question ends what was being said
  const asking = !!p.asked;
  useEffect(() => {
    if (asking) clearError();
  }, [asking]); // clearError is the bay's own setter
  const told: Told | null = p.asked
    ? null
    : trouble
    ? { tone: "err", title: trouble.title, lines: trouble.lines, act: trouble.retry ? { label: "בחירת קובץ אחר", go: () => (clearError(), pick()) } : undefined, onClose: clearError }
    : news(p);
  return (
    <Ground start={start} armed={bay.armed}>
      {(p.ready || start) && <Desk {...p} bay={bay} open={start} onManual={onManual} onLift={setLift} />}
      <Veil start={start} armed={bay.armed} />
      <Intake start={start} armed={bay.armed} busy={bay.busy || !!p.importing} rejects={bay.rejects} reading={reading} rows={owed} found={p.mixes.find((m) => m.base)?.rows ?? owed.length} documents={p.reports.length} lift={lift && start} />
      <Notice told={told} again={trouble ? bay.rejects : (p.notice?.n ?? 0) + 1000} />
    </Ground>
  );
}

function Ground({ start, armed, children }: { start: boolean; armed: boolean; children: ReactNode }) {
  const read = useJourney((m) => m.phase === "air" && !m.first);
  return (
    <main className="cr-main" data-file={armed || undefined} data-veil={(!start && (armed || read)) || undefined}>
      {children}
    </main>
  );
}

/** A document over a working board. */
function Veil({ start, armed }: { start: boolean; armed: boolean }) {
  const phase = useJourney((m) => m.phase);
  const first = useJourney((m) => m.first);
  const on = !start && !(first && phase) && (armed || phase === "air");
  return (
    <AnimatePresence>
      {on && (
        <motion.div key="veil" className="cr-drop" exit={{ opacity: 0 }} transition={{ duration: 0.26 }}>
          {armed && !phase ? "שחררו כדי להוסיף את המסמך" : null}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Until the page has its first mix it shows the one it is about to have. */
const FIRST: BoardMix[] = [{ id: "", name: "משכנתא נוכחית", rows: 0, base: true }];

export default function Board(given: BoardProps) {
  const p = given.mixes.length ? given : { ...given, mixes: FIRST, activeId: "" };
  const [manual, setManual] = useState(false);
  const byHand = useCallback(() => setManual(true), []);
  const [reading, onRead] = useReading();
  const [journey] = useState(() => new Journey());

  // The dialogs and menus are portalled to <body>, outside the board's root, so
  // the palette and the typeface are declared on the document while it is open.
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.design = "credis";
    // the scrollbar's width, which its place keeps while a window is open
    const bar = () => document.body.style.overflow !== "hidden" && html.style.setProperty("--sbw", `${window.innerWidth - Math.round(document.body.getBoundingClientRect().width)}px`);
    bar();
    window.addEventListener("resize", bar);
    return () => {
      window.removeEventListener("resize", bar);
      html.style.removeProperty("--sbw");
      delete html.dataset.design;
    };
  }, []);

  // a reset gives the page back to the documents
  const had = useRef(false);
  useEffect(() => {
    if (had.current && !p.reports.length) setManual(false);
    had.current = p.reports.length > 0;
  }, [p.reports.length]);

  const start = p.blank && !manual;

  return (
    <div className="cr">
      <header className="cr-top">
        <div className="cr-brand">
          <ToneKey>{p.brand}</ToneKey>
        </div>
        {p.tools}
        <div className="cr-top-end">
          {p.lead}
          {p.save}
          {!p.other && <Assume inflation={p.inflation} onInflation={p.onInflation} discount={p.discount} onDiscount={p.onDiscount} forecast={p.forecast} />}
        </div>
      </header>
      {p.other ? (
        <div className="cr-other">
          {p.other}
          <Notice told={news(p)} again={p.notice?.n} />
        </div>
      ) : (
        <Bay
          mixId={p.masterId ?? ""}
          reports={p.reports}
          onImport={(s) => {
            // documents say what the client owes today, so they land there
            if (p.masterId && p.masterId !== p.activeId) p.onPick(p.masterId);
            p.onImport(s);
          }}
          onClear={p.onReset}
          onRead={(e) => {
            // a new document: what was said about the last one is over
            if (e.at === undefined) p.onNotice();
            onRead(e);
          }}
          render={(bay) => (
            <JourneyContext.Provider value={journey}>
              <Main p={p} bay={bay} start={start} reading={reading} onManual={byHand} />
            </JourneyContext.Provider>
          )}
        />
      )}
      <Question asked={p.asked} />
    </div>
  );
}
