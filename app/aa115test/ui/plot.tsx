"use client";

// CREDIS's own graph.
//
// THE ORIGINAL IS A BOLD RED LINE AND THE NEW MIX IS GREEN, wherever the two
// are drawn together, and what lies between them is filled: green while the new
// mix is the cheaper of the two, red while it is the dearer. The gap is the
// answer, so it is drawn and not left to be measured by eye. The original is
// also the wider stroke, so where the two run together the red still shows on
// both sides of the green.
//
// Plain SVG at real pixels, in the page's own type. The graphs of a view share
// one month: `at` is held by the view, a pointer on any of them moves all.

import { memo, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

export type Kin = "old" | "new" | "alt";
/** v[m] is the value at month m; the line ends where the array does. */
export type Line = { kin?: Kin; color?: string; name: string; v: number[] };
export type Band = { color: string; v: number[] };
/** A balloon: too tall for the scale, so it is a mark above it. */
export type Pin = { kin?: Kin; color?: string; items: [number, number][]; label: ReactNode };

export const KIN: Record<Kin, string> = { old: "var(--plum-3)", new: "var(--ax)", alt: "var(--n66)" };
export const inkOf = (l: { kin?: Kin; color?: string }) => l.color ?? KIN[l.kin ?? "new"];

const still = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [seen, setSeen] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = () => setW(Math.round(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    // It draws itself when it is first looked at, not while it is off the page.
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setSeen(true), { threshold: 0.2 });
    io.observe(el);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, []);
  return { ref, w, seen };
}

/* ------------------------------------------------------------------ scales */

const tidy = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
const short = (n: number): string =>
  n < 0 ? `-${short(-n)}` : n >= 1e6 ? `${tidy((n / 1e6).toFixed(2))}M` : n >= 1000 ? `${tidy((n / 1000).toFixed(1))}K` : tidy(n.toFixed(0));
const tick = (n: number, unit: "money" | "pct") => (unit === "pct" ? `${tidy(n.toFixed(2))}%` : short(n));

/** A round step, and the round floor and ceiling that hold the values. */
function scaleOf(lo: number, hi: number, floor: number | undefined, count: number) {
  const span = Math.max(hi - (floor ?? lo), 1e-6);
  const raw = span / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((k) => k * p >= raw * 0.999) ?? 10) * p;
  const min = floor ?? Math.floor((lo - span * 0.12) / step) * step;
  const max = Math.ceil((hi + span * 0.04) / step) * step;
  const at: number[] = [];
  for (let v = min; v <= max + step / 1000; v += step) at.push(Math.round(v / step) * step);
  return { min, max, at };
}

const yearStep = (months: number) => (months > 252 ? 5 : months > 144 ? 3 : months > 72 ? 2 : 1);

/* ------------------------------------------------------------------- paths */

type Frame = { ys: number[][]; ends: number[] };

/** The corners of a line up to month `to`; a payment moves in steps. */
function corners(X: number[], ys: number[], to: number, step: boolean): [number, number][] {
  const out: [number, number][] = [[X[0], ys[0]]];
  for (let i = 1; i <= to; i++) {
    if (step) {
      if (ys[i] !== ys[i - 1]) out.push([X[i - 1], ys[i]]);
      out.push([X[i], ys[i]]);
    } else out.push([X[i], ys[i]]);
  }
  return out;
}
const pen = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

const resample = (from: Frame, to: Frame): Frame => ({
  ys: to.ys.map((b, k) => {
    const a = from.ys[k];
    return b.map((_, i) => a[Math.round((i / (b.length - 1)) * (a.length - 1))]);
  }),
  ends: to.ends.map((_, k) => Math.round((from.ends[k] / (from.ys[k].length - 1)) * (to.ys[k].length - 1))),
});
const between = (a: Frame, b: Frame, k: number): Frame => ({
  ys: b.ys.map((ys, n) => ys.map((y, i) => a.ys[n][i] + (y - a.ys[n][i]) * k)),
  ends: b.ends.map((e, n) => Math.round(a.ends[n] + (e - a.ends[n]) * k)),
});

/**
 * The strokes and the gap. A change of figures moves the lines to where they
 * now belong instead of swapping one picture for another.
 */
