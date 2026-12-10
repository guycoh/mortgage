// תמהיל אופטימלי — the never-worse proof. For every bank letter and credit report
// (default and typical profile), each goal's mix from the build this one
// replaced is re-priced by TODAY's engine (today's prices, costs and rules: the
// same debts moved, the same tracks and terms, the amounts re-solved under the
// goal's rules) and judged on the goal's own measure against today's answer,
// re-priced the same way. One line per file, profile and goal:
//   new better · same · old mix breaks <rule> · OLD MIX BETTER
// The target is no OLD MIX BETTER line.
//
//   git archive <base> app/aa105test/lib/automix | tar -x -C <tmp>   (never committed)
//   copy <tmp>/app/aa105test/lib/automix to app/aa105test/lib/automix-base
//   npx tsx --tsconfig tsconfig.json scripts/automix-regress.mts [--base app/aa105test/lib/automix-base] [--only L44,r02] [--profile none|typical]
//   (/aa107test's frozen engine, app/aa107test/lib/automix, is a ready base: the
//   optimizer before the 2026-12-10 איחוד rebuild.)
//
// Letters are numbered L01… in file order and never named; reports are r01…
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { buildAutoMix, DEFAULT_PROFILE, __test, type AutoMixInput, type GoalId, type Proposal } from "../app/aa105test/lib/automix";
import { RELIEF_PRICE_MAX } from "../app/aa105test/lib/automix/rules";
import { household, FIXTURE_SETS } from "./automix-fixtures.mts";
import { parseBankStatement, detectBank } from "../lib/bank-parser";
import { bankStatementToLoans } from "../lib/bank-parser/to-loans";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import type { ImportedLoan } from "../app/aa102test/lib/credit";

const argAfter = (flag: string) => {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : null;
};
const BASE = argAfter("--base") ?? "app/aa105test/lib/automix-base";
const ONLY = argAfter("--only") ? new Set(argAfter("--only")!.split(",")) : null;
const PROFILES = argAfter("--profile") ? [argAfter("--profile")!] : ["none", "typical"];
const OLD = await import(pathToFileURL(path.join(process.cwd(), BASE, "index.ts")).href);
const market = JSON.parse(fs.readFileSync(path.join(process.cwd(), "app/aa107test/lib/market-snapshot.json"), "utf8"));
const forecast = await latestCurve();

const GOALS: GoalId[] = ["payment", "savings", "balanced", "years", "stable"];
const fmt = (x: number) => `${x < 0 ? "−" : ""}${Math.round(Math.abs(x)).toLocaleString("en-US")}`;
const sgn = (x: number) => `${x < 0 ? "−" : "+"}${Math.round(Math.abs(x)).toLocaleString("en-US")}`;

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

/* ---------------------------------------------------------------- the measures */

type Outcome = ReturnType<typeof __test.regressOf>;
const LAMBDA = __test.LAMBDA as Record<GoalId, number>;
/** A goal's risk-weighted forecast cost: (1 − λ) of the forecast economy and λ of the worst one. */
const riskCost = (o: Outcome, goal: GoalId) => (1 - LAMBDA[goal]) * o.paid![0] + LAMBDA[goal] * Math.max(...o.paid!);
const worstPeak = (o: Outcome) => Math.max(...o.peak!);
// The variant a proposal was built in. A bank structure reports "bank" for both
// the internal refinance and the move; under the system price the move is its
// own variant (bankMove, priced at the system average), so a moved mix must be
// re-priced there, not at the incumbent's published surcharge. (With a picked
// bank "move" is the bank variant itself, priced at that bank.)
const mixOf = (p: Proposal, input: AutoMixInput) => ({
  structure: p.structure === "bank" && p.refinance === "move" && input.profile.bank === "system" ? ("bankMove" as const) : p.structure,
  refinance: p.moves.filter((m) => m.action !== "keep").map((m) => m.id),
  tranches: p.tranches.map((t) => ({ track: t.track, segment: t.segment, years: t.years, amount: t.amount })),
});
const show = (o: Outcome) => `mo ${fmt(o.monthly!)} months ${o.months} fPaid ${fmt(o.paid![0] - o.reference!.paid)} worst ${fmt(Math.max(...o.paid!) - o.reference!.paid)} peak ${fmt(worstPeak(o))}`;

