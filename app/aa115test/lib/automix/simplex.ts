// The mixed-integer solver's inner loop: yalps 0.6.4 (MIT, https://github.com/Ivordir/YALPS) and the binary heap it
// uses (heap.js), the same steps on the same numbers in the same order, so every answer is the bit it was; written for
// this engine's one use (minimize, binaries, checkCycles, a node cap and no clock).
//
// What differs is only speed (speed pass, 2026-12-20; a household of 32 rows solves 31,000 models in 2 million pivots):
//   · the pivots run in WebAssembly on the processor's vector instructions (simplex-core.as.txt). A browser without
//     them gets the same steps in JavaScript below, on the same memory;
//   · a model solved before in this worker is answered from memory (a third of a large household's models are exact
//     repeats, met again by another goal or a nested build). The key is four running sums over every number of the
//     tableau with its place, its size and the node cap.
// AUTOMIX_NO_MEMO=1 remembers nothing and AUTOMIX_NO_WASM=1 runs the JavaScript twin: scripts/aa111-speed-proof.mts holds
// whole sheets to the same bytes both ways, and scripts/aa111-simplex-check.mts the solver to yalps' own answers.

import { CORE } from "./simplex-core";

export type Coefs = Map<string, number>;
export type Bound = { min?: number; max?: number; equal?: number };
export type SimplexModel = { objective: string; constraints: Map<string, Bound>; variables: Map<string, Coefs>; binaries: string[] };
export type SimplexStatus = "optimal" | "timedout" | "infeasible" | "unbounded" | "cycled";
export type SimplexSolution = { status: SimplexStatus; result: number; variables: [string, number][] };

const PRECISION = 1e-8;
const MAX_PIVOTS = 8192;
const TINY = 1e-16;
const envOn = (k: string) => typeof process !== "undefined" && process.env?.[k] === "1";

/**
 * One tableau in the shared memory: h rows of w doubles at `m`, `s` apart (w padded to a cache line; the padding is
 * zero), column 0 the right-hand side and row 0 the objective,
 * each variable's place at `pos`, each place's variable at `at` (int32). Offsets in bytes.
 */
type Tab = { m: number; w: number; s: number; h: number; pos: number; at: number };
type Core = { phase1: (t: Tab, hist: number) => number; branch: (t: Tab, to: Tab, cuts: number, n: number) => void; outcome: () => number };

/* ----------------------------------------------------------- the memory */
let memory: { buffer: ArrayBufferLike } | WebAssembly.Memory = { buffer: new ArrayBuffer(1 << 20) };
let F = new Float64Array(memory.buffer);
let I = new Int32Array(memory.buffer);
const views = () => {
  if (F.buffer !== memory.buffer) {
    F = new Float64Array(memory.buffer);
    I = new Int32Array(memory.buffer);
  }
};
/** The first byte this module uses (the compiled core keeps its own data below it). */
const BASE = 65_536;
function room(bytes: number): void {
  if (memory.buffer.byteLength >= bytes) return;
  if (memory instanceof Object && "grow" in memory) memory.grow(Math.ceil((bytes * 1.3 - memory.buffer.byteLength) / 65_536));
  else memory = { buffer: new ArrayBuffer(Math.ceil((bytes * 1.3) / 8) * 8) };
  views();
}

/* ------------------------------------------------- the steps, in JavaScript */
let jsOutcome = NaN;
const STATUS: SimplexStatus[] = ["optimal", "infeasible", "cycled", "unbounded"];

