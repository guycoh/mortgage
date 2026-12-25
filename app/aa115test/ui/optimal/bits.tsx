"use client";

// The small parts the screen of תמהיל אופטימלי is set in: a sum, a term, a difference in words, a bar whose length is the number.
// (Every figure keeps its sign beside it inside a Hebrew line: an isolate of its own, left to right.)

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { CaretDown } from "@phosphor-icons/react";
import { BankIcon } from "@/app/aa115test/_102/components/bankIcons";
import { TRACK_HEX } from "@/app/aa115test/_102/lib/credit";
import { TRACK_PATH, TRACK_SHORT, type TrackKey } from "@/app/aa107test/lib/market";

export const nis = (x: number) => Math.round(Math.abs(x)).toLocaleString("en-US");
export const Nis = ({ v }: { v: number }) => (
  <span className="mx-num" dir="ltr">
    {Math.round(v) < 0 ? "−" : ""}
    <i>₪</i>
    {nis(v)}
  </span>
);
/** A sum that rolls to the next one, where the same figure of another mix takes its place. */
export const Roll = ({ v }: { v: number }) => (
  <span className="mx-num op-roll" dir="ltr">
    <NumberFlow value={Math.round(v)} locales="en-US" transformTiming={{ duration: 420, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" }} aria-hidden="true" />
    <span className="op-sr">₪{nis(v)}</span>
  </span>
);
export const Num = ({ children }: { children: React.ReactNode }) => (
  <span className="mx-num" dir="ltr">
    {children}
  </span>
);
export const Pc = ({ v, d = 0 }: { v: number; d?: number }) => <Num>{v.toFixed(d)}%</Num>;

/** 266 → 22.2 שנים; under a year → 8 חודשים. */
export function span(months: number): string {
  const m = Math.round(Math.abs(months));
  if (m < 12) return m === 1 ? "חודש" : `${m} חודשים`;
  const y = Math.round((m / 12) * 10) / 10;
  if (y === 1) return "שנה";
  if (y === 2) return "שנתיים";
  return `${Number.isInteger(y) ? y : y.toFixed(1)} שנים`;
}
/** "to" a term: לשנה, לשנתיים, ל-3 שנים. */
export const toSpan = (months: number) => (/^\d/.test(span(months)) ? `ל-${span(months)}` : `ל${span(months)}`);
export const inSpan = (months: number) => (/^\d/.test(span(months)) ? `ב-${span(months)}` : `ב${span(months)}`);

/** What the screen calls three of the mixes. The engine keeps its own names for them, and its sentences quote those. */
const CALLED: [RegExp, string][] = [
  [/החזר חודשי נמוך(?! (?:יותר|מ|ב|ש))/g, "החזר מינימלי"],
  [/קיצור שנים/g, "קיצור תקופה"],
  [/חיסכון מקסימלי/g, "חיסכון מרבי"],
];
export const called = (text: string): string => CALLED.reduce((t, [was, now]) => t.replace(was, now), text);

/** A sentence of the engine, its sums and shares each kept whole. */
const FIGURE = /([−+]?₪\s?\d+(?:,\d+)*(?:\.\d+)?|[−+]?\d+(?:,\d+)*(?:\.\d+)?%)/g;
export const Rich = ({ text }: { text: string }) => (
  <>
    {called(text).split(FIGURE).map((p, i) =>
      i % 2 ? (
        <span key={i} className="mx-num" dir="ltr">
          {p}
        </span>
      ) : (
        p
      ),
    )}
  </>
);

/**
 * A difference, always in words. `free`: neither good nor bad (a term, a sum). Under a hundredth of what it is measured against it
 * is nobody's reason to choose, and wears no colour.
 */
export function Diff({ v, of, free, unit = "money" }: { v: number; /** What it is measured against. */ of?: number; free?: boolean; unit?: "money" | "months" }) {
  if (Math.abs(v) < (unit === "months" ? 0.6 : 1)) return <span className="op-diff">ללא שינוי</span>;
  const slight = of !== undefined && of > 0 && Math.abs(v) / of < 0.01;
  return (
    <span className="op-diff" data-tone={free || slight ? undefined : v < 0 ? "good" : "bad"}>
      {unit === "money" ? <Nis v={Math.abs(v)} /> : span(v)} {v < 0 ? "פחות" : "יותר"}
    </span>
  );
}

/** What a deal saves or costs in all, against today. */
export function Saved({ v, of }: { v: number; of: number }) {
  if (Math.abs(v) < 1) return <span className="op-diff">ללא שינוי</span>;
  const slight = of > 0 && Math.abs(v) / of < 0.01;
  return (
    <span className="op-diff" data-tone={slight ? undefined : v > 0 ? "good" : "bad"}>
      {v > 0 ? "חיסכון" : "תוספת"} <Nis v={Math.abs(v)} />
    </span>
  );
}

/** The colour a track wears everywhere. */
export const inkOf = (t: TrackKey) => TRACK_HEX[TRACK_PATH[t]];
export const Mark = ({ track }: { track?: TrackKey }) => <i className="op-mark" style={{ background: track ? TRACK_HEX[TRACK_PATH[track]] : "var(--op-stay)" }} aria-hidden />;
export const trackName = (t: TrackKey) => TRACK_SHORT[t];
export const Logo = ({ name, size = 24 }: { name: string; size?: number }) => (
  <span className="op-logo" style={{ width: size, height: size }}>
    <BankIcon source={name} size={size} />
  </span>
);

export type Tone = "high" | "mid" | "maybe" | "low" | "no";
const CHANCE: Record<Exclude<Tone, "no">, string> = { high: "סיכוי גבוה", mid: "סיכוי בינוני", maybe: "סיכוי לא ידוע", low: "סיכוי נמוך" };
/** How likely it is to say yes: three rising steps, and the words for whoever cannot see them. */
export function Chance({ tone, words }: { tone: Tone; words?: boolean }) {
  if (tone === "no") return null;
  const full = { high: 3, mid: 2, low: 1, maybe: 0 }[tone];
  return (
    <span className="op-chance" data-tone={tone} title={CHANCE[tone]}>
      <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden>
        {[0, 1, 2].map((i) => (
          <rect key={i} x={i * 5} y={8 - i * 4 + (tone === "maybe" ? 0.6 : 0)} width="4" height={4 + i * 4 - (tone === "maybe" ? 1.2 : 0)} rx="1" data-on={i < full || undefined} />
        ))}
      </svg>
      <span className={words ? undefined : "op-sr"}>{CHANCE[tone]}</span>
    </span>
  );
}

/** A sum, a share or an age, typed in its place: the figure is the field. */
export function Figure({ value, onSet, max, money = true, id, label, need, onEnter, focus }: { value: number | null; onSet: (v: number | null) => void; max?: number; money?: boolean; id: string; label: string; need?: boolean; onEnter?: () => void; focus?: boolean }) {
  const el = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // (Once, when it appears. A field that took the cursor whenever a value changed sent the digits of one figure into the next.)
    if (focus) el.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <span className="op-in" data-need={need || undefined} data-field={id} data-empty={value === null || undefined} onPointerDown={(e) => e.target !== el.current && (e.preventDefault(), el.current?.focus())}>
      {money && <i aria-hidden>₪</i>}
      <input
        ref={el}
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        aria-required={need || undefined}
        value={value === null ? "" : money ? nis(value) : String(value)}
        onChange={(e) => {
          const digits = e.target.value.replace(/[^\d]/g, "").slice(0, 10);
          onSet(digits ? (max ? Math.min(Number(digits), max) : Number(digits)) : null);
        }}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => e.key === "Enter" && onEnter?.()}
      />
    </span>
  );
}

