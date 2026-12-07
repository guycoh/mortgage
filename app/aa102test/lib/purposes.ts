// מטרת ההלוואה — the board's one vocabulary for what the money was for.
//
// The list is the trade's own (it is the list SmartNPV offers, in its order),
// so an advisor moving between tools meets the same words (plus one of the
// office's own, מחזור לשיפוץ, 2026-12-07). Every
// document says it differently — Mizrahi "רכישת דירה יד שניה", Hapoalim
// "הלוואה לדיור לרכישה", Leumi "לווה פרטי-מגורים", the credit report's five
// coarse values in 201-017 — and the parsers already boil that down to a
// PurposeKind (lib/bank-parser/purpose.ts). This module is the last step: that
// kind, plus the raw wording where the kind is not fine enough, onto one of
// the list. The raw wording is still kept on the row (source_purpose) — it is
// what the lender said and it rides on the cell's tooltip.

import type { PurposeKind } from "@/lib/bank-parser/purpose";

export type PurposeId =
  | "housing" // דיור — purchase, build: a mortgage for the home
  | "any" // כל מטרה — secured on the property, spent elsewhere
  | "renovation" // שיפוצים
  | "existing_lien" // שעבוד קיים לטובת נרכש — the old home funds the new one
  | "bridge" // גישור
  | "dowry" // נדוניה
  | "refi_housing" // מחזור לדיור
  | "refi_renovation" // מחזור לשיפוץ — not on SmartNPV's list; the optimizer keeps renovation money apart
  | "refi_any" // מחזור כל מטרה
  | "business" // עסקית
  | "unknown" // לא זוהה
  | "purchase_group"; // קבוצת רכישה

export const PURPOSES: { id: PurposeId; label: string }[] = [
  { id: "housing", label: "דיור" },
  { id: "any", label: "כל מטרה" },
  { id: "renovation", label: "שיפוצים" },
  { id: "existing_lien", label: "שעבוד קיים לטובת נרכש" },
  { id: "bridge", label: "גישור" },
  { id: "dowry", label: "נדוניה" },
  { id: "refi_housing", label: "מחזור לדיור" },
  { id: "refi_renovation", label: "מחזור לשיפוץ" },
  { id: "refi_any", label: "מחזור כל מטרה" },
  { id: "business", label: "עסקית" },
  { id: "unknown", label: "לא זוהה" },
  { id: "purchase_group", label: "קבוצת רכישה" },
];

export const PURPOSE_LABEL_OF: Record<PurposeId, string> = Object.fromEntries(
  PURPOSES.map((p) => [p.id, p.label])
) as Record<PurposeId, string>;

const IDS = new Set<string>(PURPOSES.map((p) => p.id));
/** A saved value, if it is one of ours; anything else (or nothing) is null. */
export const asPurposeId = (v: unknown): PurposeId | null =>
  typeof v === "string" && IDS.has(v) ? (v as PurposeId) : null;

/** Whitespace and the punctuation that varies between templates. */
const norm = (s: string) => s.replace(/[\s'"״׳`.,;:()\-–־]/g, "");

/**
 * The document's purpose, onto the board's list.
 *
 * The raw wording is read FIRST for the words only the raw text can carry —
 * the parsers' PurposeKind has no bucket for גישור, נדוניה, קבוצת רכישה or
 * שעבוד, and folds מחזור לדיור and מחזור כל מטרה into one `refinance`. Then
 * the kind decides. Ordered so a stronger word beats the weaker one it
 * contains: "מחזור כל מטרה" must not stop at כל מטרה.
 *
 * `group` matters for the loose ends: a consumer loan's רכב / צריכה / אחר has
 * no word in a mortgage vocabulary, and the honest reading of "not for the
 * home" is כל מטרה. Nothing is ever invented for an empty answer — that stays
 * לא זוהה, which is a value on the list precisely so it can be said.
 */
export function purposeFrom(
  kind: PurposeKind | undefined,
  raw: string | undefined,
  group: "mortgage" | "loan" = "mortgage"
): PurposeId {
  const hay = norm(raw ?? "");
  if (hay) {
    // Only the words the kind cannot carry. Everything else defers to the
    // kind, which already knows the documents' traps — the credit report's
    // "נדל"ן ושיפוצים" contains שיפוצים and is NOT a renovation.
    if (/קבוצתרכישה/.test(hay)) return "purchase_group";
    if (/נדוני/.test(hay)) return "dowry";
    if (/גישור/.test(hay)) return "bridge";
    // Bank Jerusalem ends every purpose with "בשעבוד דירת מגורים" — the
    // collateral, not the purpose ("מטרה אחרת בשעבוד דירת מגורים" is כל מטרה).
    // Only a lien named for something else counts.
    if (/שעבוד|שיעבוד/.test(hay.replace(/בשי?עבודדירתמגורים/g, ""))) return "existing_lien";
    // Mizrahi "מיחזור בבנק-לא לדיור" is a refinance of all-purpose money.
    if (/מיחזור|מחזור/.test(hay)) return /כלמטרה|לאלדיור/.test(hay) ? "refi_any" : /שיפוץ|שיפוצים/.test(hay) ? "refi_renovation" : "refi_housing";
  }
  switch (kind) {
    case "purchase":
    case "build":
    case "housing":
      return "housing";
    // הרחבה (an extension of the home already owned) files under שיפוצים, as
    // SmartNPV files it: the list has no extension of its own, and money spent
    // improving a home already owned is the renovation line, not a purchase.
    // Seen on Mizrahi letters ("מטרת הלוואה: הרחבה"), where SmartNPV shows
    // שיפוצים. Label only: both are housing to the pricing and the optimizer.
    case "extend":
    case "renovate":
      return "renovation";
    case "any":
      return "any";
    case "refinance":
      return "refi_housing";
    case "business":
      return "business";
    case "vehicle":
    case "consumer":
    case "other":
      // Not the home. On a loan that is exactly what כל מטרה means; on a
      // mortgage the parsers already turned these into `any` (see
      // creditReportPurpose), so this arm is the loan family's.
      return group === "loan" ? "any" : "unknown";
    default:
      return "unknown";
  }
}

/** The purpose a hand-added row starts with: a mortgage is for the home. */
export const defaultPurpose = (group: "mortgage" | "loan"): PurposeId =>
  group === "loan" ? "any" : "housing";

/**
 * The colour family a purpose is drawn in where purposes are told apart at a
 * glance (the per-purpose summary under a mix): housing in the mortgage's
 * violet, renovation in brick, all-purpose in slate, the rest neutral.
 */
export type PurposeFamily = "housing" | "renovation" | "any" | "other";
export function purposeFamily(id: string | null | undefined): PurposeFamily {
  switch (id) {
    case "housing":
    case "refi_housing":
    case "purchase_group":
    case "existing_lien":
      return "housing";
    case "renovation":
    case "refi_renovation":
      return "renovation";
    case "any":
    case "refi_any":
      return "any";
    default:
      return "other";
  }
}
/** A מחזור purpose: money a mix refinances, drawn solid; any other is drawn as a ring. */
export const isRefiPurpose = (id: string | null | undefined) => typeof id === "string" && id.startsWith("refi_");
