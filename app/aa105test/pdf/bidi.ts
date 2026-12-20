// Hebrew lines for a PDF: logical text in, characters in the order they sit on
// the page (left to right) out.
//
// A browser does this by itself; a PDF content stream does not. Every line of
// this document is a right-to-left paragraph holding Hebrew, figures and the
// odd Latin name, so this is the Unicode bidi algorithm (UAX #9) for exactly
// that: base level 1, one level of left-to-right runs inside it, and the
// LRI…PDI isolate for a run that must read left to right whatever surrounds it
// ("+0.5%"). scripts/mix-pdf-check.mts compares it with a full implementation.

type Kind = "R" | "L" | "EN" | "ES" | "ET" | "CS" | "WS" | "ON";

export const LRI = "\u2066";
export const PDI = "\u2069";
/** Keep a run left to right: signs stay in front of their figure. */
export const ltr = (s: string) => `${LRI}${s}${PDI}`;

const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«", "‹": "›", "›": "‹" };

const kindOf = (ch: string): Kind => {
  if (/[\u0590-\u07bf\ufb1d-\ufdff\ufe70-\ufeff]/.test(ch)) return "R";
  if (/[0-9]/.test(ch)) return "EN";
  if (ch === "+" || ch === "-" || ch === "\u2212") return "ES";
  if (/[,.:/\u00a0]/.test(ch)) return "CS";
  if (/[#$%\u00a2-\u00a5\u00b0\u00b1\u20a0-\u20cf]/.test(ch)) return "ET";
  if (/\s/.test(ch)) return "WS";
  if (/\p{L}/u.test(ch)) return "L";
  return "ON";
};

export type Placed<T> = { item: T; ch: string };

/** Reorder one line. `items` travel with their characters (the font of each). */
export function toVisual<T>(chars: string[], items: T[]): Placed<T>[] {
  type Unit = { kind: Kind; parts: Placed<T>[] };
  const units: Unit[] = [];
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === LRI) {
      const parts: Placed<T>[] = [];
      for (i++; i < chars.length && chars[i] !== PDI; i++) parts.push({ item: items[i], ch: chars[i] });
      units.push({ kind: "ON", parts });
    } else if (chars[i] !== PDI) {
      units.push({ kind: kindOf(chars[i]), parts: [{ item: items[i], ch: chars[i] }] });
    }
  }
  const k = units.map((u) => u.kind);
  const n = k.length;
  // W4 — one separator between two figures belongs to the number
  for (let i = 1; i < n - 1; i++) if ((k[i] === "ES" || k[i] === "CS") && k[i - 1] === "EN" && k[i + 1] === "EN") k[i] = "EN";
  // W5 — ₪ and % touching a number belong to it
  for (let i = 0; i < n; i++) {
    if (k[i] !== "ET") continue;
    let j = i;
    while (j < n && k[j] === "ET") j++;
    if (k[i - 1] === "EN" || k[j] === "EN") for (let x = i; x < j; x++) k[x] = "EN";
    i = j - 1;
  }
  // W6, W7
  let strong: Kind = "R";
  for (let i = 0; i < n; i++) {
    if (k[i] === "ES" || k[i] === "CS" || k[i] === "ET") k[i] = "ON";
    if (k[i] === "R" || k[i] === "L") strong = k[i];
    else if (k[i] === "EN" && strong === "L") k[i] = "L";
  }
  // N0 — a pair of brackets goes with the line unless it sits inside Latin text
  const open: number[] = [];
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    if (k[i] !== "ON" || units[i].parts.length !== 1) continue;
    const ch = units[i].parts[0].ch;
    if (ch === "(" || ch === "[") open.push(i);
    else if (ch === ")" || ch === "]") {
      for (let t = open.length - 1; t >= 0; t--) {
        if (MIRROR[units[open[t]].parts[0].ch] !== ch) continue;
        pairs.push([open[t], i]);
        open.length = t;
        break;
      }
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [a, b] of pairs) {
    const inside = k.slice(a + 1, b);
    const r = inside.some((x) => x === "R" || x === "EN");
    const l = inside.some((x) => x === "L");
    if (!r && !l) continue;
    let before: Kind = "R";
    for (let i = a - 1; i >= 0; i--) {
      if (k[i] === "L" || k[i] === "R" || k[i] === "EN") {
        before = k[i];
        break;
      }
    }
    k[a] = k[b] = !r && before === "L" ? "L" : "R";
  }
  // N1, N2 — neutrals take the direction on both their sides, else the line's
  const side = (x: Kind | undefined): "L" | "R" => (x === "L" ? "L" : "R");
  for (let i = 0; i < n; i++) {
    if (k[i] !== "WS" && k[i] !== "ON") continue;
    let j = i;
    while (j < n && (k[j] === "WS" || k[j] === "ON")) j++;
    const d: Kind = side(k[i - 1]) === "L" && side(k[j]) === "L" ? "L" : "R";
    for (let x = i; x < j; x++) k[x] = d;
    i = j - 1;
  }
  // L2 — the whole line turns, and each left-to-right run turns back
  const out: Placed<T>[] = [];
  for (let i = n - 1; i >= 0; ) {
    if (k[i] === "R") {
      const u = units[i];
      if (u.parts.length === 1) out.push({ item: u.parts[0].item, ch: MIRROR[u.parts[0].ch] ?? u.parts[0].ch });
      else out.push(...u.parts); // an isolate keeps its own order
      i--;
    } else {
      let j = i;
      while (j >= 0 && k[j] !== "R") j--;
      for (let x = j + 1; x <= i; x++) out.push(...units[x].parts);
      i = j;
    }
  }
  return out;
}
