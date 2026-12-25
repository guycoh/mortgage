"use client";

// THE CREDIS MARK, BUILT PART BY PART. Its four parts are the four things a mix is asked for: the three facts, and the press that builds
// it. A quarter comes in the way a hand goes round a clock, an arm slides out from behind the back. While mixes are built it goes round.

import { useId } from "react";
import { BOX, PAINT, PARTS } from "@/app/aa115test/brand/Credis";

/** Each part's own place: it comes in from beyond it, and is never seen outside. */
const SEAT = [
  [0, 0, BOX.x, BOX.y],
  [BOX.x, 0, BOX.w - BOX.x, 75],
  [BOX.x, 149, BOX.w - BOX.x, 75],
  [0, BOX.y, BOX.x, BOX.y],
] as const;
/** (A part goes a hair under the neighbour it meets, once that one is there to go under.) */
const under = (i: number, on: (k: number) => boolean) => {
  const [x, y, w, h] = SEAT[i];
  const by = 2;
  if (i === 3) return on(0) ? [x, y - by, w, h + by] : [x, y, w, h];
  return (i === 1 && on(0)) || (i === 2 && on(3)) ? [x - by, y, w + by, h] : [x, y, w, h];
};

export function Sign({ on, at = null, size, tone = "dark", loop }: { on?: readonly boolean[]; /** The part being answered now. */ at?: number | null; size: number; tone?: "dark" | "light"; loop?: boolean }) {
  const id = useId();
  return (
    <svg className="cs" viewBox={`0 0 ${BOX.w} ${BOX.h}`} width={(size * BOX.w) / BOX.h} height={size} data-tone={tone} data-loop={loop || undefined} data-full={(on?.length === 4 && on.every(Boolean)) || undefined} aria-hidden>
      <defs>
        {SEAT.map((_, i) => {
          const [x, y, width, height] = under(i, (k) => loop || !!on?.[k]);
          return (
            <clipPath key={i} id={`${id}${i}`}>
              <rect x={x} y={y} width={width} height={height} />
            </clipPath>
          );
        })}
      </defs>
      {PARTS.map((p, i) => (
        <path key={p.id} className="cs-seat" d={p.d} data-at={at === i || undefined} />
      ))}
      {PAINT.map((i) => (
        <g key={i} clipPath={`url(#${id}${i})`} data-part={PARTS[i].id} data-on={on?.[i] || undefined}>
          <path className="cs-part" d={PARTS[i].under} fill={tone === "dark" ? PARTS[i].lit : PARTS[i].ink} style={{ "--on": PARTS[i].ink } as React.CSSProperties} />
        </g>
      ))}
    </svg>
  );
}

/** One part alone, beside the question it is the answer to. */
export function Piece({ i, on, size = 20 }: { i: number; on?: boolean; size?: number }) {
  const [x, y, w, h] = SEAT[i];
  return (
    <svg className="cs-piece" viewBox={`${x - 5} ${y - 5} ${w + 10} ${h + 10}`} width={size} height={size} data-on={on || undefined} aria-hidden>
      <path d={PARTS[i].d} style={{ "--cs": i === 3 ? PARTS[i].lit : PARTS[i].ink } as React.CSSProperties} />
    </svg>
  );
}
