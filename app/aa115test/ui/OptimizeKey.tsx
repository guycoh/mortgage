"use client";

// תמהיל אופטימלי. The board's one solid key. It carries the mark, because the mark is what the window it opens is built around
// (optimal/Ask.tsx): reached for, its four parts stand off from one another; pressed, they are one again.

import Btn from "@/app/aa115test/_102/components/Btn";
import { BOX, PAINT, PARTS } from "@/app/aa115test/brand/Credis";

export default function OptimizeKey({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return (
    <Btn className="cr-optimize" onClick={onClick} disabled={disabled} title={disabled ? "נפתח אחרי העלאת מסמך או הזנת שורה עם סכום" : undefined}>
      <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`} width={(20 * BOX.w) / BOX.h} height={20} aria-hidden>
        {PAINT.map((i) => (
          <path key={i} d={PARTS[i].under} fill={PARTS[i].lit} data-part={PARTS[i].id} />
        ))}
      </svg>
      <span>תמהיל אופטימלי</span>
    </Btn>
  );
}
