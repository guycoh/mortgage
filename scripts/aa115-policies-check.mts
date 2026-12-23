// The limits newer than the book (lib/automix/policies.ts), rule by rule: each on the client it is about, and on the client
// beside them it must leave alone. Then random clients: a stated limit never lets a refused lender in, never loosens
// beyond what it says, and changes no lender it does not name.
//   npx tsx --tsconfig tsconfig.json scripts/aa115-policies-check.mts
import { lenderChoices, lenderFit, lenderTrackRate, isOneTrack, MAX_PICKS, ONE_TRACK_PICKS, oneEach, type LenderAsk } from "../app/aa115test/lib/automix/tiers";
import { NONBANK_LENDERS } from "../app/aa115test/lib/automix/tiers";
import { POLICIES, asStated } from "../app/aa115test/lib/automix/policies";
import { acceptOf, type Sign, type Year } from "../app/aa115test/lib/automix/acceptance";
import { approvedPrice } from "../app/aa115test/lib/automix/approvals";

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
ok("LOANS WISE: mortgage in arrears, no second lien", !at("loanswise/second", marked(["morta"], { amount: 200_000 })).ok && /בפיגור/.test(at("loanswise/second", marked(["morta"])).why ?? ""));
for (const k of ["mimunyashir/first", "mimunyashir/second", "freesbe/first", "freesbe/second"]) ok(`${k}: mortgage in arrears, on neither lien`, !at(k, marked(["morta"], { amount: 200_000 })).ok && /בפיגור/.test(at(k, marked(["morta"])).why ?? ""));
for (const k of ["loanswise", "mimunyashir"]) ok(`${k}: old arrears on a loan are not mortgage arrears`, !/בפיגור/.test(at(`${k}/second`, marked(["arr"], { amount: 200_000 })).why ?? ""));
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
  ok("a second limit is solved beside the first, and takes no lender's place", fr.length !== 1 && picks.filter((p) => !p.also && !isOneTrack(p)).length <= MAX_PICKS && new Set(picks.filter((p) => !p.also).map((p) => p.key)).size === picks.filter((p) => !p.also).length, picks.map((p) => p.key + (p.also ? "*" : "")));
}
ok("אלבר: 80% on a clean year", at("alber/first", { ltv: 0.79 }).ok && at("alber/first", {}).ltvCap === 0.8);
ok("אלבר: 75% with a mark", at("alber/first", marked(["ret"])).ltvCap === 0.75);
for (const [w, y] of [["two returned debits", { returns: 2 }], ["30 days of arrears", { arrears: 1 }], ["an overdue balance", { overdue: true }]] as [string, Partial<Year>][]) ok(`אלבר: 75% with ${w}`, at("alber/first", { year: year(y) }).ltvCap === 0.75);
ok("אלבר: 75% with no report", at("alber/first", { year: null }).ltvCap === 0.75);
ok("אלבר: a second lien stays at the book's 75%", at("alber/second", {}).ltvCap === 0.75);
ok("אלבר: half the income, stated", at("alber/first", {}).product.pti === 0.5);
ok("ווי צ'ק: 45% of the income", at("wecheck/first", {}).product.pti === 0.45);
ok("פמה: returned payments", !at("pama/first", marked(["ret"])).ok && at("pama/first", {}).ok);
ok("BTB: returned payments", !at("btb/second", marked(["ret"])).ok && !at("btb/second", { year: year({ returns: 1 }), oneTrack: true }).ok && at("btb/second", { oneTrack: true }).ok);
ok("BTB: not behind a non-bank lender", !at("btb/second", { behindNonbank: true, amount: 200_000 }).ok && at("btb/second", { amount: 200_000, oneTrack: true }).ok);
ok("BTB: in its place, on a first lien, yes", at("btb/first", { behindNonbank: true, oneTrack: true }).ok);

