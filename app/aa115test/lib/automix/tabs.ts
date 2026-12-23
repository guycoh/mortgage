// THE THREE PRODUCTS OF THE SHEET (owner, 2026-12-22: "streamline it to מחזור משכנתא, איחוד, both"). The engine sorts its
// lines into four sections; גיוס הסכום (the money asked for, beside the mortgage as it is) is no product of its own for the
// advisor. It is a loan that leaves the mortgage alone, so it stands with איחוד; a client with nothing to consolidate has
// no such list, and it stands beside the refinances.

import type { Proposal } from "./types";

export type Tab = "refi" | "consolidate" | "together";
export const TABS: Tab[] = ["refi", "consolidate", "together"];

export function tabOf(p: Proposal, all: Proposal[]): Tab {
  const s = p.section ?? "refi";
  return s !== "cash" ? s : all.some((q) => q.section === "consolidate") ? "consolidate" : "refi";
}
