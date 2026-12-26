"use client";

// THE LINES A מחזור TOOK THE PLACE OF.
//
// In the table a group of new rows is one plate down the purpose column: its name once, on its first row, how many of today's lines it
// stands for, and along its edge those lines' own money by track. Resting on the plate brings up the lines themselves, lender by lender,
// closed by what they came to and by what stands in their place.
//
// The card listens on the table instead of living in it: a table of forty rows is not drawn again because the pointer rested on one.

import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ALL_PATH_IDS, PATH_LABEL, PATH_SHORT, TRACK_HEX, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { parseDate } from "@/app/aa115test/_102/lib/dates";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import { sayOver, sayPool, wordsOf, type RefiPool } from "@/app/aa115test/_102/lib/refi";
import { BankIcon } from "@/app/aa115test/_102/components/bankIcons";
import "./refi.css";

const whole = (l: ImportedLoan) => Math.round(Number(l.amount) || 0);
const total = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const n0 = (v: number) => Math.round(v).toLocaleString("he-IL");

/** A list of debts as its money by track, in the tracks' own order. */
export function byTrack(ls: ImportedLoan[]): { path: number; amount: number }[] {
  const per = new Map<number, number>();
  for (const l of ls) per.set(l.path_id, (per.get(l.path_id) ?? 0) + whole(l));
  return ALL_PATH_IDS.filter((p) => (per.get(p) ?? 0) > 0).map((p) => ({ path: p, amount: per.get(p)! }));
}

/**
 * The plate's edge on the k-th of its n rows: the same line of money cut where each row cuts it, so that it runs down the group whole.
 * null: nothing of today's went in (money raised only), and the edge is plain.
 */
export function edgeOf(lines: ImportedLoan[], k: number, n: number): string | null {
  const segs = byTrack(lines);
  const sum = total(segs.map((s) => s.amount));
  if (!sum) return null;
  let at = 0;
  const stops: string[] = [];
  for (const s of segs) {
    const [a, b] = [at / sum, (at + s.amount) / sum].map((x) => (x * n - k) * 100);
    at += s.amount;
    stops.push(`${TRACK_HEX[s.path]} ${a.toFixed(2)}% ${b.toFixed(2)}%`);
  }
  return `linear-gradient(to bottom, ${stops.join(", ")})`;
}

/** NEW MONEY: a part of the mix, in the shape of the logo's own part, with its word. */
export const NewMark = () => (
  <svg className="cr-new-i" viewBox="0 0 10 10" width="9" height="9" aria-hidden focusable="false">
    <path d="M10 0V10H0C0 4.48 4.48 0 10 0Z" fill="currentColor" />
  </svg>
);

/** Money by track, poured from the mix it was into the one it is. */
function Pour({ from, to, scale }: { from?: ImportedLoan[]; to: ImportedLoan[]; scale: number }) {
  const still = useReducedMotion();
  const [a, b] = [byTrack(from ?? to), byTrack(to)];
  const share = (xs: typeof a, p: number) => `${((xs.find((x) => x.path === p)?.amount ?? 0) / scale) * 100}%`;
  return (
    <span className="rf-band" title={b.map((x) => `${PATH_LABEL[x.path]} ₪${n0(x.amount)}`).join(", ")}>
      {ALL_PATH_IDS.filter((p) => a.some((x) => x.path === p) || b.some((x) => x.path === p)).map((p) => (
        <motion.i key={p} style={{ "--track": TRACK_HEX[p] } as React.CSSProperties} initial={{ width: from && !still ? share(a, p) : share(b, p) }} animate={{ width: share(b, p) }} transition={{ delay: 0.16, duration: 0.55, ease: [0.22, 1, 0.36, 1] }} />
      ))}
    </span>
  );
}

