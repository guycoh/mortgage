"use client";

// THE MIX COMPARISON, a tool for the operator. The /aa111test card's own arrangement, tighter and better drawn (owner, 2026-12-25: "take
// the layout we have in the previous design but nicer, more defined, with modern visual graphs"):
//
//   the verdict   what is saved or added in all, the month before and after, and both mixes as bars: principal, interest, and what is saved
//   the table     every field of the two mixes side by side with the difference in a chip. The professional ones stand under a rule
//   the years     a graph of the two through time, and the same year in figures under it
//
// Today is the deep colour and the offered mix the accent, so green and red are left to say better and worse. The figures are lib/compare-metrics'
// (as SmartNPV defines them) on the board's own prices, and none is worked out here but differences. THE SAVING is on all that is paid:
// the interest alone left the deal's costs out of it. Money the mix gives over the debts of today is no part of what it costs. And where
// a mix is repaid at once at some point, a balloon, the two are measured up to there, with what is still owed: past it the debt is not
// gone, it is sold for or borrowed again.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { ArrowDown, ArrowUp, PresentationChart, Scales } from "@phosphor-icons/react";
import { owedOnly, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { asEcon, type Assume } from "@/app/aa115test/_102/lib/price";
import { balloonEnd, pairEnd, raisedNow, raisedOf, type MixMarks } from "@/app/aa115test/_102/lib/balloon-mix";
import { atPayment, mixFigures, type MixFigures } from "@/app/aa115test/_102/lib/compare-metrics";
import { Nis, Num, Segment } from "./optimal/bits";
import Plot, { level, pinOf } from "./plot";
import "./plot.css";
import "./compare.css";

/** Today, and the mix it is measured against. */
const INK = { was: "var(--plum-3)", now: "var(--ax)" };

type Mix = { id: string; mix_name: string; is_base?: boolean; loans?: ImportedLoan[] } & MixMarks;
type Kind = "money" | "ratio" | "pct" | "years";
type Field = { key: string; label: string; def: string; kind: Kind; /** Neither more nor less of it is better. */ free?: true; pro?: true; get: (f: MixFigures) => number | null; note?: (f: MixFigures) => string };
const FIELDS: Field[] = [
  { key: "amount", label: "סכום ההלוואה", def: "סך יתרות השורות בתמהיל", kind: "money", free: true, get: (f) => f.amount },
  { key: "cost", label: "ריבית והצמדה", def: "סך התשלומים פחות הקרן שהם מחזירים (מענק מותנה אינו נפרע ואינו נספר)", kind: "money", get: (f) => f.cost },
  { key: "total", label: "עלות כוללת", def: "סך כל התשלומים לאורך חיי התמהיל", kind: "money", get: (f) => f.totalPaid },
  { key: "per", label: "החזר לשקל", def: "כמה שקלים מוחזרים על כל שקל שנלווה", kind: "ratio", get: (f) => f.perShekel },
  { key: "first", label: "החזר ראשון", def: "התשלום בחודש הראשון לפי הריביות שהוזנו", kind: "money", get: (f) => f.firstTyped },
  { key: "peak", label: "החזר בשיא", def: "התשלום החודשי הגבוה ביותר לפי התחזית, והשנה שלו", kind: "money", get: (f) => f.peak, note: (f) => `שנה ${f.peakYear}` },
  { key: "term", label: "תקופה", def: "החודש האחרון בתמהיל, בשנים", kind: "years", free: true, get: (f) => f.months / 12 },
  { key: "irr", label: 'שת"פ', def: "שיעור התשואה הפנימי של התשלומים, שנתי אפקטיבי", kind: "pct", pro: true, get: (f) => f.irr },
  { key: "npv", label: 'ענ"נ', def: "ערך נוכחי של התשלומים, מהוון לאורך עקום הריבית, פחות הקרן", kind: "money", pro: true, get: (f) => f.npv },
  { key: "spread", label: 'מרווח מעל אג"ח', def: "המרווח הקבוע מעל עקום הריבית הממשלתי שבו שווי התשלומים שווה לקרן", kind: "pct", pro: true, get: (f) => f.spread },
  { key: "dur", label: 'מח"מ', def: "משך החיים הממוצע של התשלומים, משוקלל לפי סכומם", kind: "years", free: true, pro: true, get: (f) => f.duration },
];

/** What still says something of a mix that is repaid at once: the rest is of a life it does not have. */
const SHORT = new Set(["first", "irr", "spread"]);
const yearsOf = (m: number) => (m === 12 ? "שנה" : m === 24 ? "שנתיים" : m % 12 === 0 ? `${m / 12} שנים` : `${m} חודשים`);
const one = (v: number) => v.toFixed(1).replace(/\.0$/, "");
function Value({ kind, v }: { kind: Kind; v: number | null }) {
  if (v === null || !Number.isFinite(v)) return <>לא ידוע</>;
  if (kind === "money") return <Nis v={v} />;
  if (kind === "ratio") return <Num><i>₪</i>{v.toFixed(2)}</Num>;
  if (kind === "pct") return <Num>{v.toFixed(2)}%</Num>;
  return <><Num>{one(v)}</Num> שנים</>;
}
/** b less a: which way, and by how much. */
function Gap({ kind, a, b, free, than }: { kind: Kind; a: number | null; b: number | null; free?: boolean; /** What it is said against. */ than: string }) {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  const v = b - a;
  const least = kind === "money" ? 0.5 : kind === "years" ? 0.05 : 0.005;
  if (Math.abs(v) < least) return <span className="ck-gap">זהה</span>;
  const Way = v < 0 ? ArrowDown : ArrowUp;
  return (
    <span className="ck-gap" data-tone={free ? undefined : v < 0 ? "good" : "bad"} title={`${v < 0 ? "פחות" : "יותר"} ${than}`}>
      <Way size={13} weight="bold" aria-label={v < 0 ? "פחות" : "יותר"} />
      <span>
        <Value kind={kind} v={Math.abs(v)} />
      </span>
    </span>
  );
}

type Year = { pay: number; paid: number; left: number };
/** A mix by the end of a year, or of the balloon that ends in it: the highest month in it, all that was paid, and what is still owed. After its end it owes and pays nothing. */
function yearOf(f: MixFigures, y: number, until: number | null): Year {
  const end = Math.min(y * 12, until ?? Infinity);
  const at = atPayment(f, Math.min(end, f.months));
  const within = f.payments.slice((y - 1) * 12, end);
  return { pay: within.length ? Math.max(...within) : 0, paid: at.paidSoFar, left: end >= f.months ? 0 : at.balance };
}
/** The same three by the month, for the graph. Month 0 is today. */
function runs(f: MixFigures) {
  let paid = 0;
  const cost = [0];
  const left = [f.principal];
  for (let m = 1; m <= f.months; m++) {
    paid += f.payments[m - 1] ?? 0;
    left[m] = m === f.months ? 0 : f.balances[m - 1] ?? 0;
    cost[m] = paid - (f.principal - left[m]);
  }
  return { pay: level([f.payments[0] ?? 0, ...f.payments]), left, cost };
}

type Metric = "pay" | "left" | "cost";
const METRICS: { id: Metric; label: string }[] = [
  { id: "pay", label: "החזר חודשי" },
  { id: "left", label: "יתרת החוב" },
  { id: "cost", label: "ריבית והצמדה" },
];
const ROWS: { key: keyof Year; label: string; def: string; free?: true }[] = [
  { key: "pay", label: "החזר חודשי", def: "התשלום הגבוה ביותר באותה שנה" },
  { key: "paid", label: "שולם עד אז", def: "סך התשלומים מהיום ועד סוף השנה", free: true },
  { key: "left", label: "יתרת החוב", def: "מה שנשאר לשלם מהקרן בסוף השנה", free: true },
];

/** What was paid by a month and what is owed then, over the principal: all of it, where the month is past its end. */
const costBy = (f: MixFigures, m: number) => (m >= f.months ? f.cost : atPayment(f, m).costSoFar);

/** A mix as one bar: what is borrowed, what it costs, and beside the cheaper one what is saved. */
function Parts({ name, principal, cost, most, side, saved }: { name: string; principal: number; cost: number; most: number; side: "was" | "now"; saved: number }) {
  const w = (v: number) => ({ width: `${(100 * Math.max(0, v)) / most}%` });
  return (
    <div className="ck-parts" data-side={side}>
      <p>
        <span title={name}>{name}</span>
        <Nis v={principal + cost} />
      </p>
      <span className="ck-bar" aria-hidden>
        <i data-k="principal" style={w(principal)} />
        <i data-k="cost" style={w(cost)} />
        {saved > 0 && <i data-k="saved" style={w(saved)} />}
      </span>
    </div>
  );
}

export default function Compare({ activeMixId, compareMixId, mixes, assume, discountRate, source, control, heads, turned, onDuplicate, onShare }: {
  activeMixId: string | null;
  /** The other mix; "": none. */
  compareMixId: string;
  mixes: Mix[];
  /** The board's prices. */
  assume: Assume;
  discountRate: number;
  /** The forecast it stands on. */
  source?: ReactNode;
  /** The list the other mix is chosen from, where there is none; and the lists over the two columns. */
  control?: ReactNode;
  heads: { was: ReactNode; now: ReactNode };
  /** The original is the open one: what the other mix does to it is still the question, so the pair is turned. */
  turned?: boolean;
  onDuplicate?: () => void;
  onShare?: (pair: { activeId: string; otherId: string }) => void;
}) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLElement>(null);
  const active = mixes.find((m) => m.id === activeMixId) ?? null;
  const other = mixes.find((m) => m.id === compareMixId && m.id !== activeMixId) ?? null;
  const now = turned && other ? other : active;
  const was = turned && other ? active : other;
  const B = useMemo(() => (now ? mixFigures(owedOnly(now.loans ?? []), assume, discountRate) : null), [now, assume, discountRate]);
  const A = useMemo(() => (was ? mixFigures(owedOnly(was.loans ?? []), assume, discountRate) : null), [was, assume, discountRate]);

  const years = A && B ? Math.ceil(Math.max(A.months, B.months) / 12) : 0;
  // (The tenth year, or the middle of a mix too short for it to say anything.)
  const [picked, setPicked] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("pay");
  const drawn = useMemo(() => (A && B ? { a: runs(A), b: runs(B) } : null), [A, B]);
  /** A balloon among the two (balloon-mix.ts): they are measured up to the first of them. */
  const until = pairEnd(was, now);
  /** (Past it the debt is not gone, and nothing is said of the years after.) */
  const last = until ? Math.max(1, Math.ceil(until / 12)) : years;
  const span = until ?? years * 12;
  // (Another pair is another question: the year chosen for the last one is not carried into it.)
  const pair = `${was?.id}|${now?.id}`;
  const [asked, setAsked] = useState(pair);
  if (asked !== pair) {
    setAsked(pair);
    setPicked(null);
  }
  const year = Math.min(Math.max(1, picked ?? (until ? last : years < 15 ? Math.ceil(years / 2) : 10)), last || 1);
  const graph = useMemo(() => {
    if (!drawn || !was || !now) return null;
    // (With a balloon the graph ends where the comparison does: what lies between the lines after it is nobody's saving.)
    const of = (r: typeof drawn.a) => (metric === "pay" ? r.pay.flat : r[metric]).slice(0, span + 1);
    const seen = (xs: [number, number][]) => xs.filter(([m]) => m <= span);
    return {
      lines: [
        { color: INK.was, name: was.mix_name, v: of(drawn.a) },
        { color: INK.now, name: now.mix_name, v: of(drawn.b) },
      ],
      pins: metric === "pay" ? [...pinOf({ color: INK.was }, seen(drawn.a.pay.balloons)), ...pinOf({ color: INK.now }, seen(drawn.b.pay.balloons))] : [],
    };
  }, [drawn, metric, was, now, span]);
  // (The whole of it in sight when it is opened: the board over it takes half of the window.)
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const blank = (text: string, key?: ReactNode) => (
    <section className="ck" data-blank ref={box}>
      {active && control && (
        <div className="ck-pick">
          <b>{active.mix_name}</b> מול {control}
        </div>
      )}
      <Scales size={26} weight="duotone" aria-hidden />
      <p>{text}</p>
      {key}
    </section>
  );
  if (!active) return blank("בחרו תמהיל להצגה.");
  if (mixes.length < 2)
    return blank(
      "יש תמהיל אחד בלבד בלוח. שכפלו אותו או בנו תמהיל חדש, וההפרש יופיע כאן בכל שדה.",
      onDuplicate && (
        <button type="button" className="ck-key" onClick={onDuplicate}>
          שכפול התמהיל
        </button>
      ),
    );
  if (!other) return blank("בחרו תמהיל להשוואה.");
  if (!A || !B || !now || !was || !graph) return blank(`אין סכומים ותקופות ב${(!B ? now : was)?.mix_name ?? "תמהיל"}, ולכן אין מה להשוות.`);

  /** Money each side gives over the debts of today: the client's to keep, and no cost of the mix. */
  const extra = raisedOf(now) - raisedOf(was);
  const end = until ?? Math.max(A.months, B.months);
  const [ca, cb] = [costBy(A, end), costBy(B, end)];
  const saved = A.principal + ca - (B.principal + cb - extra);
  const most = Math.max(A.principal + ca, B.principal + cb - extra, 1);
  const month = B.firstTyped - A.firstTyped;
  const [ya, yb] = [yearOf(A, year, until), yearOf(B, year, until)];
  const upTo = ya.paid + ya.left - (yb.paid + yb.left - extra);
  const flat = !asEcon(assume).forecast;
  const alike = Math.abs(A.amount - (B.amount - extra)) / Math.max(A.amount, 1) < 0.03;
  const than = was.is_base ? "מהיום" : `מ${was.mix_name}`;
  /** What is repaid at once: that month's payment over the instalments beside it. */
  const lump = until ? Math.max(...[[was, A] as const, [now, B] as const].map(([m, f]) => (balloonEnd(m) === until ? (f.payments[until - 1] ?? 0) - (f.payments[until - 2] ?? 0) : 0))) : 0;
  const till = until ? `עד סוף הבלון, ${yearsOf(until)}` : "בסך הכול";

  return (
    <section className="ck" ref={box} aria-label="השוואת תמהילים">
      <div className="ck-card">
        <aside className="ck-verdict">
          <h2>השוואת תמהילים</h2>
          <p className="ck-sum" data-tone={Math.abs(saved) < 1 ? undefined : saved > 0 ? "good" : "bad"}>
            <strong>
              <i>₪</i>
              <NumberFlow value={Math.round(Math.abs(saved))} locales="he-IL" />
            </strong>
            {Math.abs(saved) < 1 ? "אותה עלות" : `${saved > 0 ? "חיסכון" : "תוספת"} ${till}`}
          </p>
          <p className="ck-month">
            {Math.abs(month) < 1 ? (
              <>
                אותו החזר ראשון, <Nis v={B.firstTyped} />
              </>
            ) : (
              <>
                <b>
                  <Nis v={Math.abs(month)} /> {month < 0 ? "פחות" : "יותר"} בחודש
                </b>
                <span>
                  מ-
                  <Nis v={A.firstTyped} /> ל-
                  <Nis v={B.firstTyped} />
                </span>
              </>
            )}
          </p>
          <div className="ck-both" data-tone={saved < 0 ? "bad" : undefined}>
            <Parts name={was.mix_name} principal={A.principal} cost={ca} most={most} side="was" saved={-saved} />
            <Parts name={now.mix_name} principal={B.principal - extra} cost={cb} most={most} side="now" saved={saved} />
            <p className="ck-legend" aria-hidden>
              <span data-k="principal">קרן</span>
              <span data-k="cost">{until ? "ריבית עד סוף הבלון" : "ריבית והצמדה"}</span>
              {Math.abs(saved) >= 1 && <span data-k="saved">{saved > 0 ? "נחסך" : "הפער"}</span>}
            </p>
          </div>
          <div className="ck-end">
            {onShare && (
              <button type="button" className="ck-key" disabled={!!until} title={until ? "עמוד הלקוח מציג חיסכון עד סוף המשכנתא, ובלון נסגר הרבה לפני" : undefined} onClick={() => onShare({ activeId: now.id, otherId: was.id })}>
                <PresentationChart size={18} weight="bold" aria-hidden />
                שיתוף עם הלקוח
              </button>
            )}
            {source}
          </div>
        </aside>

        <div className="ck-fields">
          <table>
            <thead>
              <tr>
                <td />
                {[was, now].map((m, k) => (
                  <th key={k} scope="col">
                    <i data-side={k ? "now" : "was"} aria-hidden />
                    {(k ? heads.now : heads.was) ?? <b>{m.mix_name}</b>}
                  </th>
                ))}
                <th scope="col">הפרש</th>
              </tr>
            </thead>
            {[FIELDS.filter((f) => !f.pro), FIELDS.filter((f) => f.pro)].map((fields, i) => (
              <tbody key={i}>
                {fields.map((f) => (
                  <tr key={f.key}>
                    <th scope="row" title={f.key === "npv" && flat ? `ערך נוכחי של התשלומים בהיוון קבוע של ${discountRate}%, פחות הקרן` : f.def}>
                      {f.label}
                    </th>
                    {[A, B].map((m, k) => (
                      <td key={k}>
                        <Value kind={f.kind} v={f.get(m)} />
                        {f.note && <em>{f.note(m)}</em>}
                      </td>
                    ))}
                    <td>
                      <Gap kind={f.kind} a={f.get(A)} b={f.get(B)} free={f.free || (!!until && !SHORT.has(f.key))} than={than} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
          {until && (
            <p className="ck-note">
              תשלום הבלון, <Nis v={lump} />, נסגר במכירה או במחזור, ולכן ההשוואה היא עד סוף הבלון.
            </p>
          )}
          {[was, now].map((m) => {
            const r = raisedNow(m);
            return r.cash + r.closes >= 1 ? (
              <p key={m.id} className="ck-note">
                {m.mix_name}
                {r.cash >= 1 && (
                  <>
                    {" "}
                    נותן ללקוח גם <Nis v={r.cash} />
                  </>
                )}
                {r.closes >= 1 && (
                  <>
                    {r.cash >= 1 ? ", ו" : " "}
                    סוגר גם <Nis v={r.closes} /> שעומדים לפירעון היום ואינם בטבלה
                  </>
                )}
                . זה לא נספר כתוספת.
              </p>
            ) : null;
          })}
          {!alike && (
            <p className="ck-note">
              {until ? (
                <>
                  הסכומים שנלווים שונים, ולכן כדאי לבדוק גם את ה<b>שת&quot;פ</b>.
                </>
              ) : (
                <>
                  הסכומים שנלווים שונים, ולכן ההשוואה ההוגנת היא לפי <b>החזר לשקל</b> ו<b>שת&quot;פ</b>.
                </>
              )}
            </p>
          )}
        </div>

        <section className="ck-time" aria-label="לאורך השנים">
          <Segment id="ck" label="מה מוצג בגרף" items={METRICS} value={metric} onPick={setMetric} />
          <Plot
            lines={graph.lines}
            months={span}
            height={208}
            floor={0}
            after={metric === "cost" ? "hold" : "zero"}
            gap={metric === "left" ? null : [1, 0]}
            pins={graph.pins.length ? graph.pins : undefined}
            every={12}
            at={year * 12}
            onAt={(m) => m !== null && setPicked(Math.max(1, Math.ceil(m / 12)))}
            keep
            label={`${METRICS.find((m) => m.id === metric)!.label}, בחירת שנה`}
          />
          <table>
            <thead>
              <tr>
                <th scope="col">
                  {until && year * 12 > until ? "סוף הבלון" : <>סוף שנה <Num>{year}</Num></>}
                </th>
                <th scope="col" title={was.mix_name} aria-label={was.mix_name}>
                  <i data-side="was" />
                </th>
                <th scope="col" title={now.mix_name} aria-label={now.mix_name}>
                  <i data-side="now" />
                </th>
                <th scope="col">הפרש</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.key}>
                  <th scope="row" title={r.def}>
                    {r.label}
                  </th>
                  <td>
                    <Nis v={ya[r.key]} />
                  </td>
                  <td>
                    <Nis v={yb[r.key]} />
                  </td>
                  <td>
                    <Gap kind="money" a={ya[r.key]} b={yb[r.key]} free={r.free} than={than} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  {upTo < 0 ? "נוסף עד אז" : "נחסך עד אז"}
                </th>
                <td>
                  <b data-tone={Math.abs(upTo) < 1 ? undefined : upTo > 0 ? "good" : "bad"}>
                    <Nis v={Math.abs(upTo)} />
                  </b>
                </td>
              </tr>
            </tfoot>
          </table>
        </section>
      </div>
    </section>
  );
}
