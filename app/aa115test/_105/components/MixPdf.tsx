"use client";

// ייצוא ל-PDF — the mix on screen as a document for the client.
//
// Two keys at the end of the board's title row. ייצוא ל-PDF opens the page: the
// document itself, drawn by the same code that writes the file and shown through
// pdf.js, so what the advisor reads is the PDF and not a look-alike. The second
// key appears only on a board a sales desk opened from a lead: it writes the
// same document and saves it in that lead's folder, without opening anything.
//
// For proposals only, for now (owner, 2026-12-20: "only the תמהיל מוצע, not the
// נוכחי"): on the client's current mortgage neither key is shown.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { ArrowSquareOut, Check, CircleNotch, DownloadSimple, FilePdf, FolderSimple, WarningCircle, X } from "@phosphor-icons/react";
import Btn from "@/app/aa115test/_102/components/Btn";
import Ask from "@/app/aa115test/_102/components/Ask";
import Logo from "@/app/aa115test/_102/components/Logo";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { Econ } from "@/app/aa115test/_102/lib/price";
import { buildMixDoc, mixPdfName, namesMeet, type MixDoc } from "../pdf/doc";
import type { MixPdfInput } from "../pdf/draw";
import { sendToLead, useDeskLead, type SendResult } from "../lib/deskLink";
import "../mixpdf.css";

const PREFS = "aa105.pdf";
type Prefs = { rates: boolean; signers: 0 | 1 | 2 };

/** The tab's name as a client should read it. */
function docTitle(name: string): string {
  const t = name.split("·")[0].replace(/\(העתק\)/g, "").replace(/\s+/g, " ").trim();
  // a copy of today's mortgage ("שכפול משכנתא נוכחית + עמלות") is the start of a
  // proposal, and its working name is not one a client should read
  return !t || /^(שכפול )?משכנתא נוכחית/.test(t) ? "תמהיל מוצע" : t;
}

/** What names a document in the lead's folder: everything printed on it. The same
 *  document sent twice, even after a refresh, is one file there. */
async function docId(printed: unknown): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(printed))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

type SendState = { k: "idle" } | { k: "busy"; p: number } | { k: "done"; url: string | null };

