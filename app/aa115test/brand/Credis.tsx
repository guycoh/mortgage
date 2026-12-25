// THE CREDIS LOGO (owner's pick, 2026-12-25): "the mix", four parts that make one C, beside the word in small letters.
//
// The four parts are named and exported, because the window that asks the client's facts (ui/optimal/Ask.tsx) builds the mark out of
// its answers. The drawing is ../credis-logo/src/build.py's, beside the worktrees (direction E); the other directions are kept there.

/** The mark's own box, and the joint its quarters turn about. */
export const BOX = { w: 219.52, h: 224, x: 112, y: 112 };

/**
 * In the order they are laid: the back's upper quarter, the two arms, and the quarter the rest stands on. `under` is the same part with
 * a hair more of it under its neighbour, so that no line of the ground shows where two meet; they are painted in PAINT's order.
 * `ink` and `lit` are the same colours as `on` and `dark`, by way of the colour set the page wears (ui/tones.css).
 */
export const PARTS = [
  { id: "main", d: "M112 0V112H0C0 50.14 50.14 0 112 0Z", under: "M112 0V112H0C0 50.14 50.14 0 112 0Z", on: "#FF6A3D", dark: "#FF8468", ink: "var(--m-main, #FF6A3D)", lit: "var(--md-main, #FF8468)" },
  { id: "light", d: "M112 0H219.52C219.52 41.42 185.94 75 144.52 75H112Z", under: "M110 0H219.52C219.52 41.42 185.94 75 144.52 75H110Z", on: "#FFC2A8", dark: "#FFDB8C", ink: "var(--m-light, #FFC2A8)", lit: "var(--md-light, #FFDB8C)" },
  { id: "second", d: "M112 149H144.52C185.94 149 219.52 182.58 219.52 224H112Z", under: "M110 149H144.52C185.94 149 219.52 182.58 219.52 224H110Z", on: "#FF8E5E", dark: "#FFA868", ink: "var(--m-second, #FF8E5E)", lit: "var(--md-second, #FFA868)" },
  { id: "foot", d: "M0 112H112V224C50.14 224 0 173.86 0 112Z", under: "M0 112V110H112V224C50.14 224 0 173.86 0 112Z", on: "#3A0F2C", dark: "#FFFFFF", ink: "var(--m-foot, #3A0F2C)", lit: "#FFFFFF" },
] as const;
export const PAINT = [1, 2, 3, 0] as const;

