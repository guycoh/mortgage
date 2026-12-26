"use client";

// WHAT CAN BE DONE WITH A ROW, behind the logo at its end.
//
// The mark is a mix's four parts that make a C, and the C is open towards the table: pressed, the row's actions come out of its mouth
// along the row they are for, on one plate of the page's deep colour. Nothing but that row's own end is covered, so there is no asking
// which row it is. Taking the row away is asked on the same plate, in the actions' place.
//
// At rest the marks are drawn in the page's paper, twenty of them under one another are a margin and not a crowd; the row that is
// reached for has its own in colour.

import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent as Press } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ListChecks, Sliders, Trash } from "@phosphor-icons/react";
import { BOX, PAINT, PARTS } from "../brand/Credis";
import "./rowkey.css";

const OUT = [0.16, 1, 0.3, 1] as const;

const Mark = () => (
  <svg className="rk-mark" viewBox={`0 0 ${BOX.w} ${BOX.h}`} aria-hidden focusable="false">
    {PAINT.map((i) => (
      <path key={i} data-part={PARTS[i].id} d={PARTS[i].under} />
    ))}
  </svg>
);

type Act = "schedule" | "settings" | "delete";
/** From the mark outwards; what cannot be taken back is the farthest. */
const ACTS: { key: Act; label: string; Icon: typeof Trash }[] = [
  { key: "schedule", label: "לוח סילוקין", Icon: ListChecks },
  { key: "settings", label: "שדות נוספים", Icon: Sliders },
  { key: "delete", label: "מחיקה", Icon: Trash },
];

