"use client";

// THE CLIENT'S HEALTH ON THE SHEET (owner, 2026-12-24): one key beside the client's name says the level and the reason, and
// opens WHO WILL TAKE THIS CLIENT: bank or not, which of them, and each problem at each lender. Then why: what the report
// shows, and the year month by month. What the client should do about it is not said here ("the point, at the moment, is not
// to guide the customer"): health.ts still knows it (todo, after).
// Every word and figure is lib/automix/health.ts and takers.ts; nothing is computed here.

import { Fragment, useMemo } from "react";
import { CaretDown, Check, X } from "@phosphor-icons/react";
import { BankIcon } from "@/app/aa115test/_102/components/bankIcons";
import { Strength, StrengthCell, toneOfMark, WORD } from "@/app/aa115test/components/Match";
import type { Health, HealthLayer, Problem, Reason } from "@/app/aa115test/lib/automix/health";
import type { BalloonFacts } from "@/app/aa115test/lib/automix/balloon";
import { isVague, RANK, sentenceOf, sideOf, takersOf, type Taker, type Takers } from "@/app/aa115test/lib/automix/takers";
import type { BankFit } from "@/app/aa115test/lib/automix/types";
import { Pop } from "./Pop";
import "./health.css";

const short = (name: string) => name.replace(/^ה?בנק ה?/, "").replace(/ טפחות$/, "");
/** One reason, and whose. */
function Whose({ names, who, why, most }: { names: string[]; who: string; why: string; most?: number }) {
  return (
    <li>
      <Stack names={names} most={most} />
      <b>
        {/* (Each name on its own: a Latin one beside a Hebrew one turned the order of the two.) */}
        {who === names.join(", ") || who === names.map(short).join(", ") ? (
          names.map((n, i) => (
            <Fragment key={n}>
              {i ? ", " : ""}
              <bdi>{short(n)}</bdi>
            </Fragment>
          ))
        ) : (
          <bdi>{who}</bdi>
        )}
      </b>
      <span>{why}</span>
    </li>
  );
}

/** Lenders by their marks, one over the edge of the next. */
function Stack({ names, most = 5, size = 26 }: { names: string[]; most?: number; size?: number }) {
  return (
    <span className="rt-stack" title={names.join(", ")} style={{ "--rt-mark": `${size}px` } as React.CSSProperties}>
      {names.slice(0, most).map((n) => (
        <span key={n}>
          <BankIcon source={n} size={size} />
        </span>
      ))}
    </span>
  );
}

const mm = (m: { month: number; year: number }) => `${String(m.month).padStart(2, "0")}/${m.year}`;
const lateWords = (b: number) => (b >= 6 ? "פיגור של 180 יום ומעלה" : `פיגור של ${b * 30} עד ${b * 30 + 29} יום`);

function Why({ x }: { x: Reason }) {
  return (
    <li data-weight={x.weight}>
      <b>{x.short}</b>
      {(x.detail || x.who) && <span>{[x.who, x.detail].filter(Boolean).join(": ")}</span>}
    </li>
  );
}

function Layer({ x }: { x: HealthLayer }) {
  return (
    <div className="mx-hl-layer" data-mood={x.mood}>
      <dt>
        <i aria-hidden />
        {x.title}
      </dt>
      <dd>{x.reasons.length ? <ul>{x.reasons.map((r, i) => <Why key={`${r.kind}-${i}`} x={r} />)}</ul> : <p>{x.say}</p>}</dd>
    </div>
  );
}

/** The report's twelve months: what was late and what came back. Only the lanes with something in them. */
const lanesOf = (strip: Health["strip"]) =>
  [
    { id: "home", name: "משכנתא", at: (m: Health["strip"][number]) => m.home, say: lateWords },
    { id: "other", name: "הלוואות, כרטיסים ועו״ש", at: (m: Health["strip"][number]) => m.other, say: lateWords },
    { id: "back", name: "תשלומים שחזרו", at: (m: Health["strip"][number]) => (m.returned ? 2 : 0), say: () => "תשלום שחזר" },
  ].filter((l) => strip.some((m) => l.at(m) > 0));
