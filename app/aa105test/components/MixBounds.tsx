"use client";

// גבולות תמהיל — the advisor's hard boundaries on the mix, and what they cost.
//
// The composer: five track chips (a chip pressed = a bound on that track), one
// line per bounded track with its minimum and maximum, and the ruler: the whole
// mortgage as one bar, each minimum laid in as a block of its track's own hue and
// what the bounds leave to the optimizer hatched. The engine (lib/automix,
// AutoMixInput.bounds) builds every מחזור goal again inside them; the sheet shows
// each bounded answer under the unbounded one, and `BoundsVs` sets the two side by
// side in the detail.

import { Fragment } from "react";
import { X } from "@phosphor-icons/react";
import { TRACK_HEX, type ImportedLoan } from "@/app/aa102test/lib/credit";
import { TRACKS, TRACK_PATH, TRACK_SHORT, type TrackKey } from "@/app/aa107test/lib/market";
import { boundsConflict, normalBounds, propertyShares, type MixBounds } from "../lib/automix/bounds";
import type { MixMetrics, Proposal } from "../lib/automix/types";

/** The bounds as the composer holds them: whole percents, null = no limit on that side. */
export type PctBounds = Partial<Record<TrackKey, { min: number | null; max: number | null }>>;

/** The engine's form (shares), or null when nothing binds. */
export function toEngine(v: PctBounds): MixBounds | null {
  const out: MixBounds = {};
  for (const t of TRACKS) {
    const x = v[t];
    if (!x) continue;
    out[t] = { min: x.min != null ? x.min / 100 : null, max: x.max != null ? x.max / 100 : null };
  }
  return normalBounds(out);
}

/** Why no mix can meet them (the arithmetic or 329 §7), before anything is solved. */
export const conflictOf = (v: PctBounds) => boundsConflict(toEngine(v));

const hex = (t: TrackKey) => TRACK_HEX[TRACK_PATH[t]];

/* --------------------------------------------------------------- composer */

function PctInput({ label, value, onChange, track }: { label: string; value: number | null; onChange: (v: number | null) => void; track: TrackKey }) {
  return (
    <label className="am-bd-in">
      <span>{label}</span>
      <span className="am-input">
        <input
          inputMode="numeric"
          dir="ltr"
          value={value ?? ""}
          aria-label={`${TRACK_SHORT[track]}, ${label}, באחוזים`}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "").slice(0, 3);
            onChange(digits ? Math.min(100, Number(digits)) : null);
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
        <i>%</i>
      </span>
    </label>
  );
}

