"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

/** A key that opens a panel under itself; Esc or a press outside closes the panel and nothing else. */
export function Pop({ label, face, className, children }: { label: string; /** What the key shows. */ face: ReactNode; className?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    // a list opened from inside the panel lives on the page's root: it is still the panel's
    const listing = () => document.querySelector('[role="listbox"]');
    const press = (e: PointerEvent) => {
      if (!el.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[role="listbox"]') && !listing()) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || listing()) return;
      e.stopPropagation();
      setOpen(false);
      el.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", press, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", press, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return (
    <div className={className ? `mx-pop ${className}` : "mx-pop"} ref={el}>
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {face}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="mx-pop-in"
            role="group"
            aria-label={label}
            initial={reduce ? false : { opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {children(() => setOpen(false))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
