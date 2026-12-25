"use client";
// מי מלווה — /aa111test's lender view (owner, 2026-12-12: the גופי מימון book on תמהיל אופטימלי, bank or
// non-bank by the client, first or second lien where it suits). Three pieces, all reading the engine:
//   WhoLends     one line in the band: the verdict and how many lenders of the book take this client;
//   LendersPane  the detail pane's lender view: every bank and lender that fits, ranked by its match (Match.tsx), then who
//                does not fit and why, what else is seen in the file, the senior products by age, the bridges;
//   LenderCard   on a non-bank line: the lender it is priced at, the rules it was held to, and the bank's
//                reason when the line stands where the bank refused.
// The sheet's grammar (sheet.css): hairlines, type-led heads, figures tabular with the ₪ leading, colour only on
// what a thing is. Nothing is computed here.

import { Fragment, useEffect, useRef, useState } from "react";
import { Bank, Buildings, CaretDown } from "@phosphor-icons/react";
import { motion } from "motion/react";
import type { BankFit, LenderLine, LenderRow, Proposal, SeniorBlock } from "@/app/aa115test/lib/automix/types";
import { byMatch, OWN_EDGE } from "@/app/aa115test/lib/automix/match";
import type { Tab } from "@/app/aa115test/lib/automix/tabs";
import { LenderBoard, StrengthOf, type Asking, type Lien } from "./Match";

const int = (x: number) => Math.round(Math.abs(x)).toLocaleString("he-IL");
function Nis({ v }: { v: number }) {
  return (
    <span className="mx-num" dir="ltr">
      {v < 0 ? "−" : ""}
      <i>₪</i>
      {int(v)}
    </span>
  );
}
const pc = (x: number | null | undefined, d = 0) => (x === null || x === undefined ? "—" : `${(x * 100).toFixed(d)}%`);
const rate = (x: number | undefined) => (x === undefined ? "—" : `${x.toFixed(2)}%`);
const ACCEPTS: Record<LenderRow["accepts"], string | null> = { green: null, redCase: "אדום, לגופו", red: "גם מסורבים" };
const KIND: Record<LenderRow["kind"], string> = { nonbank: "חוץ בנקאי", insurer: "חברת ביטוח", bank: "בנק" };

/* ------------------------------------------------------------------ the band */

