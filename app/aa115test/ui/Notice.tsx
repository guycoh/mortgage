"use client";

// WHAT THE BOARD TELLS, in one place: top centre, under the bar. A file it could
// not take stays until it is answered; "saved", "copied" and the like leave on
// their own, and wait while the pointer is on them.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle, Info, WarningCircle, X } from "@phosphor-icons/react";
import "./notes.css";

export type Told = {
  tone: "ok" | "err" | "note";
  title: string;
  lines?: { file?: string; text: string }[];
  /** The way out of it. */
  act?: { label: string; go: () => void };
  /** ms it stays, while nobody is on it. Without one it waits to be closed. */
  ttl?: number;
  onClose: () => void;
};

/** The boards share their sentences; here a dash is the break between the news and its detail. */
export function split(text: string): { title: string; lines?: { text: string }[] } {
  const [title, ...rest] = text.split(/ — |: (?=[^\d₪])/);
  const more = rest.join(", ");
  return { title: title.replace(/\.$/, ""), lines: more ? [{ text: more }] : undefined };
}

function Card({ told, again }: { told: Told; again: number }) {
  const still = useReducedMotion();
  const el = useRef<HTMLDivElement>(null);
  const seen = useRef(again);
  // the same refusal twice: it answers twice
  useEffect(() => {
    if (seen.current === again) return;
    seen.current = again;
    if (!still) el.current?.animate([{ translate: "0" }, { translate: "-7px" }, { translate: "6px" }, { translate: "-3px" }, { translate: "0" }], { duration: 340, easing: "ease-out" });
  }, [again, still]);
  const [held, setHeld] = useState(false);
  const close = useRef(told.onClose);
  close.current = told.onClose;
  useEffect(() => {
    if (!told.ttl || held) return;
    const t = setTimeout(() => close.current(), told.ttl);
    return () => clearTimeout(t);
  }, [told.ttl, held, again]);
  // the table's own notices stand under this one
  useEffect(() => {
    const html = document.documentElement;
    const box = el.current!;
    const ro = new ResizeObserver(() => html.style.setProperty("--cr-told", `${box.offsetHeight + 10}px`));
    ro.observe(box);
    return () => {
      ro.disconnect();
      html.style.removeProperty("--cr-told");
    };
  }, []);

  return (
    <motion.div
      ref={el}
      className="cr-told"
      data-tone={told.tone}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocusCapture={() => setHeld(true)}
      onBlurCapture={() => setHeld(false)}
      role={told.tone === "err" ? "alert" : "status"}
      initial={still ? { opacity: 0 } : { opacity: 0, y: -18, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={still ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.98, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
    >
      {told.tone === "ok" ? <CheckCircle size={22} weight="fill" /> : told.tone === "err" ? <WarningCircle size={22} weight="fill" /> : <Info size={22} weight="fill" />}
      <div className="cr-told-words">
        <b>{told.title}</b>
        {told.lines?.map((l, i) => (
          <p key={i}>
            {l.file && <span title={l.file}>{l.file}</span>}
            {l.text}
          </p>
        ))}
      </div>
      {told.act && (
        <button type="button" className="cr-told-act" onClick={told.act.go}>
          {told.act.label}
        </button>
      )}
      <button type="button" className="cr-told-x" onClick={told.onClose} aria-label="סגירה">
        <X size={15} weight="bold" />
      </button>
    </motion.div>
  );
}

/** One at a time: what went wrong is told before what went well. */
export default function Notice({ told, again = 0 }: { told: Told | null; again?: number }) {
  // a notice is drawn after the page is: nothing of it is in the first markup
  const [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  if (!on) return null;
  return createPortal(
    <div dir="rtl" className="lgr-vars cr-tells">
      <AnimatePresence mode="popLayout">{told && <Card key={told.title} told={told} again={again} />}</AnimatePresence>
    </div>,
    document.body
  );
}
