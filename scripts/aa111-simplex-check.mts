// simplex.ts against the library it is a port of: random mixed-integer models shaped like the engine's, the same status,
// result and values from yalps and from the port (AUTOMIX_NO_WASM=1: from its JavaScript twin).
// Run: npx tsx --tsconfig tsconfig.json scripts/aa111-simplex-check.mts [--n 20000] [--seed 1]
import { solve } from "yalps";
import { solveModel, SIMPLEX_STATS } from "../app/aa111test/lib/automix/simplex";

const arg = (k: string, d: number) => (process.argv.includes(k) ? Number(process.argv[process.argv.indexOf(k) + 1]) : d);
let s = arg("--seed", 1) * 2654435761;
const rnd = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const N = arg("--n", 20_000);
const tally: Record<string, number> = {};
let bad = 0;
for (let i = 0; i < N; i++) {
  const [vars, rows] = [2 + Math.floor(rnd() * 24), 1 + Math.floor(rnd() * 22)];
  const C = new Map<string, { min?: number; max?: number; equal?: number }>();
  for (let r = 0; r < rows; r++) {
    const b = Math.round((rnd() * 40 - 6) * 100) / 100;
    const k = rnd();
    C.set(`r${r}`, k < 0.55 ? { max: b } : k < 0.8 ? { min: b * 0.4 } : k < 0.9 ? { min: b * 0.2, max: Math.abs(b) + 4 } : { equal: Math.abs(b) * 0.3 });
  }
  const V = new Map<string, Map<string, number>>();
  for (let v = 0; v < vars; v++) {
    const m = new Map<string, number>([["obj", Math.round((rnd() * 12 - 3) * 1000) / 1000]]);
    for (let r = 0; r < rows; r++) if (rnd() < 0.45) m.set(`r${r}`, Math.round((rnd() * 10 - 3) * 1000) / 1000);
    V.set(`v${v}`, m);
  }
  const binaries = Array.from(V.keys()).filter(() => rnd() < 0.4);
  const cap = rnd() < 0.2 ? 3 + Math.floor(rnd() * 20) : 1500;
  const a = solve({ direction: "minimize", objective: "obj", constraints: C, variables: V, binaries }, { tolerance: 1e-7, maxIterations: cap, checkCycles: true });
  const b = solveModel({ objective: "obj", constraints: C, variables: V, binaries }, 1e-7, cap);
  tally[a.status] = (tally[a.status] ?? 0) + 1;
  const text = (x: { status: string; result: number; variables: [string, number][] }) => JSON.stringify([x.status, Object.is(x.result, -0) ? 0 : String(x.result), x.variables.map(([k, v]) => [k, String(v)])]);
  if (text(a as never) !== text(b)) {
    if (bad++ < 5) console.log(`  x model ${i}: yalps ${text(a as never).slice(0, 200)} · port ${text(b).slice(0, 200)}`);
  }
}
console.log(`${N} models ${JSON.stringify(tally)}, ${bad} different, ${SIMPLEX_STATS.repeats} repeats`);
process.exit(bad ? 1 : 0);
