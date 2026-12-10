// POST /api/simulator/report-archive — keeps every PDF dropped on a board.
//
// Two steps per file, both from app/aa102test/lib/archive.client.ts:
//
//   { step: "sign", sha256, size }
//     → { have: true }            the file is already kept; nothing to upload
//     → { signedUrl }             a one-time URL to PUT exactly this file to
//     → { error }                 cannot keep it (too big, no storage)
//
//   { step: "record", sha256?, upload, outcome, …what the reader found }
//     → { stored }                one `report_file` row in sim_events
//
// Open to every board, with or without a lead or a Fireberry cookie — the
// owner wants every drop kept, "no matter who is doing it". What keeps it from
// being an open upload slot: same-origin only, the path is fixed by the hash
// (the browser cannot pick it, or overwrite a kept file), the bucket takes
// PDFs up to 50 MB only, and an upload is read back and deleted unless it is
// a PDF that hashes to its name (reportArchive.ts#verifyKept).
//
// Never in the advisor's way: the client fires this after the board already
// has the rows, and every failure here is a recorded row, not an error shown.

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { FB_COOKIE, readCookieSession } from "@/app/simulator/lib/fblink";
import { ARCHIVE_EVENT, recordEvent, requestIp, requestUa } from "@/app/simulator/lib/telemetry";
import {
  ARCHIVE_MAX_BYTES,
  SHA256_RE,
  archiveDb,
  archivePath,
  isKept,
  signUpload,
  verifyKept,
} from "@/app/simulator/lib/reportArchive";

export const dynamic = "force-dynamic";
// Reading a just-uploaded letter back to hash it can take a few seconds.
export const maxDuration = 60;

const str = (max: number) => z.string().trim().max(max);
const sha = z.string().regex(SHA256_RE);
const count = z.number().int().min(0).max(2000);

const Sign = z.object({
  step: z.literal("sign"),
  sha256: sha,
  size: z.number().int().min(1),
});

const OUTCOMES = [
  "loaded", // read, and its rows went to the board
  "no-rows", // read, but nothing on it can be a row (only guarantees, all closed…)
  "duplicate", // the same document twice in one drop; the first copy loaded
  "image-only", // a scan / screenshot with no text layer
  "unreadable", // pdf.js could not open it
  "error", // the reader threw
  "unknown", // the tab never said (closed mid-read)
] as const;

const Record = z.object({
  step: z.literal("record"),
  sha256: sha.optional(),
  size: z.number().int().min(0).max(1e10),
  name: str(200),
  /** "uploaded" | "had" | "too-big" | "failed:<why>" — what the browser saw. */
  upload: str(200),
  outcome: z.enum(OUTCOMES),
  page: str(300),
  session_id: str(64).optional(),
  drop_id: str(64),
  drop_index: count,
  drop_count: count,
  kind: z.enum(["credit", "bank"]).optional(),
  bank: str(60).optional(),
  client_name: str(120).optional(),
  client_id: str(20).optional(),
  report_date: str(40).optional(),
  pages: count.optional(),
  mortgages: count.optional(),
  loans: count.optional(),
  skipped: count.optional(),
  total_balance: z.number().min(0).max(1e10).optional(),
  total_monthly: z.number().min(0).max(1e8).optional(),
  error: str(400).optional(),
  /** A bank letter sent in parts: the whole letter's name, and how many files. */
  letter: str(400).optional(),
  parts: count.optional(),
});

const Body = z.discriminatedUnion("step", [Sign, Record]);

/** A cross-site page must not be able to use this as an upload slot. */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** "/aa107test/123?tool=mix" → "aa107test"; "/simulator/board" → "board". */
function surfaceOf(page: string): string | null {
  const segs = page.split(/[?#]/)[0].split("/").filter(Boolean);
  if (segs[0] === "simulator" && segs[1]) return segs[1].slice(0, 40);
  return segs[0] ? segs[0].slice(0, 40) : null;
}

/** A lead in the board's own path (/aa105test/123), when lead saving puts one there. */
function leadOfPage(page: string): number | null {
  const m = page.match(/^\/[a-z0-9_-]+\/(\d{1,9})(?:[/?#]|$)/i);
  return m ? Number(m[1]) : null;
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "origin" }, { status: 403 });

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "bad-request" }, { status: 400 });
  }

  const db = archiveDb();

  if (body.step === "sign") {
    if (!db) return NextResponse.json({ error: "no-storage" });
    if (body.size > ARCHIVE_MAX_BYTES) return NextResponse.json({ error: "too-big" });
    if (await isKept(db, body.sha256)) return NextResponse.json({ have: true });
    try {
      return NextResponse.json(await signUpload(db, body.sha256));
    } catch (e) {
      return NextResponse.json({ error: String((e as Error)?.message || "sign-failed").slice(0, 200) });
    }
  }

  // ------------------------------------------------------------- record
  // Stored means the bytes are in the bucket under their own hash. A file
  // this drop uploaded is read back and checked; one that was already there
  // was checked when it first arrived. A failed or refused upload of a file
  // that is in fact there (two tabs dropping the same report) is still stored.
  let stored = false;
  let verifyError: string | undefined;
  if (db && body.sha256) {
    if (body.upload === "uploaded") {
      const v = await verifyKept(db, body.sha256);
      stored = v.ok;
      if (!v.ok) verifyError = v.error;
    } else {
      stored = await isKept(db, body.sha256);
    }
  }

  const session = readCookieSession(req.cookies.get(FB_COOKIE)?.value);
  await recordEvent({
    ts: new Date().toISOString(),
    event: ARCHIVE_EVENT,
    session_id: body.session_id || null,
    surface: surfaceOf(body.page),
    lead_id: session?.leadId ?? leadOfPage(body.page),
    operator: session?.operator || null,
    kind: body.kind ?? null,
    bank: body.bank || null,
    client_name: body.client_name || null,
    client_id: body.client_id || null,
    file_name: body.name,
    pages: body.pages ?? null,
    ok: body.outcome === "loaded",
    mortgages: body.mortgages ?? null,
    loans: body.loans ?? null,
    skipped: body.skipped ?? null,
    total_balance: body.total_balance ?? null,
    total_monthly: body.total_monthly ?? null,
    error: body.error || null,
    ip: requestIp(req),
    ua: requestUa(req),
    data: {
      sha256: body.sha256 ?? null,
      path: body.sha256 && stored ? archivePath(body.sha256) : null,
      stored,
      size: body.size,
      upload: body.upload,
      ...(verifyError ? { verify_error: verifyError } : {}),
      outcome: body.outcome,
      report_date: body.report_date ?? null,
      page: body.page,
      drop_id: body.drop_id,
      drop_index: body.drop_index,
      drop_count: body.drop_count,
      ...(body.letter ? { letter: body.letter, parts: body.parts ?? null } : {}),
      ...(session?.operatorSource ? { operator_source: session.operatorSource } : {}),
    },
  });

  return NextResponse.json({ stored });
}
