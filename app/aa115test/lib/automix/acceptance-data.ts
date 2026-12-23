// GENERATED (scratch split_accept.py). Do not edit by hand. Scores only: how many clients stand behind them, and every other
// count, stays on the office's own computer (owner, 2026-12-23: "keep the counts out of the repo on the internet, keep it
// local but still use the data for the engine"). See acceptance.ts.
//
// Per lender and mark: [score, what is known, the score from a lender that publishes it takes refused borrowers].
//   k  enough weight behind the score to call a lender unlikely     r  refusals enough to call it a policy
//   e  approvals enough to open a lender the book is silent on      t  few answers        n  no answer at all
export type SignCode = readonly [number, string, number?];
export const ACCEPTANCE_DATA = {
  asOf: "2026-12-22",
  /** Where a score turns from "takes" to "case by case" to "hardly", cut on clients the table was not built from. */
  levels: { likely: 0.55, case: 0.36 },
  /** How often a non-bank lender at each level said yes, out of sample. */
  chance: { likely: 0.78, case: 0.61, unlikely: 0.2 },
  /** The score of a mark a lender never answered on. `red`: a lender that publishes that it takes refused borrowers. */
  prior: { other: 0.4, red: 0.6 },
  lenders: {
    "מימון ישיר": { ret: [0.734, "kre"], arr: [0.677, "ke"], morta: [0.281, "ktn"], enf: [0.699, "kre"], enfc: [0.684, "kre"], ins: [0.482, "kre"], low: [0.683, "kre"] },
    "LOANS WISE": { ret: [0.695, "kre", 0.723], arr: [0.822, "ke", 0.861], morta: [0.55, "kre", 0.617], enf: [0.653, "ke", 0.733], enfc: [0.64, "kre", 0.693], ins: [0.4, "kr", 0.489], low: [0.649, "kre", 0.679] },
    "כלל": { ret: [0.712, "ke"], arr: [0.669, "ke"], morta: [0.276, "ktn"], enf: [0.356, "k"], enfc: [0.642, "ke"], ins: [0.6, "kt"], low: [0.552, "kre"] },
    "מזרחי טפחות": { ret: [0.649, "kre"], arr: [0.591, "ke"], morta: [0.48, "k"], enf: [0.471, "ke"], enfc: [0.424, "kre"], ins: [0.225, "kr"], low: [0.475, "kre"] },
    "בנק ירושלים": { ret: [0.79, "ke"], arr: [0.257, "k"], morta: [0.281, "ktn"], enf: [0.213, "kt"], enfc: [0.719, "ke"], ins: [0.281, "ktn"], low: [0.437, "ke"] },
    "בנק לאומי": { ret: [0.375, "kre"], arr: [0.326, "k"], morta: [0.348, "tn"], enf: [0.421, "kre"], enfc: [0.537, "kre"], ins: [0.267, "kr"], low: [0.408, "kre"] },
    "אלבר": { ret: [0.595, "kre"], arr: [0.639, "kre"], morta: [0.575, "ke"], enf: [0.589, "ke"], enfc: [0.383, "kre"], ins: [0.317, "kr"], low: [0.473, "kre"] },
    "freesbe": { ret: [0.509, "kre"], arr: [0.529, "kt"], morta: [0.314, "t"], enf: [0.433, "kt"], enfc: [0.509, "kre"], ins: [0.46, "kre"], low: [0.573, "kre"] },
    "בנק הפועלים": { ret: [0.469, "ke"], arr: [0.379, "ke"], morta: [0.381, "tn"], enf: [0.345, "kt"], enfc: [0.373, "kt"], ins: [0.32, "t"], low: [0.244, "kt"] },
    "פתרונות אשראי": { ret: [0.657, "ke"], arr: [0.657, "ke"], morta: [0.52, "t"], enf: [0.76, "ke"], enfc: [0.356, "tn"], ins: [0.6, "kt"], low: [0.782, "ke"] },
    "IBI קוואלטי": { ret: [0.657, "ke", 0.771], arr: [0.782, "ke", 0.855], morta: [0.733, "ke", 0.822], enf: [0.6, "kt", 0.733], enfc: [0.52, "t", 0.68], ins: [0.381, "tn", 0.571], low: [0.575, "ke", 0.675] },
    "ווי צ'ק": { ret: [0.333, "tn"], arr: [0.356, "tn"], morta: [0.39, "tn"], enf: [0.372, "tn"], enfc: [0.32, "t"], ins: [0.39, "tn"], low: [0.32, "t"] },
    "איילון": { ret: [0.32, "t"], arr: [0.32, "t"], morta: [0.381, "tn"], enf: [0.372, "tn"], enfc: [0.267, "kt"], ins: [0.39, "tn"], low: [0.267, "kt"] },
    "קרגו": { ret: [0.657, "ke"], arr: [0.733, "ke"], morta: [0.7, "ke"], enf: [0.6, "kt"], enfc: [0.372, "tn"], ins: [0.52, "t"], low: [0.6, "kt"] },
    "כלל/long": { ret: [0.348, "tn"], arr: [0.364, "tn"], morta: [0.39, "tn"], enf: [0.381, "tn"], enfc: [0.52, "t"], ins: [0.52, "t"], low: [0.52, "t"] },
    "קרדיטו": { ret: [0.32, "t"], arr: [0.281, "kt"], morta: [0.39, "tn"], enf: [0.372, "tn"], enfc: [0.32, "t"], ins: [0.333, "tn"], low: [0.281, "kt"] },
    "אמפא": { ret: [0.52, "t"], arr: [0.381, "tn"], morta: [0.39, "tn"], enf: [0.39, "tn"], enfc: [0.267, "kt"], ins: [0.32, "t"], low: [0.433, "kt"] },
    "בנק דיסקונט": { ret: [0.507, "ke"], arr: [0.38, "t"], enf: [0.348, "tn"], enfc: [0.291, "kt"], ins: [0.32, "t"], low: [0.347, "kr"] },
    "טופ מימון": { ret: [0.46, "kre"], arr: [0.514, "k"], morta: [0.514, "k"], enf: [0.511, "ke"], enfc: [0.32, "t"], ins: [0.32, "t"], low: [0.467, "kre"] },
    "פמה": { ret: [0.32, "t"], arr: [0.32, "t"], morta: [0.39, "tn"], enf: [0.39, "tn"], enfc: [0.39, "tn"], ins: [0.4, "tn"], low: [0.381, "tn"] },
    "מנורה מבטחים": { ret: [0.547, "t"], arr: [0.433, "kt"], morta: [0.32, "t"], enf: [0.478, "t"], enfc: [0.619, "ke"], ins: [0.32, "t"], low: [0.57, "ke"] },
    "סיקסט": { ret: [0.32, "t"], arr: [0.39, "tn"], morta: [0.4, "tn"], enf: [0.4, "tn"], enfc: [0.433, "kt"], ins: [0.4, "tn"], low: [0.433, "kt"] },
    "Tarya": { ret: [0.478, "t"], arr: [0.442, "t"], enf: [0.478, "t"], enfc: [0.442, "t"], ins: [0.39, "tn"], low: [0.51, "e"] },
    "now on": { arr: [0.32, "t"], enf: [0.32, "t"], ins: [0.32, "t"], low: [0.32, "t"] },
    "הבנק הבינלאומי": { ret: [0.34, "t"], arr: [0.364, "tn"], enf: [0.381, "tn"], enfc: [0.372, "tn"], ins: [0.39, "tn"], low: [0.348, "tn"] },
    "הפניקס": { ret: [0.554, "k"], arr: [0.619, "ke"], morta: [0.4, "tn"], enf: [0.356, "t"], enfc: [0.52, "t"], ins: [0.39, "tn"], low: [0.6, "kt"] },
    "הראל": { ret: [0.39, "tn"], arr: [0.39, "tn"], morta: [0.4, "tn"], enf: [0.4, "tn"], enfc: [0.32, "t"], ins: [0.4, "tn"], low: [0.32, "t"] },
    "בנק מרכנתיל": { ret: [0.396, "t"], arr: [0.396, "t"], enf: [0.473, "kt"], enfc: [0.364, "tn"], ins: [0.39, "tn"], low: [0.34, "tn"] },
    "BTB": { ret: [0.358, "t"], arr: [0.442, "t"], morta: [0.4, "tn"], enf: [0.39, "tn"], enfc: [0.46, "k"], ins: [0.32, "t"], low: [0.547, "t"] },
    "קרדיט 360": { ret: [0.381, "tn"], arr: [0.39, "tn"], enf: [0.39, "tn"], enfc: [0.39, "tn"], ins: [0.4, "tn"], low: [0.381, "tn"] },
    "MIF": { ret: [0.2, "kr"], arr: [0.32, "t"], morta: [0.32, "t"], enf: [0.267, "kt"], enfc: [0.32, "t"], ins: [0.32, "t"], low: [0.2, "kr"] },
    "אלבר*": { ret: [0.442, "t"], arr: [0.39, "tn"], enf: [0.442, "t"], enfc: [0.39, "tn"], ins: [0.4, "tn"], low: [0.381, "tn"] },
    "מכלול": { ret: [0.32, "t"], arr: [0.32, "t"], morta: [0.32, "t"], low: [0.32, "t"] },
    "קרן גשרים": { low: [0.32, "t"] },
  } as Record<string, Partial<Record<string, SignCode>>>,
};