export default function RowKey({
  what,
  onSettings,
  onSchedule,
  onDelete,
}: {
  /** What the row is, as the question names it. */
  what: "loan" | "track";
  onSettings: (rect: DOMRect) => void;
  onSchedule: () => void;
  onDelete: () => void;
}) {
  const [at, setAt] = useState<{ x: number; y: number; size: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [hot, setHot] = useState<number | null>(null);
  const [wide, setWide] = useState(0);
  const [glow, setGlow] = useState<{ x: number; w: number } | null>(null);
  const key = useRef<HTMLButtonElement>(null);
  const plate = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  /** When what is on the plate last changed: a second press of a double one is not meant for what came under it. */
  const turned = useRef(0);
  const still = useReducedMotion();
  const id = useId();

  const close = (back: boolean) => {
    setAt(null);
    setAsking(false);
    setHot(null);
    if (back) key.current?.focus({ preventScroll: true });
  };
  const open = (e: Press) => {
    // (The second press of a double one may still reach the key itself.)
    if (at) return early(e) ? undefined : close(true);
    // (A press of the keyboard comes as a click with no pointer in it: only then does the focus go onto the plate.)
    keyboard.current = e.detail === 0;
    const r = key.current!.getBoundingClientRect();
    turned.current = performance.now();
    setAt({ x: r.left, y: r.top + r.height / 2, size: r.width });
  };
  // (By when it was pressed, and not by when a busy computer comes to it.)
  const early = (e: Press) => e.detail > 1 || e.timeStamp - turned.current < 300;

  const buttons = () => Array.from(pane.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);

  // The plate is as wide as what is on it, and the light on it lies under the one in reach.
  useLayoutEffect(() => {
    if (at && pane.current) setWide(pane.current.offsetWidth);
  }, [at, asking]);
  useLayoutEffect(() => {
    const b = hot === null || asking ? null : buttons()[hot];
    if (b) setGlow({ x: b.offsetLeft, w: b.offsetWidth });
  }, [hot, asking]);

  useEffect(() => {
    if (!at || !keyboard.current) return;
    // (On the question too the first is the one that loses nothing.)
    const f = requestAnimationFrame(() => buttons()[0]?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(f);
  }, [at, asking]);

  // The rows moved under it (a report came in, a row before it left): it would stand beside another one.
  useLayoutEffect(() => {
    const r = at && key.current?.getBoundingClientRect();
    if (at && (!r || Math.abs(r.top + r.height / 2 - at.y) > 3)) close(false);
  });

  useEffect(() => {
    if (!at) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!key.current?.contains(t) && !plate.current?.contains(t)) close(false);
    };
    const press = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        // the question is one step back from the actions
        if (asking) ask(false);
        else close(true);
        return;
      }
      if (e.key === "Tab") return close(true);
      // (A key held down is one press, and not the answer to the question it brought up.)
      if (e.repeat && (e.key === "Enter" || e.key === " ")) return e.preventDefault();
      const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!by) return;
      e.preventDefault();
      e.stopPropagation();
      keyboard.current = true;
      const all = buttons();
      const i = all.indexOf(document.activeElement as HTMLButtonElement);
      all[i < 0 ? 0 : (i + by + all.length) % all.length]?.focus({ preventScroll: true });
    };
    const go = () => close(false);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", press, true);
    window.addEventListener("scroll", go, true);
    window.addEventListener("resize", go);
    window.addEventListener("dragenter", go);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", press, true);
      window.removeEventListener("scroll", go, true);
      window.removeEventListener("resize", go);
      window.removeEventListener("dragenter", go);
    };
    // close() only touches setters and refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, asking]);

  /** The question takes the actions' place, and the focus goes with it. */
  const ask = (on: boolean) => {
    turned.current = performance.now();
    if (plate.current?.contains(document.activeElement)) keyboard.current = true;
    setHot(null);
    setAsking(on);
  };
  const act = (e: Press, k: Act) => {
    if (early(e)) return;
    if (k === "delete") return ask(true);
    const r = key.current!.getBoundingClientRect();
    // (Back on the key first: what opens now gives the focus back to where it was.)
    close(true);
    if (k === "settings") onSettings(r);
    else onSchedule();
  };
  const remove = (e: Press) => {
    if (early(e)) return;
    // the keyboard goes on from the row that comes into its place
    const keys = Array.from(key.current?.closest("table")?.querySelectorAll<HTMLButtonElement>(".rk") ?? []);
    const i = keys.indexOf(key.current!);
    const next = keys[i + 1] ?? keys[i - 1];
    if (keyboard.current) next?.focus({ preventScroll: true });
    close(false);
    onDelete();
  };
  const question = what === "loan" ? "למחוק את ההלוואה?" : "למחוק את המסלול?";
  const size = at?.size ?? 34;

  return (
    <>
      <button ref={key} type="button" className="rk" data-open={!!at || undefined} aria-label="פעולות לשורה" aria-haspopup="menu" aria-expanded={!!at} aria-controls={at ? id : undefined} onClick={open}>
        <Mark />
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {at && (
              <motion.div
                key="plate"
                ref={plate}
                id={id}
                className="rk-plate lgr-vars"
                role={asking ? "alertdialog" : "menu"}
                aria-orientation={asking ? undefined : "horizontal"}
                aria-label={asking ? question : "פעולות לשורה"}
                data-asking={asking || undefined}
                style={{ left: at.x, top: at.y, "--rk": `${size}px` } as React.CSSProperties}
                initial={still ? { opacity: 0, width: size + wide } : { width: size }}
                animate={{ opacity: 1, width: size + wide }}
                exit={still ? { opacity: 0, transition: { duration: 0.08 } } : { width: size, opacity: 0, transition: { width: { duration: 0.16, ease: [0.4, 0, 0.8, 0.4] }, opacity: { duration: 0.06, delay: 0.11 } } }}
                transition={still ? { duration: 0.08, width: { duration: 0 } } : { duration: 0.34, ease: OUT }}
                // the light goes back to where the keyboard is
                onPointerLeave={() => {
                  const i = buttons().indexOf(document.activeElement as HTMLButtonElement);
                  setHot(i < 0 || !keyboard.current ? null : i);
                }}
              >
                <button type="button" className="rk-back" tabIndex={-1} aria-hidden onClick={(e) => early(e) || close(true)} onPointerEnter={() => setHot(null)}>
                  <Mark />
                </button>
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.div
                    key={asking ? "ask" : "acts"}
                    // (The one that leaves lets go of itself only: the next is already here.)
                    ref={(n: HTMLDivElement | null) => {
                      if (!n) return;
                      pane.current = n;
                      return () => {
                        if (pane.current === n) pane.current = null;
                      };
                    }}
                    className="rk-pane"
                    initial={still ? { opacity: 0 } : { opacity: 0, x: asking ? 18 : -14 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.08 } }}
                    transition={{ duration: 0.26, ease: OUT }}
                  >
                    {!asking && <i className="rk-glow" data-on={hot !== null || undefined} style={glow ? { translate: `${glow.x}px`, width: glow.w } : undefined} />}
                    {asking ? (
                      <>
                        <button type="button" data-keep aria-label={`${question} ביטול`} onClick={(e) => early(e) || ask(false)}>
                          ביטול
                        </button>
                        <button type="button" data-remove aria-label={`${question} מחיקה`} onClick={remove}>
                          <Trash size={18} weight="bold" />
                          מחיקה
                        </button>
                        <span className="rk-say" aria-hidden>{question}</span>
                      </>
                    ) : (
                      ACTS.map((a, i) => (
                        <button key={a.key} type="button" role="menuitem" data-act={a.key} data-hot={hot === i || undefined} onClick={(e) => act(e, a.key)} onPointerEnter={() => setHot(i)} onFocus={() => setHot(i)}>
                          <a.Icon size={19} weight="bold" />
                          {a.label}
                        </button>
                      ))
                    )}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
