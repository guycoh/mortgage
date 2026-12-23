// THE SAME JOURNEY WITHOUT A GRAPHICS CARD: sheets of HTML on springs, and the
// debts as coloured bars moved by the browser's own animations. It keeps the
// story of scene.ts (carried, read, taken apart, landed) and leaves out what
// only depth can show.

import type { Sheet } from "./flight";
import { BLANK, PH, PW, sample, type Paper } from "./paper";
import { boxOf, chipsOf, DECK, DOCS, greet, restScale, seat, sheetSize, swell, type Band, type Beats, type Cursor, type Situation, type Stage } from "./stage";

type Pose = { x: number; y: number; s: number; r: number; o: number };
type Body = Pose & { vx: number; vy: number; vs: number; vr: number };
const NS = "http://www.w3.org/2000/svg";
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function pageOf(p: Paper, tint: boolean) {
  const page = document.createElement("span");
  page.className = "cr-page";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${PW} ${PH}`);
  svg.setAttribute("preserveAspectRatio", "none");
  for (const [k, d] of [["words", p.words], ["figures", p.figures]] as const) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("class", `cr-page-${k}`);
    path.setAttribute("d", d);
    svg.append(path);
  }
  if (tint)
    for (let t = 1; t <= 5; t++) {
      const l = p.lines[t * 2];
      const r = document.createElementNS(NS, "rect");
      for (const [k, v] of Object.entries({ x: l.x, y: l.y - 11, width: l.w, height: 15, rx: 2 })) r.setAttribute(k, String(v));
      r.style.fill = `var(--t${t})`;
      svg.append(r);
    }
  page.append(svg);
  return page;
}

export class StageFlat implements Stage {
  private s: Situation = { mode: "gone", docs: 1, lift: false };
  private c: Cursor = { x: 0, y: 0, vx: 0, vy: 0 };
  private sheets: { el: HTMLDivElement; deck: HTMLSpanElement; b: Body }[] = [];
  private raf = 0;
  private last = 0;
  private readAt = 0;
  private turning: ReturnType<typeof setInterval> | undefined;
  private flying = false;

  constructor(private layer: HTMLElement) {
    for (let i = 0; i < DOCS; i++) {
      const el = document.createElement("div");
      const deck = document.createElement("span");
      el.className = "cr-paper";
      deck.className = "cr-deck";
      el.append(deck);
      layer.prepend(el);
      this.sheets.push({ el, deck, b: { ...this.aim(i), vx: 0, vy: 0, vs: 0, vr: 0 } });
      this.fill(i, [BLANK[i % BLANK.length]], i === 0);
    }
  }

  private fill(i: number, pages: Paper[], tint = false) {
    this.sheets[i].deck.replaceChildren(...[...pages].reverse().map((p) => pageOf(p, tint)));
  }

  private aim(i: number): Pose {
    const { mode, docs, lift } = this.s;
    const { h } = sheetSize();
    const o = i < docs ? 1 : 0;
    if (mode === "read") {
      const at = seat();
      const off = (i - (docs - 1) / 2) * Math.min(64, 180 / Math.max(1, docs - 1));
      return { x: at.x - off, y: at.y + i * 7, s: at.s, r: 0, o };
    }
    if (mode === "carry") {
      const tilt = Math.max(-13, Math.min(13, this.c.vx * 0.011));
      return { x: this.c.x - i * 13, y: this.c.y - h * 0.1 + i * 9, s: 0.6, r: tilt - i * 4.5, o };
    }
    const rest = mode === "rest" ? boxOf(".cr-rest") : null;
    if (!rest) return { x: this.c.x || window.innerWidth / 2, y: this.c.y || 200, s: 0.3, r: 0, o: 0 };
    const x = rest.left + rest.width / 2;
    const y = rest.top + rest.height / 2;
    const k = restScale(rest);
    if (i === 0) return { x: x + 10 * k, y: y - (lift ? 10 : 0), s: lift ? k * 1.03 : k, r: lift ? 1 : 3.5, o: 1 };
    return { x: x - 30 * k, y: y + 8 * k, s: k, r: lift ? -7 : -5, o: i === 1 ? 1 : 0 };
  }

  private write(i: number) {
    const { el, b } = this.sheets[i];
    el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0) translate(-50%, -50%) rotate(${b.r}deg) scale(${b.s})`;
    el.style.opacity = String(b.o);
    el.style.visibility = b.o < 0.01 ? "hidden" : "visible";
  }

  private place() {
    this.sheets.forEach((s, i) => {
      Object.assign(s.b, this.aim(i), { vx: 0, vy: 0, vs: 0, vr: 0 });
      this.write(i);
    });
  }

  update(s: Situation) {
    const was = this.s;
    this.s = s;
    if (was.mode === "gone") this.place();
    this.sheets.forEach(({ el }) => el.toggleAttribute("data-lifted", s.mode === "carry" || s.mode === "read"));
    if (s.mode !== "carry") swell(null);
    if (s.mode === "read" && was.mode !== "read") {
      this.readAt = performance.now();
      this.sheets.forEach((_, i) => this.fill(i, BLANK));
      clearInterval(this.turning);
      this.turning = setInterval(() => this.sheets.slice(0, s.docs).forEach((x) => this.turn(x.deck)), 180);
    }
    this.run();
  }

  /** The page on top goes over the spine, and back under the others. */
  private turn(deck: HTMLElement) {
    const top = Array.from(deck.children).reverse().find((p) => !(p as HTMLElement).dataset.turning) as HTMLElement | undefined;
    if (!top || deck.childElementCount < 2) return;
    top.dataset.turning = "1";
    const a = top.animate(
      [{ transform: "rotateY(0deg)" }, { transform: "rotateY(96deg)", opacity: 1, offset: 0.92 }, { transform: "rotateY(104deg)", opacity: 0 }],
      { duration: 340, easing: "cubic-bezier(0.45, 0, 0.7, 0.7)" }
    );
    a.onfinish = a.oncancel = () => {
      delete top.dataset.turning;
      if (top.parentElement === deck) deck.prepend(top);
    };
  }

  cursor(c: Cursor, held: boolean) {
    this.c = c;
    if (held) this.run();
  }

  papers(p: (Paper[] | null)[]) {
    if (this.s.mode !== "read" || this.flying) return;
    p.slice(0, DOCS).forEach((own, i) => own?.length && this.fill(i, sample(own, DECK)));
  }

  private run() {
    if (this.raf) return;
    this.last = performance.now();
    const tick = () => {
      const t = performance.now();
      const dt = Math.min(0.034, Math.max(0.001, (t - this.last) / 1000));
      this.last = t;
      const carried = this.s.mode === "carry";
      const [k, c] = carried ? [430, 36] : [210, 24];
      let moving = carried;
      this.sheets.forEach(({ b }, i) => {
        const g = this.aim(i);
        const kk = k * (1 - i * 0.13);
        for (let n = 0; n < 2; n++) {
          const h = dt / 2;
          b.vx += (kk * (g.x - b.x) - c * b.vx) * h;
          b.vy += (kk * (g.y - b.y) - c * b.vy) * h;
          b.vs += (kk * (g.s - b.s) - c * b.vs) * h;
          b.vr += (kk * (g.r - b.r) - c * b.vr) * h;
          b.x += b.vx * h;
          b.y += b.vy * h;
          b.s += b.vs * h;
          b.r += b.vr * h;
        }
        b.o += (g.o - b.o) * Math.min(1, dt * 14);
        if (Math.abs(g.x - b.x) + Math.abs(g.y - b.y) + Math.abs(g.r - b.r) + Math.abs(g.o - b.o) * 30 + (Math.abs(b.vx) + Math.abs(b.vy)) * 0.05 > 0.7) moving = true;
        this.write(i);
      });
      if (carried) {
        this.c = { ...this.c, vx: this.c.vx * Math.exp(-dt * 9) };
        swell(this.c);
      }
      this.raf = moving ? requestAnimationFrame(tick) : 0;
    };
    this.raf = requestAnimationFrame(tick);
  }

  async land(sheets: Sheet[], band: Band, inks: Record<number, string>, beats: Beats) {
    const seen = performance.now() - this.readAt;
    if (seen < 620) await wait(620 - seen);
    clearInterval(this.turning);
    this.flying = true;
    const { w, h } = sheetSize();
    const n = sheets.reduce((s, x) => s + x.debts.length, 0);
    const READ = 230;
    const FLY = 780;
    const off = READ + Math.min(200, n * 18) + 150;
    const moves: Animation[] = [];
    let k = 0;
    sheets.forEach((sheet, i) => {
      const p = this.aim(i);
      const page = pageOf(sheet.page, false);
      page.dataset.turning = "1";
      this.sheets[i].deck.append(page);
      sheet.debts.forEach((f) => {
        const sw = w * p.s;
        const sh = h * p.s;
        const lx = p.x - sw / 2 + (f.line.x / PW) * sw - 3;
        const lw = (f.line.w / PW) * sw + 6;
        const lh = Math.max(6, (13 / PH) * sh);
        const ly = p.y - sh / 2 + ((f.line.y - 9) / PH) * sh + lh / 2 - band.height / 2;
        const dw = Math.max(1.5, (f.b - f.a) * band.width);
        const dx = band.left + band.width - f.a * band.width - dw;
        const say = (f.line.y / PH) * Math.min(200, n * 18);
        const go = off + (k++ / Math.max(1, n - 1)) * Math.min(300, n * 26);
        const time = { duration: go + FLY - say, delay: say, fill: "both" as const };
        const at = (ms: number) => (ms - say) / time.duration;
        const [outer, inner, body] = [0, 1, 2].map(() => document.createElement("i"));
        outer.className = "cr-flyer";
        outer.style.width = `${dw}px`;
        inner.style.height = `${band.height}px`;
        body.style.background = inks[f.path];
        inner.append(body);
        outer.append(inner);
        this.layer.append(outer);
        // across and down run on their own curves, which is what bends the path
        moves.push(
          outer.animate(
            [
              { transform: `translateX(${lx + lw}px) scaleX(0)`, easing: "cubic-bezier(0.2, 0, 0, 1)" },
              { transform: `translateX(${lx}px) scaleX(${lw / dw})`, offset: READ / time.duration, easing: "linear" },
              { transform: `translateX(${lx}px) scaleX(${lw / dw})`, offset: at(go), easing: "cubic-bezier(0.62, 0, 0.12, 1)" },
              { transform: `translateX(${dx}px) scaleX(1)` },
            ],
            time
          ),
          inner.animate([{ transform: `translateY(${ly}px)` }, { transform: `translateY(${ly}px)`, offset: at(go), easing: "cubic-bezier(0.4, 0, 0.08, 1)" }, { transform: `translateY(${band.top}px)` }], time),
          body.animate([{ transform: `scaleY(${lh / band.height})` }, { transform: `scaleY(${lh / band.height})`, offset: at(go + FLY * 0.42), easing: "cubic-bezier(0.3, 0, 0.1, 1)" }, { transform: "scaleY(1)" }], time)
        );
      });
    });
    const all = Promise.allSettled(moves.map((m) => m.finished));
    await Promise.race([wait(off), moves[0].finished.catch(() => {})]);
    if (!this.flying) return;
    beats.fly();
    await new Promise((r) => requestAnimationFrame(r));
    const chips = chipsOf(this.s.docs);
    this.sheets.slice(0, this.s.docs).forEach(({ el }, i) => {
      const chip = chips[Math.min(i, chips.length - 1)];
      if (!chip) return;
      const c = chip.getBoundingClientRect();
      const p = this.aim(i);
      const at = (x: number, y: number, s: number, r: number) => `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) rotate(${r}deg) scale(${s})`;
      el.animate(
        [
          { transform: at(p.x, p.y, p.s, 0), opacity: 1, easing: "cubic-bezier(0.5, 0, 0.15, 1)" },
          { opacity: 1, offset: 0.82 },
          { transform: at(c.left + c.width / 2, c.top + c.height / 2, (c.height * 0.9) / h, -8), opacity: 0 },
        ],
        { duration: 640, delay: 190 + i * 60, fill: "both" }
      );
      greet(chip, 760 + i * 60);
    });
    await Promise.race([wait(430), all]);
    if (!this.flying) return;
    beats.land();
    await all;
  }

  async settle() {
    const bars = Array.from(this.layer.querySelectorAll<HTMLElement>(".cr-flyer"));
    await Promise.allSettled(bars.map((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, fill: "forwards" }).finished));
  }

  skip() {
    this.layer.getAnimations({ subtree: true }).forEach((a) => a.finish());
  }

  refuse() {
    this.sheets.slice(0, this.s.docs).forEach(({ el }) =>
      el.animate([{ translate: "0" }, { translate: "-11px" }, { translate: "10px" }, { translate: "-6px" }, { translate: "0" }], { duration: 360, easing: "ease-out" })
    );
  }

  clear() {
    this.flying = false;
    clearInterval(this.turning);
    this.layer.querySelectorAll(".cr-flyer").forEach((x) => x.remove());
    this.sheets.forEach(({ el }, i) => {
      el.getAnimations().forEach((a) => a.cancel());
      this.fill(i, [BLANK[i % BLANK.length]], i === 0);
    });
  }

  moved() {
    this.resize();
  }

  resize() {
    if (this.s.mode === "rest") this.place();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    clearInterval(this.turning);
    this.layer.replaceChildren();
  }
}
