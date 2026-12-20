// The speed pass changes no answer: one household's sheet built four ways, compared byte for byte on /aa111test.
//   plain    everything remembered, one worker (the way a browser without helpers runs it)
//   beside   with the two helpers in processes of their own, as the sheet runs it: what they hand over is taken
//   fresh    AUTOMIX_NO_MEMO=1, nothing remembered              (--deep)
//   script   AUTOMIX_NO_WASM=1, the JavaScript twin             (--deep)
// --wide turns each case through a request for cash, the override, a typed budget, a free property and a fixed lender kind.
// The modes are of one code: old against new is the report comparison, and the solver against yalps is
// scripts/aa111-simplex-check.mts. The worker's own timer and error paths are not run here.
// Run: npx tsx --tsconfig tsconfig.json scripts/aa111-speed-proof.mts <dir with cases/*.json and market.json> [ids…] [--deep] [--every n/k]
import fs from "node:fs";
import path from "node:path";
import { fork, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildAutoMix, buildBeside, helperBuild, Waiting, DEFAULT_PROFILE, HELPER_PARTS, type AutoMixInput, type HelperPart, type Help } from "../app/aa111test/lib/automix";

const me = fileURLToPath(import.meta.url);
const strip = (r: unknown) => JSON.stringify(r, (k, v) => (k === "ms" ? undefined : v));

if (process.argv[2] === "--child") {
  process.on("message", (m: { input: AutoMixInput; part?: HelperPart }) => {
    const t = performance.now();
    const out = m.part ? helperBuild(m.input, m.part) : buildAutoMix(m.input);
    process.send!({ part: m.part, out, ms: performance.now() - t });
  });
} else {
  const args = process.argv.slice(2);
  const dir = args[0];
  const deep = args.includes("--deep");
  const wide = args.includes("--wide");
  const every = args.includes("--every") ? args[args.indexOf("--every") + 1].split("/").map(Number) : null;
  const ids = args.slice(1).filter((x, i, a) => !x.startsWith("--") && a[i - 1] !== "--every");
  const { market, forecast } = JSON.parse(fs.readFileSync(path.join(dir, "market.json"), "utf8"));
  const child = (env: Record<string, string> = {}) => fork(me, ["--child"], { serialization: "advanced", env: { ...process.env, ...env }, execArgv: process.execArgv });
  const ask = (c: ChildProcess, m: object) => new Promise<{ out: never; ms: number }>((ok, no) => { c.once("message", ok as never); c.once("error", no); c.send(m); });
  const helpers = HELPER_PARTS.map((part) => ({ part, c: child() }));
  const others = deep ? { fresh: child({ AUTOMIX_NO_MEMO: "1" }), script: child({ AUTOMIX_NO_WASM: "1" }) } : {};
  let same = 0;
  let different = 0;
  let [tPlain, tBeside] = [0, 0];
  const files = fs.readdirSync(path.join(dir, "cases")).sort().filter((f, i) => (ids.length ? ids.includes(f.replace(".json", "")) : !every || i % every[1] === every[0]));
  for (const f of files) {
    const c = JSON.parse(fs.readFileSync(path.join(dir, "cases", f), "utf8"));
    const owed = c.master.filter((l: { is_guarantor?: boolean }) => !l.is_guarantor) as { group?: string; amount: number }[];
    const mo = owed.filter((l) => l.group !== "loan").reduce((a, l) => a + Number(l.amount || 0), 0);
    const base = { master: c.master, analysis: c.analysis ?? undefined, market, forecast, inflation: 2, discountRate: 4.5, forecastOn: true };
    const monthly = buildAutoMix({ ...base, goals: ["years"], profile: DEFAULT_PROFILE } as never as AutoMixInput).today.monthly;
    const input = { ...base, profile: { ...DEFAULT_PROFILE, age: 42, income: Math.max(4000, Math.round(monthly / 30) * 100), propertyValue: mo > 0 ? Math.round(mo / 5000) * 10000 : 2_000_000, ...(wide ? [{ cashOut: 150_000 }, { override: true }, { budget: Math.round(monthly * 0.9) }, { freeProperty: 1_400_000 }, { tier: "nonbank" }][files.indexOf(f) % 5] : {}) } } as never as AutoMixInput;
    // Beside: the helpers start, the main build runs as far as it can, and again as each part comes in.
    const t0 = performance.now();
    const help: Help = { ready: new Map(), expecting: new Set(HELPER_PARTS) };
    const coming = new Map(helpers.map((h) => [h.part, ask(h.c, { input, part: h.part }).then((m) => { for (const [k, r] of m.out as [string, never][]) help.ready.set(k, r); help.expecting.delete(h.part); return m.ms; })]));
    let runs = 0;
    let r = buildBeside(input, help);
    let first = performance.now() - t0;
    while (r instanceof Waiting) {
      await coming.get(r.part);
      await new Promise((ok) => setImmediate(ok));
      r = buildBeside(input, help);
      runs++;
    }
    const beside = performance.now() - t0;
    const parts = await Promise.all(Array.from(coming.values()));
    const answers: Record<string, string> = { beside: strip(r) };
    const plainChild = child();
    const plain = await ask(plainChild, { input });
    plainChild.kill();
    answers.plain = strip(plain.out);
    for (const [k, ch] of Object.entries(others)) answers[k] = strip((await ask(ch, { input })).out);
    const bad = Object.keys(answers).filter((k) => answers[k] !== answers.plain);
    if (bad.length) different++;
    else same++;
    tPlain += plain.ms;
    tBeside += beside;
    console.log(`${f.replace(".json", "").padEnd(9)} rows ${String(c.master.length).padStart(2)}  one worker ${(plain.ms / 1000).toFixed(1)} s  with helpers ${(beside / 1000).toFixed(1)} s (first pass ${(first / 1000).toFixed(1)}, ${HELPER_PARTS.map((p, i) => `${p} ${(parts[i] / 1000).toFixed(1)}`).join(", ")}, taken ${runs} times)${bad.length ? `  DIFFERENT: ${bad.join(", ")}` : ""}`);
  }
  console.log(`${same} the same, ${different} different · one worker ${(tPlain / 1000).toFixed(1)} s, with helpers ${(tBeside / 1000).toFixed(1)} s`);
  for (const h of helpers) h.c.kill();
  for (const ch of Object.values(others)) ch.kill();
  process.exit(different ? 1 : 0);
}
