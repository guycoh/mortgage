// The report archive from the command line: every PDF dropped on a board
// (app/simulator/lib/reportArchive.ts), for building test corpora.
//
//   npx tsx --tsconfig tsconfig.json scripts/report-archive.mts list [--days 30]
//   npx tsx --tsconfig tsconfig.json scripts/report-archive.mts pull <dir> [--days 30] [--kind credit|bank] [--outcome loaded|no-rows|image-only|unreadable|error|unknown|duplicate]
//   npx tsx --tsconfig tsconfig.json scripts/report-archive.mts orphans
//
// `pull` writes each distinct file once, as <first-seen-date>_<kind>_<bank>_<sha8>.pdf,
// plus index.json with every drop of each file. The files are real clients'
// reports: <dir> must be OUTSIDE the repo (e.g. ../report-drops), and the
// script refuses a folder inside it.
//
// `orphans` lists stored files with no drop record — a tab closed before the
// reader finished. The file is kept either way.

import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const BUCKET = "report-drops";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^"|"$/g, "")])
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const [cmd = "list", ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const days = Number(flag("days") ?? 30);

type Drop = {
  id: number;
  ts: string;
  surface: string | null;
  operator: string | null;
  lead_id: number | null;
  kind: string | null;
  bank: string | null;
  client_name: string | null;
  client_id: string | null;
  file_name: string | null;
  pages: number | null;
  ok: boolean | null;
  error: string | null;
  data: { sha256?: string; stored?: boolean; outcome?: string; size?: number; upload?: string; report_date?: string; letter?: string } | null;
};

async function drops(): Promise<Drop[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const out: Drop[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("sim_events")
      .select("id, ts, surface, operator, lead_id, kind, bank, client_name, client_id, file_name, pages, ok, error, data")
      .eq("event", "report_file")
      .gte("ts", since)
      .order("ts", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as Drop[]));
    if (!data || data.length < 1000) return out;
  }
}

const kb = (n?: number) => (n == null ? "" : `${Math.round(n / 1024)}KB`);

if (cmd === "list") {
  const rows = await drops();
  for (const d of rows) {
    console.log(
      [
        d.ts.slice(0, 16).replace("T", " "),
        (d.surface ?? "").padEnd(10),
        (d.data?.outcome ?? "").padEnd(10),
        (d.kind ?? "").padEnd(6),
        (d.bank ?? "").padEnd(10),
        d.data?.stored ? "stored" : `NOT STORED (${d.data?.upload ?? ""})`,
        (d.data?.sha256 ?? "").slice(0, 8),
        kb(d.data?.size),
        d.client_name ?? "",
        d.file_name ?? "",
        d.error ? `— ${d.error}` : "",
      ].join("  ")
    );
  }
  const distinct = new Set(rows.filter((d) => d.data?.stored).map((d) => d.data!.sha256));
  console.log(`\n${rows.length} drops in ${days} days · ${distinct.size} distinct files stored`);
} else if (cmd === "pull") {
  const dir = path.resolve(rest[0] ?? "../report-drops");
  const repo = path.resolve(".");
  if (dir === repo || dir.startsWith(repo + path.sep)) {
    console.error(`Refusing ${dir}: client reports must stay outside the repo.`);
    process.exit(1);
  }
  mkdirSync(dir, { recursive: true });
  const kind = flag("kind");
  const outcome = flag("outcome");
  const rows = (await drops()).filter(
    (d) => d.data?.stored && d.data.sha256 && (!kind || d.kind === kind) && (!outcome || d.data.outcome === outcome)
  );
  const bySha = new Map<string, Drop[]>();
  for (const d of rows) bySha.set(d.data!.sha256!, [...(bySha.get(d.data!.sha256!) ?? []), d]);

  const safe = (s: string) => s.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-|-$/g, "").slice(0, 30);
  const index: Record<string, unknown>[] = [];
  let fetched = 0;
  for (const [sha, ds] of bySha) {
    const first = ds[0];
    const name = `${first.ts.slice(0, 10)}_${first.kind ?? "unknown"}_${safe(first.bank ?? "") || "x"}_${sha.slice(0, 8)}.pdf`;
    const file = path.join(dir, name);
    if (!existsSync(file)) {
      const { data, error } = await db.storage.from(BUCKET).download(`pdf/${sha}.pdf`);
      if (error || !data) {
        console.error(`✗ ${sha.slice(0, 8)} ${first.file_name}: ${error?.message}`);
        continue;
      }
      writeFileSync(file, Buffer.from(await data.arrayBuffer()));
      fetched++;
    }
    index.push({ file: name, sha256: sha, drops: ds.map(({ data, ...d }) => ({ ...d, ...data })) });
  }
  writeFileSync(path.join(dir, "index.json"), JSON.stringify(index, null, 2));
  console.log(`${bySha.size} files (${fetched} new) → ${dir}`);
} else if (cmd === "orphans") {
  const recorded = new Set((await drops()).map((d) => d.data?.sha256).filter(Boolean));
  const all: { name: string; created_at: string; metadata?: { size?: number } }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db.storage.from(BUCKET).list("pdf", { limit: 1000, offset });
    if (error) throw new Error(error.message);
    all.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const orphans = all.filter((o) => !recorded.has(o.name.replace(/\.pdf$/, "")));
  for (const o of orphans) console.log(o.created_at.slice(0, 16), o.name, kb(o.metadata?.size));
  console.log(`\n${all.length} files stored · ${orphans.length} without a drop record in the last ${days} days`);
} else {
  console.error(`Unknown command "${cmd}". Use list, pull <dir>, or orphans.`);
  process.exit(1);
}
