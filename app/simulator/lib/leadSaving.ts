// THE switch for lead-attached simulators. One line to flip.
//
// false (2026-12-10, owner's call "for now"): no simulator is tied to a lead.
//   - The Fireberry "סימולטור תמהילים" button (/simulator/fb/<id>) and the old
//     /simulator/board cookie link both land on plain /aa105test — no lead is
//     looked up, created or attached.
//   - Every /<version>/<leadId> route redirects to the same version without the id.
//   - No version shows the lead picker, the lead chip or the save button
//     ("בחרו ליד כדי לשמור").
//
// true: everything behaves exactly as before — signed door, cookie, board
// redirect to /aa105test/<lead>, pickers and saving. Nothing was deleted; all
// the lead logic is still in place behind this flag.
export const LEAD_SAVING_ENABLED = false;

/** The lead-free URL of a simulator version, keeping ?tool= when it is not the default. */
export function leadFreeUrl(base: string, tool?: string | null): string {
  return tool && tool !== "mix" ? `${base}?tool=${encodeURIComponent(tool)}` : base;
}
