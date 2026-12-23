"use client";

// The intake bay. Drop a credit report (חיווי אשראי / דוח ריכוז נתונים) and the
// mix fills itself in: mortgages first, consumer loans under them, each already
// matched to a track and a term.
//
// THIS IS THE HERO OF THE PAGE. One drop replaces twenty minutes of typing, so
// it is the largest thing on the board and the only surface allowed a gradient
// and a dashed edge — because "put a document here" has to read as an opening,
// not as another panel. Everything else about it is the same design system:
// two radii, hairlines, the two identity colours.
//
// It says four things, in this order: what to do (the headline), what happens
// (the subline), how to do it without dragging (the button), and what it takes
// (the formats). A first-time advisor should need none of them explained.
//
// The PDF is decoded here, in the browser. Since 2026-12-10 every dropped PDF
// is also kept — uploaded to the private report archive beside the reading,
// never in its way (lib/archive.client.ts).

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useAnimationControls } from "motion/react";
import {
  ArrowClockwise,
  Bank,
  CheckCircle,
  HandCoins,
  Plus,
  CircleNotch,
  FilePdf,
  IdentificationCard,
  Paperclip,
  UploadSimple,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { extractPages, reportFromPages } from "@/lib/credit-parser/extract.client";
import { isCreditReport } from "@/lib/credit-parser/detect";
import { parseBankStatement } from "@/lib/bank-parser";
import { assembleDrop, type PdfPart } from "@/lib/bank-parser/assemble";
import { bankStatementToLoans } from "@/lib/bank-parser/to-loans";
import { track } from "../lib/track.client";
import { archiveDrop, fateOf, noteFate, type DropFate } from "../lib/archive.client";
import { FAMILY, importReportToLoans, type ImportedLoan, type ImportSummary } from "../lib/credit";
import Btn from "./Btn";
import { BankIcon } from "./bankIcons";
import { docEntries, docsLine, householdNames, lendersLine, reportDates } from "../lib/docs";
import ResetKey from "./ResetKey";
import { settle, snap } from "../lib/transitions";

/**
 * One PDF out of the pages a split letter was put together from, in the order
 * the reader used them — so "the original" the advisor opens is the whole
 * letter, not its first attachment. pdf-lib copies the pages as they are.
 */
async function stitch(
  from: { part: number; page: number }[],
  parts: { file: File }[],
  name: string
): Promise<File> {
  const { PDFDocument } = await import("pdf-lib");
  const out = await PDFDocument.create();
  const open = new Map<number, Awaited<ReturnType<typeof PDFDocument.load>>>();
  for (const { part, page } of from) {
    let src = open.get(part);
    if (!src) {
      src = await PDFDocument.load(await parts[part].file.arrayBuffer(), { ignoreEncryption: true });
      open.set(part, src);
    }
    const [copy] = await out.copyPages(src, [page - 1]);
    out.addPage(copy);
  }
  const bytes = await out.save();
  return new File([bytes as BlobPart], name.endsWith(".pdf") ? name : `${name}.pdf`, { type: "application/pdf" });
}

/**
 * The mark: a document being lifted off a stack and read.
 *
 * Flat, geometric, and drawn entirely in the page's two identity colours — the
 * orange sheet behind is the הלוואה this report will yield, the violet-ruled
 * sheet in front is the משכנתא. The scan line only runs when the bay is live.
 * No perspective, no gloss, no stock-illustration figure holding a folder.
 */
function Mark() {
  return (
    <div className="lgr-mark" aria-hidden>
      <svg viewBox="12 12 80 82" fill="none">
        {/* the sheet behind — the consumer loans, in their own orange */}
        <rect
          x="26"
          y="20"
          width="52"
          height="66"
          rx="7"
          fill={FAMILY.loan.tint}
          stroke={FAMILY.loan.line}
          strokeWidth="1.5"
          transform="rotate(6 52 53)"
        />
        {/* the sheet in front — the mortgage */}
        <g className="m-front">
          <rect
            x="22"
            y="16"
            width="52"
            height="66"
            rx="7"
            fill="#fff"
            stroke={FAMILY.mortgage.line}
            strokeWidth="1.5"
          />
          {/* ruled lines: three quiet, one in the ink — the row that matters */}
          <rect x="31" y="30" width="26" height="3" rx="1.5" fill={FAMILY.mortgage.color} opacity="0.75" />
          <rect x="31" y="40" width="34" height="3" rx="1.5" fill={FAMILY.mortgage.color} opacity="0.2" />
          <rect x="31" y="50" width="30" height="3" rx="1.5" fill={FAMILY.mortgage.color} opacity="0.2" />
          <rect x="31" y="60" width="20" height="3" rx="1.5" fill={FAMILY.loan.color} opacity="0.6" />
          <rect x="31" y="70" width="27" height="3" rx="1.5" fill={FAMILY.mortgage.color} opacity="0.2" />
        </g>
        {/* the scan line — a beam, not a strike-through, so it stays thin and
            carries its light in the halo rather than in the line */}
        <g className="m-scan">
          <rect x="14" y="24" width="76" height="12" rx="6" fill={FAMILY.mortgage.color} opacity="0.09" />
          <rect x="14" y="29.2" width="76" height="1.6" rx="0.8" fill={FAMILY.mortgage.color} opacity="0.55" />
        </g>
      </svg>
    </div>
  );
}

/** What a drawing of the intake needs to know, and the two things it can do. */
export type BayState = {
  busy: boolean;
  error: string;
  /** A file is being dragged over the window. */
  armed: boolean;
  /** Counts refusals, so the same wrong file twice answers twice. */
  rejects: number;
  pick: () => void;
  clearError: () => void;
  /** The same refusal in parts, for a board that lays it out (/aa111test). */
  trouble: Trouble | null;
};

export type Trouble = {
  title: string;
  lines: { file?: string; text: string }[];
  /** Nothing came in: another file is the way on. */
  retry: boolean;
};

export default function Bay({
  mixId,
  reports,
  onBoard = [],
  onImport,
  onClear,
  readings,
  shelf = false,
  onOpen,
  render,
  onRead,
}: {
  mixId: string;
  /** Reports already folded into this mix, oldest first. */
  reports: ImportSummary[];
  /** The rows those reports actually produced, after the merge. */
  onBoard?: ImportedLoan[];
  onImport: (summary: ImportSummary) => void;
  onClear: () => void;
  /**
   * The readings of the loaded document — its analysis, the client summary, the
   * original PDF. Rendered on the receipt, because that is the document they
   * read; the mix strip below has its own three buttons about the mix.
   */
  readings?: React.ReactNode;
  /**
   * Several documents read as one household: the people once, then a shelf
   * with a cell per תיק / report (/aa107test). Off, each document keeps its
   * own name block, as the other boards have it.
   */
  shelf?: boolean;
  /** Open the original of document `i` (index into `reports`). */
  onOpen?: (i: number) => void;
  /** /aa111test draws its own intake and client header over the same reading. */
  render?: (s: BayState) => React.ReactNode;
  /** /aa111test draws the reading: told of the drop, then of each file's pages. */
  onRead?: (e: { files: File[]; at?: number; pages?: PdfPart["pages"] }) => void;
}) {
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  // Counts rejections rather than tracking a boolean: dropping the same wrong
  // file twice has to shake twice, and a boolean that is already true does not
  // re-fire an animation.
  const [rejects, setRejects] = useState(0);
  /** A file is over the window, though not necessarily over the strip. */
  const [armed, setArmed] = useState(false);
  const shake = useAnimationControls();
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter/dragleave fire per child element; count them so the state is stable
  const depth = useRef(0);
  // The window listener is bound once and must never read a stale handler or a
  // stale busy flag, so both go through refs.
  const handleRef = useRef<(f: FileList | File[] | null) => void>(() => {});
  const busyRef = useRef(false);
  const readRef = useRef(onRead);
  readRef.current = onRead;
  const drawn = useRef(!!render);

  // One shake per rejection, and a single red border flash comes free with
  // data-state="err" on the panel itself.
  useEffect(() => {
    if (!rejects) return;
    shake.start({ x: [0, -7, 7, -4, 4, 0], transition: { duration: 0.34, ease: "easeOut" } });
  }, [rejects, shake]);

  /**
   * THE WHOLE WINDOW IS AWARE OF THE FILE.
   *
   * A strip 90px tall is a small thing to aim at, and a browser's default
   * response to a PDF dropped anywhere else is to navigate to it — which
   * throws away an unsaved board without asking. So the window listens: a file
   * dragged anywhere lights the strip, and a file dropped anywhere is caught
   * and routed here instead of opening.
   *
   * The counter is the same trick as `depth` below — dragenter/dragleave fire
   * per element, so a boolean would flicker its way across the page.
   */
  useEffect(() => {
    let depth = 0;
    const carriesFile = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes("Files");

    const onEnter = (e: DragEvent) => {
      if (!carriesFile(e)) return;
      depth += 1;
      setArmed(true);
    };
    const onOver = (e: DragEvent) => {
      // without this the browser refuses the drop and falls back to navigating
      if (carriesFile(e)) e.preventDefault();
    };
    const onLeave = (e: DragEvent) => {
      if (!carriesFile(e)) return;
      depth = Math.max(0, depth - 1);
      // CREDIS redraws under the held file, and an element taken away while the
      // file is over it never says it was left: the count alone would stay up.
      const gone = drawn.current && !e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight);
      if (gone) depth = 0;
      if (depth === 0) setArmed(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!carriesFile(e)) return;
      e.preventDefault();
      depth = 0;
      setArmed(false);
      // A credit report takes seconds to decode, and an advisor holding both
      // spouses' PDFs drops the second one straight after the first. That used
      // to be swallowed in silence — no error, no shake, nothing.
      if (busyRef.current) {
        setError("המסמך הקודם עדיין בפענוח — המתינו לסיום וגררו שוב");
        setTrouble({ title: "המסמך הקודם עדיין בפענוח", lines: [{ text: "המתינו לסיום וגררו שוב" }], retry: false });
        setRejects((n) => n + 1);
        return;
      }
      handleRef.current(e.dataTransfer?.files ?? null);
    };

    // no pointer moves during a drag, so one that does means the drag is over
    // (the browser repeats the last place when the page shifts: not a move)
    let last = "";
    const onFree = (e: PointerEvent) => {
      const at = `${e.screenX},${e.screenY}`;
      const moved = last !== "" && at !== last;
      last = at;
      if (!drawn.current || !depth || !moved) return;
      depth = 0;
      setArmed(false);
    };
    window.addEventListener("pointermove", onFree);
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("pointermove", onFree);
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const handle = useCallback(
    async (files: FileList | File[] | null) => {
      // Every PDF in the drop, not the first one. An advisor holding a letter
      // the bank sent as three attachments, or both spouses' reports, drops
      // them together; the rest used to be ignored without a word.
      const pdfs = Array.from(files ?? []).filter(
        (f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf"
      );
      if (!pdfs.length) {
        setError("צריך קובץ PDF — חיווי אשראי או תדפיס משכנתא מהבנק.");
        setTrouble({ title: "צריך קובץ PDF", lines: [{ text: "חיווי אשראי או תדפיס משכנתא מהבנק" }], retry: true });
        setRejects((n) => n + 1);
        return;
      }
      // Every PDF in the drop is kept, whatever the reader makes of it. The
      // upload starts now, beside the reading; what the reader found follows.
      const archive = archiveDrop(pdfs);
      const fates = new Map<File, DropFate>();
      setBusy(true);
      setError("");
      setTrouble(null);
      readRef.current?.({ files: pdfs });
      const t0 = performance.now();
      const many = pdfs.length > 1;
      // What went wrong, per file. One file keeps the plain message it always
      // had; several say which file each line is about.
      const problems: string[] = [];
      const told: { file: string; title: string; text: string }[] = [];
      const say = (name: string, msg: string, title = "לא הצלחנו לקרוא את המסמך") => {
        problems.push(many ? `${name}: ${msg}` : msg);
        // the reader's own words are English; the advisor is told what to do
        const text = /[\u0590-\u05ff]/.test(msg)
          ? msg
          : /password/i.test(msg)
            ? "הקובץ נעול בסיסמה. פתחו אותו ושמרו עותק בלי סיסמה."
            : "הקובץ פגום או שאינו PDF תקין. הורידו אותו שוב ונסו פעם נוספת.";
        told.push({ file: name, title, text });
      };
      const ready: ImportSummary[] = [];
      try {
        // Decode once, then decide what each file is.
        const parts: (PdfPart & { file: File })[] = [];
        for (const f of pdfs) {
          try {
            const pages = await extractPages(f);
            readRef.current?.({ files: pdfs, at: pdfs.indexOf(f), pages });
            // A screenshot "printed to PDF" (or a scan) is one image per page and
            // no text layer — nothing here can read it, and the credit-report
            // message that would otherwise follow sends the advisor looking for
            // the wrong fault.
            if (!pages.some((p) => p.items.some((i) => i.str.trim()))) {
              say(
                f.name,
                "הקובץ הוא תמונה (סריקה או צילום מסך שהודפס ל-PDF) ואין בו טקסט לקריאה. יש להוריד את המסמך המקורי מאתר הבנק או ממערכת נתוני אשראי.",
                "הקובץ הוא תמונה, ואין בו טקסט לקריאה"
              );
              track("import", { ok: false, file_name: f.name, error: "image-only" });
              noteFate(fates, f, { outcome: "image-only", pages: pages.length });
            } else parts.push({ name: f.name, pages, file: f });
          } catch (e) {
            say(f.name, (e as Error)?.message || "לא הצלחנו לקרוא את המסמך.");
            noteFate(fates, f, { outcome: "unreadable", error: (e as Error)?.message || "unreadable" });
          }
        }

        // A bank letter split over several files is put back together here —
        // by the page numbers Mizrahi prints, by lender and order otherwise —
        // and a credit report dropped alongside is left for its own reader
        // (lib/bank-parser/assemble). One file is just one item.
        const items = parts.length ? assembleDrop(parts, isCreditReport) : [];
        const loaded = new Set<string>();
        for (const it of items) {
          const name = it.kind === "letter" ? it.names.join(" + ") : parts[it.part].name;
          const pageCount = it.kind === "letter" ? it.pages.length : parts[it.part].pages.length;
          // The files this item was read from, for the archive: a letter the
          // bank sent in parts is several, each kept as the file that was dropped.
          const from = it.kind === "letter" ? it.parts : [it.part];
          const fate = (f: DropFate) => {
            for (const p of from)
              noteFate(fates, parts[p].file, {
                ...f,
                pages: parts[p].pages.length,
                ...(from.length > 1 ? { letter: name, parts: from.length } : {}),
              });
          };
          try {
            let summary: ImportSummary;
            let file: File;
            if (it.kind === "letter") {
              const st = parseBankStatement(it.pages);
              summary = bankStatementToLoans({ ...st, warnings: [...it.warnings, ...st.warnings] }, mixId, name);
              file =
                it.parts.length > 1
                  ? // the reading never waits on the viewer copy: if pdf-lib
                    // cannot write it, the first file stands in
                    await stitch(it.from, parts, name).catch(() => parts[it.parts[0]].file)
                  : parts[it.parts[0]].file;
              // A letter that says it has pages the drop did not hold is read,
              // but the advisor is told now — not only in the analysis.
              if (it.missing.length) say(name, it.warnings[0], "חסרים דפים במכתב");
            } else {
              summary = importReportToLoans(reportFromPages(parts[it.part].pages), mixId, name);
              file = parts[it.part].file;
            }

            if (!summary.loans.length) {
              track("import", {
                ok: false,
                kind: summary.kind,
                file_name: name,
                pages: pageCount,
                duration_ms: Math.round(performance.now() - t0),
                skipped: summary.skipped.reduce((s, x) => s + x.count, 0),
                error: "no-importable-rows",
              });
              fate({ ...fateOf(summary, pageCount), outcome: "no-rows" });
              say(
                name,
                summary.skipped.length
                  ? `בדוח נמצאו רק ${summary.skipped
                      .map((s) => `${s.label} (${s.count})`)
                      .join(" ו-")} — אלה אינם ניתנים לשילוב בתמהיל.`
                  : summary.kind === "bank"
                    ? "לא נמצאו בתדפיס הלוואות פעילות עם יתרה."
                    : "לא נמצאו בדוח התחייבויות פעילות עם יתרה.",
                "אין במסמך הלוואות להוספה"
              );
              continue;
            }
            // The same letter twice in one drop (a PDF holding the statement
            // twice, cut between the copies) loads once.
            const key = [
              summary.kind,
              summary.clientId || summary.clientName,
              summary.reportDate,
              (summary.bank?.loans ?? []).map((l) => l.loanNumber).sort().join(","),
              summary.kind === "credit" ? summary.loans.length : "",
            ].join("|");
            if (loaded.has(key)) {
              fate({ ...fateOf(summary, pageCount), outcome: "duplicate" });
              continue;
            }
            loaded.add(key);

            track("import", {
              ok: true,
              kind: summary.kind,
              bank: summary.bank?.bank || undefined,
              client_name: summary.clientName || undefined,
              client_id: summary.clientId || undefined,
              file_name: name,
              pages: pageCount,
              duration_ms: Math.round(performance.now() - t0),
              mortgages: summary.mortgages.length,
              loans: summary.others.length,
              skipped: summary.skipped.reduce((s, x) => s + x.count, 0),
              total_balance: Math.round(summary.totalBalance),
              total_monthly: Math.round(summary.totalMonthly),
            });
            // Keep the file itself: the advisor reads the original alongside the
            // analysis, and re-picking it just to look at it is friction. A
            // letter put together from several files is one PDF, in page order.
            ready.push({ ...summary, file });
            fate({ ...fateOf(summary, pageCount), outcome: "loaded" });
          } catch (e) {
            track("import", {
              ok: false,
              file_name: name,
              duration_ms: Math.round(performance.now() - t0),
              error: ((e as Error)?.message || "unreadable").slice(0, 300),
            });
            say(name, (e as Error)?.message || "לא הצלחנו לקרוא את המסמך.");
            fate({ outcome: "error", error: ((e as Error)?.message || "unreadable").slice(0, 300) });
          }
        }
      } finally {
        archive.settle(fates);
        setBusy(false);
        depth.current = 0;
        setDrag(false);
        if (inputRef.current) inputRef.current.value = "";
      }
      // Each document goes to the board on its own, in order: the board still
      // asks "same household?" and refuses one already loaded, per document.
      for (const s of ready) onImport(s);
      if (problems.length) {
        setError(problems.join(" · "));
        // a dash reads as a break here, and one that repeats its title says nothing
        const plain = (t: string) => t.replace(/ — /g, ", ").replace(/\.$/, "");
        const one = told.length === 1 ? told[0] : null;
        setTrouble({
          title: one ? one.title : `${told.length} מסמכים ${ready.length ? "דורשים תשומת לב" : "לא נטענו"}`,
          lines: told.map((x) => ({ file: many ? x.file : undefined, text: plain(x.text) })).filter((x) => x.file || x.text !== one?.title),
          retry: !ready.length,
        });
        if (!ready.length) setRejects((n) => n + 1);
      }
    },
    [mixId, onImport]
  );

  handleRef.current = handle;
  busyRef.current = busy;

  const pick = () => inputRef.current?.click();

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept="application/pdf,.pdf"
      multiple
      className="hidden"
      onChange={(e) => handle(e.target.files)}
    />
  );

  if (render)
    return (
      <>
        {fileInput}
        {render({ busy, error, armed: armed || drag, rejects, pick, trouble, clearError: () => (setError(""), setTrouble(null)) })}
      </>
    );

  /* -------------------------------------------------- imported: the receipt */
  // Once the rows are in the grid, the numbers belong to the grid — repeating
  // them here was just a second, staler copy. What this strip owes the user is
  // confirmation that the drop landed and what it found: whose reports these
  // are, how many of each family came out, and the two ways on — add another,
  // or start over. Counts, not amounts: the grid states the amounts.
  if (reports.length) {
    /* WHAT IS ON THE BOARD, NOT WHAT WAS IN THE DOCUMENTS.
       These chips used to add the documents up. Two reports of one household
       therefore counted the joint mortgage twice — the very thing the merge
       had just prevented one line above — and the same file dropped twice
       printed "משכנתאות 4 · הלוואות 4" over a ledger holding four rows. They
       count the mix now, which is the thing the advisor is looking at, and
       they leave guarantees out: a debt somebody else repays is stated by the
       ערב tag on its own row, not counted among the client's. */
    const found = onBoard.reduce(
      (acc, l) => {
        if (l.is_guarantor) return acc;
        if (l.group === "loan") acc.loan += 1;
        else acc.mortgage += 1;
        return acc;
      },
      { mortgage: 0, loan: 0 }
    );
    const shared = onBoard.filter((l) => l.is_shared).length;
    const grouped = shelf && reports.length > 1;
    const names = grouped ? householdNames(reports) : [];
    const lenders = grouped ? lendersLine(reports) : "";
    const dates = grouped ? reportDates(reports) : [];
    const guaranteedAll = grouped ? reports.reduce((n, r) => n + r.guaranteed, 0) : 0;
    const entries = grouped ? docEntries(reports) : [];

    return (
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="lgr-card overflow-hidden"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <span
            className="grid size-9 flex-none place-items-center rounded-full"
            style={{ background: "var(--pos-tint)", color: "var(--pos)" }}
          >
            <CheckCircle size={19} weight="fill" />
          </span>

          {grouped ? (
            /* ONE HOUSEHOLD, NAMED ONCE. Three letters of one couple used to
               print the couple three times, each over a file name truncated
               right where the three names differ. The people go here; which
               document is which goes to the shelf below. */
            <div className="min-w-0">
              <div className="lgr-display text-[16px]">{names.length ? names.join(", ") : "מסמכים ללא שם"}</div>
              <div className="lgr-who-meta">
                <span>{docsLine(reports)}</span>
                {lenders && <span>{lenders}</span>}
                {dates.length > 0 && (
                  <span>{dates.length === 1 ? `דוח מ־${dates[0]}` : `דוחות מ־${dates[0]} עד ${dates[dates.length - 1]}`}</span>
                )}
                {guaranteedAll > 0 && <span title="חובות שהלקוחות ערבים להם">{guaranteedAll} בערבות</span>}
              </div>
            </div>
          ) : (
            reports.map((r, i) => (
              <div
                key={`${r.clientId}-${i}`}
                className="min-w-0 ps-4"
                style={{ borderInlineStart: i ? "1px solid var(--line)" : undefined }}
              >
                <div className="flex items-center gap-2">
                  <span className="lgr-display text-[16px]">{r.clientName || "דוח ללא שם"}</span>
                  {r.clientId && (
                    <span className="lgr-chip !h-[21px] !px-2 !text-[10.5px]" style={{ color: "var(--lgr-3)" }}>
                      <IdentificationCard size={11} />
                      <span className="lgr-fig">{r.clientId}</span>
                    </span>
                  )}
                </div>
                <div
                  className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px]"
                  style={{ color: "var(--lgr-3)" }}
                >
                  <span className="truncate" style={{ maxWidth: 190 }} title={r.fileName}>
                    {r.fileName}
                  </span>
                  {r.reportDate && <span>· דוח מ־{r.reportDate}</span>}
                  {r.guaranteed > 0 && <span title="חובות שהלקוח ערב להם">· {r.guaranteed} בערבות</span>}
                </div>
              </div>
            ))
          )}

          {/* WHAT CAME OUT, in the two family colours — the same violet and
              copper the rows below now carry, so the receipt and the grid
              read as one statement. */}
          <div className="flex items-center gap-2 ps-4" style={{ borderInlineStart: "1px solid var(--line)" }}>
            {(
              [
                { key: "mortgage" as const, n: found.mortgage, icon: <Bank size={12} weight="fill" /> },
                { key: "loan" as const, n: found.loan, icon: <HandCoins size={12} weight="fill" /> },
              ] as const
            )
              .filter((f) => f.n > 0)
              .map((f, i) => (
                <motion.span
                  key={f.key}
                  className="lgr-chip"
                  style={{
                    borderColor: FAMILY[f.key].line,
                    background: FAMILY[f.key].tint,
                    color: FAMILY[f.key].text,
                  }}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...settle, delay: 0.12 + i * 0.07 }}
                  title={`זוהו ${f.n} ${FAMILY[f.key].plural}`}
                >
                  {f.icon}
                  {FAMILY[f.key].plural}
                  <span className="lgr-fig" style={{ opacity: 0.8 }}>
                    {f.n}
                  </span>
                </motion.span>
              ))}
          </div>

          {shared > 0 && (
            <span
              className="lgr-chip"
              style={{ background: "var(--primary-tint)", color: "var(--primary-deep)", borderColor: "var(--primary-line)" }}
              title="חובות שהופיעו בשני הדוחות — נספרו פעם אחת"
            >
              {shared === 1 ? "התחייבות משותפת" : `${shared} משותפות`}
            </span>
          )}

          <div className="lgr-receipt-acts">
            {/* WHAT YOU CAN READ OUT OF THIS DOCUMENT, on the document.
                These three lived on the mix strip below, where they were three
                of six buttons about two different subjects and wrapped the strip
                onto a second row the moment a report landed. They are readings
                of the report — its analysis, its client summary, the original
                PDF — so they belong on the report's own receipt, beside the
                controls that manage it. */}
            {readings}
            {readings && <span className="lgr-receipt-sep" aria-hidden />}
            {/* A household holds one mortgage between two people, and each of
                their reports lists all of it. Joint debts are merged, not
                doubled — see mergeReportLoans. */}
            <Btn className="lgr-btn lgr-btn-sm" data-role="add" data-tone="ink" onClick={pick} disabled={busy}>
              {busy ? (
                <CircleNotch size={13} weight="bold" className="animate-spin" />
              ) : (
                <Plus size={13} weight="bold" />
              )}
              {busy ? "מפענח…" : "הוספת דוח נוסף"}
            </Btn>
            {/* RESET THE MIX — and with it, room for a different report. It was
                a bare circular arrow that read as "refresh", named only by a
                tooltip that ran off the window edge. Now a labelled key with a
                red bin, a real tooltip that cannot clip, and a question before
                anything goes (ResetKey, ResetAsk). */}
            <ResetKey onClick={onClear} />
          </div>
        </div>

        {grouped && (
          /* THE SHELF. A cell per תיק (a bank letter) or per person (a credit
             report): the lender's mark, the number the bank knows it by, what
             it was for and how many tracks it holds. A letter the bank sent in
             parts says how many files it was put back together from. Each cell
             opens its own original, so "which one is (2)?" is one click. */
          <div className="lgr-shelf" aria-label="המסמכים שנטענו">
            {entries.map((e, i) => {
              const canOpen = !!onOpen && !!reports[e.doc]?.file;
              const files = e.fileName.split(" + ");
              return (
                <motion.button
                  key={`${e.doc}-${e.title}-${i}`}
                  type="button"
                  className="lgr-shelf-doc"
                  disabled={!canOpen}
                  onClick={() => canOpen && onOpen!(e.doc)}
                  aria-label={`${e.title}, ${e.detail.join(", ")}${canOpen ? ". פתיחת המסמך המקורי" : ""}`}
                  title={files.join("\n")}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...settle, delay: 0.08 + Math.min(i, 10) * 0.03 }}
                >
                  <span className="lgr-shelf-mark" data-kind={e.kind} aria-hidden>
                    {e.kind === "bank" ? (
                      <BankIcon source={e.lender} size={26} />
                    ) : (
                      <IdentificationCard size={15} weight="bold" />
                    )}
                  </span>
                  <span className="lgr-shelf-text">
                    <span className="lgr-shelf-head">
                      {/* The number is the identity: it never shrinks. */}
                      <span className="lgr-shelf-title">{e.title}</span>
                      {e.parts > 1 && (
                        <span className="lgr-shelf-parts" title={`הורכב מ־${e.parts} קבצים`}>
                          <Paperclip size={10} weight="bold" />
                          {e.parts} קבצים
                        </span>
                      )}
                    </span>
                    <span className="lgr-shelf-detail">
                      {[...e.detail, ...(dates.length > 1 && e.date ? [e.date] : [])].join(" · ")}
                    </span>
                  </span>
                  {canOpen && <FilePdf className="lgr-shelf-open" size={15} weight="fill" aria-hidden />}
                </motion.button>
              );
            })}
          </div>
        )}

        {error && (
          <div
            className="flex items-center gap-2 border-t px-3.5 py-1.5 text-[11.5px] font-semibold"
            style={{ borderColor: "var(--neg-line)", background: "var(--neg-tint)", color: "var(--neg)" }}
          >
            <WarningCircle size={13} weight="fill" />
            {error}
            <button className="ms-auto opacity-60 hover:opacity-100" onClick={() => setError("")} aria-label="סגירה">
              <X size={12} weight="bold" />
            </button>
          </div>
        )}
        {fileInput}
      </motion.div>
    );
  }

  /* ------------------------------------------------------------ idle / busy */
  const headline = busy
    ? "מפענח את הדוח…"
    : error
      ? "לא הצלחנו לקרוא את הדוח"
      : drag || armed
        ? "שחררו כאן"
        : "גררו לכאן חיווי אשראי או תדפיס משכנתא";

  // The payoff, stated before the work. Without it the zone asks for a file and
  // never says what it gives back, which is the whole reason to use it.
  const subline = busy
    ? "קוראים את ההתחייבויות ומתאימים אותן למסלולים"
    : error
      ? "בדקו שזה קובץ PDF של חיווי אשראי או של תדפיס משכנתא מהבנק"
      : "נזהה את ההלוואות אוטומטית ונמלא את התמהיל עבורכם";

  return (
    // TWO LAYERS, TWO JOBS. The outer element owns the rejection shake (fired
    // imperatively, so the same failure twice in a row plays twice); the inner
    // one owns the 1% drag lift. One element cannot take both a controls-driven
    // animation and a declarative `animate`, and nesting is cheaper than
    // orchestrating them.
    <motion.div animate={shake}>
    <motion.div
      className="lgr-bay"
      role="button"
      tabIndex={0}
      data-drag={drag || undefined}
      data-armed={(armed && !drag) || undefined}
      data-busy={busy || undefined}
      data-state={error ? "err" : undefined}
      aria-label="גררו לכאן דוח ריכוז נתונים"
      aria-busy={busy}
      animate={{ scale: drag ? 1.01 : 1 }}
      transition={snap}
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current += 1;
        if (!busy) setDrag(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        e.preventDefault();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDrag(false);
      }}
      // No onDrop here on purpose: the window-level listener above catches
      // every drop on the page, including this one. Handling it in both places
      // imported the same report twice.
      onDrop={() => {
        depth.current = 0;
        setDrag(false);
      }}
      onClick={() => !busy && inputRef.current?.click()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !busy) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
    >
      {fileInput}

      {(drag || armed) && (
        <svg className="lgr-ants" aria-hidden preserveAspectRatio="none">
          <rect x="0" y="0" width="100%" height="100%" rx="16" />
        </svg>
      )}
      {(drag || busy) && <span className="lgr-beam" aria-hidden />}

      {/* ONE BAND, NOT A HERO PANEL.
          This is the most valuable control on the page, but value is not the
          same as height: a 340px rectangle above the board pushed the ledger
          off the first screen and made a working tool read like a landing page.
          Everything it said is still here — mark, what to do, what happens, how
          to do it without dragging, and what it takes — laid across instead of
          down, in about a third of the height. */}
      {/* py-3 rather than py-3.5: the strip settled at 90px and stays there. */}
      <div className="relative flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
        <div className="relative flex-none">
          <Mark />
          <AnimatePresence>
            {(busy || (error && !busy)) && (
              <motion.span
                initial={{ opacity: 0, scale: 0.7 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.7 }}
                className="absolute -bottom-0.5 -start-1 grid size-7 place-items-center rounded-full border bg-white"
                style={{
                  borderColor: busy ? "var(--line-2)" : "var(--neg-line)",
                  color: busy ? "var(--primary)" : "var(--neg)",
                  boxShadow: "var(--shadow)",
                }}
              >
                {busy ? (
                  <CircleNotch size={14} weight="bold" className="animate-spin" />
                ) : (
                  <WarningCircle size={15} weight="fill" />
                )}
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="min-w-[190px] flex-1">
          <div className="lgr-display text-[17px]" style={{ color: error ? "var(--neg)" : "var(--ink)" }}>
            {headline}
          </div>
          <p
            className="mt-1 text-[12.5px] leading-snug"
            style={{ color: error ? "var(--neg)" : "var(--lgr-3)" }}
          >
            {error || subline}
          </p>
          {/* what it takes, on the line it is relevant to */}
          <div className="lgr-bay-foot">
            <span>PDF</span>
            <i />
            <span>חיווי אשראי</span>
            <i />
            <span>תדפיס משכנתא מהבנק</span>
          </div>
        </div>

        {/* The primary CTA lives inside the zone. It is a <span>: the whole bay
            is already the button, and a nested <button> would swallow the click
            it is meant to represent. */}
        <span className="lgr-btn lgr-btn-primary flex-none !px-4" aria-hidden>
          {busy ? (
            <CircleNotch size={14} weight="bold" className="animate-spin" />
          ) : error ? (
            <ArrowClockwise size={14} weight="bold" />
          ) : (
            <UploadSimple size={14} weight="bold" />
          )}
          {busy ? "מפענח…" : error ? "נסו שוב" : "בחירת קובץ"}
        </span>

        {error && (
          <Btn
            className="lgr-act absolute end-2 top-2"
            aria-label="סגירת ההודעה"
            onClick={(e) => {
              e.stopPropagation();
              setError("");
            }}
          >
            <X size={13} weight="bold" />
          </Btn>
        )}
      </div>
    </motion.div>
    </motion.div>
  );
}
