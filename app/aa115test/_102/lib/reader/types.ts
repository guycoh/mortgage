// The shared report, and the one thing more this page reads in it.

import type { CreditReport as Shared } from "@/lib/credit-parser/types";

export type * from "@/lib/credit-parser/types";

export interface CreditReport extends Shared {
  /** The client is on the enforcement authority's register of debtors of limited means (חייב מוגבל באמצעים), as of `on`. */
  limitedMeans?: { on: string };
}
