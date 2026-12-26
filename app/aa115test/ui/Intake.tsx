"use client";

// THE DOCUMENT, FROM THE CURSOR TO THE TABLE.
//
// The sheet lies on the upload area; when a file is dragged over the window it
// goes to the file and is carried by it. Let go of, it goes into THE READER: the
// credis mark, with the client's own pages running through it. When the debts
// are found they light up on the page they are printed on, and each one lands as
// its share of its track in the mix band, while the mark goes to its place in the key that
// builds a better mix.
//
// This file decides when. stage.ts says what can carry the sheet, and scene.ts
// (three.js) or flat.ts (no graphics card) draws it; reader.ts is the rest.
// Nothing here can hold the advisor up: the board is live from the moment the
// debts take off, any key or click ends it, and without motion the documents
// simply load.

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RawPage } from "@/lib/credit-parser/types";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { useWay, type Way } from "./bands";
import { planFlight } from "./flight";
import { JourneyContext, useJourney } from "./journey";
import { paperOf, type Paper } from "./paper";
import { Reader } from "./reader";
import { DOCS, placesOf, type Mode, type Stage } from "./stage";
import "./intake.css";

/** What the reader tells while it reads: one drop, its files, their pages. */
export type Reading = { n: number; files: number; papers: (Paper[] | null)[] };

/** The reader's report, kept as state. */
export function useReading(): [Reading | null, (e: { files: File[]; at?: number; pages?: RawPage[] }) => void] {
  const [reading, setReading] = useState<Reading | null>(null);
  const onRead = useCallback((e: { files: File[]; at?: number; pages?: RawPage[] }) => {
    if (e.at === undefined || !e.pages) {
      setReading((r) => ({ n: (r?.n ?? 0) + 1, files: e.files.length, papers: e.files.map(() => null) }));
      return;
    }
    const papers = e.pages.filter((p) => p.items.length > 6).map(paperOf);
    setReading((r) => (r ? { ...r, papers: r.papers.map((x, i) => (i === e.at ? papers : x)) } : r));
  }, []);
  return [reading, onRead];
}

const TRACKS = [1, 2, 3, 4, 5];
/** The tracks' colours as the drawing in use paints them: the one with white
 *  words in its band has them a step deeper. */
const inkOf = (way: Way | null) => (path: number) => (way === "slim" ? `oklch(from var(--t${path}) calc(l - 0.035) c h)` : `var(--t${path})`);
/** The same for the sheet in 3D, which needs them as plain colours. */
const inksOf = (root: HTMLElement): Record<number, string> => {
  const els = TRACKS.map((path) => {
    const el = document.createElement("i");
    el.style.color = inkOf("slim")(path);
    return el;
  });
  root.append(...els);
  const inks = Object.fromEntries(TRACKS.map((t, i) => [t, getComputedStyle(els[i]).color]));
  els.forEach((el) => el.remove());
  return inks;
};