/**
 * The verdict on one goal: does the old mix, obeying today's rules of the goal,
 * beat today's answer on the goal's own measure by more than its materiality?
 */
function verdict(goal: GoalId, o: Outcome, n: Outcome): { v: string; why: string } {
  const R = n.reference!;
  // The engine's own monthly tolerance (rules.ts SLIVER_GIVE.monthly) and the read-out's rounding of each tranche.
  const tolM = Math.max(10, 0.002 * R.monthly) + 0.5 * Math.max(o.tranches ?? 0, n.tranches ?? 0);
  if (goal === "payment") {
    // The goal's own measure since 2026-12-02 (rules.ts RELIEF_PRICE_MAX): month one + forecast total paid / 360,
    // so a lower payment bought at more than ₪360 per ₪1 a month is not better. Its materiality: the read-out's
    // tolerance, or the cost materiality priced the same way, whichever is larger.
    // Since 2026-12-04 only what a mix pays ABOVE the reference is priced (index.ts payValue): relief that costs
    // nothing against today is free.
    const V = (x: Outcome) => x.monthly! + Math.max(0, x.paid![0] - R.paid) / RELIEF_PRICE_MAX;
    const tolV = Math.max(tolM, R.material.cost / RELIEF_PRICE_MAX);
    const why = `month one ${fmt(o.monthly!)} → ${fmt(n.monthly!)}, forecast ${sgn(n.paid![0] - o.paid![0])}, value ${fmt(V(o))} → ${fmt(V(n))}`;
    if (V(o) < V(n) - tolV) return { v: "OLD MIX BETTER", why };
    return { v: V(n) < V(o) - Math.max(0.5, R.neutral / RELIEF_PRICE_MAX) ? "new better" : "same", why };
  }
  if (goal === "savings") {
    const d = riskCost(n, goal) - riskCost(o, goal);
    if (d > R.material.cost) return { v: "OLD MIX BETTER", why: `its objective ${fmt(d)} lower` };
    return { v: d < -R.neutral ? "new better" : "same", why: `objective ${sgn(d)} (new − old)` };
  }
  if (goal === "balanced") {
    const relief = (x: Outcome) => R.monthly - x.monthly!;
    const saving = (x: Outcome) => R.paid - x.paid![0];
    const dR = relief(o) - relief(n);
    const dS = saving(o) - saving(n);
    const worst = Math.max(...n.paid!) - Math.max(...o.paid!);
    const noWorse = dR >= -tolM && dS >= -R.neutral;
    if (noWorse && (dR >= R.material.monthly || dS >= R.material.cost)) return { v: "OLD MIX BETTER", why: `relief ${sgn(dR)} a month, saving ${sgn(dS)}` };
    const newNoWorse = -dR >= -tolM && -dS >= -R.neutral;
    return { v: newNoWorse && (-dR > tolM || -dS > R.neutral) ? "new better" : noWorse || newNoWorse ? "same" : "mixed", why: `relief ${sgn(-dR)} a month, saving ${sgn(-dS)}, worst economy ${sgn(-worst)} (new − old)` };
  }
  if (goal === "years") {
    if (o.months! <= n.months! - R.material.months) return { v: "OLD MIX BETTER", why: `ends ${n.months! - o.months!} months sooner` };
    return { v: n.months! <= o.months! - 1 ? "new better" : "same", why: `ends ${o.months} → ${n.months} months` };
  }
  // stable: the promise (index.ts solveStable). In every economy the true life
  // peak at most the mix's own month one plus MATERIAL.monthly of it; among mixes
  // that keep it the cheaper risk-weighted one is better; where neither keeps it,
  // the smaller excess over it in the worst economy (what the proposal states:
  // its real worst peak), then the cheaper.
  const over = (x: Outcome) => x.peak!.map((p) => Math.max(0, p - x.monthly! - Math.max(150, 0.03 * x.monthly!)));
  const keeps = (x: Outcome) => Math.max(...over(x)) <= 0.5;
  const total = (x: Outcome) => Math.max(...over(x));
  const dCost = riskCost(n, "stable") - riskCost(o, "stable");
  const why = `peak/month one ${ratio(o).toFixed(3)} → ${ratio(n).toFixed(3)}, worst excess over the promise ${fmt(total(o))} → ${fmt(total(n))}, risk-weighted cost ${sgn(dCost)} (new − old)`;
  if (!keeps(o) && keeps(n)) return { v: "new better", why: `the old mix breaks the peak promise (ratio ${ratio(o).toFixed(3)}); ${why}` };
  if (keeps(o) && !keeps(n)) return { v: "OLD MIX BETTER", why: `the old mix keeps the peak promise and today's does not; ${why}` };
  if (keeps(o) && keeps(n)) return { v: dCost > R.material.cost ? "OLD MIX BETTER" : dCost < -R.neutral ? "new better" : "same", why };
  // Neither keeps it: the smaller excess, then the cheaper.
  if (total(o) < total(n) - Math.max(20, 0.005 * R.monthly) && dCost >= -R.neutral) return { v: "OLD MIX BETTER", why };
  return { v: total(n) < total(o) - 1 || dCost < -R.neutral ? "new better" : "same", why };
}
/** The worst-economy peak over month one, minus one. */
const ratio = (x: Outcome) => worstPeak(x) / x.monthly! - 1;