const INK = "var(--ink-0, #1F1220)";
const WORD = { w: 376.55, d: "M37.07 101.51Q26.61 101.51 18.16 96.82Q9.72 92.13 4.86 83.97Q0 75.81 0 65.7Q0 55.44 4.88 47.33Q9.76 39.22 18.22 34.51Q26.69 29.8 37.2 29.8Q45.24 29.8 52.05 32.71Q58.85 35.61 63.93 41.16L51.53 53.66Q48.89 50.67 45.28 49.17Q41.66 47.67 37.2 47.67Q32.1 47.67 28.14 49.96Q24.18 52.24 21.93 56.24Q19.67 60.23 19.67 65.61Q19.67 70.89 21.93 74.96Q24.18 79.02 28.16 81.33Q32.15 83.64 37.2 83.64Q41.79 83.64 45.45 82.05Q49.11 80.47 51.75 77.39L64.15 89.89Q58.93 95.57 52.11 98.54Q45.28 101.51 37.07 101.51Z M72.78 100L72.78 31.31L92.07 31.31L92.07 37.27Q92.14 37.19 92.21 37.1Q98.39 29.89 109.78 29.89Q114.81 29.89 118.73 31.52Q122.66 33.15 125.79 36.68L113.94 50.68Q112.35 48.95 110.18 48.12Q108.01 47.29 105.16 47.29Q99.31 47.29 95.69 50.93Q92.07 54.57 92.07 62.12L92.07 100Z M166.19 101.51Q155.37 101.51 146.88 96.89Q138.39 92.27 133.5 84.11Q128.62 75.95 128.62 65.65Q128.62 55.4 133.41 47.31Q138.21 39.22 146.47 34.51Q154.73 29.8 164.91 29.8Q174.85 29.8 182.49 34.23Q190.12 38.65 194.49 46.41Q198.85 54.16 198.85 64.09Q198.85 65.92 198.63 67.87Q198.42 69.82 197.91 72.24L147.89 72.35Q148.44 74.39 149.35 76.17Q151.67 80.72 155.98 83.16Q160.28 85.6 166.09 85.6Q171.26 85.6 175.52 83.81Q179.78 82.03 182.91 78.48L194.04 89.67Q188.99 95.54 181.8 98.52Q174.61 101.51 166.19 101.51ZM147.9 58.29L180.5 58.2Q179.98 55.81 179.08 53.87Q177.18 49.8 173.64 47.66Q170.1 45.51 164.88 45.51Q159.43 45.51 155.41 47.94Q151.39 50.37 149.21 54.79Q148.41 56.42 147.9 58.29Z M237.56 101.42Q227.98 101.42 220.45 96.74Q212.91 92.05 208.57 83.98Q204.23 75.91 204.23 65.73Q204.23 55.45 208.57 47.38Q212.9 39.32 220.42 34.6Q227.95 29.89 237.56 29.89Q244.9 29.89 250.79 32.84Q254.12 34.51 256.73 36.89L256.73 -2.78L276.02 -2.78L276.02 100L256.95 100L256.95 94.05Q254.29 96.58 250.84 98.36Q244.9 101.42 237.56 101.42ZM240.88 83.75Q246.02 83.75 249.81 81.45Q253.6 79.14 255.75 75.07Q257.9 70.99 257.9 65.65Q257.9 60.27 255.76 56.23Q253.62 52.19 249.82 49.87Q246.02 47.56 240.97 47.56Q235.92 47.56 232.11 49.88Q228.3 52.21 226.08 56.29Q223.87 60.37 223.87 65.65Q223.87 70.95 226.04 75.04Q228.22 79.13 232.1 81.44Q235.97 83.75 240.88 83.75Z M290.62 100L290.62 31.31L309.91 31.31L309.91 100ZM300.26 20.6Q295.65 20.6 292.59 17.45Q289.54 14.3 289.54 9.69Q289.54 5.07 292.59 1.92Q295.65 -1.22 300.26 -1.22Q305.02 -1.22 308 1.92Q310.99 5.07 310.99 9.69Q310.99 14.3 308 17.45Q305.02 20.6 300.26 20.6Z M348.43 101.63Q342.5 101.63 336.86 100.08Q331.22 98.52 326.45 95.69Q321.69 92.86 318.25 88.92L329.6 77.44Q333.11 81.35 337.77 83.39Q342.43 85.43 348.08 85.43Q352.48 85.43 354.78 84.14Q357.07 82.85 357.07 80.43Q357.07 77.64 354.58 76.15Q352.09 74.66 348.16 73.56Q344.24 72.46 339.9 71.16Q335.55 69.86 331.61 67.61Q327.67 65.37 325.2 61.43Q322.72 57.49 322.72 51.25Q322.72 44.67 325.99 39.84Q329.26 35 335.25 32.29Q341.25 29.59 349.44 29.59Q357.98 29.59 365 32.56Q372.03 35.54 376.55 41.49L365.15 52.97Q362 49.19 358.04 47.49Q354.07 45.8 349.74 45.8Q345.65 45.8 343.54 47.02Q341.43 48.25 341.43 50.48Q341.43 52.94 343.9 54.33Q346.38 55.72 350.3 56.78Q354.22 57.83 358.54 59.2Q362.87 60.57 366.79 62.98Q370.71 65.38 373.18 69.37Q375.65 73.37 375.65 79.74Q375.65 89.82 368.31 95.72Q360.96 101.63 348.43 101.63Z" };
/** The word stands 32 off a mark 136 high, its line 18 down. */
const LOCK = { h: 136, gap: 32, down: 18 };

/** The logo, `size` px high. */
export function CredisLogo({ size = 28 }: { size?: number }) {
  const k = LOCK.h / BOX.h;
  const x = BOX.w * k + LOCK.gap;
  const w = x + WORD.w;
  return (
    <svg viewBox={`0 0 ${w} ${LOCK.h}`} width={(size * w) / LOCK.h} height={size} role="img" aria-label="credis" style={{ display: "block", flex: "none", overflow: "visible" }}>
      <g transform={`scale(${k})`}>
        {PAINT.map((i) => (
          <path key={i} d={PARTS[i].under} fill={PARTS[i].ink} />
        ))}
      </g>
      <path transform={`translate(${x} ${LOCK.down})`} d={WORD.d} fill={INK} />
    </svg>
  );
}

/** The mark alone, small, on a light ground. */
export const CredisMark = ({ size }: { size: number }) => (
  <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`} width={(size * BOX.w) / BOX.h} height={size} style={{ display: "block", flex: "none" }} aria-hidden>
    {PAINT.map((i) => (
      <path key={i} d={PARTS[i].under} fill={PARTS[i].ink} />
    ))}
  </svg>
);

/** The browser tab: the mark, centred on a square. */
export function credisIcon(paint: readonly string[] = PARTS.map((p) => p.on)) {
  const s = BOX.h;
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(BOX.w - s) / 2} 0 ${s} ${s}">${PAINT.map((i) => `<path d="${PARTS[i].under}" fill="${paint[i]}"/>`).join("")}</svg>`
  )}`;
}
