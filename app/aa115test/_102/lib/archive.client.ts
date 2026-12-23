"use client";

// Keeps every PDF dropped on a board (app/simulator/lib/reportArchive.ts says
// why and where). Owner, 2026-12-10: the reports dropped here every day were
// lost; from now on each one is kept, whoever drops it, on every board.
//
// The advisor never waits on this and never sees it fail. The upload starts
// the moment the drop lands, beside the reader rather than after it, so the
// file is usually in the bucket before the rows are on the board — and a tab
// closed mid-read still leaves the file behind. The record of what the reader
// made of it follows once the reader is done (`settle`).
//
// Every PDF in the drop is kept, including the ones the reader refuses: a scan
// with no text layer, a letter it cannot parse — those are the most useful
// test material there is.

import type { ImportSummary } from "./credit";
import { sessionId } from "./track.client";

const ENDPOINT = "/api/simulator/report-archive";

export type DropOutcome =
  | "loaded"
  | "no-rows"
  | "duplicate"
  | "image-only"
  | "unreadable"
  | "error"
  | "unknown";

/** What the reader made of one dropped file. */
export interface DropFate {
  outcome: DropOutcome;
  kind?: "credit" | "bank";
  bank?: string;
  client_name?: string;
  client_id?: string;
  report_date?: string;
  pages?: number;
  mortgages?: number;
  loans?: number;
  skipped?: number;
  total_balance?: number;
  total_monthly?: number;
  error?: string;
  /** A bank letter sent in parts: the whole letter's name, and how many files. */
  letter?: string;
  parts?: number;
}

/** The fields a fate carries from a document the reader produced. */
export function fateOf(s: ImportSummary, pages: number): Omit<DropFate, "outcome"> {
  return {
    kind: s.kind,
    bank: s.bank?.bank || undefined,
    client_name: s.clientName || undefined,
    client_id: s.clientId || undefined,
    report_date: s.reportDate || undefined,
    pages,
    mortgages: s.mortgages.length,
    loans: s.others.length,
    skipped: s.skipped.reduce((n, x) => n + x.count, 0),
    total_balance: Math.max(0, Math.round(s.totalBalance)),
    total_monthly: Math.max(0, Math.round(s.totalMonthly)),
  };
}

/** Worse never overwrites better: a file whose first letter loaded stays "loaded". */
const RANK: Record<DropOutcome, number> = {
  loaded: 6,
  "no-rows": 5,
  duplicate: 4,
  error: 3,
  "image-only": 2,
  unreadable: 1,
  unknown: 0,
};

export function noteFate(fates: Map<File, DropFate>, file: File, fate: DropFate): void {
  const had = fates.get(file);
  if (!had || RANK[fate.outcome] > RANK[had.outcome]) fates.set(file, fate);
}

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    // the record is small; keepalive lets it outlive a tab closed right after the drop
    keepalive: body.step === "record",
  });
  return r.headers.get("content-type")?.includes("json") ? r.json() : { error: `http-${r.status}` };
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** The reader can hang on a broken PDF; the record goes out regardless. */
const READ_TIMEOUT_MS = 3 * 60_000;

async function keep(
  file: File,
  index: number,
  count: number,
  dropId: string,
  fates: Promise<Map<File, DropFate>>
): Promise<void> {
  let sha = "";
  let upload: string;
  try {
    sha = await sha256Hex(file);
    const signed = await post({ step: "sign", sha256: sha, size: file.size });
    if (signed.have) upload = "had";
    else if (typeof signed.signedUrl === "string") {
      const r = await fetch(signed.signedUrl, {
        method: "PUT",
        headers: { "content-type": "application/pdf", "x-upsert": "false" },
        body: file,
      });
      upload = r.ok ? "uploaded" : `failed:http-${r.status}`;
    } else upload = signed.error === "too-big" ? "too-big" : `failed:${String(signed.error || "sign")}`;
  } catch (e) {
    upload = `failed:${(e as Error)?.message || "network"}`;
  }

  const timeout = new Promise<null>((r) => setTimeout(() => r(null), READ_TIMEOUT_MS));
  const all = await Promise.race([fates, timeout]);
  const fate: DropFate = all?.get(file) ?? { outcome: "unknown" };

  await post({
    step: "record",
    ...(sha ? { sha256: sha } : {}),
    size: file.size,
    name: clip(file.name, 200),
    upload: clip(upload, 200),
    page: clip(window.location.pathname + window.location.search, 300),
    session_id: sessionId() || undefined,
    drop_id: dropId,
    drop_index: index,
    drop_count: count,
    ...fate,
    ...(fate.error ? { error: clip(fate.error, 400) } : {}),
    ...(fate.letter ? { letter: clip(fate.letter, 400) } : {}),
    ...(fate.client_name ? { client_name: clip(fate.client_name, 120) } : {}),
    ...(fate.client_id ? { client_id: clip(fate.client_id, 20) } : {}),
    ...(fate.bank ? { bank: clip(fate.bank, 60) } : {}),
  });
}

/**
 * Start keeping the PDFs of one drop. Call `settle` once the reader is done
 * with what it made of each file; files it says nothing about are "unknown".
 * Never throws, never blocks.
 */
export function archiveDrop(files: File[]): { settle: (fates: Map<File, DropFate>) => void } {
  let settle: (m: Map<File, DropFate>) => void = () => {};
  try {
    if (typeof window === "undefined" || !files.length || !crypto?.subtle) return { settle };
    const fates = new Promise<Map<File, DropFate>>((r) => (settle = r));
    const dropId = crypto.randomUUID();
    // A drop is a handful of files; each is hashed and sent on its own.
    files.slice(0, 25).forEach((f, i) => {
      void keep(f, i, files.length, dropId, fates).catch(() => {});
    });
  } catch {
    // Keeping the file is never worth breaking the drop.
  }
  return { settle: (m) => settle(m) };
}
