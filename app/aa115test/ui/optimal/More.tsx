"use client";

// THE FILE BEHIND THE OPEN OPTION, one press away and on one page: why it, its debts with what leaving them costs, the central bank's
// rules, what a change in the economy does to it, and what a better rate or a higher payment would give. (No list of things to check: a
// mix is offered only as one that can be asked for as it stands. Owner, 2026-12-25.)

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { X } from "@phosphor-icons/react";
import type { Headroom, Proposal } from "@/app/aa115test/lib/automix/types";
import { Mark, Nis, Num, Pc, Rich, span, trackName } from "./bits";

export type DebtLine = { key: string; label: string; group: "mortgage" | "loan"; balance: number; rate: string; left: string; fee: number; guess: boolean; why: string; out: boolean };

export function More({ p, name, onClose, debts, headroom, higher, budget, onBudget, onCut, cutAt, not, yard }: {
  p: Proposal;
  name: string;
  onClose: () => void;
  debts: DebtLine[];
  headroom: Headroom | null;
  /** The higher payments are those of a refinance alone: said by its own options only. */
  higher: boolean;
  budget: number | null;
  onBudget: (v: number) => void;
  onCut: (v: number) => void;
  cutAt: number;
  /** The goals that give nothing today, and why. */
  not: { name: string; why: string }[];
  yard: string;
}) {
  const reduce = useReducedMotion();
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    el.current?.focus({ preventScroll: true });
    return () => was?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const cut = headroom?.cuts[p.goal];
  const points = (x: number) => x.toFixed(2).replace(/0$/, "");
  return (
    <motion.div className="op-veil" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.14 } }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.section
        ref={el}
        className="op-file"
        role="dialog"
        aria-label={name}
        tabIndex={-1}
        initial={reduce ? false : { x: -40, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: -24, opacity: 0, transition: { duration: reduce ? 0 : 0.14 } }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      >
        <header>
          <h2>{name}</h2>
          <button type="button" className="op-x" onClick={onClose} aria-label="סגירה">
            <X size={16} weight="bold" aria-hidden />
          </button>
        </header>
        <div>
          {p.reasons.length > 0 && (
            <section>
              <h3>נימוקים</h3>
              <ul>
                {p.reasons.map((r, i) => (
                  <li key={i}>
                    <Rich text={r} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {debts.length > 0 && (
            <section>
              <h3>חובות ועמלות פירעון</h3>
              <table>
                <thead>
                  <tr>
                    <th>חוב</th>
                    <th>יתרה</th>
                    <th>ריבית</th>
                    <th>נותרו</th>
                    <th>עמלה</th>
                  </tr>
                </thead>
                <tbody>
                  {debts.map((d) => (
                    <tr key={d.key} data-stays={!d.out || undefined} title={d.why}>
                      <td>
                        {d.label}
                        {!d.out && <em>ללא שינוי</em>}
                      </td>
                      <td>
                        <Nis v={d.balance} />
                      </td>
                      <td>
                        <Num>{d.rate}</Num>
                      </td>
                      <td>{d.left}</td>
                      <td>
                        {d.out && d.fee > 0 && <Nis v={d.fee} />}
                        {d.out && d.fee > 0 && d.guess && <em>הערכה</em>}
                        {d.out && !d.fee && d.guess && d.group === "loan" && <em>לפי מכתב היתרה</em>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {p.checks.length > 0 && (
            <section>
              <h3>כללי בנק ישראל</h3>
              <table>
                <tbody>
                  {p.checks.map((c) => (
                    <tr key={c.label} title={c.rule}>
                      <td>{c.label}</td>
                      <td>
                        <b>{c.value}</b>
                      </td>
                      <td data-tone={c.ok ? "good" : "bad"}>{c.ok ? "עומד" : "חורג"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {p.stress.length > 0 && (
            <section>
              <h3>אם הכלכלה תשתנה</h3>
              <table>
                <thead>
                  <tr>
                    <th>תרחיש</th>
                    <th>החזר בשיא</th>
                    <th>{yard}</th>
                    <th>עלות כוללת</th>
                    <th>{yard}</th>
                  </tr>
                </thead>
                <tbody>
                  {p.stress.map((s) => (
                    <tr key={s.id}>
                      <td>{s.label}</td>
                      <td data-tone={s.peakMonthly <= s.todayPeakMonthly ? "good" : "bad"}>
                        <Nis v={s.peakMonthly} />
                      </td>
                      <td>
                        <Nis v={s.todayPeakMonthly} />
                      </td>
                      <td data-tone={s.totalPaid <= s.todayTotalPaid ? "good" : "bad"}>
                        <Nis v={s.totalPaid} />
                      </td>
                      <td>
                        <Nis v={s.todayTotalPaid} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          {cut && cut.tracks.length > 0 && (
            <section>
              <h3>מה שווה הנחה בריבית</h3>
              <table>
                <thead>
                  <tr>
                    <th>הנחה</th>
                    <th>סכום</th>
                    <th>החזר חודשי</th>
                    <th>עלות כוללת</th>
                  </tr>
                </thead>
                <tbody>
                  {cut.tracks.map((t) => (
                    <tr key={t.track}>
                      <td>
                        <Mark track={t.track} />
                        <Pc v={Number(points(cut.step))} d={1} /> ב{trackName(t.track)}
                      </td>
                      <td>
                        <Nis v={t.amount} />
                      </td>
                      <td data-tone="good">
                        <Nis v={t.monthly} /> פחות
                      </td>
                      <td data-tone="good">
                        <Nis v={t.paid} /> פחות
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td>
                      <Pc v={cut.all.cut} d={2} /> בכל המסלולים
                    </td>
                    <td />
                    <td data-tone="good">
                      <Nis v={cut.all.monthly} /> פחות
                    </td>
                    <td data-tone="good">
                      <Nis v={cut.all.paid} /> פחות
                    </td>
                  </tr>
                </tbody>
              </table>
              {cutAt < cut.all.cut && (
                <button type="button" className="op-key" data-plain onClick={() => onCut(cut.all.cut)}>
                  לבנות בהנחה של {points(cut.all.cut)}%
                </button>
              )}
            </section>
          )}
          {higher && headroom && headroom.rungs.length > 0 && (
            <section>
              <h3>אם ההחזר יהיה גבוה יותר</h3>
              <table>
                <thead>
                  <tr>
                    <th>החזר חודשי</th>
                    <th>חיסכון מרבי</th>
                    <th>קיצור תקופה</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {[{ budget: headroom.base, extra: 0, ...headroom.at }, ...headroom.rungs].map((r) => (
                    <tr key={r.budget}>
                      <td>
                        <Nis v={r.budget} />
                        {r.extra === 0 && <em>{budget ? "שהוקלד" : "כמו היום"}</em>}
                      </td>
                      <td>{r.savings ? <>חיסכון <Nis v={r.savings.saving} /></> : "אין"}</td>
                      <td>{r.years ? <>{span(r.years.months)} פחות</> : "אין"}</td>
                      <td>
                        {r.extra > 0 && (
                          <button type="button" className="op-link" onClick={() => onBudget(r.budget)}>
                            לבנות
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {headroom.ptiCap !== null && headroom.ptiCap < Math.ceil((headroom.base * 1.2) / 100) * 100 && (
                <p>
                  לפי ההכנסה נטו ההחזר מוגבל ל-
                  <Nis v={headroom.ptiCap} />, מחצית ממנה.
                </p>
              )}
            </section>
          )}
          {not.length > 0 && (
            <section>
              <h3>מה לא הוצע</h3>
              <dl>
                {not.map((x) => (
                  <div key={x.name}>
                    <dt>{x.name}</dt>
                    <dd>
                      <Rich text={x.why} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </motion.section>
    </motion.div>
  );
}
