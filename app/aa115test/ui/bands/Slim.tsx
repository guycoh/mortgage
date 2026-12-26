"use client";
// ONE BAND: the mix in blocks that stand apart, today as a thin line over it, and under each block what its track was.
import type { CSSProperties } from "react";
import { pct, say, useBand, type BandProps } from "./model";

export default function Slim(p: BandProps) {
  const b = useBand(p);
  if (!b.total) return null;
  const gone = b.tracks.filter((t) => !t.now);
  return (
    <div className="bn-slim" data-band data-linked={b.linked || undefined} role="group" aria-label="הרכב התמהיל לפי מסלול">
      {b.linked && (
        <div className="bn-slim-was" aria-hidden>
          {b.tracks.filter((t) => t.was).map((t) => (
            <i key={t.path} style={{ "--track": `var(--t${t.path})`, flexGrow: t.shareWas } as CSSProperties} data-dim={(b.lit !== null && b.lit !== t.path) || undefined} />
          ))}
        </div>
      )}
      <div className="bn-slim-now">
        {b.tracks.filter((t) => t.now).map((t) => (
          <button
            key={t.path} type="button" title={say(t, b.linked)} aria-label={say(t, b.linked)} aria-pressed={p.pinned === t.path}
            data-dim={(b.lit !== null && b.lit !== t.path) || undefined} data-on={p.pinned === t.path || undefined}
            style={{ "--track": `var(--t${t.path})`, flexGrow: t.shareNow } as CSSProperties}
            onPointerEnter={() => b.setHover(t.path)} onPointerLeave={() => b.setHover(null)} onClick={() => p.onPick?.(t.path)}
          >
            <span className="bn-slim-in" data-land={t.path}>
              <span>{t.shareNow > 0.17 ? t.name : t.short}</span>
              <b>{pct(t.shareNow)}</b>
            </span>
            {b.linked && <em data-new={!t.was || undefined} data-tiny={(t.shareWas > 0 && t.shareWas < 0.01) || undefined}>{t.was ? `היום ${pct(t.shareWas)}` : "חדש בתמהיל"}</em>}
          </button>
        ))}
      </div>
      {gone.length > 0 && (
        <p className="bn-slim-gone">
          {gone.length === 1 ? "יצא" : "יצאו"} מהתמהיל:
          {gone.map((t) => (
            <span key={t.path} style={{ "--track": `var(--t${t.path})` } as CSSProperties}>
              <i />
              {t.name} <b>{pct(t.shareWas)}</b>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
