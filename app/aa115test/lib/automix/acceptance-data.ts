// GENERATED (~/.lender-data/evidence5/write5.py). Do not edit by hand. Scores only: how many clients stand behind them, and
// every other count, stays on the office's own computer (owner, 2026-12-23: "keep the counts out of the repo on the
// internet, keep it local but still use the data for the engine"). See acceptance.ts.
//
// Per lender and mark: [score, what is known]. A lender that publishes that it takes refused borrowers starts higher (prior.red).
//   k  enough weight behind the score to call a lender unlikely     r  refusals enough to call it a policy
//   e  approvals enough to open a lender the book is silent on      t  few answers        n  no answer at all
export type SignCode = readonly [number, string];
export const ACCEPTANCE_DATA = {
  asOf: "2026-12-23",
  /** Where a score turns from "takes" to "case by case" to "hardly", cut on clients the table was not built from. */
  levels: { likely: 0.55, case: 0.36 },
  /** How often a non-bank lender at each level said yes, out of sample. */
  chance: { likely: 0.78, case: 0.61, unlikely: 0.2 },
  /** The score of a mark a lender never answered on. `red`: a lender that publishes that it takes refused borrowers. */
  prior: { other: 0.4, red: 0.6 },
  /** The same at a bank, where banks as a group took such clients less often than that. */
  bank: { arr: [0.386, "tn"], arrm: [0.322, "tn"], morta: [0.232, "k"], enf: [0.29, "tn"], ins: [0.156, "k"], low: [0.361, "tn"], res: [0.311, "tn"], resx: [0.336, "tn"] } as Partial<Record<string, SignCode>>,
  lenders: {
    "מזרחי טפחות": { ret: [0.366, "kre"], arr: [0.424, "ke"], arrm: [0.236, "t"], morta: [0.175, "k"], enf: [0.294, "k"], enfc: [0.414, "kre"], ins: [0.106, "kr"], low: [0.331, "tn"], res: [0.276, "k"], resx: [0.31, "t"] },
    "מימון ישיר": { ret: [0.722, "kre"], arr: [0.688, "ke"], arrm: [0.746, "ke"], morta: [0.289, "ktn"], enf: [0.676, "kre"], enfc: [0.622, "kre"], ins: [0.467, "kre"], low: [0.6, "kt"], res: [0.491, "t"], resx: [0.506, "ke"] },
    "כלל": { ret: [0.686, "ke"], arr: [0.692, "ke"], arrm: [0.204, "ktn"], morta: [0.284, "ktn"], enf: [0.386, "k"], enfc: [0.611, "ke"], ins: [0.6, "kt"], low: [0.353, "tn"], res: [0.334, "tn"], resx: [0.514, "t"] },
    "בנק ירושלים": { ret: [0.73, "ke"], arr: [0.326, "k"], arrm: [0.335, "kt"], morta: [0.175, "k"], enf: [0.19, "kt"], enfc: [0.638, "ke"], ins: [0.123, "k"], low: [0.327, "tn"], res: [0.27, "tn"], resx: [0.264, "t"] },
    "בנק לאומי": { ret: [0.253, "kr"], arr: [0.441, "ke"], arrm: [0.25, "tn"], morta: [0.217, "k"], enf: [0.317, "kre"], enfc: [0.509, "ke"], ins: [0.111, "kr"], low: [0.406, "t"], res: [0.357, "t"], resx: [0.423, "t"] },
    "LOANS WISE": { ret: [0.703, "kre"], arr: [0.843, "ke"], arrm: [0.69, "ke"], morta: [0.489, "kr"], enf: [0.733, "ke"], enfc: [0.646, "kre"], ins: [0.489, "kr"], low: [0.629, "k"], res: [0.567, "kt"], resx: [0.486, "k"] },
    "בנק הפועלים": { ret: [0.339, "k"], arr: [0.344, "tn"], arrm: [0.295, "tn"], enf: [0.318, "t"], enfc: [0.45, "t"], ins: [0.136, "k"], low: [0.351, "tn"], res: [0.298, "tn"], resx: [0.318, "tn"] },
    "freesbe": { ret: [0.509, "kre"], arr: [0.657, "ke"], arrm: [0.514, "k"], morta: [0.317, "t"], enf: [0.433, "kt"], enfc: [0.509, "kre"], ins: [0.4, "kr"], low: [0.32, "t"], res: [0.32, "t"], resx: [0.32, "t"] },
    "אלבר": { ret: [0.58, "kre"], arr: [0.657, "ke"], arrm: [0.533, "kre"], morta: [0.575, "ke"], enf: [0.534, "ke"], enfc: [0.383, "kre"], ins: [0.321, "kr"], low: [0.32, "t"], res: [0.364, "tn"], resx: [0.506, "ke"] },
    "בנק דיסקונט": { ret: [0.423, ""], arr: [0.365, "tn"], arrm: [0.41, "t"], enf: [0.274, "tn"], enfc: [0.302, "t"], ins: [0.125, "k"], low: [0.357, "tn"], res: [0.289, "t"], resx: [0.329, "tn"] },
    "קרדיטו": { ret: [0.32, "t"], arr: [0.302, "t"], arrm: [0.413, "t"], enf: [0.376, "tn"], enfc: [0.32, "t"], ins: [0.364, "tn"], low: [0.395, "tn"], res: [0.393, "tn"], resx: [0.391, "tn"] },
    "IBI קוואלטי": { ret: [0.771, "ke"], arr: [0.8, "ke"], arrm: [0.8, "ke"], morta: [0.771, "ke"], enf: [0.733, "kt"], enfc: [0.733, "kt"], ins: [0.571, "tn"], low: [0.589, "tn"], res: [0.68, "t"], resx: [0.578, "tn"] },
    "פתרונות אשראי": { ret: [0.657, "ke"], arr: [0.657, "ke"], arrm: [0.52, "t"], morta: [0.52, "t"], enf: [0.733, "ke"], enfc: [0.353, "tn"], ins: [0.52, "t"], low: [0.52, "t"], res: [0.52, "t"], resx: [0.387, "tn"] },
    "הבנק הבינלאומי": { ret: [0.372, "t"], arr: [0.371, "tn"], arrm: [0.313, "tn"], enf: [0.283, "tn"], enfc: [0.386, "tn"], ins: [0.154, "k"], low: [0.359, "tn"], res: [0.309, "tn"], resx: [0.333, "tn"] },
    "בנק מרכנתיל": { ret: [0.424, "t"], arr: [0.42, "t"], arrm: [0.362, "t"], enf: [0.278, "tn"], enfc: [0.433, "t"], ins: [0.154, "k"], low: [0.36, "tn"], res: [0.309, "tn"], resx: [0.329, "tn"] },
    "מנורה מבטחים": { ret: [0.52, "t"], arr: [0.52, "t"], arrm: [0.32, "t"], morta: [0.32, "t"], enf: [0.442, "t"], enfc: [0.6, "kt"], ins: [0.32, "t"], low: [0.397, "tn"], res: [0.395, "tn"], resx: [0.442, "t"] },
    "קרגו": { ret: [0.657, "ke"], arr: [0.52, "t"], arrm: [0.733, "ke"], morta: [0.733, "ke"], enf: [0.6, "kt"], enfc: [0.52, "t"], ins: [0.52, "t"], low: [0.52, "t"], res: [0.392, "tn"], resx: [0.39, "tn"] },
    "BTB": { ret: [0.358, "t"], arr: [0.442, "t"], arrm: [0.388, "tn"], enf: [0.39, "tn"], enfc: [0.46, "k"], ins: [0.32, "t"], low: [0.398, "tn"], res: [0.397, "tn"], resx: [0.396, "tn"] },
    "איילון": { ret: [0.32, "t"], arr: [0.32, "t"], arrm: [0.368, "tn"], morta: [0.383, "tn"], enf: [0.378, "tn"], enfc: [0.267, "kt"], ins: [0.388, "tn"], low: [0.395, "tn"], res: [0.393, "tn"], resx: [0.391, "tn"] },
    "ווי צ'ק": { ret: [0.344, "tn"], arr: [0.365, "tn"], arrm: [0.373, "tn"], morta: [0.386, "tn"], enf: [0.378, "tn"], enfc: [0.32, "t"], ins: [0.388, "tn"], low: [0.395, "tn"], res: [0.393, "tn"], resx: [0.391, "tn"] },
    "אלבר*": { ret: [0.442, "t"], arr: [0.442, "t"], enf: [0.442, "t"], enfc: [0.391, "tn"], ins: [0.397, "tn"], low: [0.399, "tn"], res: [0.398, "tn"], resx: [0.398, "tn"] },
    "הפניקס": { ret: [0.554, "k"], arr: [0.6, "kt"], arrm: [0.52, "t"], enf: [0.356, "t"], enfc: [0.52, "t"], ins: [0.394, "tn"], low: [0.398, "tn"], res: [0.397, "tn"], resx: [0.396, "tn"] },
    "כלל/long": { ret: [0.344, "tn"], arr: [0.365, "tn"], arrm: [0.373, "tn"], morta: [0.386, "tn"], enf: [0.381, "tn"], enfc: [0.52, "t"], ins: [0.52, "t"], low: [0.396, "tn"], res: [0.394, "tn"], resx: [0.393, "tn"] },
    "Tarya": { ret: [0.478, "t"], arr: [0.51, "e"], arrm: [0.442, "t"], enf: [0.442, "t"], enfc: [0.442, "t"], low: [0.442, "t"], resx: [0.442, "t"] },
    "טופ מימון": { ret: [0.46, "kre"], arr: [0.433, "kt"], arrm: [0.575, "ke"], morta: [0.6, "kt"], enf: [0.511, "ke"], enfc: [0.433, "kt"], ins: [0.32, "t"], low: [0.52, "t"], res: [0.514, "k"] },
    "אמפא": { ret: [0.52, "t"], arrm: [0.32, "t"], enfc: [0.267, "kt"], ins: [0.32, "t"], low: [0.52, "t"], resx: [0.52, "t"] },
    "פמה": { ret: [0.32, "t"], arr: [0.32, "t"] },
    "הראל": { enfc: [0.32, "t"] },
    "סיקסט": { ret: [0.32, "t"], enfc: [0.433, "kt"], resx: [0.52, "t"] },
    "MIF": { ret: [0.2, "kr"], arr: [0.32, "t"], arrm: [0.32, "t"], enf: [0.267, "kt"], enfc: [0.32, "t"], ins: [0.32, "t"], res: [0.32, "t"] },
    "now on": { arr: [0.32, "t"], enf: [0.32, "t"], ins: [0.32, "t"] },
    "מכלול": { ret: [0.32, "t"], arr: [0.32, "t"], arrm: [0.32, "t"], morta: [0.32, "t"], low: [0.32, "t"] },
  } as Record<string, Partial<Record<string, SignCode>>>,
};
