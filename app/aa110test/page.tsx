// /aa110test — the /aa105test board plus תמהיל אופטימלי, the goal-driven mix
// builder (app/aa105test/components/AutoMix), with איחוד against a property
// rebuilt (2026-12-10). /aa107test keeps the builder as it was, for comparison.

import { redirect } from "next/navigation";
import Simulator from "@/app/aa102test/Simulator";
import { parseTool } from "@/app/aa102test/lib/tools";
import "../aa105test/board.css";
import "../aa107test/ledger.css";

export default async function Aa110TestPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string; tool?: string }>;
}) {
  const { lead, tool } = await searchParams;
  const initialTool = parseTool(tool);

  const id = Number(lead);
  if (Number.isFinite(id) && id > 0) {
    redirect(`/aa110test/${id}${initialTool === "mix" ? "" : `?tool=${initialTool}`}`);
  }

  return <Simulator lead={null} initialTool={initialTool} variant="v105" base="/aa110test" autoMix />;
}
