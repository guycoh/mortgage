// THE READER: the credis mark, with the client's own document running through it.
//
// THE MARK IS THE LENS. Behind it the pages go by as faint lines on the deep
// ground; where they pass under the mark they are read, dark on its colours. Its
// four parts come together as the file is let go of, and breathe with the pages.
//
// WHAT IS FOUND IS SHOWN WHERE IT IS PRINTED: the document stops at the page of
// the debts, their lines light up in their tracks' colours, and the headline says
// how many there are. Then the deep ground runs up into the mix band with them,
// and the mark goes to its place in תמהיל אופטימלי, which it has just made ready.
//
// Everything moves by transform and opacity on the browser's own animations, so
// drawing a board of thirty rows under it does not stop it. The colours are the
// page's colour set (tones.css). reader.css is how it looks.

import { BOX, PARTS } from "@/app/aa115test/brand/Credis";
import type { Sheet } from "./flight";
import { BLANK, PH, PW, sample, type Paper } from "./paper";
import { boxOf, chipsOf, greet, placesOf, type Beats } from "./stage";
import "./reader.css";

const NS = "http://www.w3.org/2000/svg";
/** Pages that go round while it reads. */
const PAGES = 5;
const GAP = 26;
/** Pixels a second. */
const SPEED = 640;
/** It is seen at work for at least this long. */
const LEAST = 900;

const OUT = "cubic-bezier(0.2, 0.75, 0.25, 1)";
const GO = "cubic-bezier(0.5, 0, 0.15, 1)";
/** Where each part of the mark comes in from, in its own direction. */
const FROM: Record<string, [number, number]> = { main: [-1, -1], light: [1, -1], second: [1, 1], foot: [-1, 1] };

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
function make(cls: string, parent?: HTMLElement) {
  const el = document.createElement("div");
  el.className = cls;
  parent?.append(el);
  return el;
}
function printed(p: Paper, y0 = 0, tall = PH) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 ${y0} ${PW} ${tall}`);
  svg.setAttribute("preserveAspectRatio", "none");
  for (const [k, d] of [["words", p.words], ["figures", p.figures]] as const) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("class", `rd-${k}`);
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
const MASK = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="${NS}" viewBox="0 0 ${BOX.w} ${BOX.h}">${PARTS.map((p) => `<path d="${p.under}"/>`).join("")}</svg>`)}")`;
const said = (n: number) => (n === 1 ? "נמצאה התחייבות אחת" : `נמצאו ${n} התחייבויות`);

type Shape = { left: number; top: number; w: number; h: number; round: number; mark: number; cx: number };

export class Reader {
  private box: HTMLDivElement | null = null;
  private art!: HTMLDivElement;
  private mark!: HTMLDivElement;
  private words!: HTMLDivElement;
  private runs: HTMLDivElement[] = [];
  private reels: Animation[] = [];
  private breath: Animation[] = [];
  private shape: Shape = { left: 0, top: 0, w: 0, h: 0, round: 0, mark: 0, cx: 0 };
  private first = true;
  private since = 0;
  private own = false;
  private hurry = false;
  /** What is in the air, on a layer that goes with the page when it is scrolled. */
  private sky: HTMLDivElement | null = null;
  private from = 0;

  constructor(private layer: HTMLElement) {}

  /** The place it reads in: the upload area, or a plate of its own over a working board. */
  private measure(): Shape {
    const zone = this.first ? boxOf(".cr-up-zone") : null;
    let s: { left: number; top: number; w: number; h: number; round: number };
    if (zone) {
      // (On a short window the area runs under its edge: what is read stays in sight.)
      s = { left: zone.left, top: zone.top, w: zone.width, h: Math.max(200, Math.min(zone.height, window.innerHeight - zone.top - 14)), round: 20 };
    } else {
      const band = boxOf(".cr-stage [data-band]") ?? boxOf(".cr-figs");
      const w = Math.min(940, window.innerWidth - 80);
      const top = clamp((band?.bottom ?? 340) + 24, 80, window.innerHeight - 260);
      s = { left: (document.documentElement.clientWidth - w) / 2, top, w, h: Math.min(360, window.innerHeight - top - 24), round: 28 };
    }
    return { ...s, mark: clamp(s.h * 0.62, 118, 224), cx: s.w * (zone ? 0.29 : 0.27) };
  }

