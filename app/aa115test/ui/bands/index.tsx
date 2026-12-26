"use client";
// THE MIX'S BAND, FOUR WAYS TO DRAW IT. Each person keeps the one they read best: it is chosen behind the logo, beside the colour set
// (ui/ToneKey.tsx), and the board, its empty page and a document's landing (ui/Intake.tsx) all follow it.
import { useSyncExternalStore, type ComponentType } from "react";
import { PATH_LABEL } from "@/app/aa115test/_102/lib/credit";
import { useJourney } from "../journey";
import type { BandProps } from "./model";
import Arc, { Empty } from "./Arc";
import Lanes from "./Lanes";
import River from "./River";
import Slim from "./Slim";
import "./bands.css";

export const WAYS = [
  { id: "river", name: "נהר" },
  { id: "arc", name: "קשת" },
  { id: "lanes", name: "מסלולים" },
  { id: "slim", name: "פס" },
] as const;
export type Way = (typeof WAYS)[number]["id"];
const DRAWN: Record<Way, ComponentType<BandProps>> = { river: River, arc: Arc, lanes: Lanes, slim: Slim };

const KEY = "credis-band";
let at: Way | null = null;
const heard = new Set<() => void>();
const kept = (): Way => {
  try {
    return WAYS.find((w) => w.id === localStorage.getItem(KEY))?.id ?? WAYS[0].id;
  } catch {
    return WAYS[0].id;
  }
};
const on = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
/** Null on the page as it is served: which one this person keeps is known only in their browser. */
export const useWay = (): Way | null => useSyncExternalStore(on, () => (at ??= kept()), () => null);
export function drawAs(w: Way) {
  at = w;
  try {
    localStorage.setItem(KEY, w);
  } catch {
    // (a browser that keeps nothing: the drawing lasts as long as the page)
  }
  heard.forEach((f) => f());
}

const TRACKS = [1, 2, 3, 4, 5];
/** The five tracks a mortgage can be cut into, not yet filled. They stand where the band will, drawn as it will be, until the first debts
 *  are on it. */
function Ghost({ way, empty }: { way: Way; empty: boolean }) {
  const waits = useJourney((m) => m.first && m.phase !== null);
  if (!empty && !waits) return null;
  if (way === "arc") return <Empty tracks={TRACKS} />;
  return (
    <div className="cr-ghost" data-way={way} aria-hidden>
      {TRACKS.map((t) => (
        <span key={t} style={{ "--track": `var(--t${t})` } as React.CSSProperties}>
          {PATH_LABEL[t]}
        </span>
      ))}
    </div>
  );
}

/** The band in its place: the C stands beside the figures, the others have a row of their own under them. */
export function Band({ beside, empty, ...p }: BandProps & { beside?: boolean; empty: boolean }) {
  const way = useWay();
  if (!way) return beside ? null : <div className="cr-seat" data-way={WAYS[0].id} data-empty />;
  const Drawn = DRAWN[way];
  const arc = way === "arc";
  if (arc !== !!beside) return null;
  return (
    <div className={arc ? "bn-side" : "cr-seat"} data-way={way} data-empty={empty || undefined}>
      <Drawn {...p} />
      <Ghost way={way} empty={empty} />
    </div>
  );
}