// --- what the lenders say today (said.ts, and the rules here that depend on the client)
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 0.006;
const margin = (key: string, o: Partial<LenderAsk>) => { const r = at(key, o).rates.prime; return r === undefined ? undefined : r - 5.5; };
ok("BTB: prime and nothing else", ["btb/first", "btb/second"].every((k) => NONBANK_LENDERS.tracks.find((p) => p.key === k)!.onlyTracks?.join() === "prime" && at(k, {}).rates.kz === undefined && at(k, {}).guess.kz === undefined));
ok("BTB: ₪5,000 and two years of 0.75% up to ₪1M and 80%", near(at("btb/second", { amount: 400_000, ltv: 0.8 }).fee * 400_000, 11_000));
for (const [w, o] of [["over ₪1M", { amount: 1_000_001, ltv: 0.7 }], ["over 80%", { amount: 400_000, ltv: 0.801 }], ["no value typed", { amount: 400_000, ltv: null, value: null }]] as [string, Partial<LenderAsk>][]) ok(`BTB: 5% and two years of 1% plus VAT, ${w}`, near(100 * at("btb/second", o).fee, 7.36));
for (const k of ["btb", "wecheck", "ampa", "tarya"]) {
  const small = { amount: 300_000, ltv: 0.6, ptiToday: 0.2 };
  ok(`${k}: a whole mortgage is no loan of one track`, !at(`${k}/first`, small).ok && /מסלול אחד/.test(at(`${k}/first`, small).why ?? ""));
  ok(`${k}: beside a mortgage that stays, and for the lowest payment, it is`, at(`${k}/second`, { ...small, oneTrack: true }).ok && at(`${k}/first`, { ...small, oneTrack: true }).ok, [at(`${k}/second`, { ...small, oneTrack: true }).why, at(`${k}/first`, { ...small, oneTrack: true }).why]);
}
ok("ווי צ'ק: no ק\"צ on either lien", at("wecheck/first", {}).rates.kz === undefined && at("wecheck/second", {}).rates.kz === undefined);
// (Never under what the office saw approved at the lenders of the lien, prime + 2.2 and + 3.15: approvals.ts.)
ok("ווי צ'ק: prime + 1.5 to 70% of the home, dearer above", near(margin("wecheck/first", { ltv: 0.7 }), 2.2) && near(margin("wecheck/first", { ltv: 0.85 }), 2.42) && near(margin("wecheck/first", { ltv: null, value: null }), 2.42), [margin("wecheck/first", { ltv: 0.7 }), margin("wecheck/first", { ltv: 0.85 })]);
ok("BTB, a first lien: prime + 3.5 from 85% of the home, + 2.5 under it, and the dearer with no value", near(margin("btb/first", { ltv: 0.85 }), 3.5) && near(margin("btb/first", { ltv: 0.84 }), 2.5) && near(margin("btb/first", { ltv: null, value: null }), 3.5));
ok("מימון ישיר, the third age: no home under ₪650,000, from 60", !at("mimunyashir-reverse/senior", { age: 77, value: 520_000, amount: 310_000, ltv: 0.5 }).ok && at("mimunyashir-reverse/senior", { age: 61, value: 700_000, amount: 310_000, ltv: 0.5 }).ok && !at("mimunyashir-reverse/senior", { age: 59, value: 700_000, amount: 310_000, ltv: 0.5 }).ok);
ok("ווי צ'ק: prime + 5 on a second lien", near(margin("wecheck/second", {}), 5));
ok("אלבר, a clean year: prime + 2.4 on a first lien, + 3 on a second; ק\"צ 7.44", near(margin("alber/first", {}), 2.4) && near(margin("alber/second", {}), 3) && near(at("alber/second", {}).rates.kz, 7.44), [margin("alber/first", {}), margin("alber/second", {}), at("alber/second", {}).rates.kz]);
ok("אלבר, one returned debit: prime + 3.5, and the second lien at the lien's own prices", near(margin("alber/first", { year: year({ returns: 1 }) }), 3.5) && near(margin("alber/second", { year: year({ returns: 1 }) }), 3.15) && near(at("alber/second", { year: year({ returns: 1 }) }).rates.kz, 7.7));
ok("אלבר: no report is not a clean one", near(margin("alber/first", { year: null }), 3.5));
ok("אלבר: up to ₪10M", !at("alber/first", { amount: 10_000_001, value: 20_000_000 }).ok && at("alber/first", { amount: 10_000_000, value: 20_000_000 }).ok);
ok("מימון ישיר: a home of ₪650,000", !at("mimunyashir/first", { value: 649_000, amount: 350_000 }).ok && at("mimunyashir/first", { value: 650_000, amount: 350_000 }).ok);
{
  const two = all("nowon/first", { ltv: 0.84, least: 1_000_000 });
  ok("now on over 80%: within 40% of the income alone", two.length === 2 && two[0].ok && two[0].ltvCap === 0.85 && two[0].product.pti === 0.4 && two[1].ltvCap! < 0.8 && two[1].product.pti === 0.5, two.map((f) => [f.ltvCap, f.product.pti, f.why]));
  ok("now on, a client with marks: 80% of the home and half the income, one offer", [marked(["enf"], { ltv: 0.79 }), { grade: "B" as const, ltv: 0.79 }].every((o) => { const x = all("nowon/first", o); return x.length === 1 && x[0].ltvCap === 0.8 && x[0].product.pti === 0.5; }) && all("nowon/first", marked(["enf"], { ltv: 0.7 })).every((f) => f.ltvCap! <= 0.8) && all("nowon/first", { grade: "B", ltv: 0.7 }).every((f) => f.ltvCap! <= 0.8));
  ok("now on far from the edge: half the income", all("nowon/first", { ltv: 0.6 }).length === 1 && at("nowon/first", { ltv: 0.6 }).product.pti === 0.5);
  ok("now on, a second lien: its table", all("nowon/second", { ltv: 0.79, amount: 500_000 }).length === 1);
  ok("now on: 0.25% and VAT, ₪3,500 and VAT at least", near(at("nowon/first", { amount: 1_000_000 }).fee * 1_000_000, 4130) && near(at("nowon/first", { amount: 2_000_000, value: 4_000_000 }).fee * 2_000_000, 5900));
}
ok("קרדיט 360: 85% on a clean year, on a first lien alone", at("credit360/first", {}).ltvCap === 0.85 && at("credit360/first", { year: year({ arrears: 1 }) }).ltvCap === 0.8 && at("credit360/second", {}).ltvCap === 0.75);
for (const g of ["A", "B"] as const) {
  const two = all("pama/first", { grade: g });
  ok(`פמה, grade ${g}: past half the income only at a dearer price`, two.length === 2 && two[0].product.pti === null && two[1].product.pti === 0.6 && !!two[1].product.dear && (["prime", "kz", "klz"] as const).every((k) => two[1].rates[k]! >= two[0].rates[k]! + 0.49), two.map((f) => [f.product.pti, f.rates]));
}
ok("פמה: no income typed, or grade C: its one price", all("pama/first", { ptiToday: null }).length === 1 && all("pama/first", marked(["enf"])).length === 1);
ok("פמה: to 85", at("pama/first", {}).product.ageEnd === 85 && near(100 * at("pama/second", { amount: 300_000 }).fee, 1));
ok("אמפא: no open enforcement", !at("ampa/second", marked(["enf"], { oneTrack: true })).ok && at("ampa/second", { oneTrack: true, amount: 300_000 }).ok);
ok("סיקסט: 85% on both liens, a clean client's", at("sixt/first", { ltv: 0.85 }).ok && at("sixt/second", { ltv: 0.85, amount: 300_000 }).ok && !at("sixt/first", marked(["ret"])).ok && !at("sixt/first", { ltv: 0.86 }).ok);
ok("freesbe: arrears of a month or two on a first lien, not longer ones, not on a second", at("freesbe/first", marked(["arr"], { year: year({ arrears: 2 }) })).ok && !at("freesbe/first", marked(["arr"], { year: year({ arrears: 3 }) })).ok && !at("freesbe/second", marked(["arr"], { year: year({ arrears: 2 }), amount: 300_000 })).ok);
ok("now on said nothing of marks on a mortgage: still אולי", oneEach(all("nowon/first", marked(["ret", "enf"])))[0].accept.marks.every((m) => m.thin));
// The figures under the floor of the lien's approvals, where the price itself cannot show them.
const quoted = (ltv: number | null) => asStated(NONBANK_LENDERS.tracks.find((p) => p.key === "wecheck/first")!, { lien: "first", ltv, value: 1_000_000, signs: [], year: year({}) })[0].product.quote.prime!.v;
ok("ווי צ'ק: what it said, 1.5 to 70%, and 3.9 on the part above", quoted(0.5) === 1.5 && quoted(0.7) === 1.5 && near(quoted(0.8), (0.7 * 1.5 + 0.1 * 3.9) / 0.8) && quoted(null) === quoted(0.85) && quoted(0.95) === quoted(0.85));
ok("a mark a lender refuses by its rule is refused in the strength shown too", (["freesbe", "מימון ישיר"] as const).every((l) => { const a = acceptOf({ lender: l, use: "long", kind: "nonbank", accepts: "green", lien: "first" } as never, ["morta"], { lien: "first" }); return a.refuses && a.level === "unlikely" && a.p <= 0.1 && !a.marks[0].thin; }));
// One approval is the lender's price only where the lender says the same (approvals.ts SAID_CLOSE).
{
  const at2 = (v: number) => approvedPrice("alber/second", "nonbank", "second", "prime", v, null, { v, high: null })!;
  ok("one approval that repeats the lender's word is its price", near(at2(3).mid, 3) && near(at2(3.1).mid, 3.1) && at2(3).from === "own");
  ok("one approval far from it is not", near(at2(2.8).mid, 3.15) && near(at2(3.3).mid, 3.15), [at2(2.8), at2(3.3)]);
}
ok("the regular mortgages of כלל and מנורה open to nobody by what was said of a reverse one", !at("clal/first", marked(["ret"], { ltv: 0.4 })).ok && !at("menora/first", marked(["ins", "enf"], { ltv: 0.4 })).ok);

