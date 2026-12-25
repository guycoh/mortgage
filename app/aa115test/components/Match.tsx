"use client";
// THE RANKED LENDERS (owner, 2026-12-22: "present visually the most fitting גופי מימון with their match strength based on the
// customer's data"; 2026-12-23: "the visuals, the animations, the ranking, clean data, no text subtitle bloat, modern").
//
// ONE CARD, ONE LIST. The card is the lender being looked at, the best one until another is picked: its band, cut into what
// the match is made of (lib/automix/match.ts), and four figures. The list is every lender that fits, one line each, best on
// top. Picking a line moves the plate to it, re-cuts the band and rolls the figures: what moved is what changed.
//
// The strength is a length and a word, never a percent and never a count of who was taken or refused (owner, 2026-12-23): it
// orders lenders, it does not promise an approval. What is not known is hatched, and its word is אולי.
// Nothing is computed here but how to draw it.

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import NumberFlow, { NumberFlowGroup } from "@number-flow/react";
import { CaretDown } from "@phosphor-icons/react";
import { BankIcon } from "@/app/aa115test/_102/components/bankIcons";
import { TRACK_HEX } from "@/app/aa115test/_102/lib/credit";
import { TRACK_PATH } from "@/app/aa107test/lib/market";
import { MATCH_WEIGHT, toneOf, toneOfAccept, type Tone } from "@/app/aa115test/lib/automix/match";
import { CASE_MIN, LIKELY_MIN } from "@/app/aa115test/lib/automix/acceptance";
import type { AcceptView, BankFit, LenderRow, MarkView } from "@/app/aa115test/lib/automix/types";
import { useEvidence, type Said } from "@/app/aa115test/lib/evidence.client";
import "../ui/match.css";

export type Lien = "first" | "second";
/** What the lenders of the list are asked for, and the client's side of their limits. */
export type Asking = { amount: number; ltv: number | null; pti: number | null };
/** One set of words for the whole screen. */
export const WORD: Record<Tone, string> = { high: "גבוה", mid: "בינוני", low: "נמוך", maybe: "לא ידוע" };
const full = (t: Tone) => `סיכוי ${WORD[t]}`;

/**
 * THE STRENGTH, the one loud thing of the pane: three rising steps, as many full as the match is strong, hollow where too
 * little is known. (Rising to the right in Hebrew too, as every chart does: the other way round they fell.) Steps and no
 * tick: a tick reads as approved, and this orders lenders. The card wears it as a plate let into its corner, a line as a
 * chip. Only a high one is solid green.
 */
const STEPS: Record<Tone, number> = { high: 3, mid: 2, low: 1, maybe: 0 };
/** The three steps alone. */
const Steps = ({ tone }: { tone: Tone }) => (
  <svg viewBox="0 0 20 18" aria-hidden>
    {[0, 1, 2].map((i) => (
      <rect key={i} data-on={i < STEPS[tone] || undefined} style={{ "--s": i } as React.CSSProperties} x={0.8 + i * 6.9} y={11.4 - i * 5.3} width={4.6} height={5.8 + i * 5.3} rx={1.7} />
    ))}
  </svg>
);
/** One problem at one lender, in a cell of the health panel's table: the same steps, and the word for whoever does not see them. */
export const StrengthCell = ({ tone, title }: { tone: Tone; title: string }) => (
  <span className="mx-mt-str" data-tone={tone} data-cell role="img" aria-label={title} title={title}>
    <Steps tone={tone} />
  </span>
);
export function Strength({ tone, plate = false, whole = false }: { tone: Tone; /** On the card. */ plate?: boolean; /** The full words, where no column says what the word is of. */ whole?: boolean }) {
  return (
    <span className="mx-mt-str" data-tone={tone} data-plate={plate || undefined}>
      <Steps tone={tone} />
      {plate || whole ? full(tone) : WORD[tone]}
    </span>
  );
}
export const StrengthOf = ({ a }: { a: AcceptView }) => <Strength tone={toneOfAccept(a)} whole />;

