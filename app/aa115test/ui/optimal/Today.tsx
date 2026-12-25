"use client";

// THE CLIENT TODAY, one plate over the work: what is paid, for how long, what it comes to and what is owed. Its figures carry the
// names the open mix's figures carry under it, so the two are read one against the other.

import { Check } from "@phosphor-icons/react";
import { Logo, Nis, Pop } from "./bits";

export type Owed = { key: string; name: string; source: string; group: "mortgage" | "loan"; balance: number; n: number };
/** What becomes of a debt: ₪ that stay. */
export type Fate = Map<string, number> | null;
export type TodayRow = { label: string; value: React.ReactNode };

const MARKS = 4;
export function Today({ rows, note, debts, fate }: { rows: TodayRow[]; /** Against what every option is read, where it is not the plain day of today. */ note?: React.ReactNode; debts: Owed[]; fate: Fate }) {
  const names = Array.from(new Set(debts.map((d) => d.source || d.name)));
  const state = (d: Owed) => {
    if (!fate) return null;
    const stays = fate.get(d.key) ?? 0;
    if (stays < 1)
      return (
        <span className="op-fate" data-k="out">
          <Check size={13} weight="bold" aria-hidden />
          נסגר
        </span>
      );
    return <span className="op-fate">{stays >= d.balance - 1 ? "ללא שינוי" : <>נשאר <Nis v={stays} /></>}</span>;
  };
  return (
    <section className="op-today" aria-label="המצב היום">
      <h2>
        היום
        {note && <span>{note}</span>}
      </h2>
      {rows.map((r, i) => (
        <p key={r.label} data-lead={!i || undefined}>
          <span>{r.label}</span>
          <b>{r.value}</b>
        </p>
      ))}
      {debts.length > 0 && (
        <Pop
          label="יתרת החוב היום"
          start
          face={
            <>
              <span>יתרת חוב</span>
              <b>
                <Nis v={debts.reduce((a, d) => a + d.balance, 0)} />
                <span className="op-stack" aria-hidden>
                  {names.slice(0, names.length > MARKS + 1 ? MARKS : MARKS + 1).map((n) => (
                    <Logo key={n} name={n} size={22} />
                  ))}
                  {names.length > MARKS + 1 && <i>+{names.length - MARKS}</i>}
                </span>
              </b>
            </>
          }
        >
          <ul className="op-debts">
            {debts.map((d) => (
              <li key={d.key}>
                <Logo name={d.source || d.name} size={28} />
                <span>
                  <b>{d.name}</b>
                  {d.group === "mortgage" ? "משכנתא" : d.n > 1 ? `${d.n} הלוואות` : "הלוואה"}
                </span>
                <span>
                  <Nis v={d.balance} />
                  {state(d)}
                </span>
              </li>
            ))}
          </ul>
        </Pop>
      )}
    </section>
  );
}