function Months({ strip, lanes }: { strip: Health["strip"]; lanes: ReturnType<typeof lanesOf> }) {
  return (
    <section>
      <h4>חודש אחרי חודש</h4>
      <div className="mx-hl-months" role="img" aria-label={lanes.map((l) => `${l.name}: ${strip.filter((m) => l.at(m) > 0).map((m) => `${mm(m)} ${l.say(l.at(m))}`).join(", ")}`).join(". ")}>
        {lanes.map((l) => (
          <div key={l.id}>
            <span>{l.name}</span>
            <div>
              {strip.map((m) => (
                <i key={mm(m)} data-b={l.at(m) || m.told ? Math.min(3, l.at(m)) : "none"} title={`${mm(m)}: ${l.at(m) ? l.say(l.at(m)) : m.told ? "תקין" : "עוד לא דווח"}`} />
              ))}
            </div>
          </div>
        ))}
        <p>
          <span>{mm(strip[0])}</span>
          <span>{mm(strip[strip.length - 1])}</span>
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ who takes */

/** Bank, or not: the best answer on that side, and who gives it. */
function Side({ name, xs }: { name: string; xs: Taker[] }) {
  const s = sideOf(xs);
  return (
    <div className="mx-hl-side1" data-tone={s.tone}>
      <span>{name}</span>
      {s.tone === "no" ? <b className="mx-hl-no">לא</b> : <Strength tone={s.tone} />}
      {s.names.length > 0 && (
        <p>
          <Names xs={s.names} />
          {s.more ? ` ועוד ${s.more}` : ""}
        </p>
      )}
    </div>
  );
}

function Row({ t, problems }: { t: Taker; problems: Problem[] }) {
  return (
    <tr data-tone={t.tone}>
      <th scope="row">
        <span>
          <BankIcon source={t.name} size={24} />
          <bdi>{t.name}</bdi>
          {t.own && <em>הבנק הנוכחי</em>}
          {t.behind && !t.own && <em>דרגה שנייה</em>}
        </span>
        {(t.limits.length > 0 || t.was) && t.tone !== "no" && (
          <ul>
            {t.was && <li data-was>{t.was}</li>}
            {t.limits.map((l) => (
              <li key={l.say} data-past={l.past || undefined}>
                {l.past ? <X size={11} weight="bold" aria-label="מעבר לגבול" /> : <Check size={11} weight="bold" aria-label="בתוך הגבול" />}
                {l.say}
              </li>
            ))}
          </ul>
        )}
      </th>
      {problems.map((p) => {
        const m = t.marks.find((x) => x.sign === p.sign);
        // (A balloon is asked only about what is open.)
        if (!m) return <td key={p.sign} />;
        const tone = toneOfMark(m);
        return (
          <td key={p.sign}>
            <StrengthCell tone={tone} title={`${t.name}, ${p.word}: ${m.limit ?? WORD[tone]}`} />
          </td>
        );
      })}
      <td>{t.tone === "no" ? <span className="mx-hl-no">לא</span> : <Strength tone={t.tone} />}</td>
    </tr>
  );
}

const Names = ({ xs }: { xs: string[] }) => (
  <>
    {xs.map((n, i) => (
      <span key={n}>
        {i ? ", " : ""}
        <bdi>{n}</bdi>
      </span>
    ))}
  </>
);

/** Those that will not, by the reason: seven banks that stop at one thing are one line, by their marks. */
function Nots({ xs }: { xs: Taker[] }) {
  const by = new Map<string, Taker[]>();
  // (Stopped by the income, each at its own limit: one reason, with the range.)
  const limit = (x: Taker) => /^ההחזר הנמוך ביותר עדיין מעל (\d+)%/.exec(x.why ?? "")?.[1] ?? null;
  for (const x of xs) {
    const k = `${x.kind === "bank"}|${limit(x) ? "income" : x.why ?? ""}`;
    by.set(k, [...(by.get(k) ?? []), x]);
  }
  const why = (ts: Taker[]) => {
    const caps = ts.map((x) => Number(limit(x)));
    const [lo, hi] = [Math.min(...caps), Math.max(...caps)];
    return limit(ts[0]) && lo !== hi ? `ההחזר הנמוך ביותר עדיין מעל הגבול שלהם, ${lo}% עד ${hi}% מההכנסה` : ts[0].why ?? "";
  };
  return (
    <ul className="rt-no">
      {Array.from(by, ([k, ts]) => (
        <Whose key={k} names={ts.map((t) => t.name)} who={ts.length <= 2 ? ts.map((t) => t.name).join(", ") : `${ts.length} ${ts[0].kind === "bank" ? "בנקים" : "חוץ בנקאיים"}`} why={why(ts)} />
      ))}
    </ul>
  );
}

function Who({ takers, problems, onAll, title }: { takers: Takers; problems: Problem[]; onAll: () => void; title: string }) {
  // (One row each for those that have an answer. Of the rest only the names: seven rows of אולי say one thing.)
  const yes = (xs: Taker[]) => xs.filter((x) => x.tone !== "no" && !isVague(x));
  const order = takers.signs.map((s) => problems.find((p) => p.sign === s)).filter((p): p is Problem => !!p);
  const groups = [
    { name: "בנקים", rows: yes(takers.banks) },
    { name: "חוץ בנקאיים", rows: yes(takers.others) },
  ]
    .filter((g) => g.rows.length)
    // (The side that takes the client first.)
    .sort((a, b) => RANK[a.rows[0].tone] - RANK[b.rows[0].tone]);
  const balloons = takers.balloons.filter((x) => x.tone !== "no");
  if (balloons.length) groups.push({ name: "בלון על הבית, עד מכירה או מחזור", rows: balloons });
  const nots = [...takers.banks, ...takers.others, ...takers.balloons].filter((x) => x.tone === "no");
  const vague = [
    { name: "חוץ בנקאיים", xs: takers.others.filter(isVague).map((x) => x.name) },
    { name: "בנקים", xs: takers.banks.filter(isVague).map((x) => x.name) },
  ].filter((g) => g.xs.length);
  return (
    <section className="mx-hl-who">
      <h4>
        {title}
        <button type="button" className="mx-more" onClick={onAll}>
          ריביות ותנאים
        </button>
      </h4>
      {groups.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col" />
              {order.map((p) => (
                <th key={p.sign} scope="col">
                  {p.word}
                  {p.size && <span>{p.size}</span>}
                </th>
              ))}
              <th scope="col">סיכוי</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.name}>
              <tr>
                <th scope="rowgroup" colSpan={order.length + 2}>
                  {g.name}
                </th>
              </tr>
              {g.rows.map((t) => (
                <Row key={t.name} t={t} problems={order} />
              ))}
            </tbody>
          ))}
        </table>
      )}
      {vague.length > 0 && (
        <>
          <h5>סיכוי לא ידוע</h5>
          <ul className="rt-no">
            {vague.map((g) => (
              <Whose key={g.name} names={g.xs} who={g.xs.length <= 2 ? g.xs.join(", ") : `${g.xs.length} ${g.name}`} why={g.xs.length <= 2 ? "" : g.xs.join(", ")} />
            ))}
          </ul>
        </>
      )}
      {nots.length > 0 && (
        <>
          <h5>צפויים לסרב</h5>
          <Nots xs={nots} />
        </>
      )}
    </section>
  );
}