function Lines({ pool, payOf }: { pool: RefiPool; payOf: (l: ImportedLoan) => number }) {
  // lender by lender, the one owed the most first, and in each the larger debt first
  const groups = useMemo(() => {
    const by = new Map<string, ImportedLoan[]>();
    for (const l of pool.lines) {
      const k = l.source_bank ? lenderOf(l.source_bank).name : "";
      by.set(k, [...(by.get(k) ?? []), l]);
    }
    return Array.from(by, ([name, ls]) => ({ name, ls: [...ls].sort((x, y) => whole(y) - whole(x)), sum: total(ls.map(whole)) })).sort((x, y) => y.sum - x.sum);
  }, [pool]);
  const old = total(pool.lines.map(whole));
  const now = total(pool.rows.map(whole));
  const scale = Math.max(old, now) || 1;
  const words = wordsOf(pool.lines);
  const over = sayOver(pool);
  return (
    <table className="rf-table">
      <thead>
        <tr>
          <th>גוף מימון</th>
          <th>מסלול</th>
          <th>יתרה ₪</th>
          <th>ריבית %</th>
          <th>סיום</th>
          <th>החזר חודשי ₪</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((g) => (
          <Fragment key={g.name}>
            {g.ls.map((l, i) => {
              const end = parseDate(l.loan_end_date ?? l.end_date);
              const pay = payOf(l);
              return (
                <tr key={l.id} data-first={i === 0 || undefined}>
                  <td>
                    {i === 0 && (
                      <span className="rf-who">
                        {g.name ? <BankIcon source={l.source_bank} size={18} /> : null}
                        <span>{g.name || "—"}</span>
                      </span>
                    )}
                  </td>
                  <td>
                    <i className="rf-dot" style={{ background: TRACK_HEX[l.path_id] }} />
                    {PATH_SHORT[l.path_id] ?? "—"}
                  </td>
                  <td>{n0(whole(l))}</td>
                  <td>{Number(l.rate) ? Number(l.rate).toFixed(2) : "—"}</td>
                  <td>{end ? `${String(end.getMonth() + 1).padStart(2, "0")}/${end.getFullYear()}` : "—"}</td>
                  <td>{pay ? n0(pay) : "—"}</td>
                </tr>
              );
            })}
          </Fragment>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th colSpan={2}>{words.repaid}</th>
          <td>{n0(old)}</td>
          <td colSpan={2}>
            <Pour to={pool.lines} scale={scale} />
          </td>
          <td>{n0(total(pool.lines.map(payOf)))}</td>
        </tr>
        <tr data-now>
          <th colSpan={2}>
            <NewMark />
            {words.instead}, {pool.rows.length === 1 ? "מסלול חדש אחד" : `${pool.rows.length} מסלולים חדשים`}
            {over && <small>{over}</small>}
          </th>
          <td>{n0(now)}</td>
          <td colSpan={2}>
            <Pour from={pool.lines} to={pool.rows} scale={scale} />
          </td>
          <td>{n0(total(pool.rows.map(payOf)))}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** How long the pointer rests before the lines come up, and how soon after one card the next comes at once. */
const REST = 420;
const WARM = 260;
const GAP = 14;
const EDGE = 12;

type At = { run: string; pool: RefiPool; box: { left: number; top: number; bottom: number }; by: "pointer" | "keyboard" };

/**
 * The card of the plates in `grid`. A plate's cells carry data-rf (their run) and data-rf-pool (whose lines).
 * It is only looked at, so the pointer goes through it to the rows it lies on; where the list is longer than the window it can be
 * entered and scrolled.
 */
export default function RefiCards({ grid, pools, payOf }: { grid: RefObject<HTMLElement | null>; pools: Map<string, RefiPool>; payOf: (l: ImportedLoan) => number }) {
  const [at, setAt] = useState<At | null>(null);
  const id = useId();
  const still = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(Array.from(pools.values()).map((p) => [p.id, p])), [pools]);
  const live = useRef({ byId, at });
  live.current = { byId, at };
  /** Set by the listeners below, for the card's own pointer. */
  const hold = useRef<{ keep: () => void; leave: () => void; shut: () => void } | null>(null);

  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    let timer = 0;
    let closed = -1e9;
    /** The plate under the pointer, and one that was pressed and stays quiet until it is left. */
    let on: string | null = null;
    let quiet: string | null = null;
    const cells = (run: string) => Array.from(el.querySelectorAll<HTMLElement>("td[data-rf]")).filter((c) => c.dataset.rf === run);
    const open = (run: string, by: At["by"]) => {
      const own = cells(run);
      const pool = live.current.byId.get(own[0]?.dataset.rfPool ?? "");
      if (!pool?.lines.length || document.querySelector('[role="listbox"]')) return shut();
      const [a, b] = [own[0].getBoundingClientRect(), own[own.length - 1].getBoundingClientRect()];
      setAt({ run, pool, by, box: { left: a.left, top: a.top, bottom: b.bottom } });
    };
    const shut = () => {
      window.clearTimeout(timer);
      if (live.current.at) closed = performance.now();
      setAt(null);
    };
    const come = (run: string, by: At["by"]) => {
      window.clearTimeout(timer);
      if (live.current.at?.run === run) return;
      const warm = !!live.current.at || performance.now() - closed < WARM;
      timer = window.setTimeout(() => open(run, by), warm ? 0 : REST);
    };
    const go = () => {
      window.clearTimeout(timer);
      // (Entered, a card longer than the window stays: its own leaving comes here again.)
      timer = window.setTimeout(() => card.current?.matches("[data-long]:hover") || shut(), card.current?.dataset.long ? 220 : 60);
    };
    hold.current = { keep: () => window.clearTimeout(timer), leave: go, shut };
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const run = (e.target as Element).closest?.<HTMLElement>("td[data-rf]")?.dataset.rf ?? null;
      if (run === on) return;
      on = run;
      if (run !== quiet) quiet = null;
      if (run && run !== quiet) come(run, "pointer");
      else go();
    };
    const out = () => {
      on = quiet = null;
      go();
    };
    // a press is for the field under it, and its list needs the room
    const press = () => {
      quiet = on;
      shut();
    };
    const focus = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      const run = t.closest<HTMLElement>("td[data-rf]")?.dataset.rf;
      if (run && t.matches(":focus-visible")) come(run, "keyboard");
      else if (live.current.at?.by === "keyboard") shut();
    };
    const blur = (e: FocusEvent) => {
      if ((e.target as HTMLElement).closest("td[data-rf]")) shut();
    };
    const key = (e: KeyboardEvent) => {
      if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
      const up = live.current.at;
      const list = card.current?.dataset.long ? card.current.querySelector<HTMLElement>(".rf-scroll") : null;
      const by = { PageDown: 1, PageUp: -1, End: 99, Home: -99 }[e.key];
      if (up?.by === "keyboard" && list && by) {
        e.preventDefault();
        e.stopPropagation();
        list.scrollBy({ top: by * list.clientHeight * 0.8 });
        return;
      }
      // (The card is what Escape closes, and nothing under it.)
      if (up && e.key === "Escape") e.stopPropagation();
      shut();
    };
    // the page moved under the pointer: the plate it is on now is looked at anew
    const scroll = (e: Event) => {
      if (card.current?.contains(e.target as Node)) return;
      on = null;
      shut();
    };
    el.addEventListener("pointerover", over);
    el.addEventListener("pointerleave", out);
    el.addEventListener("focusin", focus);
    el.addEventListener("focusout", blur);
    el.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", shut);
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("pointerover", over);
      el.removeEventListener("pointerleave", out);
      el.removeEventListener("focusin", focus);
      el.removeEventListener("focusout", blur);
      el.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", shut);
    };
  }, [grid]);

  // The mix changed under an open card: its lines are not these any more.
  useEffect(() => setAt(null), [pools]);

  // The whole plate answers while its lines are up, and says whose they are.
  useEffect(() => {
    if (!at) return;
    const own = Array.from(grid.current?.querySelectorAll<HTMLElement>("td[data-rf]") ?? []).filter((c) => c.dataset.rf === at.run);
    const says = own.map((c) => c.querySelector("button")).filter((b): b is HTMLButtonElement => !!b);
    own.forEach((c) => c.setAttribute("data-lit", ""));
    says.forEach((b) => b.setAttribute("aria-describedby", id));
    return () => {
      own.forEach((c) => c.removeAttribute("data-lit"));
      says.forEach((b) => b.removeAttribute("aria-describedby"));
    };
  }, [at, grid, id]);

  // Beside the plate, level with it, and whole: moved up or down as far as the window needs, its point still on the plate.
  useLayoutEffect(() => {
    const c = card.current;
    if (!at || !c) return;
    const h = c.offsetHeight;
    const room = window.innerHeight;
    const mid = (Math.max(at.box.top, 0) + Math.min(at.box.bottom, room)) / 2;
    const top = Math.max(EDGE, Math.min(mid - h / 2, room - h - EDGE));
    c.style.top = `${top}px`;
    c.style.left = `${Math.max(EDGE, at.box.left - GAP - c.offsetWidth + 7)}px`;
    c.style.setProperty("--point", `${Math.max(26, Math.min(mid - top, h - 26))}px`);
    const list = c.querySelector<HTMLElement>(".rf-scroll");
    if (list && list.scrollHeight > list.clientHeight + 1) c.dataset.long = "1";
    else delete c.dataset.long;
  }, [at]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <AnimatePresence>
      {at && (
        <motion.div
          key={at.run}
          // (One card's leaving is not the next one's: each lets go of itself only.)
          ref={(n: HTMLDivElement | null) => {
            if (!n) return;
            card.current = n;
            return () => {
              if (card.current === n) card.current = null;
            };
          }}
          className="rf-card lgr-vars"
          dir="rtl"
          initial={still ? { opacity: 0 } : { opacity: 0, x: 10, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.09 } }}
          transition={{ duration: 0.22, ease: [0.2, 0.75, 0.25, 1] }}
          onPointerEnter={() => hold.current?.keep()}
          onPointerLeave={() => hold.current?.leave()}
          // a press is meant for the row under it; its own scrollbar is the one thing in it to press
          onPointerDown={(e) => (e.target as Element).classList.contains("rf-scroll") || hold.current?.shut()}
        >
          <div id={id} role="tooltip" className="rf-in">
            <p className="rf-say">{sayPool(at.pool)}</p>
            <div className="rf-scroll">
              <Lines pool={at.pool} payOf={payOf} />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
