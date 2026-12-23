// The limits newer than the book (lib/automix/policies.ts), rule by rule: each on the client it is about, and on the client
// beside them it must leave alone. Then random clients: a stated limit never lets a refused lender in, never loosens
// beyond what it says, and changes no lender it does not name.
//   npx tsx --tsconfig tsconfig.json scripts/aa115-policies-check.mts
import { lenderChoices, lenderFit, oneEach, type LenderAsk } from "../app/aa115test/lib/automix/tiers";
import { NONBANK_LENDERS } from "../app/aa115test/lib/automix/tiers";
import { POLICIES, asStated } from "../app/aa115test/lib/automix/policies";
import type { Sign, Year } from "../app/aa115test/lib/automix/acceptance";

let n = 0, bad = 0;
const ok = (name: string, x: boolean, more?: unknown) => { n++; if (!x) { bad++; console.log("✗", name, more ?? ""); } };
const base: LenderAsk = { grade: "A", lien: "first", ltv: 0.6, amount: 900_000, age: 42, fullYears: 30, value: 1_500_000, prime: 5.5, ptiToday: 0.3, signs: [], year: { returns: 0, arrears: 0, overdue: false } };
const year = (y: Partial<Year>): Year => ({ returns: 0, arrears: 0, overdue: false, ...y });
const all = (key: string, o: Partial<LenderAsk>) => lenderFit({ ...base, ...o, lien: key.endsWith("second") ? "second" : "first" }).filter((f) => f.product.key === key);
const at = (key: string, o: Partial<LenderAsk>) => oneEach(all(key, o))[0];
const marked = (signs: Sign[], o: Partial<LenderAsk> = {}): Partial<LenderAsk> => ({ grade: signs.length ? "C" : "A", signs, ...o });

ok("LOANS WISE, a home of ₪1M: 75%", at("loanswise/first", { value: 1_000_000 }).ltvCap === 0.75);
ok("LOANS WISE, a home of ₪1.05M: its table", at("loanswise/first", { value: 1_050_000 }).ltvCap === 0.85);
ok("LOANS WISE, a second lien on a home of ₪900K: 75%", at("loanswise/second", { value: 900_000 }).ltvCap === 0.75);
ok("LOANS WISE, no value typed: its table", at("loanswise/first", { value: null, ltv: null }).ltvCap === 0.85);
for (const k of ["loanswise", "mimunyashir"]) {
  ok(`${k}: mortgage in arrears, no second lien`, !at(`${k}/second`, marked(["morta"], { amount: 200_000 })).ok && /בפיגור/.test(at(`${k}/second`, marked(["morta"])).why ?? ""));
  ok(`${k}: old arrears on a loan are not mortgage arrears`, !/בפיגור/.test(at(`${k}/second`, marked(["arr"], { amount: 200_000 })).why ?? ""));
}
ok("LOANS WISE: mortgage in arrears, a first lien in its place stays open", at("loanswise/first", marked(["morta"])).ok);
ok("LOANS WISE: returned payments are left to the evidence", at("loanswise/first", marked(["ret"])).ok);
// Never at the edge on both: two sets of limits, neither of which holds a line at 75% and past half the income.
for (const ltv of [0.7, 0.74, 0.75, 0.79]) {
  const two = all("freesbe/first", { ltv, least: 700_000 });
  ok(`freesbe at ${ltv}: both limits`, two.length === 2 && two.every((f) => f.ok) && two.some((f) => f.ltvCap === 0.8 && f.product.pti === 0.5) && two.some((f) => f.ltvCap! < 0.75 && f.product.pti === 0.6), two.map((f) => [f.ltvCap, f.product.pti, f.why]));
  ok(`freesbe at ${ltv}: never both`, two.every((f) => !(f.ltvCap! >= 0.75 && f.product.pti! > 0.5)));
}
ok("freesbe past its table's share: still out, whatever could stay behind", all("freesbe/first", { ltv: 1.01, least: 1_000_000 }).every((f) => !f.ok));
ok("freesbe far from the edge: its table", all("freesbe/first", { ltv: 0.6 }).length === 1 && at("freesbe/first", { ltv: 0.6 }).product.pti === 0.6);
ok("freesbe: a mortgage that alone passes 75% has the one way", oneEach(all("freesbe/first", { ltv: 0.79, least: 1_180_000 })).length === 1 && !all("freesbe/first", { ltv: 0.79, least: 1_180_000 }).find((f) => f.product.also)!.ok);
{
  const picks = lenderChoices({ ...base, ltv: 0.74, least: 1_000_000 });
  const fr = picks.filter((p) => p.key === "freesbe/first");
  ok("a second limit is solved beside the first, and takes no lender's place", fr.length !== 1 && picks.filter((p) => !p.also).length <= 6 && new Set(picks.filter((p) => !p.also).map((p) => p.key)).size === picks.filter((p) => !p.also).length, picks.map((p) => p.key + (p.also ? "*" : "")));
}
ok("אלבר: 80% on a clean year", at("alber/first", { ltv: 0.79 }).ok && at("alber/first", {}).ltvCap === 0.8);
ok("אלבר: 75% with a mark", at("alber/first", marked(["ret"])).ltvCap === 0.75);
for (const [w, y] of [["two returned debits", { returns: 2 }], ["30 days of arrears", { arrears: 1 }], ["an overdue balance", { overdue: true }]] as [string, Partial<Year>][]) ok(`אלבר: 75% with ${w}`, at("alber/first", { year: year(y) }).ltvCap === 0.75);
ok("אלבר: 75% with no report", at("alber/first", { year: null }).ltvCap === 0.75);
ok("אלבר: a second lien stays at the book's 75%", at("alber/second", {}).ltvCap === 0.75);
ok("אלבר: half the income, stated", at("alber/first", {}).product.pti === 0.5);
ok("ווי צ'ק: 45% of the income", at("wecheck/first", {}).product.pti === 0.45);
ok("פמה: returned payments", !at("pama/first", marked(["ret"])).ok && at("pama/first", {}).ok);
ok("BTB: returned payments", !at("btb/first", marked(["ret"])).ok && !at("btb/first", { year: year({ returns: 1 }) }).ok && at("btb/first", {}).ok);
ok("BTB: not behind a non-bank lender", !at("btb/second", { behindNonbank: true, amount: 200_000 }).ok && at("btb/second", { amount: 200_000 }).ok);
ok("BTB: in its place, on a first lien, yes", at("btb/first", { behindNonbank: true }).ok);

