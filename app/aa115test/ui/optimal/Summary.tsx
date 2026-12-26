"use client";

// WHAT THE CLIENT NEEDS, on one small sheet over the screen once the mixes are built (owner, 2026-12-26: "a summary ... about the customer's
// financial hygiene, and the top 3 most optimal paths"; "much less text ... so the user will know in 5-10 seconds"; "less cluttered").
//
// ONE SHEET, FOUR COLUMNS. The aubergine plate is today, as on the screen under it, and the mixes stand beside it row by row: name, whose,
// what is paid, the years, how long and how much in all, what it is made of, what to consider. So each line is read across.
//
// THE PICTURE is the payment of every year. What is under today's is green and what is over it, or comes after today's has ended, is
// red: the two areas are the money saved and the money added. A year pointed at in one column is pointed at in all four, and the four
// payments are that year's.
//
// The chosen mix is white down to the white bar it is acted on from. Which mixes, and their words, is lib/automix/paths.ts; all the rest
// of a mix is on the screen, one press away.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Plus, X } from "@phosphor-icons/react";
import type { Client } from "@/app/aa115test/lib/automix/paths";
import { Chance, Diff, Logo, Nis, optionKeys, Pc, Rich, Roll, Saved, span, type Tone } from "./bits";
import { Sign } from "./Sign";
import "./summary.css";

type Part = { ink: string; name: string; v: number };
export type SumWay = {
  id: string;
  name: string;
  /** The engine's own recommendation. */
  best?: boolean;
  lien: string;
  /** Behind a loan that stays. */
  behind: boolean;
  lenders: string[];
  tone: Tone | null;
  monthly: number;
  months: number;
  /** It gives money: against today it is no saving and no cost. */
  plain?: boolean;
  /** All it comes to. null: another measure (a balloon says what is repaid at its end). */
  paid: number | null;
  end?: number | null;
  /** The payments, month by month. */
  run: number[];
  /** What it is made of, what stays as it is last. */
  parts: Part[];
  weigh: string[];
};
export type SumDay = { monthly: number; months: number; paid: number; /** Of the income. */ share: number | null; run: number[] | null; /** What it is read with, where it is not the plain day of today. */ note?: React.ReactNode };

/** A year of payments as an even month of it: the bars are then money, and their areas add up. */
const yearly = (run: number[]) => Array.from({ length: Math.ceil(run.length / 12) }, (_, y) => run.slice(12 * y, 12 * y + 12).reduce((a, b) => a + b, 0) / 12);

function Bars({ own, day, top, count, hot, ends, grown }: { own: number[]; day: number[] | null; top: number; count: number; hot: number | null; /** The year it is repaid at once in: what comes after is no saving. */ ends?: number | null; /** Until then it is still today's own picture. */ grown: boolean }) {
  return (
    <div className="sm-bars" data-hot={hot !== null || undefined}>
      {Array.from({ length: count }, (_, y) => {
        const read = !!day && (!ends || y < ends);
        const t = read ? day[y] ?? 0 : 0;
        const v = grown || !read ? own[y] ?? 0 : t;
        const [lo, hi] = read ? [Math.min(v, t), Math.max(v, t)] : [v, v];
        const at = (x: number) => `${Math.min(100, (100 * x) / top).toFixed(2)}%`;
        return <i key={y} data-more={(read && v > t) || undefined} data-on={hot === y || undefined} data-lump={ends === y + 1 || undefined} style={{ "--lo": at(lo), "--hi": at(hi), "--y": y } as React.CSSProperties} />;
      })}
    </div>
  );
}

