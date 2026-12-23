"use client";

/**
 * THE THINKING FIELD: the תמהיל אופטימלי sheet's first-solve wait (/aa107test).
 *
 * The whole page, until the answer arrives: a three.js neural field on white
 * paper, and the sentence "מחשב את התמהיל האופטימלי" is part of the network,
 * not a label on it. Each letter is a neuron. Signals enter from the right
 * (Hebrew reading direction), cross the field in waves and reach the orb's rim.
 * From the rim, wires arc over and drop into the letters of "מחשב את התמהיל",
 * one per letter, the nearest first. A comb of wires links those letters to
 * the letters of "האופטימלי". Five of its letters send out the five track
 * strands, in the board's track colours. The strands run stacked under the word,
 * then fan out to the left: a waveform that searches, then calms to a line as
 * thick as its share. Every landing lights the sentence as a real chain
 * reaction: line 1, then the comb, then line 2, then the strands.
 *
 * References studied (2026-12-05):
 *  - ElevenLabs UI, Orb (ui.elevenlabs.io/docs/components/orb, source in
 *    github.com/elevenlabs/ui): a shader disc of seven soft polar ovals and two
 *    noisy white rings, mapped through a black→colour→colour→white ramp, set in
 *    a muted bevelled well; its "thinking" state breathes input/output volume.
 *    The orb below is that shader, re-tuned to the brand violet, its centre
 *    lifted to pearl so the sentence can live inside it, and its rings driven
 *    by the signals that reach it instead of a microphone.
 *  - ElevenLabs UI, Shimmering Text and Bar Visualizer: the "agent is thinking"
 *    idioms. Here the shimmer is causal: a letter lifts toward violet only when
 *    its own signal reaches it. The strands and the caption's five bars are the
 *    visualiser's voice.
 *  - Codrops' Interactive Neural Network Viz (tympanus.net/codrops/hub, three.js,
 *    2025) and VoXelo's neural pens on CodePen: layered node clouds in depth,
 *    edges as lines, energy pulses travelling the connections. Taken here as
 *    pure vector: ink dots and hairlines, violet pulses with short tails, no
 *    bloom, no glow, depth carried by perspective and ink weight.
 *
 * Directions weighed:
 *  1. The sentence spelled by the network's own nodes (points that gather into
 *     letters). Striking once, but it is the most worn AI-loader trope, and
 *     Hebrew set from dots loses its letterforms at any calm density.
 *  2. A dark "brain" volume with the sentence over it. Dramatic, but the owner's
 *     taste is light and restrained, and dark-plus-violet tips into neon.
 *  3. CHOSEN: input field → orb → five track strands, on paper, with the
 *     sentence as the orb's circuit (third pass, 2026-12-05: "incorporate it
 *     in the graphics"). The letters keep their real typeface and stay
 *     readable. The graphics are wired to the glyphs: a synapse dot over each
 *     letter where its signal arrives and one under it where it leaves. The
 *     dots are measured from the rendered glyphs (each row's baseline, and each
 *     letter's ascent and descent). The canned light sweep is gone: a letter
 *     lights only when its own signal reaches it.
 *
 * Type (2026-12-05, sixth pass): Arimo Medium 500, as solid 3D letters. The
 * owner picked Arimo and asked for the type to be part of the graphics, not a
 * plain HTML font. The glyphs were built in Blender from Arimo 500 (curve to
 * mesh, extruded 0.075 em, bevelled 0.018 em) and shipped as
 * public/aa107/solve-glyphs.glb (twelve glyphs, about 16k triangles). They are
 * shaded with a matcap painted by Codex image generation
 * (public/aa107/solve-matcap.png). Each letter rises out of the page tipped
 * back, sways on a slow wave and turns briefly when its signal fires. The
 * walls are darkened so only the bevel catches the light, and the face stays
 * the ink colour. The HTML sentence stays underneath, invisible, as the
 * layout scaffold: the dots and wires are still measured from it, and it is
 * the fallback if the assets fail to load (then the HTML letters animate as
 * before). Line 1 is lighter in tone than "האופטימלי". The caption stays in
 * IBM Plex Sans Hebrew 400.
 *
 * Choreography (seconds from the first frame), inside AutoMix's 4.4s hold:
 *   0.00–1.50  the field draws in from the right edge; the orb blooms (0.3).
 *   0.50–2.30  the sentence rises in letter by letter, right to left.
 *   0.60–1.80  the first wave crosses the field and reaches the rim.
 *   1.80–2.95  it runs the wires into line 1, letter by letter (each wire is
 *              drawn by the first signal that crosses it), then the comb.
 *   2.55–3.90  five letters of "האופטימלי" fire and draw their strands out;
 *              the track names appear (3.1).
 *   4.10 →     still solving: every 4s a new wave lands and runs the same chain,
 *              the strands stir and settle on a slightly different split; a
 *              smaller wave lands in between.
 *
 * The layer is built imperatively and portalled to <body> by hand (fixed,
 * above the sheet): it must outlive the component by a short fade when the
 * answer arrives, which a React portal cannot do. The clock is the rAF
 * timestamp, so a frame at any t is reproducible. Reduced motion draws one
 * settled frame. No WebGL2 → onFail (AutoMix shows its skeleton).
 */

import "@fontsource/ibm-plex-sans-hebrew/hebrew-400.css";
import { Arimo } from "next/font/google";
import { useEffect } from "react";
import { useReducedMotion } from "motion/react";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  LineSegments,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Texture,
  TextureLoader,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { TRACK_HEX } from "@/app/aa115test/_102/lib/credit";
import { TRACK_PATH, TRACK_SHORT, type TrackKey } from "@/app/aa107test/lib/market";

/* The sentence's face, self-hosted at build time by next/font. */
const face = Arimo({ subsets: ["hebrew"], weight: ["400", "500"], display: "swap" });

/* ------------------------------------------------------------------ ease */
const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const smoother = (x: number) => {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp01(x)));
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
/** sRGB hex → shader vec3, untouched by three's colour management. */
const vec = (h: string) => new Vector3(...[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255));

/* ---------------------------------------------------------------- content */
const LINES = [["מחשב", "את", "התמהיל"], ["האופטימלי"]];
const SENTENCE = LINES.flat().join(" ");
const STEPS_COPY = ["שוקל את חלקו של כל מסלול, לכל מטרה", "מתמחר כל מסלול לפי ריביות בנק ישראל", "משווה מול התמהיל הנוכחי"];
/** Every 1.4s through the first arc, then one per loop. */
const stepAt = (t: number) => (t < LOOP_AT ? Math.floor(t / 1.4) : 3 + Math.floor((t - LOOP_AT) / PERIOD)) % STEPS_COPY.length;
/** The five tracks, top strand to bottom, in the board's own hues and names. */
const KEYS: TrackKey[] = ["prime", "klz", "kz", "mlz", "mz"];
const SHARES = [0.3, 0.14, 0.24, 0.19, 0.13];
/** The split a later pass leaves: near the first answer, never far from it. */
function sharesFor(n: number): number[] {
  if (n <= 0) return SHARES;
  const r = rng(7919 * n + 13);
  const s = SHARES.map((x) => x * (0.72 + r() * 0.56));
  const sum = s.reduce((a, b) => a + b, 0);
  return s.map((x) => x / sum);
}

/* ---------------------------------------------------------- choreography */
const FIELD_IN = { at: 0, dur: 1.5 };
const ORB_IN = { at: 0.3, dur: 1.2 };
const LETTERS = { at: 0.5, gap: 0.04, dur: 1.0 };
const CROSS = 1.2; // a wave's time from the right edge to the orb's rim
/* Inside the sentence, after a wave lands on the rim: wires into line 1's
   letters, the comb down to line 2's letters, the strands out of five of them. */
const IN_DUR = 0.42; // + a little per letter, the farther ones take longer
const COMB_DUR = 0.34;
const STRAND_DUR = 0.95;
const KEY_IN = { at: 3.1, dur: 0.6 };
const CAPTION_AT = 2.0;
/** The composed frame reduced motion shows: everything in, the chain gone by. */
const SETTLED = 3.9;
/** The loop after the first arc: a big wave every PERIOD from LOOP_AT, a smaller one halfway. */
const LOOP_AT = 4.1;
const PERIOD = 4;
/** The big waves: the first at 0.6s, then every PERIOD from LOOP_AT. */
const bigWave = (k: number) => (k === 0 ? 0.6 : LOOP_AT + PERIOD * (k - 1));
/** Which letter of "האופטימלי" each track's strand leaves from (reading order). */
const STRAND_LETTER = [8, 6, 4, 2, 0];
/** The arc of the orb's rim the field feeds, from its lowest node to its highest (radians). */
const RIM_A: [number, number] = [(14 * Math.PI) / 180, (74 * Math.PI) / 180];
const lastBig = (t: number) => (t < LOOP_AT ? 0 : 1 + Math.floor((t - LOOP_AT) / PERIOD));

/* --------------------------------------------------------------- palette */
const INK = vec("#1b1a26");
const VIOLET = vec("#5b54d6");
const ORB_DEEP = vec("#9a94f2");
const ORB_SOFT = vec("#d4e2fb");
const TRACK_RGB = KEYS.map((k) => vec(TRACK_HEX[TRACK_PATH[k]]));

/** A letter's ink → the signal's violet, as a CSS colour. */
const INK_RGB = [27, 26, 38];
const LIT_RGB = [91, 84, 214];
const lerpRgb = (from: number[], k: number) => `rgb(${from.map((a, i) => Math.round(a + (LIT_RGB[i] - a) * k)).join(",")})`;

