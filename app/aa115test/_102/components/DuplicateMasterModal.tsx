"use client";

// שכפול משכנתא נוכחית: the one question a copy of the master has to ask.
//
// The master holds the balance the way the bank prints it: יתרת קרן and הצמדת קרן apart, and beside them הפרשי היוון, what leaving each
// tranche costs today. A proposal borrows ONE sum per row, so the copy adds the two parts together, and the advisor decides the only thing
// that is a decision: does the new mortgage fund the fee as well.
//
// THE COPY COMES OUT OF THE ORIGINAL. Aubergine is today, as in the optimizer's strip; the white under it is the copy, and slides out from
// behind. Its sum is the window's one figure, and the fee is a switch that changes it in place. What is zero is not said.

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { X } from "@phosphor-icons/react";
import { masterTotals, owedOnly, type ImportedLoan } from "../lib/credit";

const OUT = [0.2, 0.75, 0.25, 1] as const;
const ils = (v: number) => Math.round(v).toLocaleString("he-IL");
const Sum = ({ v }: { v: number }) => (
  <b className="cp-num">
    <i>₪</i>
    {ils(v)}
  </b>
);

export default function DuplicateMasterModal({
  mixName,
  loans,
  onPick,
  onClose,
}: {
  mixName: string;
  loans: ImportedLoan[];
  /** The advisor answered. `withFees` is the whole decision. */
  onPick: (withFees: boolean) => void;
  onClose: () => void;
}) {
  // The client's own rows, the same set the totals add up. Guarantees still travel with the copy, but they are nobody's balance to
  // refinance and nobody's fee to fund.
  const t = useMemo(() => masterTotals(owedOnly(loans)), [loans]);
  const hasFees = t.fee > 0;
  // (Most advisors fund the fee, so that is where it stands.)
  const [fees, setFees] = useState(hasFees);
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const shut = useRef(onClose);
  useEffect(() => {
    shut.current = onClose;
  });
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    main.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return shut.current();
      if (e.key !== "Tab" || !box.current) return;
      const all = Array.from(box.current.querySelectorAll<HTMLElement>("button"));
      const i = all.indexOf(document.activeElement as HTMLElement);
      const to = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : i === all.length - 1 ? 0 : i + 1;
      e.preventDefault();
      all[to]?.focus();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      back?.focus?.({ preventScroll: true });
    };
  }, []);
  const sum = Math.round(fees ? t.withFees : t.balance);
  // (Pressed again while it leaves, it made a second copy.)
  const said = useRef(false);
  const pick = () => {
    if (said.current) return;
    said.current = true;
    onPick(fees && hasFees);
  };

  return createPortal(
    <motion.div className="cr-ask lgr-vars cp" dir="rtl" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.16 } }} transition={{ duration: 0.18 }} onClick={onClose}>
      <motion.div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cp-title"
        className="cp-box"
        initial={still ? false : { y: 16, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={still ? undefined : { y: 6, scale: 0.985, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
        transition={{ duration: 0.32, ease: OUT }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="cp-today">
          <h2 id="cp-title">שכפול משכנתא נוכחית</h2>
          <p title={mixName}>{mixName}</p>
          {(t.indexation !== 0 || hasFees) && (
            <dl>
              <div>
                <dt>יתרת קרן</dt>
                <dd>
                  <Sum v={t.principal} />
                </dd>
              </div>
              {t.indexation !== 0 && (
                <div>
                  <dt>הצמדת קרן</dt>
                  <dd>
                    <Sum v={t.indexation} />
                  </dd>
                </div>
              )}
              {hasFees && (
                <div>
                  <dt>הפרשי היוון</dt>
                  <dd>
                    <Sum v={t.fee} />
                  </dd>
                </div>
              )}
            </dl>
          )}
          <button type="button" className="cp-x" onClick={onClose} aria-label="סגירה">
            <X size={17} weight="bold" />
          </button>
        </header>
        <motion.div className="cp-copy" initial={still ? false : { y: "-101%" }} animate={{ y: 0 }} transition={{ duration: 0.46, delay: 0.1, ease: OUT }}>
          <div className="cp-sum">
            <span>סכום ההעתק</span>
            <strong>
              <i>₪</i>
              <NumberFlow value={sum} locales="he-IL" />
            </strong>
          </div>
          {hasFees && (
            <button type="button" role="switch" aria-checked={fees} className="cp-fee" onClick={() => setFees((v) => !v)}>
              <span className="cr-switch" aria-hidden>
                <i />
              </span>
              הוספת הפרשי ההיוון לקרן
            </button>
          )}
          {t.grantFee > 0 && <p className="cp-note">המענק המותנה נשאר, ועמלת הפירעון שלו (₪{ils(t.grantFee)}) אינה בסכום</p>}
          <button ref={main} type="button" className="cr-key" data-main onClick={pick}>
            שכפול
          </button>
        </motion.div>
      </motion.div>
    </motion.div>,
    document.body
  );
}
