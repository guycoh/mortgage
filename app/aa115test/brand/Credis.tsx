// THE CREDIS LOGO, WHILE IT IS BEING CHOSEN (owner, 2026-12-22).
//
// /aa111test?brand=A-caps-ocean shows one direction in the real header; without
// the parameter the page is unchanged. Marks: A-E, lettering: caps | title |
// lower, colour: ocean | iris | jade | sunset | black. The shapes come from
// ../credis-logo/src/build.py beside the worktrees; once a direction is chosen,
// only that one stays here.

import marks from "./marks.json";

type Ramp = [number, string][];
type Shape = { d: string; f: string };
type Art = { w: number; h: number; axis: number[]; p: Shape[] };
type Tone = Record<"foot" | "ink" | "acc" | "main" | "light" | "second", string> & { ramps: Ramp[] };

const SYM = marks.sym as unknown as Record<string, Art>;
const WORD = marks.word as unknown as Record<string, { w: number; p: Shape[] }>;
const JOIN = marks.join.small as unknown as Art & { cw: number; c: Shape[] };
const PAL = marks.pal as unknown as Record<string, Tone>;
const K = "#000000";
const BLACK: Tone = { foot: K, ink: K, acc: K, main: K, light: K, second: K, ramps: [0, 1, 2].map(() => [[0, K], [1, K]] as Ramp) };

export type Brand = { mark: string; type: string; tone: string };

export function parseBrand(v: string | string[] | undefined): Brand | null {
  const [mark, type, tone] = (typeof v === "string" ? v : "").split("-");
  if (!/^[A-E]$/.test(mark)) return null;
  return { mark, type: type in WORD ? type : "caps", tone: tone === "black" || tone in PAL ? tone : "ocean" };
}

const toneOf = (b: Brand) => (b.tone === "black" ? BLACK : PAL[b.tone]);
/** Under 27px the three bands close up, so a cut with two takes over. */
const small = (b: Brand) => SYM[b.mark === "E" && b.tone === "black" ? "Em" : `${b.mark}s`] ?? SYM[b.mark];
const gid = (f: string) => /^g\d$/.test(f);

/** Markup rather than elements: the tab icon needs the same drawing as a string. */
function paint(list: Shape[], t: Tone, w: number, h: number, axis: number[], id: string) {
  const [x1, y1, x2, y2] = axis;
  const defs = list.some((s) => gid(s.f))
    ? `<defs>${t.ramps
        .map(
          (r, i) =>
            `<linearGradient id="${id}${i}" gradientUnits="userSpaceOnUse" x1="${x1 * w}" y1="${y1 * h}" x2="${x2 * w}" y2="${y2 * h}">${r
              .map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`)
              .join("")}</linearGradient>`
        )
        .join("")}</defs>`
    : "";
  return defs + list.map((s) => `<path d="${s.d}" fill="${gid(s.f) ? `url(#${id}${s.f[1]})` : t[s.f as "ink"]}"/>`).join("");
}

/** The logo at a given height of its capitals, in px. */
export function CredisLogo({ brand, cap = 20 }: { brand: Brand; cap?: number }) {
  const t = toneOf(brand);
  let w: number, h: number, body: string;
  if (brand.mark === "B") {
    [w, h] = [JOIN.w, 100];
    body = paint(JOIN.c, t, JOIN.cw, 100, JOIN.axis, "credis") + paint(JOIN.p, t, w, h, JOIN.axis, "credis");
  } else {
    const m = small(brand);
    const word = WORD[brand.type];
    h = 136;
    const k = h / m.h;
    const x = m.w * k + 32;
    w = x + word.w;
    const e = brand.mark === "C" ? "acc" : "ink";
    body =
      `<g transform="scale(${k})">${paint(m.p, t, m.w, m.h, m.axis, "credis")}</g><g transform="translate(${x} 18)">` +
      word.p.map((s) => `<path d="${s.d}" fill="${t[s.f === "E" ? e : "ink"]}"/>`).join("") +
      "</g>";
  }
  const px = (cap * h) / 100;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={(px * w) / h}
      height={px}
      role="img"
      aria-label="CREDIS"
      style={{ display: "block", flex: "none", overflow: "visible" }}
      dangerouslySetInnerHTML={{ __html: body }}
    />
  );
}

/** The browser tab: the symbol, centred on a square. */
export function credisIcon(brand: Brand) {
  const m = small(brand);
  const s = Math.max(m.w, m.h);
  const box = `${(m.w - s) / 2} ${(m.h - s) / 2} ${s} ${s}`;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${paint(m.p, toneOf(brand), m.w, m.h, m.axis, "i")}</svg>`
  )}`;
}