const Strokes = memo(function Strokes({
  w,
  h,
  X,
  frame,
  inks,
  step,
  gap,
  gapTo,
}: {
  w: number;
  h: number;
  X: number[];
  frame: Frame;
  inks: { ink: string; kin?: Kin }[];
  step: boolean;
  /** Which lines the gap lies between: [the one it favours, the other]. */
  gap: [number, number] | null;
  gapTo: number;
}) {
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const good = useRef<SVGPathElement>(null);
  const bad = useRef<SVGPathElement>(null);
  const shown = useRef<{ f: Frame; w: number } | null>(null);

  useLayoutEffect(() => {
    const put = (f: Frame) => {
      shown.current = { f, w };
      f.ys.forEach((ys, k) => paths.current[k]?.setAttribute("d", pen(corners(X, ys, f.ends[k], step))));
      if (gap) {
        const a = f.ys[gap[0]];
        const b = f.ys[gap[1]];
        const top = a.map((y, i) => Math.min(y, b[i]));
        const ring = (low: number[]) => `${pen(corners(X, top, gapTo, step))}L${pen(corners(X, low, gapTo, step).reverse()).slice(1)}Z`;
        good.current?.setAttribute("d", ring(a));
        bad.current?.setAttribute("d", ring(b));
      }
    };
    const was = shown.current;
    if (!was || was.w !== w || was.f.ys.length !== frame.ys.length || still()) {
      put(frame);
      return;
    }
    const from = resample(was.f, frame);
    const t0 = performance.now();
    let id = 0;
    const go = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / 620));
      put(k === 1 ? frame : between(from, frame, 1 - (1 - k) ** 4));
      if (k < 1) id = requestAnimationFrame(go);
    };
    put(from);
    id = requestAnimationFrame(go);
    return () => cancelAnimationFrame(id);
  }, [X, frame, gap, gapTo, step, w]);

  return (
    <>
      {gap && (
        <svg className="cr-plot-gap" width={w} height={h} aria-hidden>
          <path ref={good} data-side="good" />
          <path ref={bad} data-side="bad" />
        </svg>
      )}
      {inks.map((it, k) => (
        <svg key={k} className="cr-plot-ink" data-kin={it.kin} width={w} height={h} aria-hidden>
          <path ref={(el) => void (paths.current[k] = el)} stroke={it.ink} />
        </svg>
      ))}
    </>
  );
});

/** What a payment or a balance is made of, under its line. */
const Bands = memo(function Bands({ w, h, X, bands, y, step }: { w: number; h: number; X: number[]; bands: Band[]; y: (v: number) => number; step: boolean }) {
  const run = X.map(() => 0);
  return (
    <svg className="cr-plot-ink cr-plot-bands" width={w} height={h} aria-hidden>
      {bands.map((b, k) => {
        const low = run.map((v) => y(v));
        b.v.forEach((v, i) => (run[i] += v));
        const up = run.map((v) => y(v));
        const n = X.length - 1;
        return <path key={k} fill={b.color} d={`${pen(corners(X, up, n, step))}L${pen(corners(X, low, n, step).reverse()).slice(1)}Z`} />;
      })}
    </svg>
  );
});

/* -------------------------------------------------------------- the graph */

const LEFT = 58;
const LANE = 30;

