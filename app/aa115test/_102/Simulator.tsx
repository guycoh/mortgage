"use client";

// The mix simulator's working surface, for one lead.
//
// Same actions as the CRM simulator — add / rename / duplicate / delete a mix,
// compare two, open a schedule, edit every row — rebuilt on one design system,
// plus the credit-report intake that fills a mix in a single drop.
//
// The lead arrives as a prop from the route, never from storage: /aa102test/3
// IS the state. With no lead the same surface opens on a blank board — you can
// drag a report in and work — but there is nowhere to save it until a lead is
// picked, and nothing is restored from a previous visit.

import { owedSum, pairEnd, type MixMarks } from "@/app/aa115test/_102/lib/balloon-mix";
import { onTheHome } from "@/app/aa115test/_102/lib/refi";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import {
  CheckCircle,
  CircleNotch,
  Copy,
  DotsThree,
  FloppyDisk,
  ListChecks,
  PencilSimple,
  Plus,
  Trash,
  UserCircle,
  WarningCircle,
  X,
  FilePdf,
  Stethoscope,
  UserFocus,
  ChartBar,
  Target,
} from "@phosphor-icons/react";
import type { LoanPath } from "@/app/data/hooks/useLoanPaths";
import { paths as STATIC_PATHS } from "@/app/data/paths";
import { priceLoan, todayPayment, type Econ } from "./lib/price";
import { settleBuiltIns, wantsLetterCurve } from "./lib/builtin";
import type { Forecast } from "./lib/forecast";
import ForecastDialog, { SAVED_FORECASTS_ENABLED, type ForecastState } from "./components/ForecastDialog";
import type { Asked } from "@/app/aa115test/ui/Question";
import type { Kin } from "@/app/aa115test/ui/plot";
import ShareOfferDialog from "./components/ShareOfferDialog";
import Bay from "./components/Bay";
import Btn from "./components/Btn";
import AnalysisModal from "./components/AnalysisModal";
import ClientSummaryModal from "./components/ClientSummaryModal";
import ReportViewerModal from "./components/ReportViewerModal";
import { analyseReports } from "./lib/analysis";
import StatementAnalysisModal from "./components/StatementAnalysisModal";
import StatementSummaryModal from "./components/StatementSummaryModal";
import { analyseStatement } from "@/lib/bank-parser/analysis";
import { joinLetters } from "@/lib/bank-parser";
import { useRouter } from "next/navigation";
import LeadPicker, { type Lead } from "./components/LeadPicker";
import { LEAD_SAVING_ENABLED } from "@/app/simulator/lib/leadSaving";
import { useDeskSession } from "@/app/aa115test/_105/lib/deskSession";
import Ledger from "./components/Ledger";
import ToolSwitch from "./components/ToolSwitch";
import { TOOLS, parseTool, type Tool } from "./lib/tools";
import { useNoFieldDrag } from "./lib/no-field-drag";
import { warmProfile } from "./lib/profile-cache";
import Logo, { Signed } from "./components/Logo";
import Charts from "./components/Charts";
import Compare from "./components/Compare";
import ScheduleModal from "./components/ScheduleModal";
import Select from "./components/Select";
import ExcelMark from "../ui/ExcelMark";
import {
  FAMILY,
  PATH_LABEL,
  TRACK_HEX,
  boardMonthly,
  docKey,
  foldMasterRow,
  masterTotals,
  mergeReportLoans,
  owedOnly,
  perShekel,
  sameBorrowers,
  shareBorrower,
  type ImportedLoan,
  toLoanRow,
  type ImportSummary,
} from "./lib/credit";
import { nonbankAsAnyPurpose } from "@/app/aa115test/lib/nonbank";
import Plate from "@/app/aa115test/ui/Plate";
import { cardItems, type CardItem } from "./lib/cards";
import CardsPanel from "./components/CardsPanel";
import DuplicateMasterModal from "./components/DuplicateMasterModal";
// The board without the credis page (?ui=classic) keeps the window and the list its own stylesheet draws.
import CardsPanelClassic from "./components/classic/CardsPanel";
import DuplicateMasterClassic from "./components/classic/DuplicateMasterModal";
import Ask from "./components/Ask";
import ResetAsk from "./components/ResetAsk";
import { asPurposeId } from "./lib/purposes";
import { exportMixToExcel } from "./lib/excel";
import { track } from "./lib/track.client";
import { collapse, collapseOut, rise, still, viewIn, type Enter } from "./lib/transitions";
// ONE TYPEFACE. Inter carries the Latin, the figures and the tabular numerals;
// Assistant carries the Hebrew, which Inter has no glyphs for. Their x-heights
// and stroke weights are close enough that "משכנתא 1,240,000" reads as a single
// voice rather than as two fonts meeting mid-line. Nothing else is loaded —
// Rubik and Archivo were a third and a fourth voice on the same page.
import "@fontsource-variable/inter";
import "@fontsource/assistant/hebrew-400.css";
import "@fontsource/assistant/hebrew-500.css";
import "@fontsource/assistant/hebrew-600.css";
import "@fontsource/assistant/hebrew-700.css";
import "./theme.css";
// The board's own cursors (v105 boards only — the stylesheet scopes itself).
import "./components/cursor.css";

/**
 * THE OTHER TOOLS, code-split.
 *
 * Each is a whole second instrument — משכנתא הפוכה carries its own console, a
 * comparison table, an ECharts canvas and a 361-row schedule — and most
 * sessions never open either. They load on the pointer entering their switch
 * button, which is ~200ms before the click lands, so by the time the fill has
 * travelled the chunk is already in.
 */
const toolSkeleton = () => (
  // Sized like the instrument it stands in for, not like a placeholder: a
  // skeleton a third of the view's height means the page grows by the
  // difference the moment the chunk lands, and everything below lurches. The
  // stand-in holds the space so the content's arrival changes pixels, not
  // geometry.
  <div className="lgr-card lgr-tool-skel overflow-hidden">
    <div className="lgr-head">
      <div className="lgr-skel h-4 w-40" />
    </div>
    <div className="flex flex-col gap-2 p-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="lgr-skel h-10 w-full" style={{ opacity: 1 - i * 0.2 }} />
      ))}
    </div>
  </div>
);

const ReverseTool = dynamic(() => import("./reverse/ReverseMortgage"), { loading: toolSkeleton });
const AbilityTool = dynamic(() => import("./ability/AbilityCalculator"), { loading: toolSkeleton });

// /aa105test's full-screen client brief and deep-dives. Loaded only on that
// route (variant "v105"), so /aa102test ships none of it.
const ClientBrief = dynamic(() => import("@/app/aa115test/_105/components/ClientBrief"), { ssr: false });
const CreditDeepDive = dynamic(() => import("@/app/aa115test/_105/components/CreditModal"), { ssr: false });
const MortgageDeepDive = dynamic(() => import("@/app/aa115test/_105/components/MortgageModal"), { ssr: false });
// מפת עלויות — every mortgage and loan on the credit report and what it will still cost.
const CostMap = dynamic(() => import("@/app/aa115test/_105/components/CostMap"), { ssr: false });
// ייצוא ל-PDF and, on a board a sales desk opened, שליחה לתיקיית הלקוח (`mixPdf`, /aa105dev).
const MixPdf = dynamic(() => import("@/app/aa115test/_105/components/MixPdf"), { ssr: false });
// הליד שהלוח נפתח ממנו — its name, phone and link to the desk, on the title row (same switch).
const LeadPlate = dynamic(() => import("@/app/aa115test/_105/components/LeadPlate"), { ssr: false });
// תמהיל אופטימלי — the goal-driven mix builder, code-split and offered only where
// the route asks for it (`autoMix`), so the other boards never load the solver.
const AutoMix = dynamic(() => import("@/app/aa115test/_105/components/AutoMix"), { ssr: false });
// /aa107test keeps the builder as it was before the איחוד rebuild (2026-12-10), a
// frozen sheet + engine copy for comparison; /aa110test runs the live one above.
const AutoMixV107 = dynamic(() => import("@/app/aa107test/components/AutoMix"), { ssr: false });
// /aa111test has its own copy of the sheet: גבולות תמהיל and its own visual hierarchy (2026-12-12).
const loadV111 = () => import("@/app/aa115test/components/AutoMix");
const AutoMixV111 = dynamic(loadV111, { ssr: false });
/** /aa115test's own screen (CREDIS). The one before it still serves ?ui=classic. */
const loadOptimal = () => import("@/app/aa115test/components/Optimal");
const Optimal = dynamic(loadOptimal, { ssr: false });

/**
 * תמהיל אופטימלי stands in front of the board, so whether it is open is kept
 * here and not on the board: opening it draws the sheet, not every row behind it.
 */
function OptimizerDoor({
  knob,
  reports,
  keep,
  children,
}: {
  knob: React.MutableRefObject<{ open: () => void; close: () => void } | null>;
  reports: ImportSummary[];
  /** CREDIS: whose screen it is. Once opened it stays, put away, for as long as the client is the same, and opens again as it was left. */
  keep?: string;
  children: (close: () => void, analysis: ReturnType<typeof analyseReports> | null, open: boolean) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [kept, setKept] = useState<string | null>(null);
  if (open && keep !== undefined && kept !== keep) setKept(keep);
  const there = open || (keep !== undefined && kept === keep);
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    knob.current = { open: () => setOpen(true), close };
    return () => {
      knob.current = null;
    };
  }, [knob, close]);
  const analysis = useMemo(() => {
    const read = there ? reports.filter((r) => r.report) : [];
    return read.length ? analyseReports(read.map((r) => r.report!), read.map((r) => r.fileName)) : null;
  }, [there, reports]);
  return there ? children(close, analysis, open) : null;
}
// /aa111test's own page around the same table, state and dialogs (`design`, 2026-12-22).
const CredisBoard = dynamic(() => import("@/app/aa115test/ui/Board"));
const CredisYears = dynamic(() => import("@/app/aa115test/ui/Years"), { ssr: false });
const loadCompare = () => import("@/app/aa115test/ui/Compare");
const CredisCompare = dynamic(loadCompare, { ssr: false, loading: () => <div style={{ height: 420 }} /> });
/** CREDIS draws its windows out as well as in; the other boards take them away at once. */
const Leaving = ({ on, children }: { on: boolean; children: React.ReactNode }) => (on ? <AnimatePresence>{children}</AnimatePresence> : <>{children}</>);

type Mix = {
  id: string;
  mix_name: string;
  loans: ImportedLoan[];
  is_base?: boolean;
  /** גובה התמהיל — the total the אחוז column allocates against. Proposals only. */
  target_amount?: number | null;
} & MixMarks;


/** The five canonical tracks, shaped like the hook's rows. */
const PATHS: LoanPath[] = STATIC_PATHS.map((p) => ({
  id: p.id,
  name: p.name,
  is_indexed: p.indexed,
  created_at: "",
}));

const newLoan = (mixId: string): ImportedLoan => ({
  id: crypto.randomUUID(),
  mix_id: mixId,
  path_id: 1,
  grace_type_id: 1,
  grace_months: 0,
  amortization_schedule_id: 1,
  amount: 0,
  rate: 0,
  months: 0,
  group: "mortgage",
  purpose: "housing",
});

const makeMix = (name: string, isBase = false, rows = 3): Mix => {
  const id = crypto.randomUUID();
  return { id, mix_name: name, is_base: isBase, loans: Array.from({ length: rows }, () => newLoan(id)) };
};

const snapshot = (mixes: Mix[]) => JSON.stringify(mixes);

/** The rail, in the order it reads: what it costs a month, then the context. */
const RAIL = [
  { key: "monthly" as const, label: "החזר חודשי", hero: true },
  { key: "amount" as const, label: "סכום התמהיל" },
  { key: "interest" as const, label: 'סה"כ ריבית' },
];


/** Count-ups get their own timing: long enough to read as counting, short
 *  enough that four of them finishing feels like one event. */
const COUNT_UP: EffectTiming = { duration: 400, easing: "cubic-bezier(0.2, 0, 0, 1)" };

/** The identity violet, raised to where it can be seen on the #1C1C1E slab.
 *  #5B54D6 on near-black is legible but muddy at 8px; this is the same hue
 *  with the lightness a dark surface needs. */
const MORTGAGE_ON_DARK = "#9d97f0";

/** The initial for the lead avatar — Hebrew has no case, so this is just the
 *  first letter, and a lead with no name gets the neutral glyph. */
const initialOf = (name?: string | null) => (name ?? "").trim().charAt(0) || "•";

/**
 * THE SAVE.
 *
 * This was a text chip with a dot, on the theory that a status is information
 * rather than an action. It was the wrong call: the one thing an advisor needs
 * to find on this page without looking is the button that commits their work,
 * and a line of text is not that. So it is a real primary button — the same
 * solid violet as "בחירת קובץ", the only filled control in the toolbar, with a
 * disk icon and a label that says what it does.
 *
 * Four states, one shape, so the button never changes size under the cursor:
 *   dirty   → enabled, "שמירת שינויים"
 *   saving  → spinner, "שומר…"
 *   saved   → a tick that draws itself in, "נשמר", held for a beat
 *   clean   → the same button, disabled and quiet
 *
 * With no lead picked it stays disabled and says so, because there is nowhere
 * for the board to go.
 */
function SaveButton({
  dirty,
  saving,
  justSaved,
  canSave,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  /** True for a couple of seconds after a save lands. */
  justSaved: boolean;
  canSave: boolean;
  onSave: () => void;
}) {
  const state = saving ? "saving" : justSaved ? "saved" : dirty ? "dirty" : "clean";
  const label = saving
    ? "שומר…"
    : justSaved
      ? "נשמר"
      : dirty
        ? canSave
          ? "שמירת שינויים"
          : "בחרו ליד כדי לשמור"
        : "נשמר";

  return (
    <Btn
      className="lgr-btn lgr-btn-primary lgr-btn-save"
      onClick={onSave}
      disabled={!dirty || saving || !canSave}
      data-state={state}
      title={canSave ? "שמירת התמהיל לליד" : "בחרו ליד כדי לשמור"}
    >
      {saving ? (
        <CircleNotch size={15} weight="bold" className="animate-spin" />
      ) : state === "dirty" ? (
        <FloppyDisk size={15} weight="fill" />
      ) : (
        // the tick draws itself rather than appearing — the one moment on this
        // page worth a beat of animation
        <motion.svg key="tick" width="15" height="15" viewBox="0 0 14 14" fill="none" aria-hidden>
          <motion.path
            d="M2.5 7.4L5.5 10.4L11.5 3.9"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.3, ease: [0.2, 0, 0, 1] }}
          />
        </motion.svg>
      )}
      {label}
    </Btn>
  );
}

