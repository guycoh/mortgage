"use client";
// THE LOGO'S C, DRAWN BY THE MIX: the outer line is the mix, the inner one is today. It stands in the row of the figures and its tracks are
// figures of that row too, a name over a number, so the row is read from one edge of the page to the other.
import type { CSSProperties } from "react";
import { PATH_LABEL, PATH_SHORT } from "@/app/aa115test/_102/lib/credit";
import { pct, say, useBand, type BandProps, type Track } from "./model";

/** The C opens to the right, as the logo does. */
const OPEN = 76;
const LEN = 360 - OPEN;
const C = 76;
/** Mirrored: the first track starts at the upper end, and the line runs leftwards. */
const TURN = `rotate(${-OPEN / 2} ${C} ${C}) translate(0 ${2 * C}) scale(1 -1)`;

function Ring({ r, w, tracks, share, dim, pale, on }: { r: number; w: number; tracks: Track[]; share: (t: Track) => number; dim: number | null; pale?: boolean; on: (t: Track) => { onPointerEnter: () => void; onPointerLeave: () => void; onClick?: () => void } }) {
  // in degrees of the circle, from its upper end leftwards and round
  const gap = (3 / r) * (180 / Math.PI);
  let at = 0;
  return (
    <>
      {tracks.map((t) => {
        const from = at;
        at += share(t) * LEN;
        if (!share(t)) return null;
        // (A sliver keeps a mark of its own: the gap is never more than a part of it.)
        const all = share(t) * LEN;
        const len = Math.max(all - Math.min(gap, all * 0.4), 1.2);
        return (
          <circle
            key={t.path} cx={C} cy={C} r={r} fill="none" pathLength={360} strokeWidth={w} data-dim={(dim !== null && dim !== t.path) || undefined} data-pale={pale || undefined} data-pick={(!pale && t.now > 0) || undefined} {...on(t)}
            style={{ "--track": `var(--t${t.path})`, strokeDasharray: `${len} 360`, strokeDashoffset: -from } as CSSProperties}
          />
        );
      })}
    </>
  );
}

export default function Arc(p: BandProps) {
  const b = useBand(p);
  if (!b.total) return null;
  const on = (t: Track) => ({ onPointerEnter: () => b.setHover(t.path), onPointerLeave: () => b.setHover(null), ...(t.now ? { onClick: () => p.onPick?.(t.path) } : {}) });
  const one = b.tracks.find((t) => t.path === b.lit);
  return (
    <div className="bn-arc" data-band role="group" aria-label="הרכב התמהיל לפי מסלול">
      <span className="bn-arc-ring">
        <svg viewBox={`0 0 ${2 * C} ${2 * C}`} aria-hidden>
          <g transform={TURN}>
            <Ring r={62} w={24} tracks={b.tracks} share={(t) => t.shareNow} dim={b.lit} on={on} />
            {b.linked && <Ring r={41} w={9} tracks={b.tracks} share={(t) => t.shareWas} dim={b.lit} pale on={on} />}
          </g>
        </svg>
        {one && <b>{brief(one.shareNow)}</b>}
      </span>
      <div className="bn-arc-key" data-linked={b.linked || undefined}>
        {b.tracks.map((t) => (
          <button
            key={t.path} type="button" title={say(t, b.linked)} aria-label={say(t, b.linked)} aria-pressed={p.pinned === t.path} disabled={!t.now}
            data-dim={(b.lit !== null && b.lit !== t.path) || undefined} data-on={p.pinned === t.path || undefined} data-gone={!t.now || undefined}
            style={{ "--track": `var(--t${t.path})` } as CSSProperties}
            onPointerEnter={() => b.setHover(t.path)} onPointerLeave={() => b.setHover(null)} onClick={() => p.onPick?.(t.path)}
          >
            <Name path={t.path} land={t.now > 0} />
            <b>{brief(t.shareNow)}</b>
            {b.linked && <em>{t.was ? `היום ${brief(t.shareWas)}` : "לא היה"}</em>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A share as a figure of the row: under one in a hundred is a sign and not a sentence. */
const brief = (v: number) => (v > 0 && v < 0.01 ? "\u2066<1%\u2069" : pct(v));

/** A track's name, whole where its column has the room. */
const Name = ({ path, land }: { path: number; land?: boolean }) => (
  <span className="bn-arc-name">
    <i data-land={land ? path : undefined} />
    <span>{PATH_LABEL[path]}</span>
    <span>{PATH_SHORT[path]}</span>
  </span>
);

/** The C with nothing in it yet: its five tracks, all alike. */
export function Empty({ tracks }: { tracks: number[] }) {
  const part = LEN / tracks.length;
  return (
    <div className="cr-ghost bn-arc" data-way="arc" aria-hidden>
      <span className="bn-arc-ring">
        <svg viewBox={`0 0 ${2 * C} ${2 * C}`}>
          <g transform={TURN}>
            {tracks.map((t, i) => (
              <circle key={t} cx={C} cy={C} r={62} fill="none" pathLength={360} strokeWidth={24} style={{ "--track": `var(--t${t})`, strokeDasharray: `${part - 2.8} 360`, strokeDashoffset: -i * part } as CSSProperties} />
            ))}
          </g>
        </svg>
      </span>
      <div className="bn-arc-key">
        {tracks.map((t) => (
          <p key={t} style={{ "--track": `var(--t${t})` } as CSSProperties}>
            <Name path={t} />
            <b>0%</b>
          </p>
        ))}
      </div>
    </div>
  );
}
