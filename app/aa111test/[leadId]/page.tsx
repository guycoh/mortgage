// /aa111test/<leadId> — one lead's board with תמהיל אופטימלי and גבולות תמהיל.
// Same lead resolution as /aa105test/<leadId>.

import { notFound, redirect } from "next/navigation";
import { LEAD_SAVING_ENABLED, leadFreeUrl } from "@/app/simulator/lib/leadSaving";
import { createClient } from "@supabase/supabase-js";
import Simulator from "@/app/aa102test/Simulator";
import { parseTool } from "@/app/aa102test/lib/tools";
import "../../aa105test/board.css";
import "../../aa107test/ledger.css";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ leadId: string }> }) {
  const { leadId } = await params;
  return { title: `תמהיל אופטימלי · ליד ${leadId}` };
}

export default async function LeadBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ leadId: string }>;
  searchParams: Promise<{ tool?: string }>;
}) {
  const { leadId } = await params;
  const { tool } = await searchParams;
  // Lead saving is off (app/simulator/lib/leadSaving.ts): open the lead-free board.
  if (!LEAD_SAVING_ENABLED) redirect(leadFreeUrl("/aa111test", parseTool(tool)));
  const id = Number(leadId);
  if (!Number.isFinite(id) || id <= 0) notFound();

  const { data, error } = await supabase.from("leads").select("id, name").eq("id", id).limit(1);
  if (error || !data?.length) notFound();

  return <Simulator lead={data[0]} initialTool={parseTool(tool)} variant="v105" base="/aa111test" autoMix="bounds" />;
}
