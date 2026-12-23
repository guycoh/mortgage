"use client";

// A QUESTION THE BOARD HAS TO ASK, on CREDIS. One window for all three: another
// client's document, leaving unsaved work, deleting the report.
//
// It leaves the way it came, with its words still in it. The keyboard starts on
// the window itself, so nothing is ringed before Tab is pressed, and Enter gives
// the answer that cannot lose anything.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Plus } from "@phosphor-icons/react";
import "./notes.css";

export type Asked = {
  /** One per question asked: the same one asked twice is two. */
  id: string;
  title: string;
  body?: ReactNode;
  /** Two clients, brought together by "yes". */
  pair?: { name: string; note: string }[];
  yes: string;
  no: string;
  /** "lose": yes throws something away, so Enter answers no. */
  weight: "go" | "lose" | "delete";
  icon?: ReactNode;
  onYes: () => void;
  onNo: () => void;
};

const OUT = [0.16, 1, 0.3, 1] as const;

function Sheet({ id, title, body, pair, yes, no, weight, icon, onYes, onNo }: Asked) {
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const [joined, setJoined] = useState(false);
  const acts = useRef({ yes: onYes, no: onNo });
  acts.current = { yes: onYes, no: onNo };

  const say = () => {
    if (joined) return;
    if (!pair || still) return acts.current.yes();
    setJoined(true);
    setTimeout(() => acts.current.yes(), 210);
  };
  const go = useRef(say);
  go.current = say;

  useEffect(() => {
    const el = box.current!;
    const back = document.activeElement as HTMLElement | null;
    el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        return acts.current.no();
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const keys = Array.from(el.querySelectorAll<HTMLButtonElement>("button"));
        const at = keys.indexOf(document.activeElement as HTMLButtonElement);
        keys[(at + (e.shiftKey ? -1 : 1) + keys.length) % keys.length]?.focus();
        return;
      }
      if (document.activeElement !== el) return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (weight === "go") go.current();
        else acts.current.no();
      }
    };
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      document.body.style.overflow = was;
      if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true });
    };
  }, [weight]);

  return (
    <motion.div
      dir="rtl"
      className="lgr-vars cr-ask"
      role="presentation"
      // only a press that began outside closes it
      onPointerDown={(e) => void (pressed.current = e.target === e.currentTarget)}
      onClick={(e) => pressed.current && e.target === e.currentTarget && onNo()}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.18, delay: 0.03 } }}
      transition={{ duration: 0.2 }}
    >
      <motion.div
        ref={box}
        className="cr-q"
        data-weight={weight}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={`${id}-b`}
        tabIndex={-1}
        initial={still ? false : { y: 22, scale: 0.97 }}
        animate={{ y: 0, scale: 1 }}
        exit={still ? undefined : { y: 8, scale: 0.985, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }}
        transition={{ duration: 0.38, ease: OUT }}
      >
        <h2 id={`${id}-t`}>{title}</h2>
        {body && (
          <div id={`${id}-b`} className="cr-q-body">
            {body}
          </div>
        )}
        {pair && (
          <div className="cr-q-pair" data-joined={joined || undefined}>
            {pair.map((x, i) => (
              <motion.div
                key={i}
                initial={still ? false : { x: i ? -26 : 26, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.46, delay: 0.08, ease: OUT }}
              >
                <span>{x.note}</span>
                <b title={x.name}>{x.name}</b>
              </motion.div>
            ))}
            <i aria-hidden>
              <Plus size={14} weight="bold" />
            </i>
          </div>
        )}
        <div className="cr-q-acts">
          {weight === "lose" ? (
            <>
              <button type="button" className="cr-key" data-main onClick={onNo}>
                {no}
              </button>
              <button type="button" className="cr-key" onClick={say}>
                {yes}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="cr-key" data-main onClick={say}>
                {icon}
                {yes}
              </button>
              <button type="button" className="cr-key" onClick={onNo}>
                {no}
              </button>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

export default function Question({ asked }: { asked: Asked | null }) {
  if (typeof document === "undefined") return null;
  return createPortal(<AnimatePresence>{asked && <Sheet key={asked.id} {...asked} />}</AnimatePresence>, document.body);
}
