// THE SHEET IN THE HAND, IN THREE DIMENSIONS.
//
// One transparent canvas over the page, measured in the page's own pixels, with
// the site as the floor the paper lies on and throws its shadow on. The sheet is
// carried on springs and bends with the hand; let go of, it goes into the reader
// (reader.ts) and is gone. Nothing is drawn while nothing moves.

import {
  CanvasTexture,
  CustomBlending,
  DoubleSide,
  Euler,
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
  WebGLRenderer,
  WebGLRenderTarget,
  type IUniform,
} from "three";
import { BLANK, PH, PW, type Paper } from "./paper";
import { BLUR_FRAG, CAST_FRAG, FULL_VERT, SHEET_FRAG, SHEET_VERT } from "./shaders";
import { restScale, sheetSize, swell, boxOf, type Cursor, type Situation, type Stage } from "./stage";

/** How far the reader sits from the page, in pixels. */
const EYE = 1500;
type U = Record<string, IUniform>;
type Leaf = { u: U; mesh: Mesh; cast: Mesh; paper: Paper | null; tint: boolean };
type Pose = { x: number; y: number; z: number; s: number; rx: number; ry: number; rz: number; curl: number; corner: number; wave: number; a: number };
const KEYS = ["x", "y", "z", "s", "rx", "ry", "rz", "curl", "corner", "wave", "a"] as const;
type Doc = {
  now: Pose;
  v: Pose;
  axis: Vector2;
  pos: Vector3;
  quat: Quaternion;
  leaf: Leaf;
};

const zero = (): Pose => ({ x: 0, y: 0, z: 0, s: 0, rx: 0, ry: 0, rz: 0, curl: 0, corner: 0, wave: 0, a: 0 });
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export class Stage3D implements Stage {
  private gl: WebGLRenderer;
  private eye = new PerspectiveCamera(30, 1, 200, 4000);
  private flat = new PerspectiveCamera();
  private front = new Scene();
  private under = new Scene();
  private quad = new Scene();
  private page = new PlaneGeometry(1, 1, 36, 36);
  private full = new PlaneGeometry(1, 1);
  private rts: WebGLRenderTarget[] = [];
  private blur: ShaderMaterial;
  private castMat: ShaderMaterial;
  private docs: Doc[] = [];
  private prints = new Map<Paper, CanvasTexture>();
  private tinted: CanvasTexture | null = null;
  private s: Situation = { mode: "gone", docs: 1, lift: false };
  private c: Cursor = { x: 0, y: 0, vx: 0, vy: 0 };
  private raf = 0;
  private last = 0;
  /** The scene's own time. It stops when the page does: a frame that came late
   *  (the board being drawn under it) holds the movement, it never skips it. */
  private time = 1000;
  private W = 1;
  private H = 1;
  private size = { w: 283, h: 400 };
  private slow = 0;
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
    this.gl.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  }

  /* ------------------------------------------------------------- materials */
  private pair(geo: PlaneGeometry, vertexShader: string, fragmentShader: string, u: U): [Mesh, Mesh] {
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
    c.fillStyle = "#dccfd6";
    c.fill(new Path2D(p.words));
    c.fillStyle = "#a9929f";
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

  private leaf(d: Pick<Doc, "pos" | "quat" | "axis">): Leaf {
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
    return { u, mesh, cast, paper: null, tint: false };
  }

  private dress(l: Leaf, p: Paper, tint = false) {
    if (l.paper === p && l.tint === tint) return;
    l.paper = p;
    l.tint = tint;
    l.u.uMap.value = this.print(p, tint);
  }

  private doc(i: number): Doc {
    while (this.docs.length <= i) {
      const d = { now: zero(), v: zero(), axis: new Vector2(0.6, 0.8), pos: new Vector3(), quat: new Quaternion() } as Doc;
      d.leaf = this.leaf(d);
      this.docs.push(d);
      const k = this.docs.length - 1;
      this.dress(d.leaf, BLANK[k % BLANK.length], k === 0);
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
    if (mode === "read" && this.s.into) {
      // into the reader, and let go of as it gets there
      const { x, y, s } = this.s.into;
      p.z = 60;
      Object.assign(p, this.at(x, y, p.z));
      p.s = s;
      p.curl = 0.12;
      const n = this.docs[i]?.now;
      if (n && Math.hypot(n.x - p.x, n.y - p.y) < 90) p.a = 0;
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
    if (s.mode === "gone" && was.mode !== "carry" && was.mode !== "read") {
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
    if (s.mode === "read" && was.mode === "gone") this.canvas.style.display = "none";
    if (s.mode !== "carry") swell(null);
    this.run();
  }

  cursor(c: Cursor, held: boolean) {
    this.c = c;
    if (held || this.s.mode === "rest") this.run();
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
    for (const d of this.docs) (d.leaf.u.uSize.value as Vector2).set(this.size.w, this.size.h);
    if (this.s.mode === "rest") {
      this.place();
      this.run();
    }
  }

  moved() {
    if (this.s.mode !== "rest") return;
    this.place();
    this.run();
  }

  private show(d: Doc, t: number) {
    const n = d.now;
    const { u, mesh, cast } = d.leaf;
    mesh.visible = cast.visible = n.a > 0.004;
    u.uScale.value = n.s;
    u.uCurl.value = n.curl;
    u.uCorner.value = n.corner;
    u.uWave.value = n.wave;
    u.uTime.value = t / 1000;
    u.uAlpha.value = n.a;
  }

  refuse() {
    this.shook = this.time;
    this.run();
  }

  clear() {
    if (this.s.mode !== "gone") return;
    this.docs.forEach((d) => {
      d.now.a = 0;
      Object.assign(d.v, zero());
    });
    this.canvas.style.display = "none";
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.clear();
    this.docs.forEach(({ leaf }) => ((leaf.mesh.material as ShaderMaterial).dispose(), (leaf.cast.material as ShaderMaterial).dispose()));
    this.prints.forEach((t) => t.dispose());
    this.tinted?.dispose();
    this.rts.forEach((r) => r.dispose());
    [this.page, this.full].forEach((g) => g.dispose());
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
    this.docs.forEach((d, i) => {
      const n = d.now;
      {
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
    const shake = this.shook ? clamp((t - this.shook) / 460, 0, 1) : 1;
    if (shake >= 1) this.shook = 0;
    else moving = true;

    const e = new Euler();
    let seen = false;
    this.docs.forEach((d) => {
      const n = d.now;
      d.pos.set(n.x + (shake < 1 ? Math.sin(shake * 19) * 13 * (1 - shake) : 0), n.y, n.z);
      d.quat.setFromEuler(e.set(n.rx, n.ry + (shake < 1 ? Math.sin(shake * 19) * 0.3 * (1 - shake) : 0), n.rz, "ZYX"));
      this.show(d, t);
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
