"use client";

// The ground under the chosen tab, and the accent line under its word.
//
// One element per row of tabs, always mounted and first in the row. It is placed
// by two numbers, --x and --w (the line by its own, --lx and --lw), and tabs.css moves its pieces with
// transforms on a CSS spring: the travel runs on the compositor, so rendering a
// 27-row table for the next mix cannot stutter it, and the curves never stretch.

import { useLayoutEffect, useRef } from "react";

/** What the line stands under: the tab's word, or the name being typed. */
const WORD = ".cr-mix-label, .cr-tab-t, .cr-mix-name";
const CHOSEN = ':scope > [data-on="true"], :scope > [aria-selected="true"]';

export default function Plate({
  at,
  bleed = false,
  live = false,
}: {
  /** The chosen tab's id: a change of it is a move. */
  at: string | null;
  /** The first tab of the row runs off the screen's edge (RTL: the right). */
  bleed?: boolean;
  /** The tab is being renamed: the plate keeps up with the typing. */
  live?: boolean;
}) {
  const el = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const plate = el.current;
    const row = plate?.parentElement;
    if (!plate || !row) return;
    const place = () => {
      const tab = row.querySelector<HTMLElement>(CHOSEN);
      if (!tab) return;
      const x = tab.offsetLeft;
      let w = tab.offsetWidth;
      if (bleed && tab.previousElementSibling === plate)
        w = document.documentElement.clientWidth - row.getBoundingClientRect().left - x + 40;
      plate.style.setProperty("--x", String(x));
      plate.style.setProperty("--w", String(w));
      const word = tab.querySelector<HTMLElement>(WORD);
      if (!word) return;
      let lx = 0;
      for (let el: HTMLElement | null = word; el && el !== row; el = el.offsetParent as HTMLElement | null) lx += el.offsetLeft;
      plate.style.setProperty("--lx", String(lx));
      plate.style.setProperty("--lw", String(word.offsetWidth));
    };
    place();
    // the first placing is where it stands, not a move
    const frame = requestAnimationFrame(() => plate.setAttribute("data-ready", ""));
    const size = new ResizeObserver(place);
    size.observe(row);
    for (const tab of Array.from(row.children)) if (tab !== plate) size.observe(tab);
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
    };
  }, [at, bleed]);

  return (
    <span ref={el} className="cr-plate" data-live={live || undefined} aria-hidden>
      <i />
      <i />
      <i />
      <b />
    </span>
  );
}
