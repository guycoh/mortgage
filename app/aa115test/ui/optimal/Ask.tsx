"use client";

// WHAT NO DOCUMENT SAYS, asked in a small window over the board before the screen opens (owner, 2026-12-25). Three answers and a press are
// the four parts of the credis mark: it is built as they are given, and whole it opens into the screen. A client is asked once: the
// answers stand on the screen and are changed there.

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Plus, X } from "@phosphor-icons/react";
import type { ClientProfile } from "@/app/aa115test/lib/automix/types";
import { Figure } from "./bits";
import { Piece, Sign } from "./Sign";

export type FactKey = "propertyValue" | "income" | "age" | "budget" | "cashOut" | "coPays" | "freeProperty";
export type SetFact = (k: FactKey, v: number | null) => void;
export const NEEDED: { key: FactKey; label: string; max?: number }[] = [
  { key: "propertyValue", label: "שווי הנכס" },
  { key: "income", label: "הכנסה נטו" },
  { key: "age", label: "גיל הלווה הצעיר", max: 99 },
];
/** `short`: on its key, where the whole name has no room. */
const MORE: { key: FactKey; label: string; short?: string; hint: string }[] = [
  { key: "cashOut", label: "סכום גיוס נוסף", hint: "כסף שהלקוח מבקש מעבר לחובות שלו" },
  { key: "coPays", label: "החזר לווה נוסף", hint: "כמה מהחזר המשכנתא משלם לווה אחר בכל חודש. ההכנסה נבדקת מול מה שנשאר ללקוח לשלם." },
  { key: "freeProperty", label: "שווי נכס נוסף ללא משכנתא", short: "שווי נכס נוסף", hint: "נכס נוסף של הלקוח, ללא משכנתא, שאפשר להישען עליו" },
  { key: "budget", label: "תקרת החזר חודשי", hint: "ההחזר הגבוה ביותר שהתמהילים ייבנו לפיו" },
];
/** (Another borrower pays of a mortgage; a second home is one beside a mortgaged one.) */
export const moreOf = (o: { loans: boolean; mortgage: boolean }) => MORE.filter((d) => (d.key !== "coPays" || o.mortgage) && (d.key !== "freeProperty" || (o.loans && o.mortgage)));

/** The mark's side, on the plate and again when it opens the screen. */
export const SIGN = 172;

