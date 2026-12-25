"use client";

// WHAT THE FIGURES ASSUME, behind one small key at the page's far corner (owner, 2026-12-25): the yearly inflation, the discount rate and
// the Bank of Israel's forecast. It opens to the pointer and closes behind it; pressed, or typed in, it stays. While the forecast is off
// the key carries a dot, because then every figure on the page stands on something else.

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CaretLeft, SlidersHorizontal } from "@phosphor-icons/react";

function Rate({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint: string }) {
  return (
    <label className="cr-as-line" title={hint}>
      <span>{label}</span>
      <span className="cr-rate-well">
        <input type="number" step="0.1" value={value} aria-label={`${label} באחוזים`} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} onFocus={(e) => e.currentTarget.select()} />
        <i>%</i>
      </span>
    </label>
  );
}

export default function Assume({
  inflation,
  onInflation,
  discount,
  onDiscount,
  forecast,
}: {
  inflation: number;
  onInflation: (v: number) => void;
  discount: number;
  onDiscount: (v: number) => void;
  forecast: { on: boolean; label: string; onToggle: (on: boolean) => void; onOpen?: () => void };
}) {
  const [open, setOpen] = useState(false);
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const key = useRef<HTMLButtonElement>(null);
  const wait = useRef(0);
  const soon = (go: () => void, ms: number) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(go, ms);
  };
  const close = () => {
    window.clearTimeout(wait.current);
    setOpen(false);
    setHeld(false);
  };
  useEffect(() => () => window.clearTimeout(wait.current), []);
  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (box.current?.contains(document.activeElement)) key.current?.focus();
      close();
    };
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div
      ref={box}
      className="cr-as"
      onPointerEnter={(e) => e.pointerType === "mouse" && soon(() => setOpen(true), open ? 0 : 110)}
      onPointerLeave={(e) => e.pointerType === "mouse" && !held && soon(close, 260)}
      onFocus={(e) => (e.target as Node) !== key.current && setHeld(true)}
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && close()}
    >
      <button
        ref={key}
        type="button"
        className="cr-as-key"
        aria-label={`הנחות החישוב: אינפלציה ${inflation}%, היוון ${discount}%, תחזית ריבית ${forecast.on ? "פועלת" : "כבויה"}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-off={!forecast.on || undefined}
        onClick={() => {
          window.clearTimeout(wait.current);
          if (open && held) return close();
          setOpen(true);
          setHeld(true);
        }}
      >
        <SlidersHorizontal size={21} weight="duotone" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="cr-as-box"
            role="dialog"
            aria-label="הנחות החישוב"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.18, ease: [0.2, 0.75, 0.25, 1] }}
          >
            <Rate label="אינפלציה שנתית" value={inflation} onChange={onInflation} hint="לפיה מחושבת ההצמדה בשורות התמהיל" />
            <Rate label="שיעור היוון" value={discount} onChange={onDiscount} hint="לפיו מחושב הערך הנוכחי של התשלומים" />
            <button type="button" role="switch" aria-checked={forecast.on} className="cr-as-line" title="לוח סילוקין מאוחד, הגרפים וההשוואה לפי תחזית בנק ישראל" onClick={() => forecast.onToggle(!forecast.on)}>
              <span>תחזית ריבית</span>
              <span className="cr-switch" aria-hidden>
                <i />
              </span>
            </button>
            {forecast.on &&
              (forecast.onOpen ? (
                <button type="button" className="cr-as-src" onClick={() => (close(), forecast.onOpen?.())}>
                  {forecast.label}
                  <CaretLeft size={12} weight="bold" />
                </button>
              ) : (
                <p className="cr-as-src">{forecast.label}</p>
              ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
