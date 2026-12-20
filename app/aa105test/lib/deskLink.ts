"use client";

// The board's link to the sales desk that opened it.
//
// דשבורד מכירות opens the simulator from a lead (פעולות נוספות → סימולטור משכנתא)
// with a one-time key in the address, after the #, where no server sees it. The
// two tabs then talk directly: the desk says whose lead this is, and a PDF goes
// from this tab to that one, which saves it in the lead's folder with the Drive
// login it already holds. Nothing about the client passes through our server,
// and this page never holds a Fireberry or Google credential.
//
// A board opened any other way has no desk behind it, and offers no sending.

import { useSyncExternalStore } from "react";

/** The desk inside Fireberry: <version>-<component id>.apps.fireberry.com. */
const DESK = /^https:\/\/\d+-3812c623-cc99-42c7-a966-8e9f48f1042d\.apps\.fireberry\.com$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const isDesk = (origin: string) => DESK.test(origin) || (process.env.NODE_ENV !== "production" && LOCAL.test(origin));

export type DeskLead = { name: string };
export type DeskLink =
  | { phase: "none" }
  /** Opened by a desk and talking to it. */
  | { phase: "linked"; lead: DeskLead }
  /** It was, and the desk is gone: its tab closed, or moved to another page. */
  | { phase: "lost"; lead: DeskLead };

export type SendResult = { ok: true; url: string | null } | { ok: false; code: string; words: string };

const LOST: SendResult = { ok: false, code: "LOST", words: "דשבורד המכירות נסגר. אפשר להוריד את הקובץ, או לפתוח את הסימולטור שוב מהליד." };

const NONE: DeskLink = { phase: "none" };
let state: DeskLink = NONE;
let key = "";
let origin = "";
const listeners: (() => void)[] = [];
const set = (next: DeskLink) => {
  state = next;
  listeners.slice().forEach((l) => l());
};

type Job = { seen: () => void; progress: (p: number) => void; end: (r: SendResult) => void };
const jobs: Record<string, Job> = {};

const desk = (): Window | null => {
  try {
    const o = window.opener as Window | null;
    return o && !o.closed ? o : null;
  } catch {
    return null;
  }
};

/** Only the key goes out before the desk has shown who it is. */
const hello = () => desk()?.postMessage({ t: "morgi:hello", v: 1, key }, "*");

function onMessage(e: MessageEvent) {
  const m = e.data as { t?: string; key?: string; id?: string; name?: unknown; p?: unknown; url?: unknown; code?: unknown; words?: unknown } | null;
  if (!m || typeof m !== "object" || typeof m.t !== "string" || m.t.indexOf("morgi:") !== 0) return;
  if (!isDesk(e.origin) || e.source !== window.opener || m.key !== key) return;
  if (m.t === "morgi:lead") {
    origin = e.origin;
    const name = String(m.name ?? "").trim().slice(0, 120);
    if (state.phase !== "linked" || state.lead.name !== name) set({ phase: "linked", lead: { name } });
    return;
  }
  const job = jobs[String(m.id)];
  if (!job) return;
  job.seen();
  if (m.t === "morgi:progress") job.progress(Math.max(0, Math.min(1, Number(m.p) || 0)));
  else if (m.t === "morgi:done") {
    const url = String(m.url ?? "");
    job.end({ ok: true, url: /^https:\/\/(drive|docs)\.google\.com\//.test(url) ? url : null });
  } else if (m.t === "morgi:fail") job.end({ ok: false, code: String(m.code ?? "FAILED"), words: String(m.words ?? "השמירה נכשלה").slice(0, 200) });
}

let started = false;
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  key = /[#&]desk=([\w-]{16,64})/.exec(window.location.hash)?.[1] ?? "";
  if (!key || !desk()) return;
  window.addEventListener("message", onMessage);
  // the desk may still be busy opening this very tab: ask until it answers
  let tries = 0;
  const ask = () => {
    if (state.phase !== "none" || tries++ > 20) return;
    hello();
    setTimeout(ask, 500);
  };
  ask();
  // Coming back to this tab is when it matters whether the desk is still there.
  const check = () => {
    if (document.visibilityState !== "visible" || state.phase === "none") return;
    if (desk()) hello();
    else if (state.phase === "linked") set({ phase: "lost", lead: state.lead });
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  setInterval(check, 60_000);
}

const subscribe = (l: () => void) => {
  start();
  listeners.push(l);
  return () => void listeners.splice(listeners.indexOf(l), 1);
};
export const useDeskLink = (): DeskLink =>
  useSyncExternalStore(
    subscribe,
    () => state,
    () => NONE
  );

/** The desk answers a file at once; silence means it is no longer there. */
const ANSWER_MS = 6_000;
const STALL_MS = 60_000;

/**
 * Save a PDF in the lead's folder. `makeFolder`: the advisor agreed to open one
 * for a lead that has none — without it the desk answers NO_FOLDER. `id` names
 * this one saving: sent again after a silence, the desk answers for the first
 * instead of saving the file twice.
 */
export function sendToLead(file: { name: string; bytes: Uint8Array }, opts: { id: string; makeFolder?: boolean; onProgress?: (p: number) => void }): Promise<SendResult> {
  const to = desk();
  if (state.phase === "none") return Promise.resolve(LOST);
  if (!to || !origin) {
    set({ phase: "lost", lead: state.lead });
    return Promise.resolve(LOST);
  }
  const lead = state.lead;
  return new Promise((resolve) => {
    const id = opts.id;
    let timer = 0;
    const end = (r: SendResult) => {
      window.clearTimeout(timer);
      delete jobs[id];
      resolve(r);
    };
    const wait = (ms: number, r: SendResult, lost: boolean) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (lost) set({ phase: "lost", lead });
        end(r);
      }, ms);
    };
    jobs[id] = {
      seen: () => wait(STALL_MS, { ok: false, code: "STALLED", words: "השמירה לא הסתיימה. כדאי לבדוק במסמכים של הליד לפני ניסיון נוסף." }, false),
      progress: (p) => opts.onProgress?.(p),
      end,
    };
    wait(ANSWER_MS, LOST, true);
    const copy = file.bytes.slice().buffer;
    to.postMessage({ t: "morgi:file", v: 1, key, id, name: file.name, makeFolder: !!opts.makeFolder, bytes: copy }, origin, [copy]);
  });
}
