"use client";

// The parts of the תמהיל אופטימלי window that stand around its answer:
//   Facts     what the document cannot say. What an איחוד cannot be built
//             without comes first and is asked for by name; the rest follows.
//   Pop       a key in the head that opens a small panel under itself.
//   Products  מחזור, איחוד, or both: which product the list shows, and the best payment in each.
// Nothing is computed here; the window (components/AutoMix.tsx) holds it all.

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CaretDown, Check } from "@phosphor-icons/react";
import type { ClientProfile, Proposal } from "@/app/aa115test/lib/automix/types";
import type { Tab } from "@/app/aa115test/lib/automix/tabs";

type NumKey = "propertyValue" | "income" | "age" | "freeProperty" | "budget" | "cashOut";
type SetFact = (k: NumKey, v: number | null) => void;

function Fact({
  label,
  name,
  value,
  onSet,
  need,
  max,
  placeholder,
  hint,
}: {
  label: string;
  name: NumKey;
  value: number | null;
  onSet: SetFact;
  /** Empty, and nothing can be built without it. */
  need?: boolean;
  /** A plain number with a ceiling (an age); otherwise shekels. */
  max?: number;
  placeholder?: string;
  hint?: string;
}) {
  const money = !max;
  const shown = value === null ? "" : money ? Math.round(value).toLocaleString("en-US") : String(value);
  return (
    <label className="mx-fact" data-field={name} data-need={need || undefined} title={hint}>
      <span>{label}</span>
      <span className="mx-fact-in" data-hint={(value === null && !!placeholder) || undefined}>
        {money && (value !== null || !!placeholder) && <i>₪</i>}
        <input
          inputMode="numeric"
          dir={value === null && need ? "rtl" : "ltr"}
          autoComplete="off"
          value={shown}
          placeholder={need ? "נדרש" : placeholder ?? ""}
          aria-required={need || undefined}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "");
            onSet(name, digits ? (max ? Math.min(Number(digits), max) : Number(digits)) : null);
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
      </span>
    </label>
  );
}

const LEFT = ["", "נדרש עוד נתון אחד", "נדרשים עוד שני נתונים", "נדרשים שלושת הנתונים האלה"];

export function Facts({ profile, today, hasLoans, onSet, onConsolidate }: { profile: ClientProfile; today: number | null; hasLoans: boolean; onSet: SetFact; onConsolidate: () => void }) {
  const on = hasLoans && !!profile.consolidate;
  const empty = (k: "propertyValue" | "income" | "age") => on && !(Number(profile[k]) > 0) && !(k === "propertyValue" && Number(profile.freeProperty) > 0);
  const missing = (["propertyValue", "income", "age"] as const).filter(empty).length;
  return (
    <section className="mx-facts" aria-label="נתוני הלקוח">
      <div className="mx-req" data-state={!hasLoans ? "plain" : !on ? "off" : missing ? "open" : "done"}>
        {hasLoans && (
          <div className="mx-req-h">
            <button
              type="button"
              className="mx-switch"
              role="switch"
              aria-checked={on}
              onClick={onConsolidate}
              title="איחוד ההלוואות הצרכניות בהלוואה בביטחון הנכס, בבנק או אצל מלווה חוץ בנקאי. מחזור המשכנתא לא נוגע בהן בכל מקרה."
            >
              <span aria-hidden>
                <i />
              </span>
              איחוד הלוואות
            </button>
            <p role="status">
              {!on ? (
                "לא ייבנה איחוד"
              ) : missing ? (
                LEFT[missing]
              ) : (
                <>
                  <Check size={13} weight="bold" aria-hidden />
                  הנתונים מלאים
                </>
              )}
            </p>
          </div>
        )}
        <Fact label="שווי הנכס" name="propertyValue" value={profile.propertyValue} onSet={onSet} need={empty("propertyValue")} />
        <Fact label="הכנסה נטו" name="income" value={profile.income} onSet={onSet} need={empty("income")} />
        <Fact label="גיל הלווה הצעיר" name="age" value={profile.age} onSet={onSet} need={empty("age")} max={99} />
      </div>
      <div className="mx-opt">
        <Fact label="החזר חודשי רצוי" name="budget" value={profile.budget} onSet={onSet} placeholder={today ? Math.round(today).toLocaleString("en-US") : ""} hint="ההחזר הגבוה ביותר שהתמהילים ייבנו לפיו. ריק: ההחזר של היום." />
        <Fact label="סכום גיוס נוסף" name="cashOut" value={profile.cashOut ?? null} onSet={onSet} />
        {hasLoans && <Fact label="נכס נוסף ללא משכנתא" name="freeProperty" value={profile.freeProperty ?? null} onSet={onSet} hint="שווי נכס נוסף בבעלות הלקוח. האיחוד יכול להישען עליו במקום על הדירה." />}
      </div>
    </section>
  );
}

/** A key that opens a panel under itself; Esc or a press outside closes the panel and nothing else. */
export function Pop({ label, value, children }: { label: string; value?: string; children: React.ReactNode }) {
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
    <div className="mx-pop" ref={el}>
      <button type="button" className="mx-tool" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {label}
        {value && <span>{value}</span>}
        <CaretDown size={11} weight="bold" aria-hidden />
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
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export type Sect = NonNullable<Proposal["section"]>;

export function Products({ items, value, onPick }: { items: { id: Tab; label: string; icon: React.ReactNode; best: boolean; coming?: boolean; /** The product's best payment, or why it has none. */ line?: React.ReactNode; none?: boolean }[]; value: Tab; onPick: (s: Tab) => void }) {
  const reduce = useReducedMotion();
  const live = items.filter((x) => !x.coming).length;
  const move = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const to = (i + d + live) % live;
    onPick(items[to].id);
    (e.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="mx-prods" role="tablist" aria-label="סוג העסקה">
      {items.map((x, i) => (
        <button key={x.id} type="button" role="tab" aria-selected={x.id === value} tabIndex={x.id === value ? 0 : -1} data-sect={x.id} disabled={x.coming} aria-busy={x.coming || undefined} onClick={() => onPick(x.id)} onKeyDown={(e) => move(e, i)}>
          {x.id === value && <motion.span layoutId="mx-prod" className="mx-prod-plate" aria-hidden transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.32, bounce: 0.1 }} />}
          <span className="mx-prod-in">
            <span className="mx-prod-name">
              {x.icon}
              {x.label}
            </span>
            <span className="mx-prod-line" data-none={x.none || undefined}>
              {x.line}
              {x.best && <em>מומלץ</em>}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