export function WhoLends({ fit, senior, open, onOpen }: { fit: BankFit; senior: SeniorBlock | null | undefined; open: boolean; onOpen: () => void }) {
  const first = fit.lenders.first.filter((r) => r.ok).length;
  const second = fit.lenders.second.filter((r) => r.ok).length;
  const cond = [...fit.lenders.first, ...fit.lenders.second].some((r) => r.ok && r.conditional.some((x) => x.includes("לא הוזן")));
  const nb = fit.verdict === "nonbank" || fit.fallback.length > 0;
  return (
    <div className="mx-who-lends" data-v={nb ? "nonbank" : fit.verdict}>
      {nb ? <Buildings size={16} weight="bold" aria-hidden /> : <Bank size={16} weight="bold" aria-hidden />}
      <b>{fit.title}</b>
      <span className="mx-wl-n">
        {first} מלווים חוץ בנקאיים בדרגה ראשונה{fit.ask.second ? `, ${second} בדרגה שנייה` : ""}
        {cond ? ", בכפוף לשווי ולגיל" : ""}
        {senior?.rows.some((r) => r.ok) ? ", ומשכנתא לגיל השלישי" : ""}
      </span>
      <button type="button" className="mx-wl-btn" data-on={open || undefined} aria-pressed={open} onClick={onOpen}>
        גופי מימון
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ the pane */

function Fold({ title, n, first = false, quiet = false, children }: { title: string; n: number; /** Open to begin with. */ first?: boolean; /** No count beside the title. */ quiet?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(first);
  if (!n) return null;
  return (
    <section className="mx-acc mx-acc-in mx-ln-fold" data-open={open || undefined}>
      <div className="mx-acc-h">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <CaretDown size={12} weight="bold" aria-hidden />
          <span className="mx-acc-t">{title}</span>
          {!quiet && (
            <span className="mx-acc-n" data-tone="quiet">
              {n}
            </span>
          )}
        </button>
      </div>
      {open && <div className="mx-acc-body">{children}</div>}
    </section>
  );
}

/** Those that do not fit, by the reason: the seven banks of a file no bank refinances are one line. */
function Out({ rows }: { rows: LenderRow[] }) {
  const by = new Map<string, string[]>();
  for (const r of rows) by.set(r.why ?? "", [...(by.get(r.why ?? "") ?? []), r.name]);
  return (
    <ul className="mx-ln-out">
      {Array.from(by, ([why, names]) => (
        <li key={why} data-group>
          <b>
            {Array.from(new Set(names), (n, i) => (
              <span key={n}>
                {i ? ", " : ""}
                <bdi>{n}</bdi>
              </span>
            ))}
          </b>
          <span>{why}</span>
        </li>
      ))}
    </ul>
  );
}

export function LendersPane({ fit, senior, product, lien: wanted, mixLender, mixBank, onFree, onBack }: { /** Back to the mix it stands in place of. */ onBack?: () => void; fit: BankFit; /** The open mix stands on the client's other property: who lends there. */ onFree?: boolean; senior: SeniorBlock | null | undefined; /** The open product: מחזור asks for the mortgage alone. */ product: Tab | null; /** The lien the open product is about. */ lien?: Lien; /** The lender of the book the open mix is priced at, and the bank. */ mixLender?: string; mixBank?: string }) {
  const [lien, setLien] = useState<Lien>(wanted === "second" && fit.ask.second ? "second" : "first");
  // On a narrow window the pane stands under the goals: the key that opens it leads there.
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    if (pane.current && pane.current.getBoundingClientRect().top > window.innerHeight * 0.6) pane.current.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  // What is asked for follows the open product: מחזור is the mortgage alone; with the loans in it, one lender takes
  // everything, or a second one takes the loans behind the mortgage.
  const there = onFree ? fit.free ?? null : null;
  const whole = there ?? (product === "refi" ? null : fit.whole);
  const second = there || product === "refi" ? null : fit.ask.second;
  const at: Lien = second ? lien : "first";
  const asking: Asking =
    at === "second" ? { ...second!, pti: fit.whole?.pti ?? fit.client.pti } : whole ? { amount: whole.amount, ltv: whole.ltv, pti: whole.pti } : { ...fit.ask.first, pti: fit.client.pti };
  const rows = at === "second" ? [...fit.behind, ...fit.lenders.second].sort(byMatch) : whole ? whole.rows : [...fit.banks, ...fit.lenders.first].sort(byMatch);
  // (Behind the mortgage, the lender of the loans: in a mix of two, the bank holds the mortgage and not them.)
  const mixKeys = [mixLender, at === "second" && mixLender ? undefined : mixBank].filter((k): k is string => !!k);
  const ok = rows.filter((r) => r.ok);
  // (Left out for want of knowing is אולי, as the client's panel says it: takers.ts.)
  const unsure = rows.filter((r) => !r.ok && r.unsure);
  const out = rows.filter((r) => !r.ok && !r.unsure);
  // (Each with the field at the head of the screen that takes it.)
  const missing = [fit.ask.first.ltv === null ? ["שווי הנכס", "propertyValue"] : null, fit.client.pti === null ? ["הכנסה", "income"] : null, fit.client.age === null ? ["גיל", "age"] : null].filter((x): x is string[] => !!x);
  return (
    <section ref={pane} className="mx-detail mx-ln-pane" aria-label="מי מלווה ללקוח" key="lenders">
      <div className="mx-col mx-ln-col">
        <header className="mx-mt-head">
          <h2>{there ? "מי מלווה על הנכס הנוסף" : "מי מלווה ללקוח"}</h2>
          {onBack && (
            <button type="button" className="mx-tool" onClick={onBack}>
              חזרה לתמהיל
            </button>
          )}
          {missing.length > 0 && (
            <button type="button" className="mx-mt-miss" onClick={() => document.querySelector<HTMLInputElement>(`[data-field=${missing[0][1]}] input`)?.focus()}>
              להשלים: {missing.map((x) => x[0]).join(", ")}
            </button>
          )}
          {second && (
            <div className="mx-mt-ask" role="radiogroup" aria-label="מה עובר למלווה">
              {(["first", "second"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={at === k} onClick={() => setLien(k)} title={k === "first" ? "הכול עובר למלווה אחד" : "ההלוואות בלבד, מאחורי המשכנתא הקיימת"}>
                  {at === k && <motion.span className="mx-mt-ask-on" layoutId="mx-mt-ask" transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }} />}
                  <b>{k === "first" ? "הכול, דרגה ראשונה" : "ההלוואות, דרגה שנייה"}</b>
                  <Nis v={k === "second" ? second.amount : (whole ?? fit.ask.first).amount} />
                </button>
              ))}
            </div>
          )}
        </header>

        {ok.length ? <LenderBoard rows={ok} fit={fit} asking={asking} lien={at} mixKeys={mixKeys} /> : <p className="mx-mt-none">{at === "second" ? "אין מלווה שמתאים להלוואות בלבד." : unsure.length ? "אין מלווה שבטוח מתאים." : "אין כרגע מלווה שמתאים."}</p>}

        <div className="mx-ln-folds">
          {unsure.length > 0 && (
            <Fold key={`${at}-maybe`} title="סיכוי לא ידוע" n={unsure.length} first={ok.length < 3}>
              <Out rows={unsure} />
            </Fold>
          )}
          <Fold key={at} title="צפויים לסרב" n={out.length} first={ok.length < 3 && !unsure.length}>
            <Out rows={out} />
          </Fold>
          <Fold title="גישור" n={fit.bridges.length}>
            <ul className="mx-ln-out">
              {fit.bridges.map((b, i) => (
                <li key={`${b.name}-${i}`}>
                  <b>{b.name}</b>
                  <span>
                    {b.price}
                    {b.ltv ? `, עד ${b.ltv}%` : ""}
                    {b.years ? `, ${b.years} שנים` : ""}
                    {ACCEPTS[b.accepts] ? `, ${ACCEPTS[b.accepts]}` : ""}
                    {b.note ? `, ${b.note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </Fold>
        </div>

        {senior && senior.rows.length > 0 && (
          <section className="mx-sec mx-ln-lien">
            <h3>
              משכנתא לגיל השלישי
              <span className="mx-ln-ask">
                גיל {senior.age}
                {senior.value ? (
                  <>
                    {" "}
                    לפי נכס של <Nis v={senior.value} /> וחובות של <Nis v={senior.owed} />
                  </>
                ) : null}
              </span>
            </h3>
            <table className="mx-table mx-ln-t mx-ln-sr">
              <thead>
                <tr>
                  <th>מלווה</th>
                  <th>מגיל</th>
                  <th title="שיעור המימון בגיל הזה, לפי טבלת המלווה">בגיל {senior.age}</th>
                  <th title="הסכום המרבי על הנכס הזה, ובבנקים בניכוי יתרת המשכנתא">עד</th>
                  <th>החובות נכנסים</th>
                  <th>ק״צ</th>
                  <th>החזר</th>
                </tr>
              </thead>
              <tbody>
                {senior.rows.map((r) => (
                  <tr key={r.key} data-off={!r.ok || undefined} title={[r.schedules, r.conditions, `פתיחת תיק ${r.fee}`, r.why ?? "", `עדכון ${r.asOf}`].filter(Boolean).join(", ")}>
                    <td>
                      {r.name}
                      <span className="mx-ln-k">{KIND[r.kind]}</span>
                    </td>
                    <td className="mx-n">{r.minAge}</td>
                    <td className="mx-n">{r.ok ? pc(r.ltv, r.ltv !== null && Math.abs(r.ltv * 100 - Math.round(r.ltv * 100)) > 1e-6 ? 1 : 0) : "—"}</td>
                    <td className="mx-n">{r.ok && r.maxLoan !== null ? <Nis v={r.maxLoan} /> : "—"}</td>
                    <td data-tone={r.ok && r.fits ? "good" : undefined}>{!r.ok ? r.why : r.fits === null ? "שווי לא הוזן" : r.fits ? "כן" : "לא"}</td>
                    <td className="mx-n">{rate(r.rates.kz)}</td>
                    <td>{r.amortizes ? "שפיצר" : "ריבית בלבד"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mx-ln-note">
              השיעור עולה עם הגיל. מוצר עם החזר שפיצר נבחן גם כמלווה לתמהיל; מוצר של ריבית בלבד הוא משכנתא הפוכה, ואת הסכום בודקים בכלי משכנתא הפוכה.
            </p>
          </section>
        )}

        <Fold title="מקורות" n={3} quiet>
          <p className="mx-ln-foot">
            ספר גופי המימון: טבלת המשרד ({fit.asOf.office.split("-").reverse().join("/")}), השוואה בין גופים חוץ בנקאיים ({fit.asOf.nonbank.split("-").reverse().join("/")}), משכנתא לגיל השלישי (חברות ביטוח 10/2024, בנקים 03/2023).
            מחירי הבנקים לפי הממוצע של כל בנק בפרסומי בנק ישראל. המחירים הם הערכה: המחיר שהמלווה פרסם, ועוד הפער למחיר מקובל ותוספת דרגת הסיכון. יש לקבל הצעה בפועל לפני ההגשה.
            במחיר של הבנק הנוכחי נספרים המסלולים הזולים שנשארים אצלו בריבית שלהם, והכסף החדש לפי מה שהוא גבה מהלקוח, כשזה נמוך מהממוצע שלו. סיכוי האישור קודם למחיר. כשהסיכוי שווה, הבנק הנוכחי מדורג לפני בנק אחר אם ההפרש ביניהם קטן מ-{OWN_EDGE} נקודות אחוז, כי מחיר ממוצע אינו הצעה.
            הסיכוי לאישור הוא הערכה לפי הניסיון שלנו עם לקוחות דומים, המחיר והתקרות, ואינו הבטחה. סיכוי לא ידוע: אין לנו עדיין מספיק מידע.
          </p>
        </Fold>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ on a line */

/**
 * A bank mix: the bank to go to, and how it takes such clients. The client's own, or the one that suits them best. `loans`: the
 * bank of the loans on the client's other property, on a line of two bank loans.
 */
export function BankCard({ bank, loans, onAll }: { bank: NonNullable<Proposal["bankTo"]>; loans?: Proposal["bankTo"]; onAll?: () => void }) {
  const two = !!loans && loans.id !== bank.id;
  return (
    <section className="mx-sec mx-ln-card">
      <h3>
        הבנק
        {onAll && (
          <button type="button" className="mx-more" onClick={onAll}>
            כל המלווים המתאימים
          </button>
        )}
      </h3>
      <dl className="mx-ln-dl">
        {(two ? [bank, loans] : [bank]).map((b, i) => (
          <Fragment key={b.id}>
            <div>
              <dt>{!two ? "לפנות אל" : i ? "להלוואות, על הנכס הנוסף" : "למשכנתא"}</dt>
              <dd>
                {b.name}
                {b.own && <span className="mx-ln-k">הבנק הנוכחי</span>}
              </dd>
            </div>
            {b.accept && (
              <div>
                <dt>סיכוי לאישור</dt>
                <dd>
                  <StrengthOf a={b.accept} />
                </dd>
              </div>
            )}
          </Fragment>
        ))}
        <div>
          <dt>החזר המשכנתא עד</dt>
          <dd className="mx-n">50% מההכנסה הפנויה</dd>
        </div>
      </dl>
    </section>
  );
}

export function LenderCard({ lender, lien, refused, onAll }: { lender: LenderLine; lien: "firstLien" | "secondLien" | undefined; refused?: string; /** Opens the ranked lenders. */ onAll?: () => void }) {
  const names: Record<string, string> = { prime: "פריים", kz: "ק״צ", klz: "קל״צ" };
  const rates = Object.entries(lender.rates ?? {}) as [string, number][];
  return (
    <section className="mx-sec mx-ln-card">
      <h3>
        המלווה
        {onAll && (
          <button type="button" className="mx-more" onClick={onAll}>
            כל המלווים המתאימים
          </button>
        )}
      </h3>
      {refused && (
        <p className="mx-ln-refused">
          <b>הבנק:</b> {refused}
        </p>
      )}
      <dl className="mx-ln-dl">
        <div>
          <dt>מלווה</dt>
          <dd>
            {lender.name}
            {lender.kind && <span className="mx-ln-k">{KIND[lender.kind]}</span>}
            {lender.senior && <span className="mx-ln-k">גיל שלישי</span>}
          </dd>
        </div>
        {lender.accept && (
          <div>
            <dt>סיכוי לאישור</dt>
            <dd>
              <StrengthOf a={lender.accept} />
            </dd>
          </div>
        )}
        <div>
          <dt>שעבוד</dt>
          <dd>{lien === "secondLien" ? "דרגה שנייה, מאחורי המשכנתא הקיימת" : "דרגה ראשונה"}</dd>
        </div>
        {rates.length > 0 && (
          <div>
            <dt>ריבית, הערכה</dt>
            <dd>
              {rates.map(([k, v], i) => (
                <span key={k} className="mx-ln-rate">
                  {i ? ", " : ""}
                  {names[k]} <span className="mx-n">{v.toFixed(2)}%</span>
                </span>
              ))}
            </dd>
          </div>
        )}
        <div>
          <dt>פתיחת תיק</dt>
          <dd className="mx-n">
            {pc(lender.fee, 2)}
            {lender.feeEstimated ? " (הערכה: המלווה לא פרסם)" : ""}
          </dd>
        </div>
        {lender.ltv !== null && (
          <div>
            <dt>מימון עד</dt>
            <dd className="mx-n">{pc(lender.ltv)}</dd>
          </div>
        )}
        <div>
          <dt>כל ההחזרים עד</dt>
          <dd className="mx-n">{lender.pti ? `${pc(lender.pti)} מההכנסה` : "50% מההכנסה (הכלל שלנו: המלווה לא פרסם)"}</dd>
        </div>
        {lender.ageEnd ? (
          <div>
            <dt>גיל בסיום עד</dt>
            <dd className="mx-n">
              {lender.ageEnd}
              {lender.ageStated ? "" : " (נוהג השוק: המלווה לא פרסם)"}
            </dd>
          </div>
        ) : null}
        {(lender.minAmount || lender.maxAmount) && (
          <div>
            <dt>סכום</dt>
            <dd>
              {lender.minAmount ? (
                <>
                  מ-<Nis v={lender.minAmount} />
                </>
              ) : null}
              {lender.minAmount && lender.maxAmount ? " " : ""}
              {lender.maxAmount ? (
                <>
                  עד <Nis v={lender.maxAmount} />
                </>
              ) : null}
            </dd>
          </div>
        )}
        {lender.exit && (
          <div>
            <dt>פירעון מוקדם</dt>
            <dd>{lender.exit}</dd>
          </div>
        )}
      </dl>
      {lender.ladder?.length ? <p className="mx-ln-note">{lender.ladder.map((k) => names[k]).join(" ו")} לפי הערכת השוק: המלווה לא פרסם מחיר למסלול.</p> : null}
      {lender.sources?.length ? <p className="mx-ln-note">מקור: {lender.sources.join(", ")}.</p> : null}
    </section>
  );
}