/**
 * The base mix is named after whoever's reports built it.
 *
 * Two Israeli full names joined with a plus is a 60-character tab sitting in a
 * strip beside every other mix, and a third report used to append again with
 * no ceiling. Past the second client the name counts instead of listing: the
 * full roster is on the receipt above, which has room for it.
 */
function nameFor(mix: Mix, summary: ImportSummary, first: boolean, held: string[] = []): string {
  if (!mix.is_base || !summary.clientName) return mix.mix_name;
  if (first) return `משכנתא נוכחית · ${summary.clientName}`;
  // One entry per household member set: a couple printed in the other order
  // (Mizrahi's next תיק) is the same couple, not a second name on the mix.
  const names: string[] = [];
  for (const n of [...held, summary.clientName].map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))
    if (!names.some((m) => sameBorrowers(m, n))) names.push(n);
  if (names.length <= 1) return `משכנתא נוכחית · ${names[0] ?? summary.clientName}`;
  if (names.length === 2) return `משכנתא נוכחית · ${names[0]} + ${names[1]}`;
  return `משכנתא נוכחית · ${names[0]} ועוד ${names.length - 1}`;
}

/** /aa105test sets the document's three readings as one joined group. */
function ReadGroup({ on, children }: { on: boolean; children: React.ReactNode }) {
  return on ? (
    <span className="v5-join" role="group" aria-label="קריאות המסמך">
      {children}
    </span>
  ) : (
    <>{children}</>
  );
}

