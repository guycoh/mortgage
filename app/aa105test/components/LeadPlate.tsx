"use client";

// Whose board this is: the lead's name and phone at the far end of the title row,
// on a board the sales desk opened from a lead. On every tool of the board and on
// every mix: the lead is the session's, not the tab's. Only who it is, never the
// state of the link (owner, 2026-12-20).

import { User } from "@phosphor-icons/react";
import { useDeskLead } from "../lib/deskLink";
import "../leadplate.css";

/** 0535550168, +972-53-5550168 → 053-5550168, as the desk writes it. Anything else
 *  as it was typed. */
export function phoneText(raw: string): string {
  const d = raw.replace(/[^\d+]/g, "").replace(/^(\+|00)?972/, "0").replace(/^00/, "0");
  if (/^0[57]\d{8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (/^0[2-489]\d{7}$/.test(d)) return `${d.slice(0, 2)}-${d.slice(2)}`;
  return raw.trim();
}

export default function LeadPlate() {
  const lead = useDeskLead();
  if (!lead) return null;
  return (
    <section className="ldp" aria-label="הליד">
      <span className="ldp-mark" aria-hidden>
        <User size={21} weight="fill" />
      </span>
      <div className="ldp-text">
        <p className="ldp-name" title={lead.name}>
          <bdi>{lead.name}</bdi>
        </p>
        {lead.phone && (
          <p className="ldp-phone">
            <bdi dir="ltr">{phoneText(lead.phone)}</bdi>
          </p>
        )}
      </div>
    </section>
  );
}
