"use client";
// מי מלווה — /aa111test's lender view (owner, 2026-12-12: the גופי מימון book on תמהיל אופטימלי, bank or
// non-bank by the client, first or second lien where it suits). Three pieces, all reading the engine:
//   WhoLends     one line in the band: the verdict and how many lenders of the book take this client;
//   LendersPane  the detail pane's lender view: the bank's verdict, its reasons and risk signals, every lender of
//                the book on each lien with its own verdict, the senior products by age, the bridges;
//   LenderCard   on a non-bank line: the lender it is priced at, the rules it was held to, and the bank's
//                reason when the line stands where the bank refused.
// The sheet's grammar (sheet.css): hairlines, type-led heads, figures tabular with the ₪ leading, colour only on
// what a thing is. Nothing is computed here.

import { useState } from "react";
import { Bank, Buildings, CaretDown } from "@phosphor-icons/react";
import type { BankFit, LenderLine, LenderRow, SeniorBlock } from "@/app/aa111test/lib/automix/types";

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
  const cond = [...fit.lenders.first, ...fit.lenders.second].some((r) => r.ok && r.conditional.length > 0);
  const nb = fit.verdict === "nonbank" || fit.fallback.length > 0;
  return (
    <div className="mx-who-lends" data-v={nb ? "nonbank" : fit.verdict}>
      {nb ? <Buildings size={16} weight="bold" aria-hidden /> : <Bank size={16} weight="bold" aria-hidden />}
      <b>{fit.title}</b>
      <span className="mx-wl-n">
        {first} מלווים חוץ בנקאיים בשעבוד ראשון{fit.ask.second ? `, ${second} בשעבוד שני` : ""}
        {cond ? ", בכפוף לשווי ולגיל" : ""}
        {senior?.rows.some((r) => r.ok) ? " · משכנתא לגיל השלישי" : ""}
      </span>
      <button type="button" className="mx-wl-btn" data-on={open || undefined} aria-pressed={open} onClick={onOpen}>
        גופי מימון
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ the pane */

function Fold({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!n) return null;
  return (
    <section className="mx-acc mx-acc-in mx-ln-fold" data-open={open || undefined}>
      <div className="mx-acc-h">
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <CaretDown size={12} weight="bold" aria-hidden />
          <span className="mx-acc-t">{title}</span>
          <span className="mx-acc-n" data-tone="quiet">
            {n}
          </span>
        </button>
      </div>
      {open && <div className="mx-acc-body">{children}</div>}
    </section>
  );
}

function LenderTable({ rows, lien }: { rows: LenderRow[]; lien: "first" | "second" }) {
  return (
    <table className="mx-table mx-ln-t">
      <thead>
        <tr>
          <th>מלווה</th>
          <th>פריים</th>
          <th>ק״צ</th>
          <th>קל״צ</th>
          <th title="דמי פתיחת תיק, כשיעור מההלוואה">פתיחת תיק</th>
          <th title={lien === "second" ? "שני השעבודים יחד, משווי הנכס" : "משווי הנכס"}>מימון עד</th>
          <th title="שיעור ההחזר מההכנסה לפי מדיניות המלווה; — לא צוין (מדיניות התמהיל: 50%)">החזר עד</th>
          <th>תקופה</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} title={r.notes.join(" · ")}>
            <td>
              {r.name}
              {r.kind === "insurer" && <span className="mx-ln-k">ביטוח</span>}
              {r.senior && <span className="mx-ln-k">גיל שלישי</span>}
              {ACCEPTS[r.accepts] && <span className="mx-ln-k" data-tone="red">{ACCEPTS[r.accepts]}</span>}
              {r.conditional.length > 0 && (
                <span className="mx-ln-k" data-tone="cond" title={`בכפוף: ${r.conditional.join(", ")}`}>
                  בכפוף
                </span>
              )}
            </td>
            <td className="mx-n">{rate(r.rates.prime)}</td>
            <td className="mx-n">{rate(r.rates.kz)}</td>
            <td className="mx-n">{rate(r.rates.klz)}</td>
            <td className="mx-n" title={r.feeEstimated ? "המלווה לא פרסם דמי פתיחת תיק: הערכה של 1%" : undefined}>
              {r.feeEstimated ? "~" : ""}
              {pc(r.fee, r.fee < 0.01 ? 2 : 1)}
            </td>
            <td className="mx-n">{pc(r.ltvCap)}</td>
            <td className="mx-n">{pc(r.pti)}</td>
            <td className="mx-n">{r.years} שנים</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Out({ rows }: { rows: LenderRow[] }) {
  return (
    <ul className="mx-ln-out">
      {rows.map((r) => (
        <li key={r.key}>
          <b>{r.name}</b>
          <span>{r.why}</span>
        </li>
      ))}
    </ul>
  );
}

function Lien({ title, ask, rows, lien }: { title: string; ask: { amount: number; ltv: number | null }; rows: LenderRow[]; lien: "first" | "second" }) {
  const ok = rows.filter((r) => r.ok);
  const out = rows.filter((r) => !r.ok);
  return (
    <section className="mx-sec mx-ln-lien">
      <h3>
        {title}
        <span className="mx-ln-ask">
          <Nis v={ask.amount} />
          {ask.ltv !== null && <> · מימון {pc(ask.ltv)}{lien === "second" ? " יחד" : ""}</>}
        </span>
      </h3>
      {ok.length ? <LenderTable rows={ok} lien={lien} /> : <p className="mx-quiet">אף מלווה בספר לא מלווה ללקוח הזה {lien === "second" ? "בשעבוד שני" : "בשעבוד ראשון"}.</p>}
      <Fold title="לא מתאימים, ולמה" n={out.length}>
        <Out rows={out} />
      </Fold>
    </section>
  );
}

export function LendersPane({ fit, senior }: { fit: BankFit; senior: SeniorBlock | null | undefined }) {
  const nb = fit.verdict === "nonbank" || fit.fallback.length > 0;
  return (
    <section className="mx-detail mx-ln-pane" aria-label="מי מלווה ללקוח" key="lenders">
      <div className="mx-col mx-ln-col">
        <header className="mx-lead">
          <h2 className="mx-detail-h">
            <span className="mx-lead-name">מי מלווה ללקוח</span>
            <span className="mx-lead-tags">
              <span className="mx-tag" data-tone={nb ? undefined : "bank"}>
                {fit.verdict === "nonbank" ? "חוץ בנקאי" : fit.fallback.length ? "בנקאי וחוץ בנקאי" : fit.verdict === "bankPremium" ? "בנקאי, בתוספת סיכון" : "בנקאי"}
              </span>
              <span className="mx-tag" data-tone="quiet">
                דרגה {fit.grade === "A" ? "א" : fit.grade === "B" ? "ב" : fit.grade === "C" ? "ג" : "ד"}: {fit.gradeLabel}
              </span>
            </span>
          </h2>
          <p className="mx-ln-verdict">{fit.title}</p>
          {fit.reasons.length > 0 && (
            <ul className="mx-ln-list" data-tone="why">
              {fit.reasons.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
          {fit.signals.length > 0 && (
            <ul className="mx-ln-list" data-tone="signal">
              {fit.signals.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
        </header>

        <Lien title={fit.ask.second ? "שעבוד ראשון: המשכנתא עוברת למלווה" : "שעבוד ראשון"} ask={fit.ask.first} rows={fit.lenders.first} lien="first" />
        {fit.ask.second && <Lien title="שעבוד שני: ההלוואות, מאחורי המשכנתא הקיימת" ask={fit.ask.second} rows={fit.lenders.second} lien="second" />}

        {senior && senior.rows.length > 0 && (
          <section className="mx-sec mx-ln-lien">
            <h3>
              משכנתא לגיל השלישי
              <span className="mx-ln-ask">
                גיל {senior.age}
                {senior.value ? (
                  <>
                    {" "}
                    · נכס <Nis v={senior.value} /> · חובות <Nis v={senior.owed} />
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
                  <tr key={r.key} data-off={!r.ok || undefined} title={[r.schedules, r.conditions, `פתיחת תיק ${r.fee}`, r.why ?? "", `עדכון ${r.asOf}`].filter(Boolean).join(" · ")}>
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

        <Fold title="גישור, עד 5 שנים: לא לתמהיל" n={fit.bridges.length}>
          <ul className="mx-ln-out">
            {fit.bridges.map((b, i) => (
              <li key={`${b.name}-${i}`}>
                <b>{b.name}</b>
                <span>
                  {b.price}
                  {b.ltv ? ` · עד ${b.ltv}%` : ""}
                  {b.years ? ` · ${b.years} שנים` : ""}
                  {ACCEPTS[b.accepts] ? ` · ${ACCEPTS[b.accepts]}` : ""}
                  {b.note ? ` · ${b.note}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Fold>

        <p className="mx-ln-foot">
          ספר גופי המימון: טבלת המשרד ({fit.asOf.office.split("-").reverse().join("/")}), השוואה בין גופים חוץ בנקאיים ({fit.asOf.nonbank.split("-").reverse().join("/")}), משכנתא לגיל השלישי (חברות ביטוח 10/2024, בנקים 03/2023).
          המחירים הם הערכה: המחיר שהמלווה פרסם, ועוד הפער למחיר מקובל ותוספת דרגת הסיכון. יש לקבל הצעה בפועל לפני ההגשה.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ on a line */

export function LenderCard({ lender, lien, refused }: { lender: LenderLine; lien: "firstLien" | "secondLien" | undefined; refused?: string }) {
  const names: Record<string, string> = { prime: "פריים", kz: "ק״צ", klz: "קל״צ" };
  const rates = Object.entries(lender.rates ?? {}) as [string, number][];
  return (
    <section className="mx-sec mx-ln-card">
      <h3>המלווה</h3>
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
        <div>
          <dt>שעבוד</dt>
          <dd>{lien === "secondLien" ? "שני, מאחורי המשכנתא הקיימת" : "ראשון"}</dd>
        </div>
        {rates.length > 0 && (
          <div>
            <dt>ריבית, הערכה</dt>
            <dd>
              {rates.map(([k, v], i) => (
                <span key={k} className="mx-ln-rate">
                  {i ? " · " : ""}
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
          <dt>יחס החזר עד</dt>
          <dd className="mx-n">{lender.pti ? pc(lender.pti) : "50% (מדיניות התמהיל)"}</dd>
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