for (const name of Object.keys(POLICIES)) ok(`${name} is a lender of the book`, NONBANK_LENDERS.tracks.some((p) => p.lender === name));

// Random clients.
const TWO = new Set(["freesbe/first", "nowon/first", "pama/first", "pama/second"]);
/** [share of the home, share of the income] a rule can reach. */
const OPENS: Record<string, [number, number]> = { "alber/first": [80, 0.5], "credit360/first": [85, 0.5], "pama/first": [80, 0.6], "pama/second": [80, 0.6] };
let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const S: Sign[] = ["ret", "arr", "morta", "enf", "enfc", "ins", "low"];
for (let i = 0; i < 4000; i++) {
  const signs = S.filter(() => rnd() < 0.2);
  const value = rnd() < 0.1 ? null : Math.round(500_000 + rnd() * 3_500_000);
  const o = { lien: rnd() < 0.5 ? ("first" as const) : ("second" as const), ltv: value === null ? null : 0.2 + rnd() * 0.7, value, signs, year: rnd() < 0.2 ? null : year({ returns: signs.includes("ret") ? 3 : rnd() < 0.2 ? 1 : 0, arrears: signs.includes("arr") ? 2 : 0, overdue: signs.includes("morta") }), behindNonbank: rnd() < 0.3 };
  const ptiToday = rnd() < 0.2 ? null : rnd() * 0.7;
  const grade = signs.length ? ("C" as const) : rnd() < 0.2 ? ("B" as const) : ("A" as const);
  for (const p of NONBANK_LENDERS.tracks) {
    const q0 = { ...o, lien: p.lien, grade, ptiToday, amount: 100_000 + rnd() * 1_500_000 };
    const said = asStated(p, q0);
    if (!POLICIES[p.lender] || p.use !== "long") { ok("untouched", said.length === 1 && said[0].product === p && said[0].no === null, p.key); continue; }
    ok("two only where a lender limits both together, or sells more for more", said.length === 1 || (TWO.has(p.key) && said.length === 2), p.key);
    for (const { product: q } of said) {
      // What a rule may open, by the lender that said it; nobody else's limit ever grows.
      const [ltv, pti] = OPENS[p.key] ?? [p.ltv ?? 100, p.pti ?? 0.5];
      ok("nothing opens past what its lender said", (q.ltv ?? 0) <= Math.max(ltv, p.ltv ?? 0) && (q.pti ?? 0.5) <= Math.max(pti, p.pti ?? 0.5), [p.key, q.ltv, p.ltv, q.pti, p.pti]);
      ok("a rule touches a price or a fee only where its lender quoted one", (q.quote === p.quote || /^(alber|wecheck|btb)/.test(p.key)) && (q.fee === p.fee || /^btb/.test(p.key)), p.key);
      ok("the rest of the product is as it was", q.key === p.key && q.minAmount === p.minAmount && q.maxAmount === p.maxAmount && q.ageEnd === p.ageEnd && q.years === p.years && q.onlyTracks === p.onlyTracks, p.key);
      // (Above 50% of the income a second price is never the first one.)
      if (q.dear) for (const k of ["prime", "kz", "klz"] as const) { const [a, b] = [lenderTrackRate(p, k, grade, 5), lenderTrackRate(q, k, grade, 5)]; ok("more of the income costs more", a === null || b! >= a + 0.49, [p.key, k, a, b]); }
    }
  }
  const ask: LenderAsk = { ...base, ...o, grade, ptiToday, oneTrack: rnd() < 0.5, amount: 100_000 + rnd() * 900_000 };
  const fit = lenderFit(ask);
  for (const p of NONBANK_LENDERS.tracks) if (p.lien === ask.lien && asStated(p, ask)[0].no) ok("a refused lender never fits", fit.filter((f) => f.product.key === p.key).every((f) => !f.ok), p.key);
  const picks = lenderChoices(ask);
  ok("lenders of one track take nobody's place", picks.filter((p) => !p.also && !isOneTrack(p)).length <= MAX_PICKS + 1 && picks.filter((p) => isOneTrack(p)).length <= ONE_TRACK_PICKS && picks.every((p) => !isOneTrack(p) || ask.oneTrack));
  ok("one row a lender's product", new Set(oneEach(fit).map((f) => f.product.key)).size === oneEach(fit).length);
  for (const f of fit) if (f.product.key === "freesbe/first" && f.ok && ask.ltv !== null && ask.ltv >= 0.7) ok("freesbe: never both at the edge", !((f.ltvCap ?? 0) >= 0.75 && (f.product.pti ?? 0) > 0.5));
}
console.log(`${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