export default function MixPdf({
  mix,
  loans,
  assume,
  ready,
  client,
  papers,
  notify,
}: {
  mix: { id: string; name: string; isBase: boolean };
  loans: ImportedLoan[];
  /** The assumptions the comparison and the charts run on. */
  assume: Econ;
  /** False while the forecast is still on its way: the figures are not final. */
  ready: boolean;
  /** The name the board knows the client by. */
  client: string;
  /** The names printed on the documents behind the board. */
  papers: string[];
  notify: (kind: "ok" | "err", text: string) => void;
}) {
  const opened = useDeskLead();
  const lead = opened ? opened.name || "הליד" : "";
  const [open, setOpen] = useState(false);
  const shown = useRef(open);
  shown.current = open;
  /** What the advisor typed over the defaults; titles are kept per mix. */
  const [typedName, setTypedName] = useState<string | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const [prefs, setPrefs] = useState<Prefs>({ rates: false, signers: 1 });
  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) || "{}") as Partial<Prefs>;
      setPrefs({ rates: p.rates === true, signers: p.signers === 0 || p.signers === 2 ? p.signers : 1 });
    } catch {}
  }, []);
  const keepPrefs = (p: Prefs) => {
    setPrefs(p);
    try {
      localStorage.setItem(PREFS, JSON.stringify(p));
    } catch {}
  };

  // a name typed for one client never follows the board to the next one
  const known = lead || client;
  useEffect(() => setTypedName(null), [known]);

  const name = typedName ?? known;
  const title = titles[mix.id] ?? docTitle(mix.name);
  const doc = useMemo(() => (mix.isBase ? null : buildMixDoc(loans, assume)), [loans, assume, mix.isBase]);
  const usable = !!doc && ready;

  const make = useCallback(
    async (d: MixDoc) => {
      const { makeMixPdf } = await import("../pdf/browser");
      const date = new Date();
      const out = await makeMixPdf({ doc: d, client: name, title, date, rates: prefs.rates, signers: prefs.signers });
      return { ...out, name: mixPdfName(name, title, date) };
    },
    [name, title, prefs.rates, prefs.signers]
  );

  /* ---------------------------------------------------------------- send */
  const [send, setSend] = useState<SendState>({ k: "idle" });
  const [ask, setAsk] = useState<"names" | "folder" | null>(null);
  /** Said on the page itself while it is open: the board's toast is behind it. */
  const [trouble, setTrouble] = useState("");
  const calm = useRef(0);
  useEffect(() => () => window.clearTimeout(calm.current), []);
  // a sent mark describes the document that was sent, so any change retires it
  // and one still on its way is no longer about what is on screen
  const revision = useRef(0);
  /** The document a missing folder was asked about. */
  const askedFor = useRef(0);
  const paper = papers.filter(Boolean).join(", ");
  useEffect(() => {
    revision.current += 1;
    setSend((s) => (s.k === "done" ? { k: "idle" } : s));
  }, [doc, name, title, paper, prefs.rates, prefs.signers]);

  const save = async (makeFolder: boolean) => {
    if (!doc || send.k !== "idle") return;
    window.clearTimeout(calm.current);
    setTrouble("");
    setSend({ k: "busy", p: 0 });
    const was = revision.current;
    let r: SendResult;
    try {
      const file = async () => {
        const f = await make(doc);
        if (f.missing.length) throw new Error("MISSING");
        return f;
      };
      const id = await docId([doc, name, title, prefs, new Date().toDateString()]);
      r = await sendToLead(file, { id, makeFolder, onProgress: (p) => setSend({ k: "busy", p }) });
    } catch (e) {
      if ((e as Error)?.message === "MISSING") {
        // nothing goes to a client with holes in their name: the page shows where
        setSend({ k: "idle" });
        setTrouble("יש בשם או בכותרת תווים שאי אפשר להדפיס. תקנו אותם ושלחו שוב.");
        return setOpen(true);
      }
      console.error(e);
      r = { ok: false, code: "BUILD", words: "יצירת ה-PDF נכשלה. נסו שוב." };
    }
    if (r.ok) {
      notify("ok", `ה-PDF${title.trim() ? ` ״${title.trim()}״` : ""} נשמר בתיקייה של ${lead}`);
      if (revision.current !== was) return setSend({ k: "idle" });
      setSend({ k: "done", url: r.url });
      calm.current = window.setTimeout(() => setSend((s) => (s.k === "done" ? { k: "idle" } : s)), 30_000);
      return;
    }
    setSend({ k: "idle" });
    if (r.code === "NO_FOLDER" && !makeFolder) {
      askedFor.current = was;
      setAsk("folder");
    } else if (shown.current) setTrouble(r.words);
    else notify("err", r.words);
  };
  /** The figures of one client must not land in another's folder unnoticed. */
  const onSend = () => (paper && !namesMeet(paper, lead) ? setAsk("names") : void save(false));

  const sendKey = (where: "row" | "page") =>
    !lead ? null : (
      <Btn
        className={`lgr-btn mxp-send${where === "page" ? " mxp-wide" : ""}`}
        data-tone="blue"
        data-role="read"
        data-state={send.k}
        disabled={!usable || send.k === "busy"}
        aria-busy={send.k === "busy"}
        onClick={onSend}
        title={send.k === "done" ? `נשמר בתיקייה של ${lead}` : `שמירת התמהיל כ-PDF בתיקיית המסמכים של ${lead}`}
      >
        {send.k === "busy" ? <CircleNotch size={14} weight="bold" className="mxp-spin" /> : send.k === "done" ? <Check size={14} weight="bold" /> : <FolderSimple size={14} weight="fill" />}
        <span className="mxp-send-label">{send.k === "done" ? "נשמר בתיקייה" : send.k === "busy" ? "שולח…" : where === "page" ? `שליחה לתיקייה של ${lead}` : "שליחה לתיקיית הליד"}</span>
        {send.k === "busy" && <i className="mxp-send-bar" style={{ scale: `${Math.max(0.04, send.p)} 1` }} aria-hidden />}
      </Btn>
    );

  // the link to the desk above is already up by the time a proposal is opened
  if (mix.isBase) return null;

  return (
    <div className="mxp-keys">
      <Btn
        className="lgr-btn"
        data-tone="red"
        data-role="read"
        disabled={!usable}
        onClick={() => setOpen(true)}
        title={doc ? "מסמך PDF של התמהיל, ללקוח" : "אין בתמהיל שורה עם סכום ותקופה"}
      >
        <FilePdf size={14} weight="fill" />
        ייצוא ל-PDF
      </Btn>
      {sendKey("row")}

      {open && doc && (
        <ExportPage
          doc={doc}
          input={{ client: name, title, rates: prefs.rates, signers: prefs.signers }}
          onClient={setTypedName}
          onTitle={(t) => setTitles((all) => ({ ...all, [mix.id]: t }))}
          onPrefs={keepPrefs}
          make={make}
          sendKey={sendKey("page")}
          sentUrl={send.k === "done" ? send.url : null}
          trouble={trouble}
          said={send.k === "done" ? `נשמר בתיקייה של ${lead}` : ""}
          hold={!!ask}
          onClose={() => {
            setOpen(false);
            setTrouble("");
          }}
        />
      )}

      {ask === "names" && (
        <Ask
          title="השמות אינם תואמים"
          question="לשמור את התמהיל בתיקייה של הליד בכל זאת?"
          rows={[
            { label: "הליד", value: lead },
            { label: "המסמך על הלוח", value: paper },
          ]}
          confirm="שמירה בכל זאת"
          tone="danger"
          onConfirm={() => {
            setAsk(null);
            void save(false);
          }}
          onClose={() => setAsk(null)}
        />
      )}
      {ask === "folder" && (
        <Ask
          title="לליד אין תיקיית מסמכים"
          question={`לפתוח תיקייה חדשה בשם ${lead} ולשמור בה את התמהיל?`}
          confirm="פתיחת תיקייה ושמירה"
          onConfirm={() => {
            setAsk(null);
            // something else came on screen meanwhile: that is a sending of its own
            if (revision.current === askedFor.current) void save(true);
            else onSend();
          }}
          onClose={() => setAsk(null)}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------- the page */

type Made = { bytes: Uint8Array; pages: number; missing: string[]; name: string };

function ExportPage({
  doc,
  input,
  onClient,
  onTitle,
  onPrefs,
  make,
  sendKey,
  sentUrl,
  trouble,
  said,
  hold,
  onClose,
}: {
  doc: MixDoc;
  input: Omit<MixPdfInput, "doc" | "date">;
  onClient: (v: string) => void;
  onTitle: (v: string) => void;
  onPrefs: (p: Prefs) => void;
  make: (d: MixDoc) => Promise<Made>;
  sendKey: React.ReactNode;
  sentUrl: string | null;
  /** Why the last send did not land, or why none can. */
  trouble: string;
  /** For a screen reader, which does not see the key change. */
  said: string;
  /** A question is open on top; Esc is its own. */
  hold: boolean;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [made, setMade] = useState<Made | null>(null);
  const [failed, setFailed] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  // The document follows the fields, a breath behind the typing.
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(
      () =>
        make(doc).then(
          (m) => live && (setMade(m), setFailed(false)),
          (e) => {
            console.error(e);
            if (live) setFailed(true);
          }
        ),
      made ? 180 : 0
    );
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [make, doc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !hold && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, hold]);
  useEffect(() => {
    // The board scrolls on <html> at some widths and on <body> at others.
    const prev = [document.body.style.overflow, document.documentElement.style.overflow];
    document.body.style.overflow = document.documentElement.style.overflow = "hidden";
    // The board behind is out of reach while this is open, for Tab as for the eye,
    // and closing returns to the key that opened it. A question asked from here
    // joins the body later, so it stays reachable.
    const back = document.activeElement as HTMLElement | null;
    const behind = Array.from(document.body.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el !== root.current && !el.inert);
    behind.forEach((el) => (el.inert = true));
    first.current?.focus({ preventScroll: true });
    return () => {
      [document.body.style.overflow, document.documentElement.style.overflow] = prev;
      behind.forEach((el) => (el.inert = false));
      back?.focus({ preventScroll: true });
    };
  }, []);

  const download = async () => {
    const { downloadPdf } = await import("../pdf/browser");
    // written again rather than taken from the preview, which may be a keystroke behind
    const m = await make(doc);
    downloadPdf(m.bytes, m.name);
  };
  const [saving, setSaving] = useState(false);

  return createPortal(
    <motion.div
      ref={root}
      dir="rtl"
      className="lgr-root mxp"
      data-v="v105"
      role="dialog"
      aria-modal="true"
      aria-label="ייצוא ל-PDF"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduce ? 0 : 0.18 }}
    >
      <header className="mxp-bar">
        <Logo size={28} />
        <h2 className="mxp-title">ייצוא ל-PDF</h2>
        <button type="button" className="lgr-act ms-auto" onClick={onClose} aria-label="סגירה">
          <X size={17} weight="bold" />
        </button>
      </header>

      <div className="mxp-body">
        <aside className="mxp-side">
          <div className="mxp-fields">
            <label className="lgr-sendo-input">
              <span>שם הלקוח</span>
              <input ref={first} value={input.client} maxLength={90} onChange={(e) => onClient(e.target.value)} placeholder="למשל: משפחת כהן" />
            </label>
            <label className="lgr-sendo-input">
              <span>כותרת</span>
              <input value={input.title} maxLength={90} onChange={(e) => onTitle(e.target.value)} placeholder="תמהיל משכנתא" />
            </label>

            <button
              type="button"
              role="switch"
              aria-checked={input.rates}
              className="mxp-switch"
              onClick={() => onPrefs({ rates: !input.rates, signers: input.signers })}
            >
              <span>הצגת הריבית בכל מסלול</span>
              <i aria-hidden />
            </button>

            <div className="mxp-line">
              <span id="mxp-sign">חותמים</span>
              <div className="lgr-econ-seg mxp-seg" role="group" aria-labelledby="mxp-sign">
                {([0, 1, 2] as const).map((n) => (
                  <button key={n} type="button" aria-pressed={input.signers === n} onClick={() => onPrefs({ rates: input.rates, signers: n })}>
                    {n === 0 ? "ללא" : n === 1 ? "אחד" : "שניים"}
                  </button>
                ))}
              </div>
            </div>

            {doc.unpriced > 0 && (
              <p className="mxp-note">
                <WarningCircle size={16} weight="fill" />
                {doc.unpriced === 1 ? "שורה אחת ללא תקופה אינה נכללת במסמך" : `${doc.unpriced} שורות ללא תקופה אינן נכללות במסמך`}
              </p>
            )}
            {!!made?.missing.length && (
              <p className="mxp-note">
                <WarningCircle size={16} weight="fill" />
                <span>
                  אין אפשרות להדפיס את התווים <bdi>{made.missing.join(" ")}</bdi>
                </span>
              </p>
            )}
          </div>

          <div className="mxp-acts">
            <Btn
              className="lgr-btn lgr-btn-primary mxp-wide"
              disabled={saving || failed}
              aria-busy={saving}
              onClick={async () => {
                setSaving(true);
                try {
                  await download();
                } catch (e) {
                  console.error(e);
                  setFailed(true);
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving ? <CircleNotch size={16} weight="bold" className="mxp-spin" /> : <DownloadSimple size={16} weight="bold" />}
              הורדת PDF
            </Btn>
            {sendKey}
            {trouble && (
              <p className="mxp-note" role="alert" data-bad="">
                <WarningCircle size={16} weight="fill" />
                {trouble}
              </p>
            )}
            <span className="mxp-said" role="status">
              {said}
            </span>
            {sentUrl && (
              <a className="mxp-link" href={sentUrl} target="_blank" rel="noopener noreferrer">
                פתיחה ב-Google Drive
                <ArrowSquareOut size={14} weight="bold" />
              </a>
            )}
          </div>
        </aside>

        <div className="mxp-desk" role="region" tabIndex={0} aria-label="תצוגת המסמך">
          {failed ? (
            <p className="mxp-fail" role="alert">
              יצירת ה-PDF נכשלה.
              <button type="button" className="mxp-link" onClick={() => make(doc).then((m) => (setMade(m), setFailed(false)), () => setFailed(true))}>
                ניסיון נוסף
              </button>
            </p>
          ) : (
            <Sheets bytes={made?.bytes ?? null} />
          )}
        </div>
      </div>
    </motion.div>,
    document.body
  );
}

/** The PDF's own pages. The old ones stay until the new ones are drawn, so typing never flickers. */
function Sheets({ bytes }: { bytes: Uint8Array | null }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [drawn, setDrawn] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const read = () => setWidth(Math.round(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!bytes || !width || !el) return;
    let live = true;
    let close: (() => void) | null = null;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const task = pdfjs.getDocument({ data: bytes.slice() });
      close = () => void task.destroy();
      const pdf = await task.promise;
      const sheets: HTMLCanvasElement[] = [];
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        if (!live) return;
        const scale = (width * dpr) / page.getViewport({ scale: 1 }).width;
        const view = page.getViewport({ scale });
        const c = document.createElement("canvas");
        c.className = "mxp-sheet";
        c.width = Math.round(view.width);
        c.height = Math.round(view.height);
        c.setAttribute("role", "img");
        c.setAttribute("aria-label", `עמוד ${i} מתוך ${pdf.numPages}`);
        await page.render({ canvasContext: c.getContext("2d")!, viewport: view }).promise;
        if (!live) return;
        sheets.push(c);
      }
      el.replaceChildren(...sheets);
      setDrawn(true);
    })().catch((e) => live && console.error(e));
    return () => {
      live = false;
      close?.();
    };
  }, [bytes, width]);

  return (
    <div className="mxp-sheets">
      <div ref={host} className="mxp-sheets-in" />
      {!drawn && <div className="mxp-sheet mxp-blank" aria-busy="true" />}
    </div>
  );
}
