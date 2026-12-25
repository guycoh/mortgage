"use client";

// כרטיסי אשראי: every card debt the loaded reports list, and whether it is a loan row on the master.
//
// IN THREE GROUPS, because that is the question the advisor has: what is counted in the table, what is left out of it, and what is not the
// client's own debt at all. A press moves a card between the first two, and it is seen to move.
//
// The tick is not a second copy of the state: it READS the master's rows (`source_refs`), so deleting a row in the ledger unticks it here.
// What the import brings by default is lib/cards#loanLikeCard; this is where the advisor overrules it.

import { motion, useReducedMotion } from "motion/react";
import { Check } from "@phosphor-icons/react";
import { BankIcon } from "./bankIcons";
import { lenderLabel } from "../lib/lenders";
import type { CardItem } from "../lib/cards";

const ils = (v: number) => Math.round(v).toLocaleString("he-IL");
const Sum = ({ v }: { v: number }) => (
  <span className="cc-num">
    <i>₪</i>
    {ils(v)}
  </span>
);

type Group = { id: "in" | "out" | "surety"; title: string; items: CardItem[] };

/** How much of the limit is used, as a line the length of the limit. */
function Used({ balance, limit }: { balance: number; limit: number }) {
  const over = limit > 0 && balance > limit;
  return (
    <div className="cc-used">
      <p>
        <Sum v={balance} />
        {limit > 0 && (
          <small>
            מתוך <Sum v={limit} />
          </small>
        )}
      </p>
      {limit > 0 && (
        <span className="cc-line" data-over={over || undefined} aria-hidden>
          <i style={{ width: `${Math.min(100, Math.max(1.5, (balance / limit) * 100))}%` }} />
        </span>
      )}
    </div>
  );
}

export default function CardsPanel({
  items,
  onBoard,
  onToggle,
  multiDoc,
}: {
  items: CardItem[];
  /** Refs that are rows on the master right now. */
  onBoard: Set<string>;
  onToggle: (item: CardItem, on: boolean) => void;
  /** Two reports loaded: each line says whose it is. */
  multiDoc: boolean;
}) {
  const still = useReducedMotion();
  if (!items.length) return null;
  const surety = (it: CardItem) => it.loan.role === "guarantor";
  const isOn = (it: CardItem) => it.refs.some((r) => onBoard.has(r));
  const groups: Group[] = [
    { id: "in" as const, title: "בטבלה, כהלוואה", items: items.filter(isOn) },
    { id: "out" as const, title: "מחוץ לטבלה", items: items.filter((it) => !isOn(it) && !surety(it)) },
    { id: "surety" as const, title: "הלקוח ערב", items: items.filter((it) => !isOn(it) && surety(it)) },
  ].filter((g) => g.items.length);

  return (
    <table className="cc" aria-label="כרטיסי אשראי">
      <colgroup>
        <col className="cc-c-pick" />
        <col className="cc-c-who" />
        <col className="cc-c-used" />
        <col className="cc-c-fig" />
        <col className="cc-c-fig" />
        <col className="cc-c-fig" />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th aria-label="בטבלה" />
          <th>גוף מימון</th>
          <th>יתרה מתוך המסגרת</th>
          <th>חיוב חודשי</th>
          <th>ריבית</th>
          <th>חודשים</th>
          <th>הערה</th>
        </tr>
      </thead>
      <tbody>
        {/* One flat list: a card that changes group is the same line in another place, so it keeps the focus and is seen to move. */}
        {groups.flatMap((g) => [
            <motion.tr key={`g-${g.id}`} layout={still ? false : "position"} transition={{ duration: 0.34, ease: [0.2, 0.75, 0.25, 1] }} className="cc-group" data-g={g.id}>
              <th colSpan={2} scope="rowgroup">
                {g.title} <b>{g.items.length}</b>
              </th>
              <td>
                <Sum v={g.items.reduce((s, it) => s + Math.round(it.loan.balance), 0)} />
              </td>
              <td colSpan={4} />
            </motion.tr>,
            ...g.items.map((it) => {
              const l = it.loan;
              const on = g.id === "in";
              const label = lenderLabel(l.source) || l.source;
              const rate = l.interest !== "" && Number.isFinite(Number(l.interest)) ? `${Number(l.interest)}%` : null;
              return (
                <motion.tr key={it.ref} layout={still ? false : "position"} transition={{ duration: 0.34, ease: [0.2, 0.75, 0.25, 1] }} className="cc-row" data-on={on || undefined} onClick={() => onToggle(it, !on)}>
                  <td>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      aria-label={`${label}, ${it.kind === "loan" ? "הלוואה" : "מסגרת אשראי"}, ${on ? "בטבלה" : "מחוץ לטבלה"}`}
                      title={on ? "הסרה מהטבלה" : "הוספה לטבלה כהלוואה"}
                      className="cc-pick"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggle(it, !on);
                      }}
                    >
                      <Check size={15} weight="bold" />
                    </button>
                  </td>
                  <td>
                    <div className="cc-who">
                      <span className="cc-card" data-kind={it.kind} aria-hidden>
                        <BankIcon source={l.source} size={20} />
                      </span>
                      <div>
                        <b title={l.source}>{label}</b>
                        <small>{[it.kind === "loan" ? "הלוואה מחברת כרטיסי אשראי" : "מסגרת מתחדשת", multiDoc ? it.clientName : ""].filter(Boolean).join(", ")}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Used balance={l.balance} limit={l.limit} />
                  </td>
                  <td className="cc-fig">{l.knownPayment > 0 ? <Sum v={l.knownPayment} /> : <em>לא דווח</em>}</td>
                  <td className="cc-fig">{rate ?? <em>לא דווח</em>}</td>
                  <td className="cc-fig">{Number(l.months) ? l.months : <em>ללא מועד</em>}</td>
                  <td>
                    <p className="cc-note">
                      {l.overdue > 0 && <span data-tone="bad">פיגור</span>}
                      {it.suggested && it.kind === "facility" && !on && <span>מומלץ להוסיף</span>}
                      {it.kind === "facility" && it.reason.replace(/\s+[—–]\s+/g, ", ")}
                    </p>
                  </td>
                </motion.tr>
              );
            }),
        ])}
      </tbody>
    </table>
  );
}