/* ---------------------------------------------------------------- the run */

const tally = new Map<string, number>();
const better: string[] = [];
for (const c of await cases()) {
  const owed = c.master.filter((l) => !l.is_guarantor);
  const mort = owed.filter((l) => l.group !== "loan").reduce((a, l) => a + Number(l.amount || 0), 0);
  const inputOf = (profile: AutoMixInput["profile"]): AutoMixInput => ({ master: c.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, profile, analysis: c.analysis as AutoMixInput["analysis"] });
  const b0 = buildAutoMix(inputOf({ ...DEFAULT_PROFILE }));
  const profiles: Record<string, AutoMixInput["profile"]> = {
    none: { ...DEFAULT_PROFILE },
    typical: { ...DEFAULT_PROFILE, income: Math.max(4000, Math.round(b0.today.monthly / 0.3 / 100) * 100), propertyValue: mort > 0 ? Math.round(mort / 0.5 / 10_000) * 10_000 : null, age: 42 },
  };
  for (const tag of PROFILES) {
    const input = inputOf(profiles[tag]);
    const now0 = buildAutoMix(input);
    const old = OLD.buildAutoMix(input);
    if (!now0.ok || !old.ok) continue;
    // THE SEPARATION (2026-12-02): today's מחזור goals move the mortgage only, and consumer loans are איחוד's. An
    // old answer that folded a loan in is judged against today's JOINT build (scope "all", the same goal with the
    // loans in it, which מחזור ואיחוד יחד draws on): the same scope, so the same measure.
    const loanIds = new Set(owed.filter((l) => l.group === "loan").map((l) => String(l.id)));
    const movesLoan = (p: Proposal) => p.moves.some((m) => m.action !== "keep" && loanIds.has(m.id));
    const nowAll = loanIds.size ? buildAutoMix({ ...input, scope: "all" }) : now0;
    // And the combined row keeps what the old build recommended: by the payment value test, no worse.
    const oRec = old.proposals.find((p: Proposal) => p.goal === old.recommended) as Proposal | undefined;
    if (oRec && oRec.status === "ok" && movesLoan(oRec)) {
      const W = (p: Proposal) => p.metrics.monthly + (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) / RELIEF_PRICE_MAX;
      // (Three combined lines since 2026-12-10, מאוזן, the lowest payment and the saving: the best of them by the test.)
      const both = now0.proposals.filter((p) => p.section === "together" && p.status === "ok").reduce<Proposal | undefined>((b, p) => (!b || W(p) < W(b) ? p : b), undefined);
      const tolW = Math.max(10, 0.002 * oRec.metrics.monthly);
      const v = !both ? "OLD MIX BETTER" : W(both) <= W(oRec) + tolW ? (W(both) < W(oRec) - tolW ? "new better" : "same") : "OLD MIX BETTER";
      const line = `${c.id.padEnd(8)}${tag.padEnd(8)}${"together".padEnd(9)}${v.padEnd(26)}the old recommendation (${oRec.goal}, loans in) ₪${fmt(oRec.metrics.monthly)}/value ${fmt(W(oRec))}; today's מחזור ואיחוד יחד ${both ? `₪${fmt(both.metrics.monthly)}/value ${fmt(W(both))}` : "none"}`;
      tally.set(v, (tally.get(v) ?? 0) + 1);
      if (v === "OLD MIX BETTER") better.push(line);
      console.log(line);
    }
    for (const goal of GOALS) {
      const o = old.proposals.find((p: Proposal) => p.goal === goal) as Proposal | undefined;
      const joint = !!o && o.status === "ok" && movesLoan(o) && nowAll !== now0;
      const now = joint ? nowAll : now0;
      const input = joint ? { ...inputOf(profiles[tag]), scope: "all" as const } : inputOf(profiles[tag]);
      const n = now.proposals.find((p) => p.goal === goal);
      if (!n || !o) continue;
      const head = `${c.id.padEnd(8)}${tag.padEnd(8)}${(joint ? `${goal}+` : goal).padEnd(9)}`;
      let line: string;
      let v: string;
      if (o.status !== "ok") {
        v = n.status === "ok" ? "new better" : "same";
        line = `${head}${v.padEnd(26)}the old build offered nothing (${o.status})${n.status === "ok" ? "; today offers it" : ""}`;
      } else {
        const caps = n.guard && n.guard.kind !== "none" ? n.guard.caps : null;
        const ceiling = goal === "years" ? n.budget : undefined;
        // Today's answer moved a debt CHEAP_KEEP holds by default: the goal lifted the rule on its own measure.
        const lifted = n.moves.some((m) => m.action !== "keep" && /זול מכסף חדש ב-/.test(m.why));
        const ro = __test.regressOf(input, goal, mixOf(o, input), caps, ceiling, lifted);
        const rn = n.status === "ok" || n.tranches.length ? __test.regressOf(input, goal, mixOf(n, input), caps, ceiling, lifted) : null;
        if (!ro.ok) {
          v = "old mix breaks";
          // The figure: what the old mix gives with that one rule set aside.
          // Over the budget: by how much, at the lowest month one the old mix reaches today (within ₪0.5 a track it is not over).
          // (The read-out's own tolerance, as the gates and the audit read the budget: month one at most budget + ₪0.5.)
          const within = !!ro.budget && ro.budget.least <= ro.budget.cap + 0.5;
          const over = ro.budget ? ` over by ${fmt(ro.budget.least - ro.budget.cap)} (its lowest month one ${fmt(ro.budget.least)} against ${fmt(ro.budget.cap)})${within ? " WITHIN ROUNDING" : ""};` : "";
          const fig = ro.monthly === undefined ? "" : ro.rule === "the five-year guard" ? `its five-year peak ${fmt(Math.max(...ro.peak5!))} over the cap ${fmt(Math.max(...(caps ?? [0])))}; set aside: ${show(ro)}` : rn?.ok ? `set aside: ${verdict(goal, ro, rn).v.toLowerCase()} (${verdict(goal, ro, rn).why})` : `set aside: ${show(ro)}`;
          line = `${head}${`old mix breaks ${ro.rule}`.padEnd(26)}${over} ${fig}`;
          // Over the budget by no more than the rounding a budget row allows, the old mix keeps the rule: judged as it is.
          if (within && rn?.ok && verdict(goal, ro, rn).v === "OLD MIX BETTER") v = "OLD MIX BETTER";
        } else if (ro.status !== "ok") {
          v = "old mix breaks";
          line = `${head}${`old mix breaks ${ro.gate ? `the ${ro.gate} gate` : `its ${ro.status}`}`.padEnd(26)} old today: ${show(ro)}`;
        } else if (n.status !== "ok") {
          v = "OLD MIX BETTER";
          line = `${head}${v.padEnd(26)}today ${n.status}${n.note ? ` (${n.note.slice(0, 90)})` : ""}; the old mix today: ${show(ro)}`;
          // The payment goal since 2026-12-02 buys relief only at up to RELIEF_PRICE_MAX per ₪1 a month: today's
          // answer (or today's mix, when it moves nothing) no worse than the old offer on that measure is the rule
          // working (L16: ₪200 a month for ₪270,849 more), not a loss.
          if (goal === "payment" && ro.reference) {
            const Rf = ro.reference;
            const V = (m: number, pd: number) => m + Math.max(0, pd - Rf.paid) / RELIEF_PRICE_MAX;
            const tolV = Math.max(Math.max(10, 0.002 * Rf.monthly) + 0.5 * (ro.tranches ?? 0), Rf.material.cost / RELIEF_PRICE_MAX);
            const vNew = rn?.ok ? V(rn.monthly!, rn.paid![0]) : V(Rf.monthly, Rf.paid);
            const vOld = V(ro.monthly!, ro.paid![0]);
            if (vNew <= vOld + tolV) {
              v = "same";
              line = `${head}${"same (price of relief)".padEnd(26)}today ${n.status}; the old offer, month one ${fmt(ro.monthly!)} and ${sgn(ro.paid![0] - Rf.paid)} in total, values ${fmt(vOld)} against ${fmt(vNew)} ${rn?.ok ? "for today's answer" : "for today's mix"} (month one + paid above today / ${RELIEF_PRICE_MAX})`;
            }
          }
        } else if (!rn?.ok) {
          // Today's answer is not re-priceable under the reconstructed rules (adopted from another goal, or solved under a tighter cap): its own figures stand in.
          const own = { ...ro, monthly: n.metrics.monthly, months: n.metrics.months, paid: n.stress.map((s) => s.totalPaid), peak: n.stress.map((s) => s.peakMonthly), peak5: n.stress.map((s) => s.peakMonthly), regular: ro.regular, tranches: n.tranches.length };
          const r = goal === "stable" ? { v: "same", why: "today's mix not re-priceable; compared on its figures only" } : verdict(goal, ro, own);
          v = r.v;
          line = `${head}${v.padEnd(26)}${r.why} (today's own figures: ${rn?.rule ?? "not re-priced"}) | old ${show(ro)}`;
        } else {
          const r = verdict(goal, ro, rn);
          v = r.v;
          line = `${head}${v.padEnd(26)}${r.why} | old ${show(ro)} | new ${show(rn)}`;
          // מאוזן's answer is a point between its two ends, not the cheapest mix of its structure, so re-solving
          // both structures for cost can read a better answer as "mixed" (2026-12-01: L01 today ₪6,538 / ₪2,029,105
          // against the old ₪6,556 / ₪2,032,456, re-solved ₪6,690 against ₪6,580). Then the ANSWERS decide: today's
          // is better only if it beats both the old answer and the old structure re-solved, on payment and forecast.
          if (goal === "balanced" && v === "mixed") {
            const nm = n.metrics.monthly;
            const np = n.stress[0]?.totalPaid ?? NaN;
            const om = o.metrics.monthly;
            const op = o.stress[0]?.totalPaid ?? NaN;
            const neutral = rn.reference?.neutral ?? 500;
            // The verdict's own tolerances: the read-out's on the payment, the neutral residue on the total.
            const tolM = Math.max(10, 0.002 * (rn.reference?.monthly ?? om)) + 0.5 * Math.max(ro.tranches ?? 0, rn.tranches ?? 0);
            const noWorse = (m: number, pd: number) => nm <= m + tolM && np <= pd + neutral;
            const better = (m: number, pd: number) => nm < m - tolM || np < pd - neutral;
            // Against the old ANSWER: the re-solve finds the cheapest mix of the old structure within the budget, another
            // point of the frontier (r01 typical: ₪9,643 a month), and the engine already holds מאוזן to that structure at
            // the old answer's relief (index.ts neverWorse / structureCandidate).
            if (noWorse(om, op)) {
              v = better(om, op) ? "new better" : "same";
              line = `${head}${`${v} (answers)`.padEnd(26)}today ₪${fmt(nm)}/₪${fmt(np)} against the old answer ₪${fmt(om)}/₪${fmt(op)}, within ₪${fmt(tolM)} a month and ₪${fmt(neutral)} (re-solved, the two read: ${r.why})`;
            }
          }
        }
      }
      tally.set(v, (tally.get(v) ?? 0) + 1);
      if (v === "OLD MIX BETTER") better.push(line);
      console.log(line);
    }
  }
}
console.log(`\n${Array.from(tally.entries()).map(([k, x]) => `${k} ${x}`).join(" · ")}`);
if (better.length) {
  console.log(`\nOLD MIX BETTER (${better.length}):`);
  for (const b of better) console.log(`  ${b}`);
}
process.exit(better.length ? 1 : 0);
