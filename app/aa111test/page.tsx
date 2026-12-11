// /aa111test — /aa110test's board and תמהיל אופטימלי, plus גבולות תמהיל (2026-12-12):
// the advisor's hard boundaries per track (at least 20% prime, at least 30% מ"צ…),
// every מחזור goal built again inside them and shown under the optimizer's own
// answer (app/aa105test/components/MixBounds). /aa110test stays as it was.

import { redirect } from "next/navigation";
import Simulator from "@/app/aa102test/Simulator";
import { parseTool } from "@/app/aa102test/lib/tools";
import "../aa105test/board.css";
import "../aa107test/ledger.css";

export default async function Aa111TestPage({
  searchParams,
}: {
  searchParams: Promise<{ lead?: string; tool?: string }>;
}) {
  const { lead, tool } = await searchParams;
  const initialTool = parseTool(tool);

  const id = Number(lead);
  if (Number.isFinite(id) && id > 0) {
    redirect(`/aa111test/${id}${initialTool === "mix" ? "" : `?tool=${initialTool}`}`);
  }

  return <Simulator lead={null} initialTool={initialTool} variant="v105" base="/aa111test" autoMix="bounds" />;
}
