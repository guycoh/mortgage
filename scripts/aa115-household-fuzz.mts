// Whole households made up from a seed, none of them anybody's: the rules that must hold on any report, on /aa115test.
// Run: npx tsx --tsconfig tsconfig.json scripts/aa111-household-fuzz.mts [--seed 1] [--n 40] [--one 7]
import { AGE_AT_END, buildAutoMix, DEFAULT_PROFILE, type AutoMixInput } from "../app/aa115test/lib/automix";
import { isNonbankLender } from "../app/aa115test/lib/nonbank";
import { MATERIAL, RELIEF_PRICE_MAX } from "../app/aa115test/lib/automix/rules";
import { NONBANK_LENDERS, lenderLtv } from "../app/aa115test/lib/automix/tiers";
import { analyseReports } from "../app/aa102test/lib/analysis";
import { AUTOMIX_SOURCE } from "../app/aa102test/lib/provenance";
import type { ImportedLoan } from "../app/aa102test/lib/credit";
import { latestCurve } from "../app/aa107test/lib/market-boi";
import snapshot from "../app/aa107test/lib/market-snapshot.json" with { type: "json" };
import { verifier } from "./automix-verify.mts";

const arg = (k: string, d: number) => (process.argv.includes(k) ? Number(process.argv[process.argv.indexOf(k) + 1]) : d);
const [SEED, N, ONE] = [arg("--seed", 1), arg("--n", 40), arg("--one", -1)];
const market = snapshot as never as AutoMixInput["market"];
const forecast = await latestCurve();
const V = verifier(market, forecast, { lowest: true, bankAge: AGE_AT_END });
const LOWER = ["payment", "consolidatePayment", "togetherPayment", "refiNonbank", "balanced", "consolidate", "together", "consolidateNonbank"];