export default function Simulator({
  lead,
  endpoint = "/api/aa100/mixes",
  locked = false,
  noPicker = false,
  initialTool = "mix",
  variant,
  base = "/aa102test",
  autoMix = false,
  mixPdf = false,
  brand,
  design,
}: {
  lead: Lead | null;
  /**
   * Where the board is read and written. /aa102test names the lead in the
   * request; the Fireberry route uses /api/simulator/mixes, which takes it
   * from a signed cookie instead so there is no id left to tamper with.
   */
  endpoint?: string;
  /**
   * This board belongs to exactly one lead and cannot be pointed at another.
   *
   * The cookie scoping is only as good as the ways out of the page: the lead
   * picker navigates to /aa102test/<id>, which is the open sandbox route and
   * takes its id from the URL. Left in place on a Fireberry session it hands
   * every visitor a menu of every client — undoing the entire reason the id
   * was taken out of the URL.
   */
  locked?: boolean;
  /**
   * No lead picker and no "בחרו ליד כדי לשמור": a lead, when there is one, is
   * shown as a static label (as when locked) and saves as usual; without one
   * the save button is not rendered. /aa105test, by the owner's call.
   */
  noPicker?: boolean;
  /**
   * Which tool the surface opens on, resolved on the server from ?tool= so a
   * deep link paints the right one on the first frame instead of showing the
   * ledger and then swapping it out.
   */
  initialTool?: Tool;
  /** "v105" presents סיכום ללקוח and the analyses full-screen (/aa105test). */
  variant?: "v105";
  /** The route this board lives under — where the lead picker navigates. */
  base?: string;
  /** Offer תמהיל אופטימלי — the goal-driven mix builder. true = the live sheet
   *  (app/aa105test/components/AutoMix, /aa110test); "bounds" = /aa111test's own
   *  copy with גבולות תמהיל, the advisor's hard boundaries per track
   *  (app/aa111test/components/AutoMix); "v107" = the frozen copy /aa107test
   *  keeps for comparison (app/aa107test/components/AutoMix). */
  autoMix?: boolean | "v107" | "bounds";
  /** Offer ייצוא ל-PDF on the title row (/aa105dev for now; owner, 2026-12-20). */
  mixPdf?: boolean;
  /** The CREDIS logo in place of the house and מורגי, while the name is being
   *  chosen: /aa111test?brand=… only (app/aa111test/brand). */
  brand?: ReactNode;
  /** "credis": /aa111test's redesigned page (app/aa111test/ui). Same state,
   *  table and engines; the order, the type and the colours are its own. */
  design?: "credis";
}) {
  const v105 = variant === "v105";
  /** No picker, chip or save: lead saving is switched off app-wide
   *  (app/simulator/lib/leadSaving.ts), or noPicker on a board with no lead. */
  const hideLead = !LEAD_SAVING_ENABLED || (noPicker && !lead);
  const [mixes, setMixes] = useState<Mix[] | null>(null);
  const [activeMixId, setActiveMixId] = useState<string | null>(null);
  const [compareMixId, setCompareMixId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [annualInflation, setAnnualInflation] = useState(2.0);
  /**
   * תחזית ריבית ואינפלציה — the default for every figure, as SmartNPV and every
   * bank under directive 451 price it: prime and anchors follow the BoI forward
   * curves, linked balances follow expected CPI month by month. "קבועה" is the
   * old assumption — the typed rate for life, CPI at the one % beside it.
   */
  const [econMode, setEconMode] = useState<"forecast" | "flat">("forecast");
  const [forecastState, setForecastState] = useState<ForecastState | null>(null);
  const [forecastOpen, setForecastOpen] = useState(false);
  /** הצגה ללקוח: the two mixes being sent, or null when the dialog is closed. */
  const [sharePair, setSharePair] = useState<{ activeId: string; otherId: string } | null>(null);
  const loadForecast = useCallback(() => {
    fetch("/api/simulator/forecast")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: ForecastState | null) =>
        setForecastState(j ? { ...j, saved: j.saved ?? [] } : { forecast: null, boi: null, saved: [] })
      )
      .catch(() => setForecastState({ forecast: null, boi: null, saved: [] }));
  }, []);
  useEffect(loadForecast, [loadForecast]);
  /**
   * Which curves: null = the BoI rebuild (default, self-updating); otherwise the
   * label of a saved curve (SmartNPV's, a pasted one). Remembered per browser —
   * an advisor who prices on SmartNPV's curve does so on every board.
   */
  const [forecastSource, setForecastSource] = useState<string | null>(null);
  useEffect(() => {
    try {
      setForecastSource(localStorage.getItem("aa102.forecastSource") || null);
    } catch {}
  }, []);
  const chooseSource = useCallback((label: string | null) => {
    setForecastSource(label);
    try {
      if (label) localStorage.setItem("aa102.forecastSource", label);
      else localStorage.removeItem("aa102.forecastSource");
    } catch {}
  }, []);
  const activeForecast =
    (SAVED_FORECASTS_ENABLED && forecastSource && forecastState?.saved.find((s) => s.label === forecastSource)) ||
    // The route's default: SmartNPV's own curve when it can be read (lib/snpv-forecast), else BoI.
    forecastState?.forecast ||
    forecastState?.boi ||
    null;
  /**
   * TWO PRICINGS, ON PURPOSE (owner, 2026-10-10). The grid, its totals and the
   * read-out price exactly what is typed — the rate as entered, CPI at the one
   * % beside it — because that is where an advisor edits a row and must see the
   * edit, and only the edit. The forecast drives the views that look down the
   * years: לוח סילוקין מאוחד, מהלך התמהיל and השוואת תמהילים.
   */
  const typed: Econ = useMemo(() => ({ inflation: annualInflation, forecast: null }), [annualInflation]);
  /** The over-time views. No curves yet, or the switch off → the typed pricing. */
  const econ: Econ = useMemo(
    () => ({
      inflation: annualInflation,
      forecast: econMode === "forecast" ? activeForecast : null,
    }),
    [annualInflation, econMode, activeForecast]
  );
  /**
   * שיעור היוון — the rate ע.נ.נ discounts every row's payments at.
   *
   * ONE rate for the whole board, not one per row. NPV is only meaningful
   * against something, and the something an advisor is comparing to is the cost
   * of money today — so discounting each row at its own rate would answer a
   * different question per row and make the column unsummable. Seeded from Bank
   * of Israel via /api/interest (the same call that fills prime) and editable,
   * because the rate a client can actually get is a judgement, not a published
   * number.
   */
  const [annualDiscount, setAnnualDiscount] = useState(4.5);
  /** Set once the advisor types a rate, so the BoI seed never overwrites them. */
  const discountTouched = useRef(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/interest")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { interest?: number } | null) => {
        // The published rate is a starting point, not an answer — it is what
        // money costs the banks, and the advisor adjusts to what it costs this
        // client. Guarded because a board mid-edit must not have its assumptions
        // rewritten by a late response.
        if (!alive || discountTouched.current) return;
        if (typeof d?.interest === "number" && d.interest > 0 && d.interest < 25) {
          setAnnualDiscount(Math.round(d.interest * 10) / 10);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [schedFor, setSchedFor] = useState<ImportedLoan | "mix" | null>(null);
  /** The שכפול משכנתא נוכחית question is open. */
  const [dupAsk, setDupAsk] = useState(false);
  /**
   * A dropped document names someone the board is not open on. Held here until
   * the advisor says whether they are a household — see applyImport's gate 3.
   */
  const [askMerge, setAskMerge] = useState<{ summary: ImportSummary; held: string[] } | null>(null);
  /**
   * Leaving a board with unsaved rows. `to` is where the advisor was going;
   * null there means out of the lead entirely.
   */
  const [askLeave, setAskLeave] = useState<{ to: string | null; name: string } | null>(null);
  /** איפוס תמהיל — wipes the active mix's rows, so it asks first. */
  const [askClear, setAskClear] = useState(false);
  const closeClear = useCallback(() => setAskClear(false), []);
  const dropToast = useCallback(() => setToast(null), []);
  const [toast, setToast] = useState<{ kind: "ok" | "err" | "note"; text: string; n?: number } | null>(null);
  const [flash, setFlash] = useState(false);
  /** Row values as of the last load / import / save — drives the change marks. */
  const [baseline, setBaseline] = useState<Record<string, ImportedLoan>>({});
  const [saved, setSaved] = useState("");
  /** Reports folded into the active mix, oldest first. */
  const [reports, setReports] = useState<ImportSummary[]>([]);
  // The two analyses read a חיווי אשראי. A bank statement fills the same board
  // but carries none of that material — no arrears history, no proceedings, no
  // inquiries — so those buttons belong only to the reports that can answer them.
  const creditDocs = reports.filter((r) => r.report);
  const creditReports = creditDocs.map((r) => r.report!);
  // תמהיל אופטימלי reads arrears, enforcement and the reported collateral from the
  // same analysis the modal shows. Held steady across renders: the sheet
  // re-solves whenever its inputs change identity. Whether it is open is the
  // door's own (OptimizerDoor), so that opening it does not redraw the board.
  const optimizer = useRef<{ open: () => void; close: () => void } | null>(null);
  // A statement analysis reads one bank's mortgage; a credit report reads a whole
  // household. Only one of the two is ever loaded, so the buttons follow the
  // document rather than being shown and then explaining themselves away.
  const statements = reports.filter((r) => r.bank);
  // Every letter on the board, read as one mortgage: a household's three תיקים
  // arrive as three letters, and the readings used to take the first alone.
  const statement = useMemo(() => joinLetters(statements.map((r) => r.bank!)), [reports]); // eslint-disable-line react-hooks/exhaustive-deps
  /**
   * Which document a reading is about.
   *
   * The two kinds were assumed to be alternatives ("only one of the two is ever
   * loaded"), and nothing enforced it: the bay invites a second document and a
   * bank letter can perfectly well land beside a credit report. When both were
   * present the buttons took the statement's wording while BOTH modals mounted,
   * one on top of the other at the same z-index. So the kind is a state now,
   * defaulting to whatever arrived first, and exactly one modal is ever open.
   */
  const bothKinds = !!statement && creditReports.length > 0;
  /** Which loaded document the readings are about — see bothKinds. */
  const [reading, setReading] = useState<"credit" | "bank">("credit");
  const [showDoc, setShowDoc] = useState(false);
  /** Which document the viewer opens on: a cell on the receipt names one. */
  const [docAt, setDocAt] = useState(0);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [showClient, setShowClient] = useState(false);
  const [showCost, setShowCost] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** The file is out: its key says so for a moment. */
  const [exported, setExported] = useState(false);
  useEffect(() => {
    if (!exported) return;
    const id = window.setTimeout(() => setExported(false), 2200);
    return () => clearTimeout(id);
  }, [exported]);
  const [saving, setSaving] = useState(false);
  /** Held for a beat after a save lands, so the button can confirm it. */
  const [justSaved, setJustSaved] = useState(false);

  // Bound once for the whole surface — all three tools and every portalled
  // modal — so no field anywhere can have its value dragged into another one.
  useNoFieldDrag();

  /* ------------------------------------------------------------- the tools */
  /**
   * THREE INSTRUMENTS, ONE SURFACE.
   *
   * משכנתא הפוכה and יכולת החזר are not other pages. The switch in the nav band
   * swaps the body under it and nothing else moves — same route, same lead, no
   * navigation, so the change costs a render and the fill can travel between
   * the buttons while it happens.
   *
   * The address bar is kept in step with a NATIVE pushState rather than the
   * router: `?tool=reverse` / `?tool=ability` makes the tool linkable and the
   * Back button behave, without paying for a soft navigation that would re-run
   * the page's server component and tear the board down.
   */
  const [tool, setTool] = useState<Tool>(initialTool);
  /**
   * WHICH WAY THE VIEW CAME FROM. With two tools the direction could be read
   * off the destination alone; with three it is a property of the MOVE, so it
   * is carried rather than inferred — a mirror ref, because the value has to be
   * read inside the setter that changes it.
   */
  const [dir, setDir] = useState<-1 | 1>(1);
  const toolRef = useRef<Tool>(initialTool);
  const goTool = (next: Tool) => {
    if (next === toolRef.current) return false;
    // RTL: moving to a later tab means the new surface arrives from the left.
    setDir(TOOLS.indexOf(next) > TOOLS.indexOf(toolRef.current) ? -1 : 1);
    toolRef.current = next;
    setTool(next);
    return true;
  };

  /** The page-load stagger belongs to the page load. A tool switch moves the
   *  whole view as one object, and blocks that also staggered inside it would
   *  be two animations of the same pixels — so after first paint they arrive
   *  already in place. */
  const firstPaint = useRef(true);
  useEffect(() => {
    firstPaint.current = false;
  }, []);
  const enter: Enter = (i) => (firstPaint.current ? rise(i) : still);

  const pickTool = (next: Tool) => {
    if (!goTool(next)) return;
    try {
      const url = new URL(window.location.href);
      // The ledger is the default, so it is the one tool the URL stays silent
      // about — /aa102test/3 and /aa102test/3?tool=mix would otherwise be two
      // addresses for one board.
      if (next === "mix") url.searchParams.delete("tool");
      else url.searchParams.set("tool", next);
      window.history.pushState(null, "", url);
    } catch {
      /* the tool still switches — only the address bar missed it */
    }
    // The pointer usually preloaded the chunk on its way in, but a touch (or a
    // keyboard arrow) clicks without ever hovering — so the import is kicked
    // here too. Idempotent: if the hover already won, this resolves instantly.
    if (next === "reverse") void import("./reverse/ReverseMortgage");
    else if (next === "ability") void import("./ability/AbilityCalculator");
    const profile = profileUrlFor(next);
    if (profile) warmProfile(profile);
    // NO scroll here. Scrolling smoothly while the old view is still fading
    // and the new one is growing is three movements at once, and the height
    // collapse mid-swap clamps the smooth scroll into a visible jump. The
    // scroll-to-top happens in the AnimatePresence gap instead — the one
    // moment nothing is on stage to see it happen.
  };

  useEffect(() => {
    const onPop = () => goTool(parseTool(new URLSearchParams(window.location.search).get("tool")));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * WHERE A TOOL READS ITS CLIENT FROM — one resolver for the props below and
   * the preload hook, because two copies of this ternary is how a fifth tool
   * ends up prefilling from the wrong door. A Fireberry session is named by
   * its cookie; the open sandbox names its lead. No client, no URL.
   */
  const profileUrlFor = (t: Tool): string | null => {
    const api =
      t === "reverse" ? "/api/simulator/reverse-profile" : t === "ability" ? "/api/simulator/ability-profile" : null;
    if (!api) return null;
    return locked ? api : lead ? `${api}?lead=${lead.id}` : null;
  };

  // The pointer-enter preload covers mouse users; this covers everyone else.
  // One idle-time import each, so a switch never lands on a skeleton — both
  // chunks together are a fraction of the board that already shipped ECharts.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200));
    const id = idle(() => {
      void import("./reverse/ReverseMortgage");
      void import("./ability/AbilityCalculator");
    });
    return () => (window.cancelIdleCallback ?? window.clearTimeout)(id as number);
  }, []);

  // Telemetry — openings only, on the transition to open, so a modal held
  // open for ten minutes is one event, not a stream. No-ops off the board.
  useEffect(() => {
    if (showAnalysis) track(statement ? "statement_analysis_open" : "analysis_open");
  }, [showAnalysis, statement]);
  useEffect(() => {
    if (showClient) track(statement ? "statement_summary_open" : "summary_open");
  }, [showClient, statement]);
  useEffect(() => {
    if (showDoc) track("report_view");
  }, [showDoc]);
  useEffect(() => {
    if (schedFor) track("schedule_open", { data: { subject: schedFor === "mix" ? "mix" : "row" } });
  }, [schedFor]);
  useEffect(() => {
    if (compareMixId) track("compare_open");
  }, [compareMixId]);
  const router = useRouter();
  const boardRef = useRef<HTMLDivElement>(null);

  const list = mixes ?? [];
  const activeMix = list.find((m) => m.id === activeMixId) ?? null;
  // A report describes what the client owes TODAY, so it belongs to the first
  // mix — the one that means "as things stand". Dropping it onto a proposal
  // would silently overwrite the alternative being drafted.
  const isPrimaryMix = !!activeMixId && (list[0]?.id === activeMixId || !!activeMix?.is_base);
  const loans = activeMix?.loans ?? [];
  /**
   * EVERY FIGURE ON THIS PAGE IS THE CLIENT'S OWN.
   *
   * Guarantees stay on the board — imported fact, saved with the mix, editable —
   * but they are somebody else's balance and somebody else's monthly repayment,
   * so they are out of the rail, the composition, the runoff, the unified
   * schedule and the comparison. `Ledger` still receives all of them, because it
   * is the one surface whose job is to show and edit rows rather than add them
   * up; it draws them as their own section, broken out below the mix. See
   * isSurety in lib/credit.
   */
  const owed = useMemo(() => owedOnly(loans), [loans]);

  /* --- כרטיסי אשראי: the cards the reports list, and which are rows ---------
     The rows belong to the master, whichever mix is on screen — a report is
     what the client owes today, the same reason applyImport fills it. */
  const master = list.find((m) => m.is_base) ?? list[0] ?? null;
  /** תמהיל אופטימלי needs something to build from: a master row with money on it. */
  const canAutoMix = !!master?.loans.some((l) => !l.is_guarantor && (Number(l.amount) || 0) > 0);
  // Its code is fetched as soon as it can be pressed, so the press opens it at once.
  useEffect(() => {
    if (design && canAutoMix) void Promise.all([loadOptimal(), loadCompare()]).catch(() => undefined);
  }, [design, canAutoMix]);

  /**
   * What a proposal's charts are drawn against: the mix picked in השוואת
   * תמהילים when there is one, else the master — the client's mortgage as it
   * stands, SmartNPV's קיימת. Owed rows only, the same rule as every total.
   */
  /** The mix השוואת תמהילים and the charts measure against: the picked one;
   *  unpicked → the master (or, on the master, the first proposal); "" → none. */
  /** A mix's name in a sentence. CREDIS says the client's once, at the top, so today's mortgage is only that there. */
  const masterId = master?.id;
  const nameOf = useCallback(
    (m: { id: string; mix_name: string }) =>
      !design ? m.mix_name : m.id === masterId ? m.mix_name.split("·")[0].trim() : m.mix_name.replaceAll(" · ", ", "),
    [design, masterId]
  );
  const named = useMemo(() => (design ? list.map((m) => ({ ...m, mix_name: nameOf(m) })) : list), [design, list, nameOf]);
  const compareTarget = useMemo(() => {
    if (!activeMix || compareMixId === "") return null;
    if (compareMixId) return list.find((m) => m.id === compareMixId && m.id !== activeMix.id) ?? null;
    if (master && master.id !== activeMix.id) return master;
    return list.find((m) => m.id !== activeMix.id) ?? null;
  }, [activeMix, compareMixId, list, master]);
  const chartCompare = useMemo(() => {
    if (!compareTarget || isPrimaryMix) return null;
    const rows = owedOnly(compareTarget.loans ?? []);
    return rows.length ? { name: nameOf(compareTarget), loans: rows } : null;
  }, [compareTarget, isPrimaryMix, nameOf]);
  const cards = useMemo(
    () =>
      cardItems(
        reports
          .filter((r) => r.report)
          .map((r) => ({ report: r.report!, clientName: r.clientName, key: docKey(r) })),
        (master?.loans ?? []).map((l) => l.source_refs ?? [])
      ),
    [reports, master]
  );
  const cardsOnBoard = useMemo(
    () => new Set((master?.loans ?? []).flatMap((l) => l.source_refs ?? [])),
    [master]
  );
  /** A card taken off the board and put back is the same debt: the mixes that repaid it know it by its id. */
  const cardIds = useRef(new Map<string, string>());
  const toggleCard = useCallback(
    (item: CardItem, on: boolean) => {
      if (!master) return;
      const fresh = on ? { ...toLoanRow(item.loan, master.id, "loan", item.ref), source_refs: item.refs } : null;
      const row = fresh && { ...fresh, id: cardIds.current.get(item.ref) ?? fresh.id };
      if (!on) for (const l of master.loans) if ((l.source_refs ?? []).some((r) => item.refs.includes(r))) cardIds.current.set(item.ref, l.id);
      setMixes((prev) =>
        (prev ?? []).map((m) => {
          if (m.id !== master.id) return m;
          if (row) return { ...m, loans: [...m.loans, row] };
          return { ...m, loans: m.loans.filter((l) => !(l.source_refs ?? []).some((r) => item.refs.includes(r))) };
        })
      );
      // A row the list put back is the document's own figure, not an edit.
      if (row) setBaseline((b) => ({ ...b, [row.id]: { ...row } }));
    },
    [master]
  );
  const dirty = mixes !== null && snapshot(mixes) !== saved;

  /* Who the board is about, for the PDF: the household as the master is named
     after its documents ("משכנתא נוכחית · ישראל + ישראלה"), else the first document,
     else the lead. And the names on the documents themselves. */
  const masterName = master?.mix_name ?? "";
  const clientOnBoard = (masterName.includes("·") ? masterName.split("·").slice(1).join("·").trim() : "") || reports[0]?.clientName || lead?.name || "";
  const paperNames = useMemo(() => reports.map((r) => r.clientName), [reports]);

  const rebaseline = (ms: Mix[]) => {
    const map: Record<string, ImportedLoan> = {};
    for (const m of ms) for (const l of m.loans) map[l.id] = { ...l };
    setBaseline(map);
    setSaved(snapshot(ms));
  };

  /* ---------------------------------------------------------------- load */

  /** Adopt a set of mixes as the current, unmodified board. */
  const adopt = useCallback((ms: Mix[]) => {
    const start = ms.length ? ms : [makeMix("משכנתא נוכחית", true)];
    setMixes(start);
    setActiveMixId(start[0].id);
    const map: Record<string, ImportedLoan> = {};
    for (const m of start) for (const l of m.loans) map[l.id] = { ...l };
    setBaseline(map);
    setSaved(snapshot(start));
    setReports([]);
  }, []);

  useEffect(() => {
    // No lead: a blank board, every time. Nothing is carried over from a
    // previous visit — the server is the only store this page has.
    if (!lead) {
      adopt([]);
      return;
    }
    let cancelled = false;
    setMixes(null);
    fetch(endpoint.includes("simulator") ? endpoint : `${endpoint}?lead=${lead.id}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.error) throw new Error(d.error);
        adopt(
          (d.mixes ?? []).map((m: Mix) => ({
            ...m,
            // A saved purpose is trusted only if it is one of ours — a stray
            // string in the column becomes "not classified", never a label.
            loans: (m.loans ?? []).map((l) => ({ ...l, mix_id: m.id, purpose: asPurposeId(l.purpose) })),
          }))
        );
        if (d.hasExtra === false) {
          flash4s({ kind: "err", text: "העמודות הנוספות חסרות — סוג ההתחייבות והמקור לא יישמרו" });
        } else if (d.hasTarget === false) {
          // Said out loud rather than left to be discovered on the next reload:
          // the אחוז column still works, its divisor just is not stored yet.
          flash4s({ kind: "err", text: "העמודה target_amount חסרה — גובה התמהיל לא יישמר" });
        } else if (d.hasSplit === false) {
          // Same story for the master's split: the board computes on the
          // amount either way, but הצמדת קרן and הפרשי היוון would not
          // survive a reload until the migration is run.
          flash4s({ kind: "err", text: "העמודות indexation / prepayment_fee חסרות — הצמדת קרן והפרשי היוון לא יישמרו" });
        } else if (d.hasPurpose === false) {
          flash4s({ kind: "err", text: "העמודה purpose חסרה — מטרת ההלוואה לא תישמר" });
        }
      })
      .catch((e) => {
        if (cancelled) return;
        adopt([]);
        flash4s({ kind: "err", text: `טעינת הליד נכשלה: ${e.message ?? "שגיאה"}` });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id, adopt, endpoint]);

  /** (Both sides chosen in the comparison itself: the pair stands, and the press of a tab still starts it anew.) */
  const pairSet = useRef(false);
  useEffect(() => {
    if (pairSet.current) pairSet.current = false;
    else setCompareMixId(null);
  }, [activeMixId]);

  // A reading can only be about a document that is here. Clearing the board, or
  // dropping the other kind first, must not leave the buttons pointing at a
  // subject with nothing behind it.
  useEffect(() => {
    if (reading === "bank" && !statement) setReading("credit");
    else if (reading === "credit" && !creditReports.length && statement) setReading("bank");
  }, [reading, statement, creditReports.length]);

  /* A board opened from a lead at the sales desk is remembered for that lead, in
     this browser (aa105test/lib/deskSession): a refresh, or opening it from the
     lead again, brings back the mixes, the documents and the assumptions. */
  const session = useMemo(
    () =>
      !mixPdf || !mixes || (!dirty && !reports.length)
        ? null
        : { mixes, activeMixId, reports, baseline, saved, annualInflation, econMode, annualDiscount: discountTouched.current ? annualDiscount : null },
    [mixPdf, mixes, dirty, activeMixId, reports, baseline, saved, annualInflation, econMode, annualDiscount]
  );
  const kept = useDeskSession(mixPdf, session, (s) => {
    setMixes(s.mixes);
    setActiveMixId(s.activeMixId);
    setReports(s.reports);
    setBaseline(s.baseline);
    setSaved(s.saved);
    setAnnualInflation(s.annualInflation);
    setEconMode(s.econMode);
    if (s.annualDiscount != null) {
      discountTouched.current = true;
      setAnnualDiscount(s.annualDiscount);
    }
  });

  // leave guard — the workbook only lives here, so losing it should cost a click
  // (a board kept for its lead is not lost)
  useEffect(() => {
    if (!dirty || kept) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, kept]);

  /* -------------------------------------------------------------- totals */
  const totals = useMemo(() => {
    let amount = 0;
    let monthly = 0;
    let interest = 0;
    for (const l of owed) {
      const r = priceLoan(l, typed);
      amount += Math.round(Number(l.amount) || 0);
      // Rounded per row so the rail's החזר חודשי is the same figure as the
      // ledger's סה״כ and the export's grand total — see the note in Ledger.
      monthly += Math.round(boardMonthly(l, todayPayment(r)));
      interest += r.totalInterest;
    }
    // החזר לשקל — the mix's quality in one figure, and the only cell here that
    // reads across two mixes of different sizes. Defined once in lib/credit,
    // because the comparison table and the export quote the same name.
    const ratio = perShekel(owed, typed);
    return { amount, monthly, interest, perShekel: ratio.value, unpriced: ratio.unpriced };
  }, [owed, typed]);

  /** The mix's colour signature — share of balance per track, biggest first. */
  const trackSegs = useMemo(() => {
    const per = new Map<number, number>();
    for (const l of owed) per.set(l.path_id, (per.get(l.path_id) ?? 0) + (Number(l.amount) || 0));
    const tot = Array.from(per.values()).reduce((s, v) => s + v, 0);
    if (!tot) return [];
    return Array.from(per.entries())
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([id, v]) => ({ id, pct: (v / tot) * 100 }));
  }, [owed]);

  /**
   * How the balance splits between the two families. Drawn as a two-tone rule
   * under סכום התמהיל rather than as a fourth chart: it answers "how much of
   * this is actually the mortgage" in one glance, which is the first thing an
   * advisor asks of a total.
   */
  const famSplit = useMemo(() => {
    let mortgage = 0;
    let loan = 0;
    for (const l of owed) {
      const v = Number(l.amount) || 0;
      if (l.group === "loan") loan += v;
      else mortgage += v;
    }
    const tot = mortgage + loan;
    if (!tot) return null;
    return { mortgage: (mortgage / tot) * 100, loan: (loan / tot) * 100 };
  }, [owed]);

  /** Nothing has been entered yet — so the rail states nothing, rather than ₪0. */
  const railEmpty = !totals.amount && !totals.monthly && !totals.interest;

  /* ------------------------------------------------------------- actions */
  const setLoans = useCallback(
    (next: ImportedLoan[]) =>
      setMixes((prev) => (prev ?? []).map((m) => (m.id === activeMixId ? { ...m, loans: next } : m))),
    [activeMixId]
  );

  const addMix = () => {
    // CREDIS: two empty mixes are two names, so their tabs can be told apart
    const taken = new Set((mixes ?? []).map((x) => x.mix_name.trim()));
    let nth = 1;
    while (design && taken.has(`תמהיל ${nth}`)) nth++;
    const m = makeMix(design ? `תמהיל ${nth}` : "תמהיל חדש");
    setMixes((prev) => [...(prev ?? []), m]);
    setActiveMixId(m.id);
  };

  /* תמהיל אופטימלי — each answer lands as an ordinary proposal tab beside the
     master, every row editable like any other. The first one made is opened. */
  const applyAutoMix = (made: ({ rows: ImportedLoan[]; name: string; target: number } & MixMarks)[]) => {
    if (!made.length) return;
    const taken = new Set(list.map((m) => m.mix_name));
    const fresh: Mix[] = made.map((p) => {
      const id = crypto.randomUUID();
      let label = p.name;
      for (let i = 2; taken.has(label); i++) label = `${p.name} ${i}`;
      taken.add(label);
      return { id, mix_name: label, is_base: false, target_amount: Math.round(p.target) || null, ...(p.balloon ? { balloon: true } : {}), ...(p.raised ? { raised: { ...p.raised, of: owedSum(p.rows) } } : {}), ...(p.repays ? { repays: p.repays } : {}), loans: p.rows.map((r) => ({ ...(design ? onTheHome(r) : r), id: crypto.randomUUID(), mix_id: id })) };
    });
    setMixes((prev) => [...(prev ?? []), ...fresh]);
    setActiveMixId(fresh[0].id);
    const say = () => flash4s({ kind: "ok", text: fresh.length === 1 ? `נוסף ללוח: ${fresh[0].mix_name}` : `${fresh.length} תמהילים נוספו ללוח` });
    // CREDIS: the window closes itself into the new tab, and the word comes once it has
    if (design) return void window.setTimeout(say, 360);
    optimizer.current?.close();
    say();
  };

  /** גובה התמהיל, on the mix being looked at. */
  const setTarget = useCallback(
    (value: number | null) =>
      setMixes((prev) =>
        (prev ?? []).map((m) => (m.id === activeMixId ? { ...m, target_amount: value } : m))
      ),
    [activeMixId]
  );

  const deleteMix = (id: string) => {
    const mix = list.find((m) => m.id === id);
    if (!mix || mix.is_base) return;
    const rest = list.filter((m) => m.id !== id);
    setMixes(rest);
    setActiveMixId(rest.length ? rest[0].id : null);
    setMenuFor(null);
  };

  /** A plain copy — a proposal duplicated as another proposal. */
  const duplicateMix = () => {
    if (!activeMix) return;
    // THE MASTER IS NOT COPIED, IT IS FOLDED — see duplicateMaster. Its rows
    // hold the balance in the bank's two parts and a fee beside them, and the
    // one thing a copy has to ask is whether that fee joins the new principal.
    // A master with nothing on it yet has nothing to fold and nothing to ask.
    if (isPrimaryMix) {
      const t = masterTotals(activeMix.loans);
      if (t.balance > 0 || t.fee > 0) {
        setDupAsk(true);
        return;
      }
    }
    const id = crypto.randomUUID();
    const copy: Mix = {
      ...activeMix,
      id,
      mix_name: `${activeMix.mix_name} (העתק)`,
      is_base: false,
      // A copy of the current mortgage is the usual starting point for a
      // proposal, and its total is the figure being re-cut. Seeding גובה התמהיל
      // with it means אחוז works on the first keystroke instead of after a
      // detour to type a number the mix already knows.
      target_amount:
        activeMix.target_amount ??
        activeMix.loans.reduce((s, l) => s + (Number(l.amount) || 0), 0) ??
        null,
      loans: activeMix.loans.map((l) => ({ ...l, id: crypto.randomUUID(), mix_id: id })),
    };
    setMixes((prev) => [...(prev ?? []), copy]);
    setActiveMixId(id);
  };

  // שכפל תמהיל from a tab's own menu (/aa105test). duplicateMix copies the
  // active mix — and for the master it asks about fees first — so a tab that is
  // not open is opened, and the copy is made once it is.
  const [dupFor, setDupFor] = useState<string | null>(null);
  useEffect(() => {
    if (dupFor && dupFor === activeMixId) {
      setDupFor(null);
      duplicateMix();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dupFor, activeMixId]);

  /**
   * שכפול משכנתא נוכחית — the master, as a proposal.
   *
   * Every row's יתרת קרן and הצמדת קרן become one amount (which `amount`
   * already is), and with `withFees` the row's הפרשי היוון is added to it —
   * the new mortgage funds the cost of leaving the old one. The split and the
   * fee stay behind on the master; the copy carries a receipt for what was
   * folded (fee_folded) and nothing else it would have to explain. See
   * foldMasterRow in lib/credit.
   *
   * גובה התמהיל is seeded with the copy's own total, fees included when they
   * are — so אחוז on the new tab reads 100% allocated from its first paint and
   * every re-cut is measured against the sum that actually has to be borrowed.
   */
  const duplicateMaster = (withFees: boolean) => {
    setDupAsk(false);
    if (!activeMix) return;
    const id = crypto.randomUUID();
    const loans = activeMix.loans.map((l) => foldMasterRow(l, withFees, id));
    const total = owedOnly(loans).reduce((s, l) => s + (Number(l.amount) || 0), 0);
    const copy: Mix = {
      ...activeMix,
      id,
      mix_name: withFees ? "שכפול משכנתא נוכחית + עמלות" : "שכפול משכנתא נוכחית",
      is_base: false,
      target_amount: total || null,
      loans,
    };
    setMixes((prev) => [...(prev ?? []), copy]);
    setActiveMixId(id);
    const folded = masterTotals(owedOnly(activeMix.loans)).fee;
    flash4s({
      kind: "ok",
      text: withFees
        ? `נוצר העתק — הפרשי היוון של ₪${folded.toLocaleString("he-IL")} נוספו לקרן`
        : "נוצר העתק — יתרת הקרן והצמדתה אוחדו לסכום אחד, ללא עמלות",
    });
  };

  const toastEnds = useRef<number | undefined>(undefined);
  const toastCount = useRef(0);
  const flash4s = (t: { kind: "ok" | "err" | "note"; text: string }) => {
    setToast({ ...t, n: ++toastCount.current });
    // the previous message's clock must not take this one away
    window.clearTimeout(toastEnds.current);
    // CREDIS keeps its own time: a notice waits while the pointer is on it
    if (!design) toastEnds.current = window.setTimeout(() => setToast(null), 4000);
  };

  const save = async () => {
    if (!mixes || !lead) return;
    setSaving(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead: lead.id, mixes }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`);
      track("save", {
        ok: true,
        mortgages: mixes.reduce((s, m) => s + m.loans.filter((l) => l.group === "mortgage").length, 0),
        loans: mixes.reduce((s, m) => s + m.loans.filter((l) => l.group !== "mortgage").length, 0),
        data: { mixes: mixes.length },
      });
      rebaseline(mixes);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2200);
      flash4s({
        kind: "ok",
        text:
          data.hasExtra === false
            ? "נשמר — אך סוג ההתחייבות והמקור לא נשמרו (חסרות עמודות)"
            : `נשמר לליד ${lead.id}`,
      });
    } catch (e) {
      track("save", { ok: false, error: ((e as Error).message || "").slice(0, 300) });
      flash4s({ kind: "err", text: `השמירה נכשלה: ${(e as Error).message}` });
    } finally {
      setSaving(false);
    }
  };

  /**
   * A DOCUMENT LANDS ON THE BOARD.
   *
   * The first one fills an empty mix. Every one after it is FOLDED IN, because
   * a household's two reports both list the joint mortgage in full and adding
   * them up states a debt the couple does not have — see mergeReportLoans.
   *
   * Three things are decided before anything is merged: is this document
   * already here, is the mix empty, and is this the same person.
   *
   * `agreed` is the advisor's answer to the third question coming back from the
   * dialog — the merge gate is the one branch that cannot be settled from the
   * documents alone (see the Ask below).
   */
  const applyImport = useCallback(
    (summary: ImportSummary, agreed = false) => {
      if (!activeMixId) return;
      const norm = (s: string) => s.replace(/\s+/g, " ").trim();

      /* --- 1. IS THIS DOCUMENT ALREADY ON THE BOARD? ------------------------
         Dropping the same PDF twice used to pass every guard: same client, so
         no confirm, and then every row matched itself, so the board tagged all
         of them משותף and announced "N התחייבויות משותפות אוחדו" — a claim that
         a second person's report had agreed, when the advisor had simply
         dropped the file again. A document is the same document when it is the
         same client's reading of the same day.

         A bank letter also has to cover the same loan files. One couple can
         hold two mortgages at one bank, each with its own payoff letter, both
         printed the same day under the same names (Mizrahi letters carry no
         ID number at all), and the second letter used to be refused as "already
         loaded", leaving half the debt off the board. */
      const fileSet = (s: ImportSummary) =>
        (s.bank?.loans ?? [])
          .map((l) => String(l.loanNumber ?? "").replace(/\D/g, ""))
          .filter(Boolean)
          .sort()
          .join(",");
      const sameDoc = reports.find(
        (r) =>
          (r.clientId && summary.clientId
            ? r.clientId === summary.clientId
            : sameBorrowers(r.clientName, summary.clientName)) &&
          r.reportDate === summary.reportDate &&
          r.kind === summary.kind &&
          (summary.kind !== "bank" || !fileSet(r) || !fileSet(summary) || fileSet(r) === fileSet(summary))
      );
      if (sameDoc) {
        track("import", {
          ok: false,
          kind: summary.kind,
          file_name: summary.fileName,
          client_name: summary.clientName || undefined,
          error: "duplicate-document",
        });
        flash4s({
          kind: "err",
          text: `${summary.kind === "bank" ? "המסמך" : "הדוח"} הזה כבר טעון — ${summary.clientName || "אותו לקוח"}${summary.reportDate ? `, ${summary.reportDate}` : ""}`,
        });
        return;
      }

      /* --- 2. IS THERE ANYTHING HERE TO FOLD INTO? --------------------------
         Not "have I imported in this session" — that was `reports.length === 0`,
         and `reports` is empty on every fresh load. An advisor who saved a
         board, came back tomorrow and dropped the spouse's report had the
         saved rows REPLACED rather than merged. The board itself is the
         answer: a mix holding nothing but blank starter rows is empty. */
      const target = (mixes ?? []).find((m) => m.id === activeMixId);
      const hasRows = (target?.loans ?? []).some(
        (l) => (Number(l.amount) || 0) > 0 || !!l.source_bank
      );
      const first = !hasRows;

      /* --- 3. IS THIS THE SAME PERSON? --------------------------------------
         A second document naming a DIFFERENT person is either the legitimate
         household case (a couple's two חיווי reports — the very reason the
         merge exists) or a mis-drag of another client's file. The board cannot
         tell a spouse from a stranger, so it asks.

         The test is a POSITIVE match against someone already here. It used to
         answer "true" whenever either side lacked an identity, and `some` meant
         one identity-less document switched the guard off for everything
         dropped afterwards — a stranger's file could then be folded in
         silently. Unknown is now a reason to ask, not a reason to proceed.

         Asking is a dialog on the board, not the browser's confirm() — the
         question is "are these two people a household?", and it is answered by
         reading the two names, which is what the card puts side by side. */
      if (!first && !agreed && reports.length > 0) {
        const sameClient = reports.some(
          (r) =>
            (!!r.clientId && !!summary.clientId && r.clientId === summary.clientId) ||
            shareBorrower(r.clientName, summary.clientName)
        );
        if (!sameClient) {
          setAskMerge({
            summary,
            held: Array.from(
              new Set(reports.map((r) => norm(r.clientName)).filter(Boolean))
            ),
          });
          return;
        }
      }

      // A letter that hides margin inside its printed anchor (Mizrahi's
      // pre-2023 bond tracks) is settled here, against the bank's own
      // projection of each tranche — see lib/builtin.
      const incoming = settleBuiltIns(summary.loans, activeForecast).map((l) => ({ ...l, mix_id: activeMixId }));
      // Counted here and not where the rows are folded: React may leave that for the next drawing of the board, and the notice below then
      // said "no overlap" about a report whose every debt had been matched.
      const duplicates = first || !target ? 0 : mergeReportLoans(target.loans, incoming, summary.clientName).duplicates;

      /** Rows that arrived in THIS import, for the baseline below. */
      let landed: ImportedLoan[] = [];

      setMixes((prev) => {
        const next = (prev ?? []).map((m) => {
          if (m.id !== activeMixId) return m;
          if (first) {
            landed = incoming;
            return { ...m, mix_name: nameFor(m, summary, true, reports.map((r) => r.clientName)), loans: incoming };
          }
          const res = mergeReportLoans(m.loans, incoming, summary.clientName);
          landed = res.merged;
          return { ...m, mix_name: nameFor(m, summary, false, reports.map((r) => r.clientName)), loans: res.merged };
        });
        return next;
      });

      // The rows this import produced are the new "unchanged" reference — and
      // ONLY those. Rebuilding the whole map from every mix wiped the change
      // marks on the proposals too, so an advisor who had corrected figures on
      // a copy lost the record of what they had touched.
      setBaseline((prevBase) => {
        const map = { ...prevBase };
        for (const l of landed) map[l.id] = { ...l };
        return map;
      });

      setReports((prev) => [...prev, summary]);
      if (!first) {
        flash4s(
          duplicates > 0
            ? {
                kind: "ok",
                text: `${duplicates === 1 ? "התחייבות אחת משותפת אוחדה" : `${duplicates} התחייבויות משותפות אוחדו`} ולא נספרו פעמיים`,
              }
            : {
                kind: "ok",
                text:
                  summary.kind === "bank"
                    ? "המסמך נוסף — לא נמצאה חפיפה בין המסמכים"
                    : "הדוח נוסף — לא נמצאה חפיפה בין הדוחות",
              }
        );
      }
      setFlash(true);
      // CREDIS opens on the figures, with the table's first rows already in view
      if (!design) setTimeout(() => boardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
      setTimeout(() => setFlash(false), 1600);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeMixId, reports, mixes, activeForecast]
  );

  /**
   * A Mizrahi letter's built-in margin is read off the letter itself, against
   * the BoI forecast release in force on the letter's day (lib/builtin) — so
   * that release is fetched first. Any failure (BoI down, a slow network) falls
   * through to the history reading inside applyImport; the import never waits
   * more than a few seconds for it.
   */
  const importDocument = useCallback(
    async (summary: ImportSummary) => {
      let s = summary;
      if (summary.kind === "bank" && summary.reportDate && summary.loans.some(wantsLetterCurve)) {
        let letter: Forecast | null = null;
        try {
          const res = await fetch(`/api/simulator/forecast?at=${encodeURIComponent(summary.reportDate)}`, {
            signal: AbortSignal.timeout(8_000),
          });
          letter = res.ok ? ((await res.json()) as { at: Forecast | null }).at : null;
        } catch {
          letter = null;
        }
        if (letter) s = { ...summary, loans: settleBuiltIns(summary.loans, activeForecast, letter) };
      }
      applyImport(s);
    },
    [applyImport, activeForecast]
  );

  /**
   * Several documents from one drop arrive one after another, and each must
   * meet the board as it stands after the one before: applyImport reads
   * `reports` and `mixes` to decide "first or fold", "already loaded" and "same
   * household?". Called back to back they would all read the board as it was
   * before the drop — the second would replace the first instead of folding
   * in. So they queue, and the next is taken only after the board has
   * re-rendered with the last one, and never while the household question is
   * open (its answer decides how the next one lands).
   */
  const importQueue = useRef<ImportSummary[]>([]);
  const importing = useRef(false);
  const [queued, setQueued] = useState(0);
  const enqueueImport = useCallback(
    (s: ImportSummary) => {
      // /aa111test only (autoMix "bounds"): a home loan a non-bank lender holds comes in as כל מטרה (owner,
      // 2026-12-12: "חוץ בנקאי is כל מטרה not דיור"; app/aa111test/lib/nonbank.ts). The other boards as before.
      const t = autoMix === "bounds" ? (ls: ImportedLoan[]) => ls.map(nonbankAsAnyPurpose) : (ls: ImportedLoan[]) => ls;
      importQueue.current.push({ ...s, loans: t(s.loans), mortgages: t(s.mortgages), others: t(s.others) });
      setQueued((n) => n + 1);
    },
    [autoMix]
  );
  useEffect(() => {
    if (importing.current || askMerge || !importQueue.current.length) return;
    importing.current = true;
    const next = importQueue.current.shift()!;
    importDocument(next).finally(() => {
      importing.current = false;
      setQueued((n) => n - 1);
    });
  }, [queued, askMerge, importDocument]);

  /** Start over: drop the reports and give the mix its blank rows back. */
  const clearImport = useCallback(() => {
    setReports([]);
    setMixes((prev) =>
      (prev ?? []).map((m) =>
        m.id === activeMixId
          ? { ...m, mix_name: m.is_base ? "משכנתא נוכחית" : m.mix_name, loans: [newLoan(m.id), newLoan(m.id), newLoan(m.id)] }
          : m
      )
    );
  }, [activeMixId]);

  /** CREDIS: the next client starts on an empty board, without the last one's proposals. */
  const clearBoard = useCallback(() => {
    const m = makeMix("משכנתא נוכחית", true);
    setReports([]);
    setMixes([m]);
    setActiveMixId(m.id);
  }, []);

  const exportExcel = async () => {
    if (!activeMix || !loans.length) return;
    setExporting(true);
    track("excel_export", { mortgages: loans.filter((l) => l.group === "mortgage").length, loans: loans.filter((l) => l.group !== "mortgage").length });
    try {
      await exportMixToExcel({
        mixName: activeMix.mix_name,
        loans,
        annualInflation: typed,
        annualDiscount,
        clients: reports.map((r) => ({ name: r.clientName, id: r.clientId, reportDate: r.reportDate })),
        // The מינוס, drawn facilities and the card list come from the report
        // itself — the same docs and the same master refs the card list reads.
        reportDebts: {
          docs: reports
            .filter((r) => r.report)
            .map((r) => ({ report: r.report!, clientName: r.clientName, key: docKey(r) })),
          onMaster: [...cardsOnBoard],
          rows: (master?.loans ?? []).map((l) => l.source_refs ?? []),
          isMaster: isPrimaryMix,
        },
      });
      setExported(true);
    } catch {
      flash4s({ kind: "err", text: "ייצוא האקסל נכשל" });
    } finally {
      setExporting(false);
    }
  };

  /* What you do to the whole mix. /aa102test keeps them on the tab strip;
     /aa105test sets them in the sheet's own header, beside the add buttons. */
  const mixTools = (
    <>
              <Btn
                className="lgr-btn lgr-btn-sm"
                data-tone="blue"
                data-role="read"
                onClick={() => setSchedFor("mix")}
                disabled={!loans.length}
                title={loans.length ? "לוח סילוקין של כל התמהיל, חודש בחודש" : "אין שורות בתמהיל"}
              >
                <ListChecks size={18} weight="duotone" />
                לוח סילוקין מאוחד
              </Btn>
              <Btn
                className="lgr-btn lgr-btn-sm"
                data-tone="slate"
                data-role="act"
                onClick={() => duplicateMix()}
                disabled={!activeMix}
                title={
                  isPrimaryMix
                    ? "שכפול המשכנתא הנוכחית לתמהיל חדש — יתרת הקרן והצמדתה מאוחדות לסכום אחד, ותישאלו אם להוסיף את הפרשי ההיוון"
                    : "יצירת עותק של התמהיל הזה כנקודת פתיחה להצעה"
                }
              >
                <Copy size={18} weight="duotone" />
                שכפל תמהיל
              </Btn>
    </>
  );
  const excelKey = (
    <Btn
      className="lgr-btn lgr-btn-sm lgr-btn-excel"
      data-role="act"
      onClick={exportExcel}
      disabled={!loans.length || exporting}
      aria-busy={exporting}
      title={loans.length ? "ייצוא התמהיל לגיליון אקסל" : "אין שורות לייצוא"}
    >
      {/* (The classic board has no sheet of its own for the mark at work.) */}
      {exporting && !design ? <CircleNotch size={14} weight="bold" className="animate-spin" /> : <ExcelMark state={exporting ? "busy" : exported ? "done" : "idle"} />}
      {v105 ? "ייצוא לאקסל" : "יצוא לאקסל"}
    </Btn>
  );

  /** Which instrument is open. */
  const toolSwitch = (
    <ToolSwitch
      value={tool}
      onChange={pickTool}
      onPreload={(t) => {
        // The chunk AND the data: by the time the fill has travelled,
        // the view exists and its prefill is already in hand.
        if (t === "reverse") void import("./reverse/ReverseMortgage");
        else if (t === "ability") void import("./ability/AbilityCalculator");
        const url = profileUrlFor(t);
        if (url) warmProfile(url);
      }}
      // The unsaved-dot: crossing to another tool must not mean
      // forgetting this one has work uncommitted. Only the mix can be
      // dirty — the other two compute and never save.
      marks={{ mix: dirty }}
      plate={design ? <Plate at={tool} /> : undefined}
    />
  );

  /** The client's lead: stated when the board is locked to it, picked otherwise. */
  const leadControl = hideLead ? null : locked || noPicker ? (
  // Same picker, no way out of it: the client is stated, not chosen.
  <span className="lgr-picker" data-static="" title="הליד שאליו משויך התמהיל">
    <span className="lgr-avatar">{initialOf(lead?.name)}</span>
    <span className="lgr-picker-name">{lead?.name || "ללא שם"}</span>
    {lead && <span className="lgr-picker-id">{lead.id}</span>}
  </span>
) : (
  <LeadPicker
    lead={lead}
    // Unsaved work is asked about on the board, not in an OS slab:
    // the answer turns on WHICH lead is being left and what is on
    // it, and the card can state both. See Ask.
    onPick={(l) => {
      if (dirty) return setAskLeave({ to: `${base}/${l.id}`, name: l.name || `ליד ${l.id}` });
      router.push(`${base}/${l.id}`);
    }}
    onClear={() => {
      if (dirty) return setAskLeave({ to: null, name: "" });
      router.push(base);
    }}
  />
);

  /** The other two instruments, the same in every design. */
  const reverseTool = (
    <ReverseTool
      enter={enter}
      // A Fireberry session is named by its cookie; the open sandbox
      // names its lead. Either way the tool can ask for the client's
      // שווי נכס and ages — read-only — and open already filled in.
      profileUrl={profileUrlFor("reverse")}
    />
  );

  const abilityTool = (
    <AbilityTool
      enter={enter}
      // Same two doors as the reverse tool: a Fireberry session is named
      // by its cookie, the open sandbox names its lead. Either way the
      // tool can read the client's asset, ages, incomes and existing
      // repayments — read-only — and open already filled in.
      profileUrl={profileUrlFor("ability")}
    />
  );

  /** What can be read from the loaded documents: summary, analysis, costs, the paper itself. */
  const readings =
    reports.length > 0 ? (
      <>
        {/* WHICH DOCUMENT THE READINGS ARE ABOUT.
            Only when both kinds are loaded — one document
            needs no chooser, and a picker over a single
            subject is furniture. */}
        {bothKinds && (
          <>
            <span className="lgr-reading-pick">
              {(
                [
                  ["credit", "חיווי אשראי"],
                  ["bank", "תדפיס משכנתא"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  className="lgr-reading-opt"
                  data-on={reading === k || undefined}
                  onClick={() => setReading(k)}
                >
                  {label}
                </button>
              ))}
            </span>
            <span className="lgr-receipt-sep" aria-hidden />
          </>
        )}
        <ReadGroup on={v105}>
        <Btn
          className="lgr-btn lgr-btn-sm"
          data-tone="violet"
          data-role="read"
          onClick={() => setShowClient(true)}
          title={
            reading === "bank"
              ? "עמוד אחד להראות ללקוח — מה יש לו, כמה זה עולה בחודש, ומה יעלה לסלק"
              : "עמוד אחד להראות ללקוח — מה יש לו, כמה זה עולה בחודש, ומה לשים לב אליו"
          }
        >
          <UserFocus size={18} weight="duotone" />
          סיכום ללקוח
        </Btn>
        <Btn
          className="lgr-btn lgr-btn-sm"
          data-tone="teal"
          data-role="read"
          onClick={() => setShowAnalysis(true)}
          title={
            reading === "bank"
              ? "ניתוח המשכנתא — תמהיל, עמלות יציאה, שינויי ריבית וכדאיות מיחזור"
              : "ניתוח מלא של חיווי האשראי — פיגורים, הליכים, חשיפות וסיכונים"
          }
        >
          <Stethoscope size={18} weight="duotone" />
          {reading === "bank" ? "ניתוח משכנתא" : "ניתוח חיווי"}
        </Btn>
        {v105 && ((reading === "credit" && creditReports.length > 0) || (reading === "bank" && !!statement)) && (
          <Btn
            className="lgr-btn lgr-btn-sm"
            data-tone="amber"
            data-role="read"
            onClick={() => setShowCost(true)}
            title={reading === "bank" ? "כל מסלולי המשכנתא בתדפיס — כמה כל אחד יעלה עד הסוף, בריבית ובהצמדה" : "כל המשכנתאות וההלוואות בדוח — כמה כל אחת תעלה עד הסוף, בריבית ובהצמדה"}
          >
            <ChartBar size={18} weight="duotone" />
            מפת עלויות
          </Btn>
        )}
        <Btn
          className="lgr-btn lgr-btn-sm"
          data-tone="red"
          data-role="read"
          onClick={() => {
            setDocAt(0);
            setShowDoc(true);
          }}
          disabled={!reports.some((r) => r.file)}
          title={
            reports.some((r) => r.file)
              ? "צפייה במסמך המקורי"
              : "המסמך אינו זמין בהפעלה הזו"
          }
        >
          <FilePdf size={18} weight="duotone" />
          צפייה במסמך
        </Btn>
        </ReadGroup>
      </>
    ) : null;

  /** The table. `slot` puts its controls in a bar of the board's own (CREDIS). */
  const ledger = (slot?: HTMLElement | null) => (
    <Ledger
      loans={loans}
      paths={PATHS}
      annualInflation={typed}
      annualDiscount={annualDiscount}
      baseline={baseline}
      // The master is the same mix a dropped report belongs to — what
      // the client owes today. Allocation by percentage is a thing you
      // do to a proposal, so both gates read off the one flag.
      isBase={isPrimaryMix}
      master={master?.loans ?? null}
      repays={activeMix?.repays}
      clear={!!autoMix}
      liens={autoMix === "bounds"}
      target={activeMix?.target_amount ?? null}
      onTarget={setTarget}
      onChange={setLoans}
      onSchedule={(l) => setSchedFor(l)}
      slot={slot}
      tools={
        v105 ? (
          <div className="v5-sheet-tools">
            <span className="v5-join" role="group" aria-label="פעולות על התמהיל">
              {mixTools}
            </span>
            <span className="v5-join v5-excel">{excelKey}</span>
          </div>
        ) : undefined
      }
    />
  );

  /** CREDIS: today is always the deep colour and the mix built from it
   *  the accent, whichever side of the pair each is on. */
  const kinOf = (m: Mix | null | undefined, active: boolean): Kin =>
    m && master && m.id === master.id ? "old" : active || isPrimaryMix ? "new" : "alt";
  /** השוואת תמהילים, the timeline and the card list: read under the table, or as views of their own (CREDIS). */
  /** The forecast the comparison stands on, and the list its other mix is chosen from. */
  const compareSource =
    econMode === "forecast" && activeForecast ? (
      <button type="button" className="lgr-econ-src" onClick={() => setForecastOpen(true)} title="מקור התחזית">
        {design ? activeForecast.label.replace(" · ", " ") : activeForecast.label}
      </button>
    ) : (
      <span className="lgr-econ-src" data-state="loading">
        {design ? "ללא תחזית, אינפלציה " : "ללא תחזית · אינפלציה "}
        {annualInflation}%
      </span>
    );
  const compareControl =
    list.length > 1 ? (
      <div style={{ minWidth: 208 }}>
        <Select
          variant="input"
          value={compareTarget ? compareTarget.id : ""}
          onChange={(v) => setCompareMixId(v ? String(v) : "")}
          placeholder="בחרו תמהיל להשוואה…"
          options={[
            { value: "", label: "ללא השוואה" },
            ...list
              .filter((m) => m.id !== activeMixId)
              .map((m) => ({ value: m.id, label: nameOf(m) })),
          ]}
          ariaLabel="תמהיל להשוואה"
        />
      </div>
    ) : null;
  /** CREDIS: a list over each column of the comparison. The one pressed changes and the other stays; the original is always the first. */
  const pairOf = (side: "was" | "now") => {
    if (!compareTarget || !activeMix) return null;
    const [first, second] = isPrimaryMix ? [activeMix, compareTarget] : [compareTarget, activeMix];
    const [mine, other] = side === "was" ? [first, second] : [second, first];
    const choose = (id: string) => {
      if (!id) return setCompareMixId("");
      const [a, b] = side === "was" ? [id, other.id] : [other.id, id];
      const [was, now] = b === master?.id ? [b, a] : [a, b];
      // (The original stays the open tab where it is one of the two: opening another tab from under the reader moved the whole board.)
      const open = isPrimaryMix && was === master?.id ? was : now;
      if (open !== activeMixId) pairSet.current = true;
      setActiveMixId(open);
      setCompareMixId(open === was ? now : was);
    };
    return (
      <Select
        variant="input"
        value={mine.id}
        onChange={(v) => choose(String(v))}
        options={[...(side === "was" ? [{ value: "", label: "ללא השוואה" }] : []), ...list.filter((m) => m.id !== other.id).map((m) => ({ value: m.id, label: nameOf(m) }))]}
        ariaLabel={side === "was" ? "התמהיל הראשון בהשוואה" : "התמהיל השני בהשוואה"}
      />
    );
  };
  const comparison = design ? (
    <CredisCompare
      activeMixId={activeMixId}
      mixes={named}
      assume={econ}
      discountRate={annualDiscount}
      compareMixId={compareTarget ? compareTarget.id : ""}
      onDuplicate={duplicateMix}
      onShare={setSharePair}
      turned={isPrimaryMix}
      source={compareSource}
      control={compareControl}
      heads={{ was: pairOf("was"), now: pairOf("now") }}
    />
  ) : (
    <Compare
      activeMixId={activeMixId}
      mixes={named}
      annualInflation={econ}
      discountRate={annualDiscount}
      compareMixId={compareTarget ? compareTarget.id : ""}
      onDuplicate={duplicateMix}
      onShare={setSharePair}
      source={compareSource}
      control={compareControl}
    />
  );

  const timeline = design ? (
    <CredisYears
      mix={{ name: activeMix ? nameOf(activeMix) : "", kin: kinOf(activeMix, true), loans: owed }}
      other={chartCompare ? { ...chartCompare, kin: kinOf(compareTarget, false) } : null}
      until={pairEnd(activeMix, compareTarget)}
      assume={econ}
      isBase={isPrimaryMix}
    />
  ) : (
    <Charts
      loans={owed}
      annualInflation={econ}
      isBase={isPrimaryMix}
      name={activeMix ? nameOf(activeMix) : undefined}
      compare={chartCompare}
      variant={variant}
    />
  );

  const Cards = design ? CardsPanel : CardsPanelClassic;
  const Duplicate = design ? DuplicateMasterModal : DuplicateMasterClassic;
  const cardList = (
    <Cards
      items={cards}
      onBoard={cardsOnBoard}
      onToggle={toggleCard}
      multiDoc={reports.filter((r) => r.report).length > 1}
    />
  );

  /** What the client pays a month today, by the same reading as the rail's. */
  const masterOwed = useMemo(() => owedOnly(master?.loans ?? []), [master]);
  const masterMonthly = useMemo(
    () => masterOwed.reduce((t, l) => t + Math.round(boardMonthly(l, todayPayment(priceLoan(l, typed)))), 0),
    [masterOwed, typed]
  );
  /** Copy a mix that may not be the one on screen: bring it up first (dupFor). */
  const duplicateById = (id: string) => {
    if (id === activeMixId) return duplicateMix();
    setActiveMixId(id);
    setDupFor(id);
  };

  // The board's cursors reach its dialogs too, which hang on <body> (cursor.css).
  // Marked on the document, not found with html:has(): that test ran again, over
  // the whole page, on every element added or removed anywhere.
  useEffect(() => {
    if (!variant) return;
    const { dataset } = document.documentElement;
    dataset.v = variant;
    return () => {
      delete dataset.v;
    };
  }, [variant]);

  /* ----------------------------------------------------------------- ui */
  /* ------------------------------------------------- the questions' answers */
  const mergeAnswer = (yes: boolean) => {
    if (!askMerge) return;
    const s = askMerge.summary;
    setAskMerge(null);
    if (yes) return applyImport(s, true);
    track("import", {
      ok: false,
      kind: s.kind,
      file_name: s.fileName,
      client_name: s.clientName || undefined,
      error: "client-mismatch-declined",
    });
    // said no: nothing went wrong
    flash4s(design ? { kind: "note", text: "הייבוא בוטל — המסמך לא נוסף לתמהיל" } : { kind: "err", text: "הייבוא בוטל — המסמך לא אוחד לבורד" });
  };
  const leaveNow = () => {
    const to = askLeave?.to;
    setAskLeave(null);
    router.push(to ?? base);
  };
  const clearNow = () => {
    setAskClear(false);
    window.setTimeout(() => {
      (design ? clearBoard : clearImport)();
      flash4s({ kind: "ok", text: "הדוח נמחק" });
    }, 170);
  };
  const proposals = Math.max(0, (mixes?.length ?? 0) - 1);
  /** The same three questions, for CREDIS's own window (app/aa111test/ui/Question). */
  const asked: Asked | null = !design
    ? null
    : askMerge
      ? {
          id: `merge-${askMerge.summary.fileName}`,
          title: "המסמך על שם מישהו אחר",
          body: "לאחד את החובות לתמהיל של בני זוג?",
          pair: [
            { note: "בתמהיל", name: askMerge.held.join(", ") || "לקוח אחר" },
            { note: "במסמך שנוסף", name: askMerge.summary.clientName || "ללא שם" },
          ],
          yes: "איחוד לתמהיל משותף",
          no: "ביטול הייבוא",
          weight: "go",
          onYes: () => mergeAnswer(true),
          onNo: () => mergeAnswer(false),
        }
      : askLeave
        ? {
            id: "leave",
            title: "יש שינויים שלא נשמרו",
            body: askLeave.to ? (
              <>
                לעבור אל <b>{askLeave.name}</b> בלי לשמור את <b>{lead?.name || "התמהיל הנוכחי"}</b>?
              </>
            ) : (
              <>
                לצאת בלי לשמור את <b>{lead?.name || "התמהיל הנוכחי"}</b>?
              </>
            ),
            yes: "יציאה בלי לשמור",
            no: "חזרה לתמהיל",
            weight: "lose",
            onYes: leaveNow,
            onNo: () => setAskLeave(null),
          }
        : askClear
          ? {
              id: "clear",
              title: "האם אתה בטוח שברצונך למחוק את הדוח?",
              body: (
                <>
                  {(master?.loans ?? loans).length} השורות {reports.length > 1 ? "מהדוחות" : "מהדוח"}
                  {reports.some((r) => r.clientName) && (
                    <>
                      {" "}
                      של <b>{Array.from(new Set(reports.map((r) => r.clientName).filter(Boolean))).join(" ו־")}</b>
                    </>
                  )}
                  {proposals === 1 ? " והתמהיל שנבנה" : proposals > 1 ? ` ו־${proposals} התמהילים שנבנו` : ""} יימחקו.
                </>
              ),
              yes: "מחיקת הדוח",
              no: "ביטול",
              weight: "delete",
              icon: <Trash size={18} weight="bold" />,
              onYes: clearNow,
              onNo: closeClear,
            }
          : null;

  // the optimizer's rates are asked for as soon as there is something to price, not when it opens
  const priced = design && master && master.loans.length ? master.loans : null;
  useEffect(() => {
    if (!priced) return;
    void import("@/app/aa115test/lib/rates").then((m) => m.warm(priced));
    // and the graphs' code, so that their view opens drawn and not blank
    void import("@/app/aa115test/ui/Years");
  }, [priced]);

  return (
    <Signed.Provider value={design ? brand : null}>
    <div className="lgr-root" dir="rtl" data-v={variant} data-sheet={autoMix ? "clear" : undefined} data-board={autoMix === "bounds" ? "v111" : undefined} data-design={design}>
      {design ? (
        <CredisBoard
          brand={brand}
          tools={toolSwitch}
          lead={leadControl}
          save={tool === "mix" && !hideLead ? <SaveButton dirty={dirty} saving={saving} justSaved={justSaved} canSave={!!lead} onSave={save} /> : null}
          other={tool === "reverse" ? reverseTool : tool === "ability" ? abilityTool : null}
          ready={mixes !== null}
          blank={!reports.length && (mixes === null ? !lead : list.length < 2 && !owed.some((l) => Number(l.amount) > 0))}
          client={clientOnBoard}
          reports={reports}
          readings={readings}
          onImport={enqueueImport}
          importing={queued > 0}
          onReset={() => setAskClear(true)}
          onOpenDoc={(i) => {
            setDocAt(i);
            setShowDoc(true);
          }}
          mixes={list.map((m) => ({ id: m.id, name: m.mix_name, rows: m.loans.length, base: m.id === master?.id }))}
          activeId={activeMixId}
          masterId={master?.id ?? null}
          onPick={setActiveMixId}
          onRename={(id, name) => setMixes((prev) => (prev ?? []).map((m) => (m.id === id ? { ...m, mix_name: name } : m)))}
          onDuplicate={duplicateById}
          onDelete={deleteMix}
          onAdd={addMix}
          onOptimize={() => optimizer.current?.open()}
          canOptimize={canAutoMix}
          rows={owed}
          today={isPrimaryMix ? null : masterOwed}
          repays={activeMix?.repays}
          todayMonthly={masterMonthly}
          totals={totals}
          inflation={annualInflation}
          onInflation={setAnnualInflation}
          discount={annualDiscount}
          onDiscount={(v) => {
            discountTouched.current = true;
            setAnnualDiscount(v);
          }}
          forecast={{
            on: econMode === "forecast",
            label: !forecastState ? "טוען…" : activeForecast ? activeForecast.label.replace(" · ", " ") : "לא זמינה",
            onToggle: (on) => setEconMode(on ? "forecast" : "flat"),
            onOpen: SAVED_FORECASTS_ENABLED && forecastState ? () => setForecastOpen(true) : undefined,
          }}
          table={ledger}
          asked={asked}
          notice={toast}
          onNotice={dropToast}
          comparison={comparison}
          timeline={timeline}
          cards={master && cards.length > 0 ? cardList : null}
          cardCount={cards.length}
        />
      ) : (
      <>
      {/* --------------------------------------- 1. the shell, then the title */}
      {/* The chrome belongs to the application, not to the sheet: a full-bleed
          bar fastened to the top of the document, ruled off the canvas by a
          hairline. It scrolls away with the page — rule 5 holds, nothing on
          this surface sticks. Inside, the row still reads brand → tools →
          client — the two constants bracketing the thing you switch — aligned
          to the same 1300px column as the page. */}
      <motion.header {...enter(0)} className="lgr-shell">
        <nav className="lgr-nav" aria-label="ניווט ראשי">
          {/* The mark, at the start of the bar. It is the only thing on this
              page that is allowed to be shiny — an app's own emblem is the
              one place a gloss is a signature rather than decoration. */}
          <div className="lgr-brand">
            {brand ?? (
              <>
                <Logo size={34} />
                <span className="lgr-brand-name">מורגי</span>
              </>
            )}
          </div>

          {toolSwitch}

          <div className="lgr-nav-end">
            {leadControl}
          </div>
        </nav>
      </motion.header>

      <div className="mx-auto w-full max-w-[1300px] px-4 py-4 md:px-6 md:py-6">
        {/* ----------------------------------------------------- 1. the masthead */}
        {/* THE PAGE'S NAME, AND THE ONE ACTION THAT COMMITS IT.

            It briefly also carried אינפלציה שנתית and השוואה לתמהיל, and they
            were homeless there. A control belongs beside the thing it changes:
            the inflation rate is the assumption every figure in the read-out is
            computed under, so it is a cell IN the read-out; the comparison
            picker chooses the subject of השוואת תמהילים, so it is in that
            section's header. Parked up here they were two form controls floating
            in a title bar, and the comparison one asked you to remember a choice
            made 1,200px above the thing it governed.

            What is left is a masthead: the name at the start, the commit at the
            end, nothing in between. The title stays OUTSIDE the view swap —
            keyed, but deliberately not inside an AnimatePresence, because
            mode="wait" would hold the old word for its exit and leave the row
            titleless for a third of a second. Only the mix can be dirty, so only
            the mix shows a save; the row keeps its height either way, so nothing
            under it moves. */}
        <div className="lgr-masthead">
          <motion.h1
            key={tool}
            className="lgr-masthead-title"
            initial={{ opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
          >
            {tool === "mix" ? (brand ? "תמהילים" : "סימולטור תמהילים") : tool === "reverse" ? "משכנתא הפוכה" : "משכנתא חדשה"}
          </motion.h1>

          <AnimatePresence initial={false}>
            {tool === "mix" && !hideLead && (
              <motion.div
                key="mix-controls"
                className="lgr-masthead-tools"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              >
                <SaveButton dirty={dirty} saving={saving} justSaved={justSaved} canSave={!!lead} onSave={save} />
              </motion.div>
            )}
            {tool === "mix" && mixPdf && activeMix && (
              <motion.div
                key="mix-pdf"
                className="lgr-masthead-tools"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.16, ease: [0.2, 0, 0, 1] }}
              >
                <MixPdf
                  mix={{ id: activeMix.id, name: activeMix.mix_name, isBase: isPrimaryMix }}
                  loans={owed}
                  // the assumptions of the comparison and the charts: the life-long
                  // figures of a document are the ones those views quote
                  assume={econ}
                  ready={econMode === "flat" || !!forecastState}
                  client={clientOnBoard}
                  papers={paperNames}
                  notify={(kind, text) => flash4s({ kind, text })}
                />
              </motion.div>
            )}
          </AnimatePresence>
          {mixPdf && <LeadPlate />}
        </div>

        {/* THE STAGE. A floor under the view change: while mode="wait" holds
            the gap between an exit and an entry, the page would otherwise
            collapse to the masthead — the scrollbar vanishes, the centred
            column re-seats itself, and the whole UI appears to lurch. The
            stage keeps the document's height through the swap, and the
            scroll-to-top happens inside the gap, when there is nothing on
            stage to see it. */}
        <div className="lgr-stage">
        <AnimatePresence mode="wait" initial={false}>
        {tool === "reverse" ? (
          <motion.div key="reverse" {...viewIn(dir)}>
            {reverseTool}
          </motion.div>
        ) : tool === "ability" ? (
          <motion.div key="ability" {...viewIn(dir)}>
            {abilityTool}
          </motion.div>
        ) : (
        <motion.div key="mix" {...viewIn(dir)}>

        {/* ------------------------------------------ 2. the workbench: one object */}
        {/* ONE INSTRUMENT, FROM THE FIGURES TO THE LAST ROW.
            This was four cards in a column — a console, an intake bay, a tray
            holding two loose buttons, and a tab strip welded to the table — each
            with its own outline, its own shadow, and 24px of canvas between
            them. Four outlines is four objects, and not one of them was the
            instrument; the instrument was the thing they added up to.

            So they are bands inside a single card now, divided by the same
            hairline the ledger already divides its own rows with. Reading down:
            what the mix costs → what you can put into it → which mix, and what
            you can do to it → the rows themselves. The tray is gone; its two
            buttons had nowhere to live except beside the actions they belong
            with, on the strip that names the mix they act on.

            One shadow for the whole object, and the quiet one — a card this tall
            wearing the console's raised shadow would read as a slab lying on the
            page rather than as the page's working surface. */}
        <motion.section {...enter(1)} className="lgr-workbench mb-5">
          <div className="lgr-rail">
            <div className="lgr-rail-cells">
              {RAIL.map((f) => {
                const value = totals[f.key];
                return (
                  <div key={f.key} className="lgr-rail-cell" data-hero={f.hero || undefined}>
                    <span className="lgr-rail-label">{f.label}</span>
                    {railEmpty ? (
                      <span className="lgr-rail-value" data-empty="true">
                        —
                      </span>
                    ) : (
                      <span className="lgr-rail-value">
                        <span className="lgr-cur">₪</span>
                        <NumberFlow
                          value={Math.round(value)}
                          locales="he-IL"
                          spinTiming={COUNT_UP}
                          transformTiming={COUNT_UP}
                        />
                      </span>
                    )}
                  </div>
                );
              })}

              {/* החזר לשקל — THE ONE FIGURE THAT SAYS WHETHER THE MIX IS GOOD.
                  The three beside it are sizes: how much a month, how much
                  borrowed, how much interest — all of which grow with the
                  mortgage and none of which can be judged without knowing the
                  other two. This one is the quotient, so it reads on its own
                  and it reads ACROSS mixes: 1.42 against 1.61 is the whole
                  comparison, at any scale.

                  Deliberately not the hero and deliberately not loud: it takes
                  the satellites' size, in the same words the export's masthead
                  and the comparison's last row use. And no caption under it —
                  the cell is 53px by design, which is a label and a figure and
                  nothing else, and growing the band to explain a term every
                  advisor says out loud would cost the whole page 13px. The
                  arithmetic is on the hover instead. */}
              <div
                className="lgr-rail-cell"
                title={
                  "סך כל התשלומים לאורך חיי התמהיל, חלקי הקרן שנפרעת — כמה ישולם בפועל על כל שקל שנלווה" +
                  (totals.unpriced
                    ? `\nאינו כולל ${totals.unpriced === 1 ? "שורה אחת ללא תקופה" : `${totals.unpriced} שורות ללא תקופה`} — חוב ללא לוח סילוקין אינו משלם דבר, וספירתו במכנה הייתה משפרת את היחס`
                    : "")
                }
              >
                <span className="lgr-rail-label">החזר לשקל</span>
                {/* Also em-dash when nothing in the mix amortizes — a board of
                    debts with no term has a balance and no repayment, and
                    ₪0.00 there would read as "this mix costs nothing". */}
                {railEmpty || !totals.perShekel ? (
                  <span className="lgr-rail-value" data-empty="true">
                    —
                  </span>
                ) : (
                  <span className="lgr-rail-value">
                    <span className="lgr-cur">₪</span>
                    <NumberFlow
                      value={totals.perShekel}
                      locales="he-IL"
                      format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                      spinTiming={COUNT_UP}
                      transformTiming={COUNT_UP}
                    />
                  </span>
                )}
              </div>

              <div className="lgr-rail-cell">
                <span className="lgr-rail-label">הרכב לפי מסלול</span>
                {trackSegs.length ? (
                  <>
                    {/* A real segmented bar: one block per track, in the two
                        identity colours' own ramp, hairline-separated so a 4%
                        slice is still a slice. Hover dims the rest. */}
                    <div className="lgr-rail-strip" dir="ltr">
                      {trackSegs.map((s) => (
                        <span
                          key={s.id}
                          style={{ width: `${s.pct}%`, background: TRACK_HEX[s.id] }}
                          title={`${PATH_LABEL[s.id]} · ${Math.round(s.pct)}%`}
                        />
                      ))}
                    </div>
                    {/* The legend names what the bar is made of, and the bar is
                        made of tracks — so the legend is tracks. The family
                        split has its own two chips in the totals row and its own
                        two cards under the charts; stating it here as well,
                        against a bar that is not showing it, is how a reader
                        ends up believing the segments are families. */}
                    <div className="lgr-rail-legend">
                      {(v105 ? trackSegs : trackSegs.slice(0, 3)).map((s) => (
                        <span key={s.id} className="inline-flex items-center gap-1.5">
                          <span className="lgr-dot" style={{ background: TRACK_HEX[s.id] }} />
                          {PATH_LABEL[s.id]}
                          <b>{Math.round(s.pct)}%</b>
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  <span className="lgr-rail-hint">הזינו סכומים כדי לראות תוצאות</span>
                )}
              </div>
            </div>

            {/* THE ASSUMPTION, IN THE BAND IT GOVERNS.
                Every figure to the right of this rule is computed at this rate —
                the הצמדה on an indexed track, and therefore החזר חודשי, סה"כ
                ריבית and every payment in the ledger. Sitting in a title bar it
                was a form control with no subject; sitting here it takes the
                rail's own anatomy — label above, value below — and reads as what
                it is: the one cell of the read-out you are allowed to type in.
                Ruled off rather than spaced off, because an input among outputs
                needs the seam stated. */}
            <label className="lgr-rail-assume" title="שיעור האינפלציה השנתי שלפיו מחושבת ההצמדה בשורות התמהיל">
              <span className="lgr-rail-label">אינפלציה שנתית</span>
              <span className="lgr-rail-assume-well">
                <input
                  type="number"
                  step="0.1"
                  value={annualInflation}
                  onChange={(e) => setAnnualInflation(parseFloat(e.target.value) || 0)}
                  onFocus={(e) => e.currentTarget.select()}
                  className="lgr-rail-assume-in"
                  aria-label="אינפלציה שנתית באחוזים"
                />
                <span className="lgr-rail-assume-unit">%</span>
              </span>
            </label>

            {/* THE FORECAST, FOR THE VIEWS THAT LOOK DOWN THE YEARS. The rows
                above price what is typed; לוח סילוקין מאוחד, the charts and the
                comparison price the BoI curves (directive 451 — prime and
                anchors move, CPI runs month by month) unless this is off. The
                source chip opens what the curves say. */}
            <div className="lgr-rail-assume" style={{ cursor: "default" }}>
              <span className="lgr-rail-label">תחזית ריבית ואינפלציה</span>
              <span className="lgr-econ">
                <span className="lgr-econ-seg" role="group" aria-label="תחזית ללוח המאוחד, לגרפים ולהשוואה">
                  <button
                    type="button"
                    aria-pressed={econMode === "forecast"}
                    onClick={() => setEconMode("forecast")}
                    title="לוח סילוקין מאוחד, גרפים והשוואה לפי תחזית בנק ישראל (הוראה 451)"
                  >
                    פעילה
                  </button>
                  <button
                    type="button"
                    aria-pressed={econMode === "flat"}
                    onClick={() => setEconMode("flat")}
                    title="לוח סילוקין מאוחד, גרפים והשוואה לפי הנתונים שהוזנו בשורות"
                  >
                    כבויה
                  </button>
                </span>
                {econMode === "forecast" && (
                  <button
                    type="button"
                    className="lgr-econ-src"
                    data-state={!forecastState ? "loading" : undefined}
                    // Read-only while saved curves are off: it names the curve
                    // the board prices on, and there is nothing to choose.
                    disabled={!SAVED_FORECASTS_ENABLED}
                    onClick={() => SAVED_FORECASTS_ENABLED && forecastState && setForecastOpen(true)}
                    title={SAVED_FORECASTS_ENABLED ? "פרטי התחזית" : undefined}
                  >
                    {!forecastState ? "טוען…" : activeForecast ? activeForecast.label : "לא זמינה"}
                  </button>
                )}
              </span>
            </div>

            {/* The second assumption, beside the first because it is the same
                kind of thing: a number the advisor supplies that the read-out
                depends on. אינפלציה prices the indexed rows; שיעור היוון prices
                every row's ע.נ.נ — it is what "worth" is measured against, and
                with no rate stated the column would be an opinion with the
                opinion hidden. Seeded from Bank of Israel, then it is theirs. */}
            <label
              className="lgr-rail-assume"
              title="שיעור ההיוון שלפיו מחושב ע.נ.נ — הערך הנוכחי של התשלומים מול יתרת הקרן"
            >
              <span className="lgr-rail-label">שיעור היוון</span>
              <span className="lgr-rail-assume-well">
                <input
                  type="number"
                  step="0.1"
                  value={annualDiscount}
                  onChange={(e) => {
                    discountTouched.current = true;
                    setAnnualDiscount(parseFloat(e.target.value) || 0);
                  }}
                  onFocus={(e) => e.currentTarget.select()}
                  className="lgr-rail-assume-in"
                  aria-label="שיעור היוון שנתי באחוזים"
                />
                <span className="lgr-rail-assume-unit">%</span>
              </span>
            </label>
          </div>

          {/* -------------------------------------------------- the intake band */}
          {/* THE BAY BELONGS TO THE BASE MIX ONLY — a scenario you invented has
              nothing to import into. It used to float beside a tray of buttons
              on its own band of canvas; it is a slot cut into the instrument
              now, on the instrument's own ground, which is what a place-a-
              document-here actually is.

              It still leaves properly, taking its own height down with it so the
              rows below travel rather than teleport. `initial={false}` keeps
              this out of the page-load sequence — the workbench's own rise
              already handles the first appearance, and this should only ever
              fire on a tab you chose. */}
          <AnimatePresence initial={false}>
            {activeMixId && isPrimaryMix && (
              <motion.div
                key="bay"
                className="overflow-hidden"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0, transition: collapseOut }}
                transition={collapse}
              >
                <div className="lgr-wb-intake">
                  <Bay
                    mixId={activeMixId}
                    reports={reports}
                    onBoard={loans}
                    onImport={enqueueImport}
                    onClear={() => setAskClear(true)}
                    shelf={!!autoMix}
                    onOpen={(i) => {
                      setDocAt(i);
                      setShowDoc(true);
                    }}
                    // The three readings of the loaded document, on the
                    // document's own receipt. A credit report and a bank
                    // statement are alternatives — only one is ever loaded — so
                    // this is one set of tiles whose wording follows whichever
                    // arrived, not two duplicated blocks.
                    readings={readings}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

        {/* -------------------------------------------------------- mix tabs */}
        {/* WHICH MIX, AND WHAT YOU DO TO IT — one band, two clusters.
            The selector was already welded to the board it governs. What is new
            is the far side: לוח סילוקין מאוחד and שכפל תמהיל used to sit in a
            tray of their own, one band up, with nothing but canvas tying them to
            the mix they act on. They are actions on the named mix, so they are
            on the strip that names it, next to the other three. */}
        <div className={v105 ? "v5-tabs" : "lgr-tabs"} role={v105 ? "tablist" : undefined} aria-label={v105 ? "תמהילים" : undefined}>
          {list.map((m) => (
            <div key={m.id} className="relative">
              <div
                className={v105 ? "v5-tab" : "lgr-tab"}
                data-on={m.id === activeMixId}
                // the original — read off the client's documents — wears its own ink
                data-base={v105 && master?.id === m.id ? "" : undefined}
                role={v105 ? "tab" : undefined}
                aria-selected={v105 ? m.id === activeMixId : undefined}
                tabIndex={v105 ? 0 : undefined}
                onKeyDown={
                  v105
                    ? (e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setActiveMixId(m.id);
                        } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                          // RTL: left is the next tab
                          e.preventDefault();
                          const idx = list.findIndex((x) => x.id === m.id);
                          const next = list[(idx + (e.key === "ArrowLeft" ? 1 : -1) + list.length) % list.length];
                          setActiveMixId(next.id);
                          (e.currentTarget.parentElement?.parentElement?.querySelectorAll<HTMLElement>(".v5-tab")[list.indexOf(next)])?.focus();
                        }
                      }
                    : undefined
                }
                onDoubleClick={v105 ? () => setEditingId(m.id) : undefined}
                // a right-click opens the same menu as the ⋯ button
                onContextMenu={
                  v105
                    ? (e) => {
                        e.preventDefault();
                        setMenuFor(m.id);
                      }
                    : undefined
                }
                title={v105 ? "לחיצה כפולה לשינוי שם · קליק ימני לפעולות" : undefined}
                onClick={() => setActiveMixId(m.id)}
              >
                {editingId === m.id ? (
                  <input
                    autoFocus
                    value={m.mix_name}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      setMixes((prev) =>
                        (prev ?? []).map((x) => (x.id === m.id ? { ...x, mix_name: e.target.value } : x))
                      )
                    }
                    onBlur={() => setEditingId(null)}
                    onKeyDown={(e) => e.key === "Enter" && setEditingId(null)}
                    className="w-[130px] rounded border-0 bg-white/95 px-1 text-[12.5px] text-[var(--ink)] outline-none"
                  />
                ) : (
                  <>
                    {v105 ? (
                      <>
                        <span className="lgr-tab-name" title={m.mix_name}>
                          {m.mix_name}
                        </span>
                        <span className="v5-tab-n" title={`${m.loans.length} שורות`}>{m.loans.length}</span>
                      </>
                    ) : (
                      <>
                        {m.is_base && (
                          <span
                            className="lgr-dot"
                            style={{ background: m.id === activeMixId ? "#fff" : "var(--primary)" }}
                          />
                        )}
                        <span className="lgr-tab-name" title={m.mix_name}>
                          {m.mix_name}
                        </span>
                        <span className="lgr-fig text-[10.5px] opacity-55">{m.loans.length}</span>
                      </>
                    )}
                  </>
                )}
                <button
                  className="lgr-tab-x"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuFor(menuFor === m.id ? null : m.id);
                  }}
                  aria-label="פעולות תמהיל"
                >
                  <DotsThree size={15} weight="bold" />
                </button>
              </div>

              <AnimatePresence>
                {menuFor === m.id && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setMenuFor(null)} />
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="lgr-card absolute z-50 mt-1 w-36 overflow-hidden p-1"
                      style={{ insetInlineStart: 0, boxShadow: "var(--shadow-lift)" }}
                    >
                      <Btn
                        className="lgr-btn lgr-btn-ghost lgr-btn-sm w-full !justify-start"
                        onClick={() => {
                          setEditingId(m.id);
                          setMenuFor(null);
                        }}
                      >
                        <PencilSimple size={13} />
                        שינוי שם
                      </Btn>
                      {v105 && (
                        <Btn
                          className="lgr-btn lgr-btn-ghost lgr-btn-sm w-full !justify-start"
                          onClick={() => {
                            setMenuFor(null);
                            if (m.id === activeMixId) duplicateMix();
                            else {
                              setActiveMixId(m.id);
                              setDupFor(m.id);
                            }
                          }}
                        >
                          <Copy size={13} />
                          שכפל תמהיל
                        </Btn>
                      )}
                      <Btn
                        className="lgr-btn lgr-btn-ghost lgr-btn-sm w-full !justify-start"
                        style={{ color: m.is_base ? "var(--lgr-4)" : "var(--neg)" }}
                        disabled={m.is_base}
                        onClick={() => deleteMix(m.id)}
                      >
                        <Trash size={13} />
                        {m.is_base ? "תמהיל בסיס" : "מחיקה"}
                      </Btn>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          ))}

          <Btn className={v105 ? "v5-tab-add" : "lgr-btn lgr-btn-sm"} onClick={addMix}>
            <Plus size={13} weight="bold" />
            {v105 ? "תמהיל חדש" : "תמהיל"}
          </Btn>

          {autoMix && (
            <Btn
              className="v5-tab-auto"
              onClick={() => optimizer.current?.open()}
              disabled={!canAutoMix}
              title={canAutoMix ? "בניית תמהיל מיטבי מנתוני הדוח, לפי מטרה" : "גררו דוח אשראי או תדפיס משכנתא קודם"}
            >
              <Target size={14} weight="bold" />
              תמהיל אופטימלי
            </Btn>
          )}

          {/* WHAT YOU DO TO THE MIX, on the strip that names it.
              It briefly carried six buttons about two different subjects, and a
              dropped report pushed the strip onto a second row — a floating band
              of controls under the tabs, which is the exact shape this redesign
              set out to remove. The three that read the DOCUMENT moved to the
              document's own receipt in the band above. What is left is three
              actions on the named mix, which is inside what a person can hold at
              one decision point. */}
          {!v105 && (
          <div className="lgr-strip-acts">
              <div className="lgr-act-group">{mixTools}{excelKey}</div>
          </div>
          )}
        </div>

        {/* The import flash marks the rows that just arrived. It was a 3px ring
            drawn OUTSIDE the board, which had a card edge of its own to sit
            against; inside the workbench that ring would be sitting on the card
            it is inside. Inset, it lands on the band's own inner edge. */}
        <div
          ref={boardRef}
          className="lgr-board transition-shadow duration-500"
          style={flash ? { boxShadow: "inset 0 0 0 2px var(--primary-tint-2)" } : undefined}
        >
          {mixes === null ? (
            <div className="lgr-card overflow-hidden">
              <div className="lgr-head">
                <div className="lgr-skel h-4 w-32" />
              </div>
              <div className="flex flex-col gap-2 p-3">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="lgr-skel h-8 w-full" style={{ opacity: 1 - i * 0.16 }} />
                ))}
              </div>
            </div>
          ) : (
            activeMix && (
              ledger()
            )
          )}
        </div>
        </motion.section>

        {/* --------------------------------------------- 3. the verdict, below */}
        {/* THE COMPARISON COMES BEFORE THE CHARTS.
            It used to run last, under two ECharts canvases, which put the one
            question an advisor is in this tool to answer — is this proposal
            better than that one — at the bottom of a 2,300px page. The charts
            describe the mix you are looking at; the comparison judges it against
            the alternative. Judgement first, description after.

            Its picker lives in its own header now. The old "ערך שלילי = התמהיל
            הנוכחי זול יותר" caption is gone with it: a legend that teaches you to
            decode a minus sign is a legend the column should not have needed.
            Every difference states its direction in a word, an arrow and a
            colour instead. */}
        <motion.div {...enter(2)}>
          {comparison}
        </motion.div>

        {/* ------------------------------------------------------- the charts */}
        {/* What the mix LOOKS like rather than what it is or how it scores. Last,
            and keeping its own outline: this is the only place on the page where
            one card ends and another begins. */}
        <motion.div {...enter(3)} className="mt-5">
          {/* The master answers one question — what does the client pay, and
              how does it move — so it draws the payment alone. A proposal is
              judged on four. */}
          {timeline}
        </motion.div>

        {/* ------------------------------------------------- כרטיסי אשראי */}
        {/* Under the charts, because it is a decision about the master's rows
            rather than a reading of the mix: which card debts are loans. */}
        {master && cards.length > 0 && (
          <motion.div {...enter(4)} className="mt-5">
            {cardList}
          </motion.div>
        )}
        </motion.div>
        )}
        </AnimatePresence>
        </div>
      </div>
      </>
      )}

      {/* ------------------------------------------------------------ toast */}
      <AnimatePresence>
        {toast && !design && (
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="lgr-toast fixed bottom-5 left-5 z-[100]"
            style={{ color: toast.kind === "ok" ? "var(--pos)" : "var(--neg)" }}
          >
            {toast.kind === "ok" ? (
              <CheckCircle size={16} weight="fill" />
            ) : (
              <WarningCircle size={16} weight="fill" />
            )}
            {toast.text}
            <button className="ms-1 opacity-50 hover:opacity-100" onClick={() => setToast(null)} aria-label="סגירה">
              <X size={12} weight="bold" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <Leaving on={!!design}>
        {dupAsk && activeMix && (
          <Duplicate
            mixName={design ? clientOnBoard : activeMix.mix_name}
            loans={activeMix.loans}
            onPick={duplicateMaster}
            onClose={() => setDupAsk(false)}
          />
        )}
      </Leaving>

      {/* --- IS THIS THE SAME HOUSEHOLD? ---
          The two names, one under the other, and the size of what is about to
          be folded in. Nothing else: an advisor holding two PDFs decides this
          by recognising a surname, and the card's whole job is to show it
          rather than to explain what "OK" would do. */}
      {askMerge && !design && (
        <Ask
          // "המסמך", not "הדוח": the same gate catches a bank payoff letter,
          // and a letter from לאומי is not a דוח.
          title="המסמך על שם מישהו אחר"
          sub={askMerge.summary.fileName}
          question="לאחד את החובות לתמהיל של בני זוג?"
          rows={[
            { label: "במסמך שנוסף", value: askMerge.summary.clientName || "ללא שם" },
            { label: "בבורד", value: askMerge.held.join(" · ") || "לקוח אחר" },
            {
              label: "ייבדקו לחפיפה",
              value: `${askMerge.summary.loans.length} התחייבויות`,
            },
          ]}
          confirm="איחוד לתמהיל משותף"
          cancel="ביטול הייבוא"
          onConfirm={() => mergeAnswer(true)}
          onClose={() => mergeAnswer(false)}
        />
      )}

      {/* --- LEAVING UNSAVED WORK ---
          Danger tone: the safe answer keeps focus and the primary weight, so
          the reflex Enter on a dialog that appeared mid-click cannot throw a
          board away. */}
      {askLeave && !design && (
        <Ask
          title="יש שינויים שלא נשמרו"
          sub={lead ? `${lead.name || "ללא שם"} · ${lead.id}` : undefined}
          question={askLeave.to ? "לעבור לליד אחר בלי לשמור?" : "לצאת מהליד בלי לשמור?"}
          rows={
            askLeave.to
              ? [
                  { label: "עוזבים", value: lead?.name || "הבורד הנוכחי" },
                  { label: "עוברים אל", value: askLeave.name },
                ]
              : [{ label: "עוזבים", value: lead?.name || "הבורד הנוכחי" }]
          }
          confirm="לצאת בלי לשמור"
          cancel="חזרה לבורד"
          tone="danger"
          onConfirm={leaveNow}
          onClose={() => setAskLeave(null)}
        />
      )}

      {/* --- RESETTING THE MIX ---
          The rows the report put on the board, and any edits made to them, go
          with one click — so the board asks first (ResetAsk). The rows clear
          only once the question has left, so the two movements read in order,
          and the toast confirms it. */}
      <ResetAsk
        open={askClear && !design}
        names={reports.map((r) => r.clientName)}
        rows={loans.length}
        onConfirm={clearNow}
        onClose={closeClear}
      />
      {autoMix && master && (
        <OptimizerDoor knob={optimizer} reports={reports} keep={design ? `${master.id}|${reports[0]?.clientName ?? lead?.name ?? ""}` : undefined}>
          {(close, analysis, open) => {
        const props = {
          master: master.loans,
          forecast: forecastState?.forecast ?? forecastState?.boi ?? null,
          forecastOn: econMode === "forecast" && !!activeForecast,
          inflation: annualInflation,
          discountRate: annualDiscount,
          clientName: reports[0]?.clientName || lead?.name || "",
          analysis,
          profileUrl: profileUrlFor("ability"),
          onApply: applyAutoMix,
          onClose: close,
        };
        return autoMix === "v107" ? <AutoMixV107 {...props} /> : autoMix === "bounds" ? design ? <Optimal key={`${master.id}|${props.clientName}`} {...props} open={open} /> : <AutoMixV111 {...props} /> : <AutoMix {...props} />;
          }}
        </OptimizerDoor>
      )}

      {sharePair &&
        (() => {
          // The client's mortgage as it stands is the master; the other is the
          // offer. Two proposals compared with each other: the picked one is the
          // baseline, the one on screen is the offer.
          const a = list.find((m) => m.id === sharePair.activeId);
          const o = list.find((m) => m.id === sharePair.otherId);
          if (!a || !o) return null;
          const [cur, prop] = a.is_base || (!o.is_base && list[0]?.id === a.id) ? [a, o] : [o, a];
          const fromName = (n: string) => (n.includes("·") ? n.split("·").slice(1).join("·").trim() : "");
          const client = reports[0]?.clientName || fromName(cur.mix_name) || lead?.name || "";
          return (
            <ShareOfferDialog
              current={owedOnly(cur.loans ?? [])}
              proposed={owedOnly(prop.loans ?? [])}
              assume={econ}
              defaultClient={client}
              leadId={lead?.id ?? null}
              onClose={() => setSharePair(null)}
            />
          );
        })()}

      <Leaving on={!!design}>
      {forecastOpen && forecastState && (
        <ForecastDialog
          state={forecastState}
          selected={activeForecast && activeForecast.source === "override" ? activeForecast.label : null}
          onSelect={chooseSource}
          onClose={() => setForecastOpen(false)}
          onSaved={(label) => {
            if (label) chooseSource(label);
            loadForecast();
          }}
        />
      )}
      </Leaving>

      <Leaving on={!!design}>
      {schedFor && activeMix && (
        <ScheduleModal
          subject={
            schedFor === "mix"
              ? { kind: "mix", name: nameOf(activeMix), loans: owed, plain: !!design }
              : { kind: "loan", loan: schedFor }
          }
          annualInflation={schedFor === "mix" ? econ : typed}
          onClose={() => setSchedFor(null)}
        />
      )}
      </Leaving>

      <Leaving on={!!design}>
        {showDoc && reports.length > 0 && <ReportViewerModal reports={reports} initial={docAt} onClose={() => setShowDoc(false)} />}
      </Leaving>

      {/* Derived on open rather than on import: the analysis is a read of the
          reports, and recomputing it costs nothing next to parsing the PDF. */}
      {variant === "v105" ? (
        <>
          {showClient && statement && reading === "bank" && (
            <ClientBrief statement={analyseStatement(statement)} leadId={lead?.id ?? null} onClose={() => setShowClient(false)} />
          )}
          {showAnalysis && statement && reading === "bank" && (
            <MortgageDeepDive analysis={analyseStatement(statement)} onClose={() => setShowAnalysis(false)} />
          )}
          {showClient && creditReports.length > 0 && reading === "credit" && (
            <ClientBrief
              credit={analyseReports(creditReports, creditDocs.map((r) => r.fileName))}
              leadId={lead?.id ?? null}
              onClose={() => setShowClient(false)}
            />
          )}
          {showCost && statement && reading === "bank" && (
            <CostMap statement={analyseStatement(statement)} inflation={annualInflation} onClose={() => setShowCost(false)} />
          )}
          {showCost && creditReports.length > 0 && reading === "credit" && (
            <CostMap
              analysis={analyseReports(creditReports, creditDocs.map((r) => r.fileName))}
              inflation={annualInflation}
              onClose={() => setShowCost(false)}
            />
          )}
          {showAnalysis && creditReports.length > 0 && reading === "credit" && (
            <CreditDeepDive
              analysis={analyseReports(creditReports, creditDocs.map((r) => r.fileName))}
              onClose={() => setShowAnalysis(false)}
            />
          )}
        </>
      ) : (
        <>
        {showClient && statement && reading === "bank" && (
          <StatementSummaryModal
            analysis={analyseStatement(statement)}
            onClose={() => setShowClient(false)}
          />
        )}

        {showAnalysis && statement && reading === "bank" && (
          <StatementAnalysisModal
            analysis={analyseStatement(statement)}
            onClose={() => setShowAnalysis(false)}
          />
        )}

        {showClient && creditReports.length > 0 && reading === "credit" && (
          <ClientSummaryModal
            analysis={analyseReports(creditReports, creditDocs.map((r) => r.fileName))}
            onClose={() => setShowClient(false)}
          />
        )}

        {showAnalysis && creditReports.length > 0 && reading === "credit" && (
          <AnalysisModal
            analysis={analyseReports(creditReports, creditDocs.map((r) => r.fileName))}
            onClose={() => setShowAnalysis(false)}
          />
        )}
        </>
      )}
    </div>
    </Signed.Provider>
  );
}
