// THE SHEET IN THE HAND WITHOUT A GRAPHICS CARD: sheets of HTML on springs. It
// keeps the story of scene.ts (it lies there, it is carried, it goes into the
// reader) and leaves out what only depth can show.

import { BLANK, PH, PW, type Paper } from "./paper";
import { boxOf, DOCS, restScale, sheetSize, swell, type Cursor, type Situation, type Stage } from "./stage";

type Pose = { x: number; y: number; s: number; r: number; o: number };
type Body = Pose & { vx: number; vy: number; vs: number; vr: number };
const NS = "http://www.w3.org/2000/svg";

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
    if (mode === "read" && this.s.into) {
      const { x, y, s } = this.s.into;
      const n = this.sheets[i]?.b;
      return { x, y, s, r: 0, o: n && Math.hypot(n.x - x, n.y - y) < 90 ? 0 : o };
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
    if (was.mode === "gone") {
      this.place();
      // chosen by a key: no sheet was in the hand, so none is seen going in
      if (s.mode === "read") this.sheets.forEach((x, i) => ((x.b.o = 0), this.write(i)));
    }
    this.sheets.forEach(({ el }) => el.toggleAttribute("data-lifted", s.mode === "carry" || s.mode === "read"));
    if (s.mode !== "carry") swell(null);
    this.run();
  }

  cursor(c: Cursor, held: boolean) {
    this.c = c;
    if (held) this.run();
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

  refuse() {
    this.sheets.slice(0, this.s.docs).forEach(({ el }) =>
      el.animate([{ translate: "0" }, { translate: "-11px" }, { translate: "10px" }, { translate: "-6px" }, { translate: "0" }], { duration: 360, easing: "ease-out" })
    );
  }

  clear() {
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
    this.sheets.forEach(({ el }) => el.remove());
  }
}