const EASE = [0.16, 1, 0.3, 1] as const;
const ROLL = { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" };
const pc = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const int = (x: number) => Math.round(Math.abs(x)).toLocaleString("he-IL");
/** A price as the card rolls it: toFixed read 7.85 as 7.8 beside the card's 7.9. */
const price1 = new Intl.NumberFormat("he-IL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const Nis = ({ v }: { v: number }) => (
  <span className="mx-num" dir="ltr">
    <i>₪</i>
    {int(v)}
  </span>
);
/** What the match is made of, in the order the band is cut. */
const PIECES = [
  { k: "approve", name: "סיכוי אישור" },
  { k: "price", name: "מחיר" },
  { k: "room", name: "מרווח ביטחון" },
] as const;

function Band({ r, named = false }: { r: LenderRow; named?: boolean }) {
  const m = r.match!;
  return (
    <span className="mx-mt-band" data-named={named || undefined} aria-hidden>
      {PIECES.map((p) => {
        const thin = p.k === "approve" && m.thin;
        return (
          <i key={p.k} data-k={p.k} data-thin={thin || undefined} style={{ width: `${m[p.k] * MATCH_WEIGHT[p.k] * 100}%` }}>
            {named && <span>{thin ? "אולי" : p.name}</span>}
          </i>
        );
      })}
    </span>
  );
}

/* ---------------------------------------------------------------- the card */

/** A figure over its one line. It rolls to the lender picked, and from nothing when the card first opens. */
function Fig({ name, v, digits = 0, unit, word = false, maybe, title, children }: { name: string; v: number; digits?: number; unit: string; /** The unit is a word, read after the figure in Hebrew. */ word?: boolean; maybe?: boolean; title?: string; children?: React.ReactNode }) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setLive(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div title={title}>
      <dt>{name}</dt>
      <dd>
        <span className="mx-mt-v" data-word={word || undefined}>
          {maybe && <small>אולי</small>}
          <NumberFlow value={live ? v : 0} locales="he-IL" format={{ minimumFractionDigits: digits, maximumFractionDigits: digits }} spinTiming={ROLL} transformTiming={ROLL} opacityTiming={ROLL} />
          <i>{unit}</i>
        </span>
        <span className="mx-mt-sub">{children}</span>
      </dd>
    </div>
  );
}

const TRACKS = [
  { k: "prime", name: "פריים" },
  { k: "kz", name: "ק״צ" },
  { k: "klz", name: "קל״צ" },
] as const;

/** What a lender's answer to one problem is called. */
export const toneOfMark = (m: MarkView): Tone => (m.thin ? "maybe" : m.p >= LIKELY_MIN && !m.past ? "high" : m.p >= CASE_MIN ? "mid" : "low");
function Mark({ m }: { m: MarkView }) {
  return (
    <li>
      <span>{m.word}</span>
      <span className="mx-mt-meter" aria-hidden>
        <i data-thin={m.thin || undefined} style={{ width: `${m.p * 100}%` }} />
      </span>
      <b>{WORD[toneOfMark(m)]}</b>
    </li>
  );
}

/** What was said of the lender that this client meets. */
const heard = (said: Said[] | undefined, fit: BankFit, { ltv, pti }: Asking, lien: Lien, signs: string[]) => {
  const worth = fit.ask.first.ltv ? fit.ask.first.amount / fit.ask.first.ltv : null;
  return (said ?? []).filter(
    (s) =>
      (!s.lien || s.lien === lien) &&
      (s.ltv === undefined || (ltv !== null && ltv >= s.ltv)) &&
      (s.age === undefined || (fit.client.age !== null && fit.client.age >= s.age)) &&
      (s.pti === undefined || (pti !== null && pti >= s.pti)) &&
      (!s.signs || s.signs.some((x) => signs.includes(x))) &&
      (s.value === undefined || (worth !== null && worth <= s.value))
  );
};

