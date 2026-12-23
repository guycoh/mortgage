"use client";

// לאורך השנים, for CREDIS.
//
// One month runs through every graph: point at a year on any of them and the
// others stand on the same one, and the figures in each head become that
// month's. The payment is drawn largest because it is the question a client
// asks; under it, what the interest adds up to, the debt, the rate, and what a
// payment is made of.
//
// The figures are the comparison's and the grid's own (buildMixLine,
// buildTimeline). Nothing is worked out here but a running sum.

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Plot, { Bars, CardRows, Diff, KIN, Val, inkOf, type Kin, type Line, type Pin } from "./plot";
import { PATH_LABEL, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { buildMixLine, buildTimeline, type MixLine, type TrackSeries } from "@/app/aa115test/_102/lib/timeline";
import { asEcon, type Assume } from "@/app/aa115test/_102/lib/price";
import { HORIZON, inflationAt, nominalAt } from "@/app/aa115test/_102/lib/forecast";
import { atPayment, type MixFigures } from "@/app/aa115test/_102/lib/compare-metrics";
import "./plot.css";

const SPLIT = [
  { key: "principal", label: "קרן", color: "#2b4aa8" },
  { key: "indexation", label: "הצמדה", color: "#7fa0f0" },
  { key: "interest", label: "ריבית", color: "#cf7a0e" },
] as const;
const MARKET = { rate: "#2b4aa8", cpi: "#cf7a0e" };

/** A month this many times its neighbours is a balloon, not an instalment. */
const BALLOON = 3;

/** By month, from today: month 0 stands where month 1 does unless it is given. */
const byMonth = (pts: [number, number][]) => {
  const v: number[] = [];
  for (const [m, x] of pts) v[m] = x;
  if (v[0] === undefined) v[0] = v[1] ?? 0;
  return v;
};

/**
 * The payment without its balloons, and the balloons. A balloon stands alone:
 * a month, two at most, far above the one before it and the one after. A loan
 * that is simply dearer for its first two years is not one.
 */
function level(v: number[]) {
  const balloons: [number, number][] = [];
  const flat = v.slice();
  for (let m = 2; m < v.length; m++) {
    const over = (k: number) => v[k] > flat[m - 1] * BALLOON;
    if (!over(m)) continue;
    const end = m + 1 < v.length && over(m + 1) ? m + 1 : m;
    const after = v[end + 1] ?? 0;
    if (v[m] <= after * BALLOON || v[end] <= after * BALLOON) continue;
    for (let k = m; k <= end; k++) {
      balloons.push([k, v[k]]);
      flat[k] = flat[m - 1];
    }
    m = end;
  }
  return { flat, balloons };
}

/** The cost so far at each year's end; the last is the sum the comparison quotes, to the shekel. */
const running = (l: MixLine) => {
  let sum = 0;
  const v = l.yearCost.map((x) => (sum += x));
  const whole = Math.round(l.totalPaid - l.principal);
  if (Math.abs(whole - sum) <= v.length) v[v.length - 1] = whole;
  return v;
};

/** The curve under the rates trembles by hundredths of a point. The line is drawn
 *  as the half-year's mean where nothing really moves; a real step stays sharp,
 *  and every figure quoted is the month's own. */
const steady = (v: number[], within = 0.12) =>
  v.map((x, m) => {
    if (m < 6 || m > v.length - 7) return x;
    const near = v.slice(m - 6, m + 7);
    return Math.max(...near) - Math.min(...near) > within ? x : near.reduce((s, q) => s + q, 0) / 13;
  });

const yearOf = (m: number) => Math.max(1, Math.ceil(m / 12));

function BalloonNote({ items }: { items: [number, number][] }) {
  const top = Math.max(...items.map(([, v]) => v));
  return (
    <>
      {items.length === 1 ? "תשלום בלון" : `${items.length} תשלומי בלון, עד`} <Val v={top} />
    </>
  );
}

const pinOf = (l: { kin?: Kin; color?: string }, items: [number, number][]): Pin[] =>
  items.length ? [{ ...l, items, label: <BalloonNote items={items} /> }] : [];

/* ------------------------------------------------------------------ parts */

function Pane({ title, when, figs, wide, children }: { title: string; when?: string; figs?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <section className="cr-pane" data-wide={wide || undefined}>
      <header>
        <h3>{title}</h3>
        <div className="cr-read">
          {when && <span className="cr-read-when">{when}</span>}
          {figs}
        </div>
      </header>
      {children}
    </section>
  );
}

function Fig({ ink, name, v, unit, box }: { ink: string; name?: string; v: number | undefined; unit?: "money" | "pct"; box?: boolean }) {
  return (
    <span className="cr-read-fig">
      <i data-box={box || undefined} style={{ background: ink }} />
      {name && <span>{name}</span>}
      {v === undefined ? <span className="cr-val">אין</span> : <Val v={v} unit={unit} />}
    </span>
  );
}

export function Names({ lines }: { lines: { kin?: Kin; color?: string; name: string }[] }) {
  return (
    <div className="cr-names">
      {lines.map((l) => (
        <span key={l.name}>
          <i style={{ background: inkOf(l) }} data-kin={l.kin} />
          {l.name}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- the running cost */

/** ריבית והצמדה, added up year by year, for the two mixes. */
export function CostGap({
  now,
  was,
  names,
  kin,
  at,
  onAt,
  height,
  keep,
}: {
  /** The sum at the end of each year. */
  now: number[];
  was: number[];
  names: { now: string; was: string };
  kin: { now: Kin; was: Kin };
  at: number | null;
  onAt: (m: number | null) => void;
  height: number;
  keep?: boolean;
}) {
  const n = Math.max(now.length, was.length);
  const lines = useMemo<Line[]>(() => {
    // a straight run between the year ends, which are the figures there are
    const run = (ends: number[]) => {
      const v = [0];
      for (let y = 0; y < n; y++) {
        const a = y ? (ends[Math.min(y, ends.length) - 1] ?? 0) : 0;
        const b = ends[Math.min(y, ends.length - 1)] ?? a;
        for (let m = 1; m <= 12; m++) v.push(a + ((b - a) * m) / 12);
      }
      return v;
    };
    return [
      { kin: kin.was, name: names.was, v: run(was) },
      { kin: kin.now, name: names.now, v: run(now) },
    ];
  }, [now, was, n, names.now, names.was, kin.now, kin.was]);
  return (
    <Plot
      lines={lines}
      months={n * 12}
      height={height}
      floor={0}
      gap={GAP}
      every={12}
      at={at === null ? null : Math.ceil(at / 12) * 12}
      onAt={onAt}
      keep={keep}
      label="ריבית והצמדה שהצטברו"
      card={
        keep
          ? undefined
          : (m) => (
              <CardRows
                title={`עד סוף שנה ${m / 12}`}
                rows={[...lines].map((l) => ({ ink: inkOf(l), name: l.name, v: l.v[m] ?? 0 }))}
                foot={<Diff now={lines[1].v[m] ?? 0} was={lines[0].v[m] ?? 0} />}
              />
            )
      }
    />
  );
}
/** The new mix is the second line; the gap favours it. */
const GAP: [number, number] = [1, 0];

/** The sums the comparison quotes, at every year's end. */
export const costByYear = (f: MixFigures, years: number) => Array.from({ length: years }, (_, i) => atPayment(f, (i + 1) * 12).costSoFar);

/** The comparison's graph: the year it is left on is the year its figures speak of. */
export function CompareCost({
  a,
  b,
  names,
  kin,
  years,
  year,
  onYear,
}: {
  a: MixFigures;
  b: MixFigures;
  names: { a: string; b: string };
  kin: { now: Kin; was: Kin };
  years: number;
  year: number;
  onYear: (y: number) => void;
}) {
  const now = useMemo(() => costByYear(a, years), [a, years]);
  const was = useMemo(() => costByYear(b, years), [b, years]);
  return (
    <CostGap now={now} was={was} names={{ now: names.a, was: names.b }} kin={kin} at={year * 12} onAt={(m) => m !== null && onYear(Math.ceil(m / 12))} height={300} keep />
  );
}

/* --------------------------------------------------------------- the view */

type Side = { name: string; kin: Kin; loans: ImportedLoan[] };

export default function Years({ mix, other, assume, isBase }: { mix: Side; other: Side | null; assume: Assume; isBase: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const econ = asEcon(assume);

  const t = useMemo(() => buildTimeline(mix.loans, assume), [mix.loans, assume]);
  const a = useMemo(() => buildMixLine(mix.loans, assume), [mix.loans, assume]);
  const otherLoans = other?.loans;
  const b = useMemo(() => (otherLoans && !isBase ? buildMixLine(otherLoans, assume) : null), [otherLoans, assume, isBase]);

  if (!t || !a) return <div className="cr-years-none">צריך סכום ומספר חודשים כדי לצייר את מהלך התמהיל</div>;

  const source = econ.forecast ? `לפי תחזית ${econ.forecast.label.replace(" · ", " ")}` : `ללא תחזית, אינפלציה ${econ.inflation}%`;
  return (
    <div className="cr-years">
      <div className="cr-years-top">
        <Names lines={b && other ? [other, mix] : [mix]} />
        <span className="cr-years-src">{source}</span>
      </div>
      {b && other ? (
        <Two a={a} b={b} t={t} mix={mix} other={other} at={at} setAt={setAt} />
      ) : (
        <One a={a} t={t} mix={mix} isBase={isBase} at={at} setAt={setAt} />
      )}
      {!isBase && econ.forecast && <Market f={econ.forecast} at={at} setAt={setAt} />}
    </div>
  );
}

type Hold = { at: number | null; setAt: (m: number | null) => void };
type T = NonNullable<ReturnType<typeof buildTimeline>>;

const whenOf = (at: number | null, rest: string) => (at === null ? rest : `שנה ${yearOf(at)}`);
const cardHead = (m: number) => ({ title: `שנה ${yearOf(m)}`, sub: `חודש ${Math.max(1, m)}` });

function Two({ a, b, t, mix, other, at, setAt }: { a: MixLine; b: MixLine; t: T; mix: Side; other: Side } & Hold) {
  const months = Math.max(a.maxMonth, b.maxMonth);
  const two = useCallback(
    (now: number[], was: number[]): Line[] => [
      { kin: other.kin, name: other.name, v: was },
      { kin: mix.kin, name: mix.name, v: now },
    ],
    [mix.kin, mix.name, other.kin, other.name]
  );
  const d = useMemo(() => {
    const pa = level(byMonth(a.payment));
    const pb = level(byMonth(b.payment));
    const n = Math.max(a.yearCost.length, b.yearCost.length);
    return {
      pay: two(pa.flat, pb.flat),
      paid: { now: byMonth(a.payment), was: byMonth(b.payment) },
      pins: [...pinOf({ kin: other.kin }, pb.balloons), ...pinOf({ kin: mix.kin }, pa.balloons)],
      debt: two(byMonth(a.balance), byMonth(b.balance)),
      rate: two(steady(byMonth(a.rate)), steady(byMonth(b.rate))),
      rated: { now: byMonth(a.rate), was: byMonth(b.rate) },
      costNow: running(a),
      costWas: running(b),
      saved: Array.from({ length: n }, (_, i) => (b.yearCost[i] ?? 0) - (a.yearCost[i] ?? 0)),
    };
  }, [a, b, two, mix.kin, other.kin]);

  const m = at ?? 0;
  const get = (v: number[], past?: number) => v[m] ?? past;
  const pair = (lines: Line[], unit?: "money" | "pct", past?: number, diff = true) => {
    const now = get(lines[1].v, past);
    const was = get(lines[0].v, past);
    return (
      <>
        <Fig ink={inkOf(lines[0])} v={was} unit={unit} />
        <Fig ink={inkOf(lines[1])} v={now} unit={unit} />
        {diff && now !== undefined && was !== undefined && <Diff now={now} was={was} unit={unit} />}
      </>
    );
  };
  const card = (lines: Line[], unit: "money" | "pct" | undefined, past: number | undefined, real?: { now: number[]; was: number[] }, diff = true) =>
    function CardAt(k: number) {
      const was = (real ? real.was[k] : lines[0].v[k]) ?? past;
      const now = (real ? real.now[k] : lines[1].v[k]) ?? past;
      return (
        <CardRows
          {...cardHead(k)}
          unit={unit}
          rows={[
            ...(was === undefined ? [] : [{ ink: inkOf(lines[0]), name: lines[0].name, v: was }]),
            ...(now === undefined ? [] : [{ ink: inkOf(lines[1]), name: lines[1].name, v: now }]),
          ]}
          foot={diff && was !== undefined && now !== undefined ? <Diff now={now} was={was} unit={unit} /> : undefined}
        />
      );
    };

  const y = at === null ? null : yearOf(at);
  const last = Math.max(d.costNow.length, d.costWas.length);
  const sumAt = (v: number[]) => v[Math.min(y ?? last, v.length) - 1] ?? 0;
  const saved = y === null ? d.saved[0] : (d.saved[y - 1] ?? 0);
  const payNow = d.paid.now[at ?? 1] ?? 0;
  const payWas = d.paid.was[at ?? 1] ?? 0;

  return (
    <div className="cr-panes">
      <Pane
        wide
        title="החזר חודשי"
        when={whenOf(at, "בחודש הראשון")}
        figs={
          <>
            <Fig ink={KIN[other.kin]} v={payWas} />
            <Fig ink={KIN[mix.kin]} v={payNow} />
            <Diff now={payNow} was={payWas} />
          </>
        }
      >
        <Plot
          lines={d.pay}
          months={months}
          height={360}
          floor={0}
          step
          after="zero"
          gap={GAP}
          pins={d.pins}
          from={1}
          at={at}
          onAt={setAt}
          label="החזר חודשי"
          card={card(d.pay, "money", 0, d.paid)}
        />
      </Pane>

      <Pane
        title="ריבית והצמדה שהצטברו"
        when={y === null ? "לאורך כל התקופה" : `עד סוף שנה ${y}`}
        figs={
          <>
            <Fig ink={KIN[other.kin]} v={sumAt(d.costWas)} />
            <Fig ink={KIN[mix.kin]} v={sumAt(d.costNow)} />
            <Diff now={sumAt(d.costNow)} was={sumAt(d.costWas)} />
          </>
        }
      >
        <CostGap
          now={d.costNow}
          was={d.costWas}
          names={{ now: mix.name, was: other.name }}
          kin={{ now: mix.kin, was: other.kin }}
          at={at}
          onAt={setAt}
          height={272}
        />
      </Pane>
      <Pane
        title="חיסכון בכל שנה"
        when={whenOf(at, "בשנה הראשונה")}
        figs={
          <span className="cr-diff" data-tone={saved >= 0 ? "good" : "bad"}>
            <Val v={Math.abs(saved)} /> {saved >= 0 ? "חיסכון" : "תוספת"}
          </span>
        }
      >
        <Bars
          years={d.saved.map((v) => [{ color: v >= 0 ? KIN[mix.kin] : KIN[other.kin], v }])}
          months={months}
          height={272}
          at={at}
          onAt={setAt}
          label="חיסכון בריבית ובהצמדה בכל שנה"
          card={(k) => (
            <CardRows
              title={`שנה ${k}`}
              rows={[{ ink: d.saved[k - 1] >= 0 ? KIN[mix.kin] : KIN[other.kin], name: d.saved[k - 1] >= 0 ? "חיסכון" : "תוספת", v: Math.abs(d.saved[k - 1] ?? 0), box: true }]}
            />
          )}
        />
      </Pane>

      <Pane title="ריבית ממוצעת" when={whenOf(at, "היום")} figs={pair(two(d.rated.now, d.rated.was), "pct")}>
        <Plot lines={d.rate} months={months} height={272} unit="pct" after="stop" gap={GAP} at={at} onAt={setAt} label="ריבית ממוצעת" card={card(d.rate, "pct", undefined, d.rated)} />
      </Pane>
      <Pane title="יתרת החוב" when={whenOf(at, "היום")} figs={pair(d.debt, "money", 0, false)}>
        <Plot lines={d.debt} months={months} height={272} floor={0} after="zero" at={at} onAt={setAt} label="יתרת החוב" card={card(d.debt, "money", 0, undefined, false)} />
      </Pane>
      <Split t={t} paid={a.payment} months={months} at={at} setAt={setAt} wide />
    </div>
  );
}

/** One mix by itself: its payment (and its debt), and the tracks it is made of. */
function One({ a, t, mix, isBase, at, setAt }: { a: MixLine; t: T; mix: Side; isBase: boolean } & Hold) {
  const months = a.maxMonth;
  const d = useMemo(() => {
    const pay = byMonth(a.payment);
    const lv = level(pay);
    const drop = new Set(lv.balloons.map(([m]) => m));
    const band = (s: TrackSeries, cut: boolean) => {
      const v = byMonth(s.points);
      if (cut) for (let m = 1; m < v.length; m++) if (drop.has(m)) v[m] = v[m - 1];
      return { id: s.id, color: `var(--t${s.id})`, v };
    };
    return {
      real: pay,
      pay: [{ kin: mix.kin, name: mix.name, v: lv.flat }] as Line[],
      pins: pinOf({ kin: mix.kin }, lv.balloons),
      payBands: t.payment.map((s) => band(s, true)),
      debt: [{ kin: mix.kin, name: mix.name, v: byMonth(a.balance) }] as Line[],
      debtBands: t.balance.map((s) => band(s, false)),
      rate: [{ kin: mix.kin, name: mix.name, v: steady(byMonth(a.rate)) }] as Line[],
      rated: byMonth(a.rate),
      raw: new Map(t.payment.map((s) => [s.id, byMonth(s.points)])),
    };
  }, [a, t, mix.kin, mix.name]);

  const tracks = (bands: { id: number; v: number[] }[], real: Map<number, number[]> | null, total: number[], word: string) =>
    function CardAt(k: number) {
      return (
        <CardRows
          {...cardHead(k)}
          rows={[...bands]
            .reverse()
            .map((s) => ({ ink: `var(--t${s.id})`, name: PATH_LABEL[s.id], v: (real ? real.get(s.id)! : s.v)[k] ?? 0, box: true }))
            .filter((r) => r.v > 0)}
          foot={
            <span className="cr-diff">
              {word} <Val v={total[k] ?? 0} />
            </span>
          }
        />
      );
    };
  const names = (
    <span className="cr-read-tracks">
      {[...d.payBands].reverse().map((s) => (
        <span key={s.id} className="cr-read-fig">
          <i data-box style={{ background: s.color }} />
          <span>{PATH_LABEL[s.id]}</span>
        </span>
      ))}
    </span>
  );

  return (
    <div className="cr-panes">
      <Pane
        wide
        title="החזר חודשי"
        when={whenOf(at, "בחודש הראשון")}
        figs={
          <>
            <Fig ink={KIN[mix.kin]} v={d.real[at ?? 1] ?? 0} />
            {names}
          </>
        }
      >
        <Plot
          lines={d.pay}
          bands={d.payBands}
          pins={d.pins}
          months={months}
          height={isBase ? 440 : 360}
          floor={0}
          step
          after="zero"
          from={1}
          at={at}
          onAt={setAt}
          label="החזר חודשי"
          card={tracks(d.payBands, d.raw, d.real, "סה״כ")}
        />
      </Pane>
      {!isBase && (
        <>
          <Pane title="יתרת החוב" when={whenOf(at, "היום")} figs={<Fig ink={KIN[mix.kin]} v={d.debt[0].v[at ?? 0] ?? 0} />}>
            <Plot lines={d.debt} bands={d.debtBands} months={months} height={272} floor={0} at={at} onAt={setAt} label="יתרת החוב" card={tracks(d.debtBands, null, d.debt[0].v, "סה״כ")} />
          </Pane>
          <Pane title="ריבית ממוצעת" when={whenOf(at, "היום")} figs={<Fig ink={KIN[mix.kin]} v={d.rated[at ?? 0]} unit="pct" />}>
            <Plot
              lines={d.rate}
              months={months}
              height={272}
              unit="pct"
              after="stop"
              at={at}
              onAt={setAt}
              label="ריבית ממוצעת"
              card={(k) => <CardRows {...cardHead(k)} unit="pct" rows={d.rated[k] === undefined ? [] : [{ ink: KIN[mix.kin], name: "ריבית ממוצעת", v: d.rated[k] }]} />}
            />
          </Pane>
          <Split t={t} paid={a.payment} months={months} at={at} setAt={setAt} wide />
        </>
      )}
    </div>
  );
}

/** What each year's payments go to. The legend and the reading are one. */
function Split({ t, paid, months, at, setAt, wide }: { t: T; paid: MixLine["payment"]; months: number; wide?: boolean } & Hold) {
  const y = at === null ? 1 : yearOf(at);
  const row = t.years[y - 1];
  // a balloon's year is drawn broken, so the ordinary years keep their height
  const cap = useMemo(() => {
    const big = new Set(level(byMonth(paid)).balloons.map(([m]) => yearOf(m)));
    const sum = (r: (typeof t.years)[number]) => r.principal + r.indexation + r.interest;
    const plain = Math.max(0, ...t.years.filter((_, i) => !big.has(i + 1)).map(sum));
    return plain > 0 && t.years.some((r) => sum(r) > plain * 1.6) ? plain * 1.12 : undefined;
  }, [t, paid]);
  const parts = useMemo(() => t.years.map((r) => SPLIT.map((s) => ({ color: s.color, v: r[s.key] }))), [t]);
  return (
    <Pane
      wide={wide}
      title="על מה הולך התשלום"
      when={at === null ? "בשנה הראשונה" : `שנה ${y}`}
      figs={SPLIT.map((s) => (
        <Fig key={s.key} ink={s.color} name={s.label} v={row?.[s.key] ?? 0} box />
      ))}
    >
      <Bars
        years={parts}
        months={months}
        height={272}
        cap={cap}
        at={at}
        onAt={setAt}
        label="חלוקת התשלום השנתי לקרן, הצמדה וריבית"
        card={(k) => {
          const r = t.years[k - 1];
          if (!r) return null;
          return (
            <CardRows
              title={`שנה ${k}`}
              rows={[...SPLIT].reverse().map((s) => ({ ink: s.color, name: s.label, v: r[s.key], box: true }))}
              foot={
                <span className="cr-diff">
                  סה״כ <Val v={r.principal + r.indexation + r.interest} />
                </span>
              }
            />
          );
        }}
      />
    </Pane>
  );
}

/** The two curves every figure above is priced on. */
function Market({ f, at, setAt }: { f: NonNullable<ReturnType<typeof asEcon>["forecast"]> } & Hold) {
  const lines = useMemo<Line[]>(() => {
    const run = (fn: (m: number) => number) => {
      return steady(Array.from({ length: HORIZON + 1 }, (_, m) => fn(Math.max(1, m))));
    };
    return [
      { color: MARKET.rate, name: "ריבית בנק ישראל", v: run((m) => nominalAt(f, m)) },
      { color: MARKET.cpi, name: "אינפלציה", v: run((m) => inflationAt(f, m)) },
    ];
  }, [f]);
  const real = (i: number, m: number) => (i ? inflationAt : nominalAt)(f, Math.max(1, m));
  const k = Math.min(at ?? 0, HORIZON);
  return (
    <div className="cr-panes">
      <Pane
        wide
        title="תחזית ריבית ואינפלציה"
        when={whenOf(at, "היום")}
        figs={lines.map((l, i) => (
          <Fig key={l.name} ink={l.color!} name={l.name} v={real(i, k)} unit="pct" />
        ))}
      >
        <Plot lines={lines} months={HORIZON} height={236} unit="pct" at={at} onAt={setAt} label="תחזית ריבית ואינפלציה" card={(m) => <CardRows {...cardHead(m)} unit="pct" rows={lines.map((l, i) => ({ ink: l.color!, name: l.name, v: real(i, m) }))} />} />
      </Pane>
    </div>
  );
}
