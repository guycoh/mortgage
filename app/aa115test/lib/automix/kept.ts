// A debt that stays, as the row of a proposal. Apart from the engine, so that the page can write a balloon's rows (balloon.ts)
// without loading it.
import { foldMasterRow, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";

export const MIX_ID = "automix";

/**
 * A debt the client KEEPS, as a row of the proposal: the board's own copy of the
 * master row, plus the payment the document prints. foldMasterRow drops that
 * figure on purpose (fa2638b: a duplicated mortgage is a mortgage being priced,
 * as SmartNPV prices its שכפול), but a kept debt is not re-priced: it goes on
 * exactly as today, so its החזר is the printed one — and it is the figure the
 * solver budgets with (debtsOf prices the master row). Without it the read-out
 * of a kept row moved (r06: a loan printed at ₪665 read ₪971) and nine budget
 * goals on the real reports went over budget by ₪7 to ₪126.
 */
export function keptRow(l: ImportedLoan, id: string): ImportedLoan {
  return {
    ...foldMasterRow(l, false, MIX_ID),
    ...(l.source_monthly != null ? { source_monthly: l.source_monthly, source_monthly_basis: l.source_monthly_basis } : {}),
    id,
  };
}
