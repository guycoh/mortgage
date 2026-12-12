// גבולות תמהיל — the proof for the advisor's hard boundaries (AutoMixInput.bounds).
//
// Two questions, on every bank letter and credit report, under the default and a
// typical profile:
//
//   --identity   Is the build WITHOUT bounds exactly the build this one replaces?
//                The previous engine (an untracked copy of origin/main at
//                app/aa105test/lib/automix-base, see automix-regress.mts) and this
//                one are run on the same input; their answers must be identical
//                to the byte (the solve time aside). Also `bounds: {}` and
//                `bounds: null` must equal no bounds at all.
//
//   (default)    Under a set of bounds, does every line hold them? Each offered
//                or no-gain line's rows must meet every bound (bounds.ts
//                boundsBroken) and every check the engine states. Prints, per
//                file and goal, what the bounds cost against the unbounded
//                answer. Where the unbounded answer already fits the bounds the
//                sheet shows it as the bounded line (the bounds do not bind:
//                app/aa111test/components/AutoMix.tsx, boundedOf), so a bounded
//                search that ends elsewhere there is counted, not failed.
//
//   npx tsx --tsconfig tsconfig.json scripts/automix-bounds.mts [--identity] [--only L01,r04] [--profile none|typical] [--sets a,b]
//
// Letters are numbered L01… in file order and never named; reports are r01…
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { buildAutoMix, DEFAULT_PROFILE, type AutoMixInput, type AutoMixResult, type GoalId, type MixBounds, type Proposal } from "../app/aa105test/lib/automix";
import { boundsBroken, boundsConflict, propertyShares } from "../app/aa105test/lib/automix/bounds";
import { household, FIXTURE_SETS } from "./automix-fixtures.mts";
import { parseBankStatement, detectBank } from "../lib/bank-parser";
import { bankStatementToLoans } from "../lib/bank-parser/to-loans";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import type { ImportedLoan } from "../app/aa102test/lib/credit";

