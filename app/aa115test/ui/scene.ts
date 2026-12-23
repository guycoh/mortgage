// THE DOCUMENT'S JOURNEY, IN THREE DIMENSIONS.
//
// One transparent canvas over the page, measured in the page's own pixels, with
// the site as the floor the paper lies on and throws its shadow on. The sheet is
// carried on springs and bends with the hand; dropped, it opens like the book it
// is and is read page by page; the page with the debts is cut into strips, one
// for each, and every strip turns over in the air, its back in the colour of its
// track, and lands as that debt's share of the band.
//
// Everything after the cut is a function of one number, the time since the
// debts were found (uT), so it can be ended at once by jumping to the last one.
// Nothing is drawn while nothing moves.

import {
  CanvasTexture,
  CustomBlending,
  DoubleSide,
  Euler,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
  MaxEquation,
  Mesh,
  NoColorSpace,
  OneFactor,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  type IUniform,
} from "three";
import type { Sheet } from "./flight";
import { BLANK, PH, PW, sample, type Paper } from "./paper";
import { BLUR_FRAG, CAST_FRAG, FULL_VERT, SHEET_FRAG, SHEET_VERT, STRIP_FRAG, STRIP_VERT } from "./shaders";
import { chipsOf, DECK, DOCS, greet, restScale, seat, sheetSize, swell, boxOf, type Band, type Beats, type Cursor, type Situation, type Stage } from "./stage";

/** How far the reader sits from the page, in pixels. */
const EYE = 1500;
/** Pages in a book that never runs out: the read ones come back under it. */
const LEAVES = 9;
const TURN = 640;
const EVERY = 210;

/* The beats after the debts are found, in milliseconds. */
const QUICK = 470;
const MARK = 400;
const CUT = 800;
const FLY = 960;
const SPREAD = 320;
const TOUCH = CUT + FLY * 0.66;
const DOCK = CUT + 140;
const DOCKED = 700;

type U = Record<string, IUniform>;
type Leaf = { u: U; mesh: Mesh; cast: Mesh; paper: Paper | null; tint: boolean; from: number; ms: number };
type Pose = { x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number; curl: number; corner: number; wave: number; a: number };
const KEYS = ["x", "y", "z", "s", "rx", "ry", "rz", "curl", "corner", "wave", "a"] as const;
type Doc = {
  now: Pose;
  v: Pose;
  axis: Vector2;
  pos: Vector3;
  quat: Quaternion;
  /** Unread, the top one first. */
  left: Leaf[];
  air: Leaf[];
  /** Read and turned over, the last one on top. */
  right: Leaf[];
  next: number;
  turned: number;
  slide: number;
};