function Card({ r, id, fit, asking: ask, lien, inMix, more, onMore }: { r: LenderRow; id: string; fit: BankFit; asking: Asking; lien: Lien; inMix: boolean; more: boolean; onMore: (v: boolean) => void }) {
  const calm = useReducedMotion();
  const ev = useEvidence();
  const tone = toneOf(r);
  const said = heard(ev?.says?.[r.name], fit, ask, lien, (r.marks ?? []).map((m) => m.sign));
  const tags = [inMix ? "בתמהיל הפתוח" : null, r.own ? "הבנק הנוכחי" : null, r.senior ? "גיל שלישי" : null].filter((x): x is string => !!x);
  const swap = calm ? {} : { initial: { opacity: 0, y: 14, filter: "blur(6px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, exit: { opacity: 0, y: -10, filter: "blur(6px)" }, transition: { duration: 0.32, ease: EASE } };
  return (
    <section className="mx-mt-card" data-tone={tone} aria-live="polite" aria-label={`${r.name}, ${full(tone)}`}>
      <div className="mx-mt-top">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={id} className="mx-mt-id" {...swap}>
            <BankIcon source={r.name} size={44} />
            <h3>
              <bdi>{r.name}</bdi>
            </h3>
            {tags.map((t) => (
              <em key={t}>{t}</em>
            ))}
          </motion.div>
        </AnimatePresence>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.strong key={tone} {...swap}>
            <Strength tone={tone} plate />
          </motion.strong>
        </AnimatePresence>
      </div>
      <Band r={r} named />
      <NumberFlowGroup>
        <dl className="mx-mt-figs">
          <Fig name="מחיר" v={r.allIn} digits={1} unit="%" title="ריבית משוקללת של שני המסלולים הזולים, ועוד פתיחת התיק על פני 5 שנים">
            {r.feeEstimated ? "אולי " : ""}
            {r.kind === "bank" && !r.senior ? <Nis v={r.fee * ask.amount} /> : pc(r.fee, r.fee < 0.01 ? 2 : 1)} פתיחת תיק
          </Fig>
          <Fig name="מימון עד" v={(r.ltvCap ?? 0.8) * 100} unit="%" maybe={r.ltvCap === null} title={lien === "second" ? "שני השעבודים יחד, משווי הנכס" : "משווי הנכס"}>
            {ask.ltv === null ? "שווי לא הוזן" : `${pc(ask.ltv)} ללקוח`}
          </Fig>
          <Fig name="החזר עד" v={(r.pti ?? 0.5) * 100} unit="%" maybe={r.pti === null} title="מההכנסה נטו">
            {ask.pti === null ? "הכנסה לא הוזנה" : `היום ${pc(ask.pti)}`}
          </Fig>
          <Fig name="תקופה עד" v={r.years} unit="שנים" word>
            {r.minAmount ? (
              <>
                מ-
                <Nis v={r.minAmount} />
              </>
            ) : null}
          </Fig>
        </dl>
      </NumberFlowGroup>
      <button type="button" className="mx-mt-more" aria-expanded={more} onClick={() => onMore(!more)}>
        פירוט
        <CaretDown size={12} weight="bold" aria-hidden />
      </button>
      <div className="mx-mt-deep" data-open={more || undefined} inert={!more}>
        <div>
          <div className="mx-mt-deep-in">
            {r.marks?.length ? (
              <ul className="mx-mt-marks">
                {r.marks.map((m) => (
                  <Mark key={m.sign} m={m} />
                ))}
              </ul>
            ) : null}
            <ul className="mx-mt-tracks">
              {TRACKS.map((t) => {
                const v = r.rates[t.k] ?? r.guess?.[t.k];
                if (v === undefined) return null;
                const guess = r.rates[t.k] === undefined;
                return (
                  <li key={t.k} title={guess ? "המלווה לא פרסם מחיר למסלול הזה: לפי השוק" : undefined}>
                    <i style={{ background: TRACK_HEX[TRACK_PATH[t.k]] }} />
                    {t.name}
                    <b className="mx-n">
                      {guess && <small>אולי </small>}
                      {v.toFixed(2)}%
                    </b>
                  </li>
                );
              })}
              {r.loansAt !== undefined && (
                <li title="כסף לכל מטרה: ההלוואות שנכנסות לעסקה">
                  <i data-loans />
                  ההלוואות
                  <b className="mx-n">{r.loansAt.toFixed(2)}%</b>
                </li>
              )}
            </ul>
            {(said.length > 0 || r.conditional.length > 0 || !!r.kept) && (
              <ul className="mx-mt-said">
                {!!r.kept && (
                  <li>
                    <Nis v={r.kept} /> מהמשכנתא זולים מכסף חדש ונשארים כמו שהם. בנק אחר היה מחליף גם אותם.
                  </li>
                )}
                {said.map((x) => (
                  <li key={x.t} title={`נאמר בשיחה, ${x.d}`}>
                    {x.t}
                  </li>
                ))}
                {r.conditional.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- the list */

export function LenderBoard({ rows, fit, asking, lien, mixKeys = [] }: { rows: LenderRow[]; fit: BankFit; asking: Asking; lien: Lien; /** The lenders the open mix is priced at. */ mixKeys?: string[] }) {
  const calm = useReducedMotion();
  // (By name: the same lender is the same line on both liens, and is seen moving up or down between them.)
  const seen = new Map<string, number>();
  const lines = rows.map((r) => {
    const nth = (seen.get(r.name) ?? 0) + 1;
    seen.set(r.name, nth);
    return { r, id: `${r.name}-${nth}` };
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const cur = lines.find((l) => l.id === picked) ?? lines[0];
  // The bands draw one after the other once, when the pane opens; after that a change is drawn at once.
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setEntering(false), 1100);
    return () => clearTimeout(t);
  }, []);
  const list = useRef<HTMLDivElement>(null);
  const step = (e: React.KeyboardEvent) => {
    const at = lines.indexOf(cur);
    const to = e.key === "ArrowDown" ? at + 1 : e.key === "ArrowUp" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? lines.length - 1 : null;
    if (to === null || !lines[to]) return;
    e.preventDefault();
    setPicked(lines[to].id);
    list.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[to]?.focus();
  };
  return (
    <div className="mx-mt" data-entering={entering || undefined}>
      {/* The card stays in sight while the list runs under it: a line picked far down is still seen landing in it. */}
      <div className="mx-mt-stick" data-more={more || undefined}>
        <Card r={cur.r} id={cur.id} fit={fit} asking={asking} lien={lien} inMix={mixKeys.includes(cur.r.key)} more={more} onMore={setMore} />
        <div className="mx-mt-h" aria-hidden>
          <span>סיכוי</span>
          <span>מחיר</span>
          <span>מימון</span>
        </div>
      </div>
      <div className="mx-mt-list" ref={list} role="radiogroup" aria-label="גופי מימון לפי סיכוי לאישור" onKeyDown={step}>
        {lines.map(({ r, id }, i) => {
          const on = id === cur.id;
          const tone = toneOf(r);
          return (
            <motion.button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              aria-label={`${i + 1}. ${r.name}, ${full(tone)}, מחיר ${price1.format(r.allIn)}%, מימון עד ${pc(r.ltvCap ?? 0.8)}`}
              className="mx-mt-row"
              data-kind={r.kind}
              data-tone={tone}
              style={{ "--i": i } as React.CSSProperties}
              layout={calm ? false : "position"}
              transition={{ duration: 0.42, ease: EASE }}
              onClick={() => setPicked(id)}
            >
              {on && <motion.span className="mx-mt-plate" layoutId="mx-mt-on" transition={{ duration: calm ? 0 : 0.36, ease: EASE }} />}
              <span className="mx-mt-rank mx-n">{i + 1}</span>
              <BankIcon source={r.name} size={28} />
              <span className="mx-mt-name">
                <bdi>{r.name}</bdi>
                {mixKeys.includes(r.key) && <i title="המלווה של התמהיל הפתוח" />}
              </span>
              <Band r={r} />
              <Strength tone={tone} />
              <span className="mx-n">{price1.format(r.allIn)}%</span>
              <span className="mx-n">{r.ltvCap === null ? "אולי" : pc(r.ltvCap)}</span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