let s = SEED * 2654435761;
const rnd = () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
const between = (a: number, b: number, step = 1) => Math.round((a + rnd() * (b - a)) / step) * step;
const chance = (p: number) => rnd() < p;
const BANKS = ['בנק לאומי לישראל בע"מ', 'בנק הפועלים בע"מ', 'בנק מזרחי טפחות בע"מ', 'בנק דיסקונט לישראל בע"מ', 'בנק ירושלים בע"מ', 'הבנק הבינלאומי הראשון לישראל בע"מ'];
const OTHERS = ['מימון ישיר נדל"ן ומשכנתאות בע"מ', 'קרדיט 360 בע"מ', 'הראל חברה לביטוח בע"מ', 'אלבר קרדיט בע"מ'];
const CARDS = ['ישראכרט מימון בע"מ', "כרטיסי אשראי לישראל בע\"מ", 'מקס איט פיננסים בע"מ'];
const day = (y: number, m: number) => `01/${String(m).padStart(2, "0")}/${y}`;
let id = 0;
const pay = (a: number, r: number, n: number) => (n > 0 ? (r > 0 ? (a * r) / 1200 / (1 - (1 + r / 1200) ** -n) : a / n) : a);
const row = (p: Partial<ImportedLoan> & { source_monthly?: number }): ImportedLoan => {
  const months = p.months ?? 240;
  const end = new Date(2026, 11 + months, 1);
  const r = { id: `z${++id}`, mix_id: "m", path_id: 2, amount: 100_000, rate: 6, months, amortization_schedule_id: 1, grace_type_id: 1, grace_months: 0, group: "mortgage", purpose: "any", is_guarantor: false, source_bank: BANKS[0], anchor: null, anchor_interval: 0, loan_end_date: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-01`, ...p } as never as ImportedLoan;
  return { ...r, source_monthly: p.source_monthly ?? Math.round(pay(Number(r.amount), Number(r.rate) || 5, months)) } as never as ImportedLoan;
};

type House = { master: ImportedLoan[]; profile: typeof DEFAULT_PROFILE; analysis?: unknown; kind: string };
function house(): House {
  const master: ImportedLoan[] = [];
  const kind = pick(["bank", "bank", "bank", "nonbank", "nonbank", "mixed", "twoNonbank", "none"]);
  const value = between(900_000, 5_000_000, 10_000);
  const owed = kind === "none" ? 0 : value * (0.08 + rnd() * 0.55);
  const k = kind === "none" ? 0 : between(1, 4);
  const lender = { bank: () => bankA, nonbank: () => nbA, mixed: (i: number) => (i ? nbA : bankA), twoNonbank: (i: number) => (i % 2 ? nbB : nbA), none: () => bankA } as Record<string, (i: number) => string>;
  const bankA = pick(BANKS);
  const nbA = pick(OTHERS);
  const nbB = pick(OTHERS.filter((x) => x !== nbA));
  const parts = Array.from({ length: kind === "twoNonbank" ? Math.max(2, k) : k }, () => 0.3 + rnd());
  const total = parts.reduce((a, b) => a + b, 0);
  parts.forEach((w, i) => {
    const bank = lender[kind](i);
    const nb = isNonbankLender(bank);
    const path_id = pick([1, 2, 3, 4, 5]);
    const rate = chance(0.06) ? 0 : between(nb ? 4 : 1.4, nb ? 10.5 : 7.2, 0.05);
    master.push(row({ amount: between((owed * w) / total, (owed * w) / total, 1), source_bank: bank, path_id, rate, months: between(14, 340), purpose: chance(0.7) ? "housing" : "any", anchor_interval: path_id > 3 ? 60 : 0, source_start_date: day(between(2012, 2025), between(1, 12)) } as never));
  });
  if (kind !== "none" && chance(0.12)) master.push(row({ amount: between(20_000, 110_000), rate: 3, path_id: 3, months: between(60, 240), source_bank: bankA, source_eligibility: true, purpose: "housing" } as never));
  // A mortgage row past its term with money still on it: its lien stands.
  if (kind !== "none" && chance(0.07)) master.push(row({ amount: between(15_000, 120_000), rate: 6, months: 0, source_bank: lender[kind](0), purpose: "any", source_monthly: between(600, 2_500), loan_end_date: "2025-06-01" } as never));
  for (let i = between(kind === "none" ? 1 : 0, 6); i > 0; i--) {
    const months = chance(0.05) ? 0 : between(3, 96);
    const amount = months ? between(4_000, 180_000) : between(300, 40_000);
    master.push(row({ group: "loan", path_id: pick([1, 2]), amount, rate: chance(0.05) ? 0 : between(4.5, 14.5, 0.05), months, source_bank: pick([...BANKS, ...CARDS, OTHERS[0]]), is_guarantor: chance(0.06), ...(months ? {} : { source_monthly: between(400, 3_000) }) } as never));
  }
  const today = master.filter((l) => !l.is_guarantor).reduce((a, l) => a + (Number((l as never as { source_monthly: number }).source_monthly) || 0), 0);
  const profile = { ...DEFAULT_PROFILE, age: between(24, 81), income: between(Math.max(5_000, today * 0.9), Math.max(12_000, today * 4), 100), propertyValue: value, ...(chance(0.2) ? { cashOut: between(50_000, value * 0.3, 1_000) } : {}), ...(chance(0.08) ? { tier: pick(["bank", "nonbank"] as const) } : {}), ...(chance(0.12) ? { override: true } : {}), ...(chance(0.12) ? { freeProperty: between(350_000, 2_500_000, 10_000) } : {}), ...(chance(0.08) ? { budget: between(today * 0.7, today * 1.2, 10) } : {}) };
  let analysis: unknown;
  if (chance(0.75)) {
    const a = analyseReports([], []);
    const dates = chance(0.2) ? ["10/12/2026", "05/02/2025"] : [chance(0.15) ? "01/03/2025" : "10/12/2026"];
    // (What the record says besides the debts: arrears now, an open enforcement file, cheques that came back.)
    const flags = [...(chance(0.1) ? [{ id: "arrears-now", severity: "critical" }] : []), ...(chance(0.06) ? [{ id: "execution", severity: "critical" }] : []), ...(chance(0.08) ? [{ id: "nonpayment", severity: "critical" }] : [])];
    analysis = { ...a, flags: [...a.flags, ...flags], clients: dates.map((reportDate) => ({ name: "בדיקה", idNumber: "", clientType: "", systemStatus: "", collectionStart: "", reportDate, reportType: "", fileName: "" })) };
  }
  return { master, profile: profile as typeof DEFAULT_PROFILE, analysis, kind };
}

let checks = 0;
let built = 0;
let none = 0;
let slowest = 0;
const failures: string[] = [];
const ok = (c: boolean, m: string) => {
  checks++;
  if (!c) failures.push(m);
};
for (let i = 0; i < N; i++) {
  const h = house();
  if (ONE >= 0 && i !== ONE) continue;
  const run = (profile: Partial<typeof DEFAULT_PROFILE> = {}, more: object = {}) =>
    buildAutoMix({ master: h.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, ...(h.analysis ? { analysis: h.analysis } : {}), profile: { ...h.profile, ...profile }, ...more } as never as AutoMixInput);
  const at = `#${i} ${h.kind} (${h.profile.age}, ₪${h.profile.income}, ₪${h.profile.propertyValue}${h.profile.cashOut ? `, +₪${h.profile.cashOut}` : ""}${h.profile.override ? ", override" : ""}${h.profile.freeProperty ? `, free ₪${h.profile.freeProperty}` : ""}${h.profile.budget ? `, budget ₪${h.profile.budget}` : ""}${h.profile.tier !== "auto" ? `, ${h.profile.tier}` : ""})`;
  const t0 = performance.now();
  let r: ReturnType<typeof run>;
  try {
    // (The first lines, posted before the rest is built, carry nothing of the engine's own either.)
    r = run({}, { onPartial: (x: { proposals: object[] }) => ok(!x.proposals.some((p) => "twin" in p), `${at}: a posted line carries the saving goal's other answer`) });
  } catch (e) {
    ok(false, `${at}: threw ${String(e).slice(0, 160)}`);
    continue;
  }
  const took = performance.now() - t0;
  slowest = Math.max(slowest, took);
  if (took > 25_000) console.log(`  slow ${(took / 1000).toFixed(1)} s: ${at}, ${h.master.length} rows${r.ok && r.findings.some((f) => f.id === "no-offer") ? ", no offer" : ""}`);
  if (!r.ok) {
    ok(!!r.reason || h.master.every((l) => l.is_guarantor), `${at}: no build and no reason`);
    continue;
  }
  built++;
  const input = { master: h.master, market, forecast, forecastOn: true, inflation: 2, discountRate: 4.5, analysis: h.analysis, profile: h.profile };
  V.verify(at, input as never, r as never);
  const good = r.proposals.filter((p) => p.status === "ok");
  if (ONE >= 0) for (const p of r.proposals) console.log(p.goal.padEnd(19), p.status.padEnd(12), p.structure, p.lender?.name ?? "", Math.round(p.metrics.monthly), p.sameAs ?? "", p.status === "ok" ? "" : p.note ?? "");

  // 1. A bank lends on a home whose first lien is a non-bank lender's only by repaying every lien on it.
  const liens = h.master.filter((l) => l.group === "mortgage" && !l.is_guarantor && Number(l.amount) > 0);
  if (liens.length && liens.every((l) => isNonbankLender(l.source_bank)))
    for (const p of good) {
      // (On the client's other, free property a bank holds the first lien.)
      if (p.onFreeProperty) continue;
      const bankMoney = p.structure === "bank" || (!!p.twoLenders && p.tranches.some((x) => !x.lender));
      ok(!bankMoney || !p.rows.some((x) => x.group === "mortgage" && x.source_type !== AUTOMIX_SOURCE && !x.is_guarantor && !(Number(x.months) === 0 && Number(x.amount) <= 2 * Number((x as never as { source_monthly: number }).source_monthly || 0))), `${at} ${p.goal}: a bank's money beside a non-bank first lien`);
    }
  // 2. The lowest-payment lines are the lowest: in their section, and against a non-bank first lien solved on its own.
  const m = (g: string) => good.find((p) => p.goal === g)?.metrics.monthly ?? Infinity;
  const ref = r.dueNow?.reference.monthly ?? r.today.monthly;
  const lowest = Math.min(m("payment"), m("togetherPayment"));
  for (const g of ["balanced", "years", "savings", "stable"]) ok(m("payment") <= m(g) + 1 || !Number.isFinite(m("payment")), `${at}: ${g} ₪${Math.round(m(g))} under the lowest payment ₪${Math.round(m("payment"))}`);
  if (Number.isFinite(m("togetherPayment")))
    for (const g of ["payment", "consolidatePayment"]) ok(m("togetherPayment") <= m(g) + MATERIAL.monthly(ref), `${at}: the lowest combined line ₪${Math.round(m("togetherPayment"))} over ${g} ₪${Math.round(m(g))}`);
  if (h.profile.tier === "auto" && liens.length) {
    const alone = run({ tier: "nonbank" }, { goals: ["payment"], onlyVariant: "firstLien", lowest: "goal", scope: "mortgage" });
    const a = alone.ok ? alone.proposals.find((p) => p.goal === "payment" && p.status === "ok" && p.lender) : undefined;
    // (A mortgage whose rate the report does not state stays until it is known: no offer stands on it.)
    const blind = liens.some((l) => !(Number(l.rate) > 0));
    ok(!a || blind || a.metrics.monthly >= Math.min(lowest, ref) - MATERIAL.monthly(ref) - 1, `${at}: a first lien at ${a?.lender?.name} pays ₪${Math.round(a?.metrics.monthly ?? 0)}, the sheet's lowest is ₪${Math.round(lowest)}`);
  }
  // 3. No two lines of one section are the same answer unsaid.
  const key = (p: (typeof good)[number]) => JSON.stringify([p.structure, p.lender?.key ?? "", p.tranches.map((x) => [x.track, x.amount, x.years, x.rate, x.schedule ?? 1]), p.moves.filter((x) => x.action !== "keep").map((x) => x.id).sort()]);
  const shown = good.filter((p) => !p.sameAs && p.tranches.length);
  for (const [a, b] of shown.flatMap((p, x) => shown.slice(x + 1).map((q) => [p, q] as const))) ok(key(a) !== key(b) || a.goal.slice(0, 4) !== b.goal.slice(0, 4), `${at}: ${a.goal} and ${b.goal} are one answer shown twice`);
  // 4. An offer, or the reason there is none; and the reason is true.
  const lower = good.filter((p) => LOWER.includes(p.goal) && p.metrics.monthly < ref - 0.5);
  const why = r.findings.find((f) => f.id === "no-offer")?.detail ?? "";
  ok(!(why && lower.length), `${at}: a reason beside an offer`);
  if (!lower.length) none++;
  if (why) {
    const least = (facts: object) => {
      const x = run(facts);
      return x.ok ? Math.min(...x.proposals.filter((p) => p.status === "ok" && LOWER.includes(p.goal)).map((p) => p.metrics.monthly)) : Infinity;
    };
    const income = why.match(/הכנסה נטו של כ-₪([\d,]+)/)?.[1];
    const pf = h.profile;
    if (why.startsWith("חסר")) {
      const got = least({ ...(income ? { income: Number(income.replace(/,/g, "")) } : {}), ...(why.includes("לווה נוסף") ? { age: 45 } : {}), ...(why.includes("שווי נכס") ? { propertyValue: pf.propertyValue! * 1.5 } : {}) });
      const said = Number(why.match(/יורד לכ-₪([\d,]+)/)?.[1]?.replace(/,/g, ""));
      ok(Math.abs(got - said) <= 1, `${at}: promises ₪${said}, the sheet then shows ₪${Math.round(got)}: ${why}`);
      ok(!income || Number(income.replace(/,/g, "")) > pf.income!, `${at}: an income no higher than the one entered`);
    } else
      for (const f of [{ income: pf.income! * 1.3 }, { income: pf.income! * 3 }, { age: Math.min(pf.age!, 45) }, { income: pf.income! * 2, propertyValue: pf.propertyValue! * 1.3 }, { income: pf.income! * 4, age: Math.min(pf.age!, 45), propertyValue: pf.propertyValue! * 1.5 }])
        ok(!(least(f) < ref - 0.5), `${at}: says nothing opens, and ${JSON.stringify(f)} does`);
  }
  // 4b. "מאוזן" of both products: relief at the owner's price or a saving, inside the engine's own third of CPI-linked money.
  const tog = good.find((p) => p.goal === "together");
  if (tog) {
    const cost = tog.stress[0] ? tog.stress[0].totalPaid - tog.stress[0].todayTotalPaid : 0;
    const relief = ref - tog.metrics.monthly;
    ok(cost <= RELIEF_PRICE_MAX * Math.max(0, relief) + MATERIAL.neutral(r.today.totalPaid) + 1, `${at}: a balanced combined line pays ₪${Math.round(cost)} for ₪${Math.round(relief)} of relief`);
    const paid = (p: (typeof good)[number]) => p.stress[0]?.totalPaid ?? p.metrics.totalPaid;
    const plain = good.find((p) => ["balanced", "payment", "consolidate", "consolidatePayment", "consolidateSavings"].includes(p.goal) && p.metrics.monthly <= tog.metrics.monthly - 1 && paid(p) < paid(tog) - MATERIAL.cost(r.today.totalCost));
    ok(!plain, `${at}: the balanced combined line (₪${Math.round(tog.metrics.monthly)}, ₪${Math.round(paid(tog))}) is worse than ${plain?.goal} alone (₪${Math.round(plain?.metrics.monthly ?? 0)}, ₪${Math.round(plain ? paid(plain) : 0)})`);
    // (On everything the property secures, before and after.)
    const share = (ls: ImportedLoan[]) => {
      const on = ls.filter((l) => !l.is_guarantor && (l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE));
      const all = on.reduce((a, l) => a + Number(l.amount), 0);
      return all ? on.filter((l) => Number(l.path_id) === 3 || Number(l.path_id) === 5).reduce((a, l) => a + Number(l.amount), 0) / all : 0;
    };
    if (!tog.onFreeProperty) ok(share(tog.rows) <= Math.max(1 / 3, share(h.master)) + 0.01, `${at}: a balanced combined line ${share(tog.rows).toFixed(2)} CPI-linked (today ${share(h.master).toFixed(2)})`);
  }
  // 4c. What a line says of itself: nothing twice; what rises, rises; the lender to ask would take this loan.
  for (const p of good) {
    ok(new Set(p.caveats).size === p.caveats.length, `${at} ${p.goal}: the same note twice`);
    const ten = p.caveats.map((c) => c.match(/₪([\d,]+) היום, עולה לפי התחזית ל-₪([\d,]+)/)).find(Boolean);
    const num = (x: string) => Number(x.replace(/,/g, ""));
    if (ten) ok(num(ten[2]) > num(ten[1]) && num(ten[1]) <= p.metrics.monthly + 1, `${at} ${p.goal}: "${ten[0]}" on a line of ₪${Math.round(p.metrics.monthly)}`);
    const ask = p.caveats.map((c) => c.match(/האמצע של האישורים במשרד\. (.+?) כבר אישר/)).find(Boolean);
    if (ask && p.lender) {
      const theirs = p.tranches.filter((x) => (p.tranches.some((y) => y.lender) ? x.lender === p.lender!.key : true)).reduce((s2, x) => s2 + x.amount, 0);
      const value = p.onFreeProperty ? h.profile.freeProperty! : h.profile.propertyValue!;
      const secured = p.onFreeProperty ? theirs : p.rows.filter((l) => !l.is_guarantor && (l.group === "mortgage" || l.source_type === AUTOMIX_SOURCE)).reduce((s2, l) => s2 + Number(l.amount), 0);
      const product = NONBANK_LENDERS.tracks.find((x) => x.lender === ask[1] && x.lien === p.lender!.lien && x.use === "long" && x.purpose === "any");
      ok(!!product && (product.minAmount ?? 0) <= theirs && (product.maxAmount ?? Infinity) >= theirs && (product.minValue ?? 0) <= value && secured / value <= (lenderLtv(product, h.profile.age) ?? 0.8) + 1e-6, `${at} ${p.goal}: ${ask[1]} would not lend ₪${theirs} on ${(secured / value).toFixed(2)} of ₪${value}`);
    }
  }
  // 4d. The same question again, in the same session, is the same sheet.
  if (i % 3 === 0) {
    const strip = (x: unknown) => JSON.stringify(x, (k, v) => (k === "ms" ? undefined : v));
    ok(strip(run()) === strip(r), `${at}: asked again, another answer`);
  }
  // 5. Texts a person reads.
  for (const t of [...r.findings.flatMap((f) => [f.title, f.detail]), ...r.proposals.flatMap((p) => [p.label, p.tagline, p.note ?? "", ...p.reasons, ...p.caveats])]) ok(!/NaN|undefined|Infinity|null|\[object/.test(t), `${at}: "${t.slice(0, 140)}"`);
}
for (const f of [...failures, ...V.failures]) console.log(`  x ${f.slice(0, 420)}`);
console.log(`seed ${SEED}: ${built} households built, ${none} with no lower payment, ${checks} checks and ${V.failures.length + failures.length} failures, slowest ${(slowest / 1000).toFixed(1)} s`);
process.exit(failures.length + V.failures.length ? 1 : 0);
