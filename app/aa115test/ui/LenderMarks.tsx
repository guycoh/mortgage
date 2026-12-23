"use client";

// Every lender's own mark on /aa111test (2026-12-23): round, 112px, taken from each lender's site and kept here, so
// nothing is fetched from outside. A lender that is not listed keeps BankIcon's drawn bank mark or its monogram.
// The other boards share BankIcon and are not touched: only a page wrapped in <LenderMarks> reads this set.

import type { StaticImageData } from "next/image";
import type { ReactNode } from "react";
import { Marks } from "@/app/aa115test/_102/components/bankIcons";
import albar from "./lenders/albar.png";
import altshuler from "./lenders/altshuler.png";
import amex from "./lenders/amex.png";
import ampa from "./lenders/ampa.png";
import analyst from "./lenders/analyst.png";
import ayalon from "./lenders/ayalon.png";
import blender from "./lenders/blender.png";
import btb from "./lenders/btb.png";
import btl from "./lenders/btl.png";
import clal from "./lenders/clal.png";
import colmobil from "./lenders/colmobil.png";
import credit360 from "./lenders/credit360.png";
import credito from "./lenders/credito.png";
import credsol from "./lenders/credsol.png";
import delek from "./lenders/delek.png";
import diners from "./lenders/diners.png";
import direct from "./lenders/direct.png";
import doi from "./lenders/doi.png";
import erech from "./lenders/erech.png";
import fibi from "./lenders/fibi.png";
import fnx from "./lenders/fnx.png";
import freesbe from "./lenders/freesbe.png";
import gsharim from "./lenders/gsharim.png";
import harel from "./lenders/harel.png";
import ibi from "./lenders/ibi.png";
import infinity from "./lenders/infinity.png";
import isracard from "./lenders/isracard.png";
import loanwise from "./lenders/loanwise.png";
import maxCard from "./lenders/max.png";
import meitav from "./lenders/meitav.png";
import menora from "./lenders/menora.png";
import michlol from "./lenders/michlol.png";
import migdal from "./lenders/migdal.png";
import mloan from "./lenders/mloan.png";
import mlrn from "./lenders/mlrn.png";
import nawi from "./lenders/nawi.png";
import nowon from "./lenders/nowon.png";
import opal from "./lenders/opal.png";
import pama from "./lenders/pama.png";
import peninsula from "./lenders/peninsula.png";
import psagot from "./lenders/psagot.png";
import shlomo from "./lenders/shlomo.png";
import tarya from "./lenders/tarya.png";
import tishrei from "./lenders/tishrei.png";
import wecheck from "./lenders/wecheck.png";

/** First match wins: a name that holds another's comes first (ביטוח לאומי before the bank, לאומי קארד before לאומי). */
const LENDERS: readonly (readonly [RegExp, StaticImageData])[] = [
  [/ביטוח\s*לאומי/i, btl],
  [/אוצר\s*החייל|פאג[\"״׳']?י|פועלי\s*אגודת\s*ישראל|בנק\s*מסד|(?<![א-ת])מסד(?![א-ת])/i, fibi],
  [/ישראכרט|isracard/i, isracard],
  [/לאומי\s*קארד|מקס\s*איט|(?<![א-ת])מקס(?![א-ת])|\bmax\b/i, maxCard],
  [/דיינרס|diners/i, diners],
  [/אמריקן\s*אקספרס|american\s*express|\bamex\b/i, amex],
  [/אופל\s*בלאנס|opal/i, opal],
  [/\bDOI\b/i, doi],
  [/\bBTB\b/i, btb],
  [/\bIBI\b|קוו?אלי?טי/i, ibi],
  [/tarya|triya|טריא/i, tarya],
  [/freesbe|פריזבי|פריסבי/i, freesbe],
  [/now\s*on|נאו\s*און/i, nowon],
  [/אלבר/i, albar],
  [/אמפא/i, ampa],
  [/הפניקס|phoenix|גמא\s*(?:ניהול|מימון|קפיטל)/i, fnx],
  [/הראל/i, harel],
  [/ווי\s*צ|we\s*check/i, wecheck],
  [/(?<![א-ת])כלל(?![א-ת])/i, clal],
  [/מיטב/i, meitav],
  [/מימון\s*ישיר/i, direct],
  [/מנורה|מבטחים/i, menora],
  [/איילון/i, ayalon],
  [/(?<![א-ת])מגדל(?![א-ת])/i, migdal],
  [/(?<![א-ת])פמה(?![א-ת])|\bpama\b/i, pama],
  [/פתרונות\s*אשראי/i, credsol],
  [/קרדיט\s*360|credit\s*360/i, credit360],
  [/קרדיטו|credito/i, credito],
  [/קרן\s*גשרים/i, gsharim],
  [/קרן\s*תשרי/i, tishrei],
  [/(?<![א-ת])מכלול/i, michlol],
  [/loans?\s*wise|לואן\s*וויי?ז/i, loanwise],
  [/m-?\s*loan/i, mloan],
  [/כלמוביל/i, colmobil],
  [/בלנדר|blender/i, blender],
  [/פנינסולה|peninsula/i, peninsula],
  [/(?<![א-ת])נאוי(?![א-ת])/i, nawi],
  [/מלרן/i, mlrn],
  [/ערך\s*פיננסים/i, erech],
  [/אלטשולר/i, altshuler],
  [/פסגות/i, psagot],
  [/אינפיניטי/i, infinity],
  [/אנליסט/i, analyst],
  [/שלמה\s*(?:סיקסט|רכב|ליסינג|החזקות|תחבורה)|סיקסט|\bsixt\b/i, shlomo],
  [/דלק\s*מוטורס/i, delek],
];

const markOf = (source: string | undefined, size: number): ReactNode => {
  const hit = source ? LENDERS.find(([test]) => test.test(source)) : undefined;
  // eslint-disable-next-line @next/next/no-img-element -- a 3 KB local file, at one size
  return hit ? <img src={hit[1].src} width={size} height={size} alt="" aria-hidden decoding="async" draggable={false} style={{ display: "block", flex: "none", borderRadius: "50%" }} /> : null;
};

export function LenderMarks({ children }: { children: ReactNode }) {
  return <Marks.Provider value={markOf}>{children}</Marks.Provider>;
}
