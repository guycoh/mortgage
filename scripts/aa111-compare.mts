// Compare two aa111 engines on identical local inputs. Example from repo root:
// npx tsx --tsconfig tsconfig.json scripts/aa111-compare.mts ../other-worktree/app/aa111test/lib/automix [--only L33,r03]
// The baseline directory must include index.ts and have its sibling ../nonbank.ts.
// Online data requests use only public market series. Client files stay local.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { household, FIXTURE_SETS, FIXTURES } from "./automix-fixtures.mts";
import { parseBankStatement, detectBank } from "../lib/bank-parser";
import { bankStatementToLoans } from "../lib/bank-parser/to-loans";
import { buildMarket, latestCurve } from "../app/aa107test/lib/market-boi";
import { buildAutoMix, DEFAULT_PROFILE, type AutoMixInput, type Proposal } from "../app/aa111test/lib/automix";

const [base, ...args] = process.argv.slice(2);
if (!base) throw new Error("Pass the baseline automix directory");
const old = await import(pathToFileURL(path.resolve(base, "index.ts")).href);
const arg = (flag: string) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const only = arg("--only")?.split(",");
const load = (file: string) => JSON.parse(fs.readFileSync(file, "utf8"));
const market = arg("--market") ? load(arg("--market")!) : (await buildMarket()).snapshot;
const forecast = arg("--forecast") ? load(arg("--forecast")!) : await latestCurve();
console.log("Market", market.bankPeriod, "fee table", market.feeRows?.unlinked?.[0]?.effective, "forecast", forecast.asOf);

type Case = Pick<AutoMixInput, "master" | "analysis"> & { id: string };
async function* cases(): AsyncGenerator<Case> {
  const drops = arg("--drops");
  for (const s of drops ? [] : FIXTURE_SETS) {
    if (only && !only.includes(s.id)) continue;
    const { master, analysis } = await household(s.id, s.files);
    yield { id: s.id, master, analysis };
  }
  const prefix = drops ? "D" : "L";
  if (only && !only.some((id) => id.startsWith(prefix))) return;
  const folder = path.resolve(drops ?? "../Bank-Templates");
  const require = createRequire(import.meta.url);
  const pdf = await import(pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href);
  pdf.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.worker.min.mjs")).href;
  const files = fs.readdirSync(folder).filter((s) => /\.pdf$/i.test(s)).sort();
  for (const [index, file] of files.entries()) {
    const id = prefix + String(index + 1).padStart(2, "0");
    if (only && !only.includes(id)) continue;
    const doc = await pdf.getDocument({ data: new Uint8Array(fs.readFileSync(path.join(folder, file))), useSystemFonts: true, verbosity: 0 }).promise;
    const pages = [];
    try {
      for (let page = 1; page <= doc.numPages; page++) {
        const text = await (await doc.getPage(page)).getTextContent();
        const items = text.items.filter((i: any) => i.str).map((i: any) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }));
        pages.push({ page, items });
      }
    } finally {
      await doc.destroy();
    }
    if (!detectBank(pages)) {
      if (drops && pages.some((p) => p.items.some((i: { str: string }) => i.str.trim()))) {
        const { master, analysis } = await household(id, [path.relative(FIXTURES, path.join(folder, file))]);
        if (master.length) yield { id, master, analysis };
        else console.log(id, "no imported loans");
      } else console.log(id, "no readable bank letter");
      continue;
    }
    const master = bankStatementToLoans(parseBankStatement(pages), "mix", file).loans;
    if (master.length) yield { id, master };
    else console.log(id, "no imported bank loans");
  }
}

function figures(p: Proposal) {
  return [p.metrics.monthly, p.metrics.months, p.metrics.totalPaid, p.stress[0].totalPaid,
    Math.max(...p.stress.map((s) => s.totalPaid)), Math.max(...p.stress.map((s) => s.peakMonthly))].map(Math.round);
}
const counts: Record<string, Record<string, number>> = {};
let runs = 0;
let review = 0;
console.log("Deltas in monthly payment, months, board total, forecast total, worst total, peak payment");
for await (const { id, master, analysis } of cases()) {
  const profile = { ...DEFAULT_PROFILE };
  for (const mode of ["default", "modelled"]) {
    const input = { master, analysis, market, forecast, inflation: 2, discountRate: 4.5, forecastOn: true, profile };
    const before: ReturnType<typeof buildAutoMix> = old.buildAutoMix(input);
    const after = buildAutoMix(input);
    runs++;
    const offers = (r: typeof after) => new Map(r.proposals.filter((p) => p.status === "ok").map((p) => [p.goal, p]));
    const a = offers(before);
    const b = offers(after);
    for (const goal of new Set([...a.keys(), ...b.keys()])) {
      const x = a.get(goal);
      const y = b.get(goal);
      const previous = x ? figures(x) : [];
      const d = x && y ? figures(y).map((v, k) => v - previous[k]) : [];
      const status = !y ? "lost" : !x ? "gained" : !d.every(Number.isFinite) ? "invalid" :
        !d.some(Boolean) ? "same" : Math.max(...d) <= 0 ? "better" : Math.min(...d) >= 0 ? "worse" : "mixed";
      const tally = counts[goal] ??= {};
      tally[status] = (tally[status] ?? 0) + 1;
      if (status !== "same") console.log(id, mode, goal, status, ...d);
      if (["lost", "invalid", "mixed", "worse"].includes(status) || y?.checks.some((c) => !c.ok)) review++;
    }
    if (before.recommended !== after.recommended) console.log(id, mode, "recommended", before.recommended, "→", after.recommended);
    const mortgage = master.filter((l) => !l.is_guarantor && l.group !== "loan").reduce((a, l) => a + Number(l.amount || 0), 0);
    profile.age = 42;
    profile.income = Math.max(4000, Math.round(before.today.monthly / 30) * 100);
    profile.propertyValue = mortgage > 0 ? Math.round(mortgage / 5000) * 10000 : null;
  }
}
console.table(counts);
console.log(runs, "profiles,", review, "lines require review");
if (review || !runs) process.exitCode = 1;
