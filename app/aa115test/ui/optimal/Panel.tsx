"use client";

// THE OPEN OPTION: three figures, what the money is lent on, line by line down to what is paid a month, and beside it who
// gives it, in order. What stays as it is has a line too, so the table adds up to the payment over it.

import { Fragment, useEffect, useState } from "react";
import { CredisMark } from "@/app/aa115test/brand/Credis";
import type { MixTaker, Proposal } from "@/app/aa115test/lib/automix/types";
import type { BalloonDeal, BalloonSet } from "@/app/aa115test/lib/automix/balloon";
import type { TrackKey } from "@/app/aa107test/lib/market";
import { groupsOf } from "@/app/aa115test/lib/automix/deal";
import { Chance, inkOf, Logo, Mark, Nis, Num, Pc, Rich, span, toSpan, trackName, type Tone } from "./bits";

export type Stays = { what: string; balance: number; monthly: number } | null;

/** One figure of the open option: what it is, how much, and against today. */
export type Fact = { label: string; value: React.ReactNode; under?: React.ReactNode };

/** The open option in a name and three figures. The figures carry the names today's strip gives its own. */
export function Head({ name, tag, facts, children }: { name: string; tag?: string | null; facts: Fact[]; /** The way into its file. */ children?: React.ReactNode }) {
  return (
    <header className="op-ph">
      <div>
        <h2>
          {name}
          {tag && (
            <em>
              <CredisMark size={13} />
              {tag}
            </em>
          )}
        </h2>
        {children && <span>{children}</span>}
      </div>
      <div className="op-figs">
        {facts.map((f, i) => (
          <p key={f.label} data-lead={!i || undefined}>
            <span>{f.label}</span>
            <b>{f.value}</b>
            {f.under}
          </p>
        ))}
      </div>
    </header>
  );
}

function lotsOf(p: Proposal): { name: string | null; of: number[] }[] {
  const all = p.tranches.map((_, i) => i);
  const [bank, second] = [p.bankTo?.name, p.lender];
  if (!p.twoLenders || !bank || !second) return [{ name: null, of: all }];
  const theirs = all.filter((i) => p.tranches[i].lender === second.key);
  return theirs.length && theirs.length < all.length ? [{ name: bank, of: all.filter((i) => !theirs.includes(i)) }, { name: second.name, of: theirs }] : [{ name: null, of: all }];
}

