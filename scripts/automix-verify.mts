// תמהיל אוטומטי — the invariants every proposal must hold, shared by the proof
// (automix-check.mts) and the corpus/fuzz run (automix-corpus.mts).
import { __test, type AutoMixInput, type AutoMixResult, type GoalId, type Proposal } from "../app/aa105test/lib/automix";
import { ECONOMIES, scheduleIn, pvOf } from "../app/aa105test/lib/automix/econ";
import { COST_EARNED, RELIEF_PRICE_MAX, MIN_TRANCHE, FIXED_MIN, LINKED_MAX, TRACK_SHARE_MAX, TRACK_SHARE_EXEMPT, SHARE_TRACKS, TRACK_SHARE_SLACK, trackCap, LTV_MAX, PTI_MAX, MATERIAL, AP_LTV, AP_LTV_RELIEF, AP_RELIEF_CAP, YEARS_STRETCH, REFI_COST_MAX, SLIVER_SHARE, BREAK_EVEN_MAX, SEASONING_MONTHS, SMALL_MOVE, STABLE_PRICE, BANK_AP_MIN, AP_GREEN } from "../app/aa105test/lib/automix/rules";
import { NONBANK_LTV } from "../app/aa105test/lib/automix/tiers";
import { EARLY } from "../app/aa105test/lib/automix/solve";
import { priceLoan, todayPayment } from "../app/aa102test/lib/price";
import { boardMonthly, foldMasterRow, owedOnly, type ImportedLoan } from "../app/aa102test/lib/credit";
import type { MarketSnapshot } from "../app/aa107test/lib/market";
import type { Forecast } from "../app/aa102test/lib/forecast";
void __test;

/**
 * `lowest` (/aa111test, 2026-12-18): its lowest-payment lines carry no price on relief (rules.ts LOWEST_PRICE_MAX), and
 * its recommendation passes over an offer that the same payment on today's loans beats (Proposal.pace). The other
 * engines keep the owner's ₪360 on every line.
 */