function pivot(t: Tab, row: number, col: number): void {
  const { w, s, h } = t;
  const m = t.m >> 3;
  const pos = t.pos >> 2;
  const at = t.at >> 2;
  const base = m + row * s;
  const q = F[base + col];
  const leaving = I[at + w + row];
  const entering = I[at + col];
  I[at + w + row] = entering;
  I[at + col] = leaving;
  I[pos + leaving] = col;
  I[pos + entering] = w + row;
  for (let c = 0; c < w; c++) {
    const v = F[base + c];
    F[base + c] = v > TINY || v < -TINY ? v / q : 0;
  }
  F[base + col] = 1 / q;
  for (let r = 0, o = m; r < h; r++, o += s) {
    if (r === row) continue;
    const k = F[o + col];
    if (!(k > TINY || k < -TINY)) continue;
    for (let c = 0; c < w; c++) F[o + c] -= k * F[base + c];
    F[o + col] = -k / q;
  }
}
/** The last pivots, as (leaving, entering) pairs: a run of them repeated is a cycle. */
function cycles(hist: number, it: number, t: Tab, row: number, col: number): boolean {
  const H = hist >> 2;
  I[H + 2 * it] = I[(t.at >> 2) + t.w + row];
  I[H + 2 * it + 1] = I[(t.at >> 2) + col];
  const n = it + 1;
  for (let len = 6; len <= n >> 1; len++) {
    let same = true;
    for (let i = 0; i < len; i++) {
      const x = H + 2 * (n - 1 - i);
      if (I[x] !== I[x - 2 * len] || I[x + 1] !== I[x + 1 - 2 * len]) {
        same = false;
        break;
      }
    }
    if (same) return true;
  }
  return false;
}
function phase2(t: Tab, hist: number): number {
  const { w, s, h } = t;
  const m = t.m >> 3;
  for (let it = 0; it < MAX_PIVOTS; it++) {
    let col = 0;
    let value = PRECISION;
    for (let c = 1; c < w; c++) {
      const v = F[m + c];
      if (v > value) {
        value = v;
        col = c;
      }
    }
    if (col === 0) {
      jsOutcome = F[m];
      return 0;
    }
    let row = 0;
    let least = Infinity;
    for (let r = 1, o = m + s; r < h; r++, o += s) {
      const v = F[o + col];
      if (v <= PRECISION) continue;
      const ratio = F[o] / v;
      if (ratio < least) {
        row = r;
        least = ratio;
        if (ratio <= PRECISION) break;
      }
    }
    if (row === 0) {
      jsOutcome = col;
      return 3;
    }
    if (cycles(hist, it, t, row, col)) break;
    pivot(t, row, col);
  }
  jsOutcome = NaN;
  return 2;
}
const inScript: Core = {
  phase1(t, hist) {
    const { w, s, h } = t;
    const m = t.m >> 3;
    for (let it = 0; it < MAX_PIVOTS; it++) {
      let row = 0;
      let rhs = -PRECISION;
      for (let r = 1, o = m + s; r < h; r++, o += s) {
        const v = F[o];
        if (v < rhs) {
          rhs = v;
          row = r;
        }
      }
      if (row === 0) return phase2(t, hist);
      const base = m + row * s;
      let col = 0;
      let most = -Infinity;
      for (let c = 1; c < w; c++) {
        const k = F[base + c];
        if (k < -PRECISION) {
          const ratio = -F[m + c] / k;
          if (ratio > most) {
            most = ratio;
            col = c;
          }
        }
      }
      if (col === 0) {
        jsOutcome = NaN;
        return 1;
      }
      if (cycles(hist, it, t, row, col)) break;
      pivot(t, row, col);
    }
    jsOutcome = NaN;
    return 2;
  },
  branch(t, to, cuts, n) {
    const { w, s, h } = t;
    const m = to.m >> 3;
    F.copyWithin(m, t.m >> 3, (t.m >> 3) + s * h);
    for (let i = 0; i < n; i++) {
      const c = (cuts >> 3) + i * 3;
      const sign = F[c];
      const value = F[c + 2];
      const r = m + (h + i) * s;
      const p = I[(t.pos >> 2) + F[c + 1]];
      if (p < w) {
        F.fill(0, r, r + s);
        F[r] = sign * value;
        F[r + p] = sign;
      } else {
        const o = m + (p - w) * s;
        F[r] = sign * (value - F[o]);
        for (let k = 1; k < s; k++) F[r + k] = -sign * F[o + k];
      }
    }
    const len = w + h;
    I.copyWithin(to.pos >> 2, t.pos >> 2, (t.pos >> 2) + len);
    I.copyWithin(to.at >> 2, t.at >> 2, (t.at >> 2) + len);
    for (let i = len; i < len + n; i++) I[(to.pos >> 2) + i] = I[(to.at >> 2) + i] = i;
  },
  outcome: () => jsOutcome,
};

