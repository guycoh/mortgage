// WHERE THE DOCUMENT IS ON ITS WAY. Kept outside React's tree on purpose: the
// board has a few hundred controls, and it must not be drawn again (and stop the
// flight) each time the paper moves to the next beat. Only what changes with
// the journey listens to it.

import { createContext, useContext, useSyncExternalStore } from "react";

/** `air`: read. `fly`: taken apart. `land`: the first debts are on the band. */
export type Phase = null | "air" | "fly" | "land";
/** `first`: it began on the start page, so the board under it is a new one. */
export type Moment = { phase: Phase; first: boolean };

export class Journey {
  private at: Moment = { phase: null, first: false };
  private heard = new Set<() => void>();
  get = () => this.at;
  on = (f: () => void) => {
    this.heard.add(f);
    return () => void this.heard.delete(f);
  };
  go = (phase: Phase, first = this.at.first) => {
    if (phase === this.at.phase && first === this.at.first) return;
    this.at = { phase, first };
    this.heard.forEach((f) => f());
  };
}

export const JourneyContext = createContext(new Journey());

/** One fact about the journey; the component is drawn again only if it changes. */
export function useJourney<T extends string | number | boolean | null>(pick: (m: Moment) => T): T {
  const j = useContext(JourneyContext);
  return useSyncExternalStore(j.on, () => pick(j.get()), () => pick(j.get()));
}
