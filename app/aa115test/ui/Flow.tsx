"use client";

// THE MIX, DRAWN AS WHAT IT IS: one sum cut into tracks.
//
// On the client's own mortgage it is a single band. On a proposal, today's band
// lies above it and strips carry the money from where it sits today to where it
// would sit: what stays runs straight down, what is refinanced crosses over.
// The band morphs when the mix changes (the segments keep their identity by
// track), and a segment is a button: it isolates its rows in the table.

import { useId, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "@phosphor-icons/react";
import { PATH_LABEL, PATH_SHORT, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { Repays } from "@/app/aa115test/_102/lib/provenance";
import { bandOf, linksOf, moneyOf, ribbonsOf, type Seg } from "./mixflow";

const ils = (v: number) => `₪${Math.round(v).toLocaleString("he-IL")}`;
const pct = (v: number) => (v >= 0.995 ? "100%" : v < 0.01 ? "פחות מ־1%" : `${Math.round(v * 100)}%`);

/** Strip height in px, and the drawing's own width units. */
const H = 40;
const W = 1000;

function strip(a0: number, a1: number, b0: number, b1: number): string {
  // measured from the start edge, which is the right one here
  const x = (v: number) => (W - v * W).toFixed(2);
  const m = H / 2;
  return `M${x(a0)},0 C${x(a0)},${m} ${x(b0)},${m} ${x(b0)},${H} L${x(b1)},${H} C${x(b1)},${m} ${x(a1)},${m} ${x(a1)},0 Z`;
}

/** What a segment says. On another mix a changed share is written once the
 *  segment has its new width; a share that did not change stays where it is. */
function Says({ mix, text, children }: { mix?: string; text: string; children: ReactNode }) {
  const [was, setWas] = useState({ mix, text, n: 0 });
  if (was.mix !== mix || was.text !== text) setWas({ mix, text, n: was.mix !== mix && was.text !== text ? was.n + 1 : was.n });
  return (
    <span key={was.n} className="cr-seg-t">
      {children}
    </span>
  );
}

function Bar({
  mix,
  segs,
  scale,
  total,
  size,
  lit,
  pinned,
  onHover,
  onPick,
  label,
  compact,
}: {
  mix?: string;
  segs: Seg[];
  scale: number;
  total: number;
  size: "was" | "now";
  /** Tracks to keep at full strength; null = all of them. */
  lit: Set<number> | null;
  pinned?: number | null;
  onHover?: (path: number | null) => void;
  onPick?: (path: number) => void;
  label: string;
  /** A narrow band: the tracks go by their short names. */
  compact?: boolean;
}) {
  let x = 0;
  return (
    <div className="cr-bar" data-size={size} role="group" aria-label={label}>
      {segs.map((s) => {
        const left = x;
        x += s.amount;
        const w = s.amount / scale;
        const name = PATH_LABEL[s.path];
        const say = `${name}, ${ils(s.amount)}, ${pct(s.amount / total)}`;
        const style = {
          insetInlineStart: `${(left / scale) * 100}%`,
          width: `${w * 100}%`,
          "--track": `var(--t${s.path})`,
        } as React.CSSProperties;
        // how much of its name a segment has room for
        const fit = compact ? (w > 0.115 ? "short" : w > 0.045 ? "pct" : "none") : w > 0.14 ? "full" : w > 0.055 ? "short" : w > 0.028 ? "pct" : "none";
        const inside = (
          <span className="cr-seg-in" data-fit={fit}>
            <Says mix={mix} text={`${fit}${pct(s.amount / total)}`}>
              {fit === "full" && <span className="cr-seg-name">{name}</span>}
              {fit === "short" && <span className="cr-seg-name">{PATH_SHORT[s.path]}</span>}
              {fit !== "none" && <b>{pct(s.amount / total)}</b>}
            </Says>
            {pinned === s.path && (fit === "full" || fit === "short") && <X className="cr-seg-x" size={13} weight="bold" />}
          </span>
        );
        const common = {
          className: "cr-seg",
          style,
          "data-dim": (lit && !lit.has(s.path)) || undefined,
          onPointerEnter: () => onHover?.(s.path),
          onPointerLeave: () => onHover?.(null),
        };
        return onPick ? (
          <button
            key={s.path}
            type="button"
            {...common}
            data-on={pinned === s.path || undefined}
            aria-pressed={pinned === s.path}
            aria-label={say}
            title={say}
            onFocus={() => onHover?.(s.path)}
            onBlur={() => onHover?.(null)}
            onClick={() => onPick(s.path)}
          >
            {inside}
          </button>
        ) : (
          <span key={s.path} {...common} title={say}>
            {inside}
          </span>
        );
      })}
    </div>
  );
}

export default function Flow({
  rows,
  today = null,
  repays,
  pinned = null,
  onPick,
  nowLabel = "בתמהיל",
  id,
  compact,
}: {
  rows: ImportedLoan[];
  /** Today's debts, when `rows` is a proposal measured against them. */
  today?: ImportedLoan[] | null;
  /** What the proposal's new money repaid, where it says so. */
  repays?: Repays | null;
  pinned?: number | null;
  onPick?: (path: number) => void;
  nowLabel?: string;
  /** Which mix this is: the strips pour again when it changes. */
  id?: string;
  compact?: boolean;
}) {
  const still = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [hover, setHover] = useState<{ side: "was" | "now"; path: number } | null>(null);

  const now = useMemo(() => bandOf(rows), [rows]);
  const was = useMemo(() => (today ? bandOf(today) : []), [today]);
  const total = now.reduce((s, x) => s + x.amount, 0);
  const totalWas = was.reduce((s, x) => s + x.amount, 0);
  // A copy nobody has touched is today's mix: a second band would say it twice.
  // It opens with the first change that moves money.
  const same =
    was.length === now.length &&
    Math.abs(total - totalWas) < totalWas * 0.005 &&
    was.every((s, i) => s.path === now[i].path && Math.abs(s.amount / totalWas - now[i].amount / total) < 0.005);
  const linked = !!today && totalWas > 0 && total > 0 && !same;
  // One scale for both, in shekels: a mix that borrows more is a longer band.
  const scale = Math.max(total, linked ? totalWas : 0) || 1;
  // Fees folded into the loan move the total by a hair: at under 2% the edges
  // stay flush, since a few pixels would read as a fault and not as money.
  const flush = linked && Math.abs(total - totalWas) < scale * 0.02;
  const scaleWas = flush ? totalWas : scale;
  const scaleNow = flush ? total : scale;
  const ribbons = useMemo(
    () => (linked ? ribbonsOf(linksOf(moneyOf(rows, today!, repays)), was, now, scaleNow, scaleWas) : []),
    [linked, rows, today, repays, was, now, scaleNow, scaleWas]
  );

  if (!total) return null;

  const active = hover ?? (pinned !== null ? { side: "now" as const, path: pinned } : null);
  const lit = (r: { from: number; to: number }) =>
    !active || (active.side === "now" ? r.to === active.path : r.from === active.path);
  const litNow = !active ? null : active.side === "now" ? new Set([active.path]) : new Set(ribbons.filter(lit).map((r) => r.to));
  const litWas = !active ? null : active.side === "was" ? new Set([active.path]) : new Set(ribbons.filter(lit).map((r) => r.from));

  const strips = (
    <>
      <defs>
        {ribbons.map((r, i) =>
          r.from === r.to ? null : (
            <linearGradient key={i} id={`${uid}${i}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.1" style={{ stopColor: `var(--t${r.from})` }} />
              <stop offset="0.9" style={{ stopColor: `var(--t${r.to})` }} />
            </linearGradient>
          )
        )}
      </defs>
      {ribbons.map((r, i) => (
        <path
          key={i}
          d={strip(r.a0, r.a1, r.b0, r.b1)}
          style={{ fill: r.from === r.to ? `var(--t${r.from})` : `url(#${uid}${i})` }}
          data-kept={r.kept || undefined}
          data-dim={!lit(r) || undefined}
          data-lit={(active && lit(r)) || undefined}
        />
      ))}
    </>
  );

  return (
    <div className="cr-flow" data-linked={linked || undefined} data-compact={compact || undefined}>
      {linked && (
        <>
          <span className="cr-flow-tag">היום</span>
          <Bar
            segs={was}
            scale={scaleWas}
            total={totalWas}
            size="was"
            lit={litWas}
            onHover={(p) => setHover(p === null ? null : { side: "was", path: p })}
            label="הרכב המשכנתא היום"
            compact={compact}
          />
          {still ? (
            <svg className="cr-strips" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
              {strips}
            </svg>
          ) : (
            <AnimatePresence initial={false}>
              <motion.svg className="cr-strips" key={id} exit={{ opacity: 0, transition: { duration: 0.12 } }} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
                {strips}
              </motion.svg>
            </AnimatePresence>
          )}
          <span className="cr-flow-tag" data-now>
            {nowLabel}
          </span>
        </>
      )}
      <Bar
        mix={id}
        segs={now}
        scale={scaleNow}
        total={total}
        size="now"
        lit={litNow}
        pinned={pinned}
        onHover={(p) => setHover(p === null ? null : { side: "now", path: p })}
        onPick={onPick}
        label="הרכב התמהיל לפי מסלול"
        compact={compact}
      />
    </div>
  );
}