const argAfter = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
};
const IDENTITY = process.argv.includes("--identity");
const BASE = argAfter("--base") ?? "app/aa105test/lib/automix-base";
const ONLY = argAfter("--only") ? new Set(argAfter("--only")!.split(",")) : null;
const PROFILES = argAfter("--profile") ? [argAfter("--profile")!] : ["none", "typical"];
const market = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa107test/lib/market-snapshot.json"), "utf8"));
const forecast = await latestCurve();
const fmt = (x: number) => `${x < 0 ? "−" : ""}${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
const sgn = (x: number) => `${x < 0 ? "−" : "+"}${Math.round(Math.abs(x)).toLocaleString("en-US")}`;

/** The bound sets tried (shares). `example` is the owner's own: 20% prime, 30% מ"צ. */
const SETS: Record<string, MixBounds> = {
  example: { prime: { min: 0.2 }, mz: { min: 0.3 } },
  fixedHeavy: { klz: { min: 0.5 } },
  noPrime: { prime: { max: 0.1 } },
  linkedHigh: { mz: { min: 0.4 } },
  band: { prime: { min: 0.25, max: 0.35 }, mlz: { max: 0.2 } },
};
const WANT_SETS = argAfter("--sets") ? argAfter("--sets")!.split(",") : Object.keys(SETS);

/* ---------------------------------------------------------------- the corpus */

async function cases(): Promise<{ id: string; master: ImportedLoan[]; analysis: unknown }[]> {
  const out: { id: string; master: ImportedLoan[]; analysis: unknown }[] = [];
  const LETTERS = path.resolve(process.cwd(), "../Bank-Templates");
  const require = createRequire(path.join(process.cwd(), "package.json"));
  const pdfjs = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  try {
    pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href;
  } catch {}
  const warn = console.warn;
  console.warn = () => {};
  let n = 0;
  for (const file of fs.readdirSync(LETTERS).filter((f) => /\.pdf$/i.test(f)).sort()) {
    const id = `L${String(++n).padStart(2, "0")}`;
    if (ONLY && !ONLY.has(id)) continue;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(LETTERS, file))), useSystemFonts: true, verbosity: 0 }).promise;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pages: any[] = [];
    for (let k = 1; k <= doc.numPages; k++) {
      const tc = await (await doc.getPage(k)).getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      pages.push({ page: k, items: (tc.items as any[]).filter((i) => i.str).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width })) });
    }
    if (!pages.some((p) => p.items.some((i: { str: string }) => i.str.trim())) || !detectBank(pages)) continue;
    const master: ImportedLoan[] = bankStatementToLoans(parseBankStatement(pages), "mix", file).loans;
    if (master.length) out.push({ id, master, analysis: null });
  }
  for (const s of FIXTURE_SETS) {
    if (ONLY && !ONLY.has(s.id)) continue;
    const h = await household(s.id, s.files);
    out.push({ id: s.id, master: h.master, analysis: h.analysis });
  }
  console.warn = warn;
  return out;
}

function inputOf(c: { master: ImportedLoan[]; analysis: unknown }, profile: string, b0?: AutoMixResult): AutoMixInput {
  const base: AutoMixInput = { master: c.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile: { ...DEFAULT_PROFILE }, analysis: c.analysis as AutoMixInput["analysis"] };
  if (profile === "none" || !b0) return base;
  const mort = c.master.filter((l) => !l.is_guarantor && l.group !== "loan").reduce((s, l) => s + (Number(l.amount) || 0), 0);
  return {
    ...base,
    profile: { ...DEFAULT_PROFILE, income: Math.max(4000, Math.round(b0.today.monthly / 0.3 / 100) * 100), propertyValue: mort > 0 ? Math.round(mort / 0.5 / 10_000) * 10_000 : null, age: 42 },
  };
}

/** The result with nothing that may differ between two identical builds (the clock). */
const stable = (r: AutoMixResult) => JSON.stringify({ ...r, ms: 0 });

const all = await cases();
console.log(`${all.length} files`);

if (IDENTITY) {
  const OLD = await import(pathToFileURL(path.join(process.cwd(), BASE, "index.ts")).href);
  let same = 0;
  const diff: string[] = [];
  for (const c of all)
    for (const prof of PROFILES) {
      const b0 = buildAutoMix(inputOf(c, "none"));
      const input = inputOf(c, prof, b0);
      const a = stable(OLD.buildAutoMix(input));
      const b = stable(buildAutoMix(input));
      const e = stable(buildAutoMix({ ...input, bounds: {} }));
      const z = stable(buildAutoMix({ ...input, bounds: null }));
      const ok = a === b && b === e && b === z;
      if (ok) same++;
      else diff.push(`${c.id}/${prof}${a !== b ? " base≠new" : ""}${b !== e ? " {}≠none" : ""}${b !== z ? " null≠none" : ""}`);
      process.stdout.write(ok ? "." : "X");
    }
  console.log(`\nIDENTITY: ${same} identical, ${diff.length} different`);
  for (const d of diff) console.log("  DIFF", d);
  process.exit(diff.length ? 1 : 0);
}

/* ------------------------------------------------------------- bounded builds */

const REFI: GoalId[] = ["balanced", "payment", "years", "savings", "stable"];
const fPaid = (p: Proposal) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
const fRef = (p: Proposal) => p.stress[0]?.todayTotalPaid ?? 0;
/** A goal's own measure, smaller = better, and its materiality. */
function measure(goal: GoalId, p: Proposal): number {
  if (goal === "payment") return p.metrics.monthly + fPaid(p) / 360;
  if (goal === "years") return p.metrics.months * 1e7 + fPaid(p);
  if (goal === "stable") return Math.max(...p.stress.map((s) => s.peakMonthly)) - p.metrics.monthly;
  if (goal === "balanced") return p.metrics.monthly + fPaid(p) / 360;
  return fPaid(p);
}
const tolOf = (goal: GoalId, p: Proposal) => (goal === "years" ? 12 * 1e7 - 1 : goal === "stable" ? Math.max(20, 0.005 * p.metrics.monthly) : goal === "savings" ? Math.max(10_000, 0.02 * Math.max(0, fRef(p) - p.metrics.balance)) : Math.max(15, 0.003 * p.metrics.monthly));

let lines = 0;
let fails = 0;
let lost = 0;
let unavailable = 0;
let ms = 0;
let slowest = 0;
const failures: string[] = [];
const notes: string[] = [];
for (const c of all)
  for (const prof of PROFILES) {
    const b0 = buildAutoMix(inputOf(c, "none"));
    const input = inputOf(c, prof, b0);
    const raw = prof === "none" ? b0 : buildAutoMix(input);
    for (const name of WANT_SETS) {
      const bounds = SETS[name];
      if (boundsConflict(bounds)) throw new Error(`set ${name}: ${boundsConflict(bounds)}`);
      const r = buildAutoMix({ ...input, bounds });
      ms += r.ms;
      slowest = Math.max(slowest, r.ms);
      if (!r.ok) {
        console.log(`${c.id}/${prof}/${name}: not built (${r.reason})`);
        continue;
      }
      for (const g of REFI) {
        const p = r.proposals.find((x) => x.goal === g);
        const q = raw.proposals.find((x) => x.goal === g);
        if (!p) continue;
        lines++;
        const tag = `${c.id}/${prof}/${name}/${g}`;
        if (p.status === "unavailable") {
          unavailable++;
          console.log(`${tag.padEnd(34)} unavailable: ${p.note ?? ""}`);
          continue;
        }
        const broken = boundsBroken(p.rows, bounds);
        const badChecks = p.status === "ok" ? p.checks.filter((x) => !x.ok) : [];
        if (broken.length || badChecks.length) {
          fails++;
          failures.push(`${tag} BREAKS ${broken.map((b) => `${b.track} ${(b.share * 100).toFixed(1)}% vs ${b.side} ${(b.bound * 100).toFixed(1)}%`).join(", ")} ${badChecks.map((x) => x.label).join(", ")}`);
        }
        const { total, on } = propertyShares(p.rows);
        const mix = (Object.keys(on) as (keyof typeof on)[]).filter((t) => on[t] > 0).map((t) => `${t} ${Math.round((on[t] / total) * 100)}%`).join(" ");
        let vs = "raw: none";
        if (q && q.status !== "unavailable" && q.rows.length) {
          const fits = boundsBroken(q.rows, bounds).length === 0;
          const d = measure(g, p) - measure(g, q);
          vs = `vs raw ${q.status}: mo ${sgn(p.metrics.monthly - q.metrics.monthly)} paid ${sgn(fPaid(p) - fPaid(q))} months ${sgn(p.metrics.months - q.metrics.months)}${fits ? " (raw fits)" : ""}`;
          // The unbounded answer already meets the bounds: the sheet shows it (the bounds do not bind). Counted where
          // the bounded search itself ended materially worse, as a measure of that search only.
          if (fits && q.status === "ok" && d > tolOf(g, q)) {
            lost++;
            notes.push(`${tag} search ended worse where raw fits (sheet shows raw): by ${fmt(d)} (${vs})`);
          }
        }
        console.log(`${tag.padEnd(34)} ${p.status.padEnd(8)} mo ${fmt(p.metrics.monthly)} paid ${fmt(fPaid(p))} [${mix}] ${vs}`);
      }
    }
  }
console.log(`\n${lines} bounded lines: ${fails} break a bound or a check, ${unavailable} unavailable; ${lost} where raw fits and the bounded search ended worse (the sheet shows raw). Builds ${fmt(ms)} ms in all, slowest ${fmt(slowest)} ms.`);
for (const f of failures) console.log("  FAIL " + f);
for (const n of notes) console.log("  note " + n);
process.exit(fails ? 1 : 0);
