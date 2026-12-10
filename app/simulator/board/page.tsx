// /simulator/board — the board the Fireberry link leads to.
//
// There is no id in this URL. The lead comes from the httpOnly cookie the
// door handed out, which is the whole point: with nothing to edit, there is
// nothing to enumerate. Lose the cookie (or wait twelve hours) and you go back
// to the record in Fireberry and click again.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
// For now this route only checks the cookie and sends the lead on to
// /aa105test/<id> (see the bottom of BoardPage).
import { parseTool } from "@/app/aa102test/lib/tools";
import { FB_COOKIE, readCookieSession } from "../lib/fblink";
import { recordEvent } from "../lib/telemetry";
import { LEAD_SAVING_ENABLED, leadFreeUrl } from "../lib/leadSaving";

export const dynamic = "force-dynamic";
export const metadata = { title: "סימולטור תמהילים" };

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

export default async function BoardPage({
  searchParams,
}: {
  /** ?tool=reverse / ?tool=ability opens straight on that instrument, so a
   *  Fireberry button can point at the reverse calculator or the capacity check
   *  for a client rather than landing on the ledger and asking the advisor to
   *  switch. All three routes that render this component honour it. */
  searchParams: Promise<{ tool?: string }>;
}) {
  const { tool } = await searchParams;
  // Lead saving is off (../lib/leadSaving.ts): an old cookie link opens the
  // plain board too, never one tied to a lead.
  if (!LEAD_SAVING_ENABLED) redirect(leadFreeUrl("/aa105test", parseTool(tool)));
  const session = readCookieSession((await cookies()).get(FB_COOKIE)?.value);
  if (!session) redirect("/simulator/denied?r=expired");
  const leadId = session.leadId;

  const { data } = await supabase.from("leads").select("id, name").eq("id", leadId).limit(1);
  const lead = data?.[0];
  if (!lead) redirect("/simulator/denied?r=invalid");

  // The render itself is the "someone actually reached the board" event —
  // door_entry only proves the link worked.
  void recordEvent({
    ts: new Date().toISOString(),
    event: "board_view",
    surface: "board",
    lead_id: lead.id,
    lead_name: lead.name ?? null,
    operator: session.operator || null,
  });

  // TEMPORARY (2026-12-02, owner's call): the Fireberry link lands on
  // /aa105test for this lead instead of rendering the locked board here.
  // The cookie gate above still decides who gets through. To restore, bring
  // back the <Simulator lead={lead} endpoint="/api/simulator/mixes" locked
  // initialTool={parseTool(tool)} variant="v105" /> render from git history.
  const initialTool = parseTool(tool);
  redirect(`/aa105test/${lead.id}${initialTool === "mix" ? "" : `?tool=${initialTool}`}`);
}
