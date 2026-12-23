"use client";

// תמהיל אופטימלי. The board's one big action, so it is drawn from what it works
// on: the client's own mix, small, inside the key. Reached for, its tracks come
// to an even split; pressed, the key goes down.

import Btn from "@/app/aa115test/_102/components/Btn";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { bandOf } from "./mixflow";

const ALL = [1, 2, 3, 4, 5].map((path) => ({ path, amount: 1 }));

export default function OptimizeKey({ rows, onClick, disabled }: { rows: ImportedLoan[]; onClick: () => void; disabled: boolean }) {
  const own = bandOf(rows).filter((s) => s.amount > 0);
  const segs = own.length > 1 ? own : ALL;
  const total = segs.reduce((s, x) => s + x.amount, 0);
  return (
    <Btn className="cr-optimize" onClick={onClick} disabled={disabled} title={disabled ? "נפתח אחרי העלאת מסמך או הזנת שורה עם סכום" : undefined}>
      <span>תמהיל אופטימלי</span>
      <span className="cr-optimize-mix" aria-hidden>
        {segs.map((s) => (
          <i key={s.path} style={{ "--track": `var(--t${s.path})`, "--share": Math.max(0.05, s.amount / total) } as React.CSSProperties} />
        ))}
      </span>
    </Btn>
  );
}