export function BoundsComposer({
  value,
  onChange,
  busy,
  failed,
  conflict,
  built,
}: {
  value: PctBounds;
  onChange: (v: PctBounds) => void;
  busy: boolean;
  failed: string | null;
  conflict: string | null;
  /** Bounded lines are on screen: the one thing they do not say themselves is what their differences are against. */
  built: boolean;
}) {
  const on = TRACKS.filter((t) => !!value[t]);
  const toggle = (t: TrackKey) => {
    const next = { ...value };
    if (next[t]) delete next[t];
    else next[t] = { min: null, max: null };
    onChange(next);
  };
  const set = (t: TrackKey, side: "min" | "max", v: number | null) => onChange({ ...value, [t]: { ...(value[t] ?? { min: null, max: null }), [side]: v } });
  const live = !!toEngine(value);
  return (
    <section className="am-bounds" aria-label="גבולות תמהיל" data-open={on.length > 0 || undefined}>
      <header>
        <h3 title="אחוז מינימלי או מקסימלי לכל מסלול, מתוך כל המשכנתא אחרי המחזור. כל מטרה נבנית מחדש בתוך הגבולות ומוצגת מתחת לתמהיל שנבנה בלעדיהם.">גבולות תמהיל</h3>
        <div className="am-bd-chips" role="group" aria-label="מסלולים עם גבול">
          {TRACKS.map((t) => (
            <button key={t} type="button" className="am-bd-chip" aria-pressed={!!value[t]} onClick={() => toggle(t)} style={{ "--trk": hex(t) } as React.CSSProperties}>
              <i aria-hidden />
              {TRACK_SHORT[t]}
            </button>
          ))}
        </div>
        {on.length > 0 && (
          <button type="button" className="am-more am-bd-clear" onClick={() => onChange({})}>
            ניקוי
          </button>
        )}
        {live && !conflict && (
          <span className="am-bd-state" role="status" data-busy={busy || undefined}>
            {busy ? "בונה בגבולות…" : failed ? failed : built ? "בכל שורת גבולות, ההפרש מול התמהיל שמעליה" : null}
          </span>
        )}
      </header>
      {on.length > 0 && (
        <div className="am-bd-body">
          <div className="am-bd-rows">
            {on.map((t) => (
              <div key={t} className="am-bd-row">
                <span className="am-track">
                  <i style={{ background: hex(t) }} />
                  {TRACK_SHORT[t]}
                </span>
                <PctInput label="לפחות" track={t} value={value[t]!.min} onChange={(v) => set(t, "min", v)} />
                <PctInput label="עד" track={t} value={value[t]!.max} onChange={(v) => set(t, "max", v)} />
                <button type="button" className="am-bd-x" onClick={() => toggle(t)} aria-label={`הסרת הגבול על ${TRACK_SHORT[t]}`}>
                  <X size={12} weight="bold" />
                </button>
              </div>
            ))}
          </div>
          <Ruler value={value} />
          {conflict && (
            <p className="am-bd-conflict" role="alert">
              {conflict}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The whole mortgage as one bar: each minimum a block of its track's hue, in
 * the board's track order from the start edge, and what is left to the
 * optimizer hatched. A maximum is said on its line, not here: it reserves nothing.
 */
function Ruler({ value }: { value: PctBounds }) {
  const blocks = TRACKS.filter((t) => (value[t]?.min ?? 0) > 0).map((t) => ({ t, w: value[t]!.min! }));
  const taken = blocks.reduce((s, b) => s + b.w, 0);
  const free = Math.max(0, 100 - taken);
  const label = blocks.map((b) => `${TRACK_SHORT[b.t]} לפחות ${b.w}%`).concat(free > 0 ? [`${free}% לבחירת המנוע`] : []).join(", ");
  return (
    <div className="am-bd-ruler" role="img" aria-label={`המשכנתא אחרי המחזור: ${label}`} data-over={taken > 100 || undefined}>
      {blocks.map((b) => (
        <span key={b.t} className="am-bd-blk" style={{ flexGrow: b.w, background: hex(b.t) }} title={`${TRACK_SHORT[b.t]} לפחות ${b.w}%`}>
          {b.w >= 7 && <b dir="ltr">{b.w}%</b>}
        </span>
      ))}
      {free > 0 && (
        <span className="am-bd-free" style={{ flexGrow: free }}>
          {free >= 9 && (
            <b>
              <span dir="ltr">{free}%</span> לבחירת המנוע
            </b>
          )}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------- bounded against unbounded */

function span(months: number): string {
  const m = Math.round(Math.abs(months));
  if (m < 12) return m === 1 ? "חודש" : `${m} חודשים`;
  const y = Math.round((m / 12) * 10) / 10;
  if (y === 1) return "שנה";
  if (y === 2) return "שנתיים";
  return `${Number.isInteger(y) ? y : y.toFixed(1)} שנים`;
}

function Diff({ v, kind }: { v: number; kind: "money" | "months" }) {
  const r = Math.round(v);
  if (r === 0) return <span className="am-delta" data-tone="flat">ללא שינוי</span>;
  return (
    <span className="am-delta" data-tone={r < 0 ? "good" : "bad"}>
      {kind === "money" ? (
        <span className="am-num" dir="ltr">
          {r < 0 ? "−" : "+"}
          <i>₪</i>
          {Math.abs(r).toLocaleString("he-IL")}
        </span>
      ) : (
        <>
          {r < 0 ? "פחות" : "עוד"} {span(r)}
        </>
      )}
    </span>
  );
}

const shareOf = (rows: ImportedLoan[]) => {
  const { total, on } = propertyShares(rows);
  return (t: TrackKey) => (total > 0 ? on[t] / total : 0);
};
const pctText = (x: number) => `${Math.round(x * 100)}%`;
function boundText(b: { min: number | null; max: number | null }) {
  if (b.min != null && b.max != null) return `${b.min}% עד ${b.max}% מהמשכנתא`;
  return b.min != null ? `לפחות ${b.min}% מהמשכנתא` : b.max != null ? `עד ${b.max}% מהמשכנתא` : "";
}

/**
 * The bounded mix beside the optimizer's own for the same goal: the sheet's three
 * figures and the forecast total, then every bounded track's share in each (on
 * the bounds' own base, the mortgage after the move).
 */
export function BoundsVs({ raw, bounded, value, costOf, paidOf }: { raw: Proposal | null; bounded: Proposal; value: PctBounds; costOf: (m: MixMetrics) => number; paidOf: (m: MixMetrics) => number }) {
  const has = !!raw && raw.status !== "unavailable" && raw.rows.length > 0;
  const rs = has ? shareOf(raw!.rows) : null;
  const bs = shareOf(bounded.rows);
  const tracks = TRACKS.filter((t) => value[t] && (value[t]!.min != null || value[t]!.max != null));
  const money = (x: number) => (
    <span className="am-num" dir="ltr">
      <i>₪</i>
      {Math.round(x).toLocaleString("he-IL")}
    </span>
  );
  return (
    <div className="am-vs">
      <h3>מול התמהיל ללא גבולות</h3>
      <table className="am-table am-vs-t">
        <thead>
          <tr>
            <th />
            <th>ללא גבולות</th>
            <th>בגבולות</th>
            <th>הפרש</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>החזר חודשי</td>
            <td>{has ? money(raw!.metrics.monthly) : "—"}</td>
            <td>{money(bounded.metrics.monthly)}</td>
            <td>{has ? <Diff v={bounded.metrics.monthly - raw!.metrics.monthly} kind="money" /> : null}</td>
          </tr>
          <tr>
            <td>תקופה</td>
            <td className="am-n">{has ? span(raw!.metrics.months) : "—"}</td>
            <td className="am-n">{span(bounded.metrics.months)}</td>
            <td>{has ? <Diff v={bounded.metrics.months - raw!.metrics.months} kind="months" /> : null}</td>
          </tr>
          <tr>
            <td>ריבית והצמדה</td>
            <td>{has ? money(costOf(raw!.metrics)) : "—"}</td>
            <td>{money(costOf(bounded.metrics))}</td>
            <td>{has ? <Diff v={costOf(bounded.metrics) - costOf(raw!.metrics)} kind="money" /> : null}</td>
          </tr>
          <tr>
            <td>סך כל התשלומים</td>
            <td>{has ? money(paidOf(raw!.metrics)) : "—"}</td>
            <td>{money(paidOf(bounded.metrics))}</td>
            <td>{has ? <Diff v={paidOf(bounded.metrics) - paidOf(raw!.metrics)} kind="money" /> : null}</td>
          </tr>
          {tracks.map((t, i) => (
            <Fragment key={t}>
              <tr className={i === 0 ? "am-vs-first" : undefined}>
                <td>
                  <span className="am-track">
                    <i style={{ background: hex(t) }} />
                    {TRACK_SHORT[t]}
                  </span>
                  <span className="am-vs-bound">{boundText(value[t]!)}</span>
                </td>
                <td className="am-n">{rs ? pctText(rs(t)) : "—"}</td>
                <td className="am-n">{pctText(bs(t))}</td>
                <td />
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
