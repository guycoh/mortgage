// The figures every drawing of the mix's band is made of: each track's money today and in the mix, and where it went (ui/mixflow.ts).
import { useMemo, useState } from "react";
import { ALL_PATH_IDS, PATH_LABEL, PATH_SHORT, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { provenanceOf, type Repays } from "@/app/aa115test/_102/lib/provenance";
import { bandOf, linksOf, moneyOf, type Link, type Seg } from "../mixflow";

export type BandProps = { rows: ImportedLoan[]; today?: ImportedLoan[] | null; repays?: Repays | null; pinned?: number | null; onPick?: (path: number) => void };
export const ils = (v: number) => `₪${Math.round(v).toLocaleString("he-IL")}`;
export const pct = (v: number) => (v >= 0.995 ? "100%" : v <= 0 ? "0%" : v < 0.01 ? "פחות מ־1%" : `${Math.round(v * 100)}%`);
export type Track = { path: number; name: string; short: string; now: number; was: number; shareNow: number; shareWas: number };

export function useBand({ rows, today, repays, pinned = null }: BandProps) {
  const [hover, setHover] = useState<number | null>(null);
  const m = useMemo(() => {
    const now = bandOf(rows);
    const was = today ? bandOf(today) : [];
    const sum = (xs: Seg[]) => xs.reduce((s, x) => s + x.amount, 0);
    const [total, totalWas] = [sum(now), sum(was)];
    const at = (xs: Seg[], p: number) => xs.find((x) => x.path === p)?.amount ?? 0;
    const same = was.length === now.length && Math.abs(total - totalWas) < totalWas * 0.005 && was.every((s, i) => s.path === now[i].path && Math.abs(s.amount / totalWas - now[i].amount / total) < 0.005);
    // (A copy nobody has touched is today's mix. One that refinances into the very same shares is not: the money moved.)
    const money = today && total > 0 && totalWas > 0 ? moneyOf(rows, today, repays) : null;
    const moved: Link[] = money ? linksOf(money) : [];
    const linked = moved.length > 0 && !(same && moved.every((l) => l.kept));
    const tracks: Track[] = ALL_PATH_IDS.filter((p) => at(now, p) || (linked && at(was, p))).map((p) => ({
      path: p, name: PATH_LABEL[p], short: PATH_SHORT[p], now: at(now, p), was: at(was, p),
      shareNow: total ? at(now, p) / total : 0, shareWas: totalWas ? at(was, p) / totalWas : 0,
    }));
    // One scale for the two rows, in shekels, as money is compared: a mix that borrows more is a longer row. Costs move the sum by a hair,
    // and under 2% the edges stay flush.
    const flush = Math.abs(total - totalWas) < Math.max(total, totalWas) * 0.02;
    const most = Math.max(total, linked ? totalWas : 0) || 1;
    // The optimizer's mixes say what was paid off; in a mix cut by hand only the track of the money is known.
    const refi = linked && !!provenanceOf(rows, today, repays);
    return { now, was, total, totalWas, linked, tracks, money: linked ? money : null, refi, scaleNow: flush && linked ? total : most, scaleWas: flush ? totalWas : most };
  }, [rows, today, repays]);
  return { ...m, hover, setHover, lit: hover ?? pinned };
}
export const say = (t: Track, linked: boolean) => `${t.name}: ${ils(t.now)}, ${pct(t.shareNow)}${linked ? `. היום ${ils(t.was)}, ${pct(t.shareWas)}` : ""}`;