/* ------------------------------------------------- the same, compiled */
function compiled(): Core | null {
  if (envOn("AUTOMIX_NO_WASM") || typeof WebAssembly === "undefined") return null;
  try {
    const bytes = Uint8Array.from(atob(CORE), (c) => c.charCodeAt(0));
    const x = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports as unknown as {
      memory: WebAssembly.Memory;
      outcome: WebAssembly.Global;
      phase1: (m: number, w: number, s: number, h: number, pos: number, at: number, hist: number) => number;
      branch: (m: number, w: number, s: number, h: number, pos: number, at: number, cm: number, cpos: number, cat: number, cuts: number, n: number) => void;
    };
    memory = x.memory;
    views();
    return {
      phase1: (t, hist) => x.phase1(t.m, t.w, t.s, t.h, t.pos, t.at, hist),
      branch: (t, to, cuts, n) => x.branch(t.m, t.w, t.s, t.h, t.pos, t.at, to.m, to.pos, to.at, cuts, n),
      outcome: () => x.outcome.value as number,
    };
  } catch {
    // (No vector instructions here, or WebAssembly not allowed on the page: the twin above.)
    return null;
  }
}
let core: Core | null = null;

const round = (x: number) => {
  const r = Math.round(1 / PRECISION);
  return Math.round((x + Number.EPSILON) * r) / r;
};
let outcome = NaN;
function run(t: Tab, hist: number): SimplexStatus {
  const s = STATUS[core!.phase1(t, hist)];
  outcome = s === "optimal" ? round(core!.outcome()) : core!.outcome();
  return s;
}

/* -------------------------------------------------- the heap (heap.js / heapq) */
type Cut = [number, number, number];
type Branch = [number, Cut[]];
function down(a: Branch[], start: number, pos: number): void {
  const item = a[pos];
  while (pos > start) {
    const up = (pos - 1) >> 1;
    const parent = a[up];
    if (!(item[0] - parent[0] < 0)) break;
    a[pos] = parent;
    pos = up;
  }
  a[pos] = item;
}
function push(a: Branch[], x: Branch): void {
  a.push(x);
  down(a, 0, a.length - 1);
}
function pop(a: Branch[]): Branch {
  const last = a.pop()!;
  if (!a.length) return last;
  const top = a[0];
  a[0] = last;
  const end = a.length;
  let pos = 0;
  let child = 1;
  while (child < end) {
    const right = child + 1;
    if (right < end && !(a[child][0] - a[right][0] < 0)) child = right;
    a[pos] = a[child];
    pos = child;
    child = 2 * pos + 1;
  }
  a[pos] = last;
  down(a, 0, pos);
  return top;
}

/* --------------------------------------------------------- branch and cut */
let fracVar = 0;
let fracVal = 0;
function mostFractional(t: Tab, ints: Int32Array): number {
  let highest = 0;
  fracVar = 0;
  fracVal = 0;
  const pos = t.pos >> 2;
  const m = t.m >> 3;
  for (let i = 0; i < ints.length; i++) {
    const row = I[pos + ints[i]] - t.w;
    if (row < 0) continue;
    const v = F[m + row * t.s];
    const f = Math.abs(v - Math.round(v));
    if (f > highest) {
      highest = f;
      fracVar = ints[i];
      fracVal = v;
    }
  }
  return highest;
}