export function verifier(market: MarketSnapshot, forecast: Forecast | null, { lowest = false, bankAge = 80 }: { lowest?: boolean; bankAge?: number } = {}) {
  const LINE_PRICE = lowest ? 1_000_000 : RELIEF_PRICE_MAX;
  const sound = (p: Proposal) => !lowest || (p as { pace?: { sound: boolean } }).pace?.sound !== false;
  const fmt = (x: number) => Math.round(x).toLocaleString("en-US");
  let passed = 0;
  const failures: string[] = [];
  const check = (ok: boolean, what: string) => {
    if (ok) passed++;
    else failures.push(what);
  };
  const typed = (inflation: number) => ({ inflation, forecast: null });
  const BUDGET_GOALS: GoalId[] = ["years", "savings", "stable", "balanced", "consolidate", "consolidateSavings", "togetherSavings"];

  /**
   * The mix's payment at the guard's months in every economy — does it stay
   * under `cap` (one figure, or one per economy)? `months` defaults to the
   * solver's samples (EARLY); a promise in words is tested on every month 1–60.
   */
  const EVERY60 = Array.from({ length: 60 }, (_, i) => i + 1);
  function guardOk(rows: ImportedLoan[], inflation: number, cap: number | number[], months: number[] = EARLY): boolean {
    const owed = owedOnly(rows).filter((l) => Number(l.months) > 0 && Number(l.amount) > 0);
    const sched = owed.map((l) => ECONOMIES.map((e) => scheduleIn(l, forecast, e).pay));
    const first = owed.map((l) => Math.round(boardMonthly(l, todayPayment(priceLoan(l, typed(inflation))))));
    for (let k = 0; k < ECONOMIES.length; k++)
      for (const m of months) {
        let sum = 0;
        owed.forEach((l, j) => {
          const sch = Number(l.amortization_schedule_id) || 1;
          const lump = sch === 3 || sch === 4 ? Math.round(Number(l.months)) : 0;
          if (m === 1) sum += first[j];
          else if (m !== lump) sum += sched[j][k][m - 1] ?? 0;
        });
        if (sum > (Array.isArray(cap) ? cap[k] : cap) + 1) return false;
      }
    return true;
  }

  /**
   * Is a proposal's status decided at a knife-edge the inputs can genuinely
   * cross: a measure within 5% of its own threshold (relief, saving, the years
   * goal's 12 months, the cost share of the new money), or the break-even within
   * 6 months of BREAK_EVEN_MAX? A status that flips on ±0.05pp anywhere else is
   * the solve sitting on its own gate (audit W2), not the client's position.
   */
  function nearThreshold(p: Proposal, r: AutoMixResult, step = 0): boolean {
    const s0 = p.stress[0];
    const refMonthly = r.dueNow?.reference.monthly ?? r.today.monthly;
    const todayCost = (s0?.todayTotalPaid ?? 0) - r.today.balance;
    const close = (x: number, t: number) => Math.abs(Math.abs(x) - t) <= 0.05 * t;
    const relief = refMonthly - p.metrics.monthly;
    const saving = s0 ? s0.todayTotalPaid - s0.totalPaid : 0;
    const newMoney = p.tranches.reduce((a, t) => a + t.amount, 0);
    const be = p.costs.breakEvenMonths;
    // "No more in total than the reference" is itself a threshold: a mix that
    // sits on it (the free relief, or a saving the typed read-out barely allows)
    // moves across it with the price of new money (L16: ₪4 saved; L10 typed at today's).
    const typedDelta = r.dueNow ? p.metrics.totalPaid - r.dueNow.reference.totalPaid : p.delta.totalPaid;
    const edge = (x: number) => Math.abs(x) <= Math.max(MATERIAL.neutral(s0?.todayTotalPaid ?? 0), 0.002 * Math.abs(p.metrics.totalPaid));
    return (
      close(relief, MATERIAL.monthly(refMonthly)) ||
      close(saving, MATERIAL.cost(todayCost)) ||
      edge(saving) ||
      edge(typedDelta) ||
      (p.goal === "years" && close((r.dueNow?.reference.months ?? r.today.months) - p.metrics.months, MATERIAL.months)) ||
      (newMoney > 0 && close((p.costs.prepaymentFees + p.costs.setup) / newMoney, REFI_COST_MAX)) ||
      (be !== null && Math.abs(be - 120) <= 6) ||
      // the budget edge: a mix that fits its ceiling by a couple of shekels (L33: a 19-year term ₪2 under ₪1,180, 20 years otherwise),
      // or by less than a price step of `step` points moves its payment (new money × step / 12, the interest part's bound:
      // L33 at +0.05, 19 years at ₪1,175 under ₪1,180, ₪6 for ₪152k; at today's price that term is ₪1 over and 20 years is taken)
      (p.budget !== undefined && p.metrics.monthly >= p.budget - Math.max(3, 0.002 * p.budget, (newMoney * step) / 100 / 12))
    );
  }

  /**
   * /aa111test (2026-12-21): two mixes on equal terms, computed here apart from the engine (its pace.ts). Every mix is
   * paid the same sum each month, the most any of them asks for that month; what is over goes to the debt that costs most
   * over the next month. Beside the totals per economy: the present value at `rate`, and paid-until-then plus the balance
   * left after five and ten years.
   */
  function onEqualTerms(mixes: ImportedLoan[][], floor: number, rate: number) {
    const out = mixes.map(() => ({ race: [] as number[], rise: 0, climb: 0, top: 0, early: 0, pv: 0, five: 0, ten: 0 }));
    ECONOMIES.forEach((e, k) => {
      const all = mixes.map((rows) =>
        owedOnly(rows).filter((l) => Number(l.months) > 0 && Number(l.amount) > 0).map((l) => {
          const sch = Number(l.amortization_schedule_id) || 1;
          return { ...scheduleIn(l, forecast, e), lump: sch === 3 || sch === 4 ? Math.round(Number(l.months)) : 0 };
        })
      );
      const end = Math.max(...all.flat().map((x) => x.pay.length));
      const asks = Array.from({ length: end }, (_, m) => Math.max(floor, ...all.map((x) => x.reduce((a, l) => a + (m + 1 === l.lump ? 0 : l.pay[m] ?? 0), 0))));
      all.forEach((x, i) => {
        let last = 0;
        const run = (asks: number[]) => {
          const share = x.map(() => 1);
          let total = 0;
          last = 0;
          for (let m = 0; m < end; m++) {
            const due = x.reduce((a, l, j) => a + share[j] * (l.pay[m] ?? 0), 0);
            let over = asks[m] - due;
            total += due;
            if (due > 0.5) last = m;
            const next = x.map((l, j) => ({ j, owed: share[j] * (l.bal[m] ?? 0), cost: l.bal[m] > 0 ? ((l.bal[m + 1] ?? 0) + (l.pay[m + 1] ?? 0)) / l.bal[m] : 0 }));
            for (const n of next.filter((n) => n.owed > 0.5 && m + 1 < x[n.j].pay.length).sort((a, b) => b.cost - a.cost)) {
              const put = Math.max(0, Math.min(over, n.owed));
              share[n.j] *= 1 - put / n.owed;
              total += put;
              over -= put;
            }
          }
          return total;
        };
        const total = run(asks);
        out[i].race.push(total);
        if (k) return;
        const paid = Array.from({ length: end }, (_, m) => x.reduce((a, l) => a + (l.pay[m] ?? 0), 0));
        out[i].rise = Math.max(...paid.map((v, m) => v - x.reduce((a, l) => a + (m + 1 === l.lump ? l.pay[m] ?? 0 : 0), 0)));
        out[i].climb = out[i].rise - paid[0];
        out[i].top = Math.max(...asks.slice(0, last + 1));
        out[i].early = paid.slice(0, 120).reduce((a, b) => a + b, 0);
        const until = (n: number) => paid.slice(0, n).reduce((a, b) => a + b, 0) + x.reduce((a, l) => a + (l.bal[n - 1] ?? 0), 0);
        Object.assign(out[i], { pv: pvOf(paid, rate), five: until(60), ten: until(120) });
      });
    });
    return out;
  }
  const FAIR_REASON = "כשמשלמים בשניהם אותו סכום";

  /** Tallies across every build this verifier saw (the corpus prints them). */
  const tally = { slivers: 0, slivMarked: 0, balanced: 0, tLow: 1, tSum: 0, tN: 0 };

  /**
   * A kept or moved debt's "why" may not claim a saving from refinancing into
   * money dearer than the debt without naming the saving's real source (the
   * term, the indexation, the balloon's principal): L09's "מחזורו מוסיף ₪2,302
   * להחזר החודשי וחוסך ₪312,935 מסך התשלומים" beside "4.22% מול 6.32%".
   */
  function whyLint(tag: string, p: Proposal) {
    for (const m of p.moves) {
      const w = m.why;
      // Only debt due now is "carried" as an addition (audit W4: a row a move to
      // another bank refinances has payments of its own that stop).
      if (/פירעונו מהכסף החדש מוסיף/.test(w)) check(!!m.due, `${tag}: ${m.label} is not due now but its why adds the gross new loan: ${w}`);
      // A segment the mix opens no money in prices a kept debt at its own term:
      // no term change to speak of (audit W9: L35's 20-year מל"צ against 10 years).
      if (m.action === "keep" && !p.tranches.some((t) => t.segment === m.segment)) check(!/את התקופה מ-/.test(w), `${tag}: kept ${m.label} is explained by a term change where no money is opened: ${w}`);
      // A moved debt that would be cheaper to keep says what the move buys (audit P2).
      if (m.action !== "keep" && !m.due && !/^הוא עובר עם כל המשכנתא/.test(w) && /השארתו הייתה חוסכת|וסך התשלומים עליו עולה/.test(w))
        check(/נדרש/.test(w), `${tag}: moved ${m.label} is cheaper to keep and its why does not say what the move buys: ${w}`);
      const r = w.match(/הריבית היום (\d+\.\d+)% מול (\d+\.\d+)% לכסף חדש/) ?? w.match(/הריבית עליו (\d+\.\d+)% וכסף חדש עולה (\d+\.\d+)%/);
      if (!r) continue;
      // (Two rates rounded to 0.01: a printed gap of 0.05 can be 0.04 underneath.)
      if (!(Number(r[2]) - Number(r[1]) > 0.06)) continue;
      const claim =
        m.action === "keep"
          ? /(חוסך|חוסכת) ₪[\d,]+ מסך התשלומים|סך התשלומים יורד/.test(w)
          : /השארתו[^.]*מוסיפה[^.]*₪[\d,]+ לסך התשלומים|סך התשלומים יורד/.test(w);
      if (claim) check(/תקופה|מדד|הצמדה|קרן|ריבית בלבד/.test(w), `${tag}: ${m.label} why claims a saving from dearer money without its source: ${w}`);
      // A kept debt cheaper than new money leads with the two rates.
      if (m.action === "keep" && /^מחזורו/.test(w) && r[0].startsWith("הריבית היום")) check(false, `${tag}: kept ${m.label} is cheaper than new money (${r[1]}% vs ${r[2]}%) and does not lead with it: ${w}`);
    }
  }

  /**
   * Wave 2's rules on one proposal, recomputed from what it shows:
   *   B/C/D the five-year guard: its sentence holds on every month 1–60 in every
   *         economy; a relative guard never sits under the cap and holds; none is said;
   *   G     a debt CHEAP_KEEP holds is never moved;
   *   K     the appraisal is paid once; the notice fee is never charged on a
   *         Hapoalim letter's figure and never mentioned on an internal refinance;
   *   L     a CPI-linked all-purpose debt is never compared at its real rate;
   *   M     the stale-prime words only where a stale prime row moved; a tranche
   *         under a year old names its age; a saving against debt due now names
   *         the reference; moveGroups partition the moves.
   */
  function waveLints(tag: string, input: AutoMixInput, r: AutoMixResult, p: Proposal) {
    const refMonthly = r.dueNow?.reference.monthly ?? r.today.monthly;
    const all = p.reasons.join(" ");
    // Stability states its promise only when its rows keep it; above it, it says what it is instead (the steadiest within today's payment).
    if (p.goal === "stable" && p.status === "ok" && p.stress.length) {
      const excess = Math.max(...p.stress.map((s) => s.peakMonthly)) - p.metrics.monthly;
      const allow = Math.max(150, 0.03 * p.metrics.monthly);
      const promise = all.includes("גם בתרחיש הגרוע ההחזר לא עולה ביותר מ-");
      const steadiest = all.includes("זה התמהיל היציב ביותר בתוך ההחזר של היום");
      check(!(excess > allow + 2) || (steadiest && !promise), `${tag}: stable ${Math.round(excess)} above month one (promise ${Math.round(allow)}) and ${promise ? "states the promise" : "does not say it is the steadiest within today's payment"}`);
      check(!(excess < allow - 2) || !steadiest, `${tag}: stable keeps its promise and says it cannot`);
    }
    const promise = all.match(/בחמש השנים הקרובות, גם בתרחיש הלחץ הקשה ביותר, ההחזר לא עולה על (?:התקרה של )?₪([\d,]+)/);
    if (promise) check(guardOk(p.rows, input.inflation, Number(promise[1].replace(/,/g, "")), EVERY60), `${tag}: the guard sentence (₪${promise[1]}) breaks on some month 1–60`);
    if (p.goal === "payment" || p.goal === "balanced" || p.goal === "years") {
      const g = p.guard;
      check(!!g, `${tag}: no guard on the proposal`);
      // An absolute or relative guard is stated only when the rows hold it on every month 1–60;
      // a mix that breaks the guard its solve held reads "none" (audit 3 R4: L44 years, ₪19,220 against ₪19,192).
      if (g && g.kind !== "none") check(g.holds, `${tag}: ${g.kind} guard stated and not held (${g.caps.join("/")})`);
      if (g) {
        if (g.kind === "relative") {
          wave.guardRelative++;
          // (קיצור שנים's caps sit at its ceiling or above; an answer solved at today's payment under a higher typed budget
          // keeps the guard it was solved under, today's payment or above: a stricter promise, corpus L23 / fuzz Z23.)
          check(g.caps.every((c) => c >= (p.goal === "years" ? Math.min(p.budget ?? refMonthly, refMonthly) : refMonthly) - 1), `${tag}: a relative guard below the cap ${g.caps.join("/")}`);
          if (g.holds) check(guardOk(p.rows, input.inflation, g.caps, EVERY60), `${tag}: relative guard said to hold, and the rows break it`);
        }
        if (g.kind === "absolute" && g.holds) check(guardOk(p.rows, input.inflation, g.caps[0], EVERY60), `${tag}: absolute guard said to hold, and the rows break it`);
        if (g.kind === "none" && p.status !== "unavailable" && p.moves.some((m) => m.action !== "keep")) {
          wave.guardNone++;
          check(p.caveats.some((c) => c.includes("עלול לעלות בחמש השנים הקרובות")), `${tag}: holds no guard and does not say so`);
        }
        // קיצור שנים holds its guard where the solver looks (its samples), every economy.
        // (The solver holds it before the tranches are rounded to ₪1,000: a few shekels a tranche.)
        if (p.goal === "years" && p.status === "ok" && g.kind !== "none") check(guardOk(p.rows, input.inflation, g.caps.map((c) => c + 2 * p.tranches.length), EARLY), `${tag}: years breaks its ${g.kind} guard at a guard month`);
      }
    }
    for (const m of p.moves) {
      if (m.heldCheap !== undefined) {
        wave.heldCheap++;
        check(m.action === "keep", `${tag}: ${m.label} is ${m.heldCheap} points under new money and was moved`);
      }
      const src = input.master.find((l) => l.id === m.id);
      const linkedAp = !!src && (Number(src.path_id) === 3 || Number(src.path_id) === 5) && m.segment === "allPurpose";
      if (linkedAp) check(!/הריבית היום \d+\.\d+% מול \d+\.\d+% לכסף חדש|הריבית עליו \d+\.\d+% וכסף חדש/.test(m.why), `${tag}: CPI-linked all-purpose ${m.label} compared at its real rate: ${m.why}`);
      // A Hapoalim letter's printed figure holds the 0.1% notice fee: it is charged net of it.
      if (src && m.action !== "keep" && /הפועלים/.test(String(src.source_bank ?? "")) && src.prepayment_fee != null && Number(src.prepayment_fee) > 0 && src.group === "mortgage")
        check(m.fee <= Math.max(0, Math.round(Number(src.prepayment_fee) - 0.001 * Number(src.amount))) + 1, `${tag}: ${m.label} charged ${m.fee}, the printed ${src.prepayment_fee} with the notice fee in it`);
      // A tranche given less than SEASONING_MONTHS ago, refinanced, names its age.
      if (src && m.action !== "keep" && src.group === "mortgage" && !m.due && src.source_start_date) {
        const [d, mo, y] = String(src.source_start_date).split("/").map(Number);
        const start = y ? new Date(y, mo - 1, d) : new Date(String(src.source_start_date));
        const days = (Date.now() - start.getTime()) / 864e5;
        if (Number.isFinite(days) && days >= 0 && days < SEASONING_MONTHS * 30.44) check(p.caveats.some((c) => /לפני \d+ (שבועות|חודשים) בלבד/.test(c)), `${tag}: refinances ${m.label}, given ${Math.round(days)} days ago, and does not say so`);
      }
    }
    // The appraisal is one for the property: both files together pay it once.
    // (Two lenders, two appraisals: the combined row's non-bank part, and the non-bank איחוד, are a lender of their own.)
    if (p.tranches.some((t) => t.segment === "housing") && p.tranches.some((t) => t.segment === "allPurpose") && r.pricing.tier !== "nonbank" && p.structure === "bank" && !p.twoLenders && !p.onFreeProperty)
      check(p.costs.setup <= __test.SETUP_HOUSING + __test.SETUP_AP_ALONE - 2500 + 1, `${tag}: setup ${p.costs.setup} pays the appraisal twice`);
    // The notice fee caveat only where a lender other than the debt's own refinances it.
    if (p.refinance === "internal" && p.structure === "bank" && !!p.priceBank && p.priceBank !== "system") check(!p.caveats.some((c) => c.includes("הודעה מוקדמת של 10 ימים")), `${tag}: notice-fee caveat on an internal refinance`);
    // W6: the stale-prime explanation only where a stale prime row moved.
    if (p.caveats.some((c) => c.includes("משורות פריים שהודפסו בפריים של יום הדוח"))) {
      wave.staleWords++;
      const stale = r.findings.find((x) => x.id === "stale-prime");
      check(!!stale && stale.rows.some((id) => p.moves.some((m) => m.id === id && m.action !== "keep")), `${tag}: blames stale prime rows that did not move`);
    }
    // P5: with debt due now, the totals sentence names the reference it measures from.
    if (r.dueNow && p.status === "ok" && p.reasons.some((x) => x.includes("חיסכון של") && x.includes("במקום")))
      check(p.reasons.some((x) => x.includes("ונשיאת החוב שעומד לפירעון, ₪")), `${tag}: a saving against the reference that does not name it`);
    // P1: moveGroups partition the moves, with their counts and sums.
    if (p.moveGroups) {
      wave.moveGroups++;
      const ids = p.moveGroups.flatMap((g) => g.ids);
      check(ids.length === p.moves.length && new Set(ids).size === ids.length && p.moves.every((m) => ids.includes(m.id)), `${tag}: moveGroups do not partition the moves`);
      for (const g of p.moveGroups) {
        const ms = p.moves.filter((m) => g.ids.includes(m.id));
        check(g.count === ms.length && g.balance === ms.reduce((a, m) => a + m.balance, 0) && ms.every((m) => m.action === g.action), `${tag}: moveGroup ${g.label} disagrees with its moves`);
        if (g.count > 1) check(ms.every((m) => m.balance < SMALL_MOVE), `${tag}: moveGroup ${g.label} folds a move of ${SMALL_MOVE} or more`);
      }
    }
    void STABLE_PRICE;
  }

  /**
   * One track's share of all the property's credit after the move, קל"צ exempt (rules.ts TRACK_SHARE_MAX):
   * at most max(⅔, its share today) of it, ₪1,000 of rounding allowed.
   */
  function shareCapOk(p: Proposal, master: ImportedLoan[]): boolean {
    const onProperty = (ls: ImportedLoan[]) => owedOnly(ls).filter((l) => l.group === "mortgage" || l.source_type === "תמהיל אוטומטי");
    const TRACK: Record<number, string> = { 1: "prime", 2: "klz", 3: "kz", 4: "mlz", 5: "mz" };
    const on = (ls: ImportedLoan[], t: string) => ls.filter((l) => TRACK[Number(l.path_id)] === t).reduce((a, l) => a + Number(l.amount), 0);
    const all = (ls: ImportedLoan[]) => ls.reduce((a, l) => a + Number(l.amount), 0);
    const now = onProperty(master);
    const after = onProperty(p.rows);
    return SHARE_TRACKS.every((t) => on(after, t) <= trackCap(all(now) > 0 ? on(now, t) / all(now) : 0) * all(after) + TRACK_SHARE_SLACK + 1000);
  }

  /** Tallies of this wave's rules across builds (the corpus prints them). */
  const wave = { guardRelative: 0, guardNone: 0, heldCheap: 0, gated: 0, recNull: 0, aligned: 0, moveGroups: 0, typedBinds: 0, staleWords: 0, apSmall: 0 };

  /**
   * House style for every string the sheet shows: no "·" and no dash separators
   * (" — ", "–"); a sign is a true minus U+2212 before ₪ or the digits — an ASCII
   * hyphen is only the Hebrew prefix joiner ("מ-₪11,420"); findings fit one line.
   */
  function lint(name: string, r: AutoMixResult) {
    const bad = (x: string) => /·|\s—\s|—|–/.test(x) || /(^|[^֐-׿A-Za-z0-9])-(?=₪|\d)/.test(x);
    const strings: [string, string][] = [];
    const push = (where: string, x: string | undefined | null) => x && strings.push([where, x]);
    push("reason", r.reason);
    push("tierWhy", r.pricing.tierWhy);
    r.pricing.notes.forEach((x) => push("note", x));
    r.skipped.forEach((x) => push("skipped", x.why));
    for (const f of r.findings) {
      push("finding.title", f.title);
      push("finding.detail", f.detail);
      check(f.title.length <= 45, `${name}: finding title over 45 chars (${f.title.length}): ${f.title}`);
      check(f.detail.length <= 110, `${name}: finding detail over 110 chars (${f.detail.length}): ${f.detail}`);
      check((f.detail.match(/\.(\s|$)/g) ?? []).length <= 1, `${name}: finding detail is more than one sentence: ${f.detail}`);
    }
    for (const p of r.proposals) {
      push("label", p.label);
      push("tagline", p.tagline);
      push("note", p.note);
      p.reasons.forEach((x) => push("reason", x));
      p.caveats.forEach((x) => push("caveat", x));
      p.checks.forEach((c) => (push("check", c.label), push("check", c.value), push("check", c.rule)));
      p.moves.forEach((m) => (push("move", m.label), push("why", m.why)));
      p.tranches.forEach((t) => push("keptSmall", t.keptSmall));
      p.stress.forEach((x) => push("stress", x.label));
    }
    for (const [where, x] of strings) check(!bad(x), `${name}: ${where} breaks house style: ${x}`);
  }

  function verify(name: string, input: AutoMixInput, r: AutoMixResult, expect: { ok?: boolean } = {}) {
    const tag = (g: string) => `${name}/${g}`;
    lint(name, r);
    check(r.ok === (expect.ok ?? true), `${name}: ok=${r.ok} ${r.reason ?? ""}`);
    if (!r.ok) return;
    // With debt due now (override) the budget and every "versus today" are the reference's.
    const due = r.dueNow;
    const budget = due?.budget ?? input.profile.budget ?? r.today.monthly;
    const nonbankTier = r.pricing.tier === "nonbank";
    const masterById = new Map(input.master.map((l) => [l.id, l]));
    for (const p of r.proposals) {
      // A line priced at a non-bank lender answers to the law that binds it (the separation, 2026-12-02: איחוד
      // חוץ בנקאי, and מחזור ואיחוד יחד when one of its two lenders is a non-bank one).
      // (Every line's structure says its lender since the איחוד lines choose theirs per goal, 2026-12-10.)
      const nonbank = nonbankTier || (!!p.structure && p.structure !== "bank");
      if (p.status === "unavailable") {
        check(!!p.note, `${tag(p.goal)}: unavailable without a note`);
        continue;
      }
      // 1. money balances per purpose, to the shekel
      for (const seg of ["housing", "allPurpose"] as const) {
        const fresh = p.tranches.filter((t) => t.segment === seg).reduce((a, t) => a + t.amount, 0);
        const moved = p.moves.filter((m) => m.action !== "keep" && m.segment === seg);
        // Arrears on a kept debt are brought current from the all-purpose money.
        const cures = seg === "allPurpose" ? p.moves.filter((m) => m.action === "keep").reduce((a, m) => a + (m.cure ?? 0), 0) : 0;
        const owed = moved.reduce((a, m) => a + m.balance + m.fee, 0) + cures;
        if (!moved.length && !cures) check(fresh === 0, `${tag(p.goal)}: ${seg} money without a debt to refinance (${fresh})`);
        else check(fresh - owed > 0 && fresh - owed <= p.costs.setup + 2, `${tag(p.goal)}: ${seg} new ${fresh} vs refinanced ${owed} + setup`);
      }
      const allNew = p.tranches.reduce((a, t) => a + t.amount, 0);
      const allMoved = p.moves.filter((m) => m.action !== "keep").reduce((a, m) => a + m.balance + m.fee, 0) + p.moves.reduce((a, m) => a + (m.action === "keep" ? m.cure ?? 0 : 0), 0);
      check(Math.abs(allNew - allMoved - (allMoved ? p.costs.setup : 0)) <= 2, `${tag(p.goal)}: Σ new ${allNew} ≠ Σ refinanced ${allMoved} + setup ${p.costs.setup}`);
      check(p.costs.prepaymentFees === p.moves.reduce((a, m) => a + m.fee, 0), `${tag(p.goal)}: fees ≠ Σ move fees`);
      // 2. rows re-priced independently reproduce the metrics
      const owed = owedOnly(p.rows);
      let monthly = 0;
      let interest = 0;
      let balance = 0;
      let fPaid = 0;
      for (const l of owed) {
        const t = priceLoan(l, typed(input.inflation));
        monthly += Math.round(boardMonthly(l, todayPayment(t))); // month one in today's money, as the read-out's `totals` memo states it
        interest += t.totalInterest;
        balance += Math.round(Number(l.amount) || 0);
        if (Number(l.months) > 0) fPaid += priceLoan(l, { inflation: input.inflation, forecast }).totalPaid;
      }
      check(monthly === p.metrics.monthly, `${tag(p.goal)}: monthly ${monthly} ≠ ${p.metrics.monthly}`);
      check(Math.abs(interest - p.metrics.totalInterest) < 0.5, `${tag(p.goal)}: interest ${interest} ≠ ${p.metrics.totalInterest}`);
      check(balance === p.metrics.balance, `${tag(p.goal)}: balance ${balance} ≠ ${p.metrics.balance}`);
      if (input.forecastOn) check(!!p.metrics.outlook && Math.abs(fPaid - p.metrics.outlook.totalPaid) < 1, `${tag(p.goal)}: forecast paid ${fPaid} ≠ ${p.metrics.outlook?.totalPaid}`);
      else check(p.metrics.outlook === null, `${tag(p.goal)}: outlook present in flat mode`);
      check(p.target === balance, `${tag(p.goal)}: target ${p.target} ≠ balance ${balance}`);
      const d = p.delta;
      check(d.monthly === p.metrics.monthly - r.today.monthly && Math.abs(d.totalInterest - (p.metrics.totalInterest - r.today.totalInterest)) < 0.01, `${tag(p.goal)}: delta inconsistent`);
      // 3. hard rules, recomputed
      // (On a two-deal line each lender's tranches answer to its own solve: fuzz 2027 Z254, three all-purpose
      // tranches from the bank's כל מטרה and the non-bank lender behind it.)
      for (const seg of ["housing", "allPurpose"] as const) {
        const ts = p.tranches.filter((t) => t.segment === seg);
        if (!ts.length) continue;
        const one = !p.twoLenders;
        const N = ts.reduce((a, t) => a + t.amount, 0);
        const fixed = ts.filter((t) => t.track === "klz" || t.track === "kz").reduce((a, t) => a + t.amount, 0);
        // 329 binds banks only (circular 2852); a non-bank mix answers to the Fair Credit Law below.
        // At the bank that holds the mortgage, Q&A 5.1 measures all its credit on the property (checked below), not the new money.
        if (one && !nonbank && !r.pricing.sameBank) check(fixed / N >= FIXED_MIN - 0.005, `${tag(p.goal)}: ${seg} fixed ${(fixed / N).toFixed(3)} < ⅓ (329 §7)`);
        // A balloon is its own family beside an amortizing tranche of the same track (solve.ts famOf).
        if (one) check(new Set(ts.map((t) => `${t.track}~${t.schedule ?? 1}`)).size === ts.length, `${tag(p.goal)}: ${seg} two tranches on one track`);
        if (one) check(ts.length <= (seg === "housing" ? 4 : 2), `${tag(p.goal)}: ${seg} has ${ts.length} tranches`);
        if (one && ts.length > 1) check(ts.every((t) => t.amount >= MIN_TRANCHE - 1000), `${tag(p.goal)}: ${seg} tranche under ₪${MIN_TRANCHE}`);
        // A bank writes no home-secured all-purpose loan under BANK_AP_MIN (rules.ts), unless the rule's own
        // exception holds, and then the tranche says which (keptSmall): Mizrahi-Tefahot's green track (₪10,000 to
        // ₪60,000) for a client whose mortgage stays there, or money the mix must lend (debt due now or its
        // arrears under the override, a כל מטרה mortgage row moving with the whole mortgage).
        if (one && seg === "allPurpose" && !nonbank && N < BANK_AP_MIN) {
          wave.apSmall++;
          const forced = p.moves.some((m) => m.action !== "keep" && m.segment === "allPurpose" && (m.due || (p.refinance === "move" && m.group === "mortgage"))) || p.moves.some((m) => (m.cure ?? 0) > 0);
          const green = p.refinance === "internal" && p.priceBank === "Mizrahi Tefahot" && N >= AP_GREEN.min;
          const said = ts.every((t) => !!t.keptSmall && t.keptSmall.includes(`₪${BANK_AP_MIN.toLocaleString("en-US")}`)) && p.caveats.some((c) => c === ts[0].keptSmall);
          check((forced || green) && said, `${tag(p.goal)}: all-purpose loan ₪${fmt(N)} under the bank minimum ₪${fmt(BANK_AP_MIN)} (${forced ? "money it must lend" : green ? "green track" : "no exception"}, ${said ? "stated" : "not stated"})`);
        }
        // The CPI guardrail is on all the property's credit (checked below), not on the new money (rules.ts LINKED_MAX).
        for (const t of ts) {
          check(Number.isInteger(t.years) && t.years >= 1 && t.years <= 30, `${tag(p.goal)}: term ${t.years}`);
          // The bank's practice is 80 at the loan's end (/aa111test: what its approvals show, passed in as bankAge); a tranche lent by a lender of the book (/aa111test: the line's
          // lender, or on a line of two lenders the tranches it names as that lender's) ends by that lender's age.
          const lent = p as { lender?: { key?: string; ageEnd?: number }; twoLenders?: boolean };
          const mine = !!lent.lender?.key && (lent.twoLenders ? (t as { lender?: string }).lender === lent.lender.key : true);
          const ageEnd = mine ? lent.lender!.ageEnd ?? 80 : bankAge;
          if (input.profile.age && !input.profile.override) check(input.profile.age + t.years <= ageEnd, `${tag(p.goal)}: age ${input.profile.age}+${t.years} > ${ageEnd}`);
          check(t.amount > 0 && Number.isInteger(t.amount), `${tag(p.goal)}: tranche ${t.amount}`);
        }
        // Every tranche in ₪1,000s except the one that takes the remainder.
        if (one) check(ts.filter((t) => !Number.isInteger(t.amount / 1000)).length <= 1, `${tag(p.goal)}: ${seg} has more than one unrounded tranche`);
      }
      if (input.profile.income) {
        const housing = owed.filter((l) => l.group !== "loan" || l.source_type === "תמהיל אוטומטי").reduce((a, l) => a + Math.round(boardMonthly(l, todayPayment(priceLoan(l, typed(input.inflation))))), 0);
        // (A lender of the book answers to its own ratio, as it does to its own age.)
        const pti = (p as { lender?: { pti?: number } }).lender?.pti ?? PTI_MAX;
        if (p.status === "ok") check(housing <= pti * input.profile.income + 0.5, `${tag(p.goal)}: PTI ${(housing / input.profile.income).toFixed(3)} > ${pti}`);
      }
      // ALL the credit the property secures, recomputed from the rows: the fixed
    // share may not fall below min(⅓, today) at a bank (329 Q&A 5.1, §9), and the
    // CPI-linked share may not rise above max(⅓, today) (the engine's guardrail).
    if (p.status !== "unavailable" && p.tranches.length) {
      const onProperty = (ls: ImportedLoan[]) => owedOnly(ls).filter((l) => l.group === "mortgage" || l.source_type === "תמהיל אוטומטי");
      const shares = (ls: ImportedLoan[]) => {
        const all = ls.reduce((a, l) => a + Number(l.amount), 0);
        const fx = ls.filter((l) => Number(l.path_id) === 2 || Number(l.path_id) === 3).reduce((a, l) => a + Number(l.amount), 0);
        const lk = ls.filter((l) => Number(l.path_id) === 3 || Number(l.path_id) === 5).reduce((a, l) => a + Number(l.amount), 0);
        return { all, fixed: all ? fx / all : 1, linked: all ? lk / all : 0 };
      };
      const now = shares(onProperty(input.master));
      const after = shares(onProperty(p.rows));
      if (now.all > 0 && after.all > 0) {
        if (!nonbank) check(after.fixed >= Math.min(FIXED_MIN, now.fixed) - 0.005, `${tag(p.goal)}: fixed share of all property credit ${after.fixed.toFixed(3)} < min(⅓, today ${now.fixed.toFixed(3)})`);
        // (/aa111test, 2026-12-20: a lowest-payment line goes as far as real approvals do, half of what a bank lends or
        // keeps, and all of what a non-bank lender lends. Read on the bank's side alone: its kept rows and its new ones.)
        const deepest = lowest && (["payment", "consolidatePayment", "togetherPayment"].includes(p.goal) || (p as { basis?: string }).basis === "payment" || (p.basis === undefined && (p.goal as string) === "refiNonbank"));
        if (!deepest) check(after.linked <= Math.max(LINKED_MAX, now.linked) + 0.005, `${tag(p.goal)}: CPI-linked share of all property credit ${after.linked.toFixed(3)} > max(⅓, today ${now.linked.toFixed(3)})`);
        else {
          const line = p as unknown as { lender?: { key?: string }; twoLenders?: boolean; structure?: string };
          const theirs = p.tranches.filter((x) => (line.twoLenders ? !!(x as { lender?: string }).lender : line.structure !== "bank"));
          const on = theirs.reduce((s, x) => s + x.amount, 0);
          const lk = theirs.filter((x) => x.track === "kz" || x.track === "mz").reduce((s, x) => s + x.amount, 0);
          const side = after.all - on;
          // (A second lender the book does not name is marked on no tranche: its part cannot be told from the bank's here.)
          // (And where the bank lends nothing new, what it keeps is what the other lender left it.)
          const bankNew = p.tranches.reduce((s, x) => s + x.amount, 0) - on;
          if (side > 1 && bankNew > 1 && !(line.twoLenders && !theirs.length)) check((after.linked * after.all - lk) / side <= Math.max(0.5, now.linked) + 0.005, `${tag(p.goal)}: CPI-linked share of the bank's credit ${((after.linked * after.all - lk) / side).toFixed(3)} > max(½, today ${now.linked.toFixed(3)})`);
        }
      }
    }
    // Against the property, at a bank: all-purpose money (הוראה 329, Q&A 2.2 and
    // §10א) takes ALL the credit the property secures to at most 50%, or 70% when
    // the part above 50% is at most ₪200,000 — recomputed here from the rows.
    // (Not on a line against the client's other property: its money is secured there, checked against that value.)
    if (input.profile.propertyValue && !nonbank && !p.onFreeProperty && p.status !== "unavailable" && p.tranches.some((t) => t.segment === "allPurpose")) {
      const V = input.profile.propertyValue;
      const secured = owed.filter((l) => l.group !== "loan" || l.source_type === "תמהיל אוטומטי").reduce((a, l) => a + Number(l.amount), 0);
      const cap = Math.min(AP_LTV_RELIEF, AP_LTV + AP_RELIEF_CAP / V);
      check(secured <= cap * V + 1, `${tag(p.goal)}: all-purpose money with secured credit ${(secured / V).toFixed(3)} of the property > ${cap.toFixed(3)} (329 Q&A 2.2, §10א)`);
    }
    if (input.profile.propertyValue && p.status === "ok") {
        const housing = owed.filter((l) => l.group !== "loan").reduce((a, l) => a + Number(l.amount), 0);
        // (A line against the other property leaves the home's mortgage as it is, a breach included: fuzz 2027 Z127.)
        if (!nonbank && !p.onFreeProperty) check(housing <= LTV_MAX[input.profile.propertyType] * input.profile.propertyValue + 1, `${tag(p.goal)}: LTV ${(housing / input.profile.propertyValue).toFixed(3)}`);
        else if (!p.onFreeProperty) {
          // The non-bank lender's own policy: first lien, or first + second together.
          const secured = owed.filter((l) => l.group !== "loan" || l.source_type === "תמהיל אוטומטי").reduce((a, l) => a + Number(l.amount), 0);
          // (The named lender's own cap where the line states one: tiers.ts NONBANK_LENDERS.)
          const cap = p.lender?.ltv ?? (p.structure === "secondLien" ? NONBANK_LTV.combined : NONBANK_LTV.first);
          check(secured <= cap * input.profile.propertyValue + 1, `${tag(p.goal)}: non-bank LTV ${(secured / input.profile.propertyValue).toFixed(3)} > ${cap}`);
        }
      }
      // The law that binds the lender chosen. A non-bank: the Fair Credit Law's
      // ceiling on the all-in cost, recomputed here from the board's own schedule
      // (priceLoan at the typed inflation) as an IRR on the money received.
      // (A two-deal line's parts were each held to their own lender's law in their own solve.)
      if (nonbank && p.status !== "unavailable" && !p.twoLenders) {
        const fresh = owed.filter((l) => l.source_type === "תמהיל אוטומטי");
        const fee = p.lender?.fee ?? 0.01;
        const received = fresh.reduce((a, l) => a + Number(l.amount), 0) * (1 - fee);
        if (fresh.length && received <= 1_197_707) {
          const ceiling = market.boi.rate + 15;
          for (const l of fresh) {
            const sch = priceLoan(l, typed(input.inflation)).schedule.map((x) => x.payment);
            const P = Number(l.amount) * (1 - fee);
            let lo = 0;
            let hi = 0.05;
            for (let k = 0; k < 80; k++) {
              const mid = (lo + hi) / 2;
              let pv = 0;
              let df = 1;
              for (const x of sch) pv += x * (df /= 1 + mid);
              if (pv > P) lo = mid;
              else hi = mid;
            }
            const eff = (Math.pow(1 + (lo + hi) / 2, 12) - 1) * 100;
            check(eff <= ceiling + 0.02, `${tag(p.goal)}: Fair Credit all-in ${eff.toFixed(2)}% > ${ceiling.toFixed(2)}% on a ${l.path_id === 1 ? "prime" : "kz"} tranche`);
          }
          check(p.checks.some((c) => c.label === "תקרת העלות בחוק אשראי הוגן" && c.ok), `${tag(p.goal)}: non-bank proposal without a holding Fair Credit check`);
        }
        // (Not on the two-lender combined line: its מחזור part is a bank's, and carries the bank's checks.)
        check(!p.checks.some((c) => c.rule.includes("הוראה 329 סעיף 7")), `${tag(p.goal)}: a 329 check on a non-bank mix`);
      }
      if (p.status === "ok") check(p.checks.every((c) => c.ok), `${tag(p.goal)}: ok with a failing check ${p.checks.filter((c) => !c.ok).map((c) => c.label)}`);
      // 4. kept rows are the board's own copy of the master row
      const kept = p.rows.filter((l) => l.source_type !== "תמהיל אוטומטי");
      for (const mv of p.moves.filter((m) => m.action === "keep")) {
        // The board's copy of the master row, still carrying the payment the document prints (a kept debt is not re-priced).
        const src = masterById.get(mv.id)!;
        const want = { ...foldMasterRow(src, false, "x"), ...(src.source_monthly != null ? { source_monthly: src.source_monthly, source_monthly_basis: src.source_monthly_basis } : {}) };
        const strip = (l: ImportedLoan) => JSON.stringify({ ...l, id: 0, mix_id: 0 });
        check(kept.some((l) => strip(l) === strip(want)), `${tag(p.goal)}: kept row ${mv.label} is not foldMasterRow(master)`);
      }
      // 5. guarantees travel, never counted
      const guar = input.master.filter((l) => l.is_guarantor).length;
      check(p.rows.filter((l) => l.is_guarantor).length === guar, `${tag(p.goal)}: guarantees ${p.rows.filter((l) => l.is_guarantor).length} ≠ ${guar}`);
      // 6a. the solver budgets with the payment the board will show: a goal may never
      // come out "no-gain" because its own read-out runs over the budget it held
      // (that is the model and the read-out disagreeing, not a result).
      // (Only where the goal's solve holds the budget and the budget is reachable at all: the
      // lowest payment any mix reaches, the payment goal's, is within it. Consolidation, and a
      // budget below every mix, honestly read "over the budget".)
      const floor = r.proposals.find((x) => x.goal === "payment" && x.status !== "unavailable")?.metrics.monthly ?? Infinity;
      if (["years", "savings", "stable", "balanced"].includes(p.goal) && floor <= budget + 0.5)
        check(!(p.note ?? "").includes("חורג מהמסגרת"), `${tag(p.goal)}: read-out over the budget the solver held: ${p.note}`);
      // 6. budget-holding goals hold it
      // קיצור שנים holds its own ceiling: today's payment (the budget) or, with no budget set,
      // up to YEARS_STRETCH above the reference payment — never more.
      const refPay = due?.reference.monthly ?? r.today.monthly;
      const given = !!(input.profile.budget && input.profile.budget > 0);
      const ceiling = p.goal === "years" ? p.budget ?? budget : budget;
      // A years no-gain note that quotes what a one-year shortening takes never contradicts the verdict:
      // the payment is above the ceiling, or the note names the rule that refused it (the five-year guard,
      // the stretch rule). Audit 3 R6: L14 "מחייב החזר של ₪3,345" under its ₪3,526 ceiling, no-gain.
      if (p.goal === "years" && p.status === "no-gain" && p.budget !== undefined) {
        const need = (p.note ?? "").match(/מחייב החזר של ₪([\d,]+) בחודש/);
        if (need)
          check(
            Number(need[1].replace(/,/g, "")) > p.budget + 0.5 || /אבל בתרחיש לחץ ההחזר שלו עולה|נלקחת רק כשהיא מקצרת את החוב בשנה לפחות/.test(p.note ?? ""),
            `${tag(p.goal)}: no-gain, and its note says a year takes ₪${need[1]}, within the ₪${fmt(p.budget)} ceiling, without the rule that refused it`
          );
      }
      if (p.goal === "years" && p.status !== "unavailable") {
        check(p.budget !== undefined, `${tag(p.goal)}: no ceiling on the years proposal`);
        check(given ? Math.abs((p.budget ?? 0) - budget) <= 0.5 : (p.budget ?? 0) <= Math.round(refPay * (1 + YEARS_STRETCH)) + 0.5 && (p.budget ?? 0) >= budget - 0.5, `${tag(p.goal)}: years ceiling ${p.budget} outside [${budget}, ${Math.round(refPay * (1 + YEARS_STRETCH))}]`);
      }
      if (BUDGET_GOALS.includes(p.goal) && p.status !== "no-gain") check(p.metrics.monthly <= ceiling + 0.5, `${tag(p.goal)}: ${p.metrics.monthly} over budget ${ceiling}`);
      // A state-eligibility loan is repaid only by קיצור שנים and החזר חודשי נמוך (the goals that may lift
      // its lock), unless it is due now (then every goal pays it off).
      // (A non-bank first lien clears the property, eligibility loans included, by law of the lien.)
      // (מחזור ואיחוד יחד follows the מחזור goal it is built on, Proposal.basis.)
      const zakGoal = p.section === "together" ? p.basis ?? p.goal : p.goal;
      if (zakGoal !== "years" && zakGoal !== "payment" && p.structure !== "firstLien")
        for (const mv of p.moves) if (mv.action !== "keep" && !mv.due && masterById.get(mv.id)?.source_eligibility) check(false, `${tag(p.goal)}: repays an eligibility loan (${mv.label})`);
      // And a line that does repay one says so, with what the subsidy is worth (fuzz 2027 Z96: the two-lender line dropped it).
      if (p.status === "ok" && p.structure !== "firstLien" && p.moves.some((mv) => mv.action !== "keep" && !mv.due && masterById.get(mv.id)?.source_eligibility))
        check(p.reasons.some((x) => x.includes("הזכאות") && /הסבסוד/.test(x)), `${tag(p.goal)}: repays an eligibility loan without saying what the subsidy is worth`);
      // 7. no "ok" proposal is worse than today on its own goal — or, with debt due
      // now, than the reference (today + the cheapest clearing of that debt).
      // Total paid is compared within the neutral residue (rules.ts MATERIAL.neutral):
      // a smaller difference is the rounding of ₪1,000 tranches, not a cost.
      const s0 = p.stress[0];
      const neutral = MATERIAL.neutral(s0?.todayTotalPaid ?? 0);
      const ref = due?.reference;
      const fP = s0 ? s0.totalPaid - s0.todayTotalPaid : 0;
      const tP = ref ? p.metrics.totalPaid - ref.totalPaid : d.totalPaid;
      if (p.status === "ok") {
        const worst = (k: "totalPaid" | "todayTotalPaid") => Math.max(...p.stress.slice(1).map((x) => x[k]));
        const relief = (ref ? ref.monthly : r.today.monthly) - p.metrics.monthly;
        const own: Record<GoalId, boolean> = {
          // (Against a solved reference the two are rounded apart: each tranche to the shekel.)
          // (And with a request no named lender raises beside the mortgage, the reference is an estimate nobody offers.)
          payment: (relief > (ref ? -1.5 : -0.5) && (ref ? true : d.monthly < 0)) || (!!ref && r.proposals.some((x) => (x.goal as string) === "cashOut" && x.status === "unavailable")),
          consolidate: relief > -0.5 && (ref ? true : d.monthly < 0),
          // The איחוד lines (2026-12-10): the lowest payment worth its price, and a saving at no higher a payment.
          // (/aa111test: with a request for more money, the lowest-payment raise is the request itself, no worse than its
          // cheapest way: the reference.)
          consolidatePayment: (r.dueNow?.items ?? []).some((x) => (x.kind as string) === "cash") ? relief > -0.5 : relief > 0.5 && (fP <= relief * LINE_PRICE + neutral || !!input.profile.override),
          consolidateSavings: fP < 0 && tP <= neutral,
          consolidateNonbank: relief > -0.5 && (ref ? true : d.monthly < 0),
          // מחזור ואיחוד יחד: relief, or a saving at no higher a payment.
          together: (relief > -0.5 && (ref ? true : d.monthly < 0)) || (fP < 0 && tP <= neutral && relief >= -0.5),
          togetherPayment: relief > 0.5 && (fP <= relief * LINE_PRICE + neutral || !!input.profile.override),
          togetherSavings: fP < 0 && tP <= neutral,
          ...({ steady: fP < 0 && tP <= neutral, togetherSteady: fP < 0 && tP <= neutral } as object),
          // קיצור שנים never costs more than the reference, forecast or typed.
          years: (ref ? p.metrics.months < ref.months : d.months < 0) && fP <= neutral && tP <= neutral,
          savings: fP < 0 && tP <= neutral,
          // מאוזן: a relief that costs no more, or a saving at no higher a payment.
          balanced: (relief > 0 && fP <= neutral && tP <= neutral) || (fP < 0 && tP <= neutral && relief >= -0.5),
          // יציבות מרבית in payment: the worst economy's highest payment over the whole life falls.
          stable: Math.max(...p.stress.map((x) => x.peakMonthly)) < Math.max(...p.stress.map((x) => x.todayPeakMonthly)),
        };
        // A goal the table does not name (/aa111test's refiNonbank: the bank's goal solved at a non-bank lender) is
        // held to the goal it was solved for (Proposal.basis).
        check(own[p.goal] ?? (p.basis ? own[p.basis] : false), `${tag(p.goal)}: "ok" but not better than ${ref ? "the reference" : "today"} on its own goal (relief ${relief}, forecast ${fmt(fP)}, typed ${fmt(tP)})`);
      }
      // 7d. The cost goals' gates hold on every offered answer: the costs come back
      // within BREAK_EVEN_MAX (an estimated fee at the band's low end at least, and
      // then a caveat says so), and stability's worst-economy peak falls materially.
      if (p.status === "ok" && (p.goal === "savings" || p.goal === "balanced" || p.goal === "stable") && p.costs.prepaymentFees + p.costs.setup > 0) {
        const be = p.costs.breakEvenMonths;
        const within = be !== null ? be <= BREAK_EVEN_MAX : p.goal === "stable";
        check(within || p.caveats.some((c) => c.startsWith("עמלות הפירעון הן הערכה")), `${tag(p.goal)}: "ok" with break-even ${be ?? "never"} and no fee-band caveat`);
      }
      if (p.status === "ok" && p.goal === "stable") {
        const now = Math.max(...p.stress.map((x) => x.todayPeakMonthly));
        const next = Math.max(...p.stress.map((x) => x.peakMonthly));
        check(now - next >= MATERIAL.monthly(due ? due.reference.monthly : r.today.monthly) - 1, `${tag(p.goal)}: "ok" while the worst-economy peak falls only ${fmt(now - next)}`);
      }
      // 7a. One-off costs out of proportion to the debt are never offered (override off).
      if (p.status === "ok" && !input.profile.override && p.tranches.length) {
        const newMoney = p.tranches.reduce((a, t) => a + t.amount, 0);
        // …unless the refinance plainly pays for them (rules.ts COST_EARNED, the engine's own test since 8abdc4e).
        const costs = p.costs.prepaymentFees + p.costs.setup;
        // A cash request must be funded on both sides of the comparison.
        const pvToday = input.forecastOn ? (due?.reference.pv ?? r.today.outlook?.pv) : r.today.pv;
        const pvMix = input.forecastOn ? p.metrics.outlook?.pv : p.metrics.pv;
        const earned = pvToday !== undefined && pvMix !== undefined && pvToday - pvMix >= COST_EARNED.pvMultiple * costs && p.costs.breakEvenMonths !== null && p.costs.breakEvenMonths <= COST_EARNED.months;
        check(earned || costs <= REFI_COST_MAX * newMoney + 0.5, `${tag(p.goal)}: "ok" with one-off costs ${fmt(costs)} over ${REFI_COST_MAX * 100}% of ${fmt(newMoney)} new money`);
      }
      // 7b. מאוזן's two measures: stated, consistent with the figures, in a reason, and its status rule.
      if (p.goal === "balanced") {
        const b = p.balance;
        check(!!b, `${tag(p.goal)}: no balance figures`);
        if (b && s0) {
          const relief = (ref ? ref.monthly : r.today.monthly) - p.metrics.monthly;
          check(Math.abs(b.relief - relief) <= 1 && Math.abs(b.saving + fP) <= 2, `${tag(p.goal)}: balance relief ${b.relief}/saving ${b.saving} ≠ the proposal's ${relief}/${-fP}`);
          const fr = b.reliefMax > 0 ? b.relief / b.reliefMax : 0;
          const sv = b.savingMax > 0 ? b.saving / b.savingMax : 0;
          // (The figures are rounded to the shekel: a share of small figures carries that rounding.)
          const slack = 0.01 + (b.reliefMax > 0 ? 1 / b.reliefMax : 0) + (b.savingMax > 0 ? 1 / b.savingMax : 0);
          check([Math.min(fr, sv), fr, sv].some((x) => Math.abs(x - b.t) <= slack), `${tag(p.goal)}: t ${b.t} is neither share (${fr.toFixed(3)}, ${sv.toFixed(3)})`);
          const todayCost = s0.todayTotalPaid - r.today.balance;
          const both = !due && b.reliefMax >= MATERIAL.monthly(r.today.monthly) && b.savingMax >= 1.02 * MATERIAL.cost(todayCost);
          if (p.status === "ok" && both) {
            tally.balanced++;
            tally.tLow = Math.min(tally.tLow, b.t);
            tally.tSum += b.t;
            tally.tN++;
            // Both measured: never all relief and no saving (at least a tenth of the most
            // saving), and the payment no higher. On a concave frontier both shares are ½
            // or more; on a dented one, where relief comes only from a longer term and
            // saving only from a shorter one, t can be small (fuzz Z49 0.29, Z258 0.16):
            // the corpus prints the lowest and the mean.
            // (Or most of the relief beside a material saving: fuzz 2027 Z153, where the saving lies only in a
            // ₪0-a-month accruing bullet whose every refinance raises the payment, and debts move whole: the two
            // corners are ₪404 + ₪54,134 and ₪1 + ₪596,678, and nothing between them.)
            check((b.saving >= 0.1 * b.savingMax || (b.relief >= 0.5 * b.reliefMax && b.saving >= MATERIAL.cost(todayCost))) && b.relief > -1, `${tag(p.goal)}: balanced ok with t ${b.t} (relief ${b.relief}/${b.reliefMax}, saving ${b.saving}/${b.savingMax})`);
            const all = p.reasons.join(" ");
            for (const v of [b.relief, b.reliefMax, b.saving, b.savingMax]) check(all.includes(`₪${Math.abs(v).toLocaleString("en-US")}`), `${tag(p.goal)}: the reasons do not state ${v}: ${p.reasons[0]}`);
          }
        }
        // Never refused over a difference within the neutral residue.
        const over = (p.note ?? "").match(/מייקרת את סך התשלומים ב-₪([\d,]+)/);
        if (over) check(Number(over[1].replace(/,/g, "")) > neutral, `${tag(p.goal)}: refused over ₪${over[1]}, within the neutral ₪${fmt(neutral)}`);
      }
      // 7c. No needless sliver: every tranche under a tenth of its segment's new money says why it stays.
      for (const seg of ["housing", "allPurpose"] as const) {
        const ts = p.tranches.filter((t) => t.segment === seg);
        if (ts.length < 2) continue;
        const N = ts.reduce((a, t) => a + t.amount, 0);
        for (const t of ts)
          if (t.amount < SLIVER_SHARE * N) {
            tally.slivers++;
            if (t.keptSmall) tally.slivMarked++;
            check(!!t.keptSmall, `${tag(p.goal)}: ${t.track} ${fmt(t.amount)} is under ${SLIVER_SHARE * 100}% of ${fmt(N)} with no reason to stay`);
          }
      }
      whyLint(tag(p.goal), p);
      waveLints(tag(p.goal), input, r, p);
      // The cost column (typed interest + indexation): a disagreement in sign with the forecast, or a
      // cost-claiming "ok" goal that shows a higher cost than today, is stated in the FIRST reason with its figures.
      {
        const figures = (x: string) => (x.match(/₪[\d,]+/g) ?? []).map((f) => Number(f.slice(1).replace(/,/g, "")));
        const has = (x: string, v: number) => figures(x).some((f) => Math.abs(f - Math.round(Math.abs(v))) <= 2);
        const first = p.reasons[0] ?? "";
        const tC = d.totalCost;
        // The forecast side is the stress panel's own figure, everything paid (stress[0]): one source for
        // every forecast sentence (audit 3 R5: L16 stability said the forecast cost fell ₪13,636 and, three
        // sentences on, that it rose ₪32,798; the first was interest and indexation net of the costs financed).
        if (p.metrics.outlook && r.today.outlook && !due) {
          if (Math.abs(tC) >= 1000 && Math.abs(fP) > Math.max(1000, neutral) && Math.sign(tC) !== Math.sign(fP) && p.moves.some((m) => m.action !== "keep"))
            check(has(first, tC) && has(first, fP), `${tag(p.goal)}: typed cost ${fmt(tC)} and forecast ${fmt(fP)} disagree in sign, first reason must name both: ${first}`);
        }
        // Every sentence that states the forecast change in what is paid states stress[0]'s figure.
        if (s0)
          for (const x of [...p.reasons, ...p.caveats, p.note ?? ""]) {
            const said = [
              ...Array.from(x.matchAll(/בתחזית בנק ישראל משלמים בסך הכול ₪[\d,]+ במקום ₪[\d,]+[^,]*, (?:חיסכון|תוספת) של ₪([\d,]+)/g)),
              ...Array.from(x.matchAll(/בתחזית(?: בנק ישראל)? סך התשלומים(?:, כולל העמלות והעלויות,)? (?:עולה|יורד) ב-₪([\d,]+)/g)),
              ...Array.from(x.matchAll(/ותחזית בנק ישראל, [^.]*?מראה (?:חיסכון|תוספת) של ₪([\d,]+)/g)),
              ...Array.from(x.matchAll(/והמחיר הוא ₪([\d,]+) יותר בסך התשלומים בתחזית/g)),
              ...Array.from(x.matchAll(/מייקר את סך התשלומים ב-₪([\d,]+), כי הפריסה/g)),
            ];
            for (const mm of said) check(Math.abs(Number(mm[1].replace(/,/g, "")) - Math.abs(fP)) <= 2, `${tag(p.goal)}: a forecast figure ₪${mm[1]} that is not the stress panel's ${fmt(fP)}: ${x.slice(0, 140)}`);
          }
        if (p.status === "ok" && !due && ["savings", "balanced", "stable"].includes(p.goal) && tC > neutral)
          check(first.includes("הריבית וההצמדה") && has(first, tC), `${tag(p.goal)}: shows a higher cost (${fmt(tC)}) than today, first reason must say so: ${first}`);
      }
      // reasons and caveats exist and carry numbers
      if (p.status === "ok") check(p.reasons.length >= 3 && p.reasons.length <= 5 && p.reasons.every((x) => /\d/.test(x)), `${tag(p.goal)}: reasons ${p.reasons.length}`);
    }
    // 8. cross-goal orderings. Within one structure they hold exactly. Across two
    // (internal refinance vs a move to another bank; second vs first lien) the
    // structure choice is sticky by the materiality threshold, so an inversion
    // up to that threshold is allowed, and no more.
    const by = (g: GoalId) => r.proposals.find((p) => p.goal === g && p.status !== "unavailable");
    const kind = (p: Proposal) => `${p.structure ?? "bank"}/${p.refinance ?? ""}`;
    const refMonthly = due?.reference.monthly ?? r.today.monthly;
    const todayCost = Math.max(r.today.totalCost, r.today.outlook?.totalCost ?? 0);
    const slack = (a: Proposal, b: Proposal, what: "monthly" | "months" | "cost") =>
      kind(a) === kind(b) ? 0 : what === "monthly" ? MATERIAL.monthly(refMonthly) : what === "months" ? MATERIAL.months : MATERIAL.cost(todayCost);
    // On the DISPLAYED figures: the payment goal shows the best payment for its price of all goals (rules.ts
    // RELIEF_PRICE_MAX since 2026-12-04: month one + what it pays above the reference / 360, index.ts payValue), the
    // lowest payment outright under the override.
    const pay = by("payment");
    // (Relief first, at any price, only where the override builds past a block: index.ts Ctx.reliefFirst.)
    const reliefFirst = !!input.profile.override && r.blocks.length > 0;
    const payValue = (p: Proposal) => p.metrics.monthly + (reliefFirst || !p.stress[0] ? 0 : Math.max(0, p.stress[0].totalPaid - p.stress[0].todayTotalPaid) / LINE_PRICE);
    // Only where the payment goal offers a mix: a no-gain answer is shown as not offered, and another goal's
    // budget repair in proposalOf runs after the payment goal's last ordering pass (L46 tight: years repaired from
    // ₪3,843 to ₪3,748 while payment, no-gain on ₪58 of relief, read ₪5 worse on value).
    if (pay?.status === "ok")
      for (const p of r.proposals) {
        if (p === pay || p.status === "unavailable") continue;
        // The payment goal is the lowest payment of the מחזור lines (Proposal.section): איחוד and the combined
        // row move other debts, and are their own products.
        if ((p.section ?? "refi") !== "refi") continue;
        // A separately labelled fallback if the bank refuses is not a bank quote.
        // The bank must still beat every other bank refinance on its own measure.
        if (String(p.goal) === "refiNonbank" && pay.structure === "bank") {
          check(!!p.lender && p.structure !== "bank", `${name}: missing lender on the separate non-bank alternative`);
          continue;
        }
        // A rival under the relief bar does not count against a payment line over it (index.ts keepsOffer: an offer
        // is not replaced by a better-valued mix that is no offer, L02).
        if (!reliefFirst && refMonthly - pay.metrics.monthly >= MATERIAL.monthly(refMonthly) && refMonthly - p.metrics.monthly < MATERIAL.monthly(refMonthly)) continue;
        // A mix above the payment goal's ceiling (today's payment, or the reference) is not one it may take.
        if (!reliefFirst && p.metrics.monthly > refMonthly + 0.5) continue;
        check(payValue(pay) <= payValue(p) + slack(pay, p, "monthly") + 1, `${name}: payment ${pay.metrics.monthly} > ${p.goal} ${p.metrics.monthly} (displayed, value ${Math.round(payValue(pay))} > ${Math.round(payValue(p))})`);
      }
    // …and savings shows the lowest typed cost (interest + indexation) among the budget-holding goals whose mix obeys its rules
    // (savings' own rules include the PV cap: no more than today in present value at the board's discount rate).
    const refPv = due ? due.reference.pv : r.today.outlook?.pv;
    // …and a mix that repays an eligibility loan is outside savings' rules (only years and payment may).
    const zakFree = (p: Proposal) => p.structure === "firstLien" || !p.moves.some((m) => m.action !== "keep" && !m.due && masterById.get(m.id)?.source_eligibility);
    const pvOk = (p: Proposal) => zakFree(p) && (refPv === undefined || !p.metrics.outlook || p.metrics.outlook.pv <= refPv + 1);
    // Savings shows the lowest typed cost only within DISPLAY_GIVE of its own
    // objective (audit S1); an offered savings that shows more than another goal
    // offered within its rules says so in a caveat that names that goal.
    const savD = by("savings");
    // מאוזן follows the saving goal on the cheap debts (index.ts solveHolding): in the same structure it moves a debt
    // savings holds as cheaper than new money only when it has no answer that keeps it, and then says so.
    const balD = by("balanced");
    if (savD && balD && savD.status !== "unavailable" && balD.status !== "unavailable" && !balD.sameAs && balD.structure === savD.structure && balD.refinance === savD.refinance && balD.priceBank === savD.priceBank)
      for (const m of balD.moves) {
        if (m.action === "keep" || savD.moves.find((x) => x.id === m.id)?.heldCheap === undefined) continue;
        check(m.why.includes("אין ליעד הזה תמהיל שעומד בכללים"), `${name}: מאוזן moves ${m.label}, which savings holds as cheaper than new money`);
      }
    if (savD && savD.status === "ok")
      for (const g of ["years", "balanced", "consolidate", "stable"] as GoalId[]) {
        const p = by(g);
        if (!p || p.status !== "ok" || p.sameAs === "savings" || p.metrics.monthly > budget + 0.5 || !shareCapOk(p, input.master) || !pvOk(p)) continue;
        // (איחוד is another product since the separation: savings may not borrow its mix.)
        if ((p.section ?? "refi") !== "refi") continue;
        // …and none of the debts savings holds as cheaper than new money (CHEAP_KEEP: another goal may lift it on its own measure).
        if (p.moves.some((m) => m.action !== "keep" && savD.moves.some((x) => x.id === m.id && x.heldCheap !== undefined))) continue;
        if (savD.metrics.totalCost <= p.metrics.totalCost + 1 + slack(savD, p, "cost")) continue;
        check(savD.caveats.some((c) => c.includes(p.label)), `${name}: savings shows cost ${fmt(savD.metrics.totalCost)} > ${g} ${fmt(p.metrics.totalCost)} and no caveat names it`);
      }
    const years = by("years");
    if (years)
      for (const g of ["savings", "balanced", "consolidate", "stable"] as GoalId[]) {
        const p = by(g);
        if (p && (p.section ?? "refi") !== "refi") continue;
        // Only against mixes within years' own rules: the track share cap (a non-bank savings may
        // adopt stable's single-track mix, corpus Z150), no eligibility loan repaid where years may not,
        // and no more paid in total than the reference (forecast and typed, within the neutral residue).
        if (!p || !shareCapOk(p, input.master)) continue;
        // …and its five-year guard at its ceiling (a mix that breaks it is outside years' rules).
        // (Its caps are shown rounded up; the engine tests a rival at the cap itself, to the shekel.)
        // On every month 1–60, as the engine holds years' guard on a rival's rows (rowsHold, audit 3 R4): at the
        // solver's samples only, fuzz Z331 counted three 234-month mixes that break it between samples.
        if (years.guard && years.guard.kind !== "none" && !guardOk(p.rows, input.inflation, years.guard.caps.map((c) => c - 1), EVERY60)) continue;
        if (p.moves.some((m) => m.action !== "keep" && years.moves.some((x) => x.id === m.id && x.heldCheap !== undefined))) continue;
        const pn = MATERIAL.neutral(p.stress[0]?.todayTotalPaid ?? 0);
        if ((p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0) > pn || (due ? p.metrics.totalPaid - due.reference.totalPaid : p.delta.totalPaid) > pn) continue;
        check(years.metrics.months <= p.metrics.months + slack(years, p, "months") || (!!p.lender && years.caveats.some((c) => c.includes(p.label) && c.includes("מוקדם יותר"))), `${name}: years ends at ${years.metrics.months} after ${g} ${p.metrics.months}`);
      }
    const sav = by("savings");
    if (sav) {
      const J = (p: Proposal) => 0.75 * p.stress[0].totalPaid + 0.25 * Math.max(...p.stress.map((s) => s.totalPaid));
      // Savings' own objective: no offered mix within its rules (the budget, the
      // share cap, the PV cap, the typed read-out within the neutral residue) costs
      // less on it, by more than the display repair's allowance.
      const nt = MATERIAL.neutral(sav.stress[0]?.todayTotalPaid ?? 0);
      for (const g of ["years", "balanced", "consolidate", "stable"] as GoalId[]) {
        const p = by(g);
        if (!p || p.status !== "ok" || p.metrics.monthly > budget + 0.5 || !shareCapOk(p, input.master) || !pvOk(p)) continue;
        if ((due ? p.metrics.totalPaid - due.reference.totalPaid : p.delta.totalPaid) > nt) continue;
        // …and none of the debts savings keeps as cheaper than new money (CHEAP_KEEP; the consolidation does not keep them).
        if (p.moves.some((m) => m.action !== "keep" && sav.moves.some((x) => x.id === m.id && x.heldCheap !== undefined))) continue;
        if (sav.status === "ok" && (p.costs.breakEvenMonths === null || p.costs.breakEvenMonths > BREAK_EVEN_MAX) && p.costs.prepaymentFees + p.costs.setup > 0) continue;
        // (Within the מחזור lines: איחוד and the combined row move other debts — Proposal.section.)
        if ((p.section ?? "refi") === "refi") check(J(sav) <= J(p) * 1.0015 + 500 + slack(sav, p, "cost"), `${name}: savings cost ${fmt(J(sav))} > ${g} ${fmt(J(p))}`);
      }
      // Audit S2: stable never beats savings on payment, forecast, worst economy and present value at once.
      // (Within savings' rules: a stable mix the typed read-out contradicts is one savings may not offer, L11 at 0% inflation.)
      const st = by("stable");
      const stTyped = st ? (due ? st.metrics.totalPaid - due.reference.totalPaid : st.delta.totalPaid) : Infinity;
      const stLifts = !!st && st.moves.some((m) => m.action !== "keep" && sav.moves.some((x) => x.id === m.id && x.heldCheap !== undefined));
      if (st && !stLifts && sav.status !== "unavailable" && st.status === "ok" && sav.status === "ok" && shareCapOk(st, input.master) && pvOk(st) && stTyped <= nt) {
        const w = (p: Proposal) => Math.max(...p.stress.map((x) => x.totalPaid));
        const pv = (p: Proposal) => p.metrics.outlook?.pv ?? p.metrics.pv;
        const m = 0.0015;
        const dominated = st.metrics.monthly <= sav.metrics.monthly && st.stress[0].totalPaid < sav.stress[0].totalPaid * (1 - m) && w(st) < w(sav) * (1 - m) && pv(st) < pv(sav) * (1 - m);
        check(!dominated, `${name}: stable dominates savings on payment, forecast, worst case and PV`);
      }
    }
    check(!r.proposals.some((p) => "twin" in p && p.twin), `${name}: a line carries the saving goal's other answer to the sheet`);
    // חיסכון בהחזר יציב (/aa111test): beside a saving line only, a mix of its own, cheaper than it at an equal payment, no
    // worse on the other readings, and its sentence holds the figures of this file.
    for (const [from, goal] of [["savings", "steady"], ["togetherSavings", "togetherSteady"]]) {
      const p = r.proposals.find((x) => (x.goal as string) === goal);
      if (!p) continue;
      const own = r.proposals.find((x) => x.goal === from && x.status === "ok");
      check(p.status === "ok" && !!own, `${name}: ${goal} stands without its saving line`);
      if (!own) continue;
      const nt = MATERIAL.neutral(p.stress[0]?.todayTotalPaid ?? 0);
      const step = MATERIAL.cost(due ? own.stress[0].todayTotalPaid : r.today.totalCost);
      const [a, b] = onEqualTerms([p.rows, own.rows, input.master], Math.max(r.today.monthly, p.metrics.monthly, own.metrics.monthly), input.discountRate);
      const more = p.stress[0].totalPaid - own.stress[0].totalPaid;
      const why = p.reasons.find((x) => x.startsWith("לעומת ")) ?? "";
      const bad = [
        p.metrics.monthly > budget + 0.5 && "over the budget",
        a.climb >= b.climb && "its payment does not climb less than the saving's",
        why && Math.abs(b.early - a.early) >= 1500 && !why.includes(`${b.early > a.early ? "פחות" : "יותר"}, ובסך הכול`) && "states the ten years the wrong way round",
        why && Math.abs(Number((why.match(/ועד ₪([\d,]+) בהמשך/)?.[1] ?? "0").replace(/,/g, "")) - (Math.max(a.top, b.top) - Math.max(r.today.monthly, p.metrics.monthly, own.metrics.monthly) >= 60 ? Math.max(a.top, b.top) : 0)) > (why.includes("בהמשך") ? 60 : 0) && `states another top than ₪${fmt(Math.max(a.top, b.top))}`,
        a.rise > b.rise + 1 && "its payment rises higher than the saving's",
        why && !(Math.abs(Number(why.match(/ומפנים את ההפרש לפירעון מוקדם, משלמים כאן ₪([\d,]+) פחות/)?.[1]?.replace(/,/g, "")) - (b.race[0] - a.race[0])) <= Math.max(200, 0.01 * (b.race[0] - a.race[0]))) && `states another gain than ₪${fmt(b.race[0] - a.race[0])}`,
        why && Math.abs(b.early - a.early) >= 1500 && !(Math.abs(Number(why.match(/הראשונות משלמים כאן ₪([\d,]+)/)?.[1]?.replace(/,/g, "")) - Math.abs(b.early - a.early)) <= 200) && `states another ten-year figure than ₪${fmt(b.early - a.early)}`,
        b.race[0] - a.race[0] < 0.8 * step && `gains only ₪${fmt(b.race[0] - a.race[0])} at an equal payment`,
        a.pv > b.pv + nt + 1 && "dearer in present value",
        a.ten > b.ten + nt + 1 && "worse after ten years",
        a.five > b.five + step + nt + 1 && "worse after five years",
        !why && "does not say what it costs beside the saving",
        why && Math.abs(more) > nt && !why.includes(`${fmt(Math.abs(more))} ${more > 0 ? "יותר" : "פחות"}`) && "states another total",
        r.proposals.some((x) => x !== p && x.status === "ok" && JSON.stringify(x.rows.map((l) => [l.path_id, l.amount, l.months, l.rate])) === JSON.stringify(p.rows.map((l) => [l.path_id, l.amount, l.months, l.rate]))) && "is another line's mix",
      ].filter(Boolean);
      check(!bad.length, `${name}: ${goal}: ${bad.join(", ")}`);
    }
    check(r.recommended === null || r.proposals.some((p) => p.goal === r.recommended && p.status === "ok"), `${name}: recommended ${r.recommended} is not an ok proposal`);
    // F. The first offered goal that costs no more than the reference; a goal that
    // buys something at a price only when a budget below today's payment asks for it.
    {
      const fP = (p: Proposal) => (p.stress[0] ? p.stress[0].totalPaid - p.stress[0].todayTotalPaid : 0);
      const nt = MATERIAL.neutral(r.proposals.find((p) => p.stress[0])?.stress[0].todayTotalPaid ?? 0);
      const offered = (g: GoalId) => r.proposals.find((p) => p.goal === g && p.status === "ok" && !p.sameAs && sound(p));
      const first = (["balanced", "savings", "stable", "years", "consolidate", "consolidateSavings", "consolidateNonbank", ...(lowest ? ["togetherSavings"] : [])] as GoalId[]).find((g) => {
        const p = offered(g);
        return p && fP(p) <= nt;
      });
      const asked = !!(input.profile.budget && input.profile.budget < (due?.reference.monthly ?? r.today.monthly) - 0.5);
      // מחזור ואיחוד יחד when it costs no more than the reference and is worth more than the line the rule picks.
      const W = (p: Proposal) => p.metrics.monthly + fP(p) / RELIEF_PRICE_MAX;
      const both = offered("together");
      const alone = first ? offered(first) : undefined;
      const want = both && fP(both) <= nt && (!alone || W(both) < W(alone) - 1) ? "together" : first ?? (asked ? (["balanced", "payment"] as GoalId[]).find((g) => offered(g)) : undefined) ?? null;
      const rec = r.proposals.find((p) => p.goal === r.recommended && p.status === "ok");
      const pick = want && r.proposals.find((p) => p.goal === want);
      if (lowest && rec && pick && rec !== pick) {
        // /aa111test: another line takes the first pick's place only by value: within today's payment and a tenth of it
        // above the pick, no worse on any reading, and a gain that is worth the relief given up.
        const now = due?.reference.monthly ?? r.today.monthly;
        const [a, b] = onEqualTerms([rec.rows, pick.rows], Math.max(r.today.monthly, ...r.proposals.filter((p) => p.status === "ok").map((p) => p.metrics.monthly)), input.discountRate);
        const more = rec.metrics.monthly - pick.metrics.monthly;
        const gain = b.race[0] - a.race[0];
        const said = rec.reasons.find((x) => x.startsWith("מומלץ על פני") && x.includes(FAIR_REASON)) ?? "";
        const high = (p: Proposal) => Math.max(...p.stress.map((x) => x.peakMonthly));
        const top = (x: number[]) => Math.max(...x);
        const why = [
          rec.metrics.monthly > Math.max(now, pick.metrics.monthly) + 1 && "over today's payment",
          !!input.profile.budget && rec.metrics.monthly > input.profile.budget + 1 && "over the typed budget",
          more > 0.1 * now + 1 && `pays ₪${fmt(more)} a month more`,
          // (Its own stream here, so within twice the neutral residue; the reader's figures come from the engine's.)
          gain <= 0 && "no cheaper at an equal payment",
          a.five > b.five + MATERIAL.cost(r.today.totalCost) + nt && "worse after five years",
          high(rec) > high(pick) + 2 * MATERIAL.monthly(now) && "a higher worst payment",
          said.includes("בעוד עשר שנים") && a.ten >= b.ten && "claims a better ten years",
          said.includes("בתרחיש הגרוע") && top(a.race) > top(b.race) + nt && "claims a better worst case",
          top(a.race) > top(b.race) + 2 * nt && "dearer in the worst economy",
          a.pv > b.pv + nt + 1 && "dearer in present value",
          a.ten > b.ten + nt + 1 && "worse after ten years",
          gain < 24 * more - 2 * nt && `gains ₪${fmt(gain)} for ₪${fmt(more)} a month`,
          !said && "gives no reason",
        ].filter(Boolean);
        check(!why.length, `${name}: recommended ${r.recommended} over ${want}: ${why.join(", ")}`);
      } else check(r.recommended === want, `${name}: recommended ${r.recommended} where the rule picks ${want}`);
      if (r.recommended === null && r.proposals.some((p) => p.status === "ok")) wave.recNull++;
    }
  }

  /**
   * THE OVERRIDE. Blocks are returned always; a block is overridden exactly when
   * the override is on and it is not law for the lender chosen; every proposal
   * built past a lifted block names it, with its condition, in its FIRST caveat;
   * debt due now is paid off in every proposal at its stated balance; a forced
   * bank tier on a client a bank would refuse says so first.
   */
  function verifyOverride(name: string, input: AutoMixInput, r: AutoMixResult) {
    const o = !!input.profile.override;
    for (const b of r.blocks) check(b.overridden === (o && !b.law), `${name}: block ${b.id} overridden=${b.overridden} with override ${o}, law ${b.law}`);
    const lifted = r.blocks.filter((b) => b.overridden);
    if (!o) check(!r.dueNow || r.dueNow.items.every((x) => (x.kind as string) === "cash"), `${name}: dueNow without the override`);
    if (!r.ok) return;
    for (const p of r.proposals) {
      if (p.status === "unavailable" && !o) continue;
      const first = p.caveats[0] ?? "";
      for (const b of lifted)
        check(first.includes(b.title) && first.includes(b.condition.replace(/\.$/, "")), `${name}/${p.goal}: first caveat does not name block ${b.id} with its condition: ${first.slice(0, 120)}`);
    }
    // (A refusal that is the banks' practice alone, the age at the loan's end, does not bind a lender of the book that
    // states a later age of its own (/aa111test: קרדיטו and LOANS WISE to 85, senior products to 90 and more); that
    // lender's rules hold the line, tranche by tranche (the age rule above, aa111-lender-flow-check).)
    const refusing = r.blocks.filter((b) => b.effect === "refuses");
    const practiceAge = refusing.length > 0 && refusing.every((b) => b.id === "age" && !b.law);
    if (!o && refusing.length)
      check(
        r.proposals.every((p) => p.status === "unavailable" || (practiceAge && ((p as { lender?: { key?: string; ageEnd?: number } }).lender?.ageEnd ?? 80) > bankAge && !!(p as { lender?: { key?: string } }).lender?.key)),
        `${name}: a standing "refuses" block, yet a goal was built`
      );
    const due = r.dueNow;
    if (due) {
      const items = due.items.reduce((a, x) => a + x.balance, 0);
      const cures = due.cures.reduce((a, x) => a + x.overdue, 0);
      check(Math.abs(due.total - items - cures) <= 1, `${name}: dueNow total ${due.total} ≠ items ${items} + cures ${cures}`);
      check(due.budgetSource === (input.profile.budget ? "profile" : "reference"), `${name}: budget source ${due.budgetSource}`);
      for (const p of r.proposals) {
        if (p.status === "unavailable") continue;
        for (const x of due.items) {
          const m = p.moves.find((mv) => mv.id === x.id);
          check(!!m && m.action !== "keep" && m.due === true && m.balance === x.balance, `${name}/${p.goal}: due debt ${x.label} ${x.balance} not paid off (${m?.action})`);
        }
        check(p.reasons.some((x) => x.includes(`₪${due.total.toLocaleString("en-US")}`)), `${name}/${p.goal}: no reason names the ${due.total} due now`);
        check(p.caveats.some((x) => x.includes("מכתב סילוק")), `${name}/${p.goal}: no caveat on the growth of debt due now`);
        // Funding the amount due can replace a more expensive outstanding schedule.
        if (r.today.outlook) check(p.stress[0].todayTotalPaid === due.reference.outlookPaid, `${name}/${p.goal}: stress "today" differs from the funded reference`);
      }
    }
    // A bank tier forced on a client the engine would send to a non-bank.
    const forcedBank = o && (input.profile.tier === "bank" || input.profile.tier === "bankPremium") && r.blocks.some((b) => ["insolvency", "enforcement", "arrears", "past-due", "outside"].includes(b.id));
    if (forcedBank) for (const p of r.proposals) check((p.caveats[0] ?? "").includes("בנק מסרב"), `${name}/${p.goal}: forced bank tier without the refusal caveat first`);
  }
  /**
   * No uniform basket beats מאוזן at its own relief (audit 3: on r04 the Bank of
   * Israel's basket 1, all קל"צ at 21 years on the same debts, gave ₪115 a month
   * more relief and ₪22,821 more saving than the offered מאוזן). The baskets — all
   * קל"צ; ⅓ קל"צ ⅓ פריים ⅓ מ"צ; ½ קל"צ ½ פריים — are built on the answer's own debts
   * and all-purpose money, its housing money split as the basket (₪1,000 tranches,
   * קל"צ takes the remainder) at its weighted housing term and three years either
   * side, at the engine's own quotes. A basket that keeps the answer's relief,
   * its worst economy and every gate of the goal (the guard, the typed total and
   * the present value against today, break-even, the property's fixed and CPI
   * shares) may not save MATERIAL.cost more in the forecast.
   */
  function basketLaw(name: string, input: AutoMixInput, r: AutoMixResult) {
    const p = r.proposals.find((x) => x.goal === "balanced" && x.status === "ok");
    if (!p || r.dueNow || !forecast || !p.stress.length) return;
    const AUTOMIX = "תמהיל אוטומטי";
    const housing = p.tranches.filter((t) => t.segment === "housing");
    const NH = housing.reduce((a, t) => a + t.amount, 0);
    if (!(NH > 0)) return;
    const avg = Math.round(housing.reduce((a, t) => a + t.amount * t.years, 0) / NH);
    const variant = !p.structure || p.structure === "bank" ? (p.refinance === "move" ? "bankMove" : "bank") : p.structure;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prep: any = (__test as any).prepare(input, forecast, [], variant);
    if ("fail" in prep) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const cols: any[] = prep.ctx.cols;
    // Everything but the new HOUSING money, which the basket replaces. All-purpose tranches stay: since they are
    // labelled משכנתא when they replace one (97cb972), "group !== loan" dropped them too, and the basket then
    // lent only the housing part (L36: ₪216k of all-purpose money vanished, read as "₪404k cheaper").
    const others = p.rows.filter((l) => !(l.source_type === AUTOMIX && l.purpose !== "refi_any"));
    const owedOf = (rows: ImportedLoan[]) => owedOnly(rows).filter((l) => Number(l.months) > 0 && Number(l.amount) > 0);
    const figures = (rows: ImportedLoan[]) => {
      let monthly = 0;
      let F = 0;
      let typed = 0;
      let pv = 0;
      const paid = ECONOMIES.map(() => 0);
      const pay0: number[] = [];
      const bal0: number[] = [];
      for (const l of owedOnly(rows)) monthly += Math.round(boardMonthly(l, todayPayment(priceLoan(l, typed0(input.inflation)))));
      for (const l of owedOf(rows)) {
        const t = priceLoan(l, typed0(input.inflation));
        typed += t.totalPaid;
        const fr = priceLoan(l, { inflation: input.inflation, forecast });
        F += fr.totalPaid;
        const first = Math.round(boardMonthly(l, todayPayment(t)));
        pv += pvOf(fr.schedule.map((x, i) => (i === 0 ? first : x.payment)), input.discountRate);
        ECONOMIES.forEach((e, k) => {
          const sch = scheduleIn(l, forecast, e);
          paid[k] += sch.pay.reduce((a, x) => a + x, 0);
          if (k === 0) sch.pay.forEach((x, i) => ((pay0[i] = (pay0[i] ?? 0) + x), (bal0[i] = (bal0[i] ?? 0) + sch.bal[i])));
        });
      }
      return { monthly, F, typed, pv, W: Math.max(...paid.slice(1)), pay0, bal0 };
    };
    const today = figures(input.master);
    const answer = figures(p.rows);
    const neutral = MATERIAL.neutral(p.stress[0].todayTotalPaid);
    const matC = MATERIAL.cost(p.stress[0].todayTotalPaid - r.today.balance);
    const beOk = (b: { pay0: number[]; bal0: number[] }) => {
      let cum = 0;
      let hit: number | null = null;
      for (let m = 0; m < Math.max(today.pay0.length, b.pay0.length); m++) {
        cum += (today.pay0[m] ?? 0) - (b.pay0[m] ?? 0);
        const d = cum + (today.bal0[m] ?? 0) - (b.bal0[m] ?? 0);
        if (d >= 0 && hit === null) hit = m + 1;
        if (d < 0) hit = null;
      }
      return hit !== null && hit <= BREAK_EVEN_MAX;
    };
    const onProperty = (ls: ImportedLoan[]) => owedOnly(ls).filter((l) => l.group === "mortgage" || l.source_type === AUTOMIX);
    const shares = (ls: ImportedLoan[]) => {
      const all = ls.reduce((a, l) => a + Number(l.amount), 0);
      return { fixed: all ? ls.filter((l) => Number(l.path_id) === 2 || Number(l.path_id) === 3).reduce((a, l) => a + Number(l.amount), 0) / all : 1, linked: all ? ls.filter((l) => Number(l.path_id) === 3 || Number(l.path_id) === 5).reduce((a, l) => a + Number(l.amount), 0) / all : 0 };
    };
    const now = shares(onProperty(input.master));
    const caps = p.guard && p.guard.kind !== "none" ? p.guard.caps : null;
    for (const y0 of [avg - 3, avg, avg + 3])
      for (const parts of [[["klz", 1]], [["klz", 1 / 3], ["prime", 1 / 3], ["mz", 1 / 3]], [["klz", 0.5], ["prime", 0.5]]] as [string, number][][]) {
        const tr = parts.map(([t, sh]) => ({ c: cols.find((c) => c.key === `${t}|housing|${Math.max(t === "mz" ? 10 : 4, Math.min(30, y0))}`), sh }));
        if (tr.some((x) => !x.c)) continue;
        let used = 0;
        const rows = [...others];
        tr.forEach((x, i) => {
          const a = i === 0 ? 0 : Math.floor((x.sh * NH) / 1000) * 1000;
          used += a;
          if (i > 0) rows.push((__test as any).trancheRow(x.c.track, x.c.years, "housing", a, x.c.price, `basket-${i}`));
        });
        rows.push((__test as any).trancheRow(tr[0].c.track, tr[0].c.years, "housing", NH - used, tr[0].c.price, "basket-0"));
        const b = figures(rows);
        const sh = shares(onProperty(rows));
        const legal =
          b.monthly <= p.metrics.monthly + 0.5 &&
          b.W <= answer.W + neutral &&
          b.typed <= today.typed + neutral &&
          b.pv <= today.pv + 1 &&
          beOk(b) &&
          sh.fixed >= Math.min(FIXED_MIN, now.fixed) - 0.005 &&
          sh.linked <= Math.max(LINKED_MAX, now.linked) + 0.005 &&
          (!caps || guardOk(rows, input.inflation, caps));
        if (legal) check(!(b.F < answer.F - matC), `${name}: basket ${parts.map(([t]) => t).join("+")} at ${tr[0].c.years}y saves ${fmt(answer.F - b.F)} more than מאוזן at its relief (${b.monthly} vs ${p.metrics.monthly})`);
      }
  }
  const typed0 = (inflation: number) => ({ inflation, forecast: null });

  return { check, failures, passed: () => passed, verify, verifyOverride, lint, guardOk, shareCapOk, BUDGET_GOALS, tally, nearThreshold, wave, basketLaw };
}