/** An answer takes its part once the typing rests: a figure is not known by its first digit. (Those there already come in after the window has opened.) */
function useLit(given: boolean[]) {
  const [lit, setLit] = useState(() => given.map(() => false));
  const opening = useRef(true);
  const key = given.join();
  useEffect(() => {
    const first = opening.current;
    const timers = given.map((g, i) => window.setTimeout(() => setLit((x) => (x[i] === g ? x : x.map((v, k) => (k === i ? g : v)))), !g ? 0 : first ? 420 + i * 110 : 340));
    const done = window.setTimeout(() => (opening.current = false), 420);
    return () => [...timers, done].forEach(window.clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return lit;
}

export function Ask({ name, profile, onSet, onGo, onClose, loans, mortgage, landing }: { name: string; profile: ClientProfile; onSet: SetFact; onGo: () => void; onClose: () => void; loans: boolean; mortgage: boolean; /** Answered: the plate takes the window over, on its way to being the screen. */ landing: boolean }) {
  const has = (d: { key: FactKey }) => Number(profile[d.key]) > 0;
  const missing = NEEDED.filter((d) => !has(d));
  const lit = useLit(NEEDED.map(has));
  const [at, setAt] = useState<number | null>(null);
  const [asked, setAsked] = useState(false);
  const [first] = useState(() => missing[0]?.key ?? null);
  const more = moreOf({ loans, mortgage });
  /** (Once shown a field stays, empty or not: erased to be typed again, it went with the digits.) */
  const [shown, setShown] = useState<FactKey[]>(() => more.filter((d) => profile[d.key] != null).map((d) => d.key));
  const [fresh, setFresh] = useState<FactKey | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const field = (k: FactKey) => form.current?.querySelector<HTMLInputElement>(`[data-field=${k}] input`);
  const go = () => {
    if (!missing.length) return onGo();
    setAsked(true);
    field(missing[0].key)?.focus();
  };
  const rest = more.filter((d) => !shown.includes(d.key));
  return (
    <form
      ref={form}
      className="op-ask"
      data-landing={landing || undefined}
      inert={landing}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      onKeyDown={(e) => {
        // (Enter goes on to the next question while there is one, and builds after the last.)
        const on = (e.target as HTMLElement).closest?.("[data-field]")?.getAttribute("data-field");
        const next = on ? missing.find((d) => d.key !== on) : undefined;
        if (e.key !== "Enter" || !next || !(Number(profile[on as FactKey]) > 0)) return;
        e.preventDefault();
        field(next.key)?.focus();
      }}
      onFocus={(e) => {
        const i = NEEDED.findIndex((d) => (e.target as HTMLElement).closest("[data-field]")?.getAttribute("data-field") === d.key);
        setAt(i < 0 ? null : i);
      }}
      onBlur={() => setAt(null)}
    >
      <div className="op-plate-c">
        <Sign on={landing ? [true, true, true, true] : [...lit, false]} at={at} size={SIGN} />
      </div>
      <button type="button" className="op-x" onClick={onClose} aria-label="סגירה">
        <X size={17} weight="bold" aria-hidden />
      </button>
      <div className="op-askin">
        <header>
          <h2>תמהיל אופטימלי</h2>
          {name && <p>{name}</p>}
        </header>
        <div className="op-three">
          {NEEDED.map((d, i) => {
            const bad = asked && missing.includes(d);
            return (
              <label key={d.key} className="op-q" data-bad={bad || undefined}>
                <Piece i={i} on={lit[i]} />
                <span>
                  {d.label}
                  {bad && <em>שדה חובה</em>}
                </span>
                <Figure id={d.key} label={d.label} value={(profile[d.key] as number | null) ?? null} max={d.max} money={!d.max} onSet={(v) => onSet(d.key, v)} need={bad} focus={d.key === first} />
              </label>
            );
          })}
          {more
            .filter((d) => shown.includes(d.key))
            .sort((a, b) => shown.indexOf(a.key) - shown.indexOf(b.key))
            .map((d) => (
              <div key={d.key} className="op-q" data-more title={d.hint}>
                <button
                  type="button"
                  aria-label={`הסרת ${d.label}`}
                  onClick={() => {
                    onSet(d.key, null);
                    flushSync(() => setShown((xs) => xs.filter((x) => x !== d.key)));
                    form.current?.querySelector<HTMLElement>(`[data-add=${d.key}]`)?.focus();
                  }}
                >
                  <X size={13} weight="bold" aria-hidden />
                </button>
                <span>{d.label}</span>
                <Figure id={d.key} label={d.label} value={(profile[d.key] as number | null | undefined) ?? null} onSet={(v) => onSet(d.key, v)} focus={fresh === d.key} />
              </div>
            ))}
        </div>
        {rest.length > 0 && (
          <div className="op-more">
            <h3>לא חובה</h3>
            <ul>
              {rest.map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    className="op-chip"
                    data-add={d.key}
                    title={d.hint}
                    onClick={() => {
                      setShown((xs) => [...xs, d.key]);
                      setFresh(d.key);
                    }}
                  >
                    <Plus size={13} weight="bold" aria-hidden />
                    {d.short ?? d.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="op-go">
          <button type="submit" className="op-key" data-big>
            <Piece i={3} on size={18} />
            בניית תמהילים
          </button>
          {/* (Its place is kept when all is answered: the window jumped under the hand at the first digit of the last one.) */}
          {mortgage && (
            <button type="button" className="op-link" style={{ visibility: missing.length ? undefined : "hidden" }} onClick={onGo} title={loans ? "בלי הנתונים נבנה רק מחזור משכנתא" : undefined}>
              להמשיך בלי הנתונים
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