function branchAndCut(t: Tab, spare: [Tab, Tab], hist: number, cutsAt: number, ints: Int32Array, first: number, tolerance: number, maxIterations: number): { tab: Tab; status: SimplexStatus; result: number } {
  if (mostFractional(t, ints) <= PRECISION) return { tab: t, status: "optimal", result: first };
  const branches: Branch[] = [];
  push(branches, [first, [[-1, fracVar, Math.ceil(fracVal)]]]);
  push(branches, [first, [[1, fracVar, Math.floor(fracVal)]]]);
  let [cand, best] = spare;
  // (Minimizing: yalps' sign is −1.)
  const enough = first * (1 + tolerance);
  let found = false;
  let bestEval = Infinity;
  let bestTab = t;
  let it = 0;
  while (it < maxIterations && branches.length && bestEval >= enough) {
    const [relaxed, cuts] = pop(branches);
    if (relaxed > bestEval) break;
    for (let i = 0, c = cutsAt >> 3; i < cuts.length; i++, c += 3) {
      F[c] = cuts[i][0];
      F[c + 1] = cuts[i][1];
      F[c + 2] = cuts[i][2];
    }
    core!.branch(t, cand, cutsAt, cuts.length);
    cand.h = t.h + cuts.length;
    const status = run(cand, hist);
    const result = outcome;
    if (status === "optimal" && result < bestEval) {
      if (mostFractional(cand, ints) <= PRECISION) {
        found = true;
        bestEval = result;
        bestTab = cand;
        [cand, best] = [best, cand];
      } else {
        const variable = fracVar;
        const value = fracVal;
        const up: Cut[] = [];
        const low: Cut[] = [];
        for (const cut of cuts) {
          if (cut[1] === variable) (cut[0] < 0 ? low : up).push(cut);
          else {
            up.push(cut);
            low.push(cut);
          }
        }
        low.push([1, variable, Math.floor(value)]);
        up.push([-1, variable, Math.ceil(value)]);
        push(branches, [result, up]);
        push(branches, [result, low]);
      }
    }
    it++;
  }
  const unfinished = it >= maxIterations && branches.length > 0 && bestEval >= enough;
  return { tab: bestTab, status: unfinished ? "timedout" : !found ? "infeasible" : "optimal", result: found ? bestEval : NaN };
}

/* ------------------------------------------------------------- the model */
const NO_MEMO = envOn("AUTOMIX_NO_MEMO");
/** Answers by model: the status, the result, and each column's value (a column's name is the caller's). */
const seen = new Map<string, { status: SimplexStatus; result: number; at: Int32Array; val: Float64Array }>();
const SEEN_MAX = 60_000;
export const SIMPLEX_STATS = { solves: 0, repeats: 0 };

/** Four running sums over every number that is not zero, each with its place. */
function keyOf(from: number, n: number, binaries: Int32Array, tail: string): string {
  let a = 0x9e3779b9 | 0;
  let b = 0x85ebca6b | 0;
  let c = 0xc2b2ae35 | 0;
  let d = 0x27d4eb2f | 0;
  for (let i = from >> 2, end = i + 2 * n, k = 1; i < end; i += 2, k++) {
    const lo = I[i];
    const hi = I[i + 1];
    if ((lo | (hi & 0x7fffffff)) === 0) continue;
    a = (Math.imul(a ^ lo, 0x01000193) + k) | 0;
    b = Math.imul(b ^ hi, 0x5bd1e995) ^ (b >>> 13);
    c = Math.imul((c + hi) | 0, 0x1b873593) ^ (c >>> 15) ^ k;
    d = (Math.imul(d ^ lo, 0xcc9e2d51) + (d >>> 16)) | 0;
  }
  for (let i = 0; i < binaries.length; i++) {
    a = Math.imul(a ^ binaries[i], 0x01000193);
    d = Math.imul((d + binaries[i]) | 0, 0xcc9e2d51) ^ (d >>> 14);
  }
  return `${a},${b},${c},${d},${tail}`;
}