export default function Plot({
  lines,
  months,
  height,
  unit = "money",
  floor,
  ceil,
  step = false,
  after = "hold",
  gap = null,
  bands,
  pins,
  every = 1,
  from = 0,
  at,
  onAt,
  keep = false,
  card,
  label,
}: {
  /** Drawn in order: the first lies under the rest. */
  lines: Line[];
  months: number;
  height: number;
  unit?: "money" | "pct";
  /** Where the scale starts; absent, it fits the lines. */
  floor?: number;
  ceil?: number;
  step?: boolean;
  /** Past its last month a line counts as nothing, keeps its sum, or is not there. */
  after?: "zero" | "hold" | "stop";
  gap?: [number, number] | null;
  bands?: Band[];
  pins?: Pin[];
  /** The months a pointer can stop on: every one, or every year's end. */
  every?: number;
  from?: number;
  at: number | null;
  onAt: (m: number | null) => void;
  /** The month stays where it was left (the comparison's year). */
  keep?: boolean;
  card?: (m: number) => ReactNode;
  label: string;
}) {
  const { ref, w, seen } = useWidth();
  const [mine, setMine] = useState(false);
  const lanes = pins?.length ?? 0;
  const top = 12 + lanes * LANE;
  const foot = height - 32;
  const right = 18;

  const X = useMemo(() => Array.from({ length: months + 1 }, (_, m) => LEFT + (m / months) * Math.max(1, w - LEFT - right)), [months, w]);
  const scale = useMemo(() => {
    const all = lines.flatMap((l) => l.v);
    return scaleOf(Math.min(...all), ceil ?? Math.max(...all), floor, height > 300 ? 5 : 4);
  }, [lines, floor, ceil, height]);
  const y = useMemo(() => (v: number) => foot - ((Math.min(v, scale.max) - scale.min) / (scale.max - scale.min)) * (foot - top), [scale, foot, top]);

  const frame = useMemo<Frame>(
    () => ({
      ends: lines.map((l) => l.v.length - 1),
      ys: lines.map((l) => X.map((_, m) => y(m < l.v.length ? l.v[m] : after === "zero" ? scale.min : l.v[l.v.length - 1]))),
    }),
    [lines, X, y, after, scale.min]
  );
  const inks = useMemo(() => lines.map((l) => ({ ink: inkOf(l), kin: l.kin })), [lines]);
  const gapTo = after === "stop" ? Math.min(...frame.ends) : months;

  const every5 = yearStep(months) * 12;
  const years: number[] = [];
  for (let m = every5; m <= months; m += every5) years.push(m);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = (e.clientX - r.left - LEFT) / Math.max(1, w - LEFT - right);
    // a balloon is one month wide, a few pixels: the pointer is drawn to it
    const near = every === 1 ? pins?.flatMap((p) => p.items).find(([k]) => Math.abs(X[Math.min(k, months)] - (e.clientX - r.left)) <= 5) : undefined;
    const m = near ? near[0] : Math.min(Math.ceil(months / every) * every, Math.max(Math.max(from, every === 1 ? from : every), Math.round((t * months) / every) * every));
    setMine(true);
    if (m !== at) onAt(m);
  };
  const leave = () => {
    setMine(false);
    if (!keep) onAt(null);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const jump = every === 1 ? 12 : every;
    setMine(true);
    onAt(Math.min(months, Math.max(jump, (at ?? 0) + by * jump)));
  };
  const cur = at === null ? null : Math.min(at, months);
  const x = cur === null ? 0 : X[cur];

  return (
    <div
      ref={ref}
      className="cr-plot"
      style={{ height }}
      dir="ltr"
      data-seen={seen || undefined}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={1}
      aria-valuemax={Math.ceil(months / 12)}
      aria-valuenow={Math.max(1, Math.ceil((cur ?? 1) / 12))}
      aria-valuetext={`שנה ${Math.max(1, Math.ceil((cur ?? 1) / 12))}`}
      onPointerMove={move}
      onPointerLeave={leave}
      onKeyDown={key}
      onBlur={() => leave()}
    >
      {w > 0 && (
        <>
          <svg className="cr-plot-grid" width={w} height={height} aria-hidden>
            {scale.at.map((v, i) => (
              <g key={v}>
                <line x1={LEFT} x2={w - right} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} data-base={i === 0 || undefined} />
                <text x={LEFT - 12} y={y(v) + 4.5} textAnchor="end">
                  {tick(v, unit)}
                </text>
              </g>
            ))}
            <text x={LEFT} y={height - 8} textAnchor="start">
              היום
            </text>
            {years.map((m) => (
              <text key={m} x={m === months ? w - right : X[m]} y={height - 8} textAnchor={m === months ? "end" : "middle"}>
                {m / 12}
              </text>
            ))}
          </svg>
          {bands && <Bands w={w} h={height} X={X} bands={bands} y={y} step={step} />}
          <Strokes w={w} h={height} X={X} frame={frame} inks={inks} step={step} gap={gap} gapTo={gapTo} />
          {pins?.map((p, k) => {
            const line = 12 + k * LANE + LANE / 2 - 3;
            const xs = p.items.map(([m]) => X[Math.min(m, months)]);
            const flip = xs[0] < w * 0.32;
            return (
              <div key={k} className="cr-plot-pin" data-kin={p.kin} style={{ ["--kin" as string]: inkOf(p) }}>
                <svg width={w} height={height} aria-hidden>
                  {xs.map((px, i) => (
                    <line key={i} x1={px} x2={px} y1={line} y2={foot} />
                  ))}
                  {xs.map((px, i) => (
                    <circle key={i} cx={px} cy={line} r={5} />
                  ))}
                </svg>
                <span dir="rtl" style={flip ? { left: xs[xs.length - 1] + 14, top: line } : { right: w - xs[0] + 14, top: line }}>
                  {p.label}
                </span>
              </div>
            );
          })}
          {cur !== null && (
            <div className="cr-plot-at" data-mine={mine || undefined} style={{ translate: `${x}px 0` }}>
              <i style={{ top: 12, height: foot - 12 }} />
              {lines.map((l, k) =>
                cur < l.v.length ? <b key={k} style={{ top: frame.ys[k][cur], background: inks[k].ink }} /> : null
              )}
            </div>
          )}
          {cur !== null && mine && card && (
            <div className="cr-plot-card" dir="rtl" data-flip={x > w * 0.55 || undefined} style={{ left: x, top: Math.max(4, top - 4) }}>
              {card(cur)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- the bars */

/**
 * A year to a bar, on the lines' own time axis. Parts stack from zero; one part
 * may be negative. A year far above the rest is broken at the top and says its
 * sum, so it does not press the others into the floor.
 */
export function Bars({
  years,
  months,
  height,
  cap,
  at,
  onAt,
  card,
  label,
}: {
  years: { color: string; v: number }[][];
  months: number;
  height: number;
  cap?: number;
  at: number | null;
  onAt: (m: number | null) => void;
  card?: (year: number) => ReactNode;
  label: string;
}) {
  const { ref, w, seen } = useWidth();
  const [mine, setMine] = useState(false);
  const foot = height - 32;
  const top = cap ? 30 : 12;
  const right = 18;
  const sums = years.map((p) => p.reduce((s, q) => s + q.v, 0));
  const hi = Math.max(0, ...sums.map((s) => (cap ? Math.min(s, cap) : s)));
  const lo = Math.min(0, ...sums);
  const s = scaleOf(lo, hi, lo < 0 ? undefined : 0, 4);
  const y = (v: number) => foot - ((v - s.min) / (s.max - s.min)) * (foot - top);
  const slot = ((w - LEFT - right) * 12) / months;
  const bw = Math.max(4, Math.min(24, slot * 0.6));
  const X = (i: number) => LEFT + (i + 0.5) * slot - bw / 2;
  const now = at === null ? null : Math.min(years.length, Math.max(1, Math.ceil(at / 12)));
  const every = yearStep(months);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.min(years.length, Math.max(1, Math.floor((e.clientX - r.left - LEFT) / slot) + 1));
    setMine(true);
    if (i !== now || at === null) onAt(Math.min(months, i * 12));
  };
  const leave = () => {
    setMine(false);
    onAt(null);
  };

  return (
    <div ref={ref} className="cr-plot" style={{ height }} dir="ltr" data-seen={seen || undefined} role="img" aria-label={label} onPointerMove={move} onPointerLeave={leave}>
      {w > 0 && (
        <>
          <svg className="cr-plot-grid" width={w} height={height} aria-hidden>
            {s.at.map((v) => (
              <g key={v}>
                <line x1={LEFT} x2={w - right} y1={Math.round(y(v)) + 0.5} y2={Math.round(y(v)) + 0.5} data-base={v === 0 || undefined} />
                <text x={LEFT - 12} y={y(v) + 4.5} textAnchor="end">
                  {short(v)}
                </text>
              </g>
            ))}
            {years.map((_, i) =>
              (i + 1) % every === 0 ? (
                <text key={i} x={X(i) + bw / 2} y={height - 8} textAnchor="middle">
                  {i + 1}
                </text>
              ) : null
            )}
          </svg>
          <svg className="cr-plot-bars" width={w} height={height} aria-hidden data-lit={now !== null || undefined}>
            {years.map((parts, i) => {
              const over = cap !== undefined && sums[i] > cap;
              const squeeze = over ? s.max / sums[i] : 1;
              let run = 0;
              const live = parts.filter((p) => Math.abs(p.v) > 0);
              return (
                <g key={i} data-on={now === i + 1 || undefined} style={{ ["--i" as string]: i, transformOrigin: `0 ${y(0)}px` }}>
                  {live.map((p, k) => {
                    const a = y(run * squeeze);
                    run += p.v;
                    const b = y(run * squeeze);
                    const last = k === live.length - 1;
                    const up = b < a;
                    const y0 = Math.min(a, b);
                    const full = Math.abs(a - b);
                    const hgt = Math.max(1, full - (last ? 0 : 2));
                    const r = last && !over ? Math.min(4, hgt / 2, bw / 2) : 0;
                    const x0 = X(i);
                    const t = up ? y0 + full - hgt : y0;
                    const d = up
                      ? `M${x0} ${t + hgt}V${t + r}Q${x0} ${t} ${x0 + r} ${t}H${x0 + bw - r}Q${x0 + bw} ${t} ${x0 + bw} ${t + r}V${t + hgt}Z`
                      : `M${x0} ${t}V${t + hgt - r}Q${x0} ${t + hgt} ${x0 + r} ${t + hgt}H${x0 + bw - r}Q${x0 + bw} ${t + hgt} ${x0 + bw} ${t + hgt - r}V${t}Z`;
                    return <path key={k} d={d} fill={p.color} />;
                  })}
                  {over && (
                    <>
                      <path className="cr-plot-break" d={`M${X(i) - 4} ${(foot + top) / 2 + 5}l${bw + 8} -10`} />
                      <text x={Math.min(X(i) + bw / 2, w - right - 22)} y={top - 9} textAnchor="middle">
                        {short(sums[i])}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
          </svg>
          {now !== null && mine && card && (
            <div className="cr-plot-card" dir="rtl" data-flip={X(now - 1) > w * 0.55 || undefined} style={{ left: X(now - 1) + (X(now - 1) > w * 0.55 ? 0 : bw), top: 8 }}>
              {card(now)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* --------------------------------------------------------- the card's rows */

const n0 = (v: number) => Math.round(v).toLocaleString("he-IL");
export const say = (v: number, unit: "money" | "pct") => (unit === "pct" ? `${v.toFixed(2)}%` : n0(v));

export function Val({ v, unit = "money" }: { v: number; unit?: "money" | "pct" }) {
  return (
    <span className="cr-val" dir="ltr">
      {unit === "money" && <i>₪</i>}
      {say(v, unit)}
    </span>
  );
}

export function CardRows({
  title,
  sub,
  rows,
  unit = "money",
  foot,
}: {
  title: string;
  sub?: string;
  rows: { ink: string; name: string; v: number; box?: boolean }[];
  unit?: "money" | "pct";
  foot?: ReactNode;
}) {
  return (
    <>
      <header>
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </header>
      {rows.map((r) => (
        <div key={r.name}>
          <i data-box={r.box || undefined} style={{ background: r.ink }} />
          <span>{r.name}</span>
          <Val v={r.v} unit={unit} />
        </div>
      ))}
      {foot && <footer>{foot}</footer>}
    </>
  );
}

/** The difference in words: the new mix against the original. */
export function Diff({ now, was, unit = "money" }: { now: number; was: number; unit?: "money" | "pct" }) {
  const d = now - was;
  if (Math.abs(d) < (unit === "pct" ? 0.005 : 0.5)) return <span className="cr-diff">זהה</span>;
  return (
    <span className="cr-diff" data-tone={d < 0 ? "good" : "bad"}>
      <Val v={Math.abs(d)} unit={unit} /> {d < 0 ? "פחות" : "יותר"}
    </span>
  );
}

/* ------------------------------------------------------------ the balloons */

/** A month this many times its neighbours is a balloon, not an instalment. */
const BALLOON = 3;

/**
 * The payment without its balloons, and the balloons. A balloon stands alone:
 * a month, two at most, far above the one before it and the one after. A loan
 * that is simply dearer for its first two years is not one. What it is said to be is what is repaid at once: the instalment beside it
 * is no part of it.
 */
export function level(v: number[]) {
  const balloons: [number, number][] = [];
  const flat = v.slice();
  for (let m = 2; m < v.length; m++) {
    const over = (k: number) => v[k] > flat[m - 1] * BALLOON;
    if (!over(m)) continue;
    const end = m + 1 < v.length && over(m + 1) ? m + 1 : m;
    const after = v[end + 1] ?? 0;
    if (v[m] <= after * BALLOON || v[end] <= after * BALLOON) continue;
    for (let k = m; k <= end; k++) {
      balloons.push([k, v[k] - flat[m - 1]]);
      flat[k] = flat[m - 1];
    }
    m = end;
  }
  return { flat, balloons };
}

function BalloonNote({ items }: { items: [number, number][] }) {
  const top = Math.max(...items.map(([, v]) => v));
  return (
    <>
      {items.length === 1 ? "תשלום בלון" : `${items.length} תשלומי בלון, עד`} <Val v={top} />
    </>
  );
}

export const pinOf = (l: { kin?: Kin; color?: string }, items: [number, number][]): Pin[] =>
  items.length ? [{ ...l, items, label: <BalloonNote items={items} /> }] : [];
