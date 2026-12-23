"use client";

// The board's link to the sales desk that opened it.
//
// דשבורד מכירות opens the simulator from a lead (פעולות נוספות → סימולטור משכנתא)
// with the lead's id in the address, after the #, where no server sees it. The two
// tabs then talk directly: the desk says the lead's name and phone, and a PDF goes
// from this tab to that one, which saves it in the lead's folder with the Drive
// login it already holds. Nothing about the client passes through our server, and
// this page never holds a Fireberry or Google credential.
//
// A BOARD OPENED FROM A LEAD STAYS CONNECTED TO IT (owner, 2026-12-20). Fireberry
// throws the desk's page away whenever its tab is refreshed or moves on, so the
// link is to the lead and not to the page that happened to open us: any desk in
// that tab will do, one is looked for all the time, and a file sent with none in
// sight opens the desk again. The person sees the lead, never the state of a link.
//
// A board opened any other way has no lead and no desk.

import { useSyncExternalStore } from "react";

const COMPONENT = "3812c623-cc99-42c7-a966-8e9f48f1042d";
/** The desk inside Fireberry: <version>-<component id>.apps.fireberry.com. */
const DESK = new RegExp(`^https://\\d+-${COMPONENT}\\.apps\\.fireberry\\.com$`);
/** Fireberry, opened on the desk. */
const DESK_PAGE = `https://app.fireberry.com/app/link/${COMPONENT}`;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const isDesk = (origin: string) => DESK.test(origin) || (process.env.NODE_ENV !== "production" && LOCAL.test(origin));

export type DeskLead = { name: string; phone: string };
export type SendResult = { ok: true; url: string | null } | { ok: false; code: string; words: string };

const fail = (code: string, words: string): SendResult => ({ ok: false, code, words });
const NO_DESK = fail("NO_DESK", "דשבורד המכירות לא נפתח, והקובץ לא נשמר. אפשר להוריד אותו ולצרף למסמכים של הליד.");
const STALLED = fail("STALLED", "השמירה לא הסתיימה. כדאי לבדוק במסמכים של הליד לפני ניסיון נוסף.");

/* ---------------------------------------------------------------- the lead */

