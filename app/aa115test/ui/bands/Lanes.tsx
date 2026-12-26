"use client";
// TRACK BY TRACK: one lane for each, all on one scale. The solid bar is the mix, the pale one behind it is today.
import type { CSSProperties } from "react";
import { pct, say, useBand, type BandProps } from "./model";

export default function Lanes(p: BandProps) {
  const b = useBand(p);
  if (!b.total) return null;
  const top = Math.max(...b.tracks.flatMap((t) => [t.shareNow, b.linked ? t.shareWas : 0]));
  return (
    <div className="bn-lanes" data-band role="group" aria-label="הרכב התמהיל לפי מסלול">
      {b.tracks.map((t) => (
        <button
          key={t.path} type="button" title={say(t, b.linked)} aria-label={say(t, b.linked)} aria-pressed={p.pinned === t.path} disabled={!t.now}
          data-dim={(b.lit !== null && b.lit !== t.path) || undefined} data-on={p.pinned === t.path || undefined} data-gone={!t.now || undefined}
          style={{ "--track": `var(--t${t.path})`, "--now": t.shareNow / top, "--was": b.linked ? t.shareWas / top : 0 } as CSSProperties}
          onPointerEnter={() => b.setHover(t.path)} onPointerLeave={() => b.setHover(null)} onClick={() => p.onPick?.(t.path)}
        >
          <span className="bn-lane-name">{t.name}</span>
          <span className="bn-lane-fig">
            <b data-long={(t.shareNow > 0 && t.shareNow < 0.01) || undefined}>{pct(t.shareNow)}</b>
            {b.linked && <em>{t.was ? `היום ${pct(t.shareWas)}` : "לא היה"}</em>}
          </span>
          <span className="bn-lane-bar" aria-hidden>
            <i data-was />
            <i data-now data-land={t.now ? t.path : undefined} />
            {b.linked && t.was > 0 && t.shareNow > t.shareWas && <u />}
          </span>
        </button>
      ))}
    </div>
  );
}
