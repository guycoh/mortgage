// THE FOUR DRAWINGS, SMALL: what the logo's panel shows of each (ui/ToneKey.tsx). One made-up mix in all of them, in the tracks' own colours.
import type { ReactNode } from "react";
import type { Way } from "./index";

const t = (n: number) => `var(--t${n})`;
const pale = (n: number) => `color-mix(in oklab, var(--t${n}) 40%, #fff)`;

/** A part of the C, in degrees from its upper end leftwards and round. */
const arc = (r: number, from: number, to: number) => {
  const at = (d: number) => `${(42 + r * Math.cos(((d + 40) * Math.PI) / 180)).toFixed(2)},${(27 - r * Math.sin(((d + 40) * Math.PI) / 180)).toFixed(2)}`;
  return `M${at(from)} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 0 ${at(to)}`;
};
/** A strip from one span to another below it. */
const strip = (a: number, b: number, y0: number, c: number, d: number, y1: number) => {
  const m = (y0 + y1) / 2;
  return `M${a},${y0} C${a},${m} ${c},${m} ${c},${y1} L${d},${y1} C${d},${m} ${b},${m} ${b},${y0} Z`;
};

const DRAWN: Record<Way, ReactNode> = {
  river: (
    <>
      <path d={strip(8, 34, 12, 8, 34, 39)} fill={t(3)} opacity={0.24} />
      <path d={strip(34, 52, 12, 40, 50, 25)} fill={t(3)} opacity={0.3} />
      <path d={strip(54, 76, 12, 50, 62, 25)} fill={t(1)} opacity={0.34} />
      <path d={strip(40, 48, 28, 36, 57, 39)} fill={t(4)} opacity={0.34} />
      <path d={strip(50, 62, 28, 59, 76, 39)} fill={t(1)} opacity={0.34} />
      <rect x={8} y={9} width={44} height={3.5} rx={1.2} fill={pale(3)} />
      <rect x={54} y={9} width={22} height={3.5} rx={1.2} fill={pale(1)} />
      <rect x={8} y={38} width={26} height={7.5} rx={2} fill={t(3)} />
      <rect x={36} y={38} width={21} height={7.5} rx={2} fill={t(4)} />
      <rect x={59} y={38} width={17} height={7.5} rx={2} fill={t(1)} />
      <rect x={36} y={21.5} width={30} height={9} rx={3} fill="var(--plum)" />
    </>
  ),
  arc: (
    <g fill="none">
      <path d={arc(16.5, 0, 66)} stroke={t(1)} strokeWidth={8} />
      <path d={arc(16.5, 74, 148)} stroke={t(4)} strokeWidth={8} />
      <path d={arc(16.5, 156, 280)} stroke={t(3)} strokeWidth={8} />
      <path d={arc(8.8, 0, 88)} stroke={pale(1)} strokeWidth={3} />
      <path d={arc(8.8, 102, 280)} stroke={pale(3)} strokeWidth={3} />
    </g>
  ),
  lanes: (
    <>
      {[[1, 0.55, "25%"], [4, 0.7, "31%"], [3, 1, "44%"]].map(([n, v, say], i) => {
        const right = 78 - i * 25.5;
        return (
          <g key={n}>
            <text x={right} y={28} textAnchor="end" direction="ltr" fontSize={10} fontWeight={650} letterSpacing="-0.03em" fill="var(--ink)">
              {say}
            </text>
            <rect x={right - 21} y={33} width={21} height={6} rx={2} fill="var(--n90)" />
            <rect x={right - 21 * Number(v)} y={33} width={21 * Number(v)} height={6} rx={2} fill={t(Number(n))} />
          </g>
        );
      })}
    </>
  ),
  slim: (
    <>
      <rect x={8} y={15} width={44} height={3.5} rx={1.2} fill={pale(3)} />
      <rect x={54} y={15} width={22} height={3.5} rx={1.2} fill={pale(1)} />
      <rect x={8} y={21} width={28} height={18} rx={4} fill={t(3)} />
      <rect x={38} y={21} width={19} height={18} rx={4} fill={t(4)} />
      <rect x={59} y={21} width={17} height={18} rx={4} fill={t(1)} />
    </>
  ),
};

export const Picture = ({ way }: { way: Way }) => (
  <svg viewBox="0 0 84 54" aria-hidden>
    {DRAWN[way]}
  </svg>
);
