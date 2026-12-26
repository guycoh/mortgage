// What a stage is: something that can draw the sheet on its way to the reader.
// There are two, one with a graphics card (scene.ts) and one without (flat.ts),
// and Intake.tsx drives either the same way. What happens to a document once it
// is let go of is the reader's (reader.ts), the same for both.

import { PH, PW } from "./paper";

/** Where the paper belongs: on the start page, in the hand, given to the reader, nowhere. */
export type Mode = "rest" | "carry" | "read" | "gone";
/** `into`: where the reader takes it, in the window's own pixels. */
export type Situation = { mode: Mode; docs: number; lift: boolean; into?: { x: number; y: number; s: number } };
export type Cursor = { x: number; y: number; vx: number; vy: number };
/** Where one track of the band lies, in the window's own pixels. */
export type Place = { left: number; top: number; width: number; height: number };
export type Beats = {
  /** The page is taken apart: the board may show under it. */
  fly(): void;
  /** The first debts are on the band: the figures may count. */
  land(): void;
};

export interface Stage {
  update(s: Situation): void;
  /** `held`: a file is being dragged. Otherwise it is only the mouse going by. */
  cursor(c: Cursor, held: boolean): void;
  /** Nothing in it could be read. */
  refuse(): void;
  /** Back to the start, whatever was going on. */
  clear(): void;
  resize(): void;
  /** The page scrolled under it. */
  moved(): void;
  dispose(): void;
}

export const DOCS = 4;
export const boxOf = (sel: string) => document.querySelector<HTMLElement>(sel)?.getBoundingClientRect() ?? null;

export const sheetSize = () => {
  const h = Math.max(280, Math.min(560, window.innerHeight * 0.5));
  return { h, w: (h * PW) / PH };
};

/** How large the sheet lies on the empty board. */
export const restScale = (rest: DOMRect) => rest.height / sheetSize().h;

/** The band's tracks, by their number, as they lie once the band is still: a drawing on its way to another mix is asked where it is going. */
export function placesOf(): Map<number, Place> {
  const band = document.querySelector<HTMLElement>(".cr-stage [data-band]");
  if (!band) return new Map();
  const moves = band.getAnimations({ subtree: true }).flatMap((a) => {
    const end = Number(a.effect?.getComputedTiming().endTime);
    return Number.isFinite(end) ? [{ a, at: a.currentTime, end }] : [];
  });
  moves.forEach((m) => (m.a.currentTime = m.end));
  const places = new Map(
    Array.from(band.querySelectorAll<HTMLElement>("[data-land]")).map((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return [Number(el.dataset.land), { left, top, width, height }] as const;
    })
  );
  moves.forEach((m) => (m.a.currentTime = m.at));
  return places;
}

/** The buttons the documents become, beside the client's name. */
export const chipsOf = (n: number) =>
  Array.from(document.querySelectorAll<HTMLElement>(".cr-docs .cr-doc:not([data-add])")).slice(-n);

/** The empty tracks answer the paper: the nearest lights. */
export function swell(at: Cursor | null) {
  const ghost = document.querySelector<HTMLElement>(".cr-ghost");
  if (!ghost) return;
  const g = ghost.getBoundingClientRect();
  const near = at ? Math.max(0.3, Math.min(1, 1.15 - Math.max(0, g.top - at.y, at.y - g.bottom) / 480)) : 0;
  Array.from(ghost.children).forEach((el) => {
    const b = el.getBoundingClientRect();
    const d = at ? (at.x - (b.left + b.width / 2)) / (b.width * 0.95) : 0;
    (el as HTMLElement).style.setProperty("--swell", (near * (0.22 + 0.78 * Math.exp(-d * d))).toFixed(3));
  });
}

export const greet = (chip: HTMLElement | undefined, delay: number) =>
  chip?.animate([{ scale: "1" }, { scale: "1.07" }, { scale: "1" }], { duration: 360, delay, easing: "cubic-bezier(0.3, 0, 0.2, 1)" });
