"use client";

// THE תמהילים OF ONE KIND OF DEAL: on one side whose it is, on the other what it comes to, and under the figures a strip
// of what it is made of. Payment stands under payment and term under term all the way down, a line between one mix and the next. The
// open one is white and runs without a seam into the sheet beside it: its lines and its lenders are the same object, and need no press.

import { useLayoutEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Chance, Diff, Logo, Nis, optionKeys, type Tone } from "./bits";

export type Option = {
  id: string;
  name: string;
  tag?: string | null;
  /** The lender it stands at, and the bank of the mortgage beside it where there are two. */
  lenders: string[];
  lien: string | null;
  tone: Tone | null;
  /** Its goals that came to the same mix. */
  also?: string | null;
  monthly: number;
  /** In place of the payment's difference: a share of the income past what anyone should pay. */
  heavy?: string | null;
  /** The second figure, and what it says against today. */
  second: React.ReactNode;
  under?: React.ReactNode;
  /** What it is made of: a colour and its ₪. */
  parts: { ink: string; v: number }[];
  /** Against the same goal without the bounds. */
  versus?: React.ReactNode;
};

export function Options({ items, open, onPick, was, plain, busy, label, heads }: { items: Option[]; open: string | null; onPick: (id: string) => void; /** What is paid today, ₪ a month. */ was: number | null; /** A difference from today is no gain and no loss. */ plain?: boolean; busy?: boolean; label: string; heads: [string, string] }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const none = !items.some((x) => x.id === open);
  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>("[aria-checked=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [open, items.length]);
  return (
    <>
      <p className="op-heads" aria-hidden>
        <span>{heads[0]}</span>
        <span>{heads[1]}</span>
      </p>
      <div className="op-options" ref={box} role="radiogroup" aria-label={label} data-busy={busy || undefined} onKeyDown={optionKeys}>
        {items.map((x, i) => {
          const on = x.id === open;
          return (
            <button key={x.id} type="button" role="radio" aria-checked={on} tabIndex={on || (none && i === 0) ? 0 : -1} className="op-option" data-monthly={Math.round(x.monthly)} style={{ "--k": i } as React.CSSProperties} onClick={() => onPick(x.id)}>
              {on && <motion.i className="op-plate" layoutId="op-plate" transition={reduce ? { duration: 0 } : { type: "spring", visualDuration: 0.3, bounce: 0.06 }} aria-hidden />}
              <span className="op-name">
                <span>{x.name}</span>
                {x.tag && <em>{x.tag}</em>}
              </span>
              <b className="op-pay">
                <Nis v={x.monthly} />
              </b>
              <b className="op-second">{x.second}</b>
              <span className="op-by">
                {x.lenders.map((n) => (
                  <Logo key={n} name={n} size={22} />
                ))}
                <bdi>{x.lenders.join(" ו")}</bdi>
                {x.tone && <Chance tone={x.tone} />}
              </span>
              {x.heavy ? (
                <span className="op-diff" data-tone="bad">
                  {x.heavy}
                </span>
              ) : was !== null ? (
                <Diff v={x.monthly - was} of={was} free={plain} />
              ) : (
                <span />
              )}
              <span className="op-under">{x.under}</span>
              <span className="op-lien">{x.lien}</span>
              <span className="op-strip" aria-hidden>
                {x.parts.map((q, j) => (
                  <i key={j} style={{ flexGrow: q.v, background: q.ink }} />
                ))}
              </span>
              {x.also && <span className="op-versus">{x.also}</span>}
              {x.versus && <span className="op-versus">{x.versus}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** The places of the cards while the first answer is worked out. */
export const Waiting = ({ n = 4 }: { n?: number }) => (
  <div className="op-options" data-wait aria-hidden>
    {Array.from({ length: n }, (_, i) => (
      <span key={i} className="op-option" aria-hidden>
        <i style={{ width: 104 + 16 * (i % 3), height: 19 }} />
        <i style={{ width: 92, height: 21 }} />
        <i style={{ width: 66, height: 17 }} />
        <i style={{ width: 128, height: 15 }} />
        <i style={{ width: 78, height: 14 }} />
        <i style={{ width: 88, height: 14 }} />
      </span>
    ))}
  </div>
);