let key = "";
/** The lead's id, "" on a board no desk opened. */
export function deskKey(): string {
  if (!key && typeof window !== "undefined") key = /[#&]desk=([\w-]{6,64})/.exec(window.location.hash)?.[1] ?? "";
  return key;
}

/** Kept for this tab, so a refresh here still knows whose board it is. */
const KEPT = "aa105.desk:";
let lead: DeskLead | null = null;
const listeners: (() => void)[] = [];
function setLead(next: DeskLead) {
  if (lead?.name === next.name && lead.phone === next.phone) return;
  lead = next;
  try {
    sessionStorage.setItem(KEPT + key, JSON.stringify(lead));
  } catch {}
  listeners.slice().forEach((l) => l());
}

/* ------------------------------------------------------------- the windows */

/** The desk that answered last, its address, and the Fireberry tab it stands in. */
let desk: Window | null = null;
let origin = "";
let tab: Window | null = null;
/** It answers. */
let up = false;

const open = (w: Window | null): w is Window => !!w && !w.closed;
/** Every frame of Fireberry's tab. A window's frames may be counted and spoken to
 *  from another site; nothing in them can be read. */
function frames(w: Window | null, depth = 1, out: Window[] = []): Window[] {
  try {
    for (let i = 0; w && i < w.length && out.length < 40; i++) {
      out.push(w[i] as Window);
      if (depth < 3) frames(w[i] as Window, depth + 1, out);
    }
  } catch {}
  return out;
}

/* ------------------------------------------------------------ the messages */

type Job = { seen: () => void; progress: (p: number) => void; end: (r: SendResult) => void };
const jobs: Record<string, Job> = {};

function onMessage(e: MessageEvent) {
  const m = e.data as { t?: string; key?: string; id?: string; name?: unknown; phone?: unknown; call?: unknown; p?: unknown; url?: unknown; code?: unknown; words?: unknown } | null;
  if (!m || typeof m !== "object" || !isDesk(e.origin) || !e.source) return;
  const from = e.source as Window;
  if (m.t === "morgi:here") return hello(from, e.origin);
  if (m.key !== key) return;
  unanswered = 0;
  if (m.t === "morgi:lead") {
    // the desk we asked, or one that called this tab itself: once both tabs were
    // refreshed it still knows this one, and this one no longer knows it. A desk
    // that did not open this board itself answers without the name.
    desk = from;
    origin = e.origin;
    tab = desk.top ?? tab;
    const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
    if (m.name !== undefined) setLead({ name: text(m.name, 120), phone: text(m.phone, 30) });
    if (up && !m.call) return;
    up = true;
    return beat();
  }
  const job = jobs[String(m.id)];
  if (!job) return;
  job.seen();
  if (m.t === "morgi:progress") job.progress(Math.max(0, Math.min(1, Number(m.p) || 0)));
  else if (m.t === "morgi:done") {
    const url = String(m.url ?? "");
    job.end({ ok: true, url: /^https:\/\/(drive|docs)\.google\.com\//.test(url) ? url : null });
  } else if (m.t === "morgi:fail") job.end(fail(String(m.code ?? "FAILED"), String(m.words ?? "השמירה נכשלה").slice(0, 200)));
}

const hello = (w: Window, to: string) => w.postMessage({ t: "morgi:hello", v: 2, key }, to);

/** One loop: say hello to the desk, or while there is none ask every frame of its
 *  tab who is there. The lead's id goes to a desk only, the question says nothing. */
let unanswered = 0;
let timer = 0;
function beat() {
  window.clearTimeout(timer);
  if (up && (!open(desk) || unanswered >= 3)) {
    up = false;
    // what that desk was saving went with it: perhaps saved, perhaps not
    if (!open(desk)) Object.keys(jobs).forEach((id) => jobs[id].end(STALLED));
  }
  if (!open(desk) && !open(tab)) return; // until a desk calls, or is opened again
  unanswered++;
  // before it has answered even once, the desk is the page that gave us the id
  if (open(desk)) hello(desk, origin || "*");
  if (!up) frames(tab).forEach((w) => w.postMessage({ t: "morgi:who", v: 2 }, "*"));
  timer = window.setTimeout(beat, up ? 3_000 : 1_000);
}

let started = false;
function start() {
  if (started || !deskKey()) return;
  started = true;
  try {
    lead = JSON.parse(sessionStorage.getItem(KEPT + key) || "null") as DeskLead | null;
  } catch {}
  desk = window.opener as Window | null;
  tab = desk?.top ?? null;
  window.addEventListener("message", onMessage);
  beat();
  // coming back from Fireberry, where the desk was perhaps just refreshed
  window.addEventListener("focus", beat);
  window.addEventListener("hashchange", () => {
    // another lead's address in this tab is another board
    if (window.location.hash.indexOf(`desk=${key}`) < 0) window.location.reload();
  });
  // refreshed or closed: the desk calls back a tab that is still there
  window.addEventListener("pagehide", () => up && desk?.postMessage({ t: "morgi:bye", v: 2, key }, origin));
}

const subscribe = (l: () => void) => {
  start();
  listeners.push(l);
  return () => void listeners.splice(listeners.indexOf(l), 1);
};
/** The lead this board was opened from, null on any other board. */
export const useDeskLead = (): DeskLead | null =>
  useSyncExternalStore(
    subscribe,
    () => lead,
    () => null
  );

/* ------------------------------------------------------------------ a file */

const answers = async (ms: number) => {
  for (const until = Date.now() + ms; !up && Date.now() < until; ) await new Promise((r) => setTimeout(r, 100));
  return up;
};

/**
 * A desk to send through. Call it first thing on the click: one that is only
 * being refreshed gets a moment, and then Fireberry is opened on the desk in a
 * tab of its own, which the browser allows for a few seconds after a click.
 */
async function reach(): Promise<boolean> {
  up = false; // it answered a moment ago; whether it does now is the question
  beat();
  if (await answers(2_500)) return true;
  // by name: one this board opened before comes to the front as it stands
  const page = window.open("", "morgi-desk");
  if (!page) return false;
  tab = page;
  beat();
  if (await answers(800)) return true;
  page.location.href = DESK_PAGE;
  return answers(60_000);
}

/** The desk takes a file at once; silence means it is no longer there. */
const TAKEN_MS = 6_000;
const STALL_MS = 60_000;

/**
 * Save a PDF in the lead's folder. `make` builds it once there is a desk to take
 * it. `makeFolder`: the advisor agreed to open one for a lead that has none —
 * without it the desk answers NO_FOLDER. `id` names the document, and marks its
 * file in the folder: sent again, the one that had landed is the answer.
 */
export async function sendToLead(
  make: () => Promise<{ name: string; bytes: Uint8Array }>,
  opts: { id: string; makeFolder?: boolean; onProgress?: (p: number) => void }
): Promise<SendResult> {
  let file: { name: string; bytes: Uint8Array } | null = null;
  const build = async () => (file ??= await make());
  const r = await sendOnce(build, opts);
  if (r !== STALLED || open(desk)) return r;
  // the desk went in the middle of it, and its upload with it: once more, through
  // the one that came back
  const again = await sendOnce(build, opts);
  return again === NO_DESK ? STALLED : again;
}

async function sendOnce(build: () => Promise<{ name: string; bytes: Uint8Array }>, opts: { id: string; makeFolder?: boolean; onProgress?: (p: number) => void }): Promise<SendResult> {
  const { id } = opts;
  if (!(await reach())) return NO_DESK;
  const file = await build();
  // refreshed while the file was being made: it is on its way back
  if (!open(desk)) {
    beat();
    await answers(20_000);
  }
  const to = desk;
  if (!open(to)) return NO_DESK;
  return new Promise((resolve) => {
    let clock = 0;
    const wait = (ms: number, then: () => void) => {
      window.clearTimeout(clock);
      clock = window.setTimeout(then, ms);
    };
    const end = (r: SendResult) => {
      window.clearTimeout(clock);
      delete jobs[id];
      resolve(r);
    };
    jobs[id] = { seen: () => wait(STALL_MS, () => end(STALLED)), progress: (p) => opts.onProgress?.(p), end };
    wait(TAKEN_MS, () => end(STALLED));
    const copy = file.bytes.slice().buffer;
    to.postMessage({ t: "morgi:file", v: 2, key, id, name: file.name, makeFolder: !!opts.makeFolder, bytes: copy }, origin, [copy]);
  });
}
