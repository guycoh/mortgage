// /aa111test (owner, 2026-12-12): "חוץ בנקאי is כל מטרה not דיור", for every non-bank lender. Money a non-bank
// lender holds against a home is כל מטרה to a bank that refinances it (הוראה 329 classifies the bank's own loan by
// what it pays for, and repaying a non-bank loan is not a home purchase): any-purpose prices, any-purpose limits.
//
// The shared registry (app/aa102test/lib/lenders) does not know most of them and calls an unknown name a bank
// ("קרדיט 360 משכנתאות בע"מ" read as a bank on a real report). These are the lenders of the book and of the office's
// גופי מימון table, as reports and letters spell them; the registry's own non-bank entries count too. Kept here, not
// in the shared registry, so the live boards' answers do not move without their own regression comparison.
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { PurposeId } from "@/app/aa115test/_102/lib/purposes";

const W = "(?<![א-ת])";
const E = "(?![א-ת])";
const NONBANK_NAMES: RegExp[] = [
  /קרדיט\s*360|credit\s*360/i,
  new RegExp(`${W}קרדיטו${E}|credito`, "i"),
  new RegExp(`${W}פמה${E}|\\bpama\\b`, "i"),
  // ("לואן וויז (ישראל)" on the reports: read as a bank until 2026-12-24, and its clients were offered to stay at "the bank".)
  /לוא(?:ן|נס)\s*ו?ויי?ז|loans?\s*wise/i,
  /נאו\s*און|\bnow\s*on\b/i,
  /בי\.?\s*טי\.?\s*בי|\bbtb\b/i,
  /ו?וי\s*צ['׳"]?ק|we\s*check/i,
  /פרי[סז]בי|freesbe/i,
  new RegExp(`${W}אמפא${E}`),
  /סיקסט|\bsixt\b/i,
  /אופל\s*בלאנס|opal\s*balance/i,
  new RegExp(`${W}אלבר${E}|\\balbar\\b`, "i"),
  new RegExp(`${W}איילון${E}`),
  new RegExp(`${W}גשרים${E}`),
  /טופ\s*מימון/,
  /מיטב\s*דש/,
  /מכלול\s*משכנתאות/,
  /פתרונות\s*אשראי/,
  /קוואלטי|\bibi\b|אי\.?\s*בי\.?\s*אי/i,
  new RegExp(`${W}קרגו${E}`),
  /טריא|tarya/i,
];

/** Is this lender (a report's or a letter's name) a non-bank lender? */
export function isNonbankLender(source?: string | null): boolean {
  const s = (source ?? "").trim();
  if (!s) return false;
  return lenderOf(s).kind === "nonbank" || NONBANK_NAMES.some((re) => re.test(s));
}

/** Purposes a non-bank home loan keeps as they are: what they say is not housing money to begin with. */
const KEEP: PurposeId[] = ["any", "refi_any", "bridge", "existing_lien", "purchase_group", "dowry", "business"];

/** A home loan held by a non-bank lender is כל מטרה; everything else as it came. */
export function nonbankAsAnyPurpose(l: ImportedLoan): ImportedLoan {
  if (l.group !== "mortgage" || !isNonbankLender(l.source_bank)) return l;
  if (l.purpose && KEEP.includes(l.purpose)) return l;
  return { ...l, purpose: "any" };
}