export function Summary({ name, client, day, ways, plain, busy, onAdd, onOpen, onClose }: {
  name: string;
  client: Client;
  day: SumDay;
  ways: SumWay[];
  /** A difference from today is no gain and no loss. */
  plain?: boolean;
  busy?: boolean;
  onAdd: (ids: string[]) => void;
  /** To the screen, at this one. */
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const el = useRef<HTMLElement>(null);
  const id = useId();
  const [pick, setPick] = useState(ways[0].id);
  const open = ways.find((w) => w.id === pick) ?? ways[0];
  const [hot, setHot] = useState<number | null>(null);
  // THE ONE MOVE OF ITS OPENING: each mix starts as today's picture and becomes its own.
  const [grown, setGrown] = useState(!!reduce);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    el.current?.focus({ preventScroll: true });
    const t = window.setTimeout(() => setGrown(true), 480);
    return () => {
      window.clearTimeout(t);
      if (was?.isConnected) was.focus({ preventScroll: true });
    };
  }, []);
  // (It goes into the key that brings it back.)
  const [to, setTo] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const key = document.querySelector(".sm-key")?.getBoundingClientRect();
    if (key?.width) setTo({ x: key.left + key.width / 2 - window.innerWidth / 2, y: key.top + key.height / 2 - window.innerHeight / 2 });
  }, []);

  const [today, runs] = useMemo(() => [day.run && yearly(day.run), ways.map((w) => yearly(w.run))], [day, ways]);
  const count = Math.max(today?.length ?? 0, ...runs.map((r) => r.length), 1);
  // (A debt repaid in one payment is one tall year: the height is that of an ordinary one, and that year reaches the top.)
  const top = useMemo(() => {
    const usual = (r: number[]) => [...r].sort((a, b) => a - b)[Math.floor(0.9 * (r.length - 1))] ?? 0;
    return 1.04 * Math.max(day.monthly, today ? usual(today) : 0, ...ways.map((w) => w.monthly), ...runs.map(usual), 1);
  }, [day, today, ways, runs]);
  const point = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.querySelector(".sm-bars")?.getBoundingClientRect();
    if (!box?.width || e.clientY < box.top - 8 || e.clientY > box.bottom + 22 || e.clientX < box.left || e.clientX > box.right) return setHot(null);
    setHot(Math.min(count - 1, Math.floor(((e.clientX - box.left) / box.width) * count)));
  };
  const watch = { onPointerMove: point, onPointerLeave: () => setHot(null) };
  const word = hot === null ? "החזר חודשי" : `החזר בשנה ${hot + 1}`;
  const pays = (monthly: number, run: number[] | null, ends?: number | null) => {
    const v = hot === null || !run ? monthly : run[hot] ?? 0;
    return v < 1 && hot !== null ? <b data-over>{ends && hot >= ends ? "אחרי הבלון" : "הסתיים"}</b> : <b><Roll v={v} /></b>;
  };
  const axis = (
    <span className="sm-axis" aria-hidden>
      <span>{hot === null ? "שנה 1" : ""}</span>
      {hot !== null && <b style={{ left: `${(100 * (hot + 0.5)) / count}%` }}>{hot + 1}</b>}
      <span>{hot === null ? count : ""}</span>
    </span>
  );
  const d = plain ? null : today;

  return (
    <motion.div className="op-veil sm-veil" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.2 } }} transition={{ duration: 0.2 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.section
        ref={el}
        className="sm"
        data-n={ways.length}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-h`}
        tabIndex={-1}
        initial={false}
        exit={reduce || !to ? { opacity: 0, transition: { duration: 0 } } : { ...to, scale: 0.08, opacity: 0, transition: { duration: 0.25, ease: [0.5, 0, 0.75, 0.3], opacity: { delay: 0.11, duration: 0.14 } } }}
      >
        <header className="sm-head">
          <span className="sm-sign" aria-hidden>
            <Sign on={[true, true, true, true]} size={40} />
          </span>
          <div>
            <h2 id={`${id}-h`}>
              <Rich text={client.needs} />
              {name && <span className="op-sr">, {name}</span>}
            </h2>
            <p>
              <span data-mood={client.mood}>
                <i aria-hidden />
                {client.word}
              </span>
              <Rich text={client.line} />
            </p>
          </div>
          <button type="button" className="op-x" onClick={onClose} aria-label="סגירת הסיכום">
            <X size={16} weight="bold" aria-hidden />
          </button>
        </header>

        <div className="sm-body">
          <section className="sm-day" aria-label="היום" {...watch}>
            <h3>היום</h3>
            <p className="sm-who">{day.note ?? (day.share !== null && <><Pc v={100 * day.share} /> מההכנסה</>)}</p>
            <p className="sm-pay">
              <span>{word}</span>
              {pays(day.monthly, today)}
            </p>
            <div className="sm-years">
              {today ? <Bars own={today} day={null} top={top} count={count} hot={hot} grown /> : <div className="sm-bars" />}
              {today && axis}
            </div>
            <dl>
              <div>
                <dt>תקופה</dt>
                <dd>{span(day.months)}</dd>
              </div>
              <div>
                <dt>בסך הכול</dt>
                <dd><Nis v={day.paid} /></dd>
              </div>
            </dl>
            {d && (
              <p className="sm-legend">
                <span data-k="less">פחות מהיום</span>
                <span data-k="more">יותר מהיום</span>
              </p>
            )}
          </section>

          <div className="sm-ways" role="radiogroup" aria-label="התמהילים המתאימים ביותר" onKeyDown={optionKeys}>
            {ways.map((w, i) => {
              const on = w === open;
              const run = runs[i];
              const sum = w.parts.reduce((a, p) => a + p.v, 0) || 1;
              const ends = w.end != null ? Math.ceil(w.months / 12) : null;
              const free = plain || w.plain;
              return (
                <div key={w.id} role="radio" aria-checked={on} tabIndex={on ? 0 : -1} className="sm-way" style={{ "--k": i } as React.CSSProperties} onClick={() => setPick(w.id)} onDoubleClick={() => onOpen(w.id)} onKeyDown={(e) => e.key === "Enter" && onOpen(w.id)} {...watch}>
                  {on && <motion.i className="sm-plate" layoutId="sm-plate" transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.32, bounce: 0.08 }} aria-hidden />}
                  <h3>
                    <span>{w.name}</span>
                    {w.best && <em>מומלץ</em>}
                  </h3>
                  <p className="sm-who">
                    <span className="sm-lien" data-behind={w.behind || undefined}>
                      <svg viewBox="0 0 16 14" width="15" height="13" aria-hidden>
                        <rect x="0.75" y="0.75" width="14.5" height="5" rx="1.6" />
                        <rect x="0.75" y="8.25" width="14.5" height="5" rx="1.6" />
                      </svg>
                      {w.lien}
                    </span>
                    <span className="op-by">
                      {w.lenders.map((n) => (
                        <Logo key={n} name={n} size={20} />
                      ))}
                      <bdi>{w.lenders.join(" ו")}</bdi>
                      {w.tone && <Chance tone={w.tone} />}
                    </span>
                  </p>
                  <p className="sm-pay">
                    <span>{word}</span>
                    {pays(w.monthly, run, ends)}
                    {hot === null ? <Diff v={w.monthly - day.monthly} of={day.monthly} free={free} /> : d && !(ends && hot >= ends) && ((run[hot] ?? 0) >= 1 || (d[hot] ?? 0) >= 1) ? <Diff v={(run[hot] ?? 0) - (d[hot] ?? 0)} of={day.monthly} /> : null}
                  </p>
                  <div className="sm-years">
                    <Bars own={run} day={d} top={top} count={count} hot={hot} ends={ends} grown={grown} />
                    {axis}
                  </div>
                  <dl>
                    <div>
                      <dt>תקופה</dt>
                      <dd>{span(w.months)}</dd>
                    </div>
                    <div>
                      <dt>{w.end != null ? "לפירעון בסוף" : "בסך הכול"}</dt>
                      <dd>{w.end != null ? <Nis v={w.end} /> : free || w.paid === null ? <Nis v={w.paid ?? 0} /> : <Saved v={day.paid - w.paid} of={day.paid} />}</dd>
                    </div>
                  </dl>
                  <p className="sm-parts">
                    {w.parts.map((p) => (
                      <span key={p.name}>
                        <i style={{ background: p.ink }} aria-hidden />
                        {p.name} <Pc v={(100 * p.v) / sum} />
                      </span>
                    ))}
                  </p>
                  <div className="sm-say">
                    {w.weigh.length > 0 && (
                      <>
                        <h4>מה לשקול</h4>
                        <ul>
                          {w.weigh.map((x) => (
                            <li key={x}>
                              <Rich text={x} />
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <footer className="sm-foot">
          <button type="button" className="op-key" disabled={busy} onClick={() => onAdd([open.id])}>
            <Plus size={15} weight="bold" aria-hidden />
            הוספה ללוח
          </button>
          <button type="button" className="op-key" data-plain onClick={() => onOpen(open.id)}>
            פתיחת התמהיל
          </button>
          {ways.length > 1 && (
            <button type="button" className="op-link" disabled={busy} onClick={() => onAdd([open.id, ...ways.filter((w) => w !== open).map((w) => w.id)])}>
              {ways.length === 2 ? "הוספת שני התמהילים" : "הוספת שלושת התמהילים"}
            </button>
          )}
        </footer>
      </motion.section>
    </motion.div>
  );
}