/* ---------------------------------------------------------------- the net */
type Net = { nodes: { n: [number, number, number]; size: number; ring: number }[]; edges: [number, number][] };
/** Layers from the far right (u = 1) to the orb's rim (u < 0). Seeded: the same field every time. */
function buildNet(): Net {
  const r = rng(20261205);
  const layers = [
    { u: 1.0, c: 30 },
    { u: 0.84, c: 28 },
    { u: 0.68, c: 25 },
    { u: 0.53, c: 21 },
    { u: 0.39, c: 16 },
    { u: 0.25, c: 12 },
    { u: 0.11, c: 9 },
    { u: -1, c: LINES[0].join("").length },
  ];
  const nodes: Net["nodes"] = [];
  const idx: number[][] = [];
  layers.forEach((L, j) => {
    const ids: number[] = [];
    for (let i = 0; i < L.c; i++) {
      const rim = L.u < 0;
      const v = -1 + (2 * (i + 0.5 + (rim ? 0 : (r() - 0.5) * 0.85))) / L.c;
      const w = rim ? 0 : r() * 2 - 1;
      const u = rim ? -1 : L.u + (r() - 0.5) * 0.06;
      ids.push(nodes.length);
      nodes.push({ n: [u, v, w], size: rim ? 0 : 2.4 + r() * 1.6 + (1 - j / layers.length) * 0.4, ring: r() < 0.22 ? 1 : 0 });
    }
    idx.push(ids);
  });
  const edges: [number, number][] = [];
  const d = (a: number, b: number) => {
    const A = nodes[a].n;
    const B = nodes[b].n;
    return (A[1] - B[1]) ** 2 + 0.35 * (A[2] - B[2]) ** 2;
  };
  for (let j = 0; j < idx.length - 1; j++) {
    const here = idx[j];
    const next = idx[j + 1];
    const fed = new Set<number>();
    for (const a of here) {
      const k = j === idx.length - 2 ? 2 : r() < 0.55 ? 2 : 3;
      [...next].sort((x, y) => d(a, x) - d(a, y)).slice(0, k).forEach((b) => {
        edges.push([a, b]);
        fed.add(b);
      });
    }
    for (const b of next) if (!fed.has(b)) edges.push([[...here].sort((x, y) => d(b, x) - d(b, y))[0], b]);
  }
  return { nodes, edges };
}

/* ---------------------------------------------------------------- shaders */
/* Where a node of the field sits. n.x is its depth in the field (1 = far
   right edge, 0 = next to the orb, < 0 = on the orb's rim), n.y its height
   (−1..1) and n.z its depth (−1..1). The field narrows into the orb. */
const PLACE = /* glsl */ `
uniform float uTime, uRim, uRight, uSpreadNear, uSpreadFar, uZNear, uZFar, uRw;
uniform float uReveal;
uniform vec2 uRimA;   // the arc of the rim the field feeds: from, to (radians)
uniform vec4 uWave;   // front x, strength, front x, strength
uniform vec2 uWaveId;
float hash(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
vec3 place(vec3 n) {
  if (n.x < 0.0) {
    float a = mix(uRimA.x, uRimA.y, (n.y + 1.0) * 0.5);
    return vec3(cos(a), sin(a), 0.0) * uRw * 0.97;
  }
  float u = n.x;
  float sy = mix(uSpreadNear, uSpreadFar, pow(u, 0.8));
  vec3 p = vec3(mix(uRim, uRight, u), n.y * sy, n.z * mix(uZNear, uZFar, u));
  p.y += 0.035 * sin(uTime * 0.8 + n.z * 7.0 + n.y * 4.0) * u;
  p.z += 0.05 * sin(uTime * 0.6 + n.y * 5.0) * u;
  return p;
}
/* edges are combed: cubic curves leaving and entering their nodes level */
vec3 wire(vec3 A, vec3 B, float t) {
  float h = 0.45 * (A.x - B.x);
  vec3 c1 = A - vec3(h, 0.0, 0.0), c2 = B + vec3(h, 0.0, 0.0);
  float m = 1.0 - t;
  return m * m * m * A + 3.0 * m * m * t * c1 + 3.0 * m * t * t * c2 + t * t * t * B;
}
float waveAt(float x) {
  float a = uWave.y * exp(-pow((x - uWave.x) / 0.42, 2.0));
  float b = uWave.w * exp(-pow((x - uWave.z) / 0.42, 2.0));
  return a + b;
}
`;

const EDGE_VS = /* glsl */ `
${PLACE}
attribute vec3 aA;
attribute vec3 aB;
attribute float aT;
attribute float aSeed;
varying float vT, vSeed, vXa, vXb, vDepth, vX;
void main() {
  vec3 A = place(aA);
  vec3 B = place(aB);
  vec3 p = wire(A, B, aT);
  vT = aT; vSeed = aSeed; vXa = A.x; vXb = B.x; vX = p.x;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vDepth = smoothstep(-2.6, 1.0, w.z);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const EDGE_FS = /* glsl */ `
${PLACE}
uniform vec3 uInk, uViolet;
varying float vT, vSeed, vXa, vXb, vDepth, vX;
/* one edge's pulse: where it is now along the edge (0 = right end), and
   whether it is lit. Ambient: each traversal is lit at random. Wave: the
   front crosses every lit edge, a little early or late. */
