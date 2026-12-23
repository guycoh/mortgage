// תנאים והגבלות — the paragraph every mix PDF carries.
//
// The owner's own text (the one SmartNPV prints: a simulation, the bank decides,
// today's market, the future is a scenario), kept to one paragraph by his ask
// (2026-12-20), with what it left open added at the end: the document may hold
// mistakes, and the firm does not answer for its accuracy or for relying on it.
//
// "ככל שהדין מתיר" is deliberate: a waiver that claims more than the law allows
// is the kind a court sets aside whole.

/** Who the waiver protects. */
export const FIRM = "חכם משכנתאות";

export const TERMS_TITLE = "תנאים והגבלות";

export const TERMS =
  "הנתונים המוצגים במסמך זה הם הדמיה בלבד, ואין בהם כדי להיות הצעה רשמית או מחייבת. " +
  "תנאי המשכנתא הסופיים, כמו עצם האישור למשכנתא, נקבעים על ידי הבנק למשכנתאות בלבד, ביום הביצוע. " +
  "הריביות המשוערכות הן על פי המקובל כיום בשוק, בהתאם לנתוני העסקה ולנתונים האישיים שקיבלנו מכם, והן עתידות להשתנות. " +
  "ההחזר העתידי, העלות הכוללת של המשכנתא וכו׳ הם נגזרת של תרחישים כלכליים המונחים בבסיס החישוב, ועשויים להשתנות על פני הזמן. " +
  `ייתכנו במסמך טעויות ואי-דיוקים, ויש לבדוק כל נתון מול מסמכי הבנק. ככל שהדין מתיר, ${FIRM} אינה אחראית לדיוק הנתונים ולשלמותם, ולא לכל נזק שייגרם מהסתמכות עליהם.`;

/** On the foot of a document of several pages, so no page travels without it. */
export const FOOT = "הדמיה בלבד, אינה הצעה מחייבת";
