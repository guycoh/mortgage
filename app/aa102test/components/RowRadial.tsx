"use client";

/**
 * ONE KEY, THREE ACTIONS — the clear sheet's row menu (/aa107test only).
 *
 * The other boards put three icons at the end of every row (שדות נוספים, לוח
 * סילוקין, מחיקה): three guesses per row, three targets in a 59px column. Here a
 * single round key opens a small dial. The three actions glide out of the key
 * along a short arc into the row, each with its name beside it, and fold back
 * into the key when you are done. The key is the dial in miniature: three dots
 * in the actions' hues on the same arc.
 *
 * Why an arc and not a list: a pie/radial layout puts every option at the same
 * distance from the pointer (Callahan et al., the pie-menu study; Fitts), so
 * none is "further down"; three items fit a 104° arc without crowding. It opens
 * toward the table because the key sits on the sheet's outer edge.
 *
 * Delete keeps the board's two-step rule: the first press arms it (red, "לחצו
 * שוב למחיקה"), the second deletes. Escape, a click outside, or any scroll
 * closes the dial and returns focus to the key; arrows move between items.
 * The dial is portalled (fixed, at the key's centre) so the table's overflow
 * never clips it, and carries .lgr-vars for the board's tokens.
 */

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Sliders, Table as TableIcon, Trash } from "@phosphor-icons/react";

const R = 60; // arc radius, px from the key's centre
const ITEMS = [
  { key: "settings", label: "שדות נוספים", Icon: Sliders, angle: -52 },
  { key: "schedule", label: "לוח סילוקין", Icon: TableIcon, angle: 0 },
  { key: "delete", label: "מחיקה", Icon: Trash, angle: 52 },
] as const;

const rad = (d: number) => (d * Math.PI) / 180;
const pos = (angle: number) => ({ x: Math.round(R * Math.cos(rad(angle))), y: Math.round(R * Math.sin(rad(angle))) });

/** The arc the items travel along, drawn in the key's own coordinates. */
const ARC = (() => {
  const a = pos(-52);
  const b = pos(52);
  return `M ${a.x} ${a.y} A ${R} ${R} 0 0 1 ${b.x} ${b.y}`;
})();

/** The key's glyph: the same arc at 7px, its centre 5.6px off the key's middle
 *  so the three dots sit centred in the disc. */