const zero = (): Pose => ({ x: 0, y: 0, z: 0, s: 0, rx: 0, ry: 0, rz: 0, curl: 0, corner: 0, wave: 0, a: 0 });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const soft = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Any CSS colour as three numbers. */
function rgb(css: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

const stripOf = (): U => ({
  uMap: { value: null },
  uPos: { value: new Vector3() },
  uQuat: { value: new Quaternion() },
  uScale: { value: 1 },
  uLift: { value: 0 },
  uT: { value: 0 },
  uFly: { value: FLY },
  uAlpha: { value: 1 },
  uBand: { value: new Vector4() },
  uRound: { value: 0 },
});

export class Stage3D implements Stage {
  private gl: WebGLRenderer;
  private eye = new PerspectiveCamera(30, 1, 200, 4000);
  private flat = new PerspectiveCamera();
  private front = new Scene();
  private under = new Scene();
  private quad = new Scene();
  private page = new PlaneGeometry(1, 1, 36, 36);
  private ribbon = new PlaneGeometry(1, 1, 56, 4);
  private full = new PlaneGeometry(1, 1);
  private rts: WebGLRenderTarget[] = [];
  private blur: ShaderMaterial;
  private castMat: ShaderMaterial;
  private docs: Doc[] = [];
  private prints = new Map<Paper, CanvasTexture>();
  private tinted: CanvasTexture | null = null;
  private strips: { mesh: Mesh; cast: Mesh; u: U; geo: InstancedBufferGeometry }[] = [];
  private s: Situation = { mode: "gone", docs: 1, lift: false };
  private c: Cursor = { x: 0, y: 0, vx: 0, vy: 0 };
  private read: (Paper[] | null)[] = [];
  private raf = 0;
  private last = 0;
  /** The scene's own time. It stops when the page does: a frame that came late
   *  (the board being drawn under it) holds the movement, it never skips it. */
  private time = 1000;
  private W = 1;
  private H = 1;
  private size = { w: 283, h: 400 };
  /** Asked to skip, perhaps before it left the ground. */
  private hurry = false;
  private spare: Mesh[] = [];
  private slow = 0;
  private readAt = 0;
  private flight: { t0: number; end: number; beats: Beats; flew: boolean; touched: boolean; done: () => void; chips: DOMRect[] | null; from: Pose[] } | null = null;
  private letting: { t0: number; done: () => void } | null = null;
  private shook = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private tracks: string[]
  ) {
    this.gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true });
    this.gl.outputColorSpace = LinearSRGBColorSpace;
    this.gl.autoClear = false;
    this.gl.setClearColor(0, 0);
    const full = (fragmentShader: string, extra = {}) =>
      new ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader, uniforms: { uMap: { value: null }, uStep: { value: new Vector2() }, uWide: { value: new Vector2() } }, depthTest: false, depthWrite: false, ...extra });
    this.blur = full(BLUR_FRAG);
    this.castMat = full(CAST_FRAG, { transparent: true, premultipliedAlpha: true });
    const wash = new Mesh(this.full, this.castMat);
    wash.renderOrder = -1;
    wash.frustumCulled = false;
    this.front.add(wash);
    const pass = new Mesh(this.full, this.blur);
    pass.frustumCulled = false;
    this.quad.add(pass);
    this.resize();
    this.warm();
  }

  /** The strips' shaders are made ready while nobody is waiting, and one strip
   *  is kept so that they stay so: compiled at the cut, they stopped the page. */
  private warm() {
    this.gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
    const geo = new InstancedBufferGeometry();
    geo.index = this.ribbon.index;
    geo.setAttribute("position", this.ribbon.getAttribute("position"));
    for (const [name, size] of [["aFrom", 4], ["aTo", 4], ["aCut", 2], ["aMark", 4], ["aInk", 3], ["aTime", 4]] as const) geo.setAttribute(name, new InstancedBufferAttribute(new Float32Array(size), size));
    geo.instanceCount = 1;
    const [mesh, cast] = this.pair(geo, STRIP_VERT, STRIP_FRAG, stripOf());
    mesh.visible = cast.visible = false;
    this.spare = [mesh, cast];
    // drawn once, empty: the first real use then finds everything in place
    void Promise.all([this.gl.compileAsync(this.front, this.eye), this.gl.compileAsync(this.under, this.eye)]).catch(() => undefined);
  }

  /* ------------------------------------------------------------- materials */
  private pair(geo: PlaneGeometry | InstancedBufferGeometry, vertexShader: string, fragmentShader: string, u: U): [Mesh, Mesh] {
    const mesh = new Mesh(geo, new ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, side: DoubleSide, transparent: true, premultipliedAlpha: true }));
    const cast = new Mesh(
      geo,
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: u,
        defines: { SHADOW: "" },
        side: DoubleSide,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: CustomBlending,
        blendEquation: MaxEquation,
        blendSrc: OneFactor,
        blendDst: OneFactor,
      })
    );
    mesh.frustumCulled = cast.frustumCulled = false;
    this.front.add(mesh);
    this.under.add(cast);
    return [mesh, cast];
  }

  /** A page of the document as a texture: its words as bars, where they are printed. */
  private print(p: Paper, tint = false): CanvasTexture {
    const had = tint ? this.tinted : this.prints.get(p);
    if (had) return had;
    const k = Math.min(2, (this.size.h * 1.15 * this.gl.getPixelRatio()) / PH);
    const el = document.createElement("canvas");
    el.width = Math.round(PW * k);
    el.height = Math.round(PH * k);
    const c = el.getContext("2d")!;
    c.scale(el.width / PW, el.height / PH);
    c.fillStyle = "#fff";
    c.fillRect(0, 0, PW, PH);
    c.fillStyle = "#cdd6e5";
    c.fill(new Path2D(p.words));
    c.fillStyle = "#93a3bf";
    c.fill(new Path2D(p.figures));
    if (tint) {
      c.globalAlpha = 0.34;
      this.tracks.forEach((colour, i) => {
        const l = p.lines[i * 2 + 2];
        if (!l) return;
        c.fillStyle = colour;
        c.fillRect(l.x - 4, l.y - 12, l.w + 8, 17);
      });
    }
    const t = new CanvasTexture(el);
    t.colorSpace = NoColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    if (tint) this.tinted = t;
    else this.prints.set(p, t);
    return t;
  }

  private leaf(d: Doc): Leaf {
    const u: U = {
      uMap: { value: null },
      uSize: { value: new Vector2(this.size.w, this.size.h) },
      uPos: { value: d.pos },
      uQuat: { value: d.quat },
      uAxis: { value: d.axis },
      uScale: { value: 1 },
      uLift: { value: 0 },
      uSlide: { value: 0 },
      uTurn: { value: 0 },
      uCurl: { value: 0 },
      uCorner: { value: 0 },
      uWave: { value: 0 },
      uTime: { value: 0 },
      uAlpha: { value: 1 },
      uUnder: { value: 0 },
    };
    const [mesh, cast] = this.pair(this.page, SHEET_VERT, SHEET_FRAG, u);
    mesh.visible = cast.visible = false;
    return { u, mesh, cast, paper: null, tint: false, from: -1, ms: TURN };
  }

  private dress(l: Leaf, p: Paper, tint = false) {
    if (l.paper === p && l.tint === tint) return;
    l.paper = p;
    l.tint = tint;
    l.u.uMap.value = this.print(p, tint);
  }

  private doc(i: number): Doc {
    while (this.docs.length <= i) {
      const d: Doc = { now: zero(), v: zero(), axis: new Vector2(0.6, 0.8), pos: new Vector3(), quat: new Quaternion(), left: [], air: [], right: [], next: 0, turned: 0, slide: 0 };
      this.docs.push(d);
      const k = this.docs.length - 1;
      d.left.push(this.leaf(d));
      this.dress(d.left[0], BLANK[k % BLANK.length], k === 0);
      Object.assign(d.now, this.aim(k));
    }
    return this.docs[i];
  }

  /* ----------------------------------------------------------------- poses */
  /** The point of the page seen at (x, y), for something standing `z` above it. */
  private at(x: number, y: number, z: number) {
    const k = (EYE - z) / EYE;
    return { x: (x - this.W / 2) * k, y: (this.H / 2 - y) * k };
  }

  private aim(i: number): Pose {
    const { mode, docs, lift } = this.s;
    const p = zero();
    p.a = i < docs ? 1 : 0;
    p.s = 1;
    if (mode === "carry") {
      const { x, y, vx, vy } = this.c;
      const speed = Math.hypot(vx, vy);
      p.z = 150 - i * 16;
      Object.assign(p, this.at(x - i * 15, y - this.size.h * 0.08 + i * 10, p.z));
      p.s = 0.6;
      p.rz = -clamp(vx * 0.0002, -0.26, 0.26) + i * 0.075;
      p.ry = clamp(vx * 0.00042, -0.6, 0.6) + 0.06;
      p.rx = clamp(vy * 0.0004, -0.5, 0.5) - 0.12;
      p.curl = 0.2 + clamp(speed * 0.00042, 0, 0.75);
      p.wave = clamp(speed * 0.006, 0, 9);
      p.corner = 0.25;
      return p;
    }
    if (mode === "read") {
      const at = seat();
      const n = Math.max(1, docs);
      p.z = 14 + (n - i) * 6;
      let x = at.x;
      if (this.flight && n > 1) {
        // the documents part, so that each can be seen taken apart; the words
        // of the start page are gone by now, and the whole width is theirs
        const step = this.size.w + 18;
        const s = Math.min(at.s, (this.W - 96) / (n * step));
        const half = (n * step * s) / 2;
        const mid = clamp(at.x, 48 + half, this.W - 48 - half);
        x = mid - (i - (n - 1) / 2) * step * s;
        Object.assign(p, this.at(x, at.y, p.z));
        p.s = s;
      } else {
        Object.assign(p, this.at(x - i * 20, at.y + i * 9, p.z));
        p.s = at.s;
        p.rz = i * 0.04;
      }
      p.curl = 0.03;
      return p;
    }
    const rest = boxOf(".cr-rest");
    if (rest && mode === "rest") {
      const x = rest.left + rest.width / 2;
      const y = rest.top + rest.height / 2;
      // it leans a little towards the mouse, as something lying loose would
      const k = (p.s = restScale(rest));
      const lx = clamp((this.c.x - x) / this.W, -0.6, 0.6);
      const ly = clamp((this.c.y - y) / this.H, -0.6, 0.6);
      if (i === 0) {
        p.z = lift ? 74 : 30;
        Object.assign(p, this.at(x + 10 * k, y - (lift ? 8 : 0), p.z));
        p.rz = lift ? -0.02 : -0.06;
        p.curl = lift ? 0.3 : 0.17;
        p.corner = lift ? 0.75 : 0.4;
      } else {
        p.z = 6;
        Object.assign(p, this.at(x - 30 * k, y + 8 * k, p.z));
        p.rz = lift ? 0.125 : 0.09;
        p.curl = 0.06;
        p.corner = 0.1;
        p.a = i === 1 ? 1 : 0;
      }
      p.ry = lx * 0.3;
      p.rx = ly * 0.24;
      return p;
    }
    p.a = 0;
    p.s = 0.3;
    p.z = 150;
    Object.assign(p, this.at(this.c.x || this.W / 2, this.c.y || this.H / 2, p.z));
    return p;
  }

  private place() {
    this.docs.forEach((d, i) => {
      Object.assign(d.now, this.aim(i));
      Object.assign(d.v, zero());
    });
  }

  /* ---------------------------------------------------------------- driving */
  update(s: Situation) {
    const was = this.s;
    this.s = s;
    if (s.mode === "gone" && !this.flight && !this.letting && was.mode !== "carry" && was.mode !== "read") {
      this.canvas.style.display = "none";
      return;
    }
    this.canvas.style.display = "block";
    const n = s.mode === "rest" ? 2 : s.docs;
    const born = this.docs.length;
    for (let i = 0; i < n; i++) this.doc(i);
    if (s.mode === "rest" && was.mode === "gone" && !born) {
      // laid on the page once, as the page opens
      this.place();
      this.docs.forEach((d, i) => {
        d.now.z += 260 + i * 60;
        d.now.y -= 30;
        d.now.rx += 0.5;
        d.now.rz += i ? 0.1 : -0.12;
        d.now.curl += 0.5;
        d.now.a = 0;
      });
    }
    if (s.mode === "carry" && was.mode === "gone") {
      // over a working board there is no sheet to pick up: it starts at the file
      this.docs.forEach((d, i) => {
        Object.assign(d.now, this.aim(i), { s: 0.26, a: 0, rx: 0.5, curl: 0.7 });
        Object.assign(d.v, zero());
      });
    }
    if (s.mode === "read" && was.mode !== "read") {
      this.readAt = this.time;
      this.docs.forEach((d, i) => i < s.docs && this.open(d, i));
      if (was.mode === "gone") this.place();
    }
    if (s.mode !== "carry") swell(null);
    this.run();
  }

  cursor(c: Cursor, held: boolean) {
    this.c = c;
    if (held || (this.s.mode === "rest" && !this.flight)) this.run();
  }

  papers(p: (Paper[] | null)[]) {
    this.read = p;
  }

  resize() {
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.size = sheetSize();
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.gl.setPixelRatio(this.slow > 20 ? 1 : ratio);
    this.gl.setSize(this.W, this.H, false);
    this.eye.aspect = this.W / this.H;
    this.eye.fov = (2 * Math.atan(this.H / 2 / EYE) * 180) / Math.PI;
    this.eye.position.set(0, 0, EYE);
    this.eye.updateProjectionMatrix();
    this.rts.forEach((r) => r.dispose());
    this.rts = [0, 1].map(() => new WebGLRenderTarget(Math.ceil(this.W / 2), Math.ceil(this.H / 2), { depthBuffer: false }));
    for (const d of this.docs) for (const l of [...d.left, ...d.air, ...d.right]) (l.u.uSize.value as Vector2).set(this.size.w, this.size.h);
    if (!this.flight && this.s.mode === "rest") {
      this.place();
      this.run();
    }
  }

  moved() {
    if (this.flight || this.s.mode !== "rest") return;
    this.place();
    this.run();
  }

  /* ------------------------------------------------------------- the book */
  private open(d: Doc, i: number) {
    while (d.left.length + d.air.length + d.right.length < (i === 0 ? LEAVES : 2)) {
      const l = this.leaf(d);
      this.dress(l, BLANK[(i + d.left.length) % BLANK.length]);
      d.left.push(l);
    }
    // the coloured lines were the start page's; what is read has none yet
    this.dress(d.left[0], BLANK[i % BLANK.length]);
    d.next = 0;
    d.turned = this.time + 60;
  }

  /** The next page to go under the unread ones: the client's own, once known. */
  private feed(i: number, d: Doc): Paper {
    const own = this.read[i];
    const pages = own?.length ? sample(own, DECK) : BLANK;
    return pages[d.next++ % pages.length];
  }

  private turn(d: Doc, t: number, ms = TURN) {
    const l = d.left.shift();
    if (!l) return;
    l.from = t;
    l.ms = ms;
    d.air.push(l);
  }

  private leaves(d: Doc, i: number, t: number) {
    const reading = this.s.mode === "read" && !this.flight;
    if (reading && i === 0 && t >= d.turned) {
      d.turned = t + EVERY;
      this.turn(d, t);
      while (d.left.length < 3 && d.right.length > 1) {
        const back = d.right.shift()!;
        back.from = -1;
        this.dress(back, this.feed(i, d));
        d.left.push(back);
      }
    }
    let over = 0;
    d.air = d.air.filter((l) => {
      const k = clamp((t - l.from) / l.ms, 0, 1);
      // it is let go of slowly and falls the rest of the way
      l.u.uTurn.value = k < 1 ? mix(soft(0, 1, k), k, 0.35) : 1;
      over = Math.max(over, Math.sin(Math.PI * clamp(k * 1.1, 0, 1)));
      if (k < 1) return true;
      d.right.push(l);
      return false;
    });
    const n = d.now;
    const draw = (l: Leaf, lift: number, seen: boolean, under = 0) => {
      l.mesh.visible = l.cast.visible = seen && n.a > 0.004;
      const u = l.u;
      u.uLift.value = lift;
      u.uScale.value = n.s;
      u.uCurl.value = n.curl;
      u.uCorner.value = n.corner;
      u.uWave.value = n.wave;
      u.uTime.value = t / 1000;
      u.uAlpha.value = n.a;
      u.uUnder.value = under;
      u.uSlide.value = 0;
    };
    const flying = this.strips.length > 0;
    d.left.forEach((l, j) => {
      l.u.uTurn.value = 0;
      draw(l, -j * 0.9, j < 3 && !(flying && l === d.left[0] && l.from === -2), j === 0 ? over : 0);
    });
    // unread, the first to go lies on top; turned over, the last to come does
    d.air.forEach((l, j) => draw(l, 1.2 + mix(d.air.length - 1 - j, j, l.u.uTurn.value as number) * 0.5, true));
    d.right.forEach((l, j) => {
      l.u.uTurn.value = 1;
      const top = d.right.length - 1 - j;
      draw(l, -top * 0.9 - d.slide * 14, top < 3 && d.slide < 0.999, top === 0 ? over * 0.7 : 0);
      l.u.uSlide.value = -d.slide;
    });
    return d.air.length > 0 || reading;
  }

  /* ---------------------------------------------------------- the taking apart */
  async land(sheets: Sheet[], band: Band, inks: Record<number, string>, beats: Beats) {
    this.canvas.style.display = "block";
    // it is seen being read before it is taken apart
    const seen = this.time - this.readAt;
    if (seen < 760 && !this.hurry) await new Promise((r) => setTimeout(r, 760 - seen));
    const t0 = this.time;
    sheets.forEach((sheet, i) => {
      if (i >= this.s.docs) return;
      const d = this.doc(i);
      // under the page on top: one more of the client's own, then the page with
      // the debts, then the one after it
      const own = sample(sheet.pages, DECK);
      const other = own.filter((p) => p !== sheet.page);
      const pull = () => (d.left.length > 1 ? d.left.splice(1, 1)[0] : d.right.length > 1 ? d.right.shift()! : this.leaf(d));
      const between = i === 0 && other.length ? [pull()] : [];
      const found = pull();
      const after = pull();
      between.forEach((l) => this.dress(l, other[0]));
      this.dress(found, sheet.page);
      this.dress(after, other[1] ?? BLANK[1]);
      [...between, found, after].forEach((l) => (l.from = -1));
      const rest = d.left.splice(1);
      d.left.push(...between, found, after, ...rest);
      if (i === 0) {
        this.turn(d, t0, QUICK);
        between.forEach((_, k) => this.turn(d, t0 + 110 * (k + 1), QUICK));
      } else {
        d.left.push(d.left.shift()!);
      }
      this.cut(sheet, d, band, inks);
    });
    await new Promise<void>((done) => {
      const most = Math.max(...sheets.map((x) => x.debts.length));
      this.flight = { t0, end: CUT + Math.min(SPREAD, most * 26) + FLY, beats, flew: false, touched: false, done, chips: null, from: [] };
      if (this.hurry) this.skip();
      this.run();
    });
  }

  private cut(sheet: Sheet, d: Doc, band: Band, inks: Record<number, string>) {
    const n = sheet.debts.length;
    if (!n) return;
    const { w, h } = this.size;
    // the cuts run between the printed lines, and together the strips are the page
    const cuts = [0];
    for (let k = 1; k < n; k++) cuts.push(Math.max(cuts[k - 1] + 3, (sheet.debts[k - 1].line.y + sheet.debts[k].line.y) / 2 - 3));
    cuts.push(PH);
    const from = new Float32Array(n * 4);
    const to = new Float32Array(n * 4);
    const cut = new Float32Array(n * 2);
    const mark = new Float32Array(n * 4);
    const ink = new Float32Array(n * 3);
    const time = new Float32Array(n * 4);
    const spread = Math.min(SPREAD, n * 26);
    sheet.debts.forEach((f, k) => {
      const a = Math.min(cuts[k], PH - 1);
      const b = Math.max(a + 1, Math.min(PH, cuts[k + 1]));
      from.set([0, h / 2 - ((a + b) / 2 / PH) * h, w, ((b - a) / PH) * h], k * 4);
      const dw = Math.max(1.5, (f.b - f.a) * band.width);
      const right = band.left + band.width - f.a * band.width;
      to.set([right - dw / 2 - this.W / 2, this.H / 2 - (band.top + band.height / 2), dw, band.height], k * 4);
      cut.set([1 - b / PH, 1 - a / PH], k * 2);
      const tall = Math.min(9, (b - a) * 0.34);
      mark.set([(f.line.x - 5) / PW, (f.line.x + f.line.w + 5) / PW, 1 - (f.line.y - 2.7) / PH, tall / PH], k * 4);
      ink.set(rgb(inks[f.path]), k * 3);
      // from the top down, and no two quite alike
      const own = Math.sin(k * 12.9898 + f.path * 4.1) * 43758.5453;
      const r = own - Math.floor(own);
      time.set([MARK + (f.line.y / PH) * 190, CUT + (n > 1 ? k / (n - 1) : 0) * spread, 190 + r * 170, k % 2 ? 1 : -1], k * 4);
    });
    const geo = new InstancedBufferGeometry();
    geo.index = this.ribbon.index;
    geo.setAttribute("position", this.ribbon.getAttribute("position"));
    geo.setAttribute("aFrom", new InstancedBufferAttribute(from, 4));
    geo.setAttribute("aTo", new InstancedBufferAttribute(to, 4));
    geo.setAttribute("aCut", new InstancedBufferAttribute(cut, 2));
    geo.setAttribute("aMark", new InstancedBufferAttribute(mark, 4));
    geo.setAttribute("aInk", new InstancedBufferAttribute(ink, 3));
    geo.setAttribute("aTime", new InstancedBufferAttribute(time, 4));
    geo.instanceCount = n;
    const u = stripOf();
    u.uMap.value = this.print(sheet.page);
    u.uPos.value = d.pos;
    u.uQuat.value = d.quat;
    u.uBand.value = new Vector4(band.left + band.width / 2 - this.W / 2, this.H / 2 - band.top - band.height / 2, band.width / 2, band.height / 2);
    u.uRound.value = band.round;
    const [mesh, cast] = this.pair(geo, STRIP_VERT, STRIP_FRAG, u);
    mesh.visible = cast.visible = false;
    this.strips.push({ mesh, cast, u, geo });
  }

  private flown(t: number) {
    const f = this.flight!;
    const at = t - f.t0;
    this.docs.forEach((d, i) => {
      if (i >= this.s.docs) return;
      const strip = this.strips[i];
      const found = d.left[0];
      if (strip && at >= MARK - 40 && !strip.mesh.visible) {
        // from here on the page is its strips, exactly where it was
        strip.mesh.visible = strip.cast.visible = true;
        found.from = -2;
        strip.u.uPos.value = d.pos.clone();
        strip.u.uQuat.value = d.quat.clone();
        strip.u.uScale.value = d.now.s;
      }
      if (strip) strip.u.uT.value = at;
      // the read pages go back under the others
      d.slide = this.s.docs > 1 ? soft(0, 300, at) : soft(CUT - 120, CUT + 260, at);
    });
    if (at >= CUT && !f.flew) {
      f.flew = true;
      f.from = this.docs.map((d) => ({ ...d.now }));
      f.beats.fly();
    }
    if (at >= DOCK && f.flew) {
      // and the document, read, becomes its button beside the client's name
      if (!f.chips?.length) {
        const chips = chipsOf(this.s.docs);
        if (chips.length) {
          f.chips = chips.map((c) => c.getBoundingClientRect());
          chips.forEach((c, i) => greet(c, DOCKED - 120 + i * 60));
        }
      }
      this.docs.forEach((d, i) => {
        const c = f.chips?.[Math.min(i, f.chips.length - 1)];
        const p = f.from[i];
        if (!c || !p || i >= this.s.docs) return;
        const k = clamp((at - DOCK - i * 60) / DOCKED, 0, 1);
        const e = mix(soft(0, 1, k), 1 - Math.pow(1 - k, 3), k);
        const end = this.at(c.left + c.width / 2, c.top + c.height / 2, 0);
        const n = d.now;
        n.x = mix(p.x, end.x, e);
        n.y = mix(p.y, end.y, e) + Math.sin(Math.PI * e) * 26;
        // low: the strips pass over it
        n.z = mix(p.z, 0, e) + Math.sin(Math.PI * e) * 34;
        n.s = mix(p.s, (c.height * 0.86) / this.size.h, e);
        n.rz = Math.sin(Math.PI * e) * 0.3 + e * 0.12;
        n.ry = Math.sin(Math.PI * e) * -0.7;
        n.curl = Math.sin(Math.PI * e) * 0.8;
        n.a = 1 - soft(0.84, 1, k);
      });
    }
    if (at >= TOUCH && !f.touched) {
      f.touched = true;
      f.beats.land();
    }
    if (at >= f.end) {
      this.flight = null;
      f.done();
    }
  }

  settle() {
    return new Promise<void>((done) => {
      this.letting = { t0: this.time, done };
      this.run();
    });
  }

  skip() {
    this.hurry = true;
    if (this.flight) this.flight.t0 = this.time - this.flight.end;
  }

  refuse() {
    this.shook = this.time;
    this.run();
  }

  clear() {
    this.hurry = false;
    this.flight?.done();
    this.flight = null;
    this.letting?.done();
    this.letting = null;
    for (const s of this.strips) {
      this.front.remove(s.mesh);
      this.under.remove(s.cast);
      (s.mesh.material as ShaderMaterial).dispose();
      (s.cast.material as ShaderMaterial).dispose();
      s.geo.dispose();
    }
    this.strips = [];
    this.read = [];
    this.docs.forEach((d, i) => {
      const all = [...d.left, ...d.air, ...d.right];
      all.forEach((l) => {
        l.from = -1;
        l.mesh.visible = l.cast.visible = false;
      });
      d.left = all.slice(0, 1);
      all.slice(1).forEach((l) => {
        this.front.remove(l.mesh);
        this.under.remove(l.cast);
        (l.mesh.material as ShaderMaterial).dispose();
        (l.cast.material as ShaderMaterial).dispose();
      });
      d.air = [];
      d.right = [];
      d.slide = 0;
      this.dress(d.left[0], BLANK[i % BLANK.length], i === 0);
    });
    if (this.s.mode === "gone") {
      this.docs.forEach((d) => {
        d.now.a = 0;
        Object.assign(d.v, zero());
      });
      this.canvas.style.display = "none";
    }
    const keep = new Set(this.docs.map((d) => d.left[0].paper));
    this.prints.forEach((t, p) => {
      if (keep.has(p)) return;
      t.dispose();
      this.prints.delete(p);
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.clear();
    this.spare.forEach((m) => {
      (m.material as ShaderMaterial).dispose();
      m.geometry.dispose();
    });
    this.docs.forEach((d) => d.left.forEach((l) => ((l.mesh.material as ShaderMaterial).dispose(), (l.cast.material as ShaderMaterial).dispose())));
    this.prints.forEach((t) => t.dispose());
    this.tinted?.dispose();
    this.rts.forEach((r) => r.dispose());
    [this.page, this.ribbon, this.full].forEach((g) => g.dispose());
    this.blur.dispose();
    this.castMat.dispose();
    this.gl.dispose();
  }

  /* ---------------------------------------------------------------- a frame */
  private run() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = () => {
    const real = performance.now();
    const t = (this.time += Math.min(48, real - this.last));
    const dt = clamp((real - this.last) / 1000, 0.001, 0.034);
    // a machine that cannot keep up gets a coarser picture, not a slower one
    if (real - this.last > 36 && real - this.last < 120 && this.slow <= 20 && ++this.slow > 20) this.resize();
    this.last = real;
    this.raf = 0;

    const carried = this.s.mode === "carry";
    let moving = carried;
    const [k, c] = carried ? [300, 27] : [170, 23];
    const docking = !!this.flight?.flew;
    this.docs.forEach((d, i) => {
      const n = d.now;
      if (!docking && !this.letting) {
        const g = this.aim(i);
        const kk = k * (1 - i * 0.14);
        for (const key of KEYS) {
          // the paper itself answers later than the hand, and swings past
          const loose = key === "curl" || key === "rx" || key === "ry" || key === "wave" || key === "corner";
          const a = key === "a" ? 900 : loose ? kk * 0.62 : kk;
          const b = key === "a" ? 60 : loose ? c * 0.5 : c;
          for (let s = 0; s < 2; s++) {
            d.v[key] += (a * (g[key] - n[key]) - b * d.v[key]) * (dt / 2);
            n[key] += d.v[key] * (dt / 2);
          }
          const unit = key === "x" || key === "y" || key === "z" || key === "wave" ? 0.25 : 0.0015;
          if (Math.abs(g[key] - n[key]) > unit || Math.abs(d.v[key]) > unit * 8) moving = true;
        }
        n.a = clamp(n.a, 0, 1);
        if (carried) {
          const v = Math.hypot(this.c.vx, this.c.vy);
          if (v > 60) d.axis.lerp(new Vector2(this.c.vx / v, -this.c.vy / v), Math.min(1, dt * 6)).normalize();
        } else d.axis.lerp(new Vector2(0.62, 0.78), Math.min(1, dt * 5)).normalize();
      }
    });
    if (this.flight) {
      this.flown(t);
      moving = true;
    }
    if (this.letting) {
      const a = 1 - clamp((t - this.letting.t0) / 180, 0, 1);
      this.strips.forEach((s) => (s.u.uAlpha.value = a));
      if (a <= 0) {
        const done = this.letting.done;
        this.letting = null;
        done();
      }
      moving = true;
    }
    const shake = this.shook ? clamp((t - this.shook) / 460, 0, 1) : 1;
    if (shake >= 1) this.shook = 0;
    else moving = true;

    const e = new Euler();
    let seen = this.strips.some((s) => s.mesh.visible);
    this.docs.forEach((d, i) => {
      const n = d.now;
      d.pos.set(n.x + (shake < 1 ? Math.sin(shake * 19) * 13 * (1 - shake) : 0), n.y, n.z);
      d.quat.setFromEuler(e.set(n.rx, n.ry + (shake < 1 ? Math.sin(shake * 19) * 0.3 * (1 - shake) : 0), n.rz, "ZYX"));
      if (this.leaves(d, i, t)) moving = true;
      if (n.a > 0.004) seen = true;
    });
    if (carried) {
      const fade = Math.exp(-dt * 7);
      this.c = { ...this.c, vx: this.c.vx * fade, vy: this.c.vy * fade };
      swell(this.c);
    }
    this.draw();
    if (moving) this.run();
    else if (!seen && this.s.mode === "gone") this.canvas.style.display = "none";
  };

  private draw() {
    const { gl } = this;
    const [a, b] = this.rts;
    gl.setRenderTarget(a);
    gl.clear();
    gl.render(this.under, this.eye);
    for (const [from, to, x, y, near, far] of [
      [a, b, 1, 0, 1.7, 3],
      [b, a, 0, 1, 1.7, 3],
      [a, b, 1, 0, 0, 9],
      [b, a, 0, 1, 0, 9],
    ] as const) {
      this.blur.uniforms.uMap.value = from.texture;
      (this.blur.uniforms.uStep.value as Vector2).set(x / this.W, y / this.H);
      (this.blur.uniforms.uWide.value as Vector2).set(near, far);
      gl.setRenderTarget(to);
      gl.clear();
      gl.render(this.quad, this.flat);
    }
    this.castMat.uniforms.uMap.value = a.texture;
    gl.setRenderTarget(null);
    gl.clear();
    gl.render(this.front, this.eye);
  }
}