  /** Where a sheet is given to it. */
  mouth() {
    const { left, top, h, cx } = this.shape;
    return { x: left + cx, y: top + h / 2, s: 0.34 };
  }

  open(from: { x: number; y: number }, first: boolean, files: number) {
    this.clear();
    this.first = first;
    this.since = performance.now();
    const s = (this.shape = this.measure());
    const box = (this.box = make("rd", this.layer));
    if (!first) box.dataset.plate = "";
    this.seat();
    const x = clamp(from.x - s.left, 0, s.w);
    const y = clamp(from.y - s.top, 0, s.h);
    const far = Math.hypot(Math.max(x, s.w - x), Math.max(y, s.h - y));
    box.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${far}px at ${x}px ${y}px)` }], { duration: 520, easing: GO });

    const wide = (s.mark * BOX.w) / BOX.h;
    this.art = make("rd-art", box);
    this.art.style.left = `${s.cx}px`;
    const under = make("rd-run", this.art);
    this.mark = make("rd-mark", this.art);
    Object.assign(this.mark.style, { width: `${wide}px`, height: `${s.mark}px` });
    const over = make("rd-run", this.art);
    over.dataset.read = "";
    for (const k of ["mask", "webkitMask"] as const) over.style[k] = `${MASK} center / ${wide}px ${s.mark}px no-repeat`;
    this.runs = [under, over];
    this.fill(BLANK);

    PARTS.forEach((p, i) => {
      const svg = document.createElementNS(NS, "svg");
      svg.setAttribute("viewBox", `0 0 ${BOX.w} ${BOX.h}`);
      svg.dataset.part = p.id;
      const path = document.createElementNS(NS, "path");
      path.setAttribute("d", p.under);
      path.setAttribute("fill", p.lit);
      svg.append(path);
      this.mark.append(svg);
      const [dx, dy] = FROM[p.id];
      svg.animate([{ transform: `translate(${dx * 74}px, ${dy * 74}px) scale(0.5)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }], { duration: 560, delay: 150 + i * 70, easing: "cubic-bezier(0.2, 1.15, 0.35, 1)", fill: "backwards" });
      // one breath to a page
      this.breath.push(svg.animate([{ transform: "none" }, { transform: `translate(${dx * 5}px, ${dy * 5}px)` }, { transform: "none" }], { duration: 1180, delay: 860, iterations: Infinity, easing: "ease-in-out" }));
    });
    // the order they are laid in: the back's upper quarter over the rest
    this.mark.append(this.mark.children[0]);

    this.words = make("rd-tell", box);
    this.say(files > 1 ? `קוראים ${files} מסמכים` : "קוראים את המסמך", 180);
  }

  private seat() {
    const { left, top, w, h, round } = this.shape;
    if (this.box) Object.assign(this.box.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${round}px` });
  }

  private say(text: string, delay = 0) {
    const was = this.words.lastElementChild;
    was?.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-16px)" }], { duration: 160, easing: "ease-in", fill: "forwards" });
    const el = make("rd-say", this.words);
    el.textContent = text;
    el.animate([{ opacity: 0, transform: "translateY(20px)" }, { opacity: 1, transform: "none" }], { duration: 420, delay: delay || 110, easing: OUT, fill: "backwards" });
  }

  /** The pages that go by, under the mark and through it, as one. */
  private fill(pages: Paper[]) {
    const w = this.shape.mark * 2.2;
    const h = (w * PH) / PW;
    const long = pages.length * (h + GAP);
    // (Enough of them to be there past the last one.)
    const twice = [...pages, ...pages.slice(0, Math.min(pages.length, Math.ceil((this.shape.h * 1.5) / (h + GAP)) + 1))];
    const at = this.reels[0]?.currentTime ?? 0;
    const old = this.runs.map((r) => r.firstElementChild);
    this.reels.forEach((a) => (a.id = "old"));
    this.reels = this.runs.map((run, i) => {
      const tilt = make("rd-tilt", run);
      const reel = make("rd-reel", tilt);
      reel.style.width = `${w}px`;
      twice.forEach((p) => {
        const page = make("rd-page", reel);
        page.style.height = `${h}px`;
        page.append(printed(p));
      });
      const a = reel.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-long}px)` }], { duration: (long / SPEED) * 1000, iterations: Infinity });
      a.currentTime = at;
      if (old[i]) {
        tilt.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
        const o = old[i]!;
        o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }).onfinish = () => o.remove();
      }
      return a;
    });
  }

  /** What has been read so far, one entry per file: from here on the pages are the client's own. */
  papers(p: (Paper[] | null)[]) {
    if (!this.box || this.own) return;
    const all = p.flatMap((x) => x ?? []);
    if (!all.length) return;
    this.own = true;
    this.fill(sample(all, PAGES));
  }

  async land(all: Sheet[], ink: (path: number) => string, count: number, beats: Beats) {
    // (One file of the drop may have brought nothing of its own.)
    const sheets = all.filter((x) => x.debts.length);
    const seen = performance.now() - this.since;
    if (seen < LEAST && !this.hurry) await wait(LEAST - seen);
    const { box, shape: s } = this;
    if (!box) return;
    this.own = true;

    /* the document stops at the page of the debts */
    this.runs.forEach((r) => r.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-out", fill: "forwards" }));
    this.breath.forEach((a) => a.cancel());
    this.mark.animate([{ opacity: 1, transform: "none" }, { opacity: 0.16, transform: "scale(1.18)" }], { duration: 420, easing: OUT, fill: "forwards" });
    this.say(said(count));

    const n = sheets.reduce((t, x) => t + x.debts.length, 0);
    const LIT = 330;
    const DOWN = Math.min(280, n * 24);
    const FLY = 800;
    const SPREAD = Math.min(300, n * 26);
    const off = LIT + DOWN + 430;
    const moves: Animation[] = [];
    const room = Math.min(s.w * 0.52, s.cx * 2 - 40) / sheets.length;
    // (Taken together: the page may have been on its way up until now, and what is in the air goes with it from here.)
    const sky = this.air();
    const places = placesOf();
    let k = 0;
    sheets.forEach((sheet, i) => {
      // the part of the page the debts are on, as large as the place allows
      const ys = sheet.debts.map((d) => d.line.y);
      let y0 = Math.max(0, Math.min(...ys) - 34);
      let tall = Math.min(PH - y0, Math.max(...ys) + 22 - y0);
      const least = ((s.h - 44) / (room - 20)) * PW * 0.9;
      if (tall < least) {
        y0 = Math.max(0, y0 - (least - tall) / 2);
        tall = Math.min(PH - y0, least);
      }
      const sc = Math.min((room - 20) / PW, (s.h - 44) / tall);
      const page = make("rd-found", box);
      const left = s.cx - (i - (sheets.length - 1) / 2) * room - (PW * sc) / 2;
      const top = (s.h - tall * sc) / 2;
      Object.assign(page.style, { left: `${left}px`, top: `${top}px`, width: `${PW * sc}px`, height: `${tall * sc}px` });
      page.append(printed(sheet.page, y0, tall));
      page.animate([{ opacity: 0, transform: `translateY(${s.h * 0.45}px)` }, { opacity: 1, transform: "none" }], { duration: 460, delay: 40, easing: OUT, fill: "backwards" });

      sheet.debts.forEach((f) => {
        const band = places.get(f.path);
        if (!band) return;
        // (A place too small to be shared, the C's own key: each debt covers it whole.)
        const [a, b] = band.width < 24 ? [0, 1] : [f.a, f.b];
        const lx = s.left + left + f.line.x * sc - 4;
        const lw = f.line.w * sc + 8;
        const lh = clamp(13 * sc, 5, 14);
        const ly = s.top + top + (f.line.y - 3 - y0) * sc - band.height / 2;
        const dw = Math.max(1.5, (b - a) * band.width);
        // (Drawn at its larger size and made smaller: a sliver of two pixels, stretched to a line, came out wider than its page.)
        const own = Math.ceil(Math.max(lw, dw));
        const dx = Math.max(band.left, band.left + band.width - a * band.width - dw);
        const lit = LIT + ((f.line.y - y0) / tall) * DOWN;
        const go = off + (k++ / Math.max(1, n - 1)) * SPREAD;
        const time = { duration: go + FLY - lit, delay: lit, fill: "both" as const };
        const at = (ms: number) => clamp((ms - lit) / time.duration, 0, 1);
        const outer = make("rd-debt", sky);
        const inner = make("", outer);
        const body = make("", inner);
        outer.style.width = `${own}px`;
        inner.style.height = `${band.height}px`;
        body.style.background = ink(f.path);
        // it is lit on the page, and has its track's own colour by the time it lands
        const light = make("rd-lit", body);
        // across and down run on their own curves, which is what bends the path
        moves.push(
          outer.animate(
            [
              { transform: `translateX(${lx + lw}px) scaleX(0)`, easing: "cubic-bezier(0.2, 0, 0, 1)" },
              { transform: `translateX(${lx}px) scaleX(${lw / own})`, offset: at(lit + 260), easing: "linear" },
              { transform: `translateX(${lx}px) scaleX(${lw / own})`, offset: at(go), easing: "cubic-bezier(0.62, 0, 0.12, 1)" },
              { transform: `translateX(${dx}px) scaleX(${dw / own})` },
            ],
            time
          ),
          inner.animate([{ transform: `translateY(${ly}px)` }, { transform: `translateY(${ly}px)`, offset: at(go), easing: "cubic-bezier(0.4, 0, 0.08, 1)" }, { transform: `translateY(${band.top}px)` }], time),
          body.animate([{ transform: `scaleY(${lh / band.height})` }, { transform: `scaleY(${lh / band.height})`, offset: at(go + FLY * 0.4), easing: "cubic-bezier(0.3, 0, 0.1, 1)" }, { transform: "scaleY(1)" }], time),
          light.animate([{ opacity: 1 }, { opacity: 1, offset: at(go) }, { opacity: 0, offset: at(go + FLY * 0.7) }, { opacity: 0 }], time)
        );
      });
    });
    const down = Promise.allSettled(moves.map((m) => m.finished));
    if (this.hurry) this.skip();
    const hold = (ms: number) => (this.hurry ? Promise.resolve() : Promise.race([wait(ms), down]));
    await hold(off);
    if (this.box !== box) return;
    beats.fly();
    await new Promise((r) => requestAnimationFrame(r));

    /* the ground runs up into the band, and the mark goes to its key */
    this.home();
    this.rollUp(box);
    chipsOf(4).forEach((c, i) => greet(c, 420 + i * 60));
    await hold(430);
    if (this.box !== box) return;
    beats.land();
    await down;
  }

  private rollUp(box: HTMLElement) {
    const { round } = this.shape;
    this.words.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(-26px)" }], { duration: 260, easing: "ease-in", fill: "forwards" });
    return box.animate([{ clipPath: `inset(0 0 0 0 round ${round}px)` }, { clipPath: `inset(0 0 100% 0 round ${round}px)` }], { duration: 560, easing: "cubic-bezier(0.55, 0, 0.2, 1)", fill: "forwards" });
  }

  /** Read, and nothing in it is new to the board: it goes the way it always goes, with nothing to carry. */
  async close() {
    const { box } = this;
    if (!box) return this.clear();
    const seen = performance.now() - this.since;
    if (seen < LEAST && !this.hurry) await wait(LEAST - seen);
    if (this.box !== box) return;
    this.breath.forEach((a) => a.cancel());
    this.home(1, 1);
    await this.rollUp(box).finished.catch(() => {});
    if (this.box === box) box.remove(), (this.box = null);
  }

  private air() {
    this.sky?.remove();
    this.from = window.scrollY;
    return (this.sky = make("rd-sky", this.layer));
  }

  /** The mark, small, to where it stands in the key. */
  private home(size = 1.18, seen = 0.16) {
    const to = boxOf(".cr-optimize > svg");
    const from = this.mark.getBoundingClientRect();
    if (!to?.width || !from.width || this.hurry) return;
    const own = this.shape.mark;
    this.mark.getAnimations().forEach((a) => a.cancel());
    Object.assign(this.mark.style, { left: "0", top: "0", translate: "none" });
    this.mark.classList.add("rd-home");
    (this.sky ?? this.air()).append(this.mark);
    const up = window.scrollY - this.from;
    const w = (own * BOX.w) / BOX.h;
    const mid = (r: DOMRect) => [r.left + r.width / 2 - w / 2, r.top + r.height / 2 - own / 2 + up] as const;
    const [x0, y0] = mid(from);
    const [x1, y1] = mid(to);
    const end = to.height / own;
    const a = this.mark.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(${size})`, opacity: seen, easing: GO },
        { opacity: 1, offset: 0.24 },
        { opacity: 1, offset: 0.94 },
        { transform: `translate(${x1}px, ${y1}px) scale(${end})`, opacity: 0 },
      ],
      { duration: 860, fill: "both" }
    );
    // the parts open on the way, and close as they arrive
    Array.from(this.mark.children).forEach((x) => {
      const [dx, dy] = FROM[(x as HTMLElement).dataset.part!];
      x.animate([{ transform: "none" }, { transform: `translate(${dx * 15}px, ${dy * 15}px)`, offset: 0.4, easing: "ease-in" }, { transform: "none" }], { duration: 860, easing: "ease-out" });
    });
    const gone = this.mark;
    a.onfinish = () => gone.remove();
    greet(document.querySelector<HTMLElement>(".cr-optimize") ?? undefined, 780);
  }

  /** The band itself is under the debts now: let go of them. */
  async settle() {
    const bars = Array.from(this.layer.querySelectorAll<HTMLElement>(".rd-debt"));
    await Promise.allSettled(bars.map((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: "forwards" }).finished));
  }

  /** Any key or click: straight to the end of it. */
  skip() {
    this.hurry = true;
    this.layer.querySelectorAll(".rd, .rd-debt, .rd-home").forEach((el) => el.getAnimations({ subtree: true }).forEach((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.finish()));
  }

  /** Nothing in it could be read: the mark comes apart, and the place is given back. */
  refuse() {
    const { box } = this;
    if (!box) return;
    this.box = null;
    this.breath.forEach((a) => a.cancel());
    Array.from(this.mark.children).forEach((x) => {
      const [dx, dy] = FROM[(x as HTMLElement).dataset.part!];
      x.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx * 46}px, ${dy * 30 + 26}px) rotate(${dx * 24}deg)`, opacity: 0 }], { duration: 300, easing: "ease-in", fill: "forwards" });
    });
    box.animate([{ translate: "0" }, { translate: "-10px" }, { translate: "8px" }, { translate: "-4px" }, { translate: "0" }], { duration: 300, easing: "ease-out" });
    box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: 200, easing: "ease-in", fill: "forwards" }).onfinish = () => box.remove();
  }

  moved() {
    if (this.sky) this.sky.style.transform = `translateY(${this.from - window.scrollY}px)`;
    if (!this.box) return;
    const now = this.measure();
    // (What is in it was drawn for the size it opened at: only its place changes.)
    this.shape = { ...this.shape, left: now.left, top: now.top };
    this.seat();
  }

  /** Back to nothing, whatever was going on. */
  clear() {
    this.layer.querySelectorAll(".rd, .rd-sky").forEach((x) => x.remove());
    this.box = null;
    this.sky = null;
    this.runs = [];
    this.reels = [];
    this.breath = [];
    this.own = false;
    this.hurry = false;
  }
}