export function solveModel(model: SimplexModel, tolerance: number, maxIterations: number): SimplexSolution {
  core ??= compiled() ?? inScript;
  SIMPLEX_STATS.solves++;
  const names = Array.from(model.variables.keys());
  const bin = new Set(model.binaries);
  const ints = new Int32Array(names.reduce((n, k) => n + (bin.has(k) ? 1 : 0), 0));
  for (let i = 0, j = 0; i < names.length; i++) if (bin.has(names[i])) ints[j++] = i + 1;
  // Rows: an upper bound, a lower bound (its sign turned), or both, in the constraints' own order.
  const rows = new Map<string, { row: number; lo: number; hi: number }>();
  let count = 1;
  for (const [k, c] of Array.from(model.constraints)) {
    const lo = c.equal ?? c.min ?? -Infinity;
    const hi = c.equal ?? c.max ?? Infinity;
    rows.set(k, { row: count, lo, hi });
    count += (Number.isFinite(lo) ? 1 : 0) + (Number.isFinite(hi) ? 1 : 0);
  }
  const w = names.length + 1;
  const h = count + ints.length;
  const s = (w + 7) & ~7;
  const size = s * h;
  // The root, two spare tableaux with room for every cut, the pivots' history, the cuts. Each on a cache line.
  const tall = h + ints.length * 2;
  const pad = (x: number) => (x + 63) & ~63;
  const mBytes = pad(s * tall * 8);
  const pBytes = pad((w + tall) * 4);
  const tab = (i: number): Tab => ({ m: BASE + i * mBytes, w, s, h, pos: BASE + 3 * mBytes + 2 * i * pBytes, at: BASE + 3 * mBytes + (2 * i + 1) * pBytes });
  const cutsAt = BASE + 3 * mBytes + 6 * pBytes;
  const hist = cutsAt + pad((ints.length * 2 + 2) * 24);
  room(hist + (MAX_PIVOTS + 1) * 8);
  const t = tab(0);
  const m = t.m >> 3;
  F.fill(0, m, m + size);
  let col = 1;
  for (const coefs of Array.from(model.variables.values())) {
    coefs.forEach((v, k) => {
      if (k === model.objective) F[m + col] = -v;
      const r = rows.get(k);
      if (!r) return;
      const o = m + r.row * s + col;
      if (r.hi !== Infinity) {
        F[o] = v;
        if (r.lo !== -Infinity) F[o + s] = -v;
      } else if (r.lo !== -Infinity) F[o] = -v;
    });
    col++;
  }
  rows.forEach((r) => {
    const o = m + r.row * s;
    if (r.hi !== Infinity) {
      F[o] = r.hi;
      if (r.lo !== -Infinity) F[o + s] = -r.lo;
    } else if (r.lo !== -Infinity) F[o] = -r.lo;
  });
  for (let b = 0; b < ints.length; b++) {
    F[m + (count + b) * s] = 1;
    F[m + (count + b) * s + ints[b]] = 1;
  }
  const key = NO_MEMO ? "" : keyOf(t.m, size, ints, `${w},${h},${tolerance},${maxIterations}`);
  const hit = NO_MEMO ? undefined : seen.get(key);
  if (hit) {
    SIMPLEX_STATS.repeats++;
    return { status: hit.status, result: hit.result, variables: Array.from(hit.at, (i, j) => [names[i], hit.val[j]]) };
  }
  for (let i = 0; i < w + h; i++) I[(t.pos >> 2) + i] = I[(t.at >> 2) + i] = i;
  let status = run(t, hist);
  let result = outcome;
  let end = t;
  if (ints.length && status === "optimal") {
    const r = branchAndCut(t, [tab(1), tab(2)], hist, cutsAt, ints, result, tolerance, maxIterations);
    status = r.status;
    result = r.result;
    end = r.tab;
  }
  const at: number[] = [];
  const val: number[] = [];
  if (status === "optimal" || (status === "timedout" && !Number.isNaN(result))) {
    for (let i = 0; i < names.length; i++) {
      const row = I[(end.pos >> 2) + i + 1] - w;
      const v = row >= 0 ? F[(end.m >> 3) + row * s] : 0;
      if (v > PRECISION) {
        at.push(i);
        val.push(round(v));
      }
    }
  } else if (status === "unbounded") {
    const v = I[(end.at >> 2) + result] - 1;
    result = -Infinity;
    if (v >= 0 && v < names.length) {
      at.push(v);
      val.push(Infinity);
    }
  } else result = NaN;
  if (!NO_MEMO) {
    if (seen.size >= SEEN_MAX) seen.clear();
    seen.set(key, { status, result, at: Int32Array.from(at), val: Float64Array.from(val) });
  }
  return { status, result, variables: at.map((i, j) => [names[i], val[j]]) };
}
