// Is this PDF a credit report (דוח ריכוז נתונים, under חוק נתוני אשראי)?
//
// Used when several PDFs arrive at once and each has to be routed to its
// reader before anything is parsed. The report's own title ("דוח ריכוז
// נתונים", page 1) is the test — not "חוק נתוני אשראי", which FIBI's letter
// quotes in its small print. What the parser happens to find is NOT: a bank letter prints the
// borrower's ID, and FIBI's loan table reads as "transactions", so a piece of
// a letter would be mistaken for a report. A file this says no to still gets
// the credit reader as a last resort if no letter claims it.

import type { RawPage } from "./types";

export function isCreditReport(pages: RawPage[]): boolean {
  const text = pages
    .slice(0, 3)
    .map((p) => p.items.map((i) => i.str).join(" "))
    .join(" ")
    .replace(/\s+/g, " ");
  return /ריכוז\s*נתונים/.test(text);
}