export default function Intake({
  start,
  armed,
  busy,
  rejects,
  reading,
  rows,
  found,
  documents,
  lift,
}: {
  /** The board is empty: the sheet lies on its upload area. */
  start: boolean;
  armed: boolean;
  busy: boolean;
  rejects: number;
  reading: Reading | null;
  /** What the client owes today, as the board has it. */
  rows: ImportedLoan[];
  /** Every line of today's mix, guarantees too: what its tab counts. */
  found: number;
  /** How many documents the board holds. */
  documents: number;
  /** The pointer is on בחירת קבצים. */
  lift: boolean;
}) {
  const journey = useContext(JourneyContext);
  const phase = useJourney((m) => m.phase);
  const layer = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const reader = useRef<Reader | null>(null);
  /** Where the mouse was last: a file is let go of there. */
  const hand = useRef<{ x: number; y: number } | null>(null);
  const [ready, setReady] = useState(0);
  const [carried, setCarried] = useState(1);
  const way = useWay();
  const now = useRef({ start, rows, found, documents, rejects, reading, way });
  now.current = { start, rows, found, documents, rejects, reading, way };
  /** Taken at the drop: what was on the board before this document. */
  const before = useRef({ documents: 0, found: 0, ids: new Set<string>(), rejects: 0 });
  const landing = useRef(0);

  /* ------------------------------------------------------------ the stage */
  useEffect(() => {
    const el = layer.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let gone = false;
    reader.current = new Reader(el);
    const use = (s: Stage | null) => {
      stage.current?.dispose();
      stage.current = s;
      setReady((n) => n + 1);
    };
    const flat = async () => {
      const { StageFlat } = await import("./flat");
      if (!gone) use(new StageFlat(el));
    };
    (async () => {
      // no graphics card, or one that is not up to it: nothing is fetched for it
      const probe = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
      probe?.getExtension("WEBGL_lose_context")?.loseContext();
      if (!probe) return flat();
      const canvas = document.createElement("canvas");
      canvas.className = "cr-canvas";
      try {
        const { Stage3D } = await import("./scene");
        if (gone) return;
        el.append(canvas);
        const inks = inksOf(el);
        const made = new Stage3D(canvas, TRACKS.map((t) => inks[t]));
        canvas.addEventListener("webglcontextlost", () => {
          if (gone) return;
          canvas.remove();
          void flat();
        });
        use(made);
      } catch {
        canvas.remove();
        await flat();
      }
    })();
    const resize = () => (stage.current?.resize(), reader.current?.moved());
    const moved = () => (stage.current?.moved(), reader.current?.moved());
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", moved, { passive: true });
    return () => {
      gone = true;
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", moved);
      stage.current?.dispose();
      stage.current = null;
      reader.current?.clear();
      reader.current = null;
      el.replaceChildren();
    };
  }, []);

  /* ----------------------------------------------------------- the pointer */
  useEffect(() => {
    const c = { x: 0, y: 0, vx: 0, vy: 0 };
    let last = 0;
    const holds = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const go = (e: MouseEvent, held: boolean) => {
      const t = performance.now();
      const dt = Math.max(8, t - last) / 1000;
      const fresh = last && dt < 0.2;
      c.vx = fresh ? c.vx * 0.6 + ((e.clientX - c.x) / dt) * 0.4 : 0;
      c.vy = fresh ? c.vy * 0.6 + ((e.clientY - c.y) / dt) * 0.4 : 0;
      c.x = e.clientX;
      c.y = e.clientY;
      last = t;
      hand.current = { x: c.x, y: c.y };
      stage.current?.cursor({ ...c }, held);
    };
    const enter = (e: DragEvent) => {
      if (!holds(e)) return;
      const n = Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === "file").length;
      if (n) setCarried(n);
      go(e, true);
    };
    const over = (e: DragEvent) => holds(e) && go(e, true);
    const move = (e: PointerEvent) => {
      if (now.current.start) go(e, false);
      else hand.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener("dragenter", enter, true);
    window.addEventListener("dragover", over, true);
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      window.removeEventListener("dragenter", enter, true);
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("pointermove", move);
    };
  }, []);

  /* ------------------------------------------------------ where it belongs */
  const mode: Mode = phase ? "read" : armed ? "carry" : start ? "rest" : "gone";
  const docs = Math.min(DOCS, Math.max(1, phase ? (reading?.files ?? 1) : armed ? carried : 1));
  useLayoutEffect(() => stage.current?.update({ mode, docs, lift, into: mode === "read" ? reader.current?.mouth() : undefined }), [ready, mode, docs, lift]);
  useLayoutEffect(() => reader.current?.papers(reading?.papers ?? []), [reading]);
  // another drawing of the band: the upload area goes to its new height, and the paper on it goes along (ui/ToneKey.tsx)
  useEffect(() => {
    const t0 = performance.now();
    let id = 0;
    const go = () => {
      stage.current?.moved();
      if (performance.now() - t0 < 480) id = requestAnimationFrame(go);
    };
    go();
    return () => cancelAnimationFrame(id);
  }, [way]);

  /* ------------------------------------------------------------- the drop */
  const dropped = reading?.n ?? 0;
  useLayoutEffect(() => {
    if (!dropped || !reader.current) return;
    const s = now.current;
    before.current = { documents: s.documents, found: s.start ? 0 : s.found, ids: new Set(s.start ? [] : s.rows.map((r) => r.id)), rejects: s.rejects };
    if (!s.start && window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
    landing.current++;
    stage.current?.clear();
    // it opens from where the file was let go of, or from the key that chose it
    const key = document.querySelector(".cr-up .cr-key[data-main]")?.getBoundingClientRect();
    const at = hand.current ?? (key ? { x: key.left + key.width / 2, y: key.top + key.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    reader.current.open(at, s.start, s.reading?.files ?? 1);
    journey.go("air", s.start);
  }, [dropped, journey]);

  const stop = useCallback(
    (refused: boolean) => {
      ++landing.current;
      if (refused) reader.current?.refuse();
      else reader.current?.close();
      if (refused) stage.current?.refuse();
      journey.go(null);
    },
    [journey]
  );

  const land = useCallback(async () => {
    const mine = ++landing.current;
    const gone = () => landing.current !== mine;
    const on = reader.current;
    const was = before.current;
    const skip = () => on?.skip();
    window.addEventListener("pointerdown", skip, true);
    window.addEventListener("keydown", skip, true);
    const heard = () => {
      window.removeEventListener("pointerdown", skip, true);
      window.removeEventListener("keydown", skip, true);
    };
    // the band is measured where it will stand, once the board has drawn it
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (gone()) return heard();
    const places = placesOf();
    const papers = Array.from({ length: Math.min(DOCS, now.current.reading?.files ?? 1) }, (_, i) => now.current.reading?.papers[i] ?? null);
    const sheets = planFlight(now.current.rows, was.ids, papers)?.map((s) => ({ ...s, debts: s.debts.filter((d) => places.has(d.path)) }));
    if (!on || !sheets?.some((s) => s.debts.length) || !layer.current) {
      heard();
      return stop(false);
    }
    await on.land(sheets, inkOf(now.current.way), Math.max(1, now.current.found - was.found), {
      fly: () => {
        if (gone()) return;
        journey.go("fly");
      },
      land: () => !gone() && journey.go("land"),
    });
    heard();
    if (gone()) return;
    // the band itself is under them now, in the same colours
    journey.go(null);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await on.settle();
    if (!gone()) on.clear();
  }, [journey, stop]);

  // the board was reset in the middle of it: there is nothing to read for any more
  const had = useRef(documents);
  useEffect(() => {
    const less = documents < had.current;
    had.current = documents;
    if (!less || !phase) return;
    ++landing.current;
    reader.current?.clear();
    journey.go(null);
  }, [documents, phase, journey]);

  // the documents are on the board: once the last of the drop is in, take off
  useEffect(() => {
    if (phase !== "air" || busy || documents <= before.current.documents) return;
    // (Two reports in one drop, and the board asks about the second: both wait for the answer, and land together.)
    let t: ReturnType<typeof setTimeout>;
    const go = () => {
      if (document.querySelector(".cr-q")) t = setTimeout(go, 80);
      else land();
    };
    t = setTimeout(go, 60);
    return () => clearTimeout(t);
  }, [phase, busy, documents, land]);

  // nothing arrived: refused, already loaded, or the board has a question
  useEffect(() => {
    if (phase !== "air" || busy) return;
    if (rejects > before.current.rejects && documents <= before.current.documents) return stop(true);
    let t0 = performance.now();
    let asked = false;
    const id = setInterval(() => {
      if (now.current.documents > before.current.documents) return clearInterval(id);
      // it waits in the air for the answer: yes and it lands, no and it leaves
      if (document.querySelector(".cr-q")) {
        asked = true;
        t0 = performance.now();
      } else if ((asked && performance.now() - t0 > 200) || document.querySelector('.cr-told[data-tone="err"]') || performance.now() - t0 > 9500) stop(true);
    }, 80);
    return () => clearInterval(id);
  }, [phase, busy, rejects, documents, stop]);

  return <div ref={layer} className="cr-intake" data-phase={phase ?? undefined} aria-hidden />;
}