/** One of a few, in a segment. */
export function Segment<T extends string | number | null>({ label, items, value, onPick, id }: { id: string; label: string; items: { id: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  const reduce = useReducedMotion();
  return (
    <div className="op-seg" role="radiogroup" aria-label={label}>
      {items.map((x, i) => (
        <button
          key={String(x.id)}
          type="button"
          role="radio"
          aria-checked={x.id === value}
          tabIndex={x.id === value ? 0 : -1}
          onClick={() => onPick(x.id)}
          onKeyDown={(e) => {
            const d = e.key === "ArrowLeft" || e.key === "ArrowDown" ? 1 : e.key === "ArrowRight" || e.key === "ArrowUp" ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            const k = (i + d + items.length) % items.length;
            onPick(items[k].id);
            (e.currentTarget.parentElement?.children[k] as HTMLElement | undefined)?.focus();
          }}
        >
          {x.id === value && <motion.i layoutId={`op-seg-${id}`} transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.26, bounce: 0.06 }} />}
          <span>{x.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A quiet key that says what it stands at and opens its panel under itself. Escape or a press outside closes the panel, and nothing else. */
export function Pop({ label, value, face, start, wide, warn, children }: { label: string; value?: React.ReactNode; /** What the key shows, in place of its name. */ face?: React.ReactNode; /** The panel hangs from the key's first edge. */ start?: boolean; wide?: boolean; /** It is a warning. */ warn?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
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
    <div className="op-pop" ref={el}>
      <button type="button" className={face ? "op-face" : "op-quiet"} data-warn={warn || undefined} aria-label={face ? label : undefined} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {face ?? (
          <>
            {label}
            {value && <b>{value}</b>}
          </>
        )}
        <CaretDown size={12} weight="bold" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="op-pop-in"
            data-wide={wide || undefined}
            data-start={start || undefined}
            role="group"
            aria-label={label}
            initial={reduce ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The arrows go from option to option and open it, as in any group of one choice. */
export function optionKeys(e: React.KeyboardEvent<HTMLElement>) {
  const d = e.key === "ArrowDown" || e.key === "ArrowLeft" ? 1 : e.key === "ArrowUp" || e.key === "ArrowRight" ? -1 : 0;
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=radio],[role=tab]")).filter((x) => x.getAttribute("aria-disabled") !== "true");
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (!d || at < 0) return;
  e.preventDefault();
  const to = all[(at + d + all.length) % all.length];
  to.focus();
  to.click();
}
