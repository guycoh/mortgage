// The archive of every PDF dropped on the simulator.
//
// Owner, 2026-12-10: the boards are used daily and the documents dropped on
// them were lost — the PDF was decoded in the tab and never kept. From now on
// every PDF dropped on any board (whoever drops it, whatever the reader made of
// it) is kept for our own collection and as test material.
//
// Two halves, both in the Supabase project the app already uses:
//
//   - the FILE, in the private Storage bucket `report-drops`, at
//     `pdf/<sha256>.pdf`. The path is the content hash, so the same report
//     dropped ten times is stored once, and a path can be re-derived from the
//     bytes. Private: only the service role reads it, and the browser never
//     holds a key that can list or download a single file.
//   - the DROP, one `report_file` row in `sim_events` per file per drop: who
//     (the board cookie's lead + operator when there is one, ip, user agent),
//     where (which board), and what the reader made of it (kind, bank, client,
//     counts, or why it failed). `data.sha256` joins it to the file.
//
// sim_events and not a new table on purpose: DDL on this project has no
// working route right now (the PAT and the MCP both answer 401), and the
// table already has a column for nearly everything a drop says. The console
// filters these rows out (telemetry.ts#loadEvents), so they never count as
// activity there.
//
// The browser uploads straight to Storage on a signed URL minted here, so a
// 12 MB bank letter never passes through a Vercel function (4.5 MB body cap).
// After the upload the server reads the object back and checks it is a PDF
// whose bytes hash to its name; anything else is deleted.

import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const ARCHIVE_BUCKET = "report-drops";
/** Supabase's own per-file ceiling on this plan; larger drops are recorded, not stored. */
export const ARCHIVE_MAX_BYTES = 50 * 1024 * 1024;

export const SHA256_RE = /^[0-9a-f]{64}$/;

export const archivePath = (sha256: string) => `pdf/${sha256}.pdf`;

export function archiveDb(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || url.includes("placeholder")) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Create the bucket the first time it is needed — a fresh project needs no manual step. */
async function ensureBucket(db: SupabaseClient): Promise<void> {
  const { error } = await db.storage.createBucket(ARCHIVE_BUCKET, {
    public: false,
    fileSizeLimit: ARCHIVE_MAX_BYTES,
    allowedMimeTypes: ["application/pdf"],
  });
  // Two first drops racing each other both try; the loser's "already exists" is fine.
  if (error && !/exist/i.test(error.message)) throw error;
}

// Storage words a missing bucket two ways, depending on its version.
const missingBucket = (e: { message?: string } | null) =>
  !!e && /bucket not found|related resource does not exist/i.test(e.message ?? "");

/** Is this file already kept? A failure to tell reads as "no", so the upload is tried. */
export async function isKept(db: SupabaseClient, sha256: string): Promise<boolean> {
  try {
    const { data } = await db.storage.from(ARCHIVE_BUCKET).exists(archivePath(sha256));
    return data === true;
  } catch {
    return false;
  }
}

/** A one-time upload URL for exactly this file's path. Never overwrites a kept file. */
export async function signUpload(
  db: SupabaseClient,
  sha256: string
): Promise<{ signedUrl: string } | { error: string }> {
  const path = archivePath(sha256);
  let res = await db.storage.from(ARCHIVE_BUCKET).createSignedUploadUrl(path);
  if (missingBucket(res.error)) {
    await ensureBucket(db);
    res = await db.storage.from(ARCHIVE_BUCKET).createSignedUploadUrl(path);
  }
  if (res.error || !res.data) return { error: String(res.error?.message || "sign-failed").slice(0, 200) };
  return { signedUrl: res.data.signedUrl };
}

/**
 * Read a just-uploaded object back and hold it to its name: a PDF whose bytes
 * hash to the path. The signed URL only fixes WHERE the browser may write, not
 * what it writes, so this is what makes a path in the archive mean "this file".
 * A mismatch is removed rather than left to pass as a real report.
 */
export async function verifyKept(
  db: SupabaseClient,
  sha256: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const path = archivePath(sha256);
  const { data, error } = await db.storage.from(ARCHIVE_BUCKET).download(path);
  if (error || !data) return { ok: false, error: String(error?.message || "not-found").slice(0, 200) };
  const bytes = Buffer.from(await data.arrayBuffer());
  const isPdf = bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"));
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (isPdf && hash === sha256) return { ok: true };
  await db.storage.from(ARCHIVE_BUCKET).remove([path]).catch(() => {});
  return { ok: false, error: isPdf ? "hash-mismatch" : "not-a-pdf" };
}
