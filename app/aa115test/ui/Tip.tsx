"use client";

// THE NAME OF A KEY THAT IS ONLY A SIGN: a small aubergine tag under it, on the pointer or the keyboard. Out in the page's body, because
// the table's head is cut at its own edge while it is held at the top.

import { useEffect, useId, useRef, useState, type ReactElement, cloneElement } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

type Held = { onPointerEnter?: unknown; "aria-describedby"?: string };

export default function Tip({ say, children }: { say: string; children: ReactElement<Record<string, unknown> & Held> }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const wait = useRef(0);
  const id = useId();
  const show = (el: Element, after: number) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => {
      const b = el.getBoundingClientRect();
      setAt({ x: b.left + b.width / 2, y: b.bottom + 9 });
    }, after);
  };
  const hide = () => {
    window.clearTimeout(wait.current);
    setAt(null);
  };
  useEffect(() => {
    if (!at) return;
    window.addEventListener("scroll", hide, true);
    window.addEventListener("keydown", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("keydown", hide);
    };
  }, [at]);
  useEffect(() => () => window.clearTimeout(wait.current), []);
  return (
    <>
      {cloneElement(children, {
        "aria-describedby": at ? id : undefined,
        onPointerEnter: (e: React.PointerEvent) => e.pointerType !== "touch" && show(e.currentTarget, 90),
        onPointerLeave: hide,
        onPointerDown: hide,
        onFocus: (e: React.FocusEvent) => e.currentTarget.matches(":focus-visible") && show(e.currentTarget, 0),
        onBlur: hide,
      })}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {at && (
              <motion.div key="tip" className="cr-tip" style={{ left: at.x, top: at.y, x: "-50%" }} initial={{ opacity: 0, y: -4, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.18, ease: [0.2, 0.75, 0.25, 1] }}>
                <span id={id} role="tooltip">
                  {say}
                </span>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
