"use client";
// THE RIVER: what stays runs straight down in its own colour; what is refinanced leaves its tracks, meets at one place that says how much
// it is, and parts again into the new ones. Money refinanced together is one sum, so it is drawn as one, and not as a strand from every
// track to every other.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { ils, pct, say, useBand, type BandProps } from "./model";

const TOP = 9;
const FALL = 80;
const FOOT = 18;
const GAP = 4;
/** The place where the refinanced money meets: a plate with its sum, as wide as the words and not as the money. */
const KNOT = 246;
const KNOT_H = 32;

type Piece = { key: string; path: number; kept: boolean; a: [number, number]; b: [number, number]; side: "in" | "out" | "both" };

/** A strip down the page between two spans, right to left. */
const strip = (W: number, [a0, a1]: [number, number], y0: number, [b0, b1]: [number, number], y1: number) => {
  const x = (v: number) => (W - v).toFixed(1);
  const m = ((y0 + y1) / 2).toFixed(1);
  return `M${x(a0)},${y0} C${x(a0)},${m} ${x(b0)},${m} ${x(b0)},${y1} L${x(b1)},${y1} C${x(b1)},${m} ${x(a1)},${m} ${x(a1)},${y0} Z`;
};

export default function River(p: BandProps) {
  const b = useBand(p);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => setW(el.clientWidth));
    o.observe(el);
    setW(el.clientWidth);
    return () => o.disconnect();
  }, [b.total > 0]);
  if (!b.total) return null;

  // Blocks of both rows, a gap between them; the money inside a block fills it whole.
  const row = (get: (t: (typeof b.tracks)[number]) => number, scale: number) => {
    const has = b.tracks.filter((t) => get(t) > 0);
    const k = Math.max(0, W - GAP * (has.length - 1)) / scale;
    let at = 0;
    return new Map(has.map((t) => [t.path, { from: at, to: (at += get(t) * k), k, end: (at += GAP) }]));
  };
  const was = row((t) => t.was, b.scaleWas);
  const now = row((t) => t.now, b.scaleNow);

  const kept = b.money?.kept ?? [];
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  // (A debt of today that the mix neither carries nor repays is in neither: its part of the block has nothing under it.)
  const part = (m?: Map<number, number>) => b.tracks.map((t) => ({ path: t.path, v: m?.get(t.path) ?? 0 })).filter((x) => x.v >= 1);
  const out = part(b.money?.out);
  const into = part(b.money?.into);
  const [vOut, vIn] = [sum(out.map((x) => x.v)), sum(into.map((x) => x.v))];
  // (Money only added, or only taken off, was not refinanced: its block stands with nothing over or under it.)
  const pool = vOut >= 1 && vIn >= 1 ? Math.min(vOut, vIn) : 0;

  const pieces: Piece[] = [];
  let knot: [number, number] | null = null;
  if (b.linked && W && (pool || kept.length)) {
    const middle = (m: Map<number, { from: number; to: number }>, xs: { path: number; v: number }[]) => (sum(xs.map((x) => x.v)) ? sum(xs.map((x) => ((m.get(x.path)!.from + m.get(x.path)!.to) / 2) * x.v)) / sum(xs.map((x) => x.v)) : W / 2);
    if (pool) {
      const w = Math.min(KNOT, W);
      const c = Math.max(w / 2, Math.min((middle(was, out) + middle(now, into)) / 2, W - w / 2));
      knot = [c - w / 2, c + w / 2];
    }
    // Inside a block what is refinanced lies on the side of the knot, so that it does not cross what stays in the same track.
    const inBlock = (path: number, side: "was" | "now") => {
      const block = (side === "was" ? was : now).get(path)!;
      const own = kept.filter((l) => (side === "was" ? l.from : l.to) === path).map((l) => ({ key: `k${l.from}-${l.to}`, v: l.amount }));
      const refi = (side === "was" ? out : into).filter((o) => o.path === path).map((o) => ({ key: "pool", v: o.v }));
      const first = !!knot && (knot[0] + knot[1]) / 2 < (block.from + block.to) / 2;
      let y = block.from;
      return new Map((first ? [...refi, ...own] : [...own, ...refi]).map((o) => { const at: [number, number] = [y, y + o.v * block.k]; y = at[1]; return [o.key, at] as const; }));
    };
    const A = new Map(b.tracks.filter((t) => t.was).map((t) => [t.path, inBlock(t.path, "was")]));
    const B = new Map(b.tracks.filter((t) => t.now).map((t) => [t.path, inBlock(t.path, "now")]));
    for (const l of kept) { const key = `k${l.from}-${l.to}`; pieces.push({ key, path: l.to, kept: true, a: A.get(l.from)!.get(key)!, b: B.get(l.to)!.get(key)!, side: "both" }); }
    if (knot) {
      const [k0, k1] = knot;
      const cut = (xs: typeof out) => { let y = k0 + 10; const k = (k1 - k0 - 20) / Math.max(vOut, vIn); return xs.map((x) => { const at: [number, number] = [y, y + x.v * k]; y = at[1]; return { ...x, at }; }); };
      for (const x of cut(out)) pieces.push({ key: `o${x.path}`, path: x.path, kept: false, a: A.get(x.path)!.get("pool")!, b: x.at, side: "in" });
      for (const x of cut(into)) pieces.push({ key: `i${x.path}`, path: x.path, kept: false, a: x.at, b: B.get(x.path)!.get("pool")!, side: "out" });
    }
  }
  const H = TOP + FALL + FOOT;
  const half = TOP + FALL / 2;
  const s = knot as [number, number] | null;
  const dim = (path: number) => (b.lit !== null && b.lit !== path) || undefined;
  const label = (t: (typeof b.tracks)[number], w: number, share: number, big: boolean) => (w > (big ? 190 : 165) ? t.name : w > 78 ? t.short : null);

  const unnamed = b.linked && W ? b.tracks.filter((t) => t.was && !t.now && was.get(t.path)!.to - was.get(t.path)!.from <= 78) : [];

  return (
    <div className="bn-river" data-band data-linked={b.linked || undefined}>
      {b.linked && <span className="bn-river-tag" data-was>היום</span>}
      <span className="bn-river-tag">בתמהיל</span>
      <div ref={box} className="bn-river-box" role="group" aria-label="הרכב התמהיל לפי מסלול">
        {b.linked && (
          <div className="bn-river-names">
            {b.tracks.filter((t) => t.was).map((t) => { const q = was.get(t.path)!; const w = q.to - q.from; const n = label(t, w, t.shareWas, false); return w > 34 ? <span key={t.path} title={say(t, true)} style={{ insetInlineStart: q.from, width: w }} data-dim={dim(t.path)}>{n && <span>{n}</span>}<b>{pct(t.shareWas)}</b></span> : null; })}
          </div>
        )}
        <svg width={W} height={b.linked ? H : FOOT}>
          {b.linked && (
            <>
              <defs>
                {pieces.filter((x) => !x.kept).map((x) => (
                  <linearGradient key={x.key} id={`bnr-${x.key}`} x1="0" x2="0" y1={x.side === "in" ? 0 : 1} y2={x.side === "in" ? 1 : 0}>
                    <stop offset="0" style={{ stopColor: `var(--t${x.path})`, stopOpacity: 0.42 }} />
                    <stop offset="1" style={{ stopColor: "var(--ax-soft)", stopOpacity: 0.72 }} />
                  </linearGradient>
                ))}
              </defs>
              {pieces.map((x) => (
                <path key={x.key} data-dim={dim(x.path)} d={x.kept ? strip(W, x.a, TOP, x.b, TOP + FALL) : x.side === "in" ? strip(W, x.a, TOP, x.b, half) : strip(W, x.a, half, x.b, TOP + FALL)} style={{ fill: x.kept ? `color-mix(in oklab, var(--t${x.path}) 22%, transparent)` : `url(#bnr-${x.key})` }} />
              ))}
              {b.tracks.filter((t) => t.was).map((t) => { const q = was.get(t.path)!; return <rect key={t.path} data-dim={dim(t.path)} x={W - q.to} y={0} width={Math.max(1, q.to - q.from)} height={TOP} rx={3} style={{ fill: `color-mix(in oklab, var(--t${t.path}) 62%, #fff)` }}><title>{say(t, true)}</title></rect>; })}
            </>
          )}
          {b.tracks.filter((t) => t.now).map((t) => { const q = now.get(t.path)!; return <rect key={t.path} data-land={t.path} data-dim={dim(t.path)} x={W - q.to} y={b.linked ? TOP + FALL : 0} width={Math.max(1, q.to - q.from)} height={FOOT} rx={5} style={{ fill: `var(--t${t.path})` }} />; })}
        </svg>
        {s && (
          <span className="bn-river-knot" style={{ insetInlineStart: s[0], width: s[1] - s[0], height: KNOT_H, top: 26 + half - KNOT_H / 2 }}>
            {b.refi ? "ממוחזר" : "עובר מסלול"} <b>{ils(pool)}</b>
          </span>
        )}
        <div className="bn-river-names" data-now style={{ "--foot": `${FOOT}px` } as CSSProperties}>
          {b.tracks.filter((t) => t.now).map((t) => { const q = now.get(t.path)!; const w = q.to - q.from; const n = label(t, w, t.shareNow, true); return (
            <button key={t.path} type="button" title={say(t, b.linked)} aria-label={say(t, b.linked)} aria-pressed={p.pinned === t.path} data-on={p.pinned === t.path || undefined} style={{ insetInlineStart: q.from, width: w }} data-dim={dim(t.path)}
              onPointerEnter={() => b.setHover(t.path)} onPointerLeave={() => b.setHover(null)} onClick={() => p.onPick?.(t.path)}>
              {n && <span>{n}</span>}{w > 30 && <b>{pct(t.shareNow)}</b>}
            </button>
          ); })}
        </div>
        {unnamed.length > 0 && (
          <p className="bn-slim-gone">
            {unnamed.length === 1 ? "יצא" : "יצאו"} מהתמהיל:
            {unnamed.map((t) => (
              <span key={t.path} style={{ "--track": `var(--t${t.path})` } as CSSProperties}><i />{t.name} <b>{pct(t.shareWas)}</b></span>
            ))}
          </p>
        )}
      </div>
    </div>
  );
}
