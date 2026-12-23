"use client";

// THE DOCUMENT, FROM THE CURSOR TO THE TABLE.
//
// One sheet of paper does the whole journey. It lies on the upload area; when a
// file is dragged over the window it goes to the file and is carried by it;
// dropped, it goes back to its place and is read, page by page, in the client's
// own layout; then the page is taken apart, a strip for every debt, and each
// strip lands as that debt's share of the mix band. What is left of the paper
// becomes the document's button beside the client's name.
//
// This file decides when; stage.ts says what a stage must be able to do, and
// scene.ts (three.js) or flat.ts (no graphics card) draws it. Nothing here can
// hold the advisor up: the board is live from the moment the debts take off, any
// key or click ends it, and without a stage the documents simply load.

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RawPage } from "@/lib/credit-parser/types";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { planFlight } from "./flight";
import { JourneyContext, useJourney } from "./journey";
import { paperOf, type Paper } from "./paper";
import { boxOf, DOCS, type Mode, type Stage } from "./stage";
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
/** The tracks as the band paints them. Read once, as the page opens: asked for
 *  at the flight it makes the browser measure the whole new board. */
const inksOf = (root: HTMLElement): Record<number, string> => {
  const els = TRACKS.map((path) => {
    const el = document.createElement("i");
    el.style.color = `oklch(from var(--t${path}) calc(l - 0.035) c h)`;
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
  /** How many documents the board holds. */
  documents: number;
  /** The pointer is on בחירת קבצים. */
  lift: boolean;
}) {
  const journey = useContext(JourneyContext);
  const phase = useJourney((m) => m.phase);
  const layer = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const [ready, setReady] = useState(0);
  const [carried, setCarried] = useState(1);
  const now = useRef({ start, rows, documents, rejects, reading });
  now.current = { start, rows, documents, rejects, reading };
  /** Taken at the drop: what was on the board before this document. */
  const before = useRef({ documents: 0, ids: new Set<string>(), rejects: 0 });
  const landing = useRef(0);
  const inks = useRef<Record<number, string>>({});

  /* ------------------------------------------------------------ the stage */
  useEffect(() => {
    const el = layer.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let gone = false;
    inks.current = inksOf(el);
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
        const made = new Stage3D(canvas, TRACKS.map((t) => inks.current[t]));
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
    const resize = () => stage.current?.resize();
    const moved = () => stage.current?.moved();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", moved, { passive: true });
    return () => {
      gone = true;
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", moved);
      stage.current?.dispose();
      stage.current = null;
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
      stage.current?.cursor({ ...c }, held);
    };
    const enter = (e: DragEvent) => {
      if (!holds(e)) return;
      const n = Array.from(e.dataTransfer?.items ?? []).filter((i) => i.kind === "file").length;
      if (n) setCarried(n);
      go(e, true);
    };
    const over = (e: DragEvent) => holds(e) && go(e, true);
    const move = (e: PointerEvent) => now.current.start && go(e, false);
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
  useLayoutEffect(() => stage.current?.update({ mode, docs, lift }), [ready, mode, docs, lift]);
  useLayoutEffect(() => stage.current?.papers(reading?.papers ?? []), [ready, reading]);

  /* ------------------------------------------------------------- the drop */
  const dropped = reading?.n ?? 0;
  useLayoutEffect(() => {
    if (!dropped || !stage.current) return;
    const s = now.current;
    before.current = { documents: s.documents, ids: new Set(s.start ? [] : s.rows.map((r) => r.id)), rejects: s.rejects };
    if (!s.start && window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
    landing.current++;
    stage.current.clear();
    journey.go("air", s.start);
  }, [dropped, journey]);

  const stop = useCallback(
    (refused: boolean) => {
      const mine = ++landing.current;
      const away = refused && !now.current.start;
      if (!away) stage.current?.clear();
      if (refused) stage.current?.refuse();
      journey.go(null);
      // over a working board it leaves as the page it was, and is put away after
      if (away) setTimeout(() => landing.current === mine && stage.current?.clear(), 600);
    },
    [journey]
  );

  const land = useCallback(async () => {
    const mine = ++landing.current;
    const gone = () => landing.current !== mine;
    const on = stage.current;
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
    const bar = document.querySelector<HTMLElement>('.cr-stage .cr-flow .cr-bar[data-size="now"]');
    const b = bar?.getBoundingClientRect();
    const papers = Array.from({ length: Math.min(DOCS, now.current.reading?.files ?? 1) }, (_, i) => now.current.reading?.papers[i] ?? null);
    const sheets = b && planFlight(now.current.rows, was.ids, papers);
    if (!on || !bar || !b || !sheets || !layer.current) {
      heard();
      return stop(false);
    }
    const band = { left: b.left, top: b.top, width: b.width, height: b.height, round: 0 };
    const end = bar.querySelector(".cr-seg-in");
    if (end) band.round = parseFloat(getComputedStyle(end).borderStartStartRadius) || 0;

    await on.land(sheets, band, inks.current, {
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

  // the documents are on the board: once the last of the drop is in, take off
  useEffect(() => {
    if (phase !== "air" || busy || documents <= before.current.documents) return;
    const t = setTimeout(land, 60);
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
