"use client";

// WHERE THE DOCUMENTS GO IN. The board opens whole and empty; the place its rows
// will stand is one large key that takes the client's files. A click anywhere on
// it opens the file picker, and a file let go anywhere in the window is taken.
//
// The paper lying on it is the document's own journey (Intake.tsx): this only
// keeps its place (.cr-rest).

import { useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleNotch, UploadSimple } from "@phosphor-icons/react";
import type { BayState } from "@/app/aa115test/_102/components/Bay";
import { useJourney } from "./journey";
import "./upload.css";

const REST = "העלאת חיווי אשראי או תדפיס בנק";

export default function Upload({
  open,
  bay,
  headed,
  onManual,
  onLift,
}: {
  /** The board is empty. */
  open: boolean;
  bay: BayState;
  /** The table's column names stand above it. */
  headed: boolean;
  onManual: () => void;
  onLift: (on: boolean) => void;
}) {
  // the first documents are read on it, and it leaves as their debts take off
  const phase = useJourney((m) => (m.first ? m.phase : null));
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  // the board under it has its rows by then, and must not stretch it
  useLayoutEffect(() => {
    if (open && !phase && box.current) height.current = box.current.offsetHeight;
  });
  if (!open && phase !== "air" && phase !== "fly") return null;

  const busy = bay.busy || phase !== null;
  // a held file leaves one instruction, in the middle, and nothing else to read
  const mid = busy || bay.armed ? 54 : 0;
  const say = busy ? "קוראים את המסמך" : bay.armed ? "אפשר לשחרר" : REST;
  return (
    <div
      ref={box}
      className="cr-up"
      data-headed={headed || undefined}
      data-armed={(bay.armed && !busy) || undefined}
      data-busy={busy || undefined}
      data-going={phase === "fly" || undefined}
      style={!open || phase ? { height: height.current, bottom: "auto" } : undefined}
    >
      <div className="cr-up-zone">
        <svg className="cr-up-edge" aria-hidden>
          <rect x="1" y="1" rx="19" />
        </svg>
        <button
          type="button"
          className="cr-up-hit"
          onClick={bay.pick}
          disabled={busy}
          aria-label="העלאת חיווי אשראי או תדפיס בנק, קובצי PDF"
          onPointerEnter={() => onLift(true)}
          onPointerLeave={() => onLift(false)}
          onFocus={() => onLift(true)}
          onBlur={() => onLift(false)}
        />
        <div className="cr-up-in">
          <div className="cr-up-words">
            <h2>
              {/* holds the words' width, so they stay in place when the headline changes */}
              <span className="cr-up-rest" aria-hidden>
                {REST}
              </span>
              {still ? (
                <motion.span key={say} initial={false} animate={{ opacity: 1, y: mid }} transition={{ duration: 0 }}>
                  {say}
                </motion.span>
              ) : (
                // one leaves from where it stood, and only then the other comes where it will stand
                <AnimatePresence initial={false} mode="wait">
                  <motion.span
                    key={say}
                    initial={{ opacity: 0, y: mid + 12 }}
                    animate={{ opacity: 1, y: mid }}
                    exit={{ opacity: 0, y: mid - 6, transition: { duration: 0.09, ease: "easeIn" } }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  >
                    {say}
                  </motion.span>
                </AnimatePresence>
              )}
            </h2>
            <p>לחצו לבחירת קובצי PDF, או גררו אותם לכל מקום במסך</p>
            <div className="cr-up-acts">
              <span className="cr-key" data-main aria-hidden>
                {busy ? <CircleNotch size={20} weight="bold" className="animate-spin" /> : <UploadSimple size={20} weight="bold" />}
                בחירת קבצים
              </span>
              <button type="button" className="cr-key" onClick={onManual} disabled={busy}>
                הזנה ידנית
              </button>
            </div>
          </div>
          <div className="cr-rest" aria-hidden />
        </div>
      </div>
    </div>
  );
}