for (const name of Object.keys(POLICIES)) ok(`${name} is a lender of the book`, NONBANK_LENDERS.tracks.some((p) => p.lender === name));

// Random clients.
let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const S: Sign[] = ["ret", "arr", "morta", "enf", "enfc", "ins", "low"];
for (let i = 0; i < 4000; i++) {
  const signs = S.filter(() => rnd() < 0.2);
  const value = rnd() < 0.1 ? null : Math.round(500_000 + rnd() * 3_500_000);
  const o = { lien: rnd() < 0.5 ? ("first" as const) : ("second" as const), ltv: value === null ? null : 0.2 + rnd() * 0.7, value, signs, year: rnd() < 0.2 ? null : year({ returns: signs.includes("ret") ? 3 : rnd() < 0.2 ? 1 : 0, arrears: signs.includes("arr") ? 2 : 0, overdue: signs.includes("morta") }), behindNonbank: rnd() < 0.3 };
  for (const p of NONBANK_LENDERS.tracks) {
    const said = asStated(p, o);
    if (!POLICIES[p.lender] || p.use !== "long") { ok("untouched", said.length === 1 && said[0].product === p && said[0].no === null, p.key); continue; }
    ok("two only where a lender limits both together", said.length === 1 || (p.key === "freesbe/first" && said.length === 2), p.key);
    for (const { product: q } of said) {
      ok("only אלבר loosens", p.lender === "אלבר" || ((q.ltv ?? 0) <= (p.ltv ?? 100) && (q.pti ?? 0.5) <= (p.pti ?? 0.5)), [p.key, q.ltv, p.ltv, q.pti, p.pti]);
      ok("nothing past 85% or 60%", (q.ltv ?? 0) <= 85 && (q.pti ?? 0) <= 0.6, p.key);
      ok("the rest of the product is the book's", q.key === p.key && q.quote === p.quote && q.fee === p.fee && q.minAmount === p.minAmount, p.key);
    }
  }
  const ask: LenderAsk = { ...base, ...o, grade: signs.length ? "C" : "A", amount: 100_000 + rnd() * 900_000 };
  const fit = lenderFit(ask);
  for (const p of NONBANK_LENDERS.tracks) if (p.lien === ask.lien && asStated(p, ask)[0].no) ok("a refused lender never fits", fit.filter((f) => f.product.key === p.key).every((f) => !f.ok), p.key);
  ok("one row a lender's product", new Set(oneEach(fit).map((f) => f.product.key)).size === oneEach(fit).length);
  for (const f of fit) if (f.product.key === "freesbe/first" && f.ok && ask.ltv !== null && ask.ltv >= 0.7) ok("freesbe: never both at the edge", !((f.ltvCap ?? 0) >= 0.75 && (f.product.pti ?? 0) > 0.5));
}
console.log(`${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