export function Mix({ p, stays }: { p: Proposal; stays: Stays }) {
  const sum = p.tranches.reduce((a, t) => a + t.amount, 0) + (stays?.balance ?? 0);
  const paid = p.tranches.reduce((a, t) => a + t.monthly, 0) + (stays?.monthly ?? 0);
  const [hot, setHot] = useState<number | null>(null);
  // (The band stays when another mix takes its place, and moves to it: a line pointed at was the last one's.)
  useEffect(() => setHot(null), [p]);
  /** Of two lenders, each one's own loans under its name: that is what each is asked for. */
  const lots = lotsOf(p);
  // (One track on two lines is one colour on the band: said once.)
  const cuts = [...p.tranches.map((t, i) => ({ i, v: t.amount, ink: inkOf(t.track), name: trackName(t.track) })), ...(stays ? [{ i: -1, v: stays.balance, ink: "var(--op-stay)", name: "ללא שינוי" }] : [])];
  return (
    <section className="op-mix" aria-label="התמהיל">
      <div className="op-cut" aria-hidden onPointerLeave={() => setHot(null)}>
        {cuts.map((c) => {
          const share = (100 * c.v) / (sum || 1);
          return (
            <i key={c.i} data-stays={c.i < 0 || undefined} data-dim={(hot !== null && hot !== c.i) || undefined} onPointerEnter={() => setHot(c.i)} style={{ flexGrow: c.v, background: c.ink }}>
              {share >= 11 && (
                <span>
                  {share >= (c.i < 0 ? 27 : 17) && c.name} <Num>{Math.round(share)}%</Num>
                </span>
              )}
            </i>
          );
        })}
      </div>
      <table>
        <thead>
          <tr>
            <th>מסלול</th>
            <th>סכום</th>
            <th>תקופה</th>
            <th>ריבית</th>
            <th>החזר חודשי</th>
          </tr>
        </thead>
        <tbody onPointerLeave={() => setHot(null)}>
          {lots.map((lot) => (
            <Fragment key={lot.name ?? "one"}>
              {lot.name && (
                <tr className="op-lot">
                  <th scope="rowgroup">
                    <span>
                      <Logo name={lot.name} size={24} />
                      {lot.name}
                    </span>
                  </th>
                  <td>
                    <Nis v={lot.of.reduce((a, i) => a + p.tranches[i].amount, 0)} />
                  </td>
                  <td />
                  <td />
                  <td>
                    <Nis v={lot.of.reduce((a, i) => a + p.tranches[i].monthly, 0)} />
                  </td>
                </tr>
              )}
              {lot.of.map((i) => {
                const t = p.tranches[i];
                return (
                  <tr key={`${t.track}-${t.segment}-${i}`} data-hot={hot === i || undefined} onPointerEnter={() => setHot(i)}>
                    <td>
                      <Mark track={t.track} />
                      <b>{trackName(t.track)}</b>
                      {t.schedule ? (
                        <span>
                          {t.schedule === 3 ? "בלון חלקי" : "בלון מלא"}
                          {t.end && (
                            <>
                              , <Nis v={t.end.due} /> ב-<Num>{t.end.year}</Num>
                            </>
                          )}
                        </span>
                      ) : (
                        t.segment === "allPurpose" && <span>לכל מטרה</span>
                      )}
                    </td>
                    <td>
                      <Nis v={t.amount} />
                    </td>
                    <td>{span(t.years * 12)}</td>
                    <td>
                      <Pc v={t.rate} d={2} />
                    </td>
                    <td>
                      <Nis v={t.monthly} />
                    </td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
          {stays && (
            <tr data-stays data-hot={hot === -1 || undefined} onPointerEnter={() => setHot(-1)}>
              <td colSpan={1}>
                <Mark />
                {stays.what}
              </td>
              <td>
                <Nis v={stays.balance} />
              </td>
              <td />
              <td />
              <td>
                <Nis v={stays.monthly} />
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td>סך הכול</td>
            <td>
              <Nis v={sum} />
            </td>
            <td />
            <td />
            <td>
              <Nis v={paid} />
            </td>
          </tr>
        </tfoot>
      </table>
      {!p.tranches.length && <p className="op-note">אין כסף חדש בתמהיל הזה.</p>}
    </section>
  );
}

/* ---------------------------------------------------------------- lenders */

const takes = (t: { tone: Tone }) => t.tone !== "no";
const Tabs = ({ yes, no, refused, onPick, end }: { yes: number; no: number; refused: boolean; onPick: (r: boolean) => void; end?: React.ReactNode }) => (
  <header className="op-gh">
    <h3>גופי מימון</h3>
    <div role="tablist" aria-label="גופי מימון">
      <button type="button" role="tab" aria-selected={!refused} onClick={() => onPick(false)}>
        צפויים לאשר <b>{yes}</b>
      </button>
      {no > 0 && (
        <button type="button" role="tab" aria-selected={refused} onClick={() => onPick(true)}>
          צפויים לסרב <b>{no}</b>
        </button>
      )}
    </div>
    {end}
  </header>
);

/** Those that say no: a reason, and whose it is. */
function Refusals({ no }: { no: MixTaker[] }) {
  return (
    <ul className="op-refuse">
      {groupsOf(no).map((g) => (
        <li key={g.key}>
          <p>
            <b>{g.who}</b>
            <span>
              <Rich text={g.why} />
            </span>
          </p>
          <span className="op-logos">
            {g.names.map((n, i) => (
              <span key={n} title={n}>
                <Logo name={n} size={24} />
                {g.shares?.[i] && <Num>{g.shares[i]}</Num>}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What has to be said of the list as a whole: whose money the count leaves out, and what another lender would have to take as well. */
function notesOf(p: Proposal): React.ReactNode[] {
  const { list, co, kept } = p.who!;
  const out: React.ReactNode[] = [];
  if (co && list.some((t) => t.leans))
    out.push(
      <>
        יחס ההחזר חושב ללא <Nis v={co.pays} /> שמשלם לווה נוסף. נדרש אישור גוף המימון.
      </>,
    );
  if (kept && list.some((t) => !t.mine && takes(t)))
    out.push(
      <>
        מעבר לגוף אחר מחייב מחזור מלא, כולל <Nis v={kept} /> שנשארים בבנק הנוכחי.
      </>,
    );
  return out;
}

const FEW = 3;
/** Rows before the rest fold. */
const ROOM = 9;
export function Givers({ p, waiting, onPrices }: { p: Proposal; /** The lenders were not asked yet. */ waiting?: boolean; onPrices?: () => void }) {
  const list = p.who?.list ?? [];
  const yes = list.filter(takes);
  const no = list.filter((t) => !takes(t));
  const [refused, setRefused] = useState(false);
  const [all, setAll] = useState(false);
  const bank = p.twoLenders && p.bankTo && !yes.find((t) => t.mine && t.name === p.bankTo!.name) ? p.bankTo : null;
  const apart = p.who?.lien === "second" && !p.twoLenders && new Set(yes.map((t) => t.kind === "bank")).size > 1;
  const shown = all || yes.length <= ROOM + 1 ? yes : yes.slice(0, ROOM);
  const notes = p.who ? notesOf(p) : [];
  if (waiting)
    return (
      <section className="op-givers" aria-label="גופי המימון לתמהיל הזה" aria-busy>
        <header className="op-gh">
          <h3>גופי מימון</h3>
        </header>
        <div className="op-ghosts" data-list aria-hidden>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <i key={i} />
          ))}
        </div>
      </section>
    );
  return (
    <section className="op-givers" aria-label="גופי המימון לתמהיל הזה">
      <Tabs
        yes={yes.length}
        no={no.length}
        refused={refused}
        onPick={setRefused}
        end={
          onPrices && (
            <button type="button" className="op-link" onClick={onPrices}>
              ריביות ותנאים
            </button>
          )
        }
      />
      {refused ? (
        <Refusals no={no} />
      ) : (
        <>
          {bank && (
            <p className="op-first">
              {p.who && <Nis v={p.who.amount} />} {p.onFreeProperty ? "על הנכס הנוסף" : "בדרגה שנייה"}, אצל אחד מאלה:
            </p>
          )}
          {yes.length > 0 && (
            <ol className="op-list">
              {shown.map((t, i) => (
                <li key={t.name} data-mine={t.mine || undefined}>
                  <span>{i + 1}</span>
                  <Logo name={t.name} size={34} />
                  <span>
                    <bdi>{t.name}</bdi>
                    <span>
                      <Chance tone={t.tone} words />
                    </span>
                    {(t.own || apart) && <em>{apart ? (t.kind === "bank" ? "דרגה ראשונה" : "דרגה שנייה") : "הבנק הנוכחי"}</em>}
                  </span>
                  <span>
                    {t.monthly !== null && (
                      <b>
                        <Nis v={t.monthly} />
                      </b>
                    )}
                    {t.load !== null && (
                      <span title={`התקרה אצלם: ${Math.round(100 * t.cap)}%${t.kind === "bank" ? ". לפי חישוב הבנק, שלא סופר הלוואות שמסתיימות בקרוב" : ""}`}>
                        <span className="op-of">יחס החזר </span>
                        <Pc v={100 * t.load} />
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {!yes.length && <p className="op-note">לא נמצא גוף שצפוי לאשר את התמהיל.</p>}
          {shown.length < yes.length && (
            <button type="button" className="op-link" onClick={() => setAll(true)}>
              עוד {yes.length - shown.length} גופים
            </button>
          )}
          {notes.map((n, i) => (
            <p key={i} className="op-note">
              {n}
            </p>
          ))}
          {/* (Where hardly anyone takes it, why the others do not is the next question.) */}
          {yes.length <= FEW && no.length > 0 && (
            <>
              <h4>סיבות לסירוב</h4>
              <Refusals no={no} />
            </>
          )}
        </>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- balloon */

const KIND = { part: "בלון חלקי", full: "בלון מלא" } as const;
const LIEN = { first: "דרגה ראשונה", second: "דרגה שנייה" } as const;
export const setKey = (s: Pick<BalloonSet, "lien" | "kind">) => `${s.lien}-${s.kind}`;
export const kindName = (k: BalloonDeal["kind"]) => KIND[k];
export const lienName = (l: "first" | "second") => LIEN[l];
export const balloonName = (d: Pick<BalloonDeal, "lien" | "kind">) => `${KIND[d.kind]}, ${LIEN[d.lien]}`;
const TRACKS: Record<BalloonDeal["track"], TrackKey> = { prime: "prime", klz: "klz", kz: "kz" };

/** Every lender that gives this balloon. A row pressed is the deal that is opened, read and made. */
export function BalloonTable({ set, open, onPick, costWord }: { set: BalloonSet; open: string | null; onPick: (d: BalloonDeal) => void; costWord: string }) {
  const yes = set.list.filter(takes);
  const no = set.list.filter((d) => !takes(d));
  const [refused, setRefused] = useState(false);
  const said = new Map<string, string[]>();
  for (const d of no) said.set(d.why ?? "", [...(said.get(d.why ?? "") ?? []), d.lender]);
  const d = yes.find((x) => x.id === open) ?? null;
  return (
    <section className="op-givers" data-balloon aria-label="גופי המימון לבלון">
      <Tabs yes={yes.length} no={no.length} refused={refused || !yes.length} onPick={setRefused} />
      {refused || !yes.length ? (
        <ul className="op-refuse">
          {Array.from(said).map(([why, names]) => (
            <li key={why}>
              <p>
                <b>{names.length <= 2 ? names.join(", ") : `${names.length} גופים`}</b>
                <span>
                  <Rich text={why} />
                </span>
              </p>
              <span className="op-logos">
                {names.map((n) => (
                  <span key={n} title={n}>
                    <Logo name={n} size={24} />
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th>גוף מימון</th>
                <th>ריבית</th>
                <th>עמלה</th>
                <th>החזר חודשי</th>
                <th>יחס החזר</th>
                <th>לפירעון בסוף</th>
                <th>{costWord}</th>
                <th>פירעון מוקדם</th>
              </tr>
            </thead>
            <tbody>
              {yes.map((x) => (
                <tr key={x.id} data-mine={x.id === open || undefined}>
                  <td>
                    <button type="button" disabled={x.cost === null} aria-pressed={x.id === open} onClick={() => onPick(x)}>
                      <Logo name={x.lender} size={24} />
                      <bdi>{x.lender}</bdi>
                      <Chance tone={x.tone} />
                    </button>
                  </td>
                  {x.cost === null ? (
                    <td colSpan={7}>המחיר לא ידוע, לבקש הצעה</td>
                  ) : (
                    <>
                      <td>
                        <Pc v={x.rate!} d={2} /> <span className="op-of">{trackName(TRACKS[x.track])}</span>
                      </td>
                      <td>
                        <Nis v={x.fee} />
                        {x.feeGuess && <em>הערכה</em>}
                      </td>
                      <td>
                        <Nis v={x.monthly!} />
                      </td>
                      <td data-tone={x.heavy ? "bad" : undefined}>{x.load !== null && <Pc v={100 * x.load} />}</td>
                      <td>
                        <Nis v={x.end!} />
                      </td>
                      <td>
                        <Nis v={x.total!} />
                      </td>
                      <td>{x.exit?.replace(/^פירעון מוקדם:? ?/, "") ?? <span className="op-of">לא ידוע</span>}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {d && (
            <p className="op-note">
              בתום הבלון שיעור המימון צפוי לעמוד על <b><Num>{Math.round(100 * d.endShare!)}%</Num></b>
              {d.lien === "second" && ", כולל המשכנתא"}. הפירעון במכירת הנכס או במחזור.
              {d.heavy && (
                <>
                  {" "}
                  <b data-tone="bad">
                    יחס ההחזר <Pc v={100 * d.load!} />
                    {d.asks === false ? `. ${d.lender} לא בודק הכנסה, אבל הלקוח ישלם את זה כל חודש.` : ". לא ידוע אם הגוף בודק הכנסה."}
                  </b>
                </>
              )}
              {d.says && (
                <>
                  {" "}
                  <b>התנאי אצל {d.lender}: {d.says}.</b>
                </>
              )}
              {d.leans && " ההחזר עומד בתקרה רק ללא החלק של הלווה הנוסף. נדרש אישור גוף המימון."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
