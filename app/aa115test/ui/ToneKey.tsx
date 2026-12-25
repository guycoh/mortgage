"use client";

// THE LOGO OPENS THE COLOUR SETS (for now, while the brand's colour is being chosen). Each set is shown as what it is: the mark on its own
// deep ground. The one pressed spreads over the page from the logo, and the panel stays, so that sets are compared on the real board.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { BOX, PAINT, PARTS, credisIcon } from "@/app/aa115test/brand/Credis";
import { TONES, keptTone, wearTone, type Tone } from "./tones";
import "./tones.css";

function tabIcon(t: Tone) {
  document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((x) => (x.href = credisIcon(t.on)));
}

export default function ToneKey({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(TONES[0].id);
  const box = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const t = keptTone();
    wearTone(t, false);
    setAt(t.id);
    if (t.id !== TONES[0].id) tabIcon(t);
    // the other pages of the office keep their own colours
    return () => void delete document.documentElement.dataset.tone;
  }, []);

  useEffect(() => {
    if (!open) return;
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      logo.current?.focus();
    };
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  const wear = (t: Tone) => {
    if (t.id === at) return;
    const go = () => {
      flushSync(() => setAt(t.id));
      wearTone(t);
      tabIcon(t);
    };
    const html = document.documentElement;
    if (!document.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
    const from = logo.current!.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    html.style.setProperty("--tone-from", `${x}px ${y}px`);
    html.style.setProperty("--tone-far", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    html.dataset.toning = "";
    document.startViewTransition(go).finished.finally(() => delete html.dataset.toning);
  };

  const step = (e: React.KeyboardEvent, i: number) => {
    const by = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = Math.min(TONES.length - 1, Math.max(0, i + by));
    box.current?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
    wear(TONES[next]);
  };

  return (
    <div className="cr-tones" ref={box}>
      <button ref={logo} type="button" className="cr-logo" aria-label="credis, בחירת צבעים" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>
        {children}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="cr-tone-box"
            role="radiogroup"
            aria-label="צבעי המערכת"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.2, ease: [0.2, 0.75, 0.25, 1] }}
          >
            {TONES.map((t, i) => (
              <button key={t.id} type="button" role="radio" aria-label={t.name} aria-checked={t.id === at} tabIndex={t.id === at ? 0 : -1} onClick={() => wear(t)} onKeyDown={(e) => step(e, i)}>
                <span style={{ background: t.foot }}>
                  <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`} height={30} aria-hidden>
                    {PAINT.map((k) => (
                      <path key={k} d={PARTS[k].under} fill={t.dark[k]} />
                    ))}
                  </svg>
                  <i style={{ background: t.on[0] }} />
                  <i style={{ background: t.on[2] }} />
                  <i style={{ background: t.on[1] }} />
                </span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