vec2 ambient(float seed) {
  float ph = uTime * (0.32 + 0.4 * hash(seed * 3.1)) + seed;
  return vec2(fract(ph), step(0.7, hash(floor(ph) * 1.7 + seed * 91.0)));
}
vec2 wavePulse(float seed, float X, float id) {
  float x = X + (hash(seed * 7.3) - 0.5) * 0.5;
  float f = (vXa - x) / max(vXa - vXb, 1e-3);
  float lit = step(hash(seed * 13.1 + id * 5.7), 0.72) * step(0.0, f) * step(f, 1.0);
  return vec2(f, lit);
}
float tail(float f, float len) { return smoothstep(f - len, f, vT) * step(vT, f); }
void main() {
  float vis = smoothstep(uReveal, uReveal + 0.7, vX);
  vec2 a = ambient(vSeed);
  vec2 w1 = wavePulse(vSeed, uWave.x, uWaveId.x);
  vec2 w2 = wavePulse(vSeed, uWave.z, uWaveId.y);
  float hot = max(a.y * tail(a.x, 0.34) * 0.8, max(w1.y * tail(w1.x, 0.5) * uWave.y, w2.y * tail(w2.x, 0.5) * uWave.w));
  float base = mix(0.06, 0.15, vDepth) + 0.08 * waveAt(vX);
  vec3 col = mix(uInk, uViolet, smoothstep(0.0, 0.3, hot));
  float alpha = (base + hot * 0.7) * vis;
  gl_FragColor = vec4(col, alpha);
}`;

const PULSE_VS = /* glsl */ `
${PLACE}
attribute vec3 aA;
attribute vec3 aB;
attribute float aSeed;
uniform float uMode, uDpr;
varying float vAlpha, vDepth;
vec2 ambient(float seed) {
  float ph = uTime * (0.32 + 0.4 * hash(seed * 3.1)) + seed;
  return vec2(fract(ph), step(0.7, hash(floor(ph) * 1.7 + seed * 91.0)));
}
void main() {
  vec3 A = place(aA);
  vec3 B = place(aB);
  float f, lit;
  if (uMode < 0.5) {
    vec2 a = ambient(aSeed); f = a.x; lit = a.y * 0.85;
  } else {
    float X = uMode < 1.5 ? uWave.x : uWave.z;
    float id = uMode < 1.5 ? uWaveId.x : uWaveId.y;
    float s = uMode < 1.5 ? uWave.y : uWave.w;
    float x = X + (hash(aSeed * 7.3) - 0.5) * 0.5;
    f = (A.x - x) / max(A.x - B.x, 1e-3);
    lit = step(hash(aSeed * 13.1 + id * 5.7), 0.72) * step(0.0, f) * step(f, 1.0) * s;
  }
  vec3 p = wire(A, B, clamp(f, 0.0, 1.0));
  vec4 w = modelMatrix * vec4(p, 1.0);
  vec4 mv = viewMatrix * w;
  vDepth = smoothstep(-2.6, 1.0, w.z);
  float vis = smoothstep(uReveal, uReveal + 0.7, p.x);
  // fade in as it leaves its node, out as it arrives
  float ends = smoothstep(0.0, 0.08, f) * smoothstep(1.0, 0.9, f);
  vAlpha = lit * vis * ends;
  gl_PointSize = vAlpha > 0.001 ? mix(3.4, 5.6, vDepth) * uDpr * (10.0 / -mv.z) : 0.0;
  gl_Position = projectionMatrix * mv;
}`;

const PULSE_FS = /* glsl */ `
uniform vec3 uViolet;
varying float vAlpha, vDepth;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.7, 1.0, r);
  gl_FragColor = vec4(uViolet, a * vAlpha * mix(0.7, 1.0, vDepth));
}`;

const NODE_VS = /* glsl */ `
${PLACE}
attribute float aSize;
attribute float aRing;
uniform float uDpr;
varying float vRing, vAct, vDepth, vVis, vPx;
void main() {
  vec3 p = place(position);
  vec4 w = modelMatrix * vec4(p, 1.0);
  vec4 mv = viewMatrix * w;
  vDepth = smoothstep(-2.6, 1.0, w.z);
  vAct = clamp(waveAt(p.x), 0.0, 1.0);
  vVis = smoothstep(uReveal, uReveal + 0.5, p.x);
  vRing = aRing;
  float s = aSize * (1.0 + 0.55 * vAct) * mix(0.8, 1.15, vDepth) * smoothstep(0.0, 0.4, vVis);
  vPx = s * uDpr * (10.0 / -mv.z);
  gl_PointSize = aSize > 0.0 ? vPx + 2.0 : 0.0;
  gl_Position = projectionMatrix * mv;
}`;

const NODE_FS = /* glsl */ `
uniform vec3 uInk, uViolet;
varying float vRing, vAct, vDepth, vVis, vPx;
void main() {
  float px = vPx + 2.0;
  float r = length(gl_PointCoord - 0.5) * px;      // device px from the centre
  float R = vPx * 0.5;
  float aa = 0.75;
  float disc = 1.0 - smoothstep(R - aa, R + aa, r);
  float ring = disc * smoothstep(R - 1.6 - aa, R - 1.6 + aa, r);
  float a = mix(disc, ring, vRing);
  vec3 col = mix(uInk, uViolet, vAct);
  gl_FragColor = vec4(col, a * vVis * mix(0.38, 0.92, vDepth));
}`;

/* The five strands: ribbons from the orb's rim to their output nodes, then a
   hairline on to the page's edge. A waveform rides on each while it searches. */
const STRAND_VS = /* glsl */ `
attribute float aS;
attribute float aSide;
uniform vec3 uP0, uM, uP1;
uniform float uTail, uAmp, uPhase, uTime, uWidth, uPx, uQ;
varying float vS, vSide, vW;
vec3 bez(vec3 a, vec3 b, vec3 c, vec3 d, float u) {
  float m = 1.0 - u;
  return m * m * m * a + 3.0 * m * m * u * b + 3.0 * m * u * u * c + u * u * u * d;
}
vec3 centre(float s) {
  if (s > 1.0) return uP1 + vec3(-(s - 1.0) * uTail, 0.0, 0.0);
  // out of its letter, down, and level under the word to past its end (a bus:
  // the five run stacked, in the order of their outputs)...
  if (s < uQ) {
    float dy = uP0.y - uM.y, dx = uP0.x - uM.x;
    return bez(uP0, uP0 + vec3(0.0, -0.95 * dy, 0.0), uM + vec3(min(dx * 0.7, dy * 2.2), 0.0, 0.0), uM, s / uQ);
  }
  // ...then combed out to its track, where it searches and calms
  float u = (s - uQ) / (1.0 - uQ);
  float h = 0.5 * (uM.x - uP1.x);
  vec3 c = bez(uM, uM - vec3(h, 0.0, 0.0), uP1 + vec3(h, 0.0, 0.0), uP1, u);
  float env = pow(sin(3.14159 * u), 1.4);
  c.y += uAmp * env * sin(6.2832 * 1.8 * u - uTime * 6.0 + uPhase);
  return c;
}
void main() {
  float s = aS;
  vec3 c = centre(s);
  vec3 d = centre(s + 0.003) - centre(s - 0.003);
  vec2 n = normalize(vec2(-d.y, d.x));
  float w = s > 1.0 ? 1.0 : uWidth * (0.25 + 0.75 * smoothstep(0.02, 0.4, s));
  w = max(w, 1.0) + 1.5; // + room for the anti-aliased edge
  vec3 p = c + vec3(n * aSide * 0.5 * w * uPx, 0.0);
  vS = s; vSide = aSide; vW = w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const STRAND_FS = /* glsl */ `
uniform vec3 uColor, uViolet;
uniform float uFront, uTime, uPhase, uAlpha, uSig, uSigS;
varying float vS, vSide, vW;
void main() {
  if (vS > uFront) discard;
  float edge = abs(vSide) * vW * 0.5;                // device-ish px from the centre line
  float half_ = (vW - 1.5) * 0.5;
  float a = 1.0 - smoothstep(half_ - 0.6, half_ + 0.6, edge);
  vec3 col = uColor;
  // the signal its letter sends out to the track
  float hl = uSig < 0.0 ? 0.0 : exp(-pow((vS - uSig) * 18.0, 2.0)) * step(vS, 1.0);
  col = mix(col, vec3(1.0), hl * 0.45 * uSigS);
  // it leaves its letter as a violet hairline and gathers its colour
  col = mix(uViolet, col, smoothstep(0.0, 0.22, vS));
  float fade = vS > 1.0 ? (1.0 - smoothstep(1.0, 1.0 + 0.32, vS)) * 0.35 : mix(0.55, 1.0, smoothstep(0.0, 0.25, vS));
  float head = smoothstep(uFront, uFront - 0.02, vS);
  gl_FragColor = vec4(col, a * fade * head * uAlpha);
}`;

const OUT_VS = /* glsl */ `
attribute vec3 aColor;
attribute float aPop;
uniform float uDpr, uSize;
varying vec3 vColor;
varying float vPx;
void main() {
  vColor = aColor;
  vPx = uSize * uDpr * aPop;
  gl_PointSize = vPx + 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const OUT_FS = /* glsl */ `
varying vec3 vColor;
varying float vPx;
void main() {
  float r = length(gl_PointCoord - 0.5) * (vPx + 2.0);
  float R = vPx * 0.5;
  float aa = 0.75;
  float disc = 1.0 - smoothstep(R - aa, R + aa, r);
  float ringW = max(1.6, vPx * 0.14);
  float ring = smoothstep(R - ringW - aa, R - ringW + aa, r);
  float dot_ = 1.0 - smoothstep(R * 0.38 - aa, R * 0.38 + aa, r);
  vec3 col = mix(vec3(1.0), vColor, max(ring, dot_));
  gl_FragColor = vec4(col, disc);
}`;

/* The sentence's wiring, in world space: the field's rim → line 1's letters,
   line 1's letters → line 2's letters. Each wire is drawn by the first signal
   that crosses it and carries a pulse every time a wave lands. aOff is when,
   after a landing, the signal enters the wire; aDur how long it takes. */
const WIRE_VS = /* glsl */ `
attribute float aT;
attribute float aOff;
attribute float aDur;
varying float vT, vOff, vDur;
void main() {
  vT = aT; vOff = aOff; vDur = aDur;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WIRE_FS = /* glsl */ `
uniform vec3 uInk, uViolet;
uniform float uTime, uFirst, uLand, uLandS;
varying float vT, vOff, vDur;
void main() {
  float drawn = (uTime - uFirst - vOff) / vDur;
  if (vT > drawn) discard;
  float f = (uTime - uLand - vOff) / vDur;
  float hot = uLandS * smoothstep(f - 0.45, f, vT) * step(vT, f) * step(f, 1.45);
  vec3 col = mix(uInk, uViolet, smoothstep(0.0, 0.35, hot));
  gl_FragColor = vec4(col, 0.17 + 0.68 * hot);
}`;

/* The letters' synapses: a dot over each letter where its signal arrives, one
   under it where it leaves. Ink at rest, violet while the letter fires. */
const DOT_VS = /* glsl */ `
attribute float aOff;
attribute float aKind;  // 0 = where a signal arrives (open ring), 1 = where it leaves (filled)
uniform float uDpr, uTime, uFirst, uLand, uLandS, uSize;
varying float vK, vOn, vR, vBox, vKind, vSpike;
void main() {
  vOn = smoothstep(0.0, 0.1, uTime - uFirst - aOff);
  float x = uTime - uLand - aOff;
  vK = x < 0.0 ? 0.0 : uLandS * exp(-x / 0.45) * smoothstep(0.0, 0.05, x);
  vSpike = x < 0.0 || x > 0.7 ? -1.0 : x / 0.7;
  vR = 0.5 * uSize * uDpr * (0.6 + 0.4 * vOn) * (1.0 + 0.3 * vK);
  vKind = aKind;
  vBox = 2.0 * (vR + 13.0 * uDpr) + 2.0;    // room for the spike ring
  gl_PointSize = vBox;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const DOT_FS = /* glsl */ `
uniform vec3 uInk, uViolet;
uniform float uDpr;
uniform float uLandS;
varying float vK, vOn, vR, vBox, vKind, vSpike;
void main() {
  float r = length(gl_PointCoord - 0.5) * vBox;  // device px from the centre
  float k = clamp(vK, 0.0, 1.0);
  vec3 ink = mix(uInk, uViolet, k);
  // a paper halo keeps the mark crisp on the orb
  float halo = 1.0 - smoothstep(vR + 1.2 * uDpr - 0.7, vR + 1.2 * uDpr + 0.7, r);
  float disc = 1.0 - smoothstep(vR - 0.7, vR + 0.7, r);
  float sw = 1.15 * uDpr;
  float ring = disc * smoothstep(vR - sw - 0.7, vR - sw + 0.7, r);
  // arriving: an open ring that fills while the letter fires; leaving: a disc
  float mark = vKind > 0.5 ? disc : max(ring, disc * k);
  vec4 c = vec4(vec3(1.0), halo * 0.85);
  c.rgb = mix(c.rgb, ink, mark);
  c.a = max(c.a, mark);
  // the spike: a hairline ring flares out from the mark as the letter fires
  if (vSpike >= 0.0) {
    float e = 1.0 - pow(1.0 - vSpike, 3.0);
    float rr = vR + 1.5 * uDpr + e * 11.0 * uDpr;
    float sp = (1.0 - smoothstep(0.0, 0.9 * uDpr, abs(r - rr))) * pow(1.0 - vSpike, 1.6) * 0.55 * uLandS;
    c.rgb = mix(c.rgb, uViolet, sp * (1.0 - mark));
    c.a = max(c.a, sp);
  }
  gl_FragColor = vec4(c.rgb, c.a * vOn);
}`;

/* The sentence itself, in three.js: every letter is a bevelled slab of Arimo
   Medium (built in Blender: public/aa107/solve-glyphs.glb, one mesh per letter
   shape) lit by a studio matcap (public/aa107/solve-matcap.png, generated with
   Codex GPT-6-Astra): deep ink satin, a lavender softbox on the upper left, a
   cool bounce under. A letter that fires goes violet from its edges in, and its
   highlight turns across the bevel. */
const GLYPHS_URL = "/aa107/solve-glyphs.glb";
const MATCAP_URL = "/aa107/solve-matcap.png";
/** Arimo Medium's advance widths (em), from the font the glyphs were built from. */
const ADVANCE: Record<string, number> = {
  "05D0": 0.646, "05D1": 0.6123, "05D4": 0.6479, "05D5": 0.2739, "05D7": 0.6724, "05D8": 0.6646,
  "05D9": 0.2739, "05DC": 0.5439, "05DE": 0.7002, "05E4": 0.624, "05E9": 0.7549, "05EA": 0.6997,
};
const GLYPH_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
void main() {
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const GLYPH_FS = /* glsl */ `
uniform sampler2D uMatcap;
uniform vec3 uViolet, uPaper;
uniform float uK, uAlpha, uSpin, uTone;
varying vec3 vN;
varying vec3 vView;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(-vView);
  // three's matcap lookup, turned by uSpin (the glint a firing letter gets)
  vec3 x = normalize(vec3(v.z, 0.0, -v.x));
  vec3 y = cross(v, x);
  vec2 m = vec2(dot(x, n), dot(y, n));
  float c = cos(uSpin), s = sin(uSpin);
  m = mat2(c, -s, s, c) * m;
  vec3 col = texture2D(uMatcap, m * 0.495 + 0.5).rgb;
  // the slab's walls stay ink; only the rounded bevel between wall and face catches the light
  float wall = smoothstep(0.82, 0.98, 1.0 - abs(n.z));
  col = mix(col, vec3(0.085, 0.08, 0.13), wall * 0.75);
  // the smaller line sits a step lighter, so the word the solver is after leads
  col = mix(col, uPaper, uTone);
  // firing: violet rises from the edges into the face
  float edge = 1.0 - abs(n.z);
  float lum = dot(col, vec3(0.3, 0.55, 0.15));
  vec3 lit = uViolet * (0.7 + 1.4 * lum) + vec3(0.25, 0.24, 0.4) * pow(edge, 1.5);
  // the signal reaches the edges first, then fills the face
  col = mix(col, lit, clamp(uK * (0.55 + 1.2 * smoothstep(0.05, 0.6, edge)), 0.0, 1.0));
  gl_FragColor = vec4(col, uAlpha);
}`;

/* The orb: ElevenLabs UI's Orb shader (polar ovals + two noisy rings through a
   four-stop ramp), with procedural noise in place of its perlin texture, the
   centre lifted to pearl for the sentence, and its muted well and shadow drawn
   in the same pass. */
const ORB_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const ORB_FS = /* glsl */ `
uniform float uTime, uAnim, uIn, uOut, uAlpha;
uniform vec2 uRip;     // two ripples' progress (0..1), < 0 = none
uniform float uTicks[12]; // the port: the angles where the field's signals cross into the sentence's wires
uniform float uGateR, uGateLit;
uniform float uOffsets[7];
uniform vec3 uC1, uC2, uInk, uViolet;
varying vec2 vUv;
const float PI = 3.14159265358979;
const float QUAD = 2.0;
vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float noise2D(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float n = mix(mix(dot(hash2(i), f), dot(hash2(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
                mix(dot(hash2(i + vec2(0, 1)), f - vec2(0, 1)), dot(hash2(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
  return 0.5 + 0.5 * n;
}
float perlin(vec2 p) { return 0.65 * noise2D(p * 4.0) + 0.35 * noise2D(p * 9.0 + 3.1); }
bool drawOval(vec2 pu, float a, float b, bool rev, float soft, out vec4 color) {
  float oval = (pu.x * pu.x) / (a * a) + (pu.y * pu.y) / (b * b);
  float edge = smoothstep(1.0, 1.0 - soft, oval);
  if (edge > 0.0) {
    float g = rev ? (1.0 - (pu.x / a + 1.0) / 2.0) : ((pu.x / a + 1.0) / 2.0);
    g = mix(0.5, g, 0.1);
    color = vec4(vec3(g), 0.85 * edge);
    return true;
  }
  return false;
}
vec3 ramp(float g, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
  if (g < 0.33) return mix(c1, c2, g * 3.0);
  if (g < 0.66) return mix(c2, c3, (g - 0.33) * 3.0);
  return mix(c3, c4, (g - 0.66) * 3.0);
}
float flow(vec3 d, float t) { return mix(perlin(vec2(t, d.x / 2.0)), perlin(vec2(t, d.y / 2.0)), d.z); }
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * QUAD;          // 1 = the orb's edge
  float radius = length(p);
  float aa = fwidth(radius) * 1.2;
  // --- a landing wave answered: hairline ripples leave the orb (ElevenLabs' voice rings)
  vec4 rip = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    float d = i == 0 ? uRip.x : uRip.y;
    if (d < 0.0 || d > 1.0) continue;
    float rr = 1.04 + 0.5 * (1.0 - pow(1.0 - d, 2.6));
    float line = 1.0 - smoothstep(0.0, aa * 1.1, abs(radius - rr));
    rip = max(rip, vec4(uViolet, line * pow(1.0 - d, 1.8) * 0.22 * smoothstep(0.0, 0.06, d)));
  }
  if (radius > 1.04 + aa) {
    float sh0 = exp(-pow(max(length(p * vec2(1.0, 1.08) - vec2(0.0, -0.07)) - 0.92, 0.0) / 0.13, 2.0)) * 0.07;
    float hair0 = (1.0 - smoothstep(0.0, aa * 1.2, abs(radius - 1.03))) * 0.05;
    float a0 = max(sh0, hair0);
    float A = rip.a + a0 * (1.0 - rip.a);
    vec3 C = mix(uInk, uViolet, rip.a / max(A, 1e-4));
    gl_FragColor = vec4(C, A * uAlpha);
    return;
  }
  // --- outside: the shadow, the muted well, its hairline
  vec4 outC = vec4(0.0);
  float sh = exp(-pow(max(length(p * vec2(1.0, 1.08) - vec2(0.0, -0.07)) - 0.92, 0.0) / 0.13, 2.0));
  outC = vec4(uInk, sh * 0.07);
  float well = 1.03;
  float inWell = 1.0 - smoothstep(well - aa, well + aa, radius);
  vec3 wellC = mix(vec3(0.944, 0.944, 0.958), vec3(0.982, 0.982, 0.99), smoothstep(-1.0, 1.0, p.y));
  outC = mix(outC, vec4(wellC, 1.0), inWell);
  float hair = (1.0 - smoothstep(0.0, aa * 1.2, abs(radius - well))) * 0.05;
  outC = mix(outC, vec4(uInk, 1.0), hair);
  // --- inside: the ElevenLabs orb
  float theta = atan(p.y, p.x);
  if (theta < 0.0) theta += 2.0 * PI;
  vec3 dec = vec3(theta / (2.0 * PI), mod(theta / (2.0 * PI) + 0.5, 1.0) + 1.0, abs(theta / PI - 1.0));
  float nz = flow(dec, radius * 0.03 - uAnim * 0.2) - 0.5;
  theta = mod(theta + nz * mix(0.08, 0.25, uOut) + uAnim * 0.16, 2.0 * PI);
  vec4 color = vec4(1.0);
  float originals[7] = float[7](0.0, 0.5 * PI, 1.0 * PI, 1.5 * PI, 2.0 * PI, 2.5 * PI, 3.0 * PI);
  for (int i = 0; i < 7; i++) {
    float c = originals[i] + 0.5 * sin(uTime / 20.0 + uOffsets[i]);
    float n = perlin(vec2(mod(c + uTime * 0.05, 1.0), 0.5));
    float a = 0.62 + n * 0.45;
    float b = n * mix(3.5, 2.5, uIn);
    // the true angle between them (the original's three-way min misses a wrap for c > 3π: a seam)
    float dT = abs(mod(theta - c + PI, 2.0 * PI) - PI);
    // toward the centre the ovals widen and merge (in polar form they would meet in a line)
    dT *= mix(0.2, 1.0, smoothstep(0.0, 0.75, radius));
    vec4 oc;
    if (drawOval(vec2(dT, radius), a, b, i - (i / 2) * 2 == 1, 0.85, oc)) {
      color.rgb = mix(color.rgb, oc.rgb, oc.a);
    }
  }
  float r1 = 1.0 + (mix(noise2D(vec2(dec.x, uTime * 0.1) * 5.0), noise2D(vec2(dec.y, uTime * 0.1) * 5.0), dec.z) - 0.5) * 2.5 * 0.45;
  float r2 = 0.9 + (mix(noise2D(vec2(dec.x, uTime * 0.1) * 6.0), noise2D(vec2(dec.y, uTime * 0.1) * 6.0), dec.z) - 0.5) * 5.0 * 0.2;
  float in1 = radius + uIn * 0.2;
  float in2 = radius + uIn * 0.15;
  float ring1 = smoothstep(r1 - 0.01, r1 + 0.01, in2) * mix(0.2, 0.6, uIn);
  float ring2 = smoothstep(r2 - 0.05, r2 + 0.05, in1) * mix(0.15, 0.45, uIn);
  float ringA = max(ring1, ring2);
  color.rgb = 1.0 - (1.0 - color.rgb) * (1.0 - vec3(ringA));
  float lum = color.r;
  // the pearl: the middle is lifted toward white, where the words sit
  // (near the centre the polar ovals' edges pinch to radial lines: the pearl hides them)
  lum = mix(lum, 0.975, 0.92 * (1.0 - smoothstep(0.12, 0.82, radius)));
  vec3 orb = ramp(lum, vec3(0.0), uC1, uC2, vec3(1.0));
  // the well's inset shadow, a little heavier at the top
  float inset = smoothstep(0.9, 1.0, radius) * (0.03 + 0.04 * smoothstep(-0.2, 1.0, p.y));
  orb = mix(orb, uInk, inset);
  float inOrb = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.2, radius);
  vec4 col = mix(outC, vec4(orb, 1.0), inOrb);
  // the port on the rim: a hairline arc through the entry points, a tick at each
  float ang = atan(p.y, p.x);
  float a0 = uTicks[0], a1 = uTicks[11];
  float inArc = smoothstep(a0 - 0.06, a0 - 0.01, ang) * (1.0 - smoothstep(a1 + 0.01, a1 + 0.06, ang));
  float arc = (1.0 - smoothstep(0.0, aa * 1.1, abs(radius - uGateR))) * inArc;
  float tick = 0.0;
  for (int i = 0; i < 12; i++) {
    float d = abs(ang - uTicks[i]) * radius;              // distance across, in orb units
    float along = abs(radius - uGateR + 0.008);
    tick = max(tick, (1.0 - smoothstep(aa * 0.5, aa * 1.4, d)) * (1.0 - smoothstep(0.014, 0.014 + aa, along)));
  }
  float port = max(arc * 0.6, tick * 0.7) * (0.16 + 0.5 * uGateLit);
  col.rgb = mix(col.rgb, uViolet, port);
  gl_FragColor = vec4(col.rgb, col.a * uAlpha);
}`;

/* ------------------------------------------------------------- component */
export default function SolveCanvas({ onFail }: { onFail: () => void }) {
  const reduce = useReducedMotion();

  useEffect(() => {
    /* ---------- the layer, outside React's tree so it can fade out after unmount */
    const root = document.createElement("div");
    root.className = "am-solve lgr-vars";
    root.style.setProperty("--am-solve-face", face.style.fontFamily);
    root.dir = "rtl";
    root.setAttribute("role", "status");
    root.setAttribute("aria-live", "polite");
    const canvas = document.createElement("canvas");
    canvas.className = "am-solve-canvas";
    canvas.setAttribute("aria-hidden", "true");
    const core = document.createElement("div");
    core.className = "am-solve-core";
    const says = document.createElement("p");
    says.className = "am-solve-says";
    says.setAttribute("aria-label", SENTENCE);
    const letters: HTMLSpanElement[] = [];
    const rowBase: HTMLSpanElement[] = [];
    LINES.forEach((line, li) => {
      const row = document.createElement("span");
      row.className = "am-solve-line";
      row.dataset.line = String(li + 1);
      row.setAttribute("aria-hidden", "true");
      // a zero-size box sitting on the row's baseline: where the letters stand
      const base = document.createElement("span");
      base.className = "am-solve-base";
      row.append(base);
      rowBase.push(base);
      line.forEach((w, i) => {
        const s = document.createElement("span");
        s.className = "am-solve-w";
        // letters, each one a neuron (Hebrew letters do not join, so nothing breaks)
        for (const ch of w) {
          const l = document.createElement("span");
          l.className = "am-solve-l";
          l.textContent = ch;
          s.append(l);
          letters.push(l);
        }
        row.append(s);
        if (i < line.length - 1) row.append(" ");
      });
      says.append(row);
    });
    // the caption: a small five-bar voice (ElevenLabs' bar visualiser, in the
    // track colours) and the step it is on
    const step = document.createElement("p");
    step.className = "am-solve-step";
    const bars = document.createElement("span");
    bars.className = "am-solve-bars";
    bars.setAttribute("aria-hidden", "true");
    const barEls = KEYS.map((k) => {
      const b = document.createElement("i");
      b.style.background = TRACK_HEX[TRACK_PATH[k]];
      bars.append(b);
      return b;
    });
    const stepText = document.createElement("span");
    stepText.className = "am-solve-stept";
    stepText.textContent = STEPS_COPY[0];
    step.append(bars, stepText);
    core.append(says);
    const key = document.createElement("ol");
    key.className = "am-solve-key";
    key.setAttribute("aria-label", "המסלולים");
    const keyItems = KEYS.map((k) => {
      const li = document.createElement("li");
      li.textContent = TRACK_SHORT[k];
      key.append(li);
      return li;
    });
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "am-solve-x";
    cancel.innerHTML = "ביטול <kbd>Esc</kbd>";
    // the sheet under the layer owns closing (its Esc handler); the button only asks it
    cancel.addEventListener("click", () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    // the caption sits under the orb, out of the wiring's way
    root.append(canvas, core, step, key, cancel);
    document.body.append(root);

    /* ---------- three */
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch {
      root.remove();
      onFail();
      return;
    }
    renderer.setClearColor(0x000000, 0);
    const scene = new Scene();
    const camera = new PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    const field = new Group();
    // still: the rim's nodes must stay where the sentence's wires leave them
    field.rotation.set(-0.05, 0.2, 0);
    scene.add(field);

    const shared = {
      uTime: { value: 0 },
      uRim: { value: 2 },
      uRight: { value: 6 },
      uSpreadNear: { value: 1 },
      uSpreadFar: { value: 2.6 },
      uZNear: { value: 0.3 },
      uZFar: { value: 1.6 },
      uRw: { value: 1.6 },
      uReveal: { value: 99 },
      // vec4/vec2 uniforms as plain arrays: three uploads them as they are
      uWave: { value: new Float32Array([99, 0, 99, 0]) },
      uWaveId: { value: new Float32Array([0, 0]) },
      uDpr: { value: 1 },
      uInk: { value: INK },
      uViolet: { value: VIOLET },
      uRimA: { value: new Float32Array([RIM_A[0], RIM_A[1]]) },
    };

    const net = buildNet();
    const r = rng(77);
    const E = net.edges.length;
    // edges: K straight pieces along each combed curve
    const K = 14;
    const eA = new Float32Array(E * K * 6);
    const eB = new Float32Array(E * K * 6);
    const eT = new Float32Array(E * K * 2);
    const eS = new Float32Array(E * K * 2);
    const pA = new Float32Array(E * 3);
    const pB = new Float32Array(E * 3);
    const pS = new Float32Array(E);
    net.edges.forEach(([a, b], i) => {
      const A = net.nodes[a].n;
      const B = net.nodes[b].n;
      const seed = r() * 100;
      for (let k = 0; k < K; k++)
        for (let v = 0; v < 2; v++) {
          const j = (i * K + k) * 2 + v;
          eA.set(A, j * 3);
          eB.set(B, j * 3);
          eT[j] = (k + v) / K;
          eS[j] = seed;
        }
      pA.set(A, i * 3);
      pB.set(B, i * 3);
      pS[i] = seed;
    });
    const edgeGeo = new BufferGeometry();
    edgeGeo.setAttribute("position", new BufferAttribute(new Float32Array(E * K * 6), 3));
    edgeGeo.setAttribute("aA", new BufferAttribute(eA, 3));
    edgeGeo.setAttribute("aB", new BufferAttribute(eB, 3));
    edgeGeo.setAttribute("aT", new BufferAttribute(eT, 1));
    edgeGeo.setAttribute("aSeed", new BufferAttribute(eS, 1));
    const flat = { transparent: true, depthTest: false, depthWrite: false, side: DoubleSide };
    const edgeMat = new ShaderMaterial({ ...flat, uniforms: shared, vertexShader: EDGE_VS, fragmentShader: EDGE_FS });
    const edges = new LineSegments(edgeGeo, edgeMat);
    edges.frustumCulled = false;
    field.add(edges);
    // pulses: one ambient set and one per live wave, all on the same edges
    const pulseGeo = new BufferGeometry();
    pulseGeo.setAttribute("position", new BufferAttribute(new Float32Array(E * 3), 3));
    pulseGeo.setAttribute("aA", new BufferAttribute(pA, 3));
    pulseGeo.setAttribute("aB", new BufferAttribute(pB, 3));
    pulseGeo.setAttribute("aSeed", new BufferAttribute(pS, 1));
    const pulseMats = [0, 1, 2].map(
      (m) =>
        new ShaderMaterial({ ...flat, uniforms: { ...shared, uMode: { value: m } }, vertexShader: PULSE_VS, fragmentShader: PULSE_FS }),
    );
    // nodes
    const N = net.nodes.length;
    const nP = new Float32Array(N * 3);
    const nSize = new Float32Array(N);
    const nRing = new Float32Array(N);
    net.nodes.forEach((d, i) => {
      nP.set(d.n, i * 3);
      nSize[i] = d.size;
      nRing[i] = d.ring;
    });
    const nodeGeo = new BufferGeometry();
    nodeGeo.setAttribute("position", new BufferAttribute(nP, 3));
    nodeGeo.setAttribute("aSize", new BufferAttribute(nSize, 1));
    nodeGeo.setAttribute("aRing", new BufferAttribute(nRing, 1));
    const nodeMat = new ShaderMaterial({ ...flat, uniforms: shared, vertexShader: NODE_VS, fragmentShader: NODE_FS });
    const nodes = new Points(nodeGeo, nodeMat);
    nodes.frustumCulled = false;
    pulseMats.forEach((m) => {
      const pts = new Points(pulseGeo, m);
      pts.frustumCulled = false;
      field.add(pts);
    });
    field.add(nodes);

    // strands
    const SEG = 220;
    const TAIL_S = 1.34;
    const sGeo = new BufferGeometry();
    {
      const aS = new Float32Array((SEG + 1) * 2);
      const aSide = new Float32Array((SEG + 1) * 2);
      const index: number[] = [];
      for (let i = 0; i <= SEG; i++) {
        const s = (i / SEG) * TAIL_S;
        aS[i * 2] = s;
        aS[i * 2 + 1] = s;
        aSide[i * 2] = -1;
        aSide[i * 2 + 1] = 1;
        if (i < SEG) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      sGeo.setAttribute("position", new BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
      sGeo.setAttribute("aS", new BufferAttribute(aS, 1));
      sGeo.setAttribute("aSide", new BufferAttribute(aSide, 1));
      sGeo.setIndex(index);
    }
    const strandMats = KEYS.map(
      (_, i) =>
        new ShaderMaterial({
          ...flat,
          uniforms: {
            uP0: { value: new Vector3() },
            uP1: { value: new Vector3() },
            uTail: { value: 1 },
            uAmp: { value: 0 },
            uPhase: { value: i * 1.7 + 0.4 },
            uTime: shared.uTime,
            uWidth: { value: 4 },
            uPx: { value: 0.01 },
            uColor: { value: TRACK_RGB[i] },
            uViolet: { value: VIOLET },
            uFront: { value: 0 },
            uAlpha: { value: 1 },
            uM: { value: new Vector3() },
            uQ: { value: 0.4 },
            uSig: { value: -1 },
            uSigS: { value: 0 },
          },
          vertexShader: STRAND_VS,
          fragmentShader: STRAND_FS,
        }),
    );
    strandMats.forEach((m) => {
      const mesh = new Mesh(sGeo, m);
      mesh.frustumCulled = false;
      scene.add(mesh);
    });
    // output nodes
    const outGeo = new BufferGeometry();
    const outPos = new Float32Array(15);
    const outPop = new Float32Array(5);
    const outCol = new Float32Array(15);
    TRACK_RGB.forEach((c, i) => outCol.set([c.x, c.y, c.z], i * 3));
    outGeo.setAttribute("position", new BufferAttribute(outPos, 3));
    outGeo.setAttribute("aColor", new BufferAttribute(outCol, 3));
    outGeo.setAttribute("aPop", new BufferAttribute(outPop, 1));
    const outMat = new ShaderMaterial({
      ...flat,
      uniforms: { uDpr: shared.uDpr, uSize: { value: 15 } },
      vertexShader: OUT_VS,
      fragmentShader: OUT_FS,
    });
    const outs = new Points(outGeo, outMat);
    outs.frustumCulled = false;
    scene.add(outs);

    // the sentence's wiring: rim → line 1, line 1 → line 2 (topology set in layout)
    const N1 = LINES[0].join("").length;
    const N2 = LINES[1].join("").length;
    const WK = 24; // straight pieces per wire
    const MAXW = N1 + N1 * 2 + N2;
    const chain = { uFirst: { value: bigWave(0) + CROSS }, uLand: { value: -99 }, uLandS: { value: 0 } };
    const wireGeo = new BufferGeometry();
    const wPos = new Float32Array(MAXW * WK * 6);
    const wT = new Float32Array(MAXW * WK * 2);
    const wOff = new Float32Array(MAXW * WK * 2);
    const wDur = new Float32Array(MAXW * WK * 2);
    wireGeo.setAttribute("position", new BufferAttribute(wPos, 3));
    wireGeo.setAttribute("aT", new BufferAttribute(wT, 1));
    wireGeo.setAttribute("aOff", new BufferAttribute(wOff, 1));
    wireGeo.setAttribute("aDur", new BufferAttribute(wDur, 1));
    const wireMat = new ShaderMaterial({
      ...flat,
      uniforms: { uTime: shared.uTime, uInk: shared.uInk, uViolet: shared.uViolet, ...chain },
      vertexShader: WIRE_VS,
      fragmentShader: WIRE_FS,
    });
    const wires = new LineSegments(wireGeo, wireMat);
    wires.frustumCulled = false;
    scene.add(wires);
    const MAXD = N1 * 2 + N2 + KEYS.length;
    const dotGeo = new BufferGeometry();
    const dPos = new Float32Array(MAXD * 3);
    const dOff = new Float32Array(MAXD);
    const dKind = new Float32Array(MAXD);
    dotGeo.setAttribute("position", new BufferAttribute(dPos, 3));
    dotGeo.setAttribute("aOff", new BufferAttribute(dOff, 1));
    dotGeo.setAttribute("aKind", new BufferAttribute(dKind, 1));
    const dotMat = new ShaderMaterial({
      ...flat,
      uniforms: { uTime: shared.uTime, uInk: shared.uInk, uViolet: shared.uViolet, uDpr: shared.uDpr, uSize: { value: 4 }, ...chain },
      vertexShader: DOT_VS,
      fragmentShader: DOT_FS,
    });
    const dots = new Points(dotGeo, dotMat);
    dots.frustumCulled = false;
    scene.add(dots);
    // when, after a landing, each letter fires (line 1, then line 2)
    let fire1: number[] = [];
    let fire2: number[] = [];

    // the orb, first: the field, the wiring and the strands all draw over it
    const orbRand = rng(1000);
    const orbMat = new ShaderMaterial({
      ...flat,
      uniforms: {
        uTime: { value: 0 },
        uAnim: { value: 0 },
        uIn: { value: 0 },
        uOut: { value: 0.3 },
        uAlpha: { value: 0 },
        uOffsets: { value: new Float32Array(Array.from({ length: 7 }, () => orbRand() * Math.PI * 2)) },
        uC1: { value: ORB_DEEP },
        uC2: { value: ORB_SOFT },
        uInk: { value: INK },
        uViolet: { value: VIOLET },
        uRip: { value: new Float32Array([-1, -1]) },
        uTicks: { value: new Float32Array(12) },
        uGateR: { value: 0.95 },
        uGateLit: { value: 0 },
      },
      vertexShader: ORB_VS,
      fragmentShader: ORB_FS,
    });
    const orb = new Mesh(new PlaneGeometry(2, 2), orbMat);
    orb.frustumCulled = false;
    orb.renderOrder = -1;
    scene.add(orb);

    // the sentence's 3D letters, once Blender's glyphs and the matcap arrive
    const glyphMats: ShaderMaterial[] = [];
    const glyphMeshes: Mesh[] = [];
    let matcap: Texture | null = null;
    let has3d = false;
    const assets = Promise.all([
      new GLTFLoader().loadAsync(GLYPHS_URL),
      new TextureLoader().loadAsync(MATCAP_URL),
    ]).then(([gltf, tex]) => {
      matcap = tex;
      const byCode = new Map<string, BufferGeometry>();
      gltf.scene.traverse((o) => {
        if (!(o as Mesh).isMesh) return;
        const code = o.name.replace(/^g/, "");
        // each letter turns about its own middle: move its origin from the pen
        // position to the centre of its advance, on the baseline
        const geo = (o as Mesh).geometry;
        geo.translate(-(ADVANCE[code] ?? 0.6) / 2, 0, 0);
        byCode.set(code, geo);
      });
      letters.forEach((l, i) => {
        const code = (l.textContent ?? "").charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
        const geo = byCode.get(code);
        if (!geo) throw new Error(`no glyph ${code}`);
        const mat = new ShaderMaterial({
          transparent: true,
          depthTest: true,
          depthWrite: true,
          uniforms: {
            uMatcap: { value: tex },
            uViolet: { value: VIOLET },
            uPaper: { value: vec("#f4f3f8") },
            uK: { value: 0 },
            uAlpha: { value: 0 },
            uSpin: { value: 0 },
            uTone: { value: i < LINES[0].join("").length ? 0.16 : 0 },
          },
          vertexShader: GLYPH_VS,
          fragmentShader: GLYPH_FS,
        });
        const mesh = new Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        mesh.userData.adv = ADVANCE[code] ?? 0.6;
        scene.add(mesh);
        glyphMats.push(mat);
        glyphMeshes.push(mesh);
      });
      has3d = true;
      root.classList.add("am-solve-3d");
    });

    /* ---------- layout: everything in world units from the viewport */
    let W = 1;
    let H = 1;
    let Rw = 1.6;
    let px = 0.005; // world units per css px
    let letterInk: number[][] = [];
    const layout = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      const halfH = 10 * Math.tan((15 * Math.PI) / 180);
      const halfW = halfH * camera.aspect;
      px = (2 * halfH) / H;
      // the orb holds the sentence with room to spare
      const text = says.getBoundingClientRect();
      const Rpx = Math.min(0.4 * H, Math.max(0.3 * H, Math.hypot(text.width / 2, text.height / 2 + 30) + 56));
      Rw = Rpx * px;
      step.style.top = `${Math.min(H / 2 + Rpx + 30, H - 44)}px`;
      shared.uRw.value = Rw;
      shared.uRim.value = Rw * 1.22;
      shared.uRight.value = halfW * 1.18 + 0.4;
      shared.uSpreadNear.value = Rw * 0.62;
      shared.uSpreadFar.value = halfH * 1.05;
      shared.uZNear.value = 0.25;
      shared.uZFar.value = 1.7;
      shared.uDpr.value = dpr;
      orb.scale.setScalar(Rw * 2);
      // ---- the sentence as neurons: where each letter's glyph starts and ends
      const toW = (sx: number, sy: number) => new Vector3((sx - W / 2) * px, (H / 2 - sy) * px, 0);
      const ctx = document.createElement("canvas").getContext("2d");
      const glyph = letters.map((l, i) => {
        const b = l.getBoundingClientRect();
        const cs = getComputedStyle(l);
        const fs = parseFloat(cs.fontSize);
        let asc = 0.72 * fs;
        let desc = 0;
        if (ctx) {
          ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const m = ctx.measureText(l.textContent ?? "");
          asc = m.actualBoundingBoxAscent;
          desc = Math.max(0, m.actualBoundingBoxDescent);
        }
        const base = rowBase[i < N1 ? 0 : 1].getBoundingClientRect().bottom;
        return { x: b.left + b.width / 2, top: base - asc, bottom: base + desc, fs };
      });
      const g1 = glyph.slice(0, N1);
      const g2 = glyph.slice(N1);
      // the 3D letters stand exactly where the (invisible) HTML letters stand
      glyphMeshes.forEach((m, i) => {
        const g = glyph[i];
        const k = g.fs * px;
        const base = rowBase[i < N1 ? 0 : 1].getBoundingClientRect().bottom;
        m.scale.setScalar(k);
        m.userData.home = new Vector3((g.x - W / 2) * px, (H / 2 - base) * px, 0);
        m.userData.em = k;
        m.position.copy(m.userData.home);
      });
      const inDot1 = g1.map((g) => toW(g.x, g.top - 0.2 * g.fs));
      const outDot1 = g1.map((g) => toW(g.x, g.bottom + 0.2 * g.fs));
      const inDot2 = g2.map((g) => toW(g.x, g.top - 0.13 * g.fs));
      const outDot2 = g2.map((g) => toW(g.x, g.bottom + 0.11 * g.fs));
      // the rim's nodes, in the world (the field is turned): one per letter of line 1
      field.updateMatrixWorld(true);
      const rimNodes = net.nodes.filter((d) => d.n[0] < 0);
      const rimW = rimNodes.map((d) => {
        const a = RIM_A[0] + (RIM_A[1] - RIM_A[0]) * ((d.n[1] + 1) / 2);
        return new Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(Rw * 0.97).applyMatrix4(field.matrixWorld);
      });
      // the port drawn on the orb: where each rim node projects, in the orb's units
      {
        const ticks = orbMat.uniforms.uTicks.value as Float32Array;
        let rSum = 0;
        rimW.forEach((v, i) => {
          const k = 10 / (10 - v.z) / Rw;
          ticks[i] = Math.atan2(v.y * k, v.x * k);
          rSum += Math.hypot(v.x * k, v.y * k);
        });
        orbMat.uniforms.uGateR.value = rSum / rimW.length;
      }
      // the chain's timing: the lowest rim node feeds the nearest letter (the
      // first one read), the highest arcs over all of them to the last
      fire1 = g1.map((_, r) => IN_DUR + 0.034 * r);
      const comb: [number, number][] = [];
      const fed = new Set<number>();
      g1.forEach((a, i) => {
        g2.map((b, j) => [Math.abs(b.x - a.x), j] as const)
          .sort((x, y) => x[0] - y[0])
          .slice(0, 2)
          .forEach(([, j]) => {
            comb.push([i, j]);
            fed.add(j);
          });
      });
      g2.forEach((b, j) => {
        if (fed.has(j)) return;
        const i = g1.map((a, k) => [Math.abs(b.x - a.x), k] as const).sort((x, y) => x[0] - y[0])[0][1];
        comb.push([i, j]);
      });
      fire2 = g2.map((_, j) => Math.min(...comb.filter(([, jj]) => jj === j).map(([i]) => fire1[i] + COMB_DUR)));
      // the wires
      let nW = 0;
      const put = (pts: (u: number) => Vector3, off: number, dur: number) => {
        for (let k = 0; k < WK; k++)
          for (let v = 0; v < 2; v++) {
            const j = (nW * WK + k) * 2 + v;
            const u = (k + v) / WK;
            wPos.set(pts(u).toArray(), j * 3);
            wT[j] = u;
            wOff[j] = off;
            wDur[j] = dur;
          }
        nW++;
      };
      const cubic = (A: Vector3, c1: Vector3, c2: Vector3, B: Vector3) => (u: number) => {
        const m = 1 - u;
        return A.clone()
          .multiplyScalar(m * m * m)
          .addScaledVector(c1, 3 * m * m * u)
          .addScaledVector(c2, 3 * m * u * u)
          .addScaledVector(B, u * u * u);
      };
      rimW.forEach((A, r) => {
        const B = inDot1[r];
        const dx = A.x - B.x;
        const h = Math.max(A.y - B.y, 0) * 0.85 + 0.12 * Math.abs(dx);
        put(cubic(A, A.clone().add(new Vector3(-0.55 * dx, 0, 0)), B.clone().add(new Vector3(0, h, 0)), B), 0, fire1[r]);
      });
      comb.forEach(([i, j]) => {
        const A = outDot1[i];
        const B = inDot2[j];
        const h = 0.5 * (A.y - B.y);
        put(cubic(A, A.clone().add(new Vector3(0, -h, 0)), B.clone().add(new Vector3(0, h, 0)), B), fire1[i], COMB_DUR);
      });
      wireGeo.setDrawRange(0, nW * WK * 2);
      (["position", "aT", "aOff", "aDur"] as const).forEach((n) => (wireGeo.attributes[n].needsUpdate = true));
      // the dots: in and out of every letter of line 1, into every letter of line 2, out of the strands' five
      let nD = 0;
      const dot = (v: Vector3, off: number, kind: number) => {
        dPos.set(v.toArray(), nD * 3);
        dKind[nD] = kind;
        dOff[nD++] = off;
      };
      inDot1.forEach((v, i) => dot(v, fire1[i], 0));
      outDot1.forEach((v, i) => dot(v, fire1[i], 1));
      inDot2.forEach((v, j) => dot(v, fire2[j], 0));
      STRAND_LETTER.forEach((j) => dot(outDot2[j], fire2[j], 1));
      dotGeo.setDrawRange(0, nD);
      dotGeo.attributes.position.needsUpdate = true;
      dotGeo.attributes.aOff.needsUpdate = true;
      dotGeo.attributes.aKind.needsUpdate = true;
      dotMat.uniforms.uSize.value = Math.max(4.4, Math.min(6, g2[0].fs * 0.058));

      // ---- the strands: out of five letters of "האופטימלי", down, and away to the left
      const xOut = -(Rw + 0.58 * (halfW - Rw));
      const gap = Math.min(0.3 * halfH, (Rw * 1.9) / 4);
      const projected: { x: number; y: number }[] = [];
      const wordLeft = toW(Math.min(...g2.map((g) => g.x)) - 0.55 * g2[0].fs, 0).x;
      const base2 = toW(0, rowBase[1].getBoundingClientRect().bottom).y;
      strandMats.forEach((m, i) => {
        const P0 = outDot2[STRAND_LETTER[i]];
        const M = new Vector3(wordLeft, base2 - (0.32 + 0.17 * i) * g2[0].fs * px, 0);
        const P1 = new Vector3(xOut, (2 - i) * gap, 0);
        m.uniforms.uP0.value.copy(P0);
        m.uniforms.uM.value.copy(M);
        m.uniforms.uP1.value.copy(P1);
        const l1 = P0.y - M.y + (P0.x - M.x);
        const l2 = M.distanceTo(P1) * 1.08;
        m.uniforms.uQ.value = l1 / (l1 + l2);
        m.uniforms.uTail.value = (halfW + xOut + 0.2) / (TAIL_S - 1);
        m.uniforms.uPx.value = px;
        outPos.set([xOut, (2 - i) * gap, 0], i * 3);
        const v = new Vector3(xOut, (2 - i) * gap, 0).project(camera);
        projected.push({ x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H });
      });
      outGeo.attributes.position.needsUpdate = true;
      keyItems.forEach((li, i) => {
        li.style.left = `${projected[i].x - 16}px`;
        li.style.top = `${projected[i].y}px`;
      });
      // each letter's own ink, which its firing lifts toward violet and back
      letters.forEach((l) => (l.style.color = ""));
      letterInk = letters.map((l) => (getComputedStyle(l).color.match(/\d+(\.\d+)?/g) ?? ["27", "26", "38"]).slice(0, 3).map(Number));
    };

    /* ---------- one frame at time t (seconds) */
    let leaving = false;
    let shownStep = -1;
    let stepSince = 0;
    const draw = (t: number, still = false) => {
      shared.uTime.value = t;
      if (!leaving) root.style.opacity = String(smoother(t / 0.28));
      // the field draws in from the right
      const rightX = shared.uRight.value;
      shared.uReveal.value = rightX + 0.8 - (rightX + Rw + 1.6) * smoother((t - FIELD_IN.at) / FIELD_IN.dur);
      // waves: the latest big one and the small one between big ones
      const rimX = Rw;
      const span = rightX - rimX;
      const k = lastBig(t);
      const front = (at: number) => rightX - ((t - at) / CROSS) * span;
      const live = (at: number, s: number) => (t >= at && t <= at + CROSS * 1.35 ? s * smoother((at + CROSS * 1.35 - t) / 0.3) : 0);
      const W0 = bigWave(k);
      const small = t >= LOOP_AT ? bigWave(k) + PERIOD / 2 : 99;
      const prevBig = k > 0 ? bigWave(k - 1) : -99;
      const w2at = t >= small ? small : prevBig;
      const w2s = t >= small ? 0.45 : k > 0 ? 1 : 0;
      const wv = shared.uWave.value;
      wv[0] = front(W0);
      wv[1] = live(W0, 1);
      wv[2] = front(w2at);
      wv[3] = live(w2at, w2s);
      const wid = shared.uWaveId.value;
      wid[0] = k * 2;
      wid[1] = t >= small ? k * 2 + 1 : (k - 1) * 2;
      // the orb: blooms, breathes like ElevenLabs' "thinking", rings when a wave lands
      const bloom = smoother((t - ORB_IN.at) / ORB_IN.dur);
      orb.scale.setScalar(Rw * 2 * (0.94 + 0.06 * outExpo((t - ORB_IN.at) / ORB_IN.dur)));
      const hit = (at: number, s: number) => {
        const d = t - at;
        return d < 0 ? 0 : s * (1 - Math.exp(-d / 0.06)) * Math.exp(-d / 0.55);
      };
      const land = hit(W0 + CROSS, 1) + hit(w2at + CROSS, w2s * 0.8);
      const first = bigWave(0) + CROSS;
      const talkAt = first + IN_DUR + 0.2;
      const talk = smoother((t - talkAt) / 0.3) * (1 - smoother((t - talkAt - STRAND_DUR - 0.3) / 0.6));
      const ou = orbMat.uniforms;
      ou.uTime.value = t * 0.5;
      ou.uAnim.value = t * 0.78 + talk * 0.4;
      ou.uIn.value = clamp01(0.38 + 0.07 * Math.sin(t * 0.7) + 0.05 * Math.sin(t * 2.1) * Math.sin(t * 0.37 + 1.2) + 0.4 * land);
      ou.uOut.value = clamp01(0.48 + 0.12 * Math.sin(t * 1.05 + 0.6) + 0.3 * talk);
      ou.uAlpha.value = bloom;
      const landed = Math.max(W0 + CROSS <= t ? W0 + CROSS : -99, w2s > 0 && w2at + CROSS <= t ? w2at + CROSS : -99);
      // the sentence's chain answers the latest landing, as strong as its wave
      const landS = landed === W0 + CROSS ? 1 : w2at + CROSS === landed ? w2s : 0;
      chain.uLand.value = landed;
      ou.uGateLit.value = still ? 0 : land;
      chain.uLandS.value = still ? 0 : landS;
      const fires = (off: number) => {
        const x = t - landed - off;
        return still || x < 0 ? 0 : landS * Math.exp(-x / 0.45) * smoother(x / 0.06);
      };
      const rp = ou.uRip.value as Float32Array;
      rp[0] = still ? -1 : (t - landed) / 1.5;
      rp[1] = still ? -1 : (t - landed - 0.22) / 1.5;
      // the strands: drawn out once the first wave lands, then calm; every big wave stirs them
      const from = sharesFor(k - 1);
      const to = sharesFor(k);
      const mixK = k === 0 ? 1 : smoother((t - (W0 + CROSS)) / 0.9);
      const stir = k === 0 ? 0 : hit(W0 + CROSS, 1);
      strandMats.forEach((m, i) => {
        // each strand is drawn out of its letter the first time that letter fires
        const fire = fire2[STRAND_LETTER[i]] ?? 0.5;
        const at = first + fire;
        const f = smoother((t - at) / STRAND_DUR);
        m.uniforms.uFront.value = f <= 0 ? -1 : f * TAIL_S + 0.002;
        const search = Math.exp(-Math.max(0, t - at - 0.15) / 0.42);
        m.uniforms.uAmp.value = (0.8 + 24 * search + 10 * stir) * px;
        const share = from[i] + (to[i] - from[i]) * mixK;
        m.uniforms.uWidth.value = 1.4 + 22 * share; // css px
        outPop[i] = outExpo((t - (at + STRAND_DUR * 0.82)) / 0.5);
        // and carries a signal out to its track every time its letter fires
        const sx = (t - landed - fire) / 0.75;
        m.uniforms.uSig.value = still || sx < 0 || sx > 1.2 ? -1 : sx;
        m.uniforms.uSigS.value = landS;
      });
      outGeo.attributes.aPop.needsUpdate = true;
      keyItems.forEach((li, i) => {
        const a = smoother((t - KEY_IN.at - i * 0.05) / KEY_IN.dur);
        li.style.opacity = String(a);
        li.style.transform = `translate(-100%, -50%) translateX(${(1 - a) * 6}px)`;
      });
      // the 3D letters: they rise and turn up into place, right to left, then fire with the chain
      glyphMeshes.forEach((m, i) => {
        const x = (t - LETTERS.at - i * LETTERS.gap) / LETTERS.dur;
        const e = outExpo(x);
        const home = m.userData.home as Vector3 | undefined;
        if (!home) return;
        const em = m.userData.em as number;
        m.position.set(home.x, home.y - (1 - e) * 0.5 * em, home.z - (1 - e) * 0.6 * em);
        const u = glyphMats[i].uniforms;
        u.uAlpha.value = smoother(x * 1.8);
        const off = i < fire1.length ? fire1[i] : fire2[i - fire1.length] ?? 9;
        const k = (i < fire1.length ? 0.85 : 1) * fires(off);
        u.uK.value = k;
        // at rest a slow wave turns the letters a little, right to left, so their
        // bevels catch the light; a letter that fires turns once toward it
        const wave = still ? 0.12 : 0.16 * Math.sin(t * 1.1 + (home.x / Rw) * 2.6);
        const sinceFire = t - landed - off;
        const turn = still || sinceFire < 0 || sinceFire > 0.9 ? 0 : Math.sin(Math.PI * smoother(sinceFire / 0.9)) * 0.55 * Math.min(1, landS * 1.4);
        m.rotation.set(-(1 - e) * 1.15 + 0.06, -wave - turn, 0);
        u.uSpin.value = still ? 0 : 0.6 * turn;
      });
      // the HTML letters only show if the 3D ones never arrived
      if (!has3d) letters.forEach((l, i) => {
        const x = (t - LETTERS.at - i * LETTERS.gap) / LETTERS.dur;
        const e = outExpo(x);
        l.style.opacity = String(smoother(x * 1.6));
        l.style.filter = x >= 0.6 ? "" : `blur(${(1 - smoother(x / 0.6)) * 5}px)`;
        l.style.transform = x >= 1 ? "" : `translateY(${(1 - e) * 0.62}em)`;
      });
      // each letter lights as its signal reaches it: line 1 from the rim, line 2 from line 1
      if (!has3d) letters.forEach((l, i) => {
        const k = i < fire1.length ? 0.8 * fires(fire1[i]) : fires(fire2[i - fire1.length] ?? 9);
        l.style.color = k < 0.01 ? "" : lerpRgb(letterInk[i] ?? INK_RGB, k);
      });
      // the five-bar voice: ElevenLabs' "thinking" pattern, a soft travelling ripple
      barEls.forEach((b, i) => {
        const h = still ? 0.45 + 0.1 * Math.cos(i * 1.3) : 0.32 + 0.68 * Math.abs(Math.sin(t * 3.1 - i * 0.62)) * (0.75 + 0.25 * Math.sin(t * 1.7 + i));
        b.style.transform = `scaleY(${h.toFixed(3)})`;
      });
      // the caption under it
      const st = still ? 0 : stepAt(t);
      if (st !== shownStep) {
        shownStep = st;
        stepSince = Math.floor(t) === 0 ? 0 : t;
        stepText.textContent = STEPS_COPY[st];
      }
      const ca = still ? 1 : smoother((t - Math.max(stepSince, CAPTION_AT)) / 0.5);
      step.style.opacity = String(smoother((t - CAPTION_AT) / 0.5));
      stepText.style.opacity = String(ca);
      stepText.style.transform = `translateY(${(1 - ca) * 4}px)`;
      if (still) step.style.opacity = "1";
      renderer.render(scene, camera);
    };

    /* ---------- run */
    let clock = 0;
    let last = -1;
    let raf = 0;
    const onResize = () => {
      layout();
      if (reduce) draw(SETTLED, true);
    };
    window.addEventListener("resize", onResize);
    const start = () => {
      layout();
      if (reduce) {
        draw(SETTLED, true);
        return;
      }
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (document.hidden) {
          last = -1;
          return;
        }
        // a slow frame slows the arc a little instead of skipping it
        if (last >= 0) clock += Math.min(0.1, (now - last) / 1000);
        last = now;
        draw(clock);
      };
      raf = requestAnimationFrame(tick);
    };
    // the face must be in before the words are measured (it loads on first use)
    let alive = true;
    const fam = face.style.fontFamily;
    const faces = document.fonts
      ? Promise.all(["400", "500"].map((w) => document.fonts.load(`${w} 64px ${fam}`, SENTENCE))).then(() => document.fonts.ready)
      : Promise.resolve();
    // ...and so must the letters' 3D shapes; without them the HTML letters stand in
    Promise.race([Promise.all([faces, assets.catch(() => undefined)]), new Promise((r) => window.setTimeout(r, 1800))]).then(() => alive && start());
    root.style.opacity = "0";

    return () => {
      alive = false;
      window.removeEventListener("resize", onResize);
      // a calm exit: the layer fades while the field keeps moving, then everything goes
      if (leaving) return;
      leaving = true;
      root.style.pointerEvents = "none";
      root.classList.add("am-solve-out");
      window.setTimeout(() => {
        cancelAnimationFrame(raf);
        edgeGeo.dispose();
        pulseGeo.dispose();
        nodeGeo.dispose();
        sGeo.dispose();
        outGeo.dispose();
        orb.geometry.dispose();
        wireGeo.dispose();
        dotGeo.dispose();
        new Set(glyphMeshes.map((m) => m.geometry)).forEach((g) => g.dispose());
        glyphMats.forEach((m) => m.dispose());
        (matcap as Texture | null)?.dispose();
        [edgeMat, nodeMat, outMat, orbMat, wireMat, dotMat, ...pulseMats, ...strandMats].forEach((m) => m.dispose());
        renderer.dispose();
        renderer.forceContextLoss();
        root.remove();
      }, reduce ? 0 : 460);
    };
  }, [reduce, onFail]);

  return null;
}
