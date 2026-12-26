"use client";

// THE LOGO OPENS HOW THE PAGE LOOKS: the four ways to draw the mix's band (ui/bands), and the colour sets (for now, while the brand's
// colour is being chosen). Each is shown as what it is: a small drawing of the band, the mark on the set's own deep ground. A set spreads
// over the page from the logo, a drawing takes the other's place and the table goes to its new height; the panel stays, so that they are
// compared on the real board.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { BOX, PAINT, PARTS, credisIcon } from "@/app/aa115test/brand/Credis";
import { WAYS, drawAs, useWay, type Way } from "./bands";
import { Picture } from "./bands/Pictures";
import { TONES, keptTone, wearTone, type Tone } from "./tones";
import Tip from "./Tip";
import "./tones.css";

function tabIcon(t: Tone) {
  document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]').forEach((x) => (x.href = credisIcon(t.on)));
}

/** Arrows go through one group of the panel. `rows`: how far up and down are. */
function step<T>(e: React.KeyboardEvent, all: readonly T[], i: number, rows: number, wear: (x: T) => void) {
  const by = { ArrowLeft: 1, ArrowRight: -1, ArrowDown: rows, ArrowUp: -rows }[e.key];
  if (!by) return;
  e.preventDefault();
  const next = Math.min(all.length - 1, Math.max(0, i + by));
  e.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
  wear(all[next]);
}
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `band`: the page has a mix on it, and so a band to draw. */
export default function ToneKey({ band, children }: { band: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(TONES[0].id);
  const way = useWay();
  const box = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLButtonElement>(null);
  const slide = useRef<Animation | null>(null);
  const spread = useRef<ViewTransition | null>(null);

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
    // (While a colour set spreads, the page under the pointer is a picture of itself: that press is not outside the panel.)
    const off = (e: PointerEvent) => !box.current?.contains(e.target as Node) && document.documentElement.dataset.toning === undefined && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // it closes the panel, and nothing else that listens for it
      e.stopPropagation();
      setOpen(false);
      logo.current?.focus();
    };
    window.addEventListener("pointerdown", off, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", off, true);
      window.removeEventListener("keydown", esc, true);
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
    if (still() || !document.startViewTransition) return go();
    const from = logo.current!.getBoundingClientRect();
    const x = from.left + from.width / 2;
    const y = from.top + from.height / 2;
    html.style.setProperty("--tone-from", `${x}px ${y}px`);
    html.style.setProperty("--tone-far", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    html.dataset.toning = "";
    const move = (spread.current = document.startViewTransition(go));
    // (Another set pressed before this one has spread: this one gives way to it.)
    move.ready.catch(() => {});
    move.finished.finally(() => spread.current === move && delete html.dataset.toning);
  };

  /** The table goes from where it stands to its new height, and the new drawing comes up over it. */
  const draw = (w: Way) => {
    if (w === way) return;
    const sheet = document.querySelector<HTMLElement>(".cr-sheet");
    const from = sheet?.getBoundingClientRect().top ?? 0;
    slide.current?.cancel();
    flushSync(() => drawAs(w));
    if (!sheet || still()) return;
    const by = from - sheet.getBoundingClientRect().top;
    slide.current = by ? sheet.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], { duration: 420, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }) : null;
    document.querySelector(".cr-stage [data-band]")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
  };

  return (
    <div className="cr-tones" ref={box}>
      <button ref={logo} type="button" className="cr-logo" aria-label="credis, תצוגה וצבעים" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)}>
        {children}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="cr-tone-box"
            role="group"
            aria-label="תצוגה וצבעים"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.2, ease: [0.2, 0.75, 0.25, 1] }}
          >
            {band && (
              <div className="cr-ways" role="radiogroup" aria-label="איך התמהיל מצויר">
                {WAYS.map((w, i) => (
                  <Tip key={w.id} say={w.name}>
                    <button type="button" role="radio" aria-label={w.name} aria-checked={w.id === way} tabIndex={w.id === way ? 0 : -1} onClick={() => draw(w.id)} onKeyDown={(e) => step(e, WAYS, i, 1, (x) => draw(x.id))}>
                      <Picture way={w.id} />
                    </button>
                  </Tip>
                ))}
              </div>
            )}
            <div className="cr-sets" role="radiogroup" aria-label="צבעי המערכת">
              {TONES.map((t, i) => (
                <button key={t.id} type="button" role="radio" aria-label={t.name} aria-checked={t.id === at} tabIndex={t.id === at ? 0 : -1} onClick={() => wear(t)} onKeyDown={(e) => step(e, TONES, i, 3, wear)}>
                  <span style={{ background: t.foot }}>
                    <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`} height={26} aria-hidden>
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
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