const G_R = 7;
const G_X = -5.6;
const dot = (d: number) => ({ x: G_X + G_R * Math.cos(rad(d)), y: G_R * Math.sin(rad(d)) });
const GLYPH_ARC = (() => {
  const a = dot(-52);
  const b = dot(52);
  return `M ${a.x.toFixed(2)} ${a.y.toFixed(2)} A ${G_R} ${G_R} 0 0 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
})();

/** One easing for the whole dial: a quick start that settles without overshoot. */
const OUT = [0.22, 1, 0.36, 1] as const;
const IN = [0.4, 0, 1, 1] as const;

export default function RowRadial({
  onSettings,
  onSchedule,
  onDelete,
}: {
  onSettings: (rect: DOMRect) => void;
  onSchedule: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  const [hot, setHot] = useState<number | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const key = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();

  const close = (refocus: boolean) => {
    setOpen(false);
    setArmed(false);
    setHot(null);
    if (refocus) key.current?.focus();
  };

  const byKeyboard = useRef(false);
  const toggle = (e: ReactMouseEvent) => {
    if (open) return close(true);
    // a keyboard press (Enter/Space) arrives as a click with detail 0: only then
    // does focus move into the dial; a pointer user keeps it on the key
    byKeyboard.current = e.detail === 0;
    const r = key.current!.getBoundingClientRect();
    setAt({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (key.current?.contains(t) || menu.current?.contains(t)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const i = items.current.findIndex((b) => b === document.activeElement);
        const n = ITEMS.length;
        const next = e.key === "ArrowDown" ? (i + 1 + n) % n : (i - 1 + n) % n;
        items.current[i < 0 ? 0 : next]?.focus();
      }
    };
    const onMove = () => close(false);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    const raf = requestAnimationFrame(() => {
      if (byKeyboard.current) items.current[0]?.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
    // close() only touches state setters and refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const act = (k: (typeof ITEMS)[number]["key"]) => {
    if (k === "settings") {
      const r = key.current!.getBoundingClientRect();
      close(false);
      onSettings(r);
    } else if (k === "schedule") {
      close(false);
      onSchedule();
    } else if (!armed) {
      setArmed(true);
    } else {
      close(false);
      onDelete();
    }
  };

  // ONE MOVE, NOT A BURST (owner, 2026-12-07: "the opening animation isn't
  // really smooth"). The discs travel out of the key on one tween with a short
  // stagger, the arc and the wash under them on the same curve, the names
  // after; nothing overshoots and nothing spins. Closing is quicker still.
  const open_ = reduce ? { duration: 0.12 } : { duration: 0.24, ease: OUT };

  return (
    <>
      <button
        ref={key}
        type="button"
        className="lgr-rr-key"
        data-open={open || undefined}
        aria-label="פעולות לשורה"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        {/* The dial in miniature: its three actions as three dots in their own
            hues, on the arc they open along. It says "this opens more" and
            shows what, before the first click. */}
        <svg className="lgr-rr-glyph" width="22" height="22" viewBox="-11 -11 22 22" aria-hidden="true">
          <g className="lgr-rr-glyph-arc">
            <path className="lgr-rr-glyph-line" d={GLYPH_ARC} />
            {ITEMS.map((it) => {
              const d = dot(it.angle);
              return <circle key={it.key} data-act={it.key} cx={d.x} cy={d.y} r={2.7} />;
            })}
          </g>
        </svg>
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && at && (
              <div
                ref={menu}
                className="lgr-vars lgr-rr"
                role="menu"
                aria-label="פעולות לשורה"
                style={{ left: at.x, top: at.y }}
              >
                <motion.div
                  className="lgr-rr-wash"
                  aria-hidden="true"
                  initial={{ opacity: 0, scale: reduce ? 1 : 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.12, ease: IN } }}
                  transition={open_}
                />
                <svg className="lgr-rr-arc" width={2 * R + 8} height={2 * R + 8} viewBox={`${-R - 4} ${-R - 4} ${2 * R + 8} ${2 * R + 8}`} aria-hidden="true">
                  <motion.path
                    d={ARC}
                    initial={{ pathLength: 0, opacity: 0 }}
                    animate={{ pathLength: 1, opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.1, ease: IN } }}
                    transition={reduce ? { duration: 0 } : { duration: 0.3, ease: OUT }}
                  />
                </svg>
                {ITEMS.map((it, i) => {
                  const p = pos(it.angle);
                  const danger = it.key === "delete";
                  const label = danger && armed ? "לחצו שוב למחיקה" : it.label;
                  return (
                    <motion.div
                      key={it.key}
                      className="lgr-rr-slot"
                      data-act={it.key}
                      data-hot={hot === i || undefined}
                      initial={reduce ? { ...p, opacity: 0 } : { x: p.x * 0.35, y: p.y * 0.35, scale: 0.6, opacity: 0 }}
                      animate={{ ...p, scale: 1, opacity: 1 }}
                      exit={
                        reduce
                          ? { opacity: 0, transition: { duration: 0.1 } }
                          : { x: p.x * 0.35, y: p.y * 0.35, scale: 0.6, opacity: 0, transition: { duration: 0.12, ease: IN } }
                      }
                      transition={reduce ? { duration: 0.12 } : { ...open_, delay: i * 0.03, opacity: { duration: 0.14, delay: i * 0.03 } }}
                    >
                      <motion.button
                        ref={(el) => {
                          items.current[i] = el;
                        }}
                        type="button"
                        role="menuitem"
                        className="lgr-rr-item"
                        data-danger={danger || undefined}
                        data-armed={(danger && armed) || undefined}
                        aria-label={label}
                        onClick={() => act(it.key)}
                        onPointerEnter={() => setHot(i)}
                        onPointerLeave={() => setHot((h) => (h === i ? null : h))}
                        onFocus={() => setHot(i)}
                        onBlur={() => setHot((h) => (h === i ? null : h))}
                        whileTap={reduce ? undefined : { scale: 0.94 }}
                        // lifted while it is the one in reach (its disc or its name under
                        // the pointer, or focus); armed delete shakes once, a "really?"
                        animate={{
                          scale: hot === i && !reduce ? 1.07 : 1,
                          x: danger && armed && !reduce ? [0, -3, 3, -2, 2, 0] : 0,
                        }}
                        transition={{ x: { duration: 0.36, ease: "easeOut" }, scale: { duration: 0.16, ease: OUT } }}
                      >
                        {/* under the pointer the icon fills */}
                        <span className="lgr-rr-icon">
                          <it.Icon size={21} weight={(danger && armed) || hot === i ? "fill" : "bold"} />
                        </span>
                      </motion.button>
                      <motion.span
                        className="lgr-rr-label"
                        data-danger={danger || undefined}
                        data-armed={(danger && armed) || undefined}
                        // the name is part of the key: it takes the same click and the same
                        // hover (keyboard users have the disc, which carries the name)
                        onClick={() => act(it.key)}
                        onPointerEnter={() => setHot(i)}
                        onPointerLeave={() => setHot((h) => (h === i ? null : h))}
                        initial={{ opacity: 0, x: reduce ? 0 : -6 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, transition: { duration: 0.08, ease: IN } }}
                        transition={{ duration: 0.2, ease: OUT, delay: reduce ? 0 : 0.1 + i * 0.03 }}
                        aria-hidden="true"
                      >
                        {label}
                      </motion.span>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
