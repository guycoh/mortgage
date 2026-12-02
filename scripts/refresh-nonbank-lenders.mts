// Snapshot the office's גופי מימון table (Supabase hacamm_funding_bodies + hacamm_funding_tracks, the
// /funding_bodies page and the sales desk read the same two tables) into
// app/aa105test/lib/automix/nonbank-lenders.json, which prices non-bank money in תמהיל אופטימלי.
//
//   npx tsx --tsconfig tsconfig.json scripts/refresh-nonbank-lenders.mts
//
// Kept: non-bank lenders' שפיצר tracks at a fixed unlinked rate (ק"צ, the track the engine lends a
// non-bank client on) that are not reverse/pension loans and carry a minimum rate. Banks are left out:
// their all-purpose second liens are bound by directive 329 and priced by the bank tier. Amount limits
// written only in the free-text תוספות column are read by hand below (AMOUNT) and must be checked after
// a refresh that changes those notes.
import { readFileSync, writeFileSync } from "node:fs";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8")
    .split(/\r?\n/)
    .map((l) => l.match(/^([A-Z_]+)=(.*)$/))
    .filter(Boolean)
    .map((m) => [m![1], m![2].replace(/^"|"$/g, "")])
);
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const get = async (path: string) => {
  const r = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
};

type Row = Record<string, unknown>;
const bodies: Row[] = await get("hacamm_funding_bodies?select=id,name");
const tracks: Row[] = await get("hacamm_funding_tracks?select=*");
const name = new Map(bodies.map((b) => [b.id, String(b.name).trim()]));

// Limits that live only in the free text (תוספות), read 2026-12-02.
const AMOUNT: Record<string, { min?: number; max?: number; lien?: "first" | "second" }[]> = {
  "now on": [{ min: 400_000, max: 8_000_000 }], // "עושים עד 8 מיליון ללווה … מינימום 400 אלף לעסקה"
  "מימון ישיר": [{ max: 1_000_000, lien: "second" }], // "דרגה שניה עד 1 מש"ח"
};

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const out = tracks
  .map((t) => ({ t, lender: name.get(t.funding_body_id) ?? "" }))
  .filter(({ t, lender }) => lender && !/^בנק/.test(lender) && t.amortization_schedule === "שפיצר" && t.track_type === 'ק"צ' && !t.reverse_or_pension && num(t.min_interest_all_purpose_percent) !== null)
  .map(({ t, lender }) => {
    const lien = t.mortgage_type === "דרגה שניה" ? "second" : "first";
    const lim = (AMOUNT[lender] ?? []).find((a) => !a.lien || a.lien === lien);
    return {
      lender,
      lien,
      floor: num(t.min_interest_all_purpose_percent)!,
      ltv: num(t.max_financing_percent),
      age: num(t.max_age),
      years: num(t.max_spread_years),
      feePct: num(t.file_opening_fee_percent),
      feeNis: num(t.file_opening_fee_nis),
      complex: !!t.complex_customers,
      restricted: !!t.restricted_customers,
      minAmount: lim?.min ?? null,
      maxAmount: lim?.max ?? null,
      exitFee: t.early_repayment_fee ? String(t.early_repayment_fee).trim() : null,
    };
  })
  .sort((a, b) => a.lien.localeCompare(b.lien) || a.floor - b.floor || a.lender.localeCompare(b.lender, "he"));

// Reverse and pension mortgages (הפוכה / פנסיונית), banks included: the pointer for clients of 60 and over.
// The minimum age is written only in the free text ("החל מגיל 65"); none written = the market's 60.
const reverse = tracks
  .filter((t) => t.reverse_or_pension && num(t.min_interest_all_purpose_percent) !== null)
  .map((t) => {
    const text = `${t.additions ?? ""} ${t.notes ?? ""}`;
    const m = text.match(/מגיל\s*(\d{2})/);
    return {
      lender: name.get(t.funding_body_id) ?? "",
      kind: String(t.reverse_or_pension),
      track: String(t.track_type ?? ""),
      schedule: String(t.amortization_schedule ?? ""),
      floor: num(t.min_interest_all_purpose_percent)!,
      ltv: num(t.max_financing_percent),
      minAge: m ? Number(m[1]) : null,
      years: num(t.max_spread_years),
    };
  })
  .sort((a, b) => (b.ltv ?? 0) - (a.ltv ?? 0) || a.floor - b.floor);
for (const r of reverse) console.log(`  reverse ${r.kind} ${r.lender} ${r.track} ${r.schedule} ${r.floor}% ltv ${r.ltv ?? "—"} from ${r.minAge ?? "—"}`);

const file = "app/aa105test/lib/automix/nonbank-lenders.json";
writeFileSync(file, JSON.stringify({ asOf: new Date().toISOString().slice(0, 10), source: "Supabase hacamm_funding_tracks (גופי מימון)", tracks: out, reverse }, null, 1) + "\n");
console.log(`${out.length} tracks → ${file}`);
for (const r of out) console.log(`  ${r.lien.padEnd(6)} ${String(r.floor).padStart(5)}%  ${r.lender}  ltv ${r.ltv ?? "—"} age ${r.age ?? "—"} years ${r.years ?? "—"} fee ${r.feePct ?? "—"}%${r.feeNis ? ` +₪${r.feeNis}` : ""}${r.complex ? " complex" : ""}`);
