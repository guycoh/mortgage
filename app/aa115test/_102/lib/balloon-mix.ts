// WHAT THE OPTIMIZER SAYS OF A MIX IT MADE, for whoever reads the mix after it: the comparison, the years, the client's page.
//
// A BALLOON is said and not guessed. A payment far over its neighbours is also a בולט track in an ordinary mix of thirty years, or one
// the client pays today; a mix made as a balloon is repaid at once by a sale or a refinance, and is measured up to there. The month is
// read off its own row, so a row edited or a mix copied stays right.
//
// MONEY OVER THE DEBTS OF TODAY is no cost of the mix: what the client gets, and what is due today and stands in no priced row. It is
// said when the mix is made, with what the mix owed then: rows lowered or taken off the board since lend that much less of it.

import type { ImportedLoan } from "./credit";
import { isGrant } from "./price";
import { AUTOMIX_SOURCE, type Repays } from "./provenance";

export type Raised = { cash: number; closes: number };
export type MixMarks = { balloon?: boolean; raised?: Raised & { /** What the mix owed when it was made. */ of?: number }; repays?: Repays };
/** What a mix owes as the comparison counts it: rows with a sum and a term, a grant left out. */
export const owedSum = (loans: ImportedLoan[] | undefined) => (loans ?? []).filter((l) => !l.is_guarantor && !isGrant(l) && Number(l.amount) > 0 && Number(l.months) > 0).reduce((a, l) => a + Number(l.amount), 0);

/** The month a mix made as a balloon is repaid at once in. null: it is not one. */
export function balloonEnd(m: (MixMarks & { loans?: ImportedLoan[] }) | null | undefined): number | null {
  if (!m?.balloon) return null;
  const at = (m.loans ?? []).filter((l) => !l.is_guarantor && l.source_type === AUTOMIX_SOURCE && [3, 4].includes(Number(l.amortization_schedule_id))).map((l) => Math.round(Number(l.months) || 0)).filter((n) => n > 0);
  return at.length ? Math.max(...at) : null;
}
/** The first balloon of a pair: up to there the two are measured, with what is still owed. */
export function pairEnd(a: Parameters<typeof balloonEnd>[0], b: Parameters<typeof balloonEnd>[0]): number | null {
  const at = [balloonEnd(a), balloonEnd(b)].filter((x): x is number => x !== null);
  return at.length ? Math.min(...at) : null;
}
/** What is left of the money over today's debts in the mix as it stands: the client's own share is what an advisor takes off first. */
export function raisedNow(m: (MixMarks & { loans?: ImportedLoan[] }) | null | undefined): Raised {
  if (!m?.raised) return { cash: 0, closes: 0 };
  const { cash, closes, of } = m.raised;
  const fell = of === undefined ? 0 : Math.max(0, of - owedSum(m.loans));
  const own = Math.max(0, cash - fell);
  return { cash: own, closes: Math.max(0, closes - Math.max(0, fell - cash)) };
}
export const raisedOf = (m: Parameters<typeof raisedNow>[0]) => {
  const r = raisedNow(m);
  return r.cash + r.closes;
};
