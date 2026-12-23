// /aa115test: CREDIS (owner, 2026-12-23). /aa111test's board and תמהיל אופטימלי in the CREDIS design, with who lends to this
// client (ui/match.css, components/Match.tsx) and the lenders' newer limits (lib/automix/policies.ts). It carries its own
// copy of the board (_102, _105), so nothing here can move /aa105test or any other page.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Simulator from "@/app/aa115test/_102/Simulator";
import { parseTool } from "@/app/aa115test/_102/lib/tools";
import { LenderMarks } from "./ui/LenderMarks";
import { CredisLogo, credisIcon, parseBrand } from "./brand/Credis";
import "./_105/board.css";
import "../aa107test/ledger.css";

type Search = Promise<{ lead?: string; tool?: string; brand?: string; ui?: string }>;

/** The redesign carries the logo; `?brand=` still tries another, `?ui=classic` is the page as it was. */
const DEFAULT_BRAND = "A-caps-ocean";

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const q = await searchParams;
  const brand = parseBrand(q.brand ?? (q.ui === "classic" ? undefined : DEFAULT_BRAND));
  return brand ? { title: "CREDIS", icons: { icon: { url: credisIcon(brand), type: "image/svg+xml", sizes: "any" } } } : {};
}

export default async function Aa111TestPage({ searchParams }: { searchParams: Search }) {
  const { lead, tool, brand: asked, ui } = await searchParams;
  const classic = ui === "classic";
  const brand = parseBrand(asked ?? (classic ? undefined : DEFAULT_BRAND));
  const initialTool = parseTool(tool);

  const id = Number(lead);
  if (Number.isFinite(id) && id > 0) {
    redirect(`/aa115test/${id}${initialTool === "mix" ? "" : `?tool=${initialTool}`}`);
  }

  return (
    <LenderMarks>
      <Simulator
        lead={null}
        initialTool={initialTool}
        variant="v105"
        base="/aa115test"
        autoMix="bounds"
        design={classic ? undefined : "credis"}
        brand={brand ? <CredisLogo brand={brand} cap={brand.mark === "B" ? 23 : 20} /> : undefined}
      />
    </LenderMarks>
  );
}
