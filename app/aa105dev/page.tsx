// /aa105dev — /aa105test's board with what is still being tried out on it.
//
// Now (2026-12-20): ייצוא ל-PDF on a proposal, and sending that PDF to the lead's
// folder when דשבורד מכירות opened the board from a lead. In Fireberry only נועם
// אבני's desk opens this address; everyone else's opens /aa105test, unchanged.
// When the owner is done trying it, `mixPdf` moves to /aa105test's pages.

import type { Metadata } from "next";
import Simulator from "@/app/aa102test/Simulator";
import { parseTool } from "@/app/aa102test/lib/tools";
import "../aa105test/board.css";

export const metadata: Metadata = { title: "סימולטור תמהילים", robots: { index: false, follow: false } };

export default async function Aa105DevPage({ searchParams }: { searchParams: Promise<{ tool?: string }> }) {
  const { tool } = await searchParams;
  return <Simulator lead={null} initialTool={parseTool(tool)} variant="v105" base="/aa105dev" noPicker mixPdf />;
}