export function HealthKey({ health, waiting, fit, offers, balloon, onLenders }: { /** What the balloons are worked out from. */ balloon?: BalloonFacts | null; /** The sheet has a mix to offer. */ offers: boolean; health: Health; /** The figures typed on the sheet are not in yet: what rests on them is not said. */ waiting: boolean; /** The lenders' answers. null: not in yet. */ fit: BankFit | null; /** Opens the ranked lenders. */ onLenders?: () => void }) {
  const h = health;
  const heavy = !waiting && h.level === "ok" && h.layers.find((x) => x.id === "load")?.mood === "bad";
  const takers = useMemo(() => (fit ? takersOf(fit, h.open, h.depth, balloon ?? null) : null), [fit, h.open, h.depth, balloon]);
  const conduct = (id: string) => id === "now" || id === "year" || id === "past";
  // (No report: its three layers would say that three times over. Before the sheet's answer lands, what rests on the typed
  // figures is neither said nor asked for.)
  const layers = h.layers.filter((x) => (waiting ? conduct(x.id) : true) && (h.level === "unknown" ? !conduct(x.id) : true));
  const lanes = lanesOf(h.strip);
  // (A client with no problem is no question of who tolerates what: every lender is asked the same, and the list ranks them.)
  // (Nor where a whole side refuses a clean client: then the reasons are the answer.)
  const shut = (xs: Taker[]) => xs.length > 0 && xs.every((x) => x.tone === "no");
  const who = takers && (h.problems.length > 0 || shut(takers.banks) || shut(takers.others)) ? takers : null;
  // Nothing to offer, and the income or the age is why: the lenders' answers are about the report alone, and say so. (Only where
  // one of them would take the client otherwise: where the report itself shuts them, that is the answer.)
  const would = !!takers && [...takers.banks, ...takers.others].some((x) => x.tone === "high" || x.tone === "mid");
  const stops = !waiting && !offers && would && h.level !== "insolvency" ? h.layers.find((x) => (x.id === "load" || x.id === "age") && x.mood === "bad") ?? null : null;
  const missing = waiting ? [] : h.todo.filter((x) => x.field);
  return (
    <Pop
      className="mx-hl"
      label={`מצב הלקוח: ${h.word}. ${h.line}`}
      face={
        <span className="mx-hl-key" data-level={h.level} data-load={heavy || undefined}>
          <i aria-hidden />
          <b>{h.word}</b>
          <span>{h.line}</span>
          <CaretDown size={11} weight="bold" aria-hidden />
        </span>
      }
    >
      {(close) => (
        <>
          <header className="mx-hl-head" data-level={h.level} data-load={heavy || undefined}>
            <div>
              <h3>{h.word}</h3>
              {/* (A proceeding is the law's to say. The rest is what the lenders answered.) */}
              <p>{takers && h.level !== "unknown" && h.level !== "insolvency" ? (stops ? `${stops.say}. לא נמצא תמהיל שמתאים.` : sentenceOf(takers)) : h.means}</p>
              {/* (A client in order has no list of who takes what, and the prices are asked for all the same.) */}
              {fit && !who && onLenders && (
                <button
                  type="button"
                  className="mx-more mx-hl-prices"
                  onClick={() => {
                    close();
                    onLenders?.();
                  }}
                >
                  ריביות ותנאים
                </button>
              )}
            </div>
            {takers && h.level !== "unknown" && !stops && (
              <div className="mx-hl-sides">
                <Side name="בנק" xs={takers.banks} />
                <Side name="חוץ בנקאי" xs={takers.others} />
                {takers.balloons.length > 0 && <Side name="בלון" xs={takers.balloons} />}
              </div>
            )}
          </header>
          <div className="mx-hl-body" data-side={who ? "who" : lanes.length > 0 ? "months" : undefined}>
            {who && (
              <Who
                title={stops ? "מי יקבל לפי הדוח" : "מי יקבל"}
                takers={who}
                problems={h.problems}
                onAll={() => {
                  close();
                  onLenders?.();
                }}
              />
            )}
            <div className="mx-hl-why">
              <section>
                <h4>
                  {h.level === "unknown" ? "מה כן ידוע" : "למה"}
                  {h.asOf && <span>לפי דוח מ-{h.asOf}</span>}
                </h4>
                <dl className="mx-hl-layers">
                  {layers.map((x) => (
                    <Layer key={x.id} x={x} />
                  ))}
                  {h.notes.length > 0 && (
                    <div className="mx-hl-layer" data-mood="note">
                      <dt>
                        <i aria-hidden />
                        עוד בדוח
                      </dt>
                      <dd>
                        <p>{h.notes.join(", ")}</p>
                      </dd>
                    </div>
                  )}
                </dl>
                {missing.length > 0 && (
                  <p className="mx-hl-miss">
                    {missing.map((x) => (
                      <button
                        key={x.text}
                        type="button"
                        onClick={() => {
                          close();
                          document.querySelector<HTMLInputElement>(`[data-field=${x.field}] input`)?.focus();
                        }}
                      >
                        {x.text}
                      </button>
                    ))}
                  </p>
                )}
              </section>
              {lanes.length > 0 && <Months strip={h.strip} lanes={lanes} />}
            </div>
          </div>
        </>
      )}
    </Pop>
  );
}
