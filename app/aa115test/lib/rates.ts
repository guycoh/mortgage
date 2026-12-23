// TODAY'S RATES, ASKED FOR BEFORE THEY ARE NEEDED. תמהיל אופטימלי prices new
// money on two answers from the server: the market (Bank of Israel averages and
// curves) and today's published anchors. Asked when the sheet opened, a slow
// answer arrived after the first mixes were already on the screen, and every one
// of them was built again under the reader's eyes. The board asks as soon as the
// client's debts are on it, and the sheet finds both waiting.
//
// The questions are the ones the sheet has always asked; only the moment moved.

import { TRACK_PATH, type MarketSnapshot } from "@/app/aa107test/lib/market";
import { BANK_RULES } from "@/lib/anchors/registry";
import type { AnchorResponse } from "@/lib/anchors/types";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";

/** A published rate stands for the day; an open tab asks again after a while. */
const FRESH = 10 * 60_000;
const kept = new Map<string, { at: number; answer: Promise<unknown> }>();

function once<T>(key: string, ask: () => Promise<T>): Promise<T> {
  const had = kept.get(key);
  if (had && Date.now() - had.at < FRESH) return had.answer as Promise<T>;
  const answer = ask();
  kept.set(key, { at: Date.now(), answer });
  // a failure is not an answer to keep
  answer.catch(() => kept.get(key)?.answer === answer && kept.delete(key));
  return answer;
}

export const askMarket = () =>
  once("market", async () => {
    const j = (await (await fetch("/api/aa107/market")).json()) as { snapshot?: MarketSnapshot };
    if (!j.snapshot) throw new Error("no snapshot");
    return j.snapshot;
  });

/** The client's own lender where it publishes a rule, else a bank that does. */
export function askAnchors(master: ImportedLoan[]) {
  const own = master.find((l) => !l.is_guarantor && l.group !== "loan" && l.source_bank);
  const name = own ? lenderOf(own.source_bank).name : "";
  const bank = BANK_RULES[name] ? name : "הפועלים";
  return once(`anchors:${bank}`, async () => {
    const r = await fetch("/api/simulator/anchors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rows: (["prime", "mlz", "mz"] as const).map((t) => ({ rowId: t, bank, pathId: TRACK_PATH[t], resetMonths: t === "prime" ? null : 60 })),
      }),
    });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as AnchorResponse;
  });
}

export function warm(master: ImportedLoan[]) {
  askMarket().catch(() => {});
  askAnchors(master).catch(() => {});
}
