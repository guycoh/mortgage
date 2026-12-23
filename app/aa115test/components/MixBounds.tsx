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
import { Columns, X } from "@phosphor-icons/react";
import { TRACK_HEX, type ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import { TRACKS, TRACK_PATH, TRACK_SHORT, type TrackKey } from "@/app/aa107test/lib/market";
import { boundsConflict, normalBounds, propertyShares, type MixBounds } from "@/app/aa115test/lib/automix/bounds";
import type { MixMetrics, Proposal } from "@/app/aa115test/lib/automix/types";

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

/**
 * Which inputs the conflict is about, so they can be ringed: the first rule
 * boundsConflict breaks, read the same way (bounds.ts), on the same normalised
 * bounds. Keys are "<track>:min" / "<track>:max".
 */
const FIXED_TRACKS: TrackKey[] = ["klz", "kz"];
function conflictFields(v: PctBounds): Set<string> {
  const out = new Set<string>();
  const b = toEngine(v);
  if (!b) return out;
  const lo = (t: TrackKey) => b[t]?.min ?? 0;
  const hi = (t: TrackKey) => b[t]?.max ?? 1;
  const mark = (ts: TrackKey[], side: "min" | "max") => ts.forEach((t) => out.add(`${t}:${side}`));
  const tooHigh = TRACKS.find((t) => lo(t) > hi(t) + 1e-9);
  if (tooHigh) {
    mark([tooHigh], "min");
    mark([tooHigh], "max");
  } else if (TRACKS.reduce((s, t) => s + lo(t), 0) > 1 + 1e-9) mark(TRACKS.filter((t) => lo(t) > 0), "min");
  else if (TRACKS.reduce((s, t) => s + hi(t), 0) < 1 - 1e-9) mark(TRACKS.filter((t) => b[t]?.max != null), "max");
  else if (TRACKS.filter((t) => !FIXED_TRACKS.includes(t)).reduce((s, t) => s + lo(t), 0) > 1 - 1 / 3 + 1e-9) mark(TRACKS.filter((t) => !FIXED_TRACKS.includes(t) && lo(t) > 0), "min");
  else mark(FIXED_TRACKS.filter((t) => b[t]?.max != null), "max");
  return out;
}

/* --------------------------------------------------------------- composer */

function PctInput({ label, value, onChange, track, bad = false }: { label: string; value: number | null; onChange: (v: number | null) => void; track: TrackKey; bad?: boolean }) {
  return (
    <label className="mx-bd-in" data-bad={bad || undefined}>
      <span>{label}</span>
      <span className="mx-input">
        <input
          inputMode="numeric"
          dir="ltr"
          aria-invalid={bad || undefined}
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
  note,
  aside,
  compare,
}: {
  value: PctBounds;
  onChange: (v: PctBounds) => void;
  busy: boolean;
  failed: string | null;
  conflict: string | null;
  /** One reason shared by every bounded line that cannot be built: said once, here, under the ruler. */
  note?: React.ReactNode;
  /** Another control of the list's toolbar (the sheet's איחוד הלוואות switch), at its far end. */
  aside?: React.ReactNode;
  /** ללא גבולות מול בגבולות in the detail pane: offered once the bounded lines are built, pressed while it is open. */
  compare?: { open: boolean; onOpen: () => void } | null;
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
  const bad = conflict ? conflictFields(value) : null;
  return (
    <section className="mx-bounds" aria-label="גבולות תמהיל" data-open={on.length > 0 || undefined}>
      <header>
        <h3 title="אחוז מינימלי או מקסימלי לכל מסלול, מתוך כל המשכנתא אחרי המחזור. כל מטרה נבנית מחדש בתוך הגבולות ומוצגת מתחת לתמהיל שנבנה בלעדיהם.">גבולות תמהיל</h3>
        <div className="mx-bd-chips" role="group" aria-label="מסלולים עם גבול">
          {TRACKS.map((t) => (
            <button key={t} type="button" className="mx-bd-chip" aria-pressed={!!value[t]} onClick={() => toggle(t)} style={{ "--trk": hex(t) } as React.CSSProperties}>
              <i aria-hidden />
              {TRACK_SHORT[t]}
            </button>
          ))}
        </div>
        {on.length > 0 && (
          <button type="button" className="mx-more mx-bd-clear" onClick={() => onChange({})}>
            ניקוי
          </button>
        )}
        {/* Only what the lines below cannot say themselves: that they are being built, or why they could not be. */}
        {live && !conflict && (
          <span className="mx-bd-state" role="status" data-busy={busy || undefined} data-failed={(!busy && !!failed) || undefined}>
            {busy ? "בונה בגבולות…" : failed}
          </span>
        )}
        {live && !conflict && !busy && compare && (
          <button type="button" className="mx-bd-cmp" aria-pressed={compare.open} onClick={compare.onOpen} title="ללא גבולות מול בגבולות: כל מטרה, זו מול זו">
            <Columns size={14} weight="bold" aria-hidden />
            השוואה
          </button>
        )}
        {aside && <span className="mx-bd-aside">{aside}</span>}
      </header>
      {on.length > 0 && (
        <div className="mx-bd-body">
          <div className="mx-bd-rows">
            {on.map((t) => (
              <div key={t} className="mx-bd-row">
                <span className="mx-track">
                  <i style={{ background: hex(t) }} />
                  {TRACK_SHORT[t]}
                </span>
                <PctInput label="לפחות" track={t} value={value[t]!.min} onChange={(v) => set(t, "min", v)} bad={!!bad?.has(`${t}:min`)} />
                <PctInput label="עד" track={t} value={value[t]!.max} onChange={(v) => set(t, "max", v)} bad={!!bad?.has(`${t}:max`)} />
                <button type="button" className="mx-bd-x" onClick={() => toggle(t)} aria-label={`הסרת הגבול על ${TRACK_SHORT[t]}`}>
                  <X size={12} weight="bold" />
                </button>
              </div>
            ))}
          </div>
          <Ruler value={value} />
          {conflict ? (
            <p className="mx-bd-conflict" role="alert">
              {conflict}
            </p>
          ) : note ? (
            <p className="mx-bd-note" role="status">
              {note}
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}

/**
 * The whole mortgage as one thin bar: each minimum a block of its track's hue,
 * in the board's track order from the start edge, and what is left to the
 * optimizer hatched. The figures stand above their blocks, in ink, so the bar
 * stays a quiet measure and the one saturated thing in the list is the open
 * line. A maximum is said on its line, not here: it reserves nothing.
 *
 * Minimums past 100% are drawn on a scale that holds them all: a mark where the
 * mortgage ends, and the part past it in the alarm red, so the overflow is seen,
 * not squeezed into a bar that looks full and fine.
 */
function Ruler({ value }: { value: PctBounds }) {
  const blocks = TRACKS.filter((t) => (value[t]?.min ?? 0) > 0).map((t) => ({ t, w: value[t]!.min! }));
  const taken = blocks.reduce((s, b) => s + b.w, 0);
  const free = Math.max(0, 100 - taken);
  const over = taken > 100;
  /** Where 100% falls on the scale, as a share of the bar from the start edge. */
  const at = over ? (100 / taken) * 100 : 100;
  const label = blocks
    .map((b) => `${TRACK_SHORT[b.t]} לפחות ${b.w}%`)
    .concat(free > 0 ? [`${free}% לבחירת המנוע`] : [])
    .concat(over ? [`יחד ${taken}%, ${taken - 100}% מעבר לכל המשכנתא`] : [])
    .join(", ");
  return (
    <div className="mx-bd-ruler" role="img" aria-label={`המשכנתא אחרי המחזור: ${label}`} data-over={over || undefined}>
      <div className="mx-bd-keys" aria-hidden>
        {blocks.map((b) => (
          <span key={b.t} style={{ flexGrow: b.w }} title={`${TRACK_SHORT[b.t]} לפחות ${b.w}%`}>
            {b.w >= 6 && <b dir="ltr">{b.w}%</b>}
          </span>
        ))}
        {free > 0 && (
          <span style={{ flexGrow: free }} data-free>
            {free >= 12 ? (
              <>
                <b dir="ltr">{free}%</b> לבחירת המנוע
              </>
            ) : free >= 6 ? (
              <b dir="ltr">{free}%</b>
            ) : null}
          </span>
        )}
      </div>
      <div className="mx-bd-bar" aria-hidden>
        {blocks.map((b) => (
          <span key={b.t} className="mx-bd-blk" style={{ flexGrow: b.w, background: hex(b.t) }} />
        ))}
        {free > 0 && <span className="mx-bd-free" style={{ flexGrow: free }} />}
        {over && <span className="mx-bd-past" style={{ width: `${100 - at}%` }} />}
      </div>
      {over && (
        <>
          <span className="mx-bd-mark" style={{ insetInlineStart: `${at}%` }} aria-hidden />
          <b className="mx-bd-cap" style={{ insetInlineStart: `${at}%` }} aria-hidden>
            <span dir="ltr">100%</span>
          </b>
        </>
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
  if (r === 0) return <span className="mx-delta" data-tone="flat">ללא שינוי</span>;
  return (
    <span className="mx-delta" data-tone={r < 0 ? "good" : "bad"}>
      {kind === "money" ? (
        <span className="mx-num" dir="ltr">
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

/** A bound in a few words: "לפחות 20%", "עד 40%", "20% עד 40%" (the engine's fractions). */
function boundShort(b: { min?: number | null; max?: number | null }) {
  const p = (x: number) => `${Math.round(x * 100)}%`;
  if (b.min != null && b.max != null) return `${p(b.min)} עד ${p(b.max)}`;
  return b.min != null ? `לפחות ${p(b.min)}` : b.max != null ? `עד ${p(b.max)}` : "";
}

/** The bounds a comparison was solved for, under its title: each track's hue, name and bound. */
export function BoundsList({ value }: { value: MixBounds }) {
  const on = TRACKS.filter((t) => value[t] && (value[t]!.min != null || value[t]!.max != null));
  return (
    <ul className="mx-cmp-bounds" aria-label="הגבולות">
      {on.map((t) => (
        <li key={t}>
          <span className="mx-track">
            <i style={{ background: hex(t) }} />
            {TRACK_SHORT[t]}
          </span>
          <span className="mx-n">{boundShort(value[t]!)}</span>
        </li>
      ))}
    </ul>
  );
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
    <span className="mx-num" dir="ltr">
      <i>₪</i>
      {Math.round(x).toLocaleString("he-IL")}
    </span>
  );
  return (
    <section className="mx-sec mx-vs">
      <h3>ללא גבולות מול בגבולות</h3>
      <table className="mx-table mx-vs-t">
        <colgroup>
          <col />
          <col className="mx-vs-c-raw" />
          <col className="mx-vs-c-b" />
          <col className="mx-vs-c-d" />
        </colgroup>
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
            <td className="mx-vs-raw">{has ? money(raw!.metrics.monthly) : "—"}</td>
            <td className="mx-vs-b">{money(bounded.metrics.monthly)}</td>
            <td className="mx-vs-d">{has ? <Diff v={bounded.metrics.monthly - raw!.metrics.monthly} kind="money" /> : null}</td>
          </tr>
          <tr>
            <td>תקופה</td>
            <td className="mx-vs-raw mx-n">{has ? span(raw!.metrics.months) : "—"}</td>
            <td className="mx-vs-b mx-n">{span(bounded.metrics.months)}</td>
            <td className="mx-vs-d">{has ? <Diff v={bounded.metrics.months - raw!.metrics.months} kind="months" /> : null}</td>
          </tr>
          <tr>
            <td>ריבית והצמדה</td>
            <td className="mx-vs-raw">{has ? money(costOf(raw!.metrics)) : "—"}</td>
            <td className="mx-vs-b">{money(costOf(bounded.metrics))}</td>
            <td className="mx-vs-d">{has ? <Diff v={costOf(bounded.metrics) - costOf(raw!.metrics)} kind="money" /> : null}</td>
          </tr>
          <tr>
            <td>סך כל התשלומים</td>
            <td className="mx-vs-raw">{has ? money(paidOf(raw!.metrics)) : "—"}</td>
            <td className="mx-vs-b">{money(paidOf(bounded.metrics))}</td>
            <td className="mx-vs-d">{has ? <Diff v={paidOf(bounded.metrics) - paidOf(raw!.metrics)} kind="money" /> : null}</td>
          </tr>
          {tracks.map((t, i) => (
            <Fragment key={t}>
              <tr className={i === 0 ? "mx-vs-first" : undefined}>
                <td>
                  <span className="mx-track">
                    <i style={{ background: hex(t) }} />
                    {TRACK_SHORT[t]}
                  </span>
                  <span className="mx-vs-bound">{boundText(value[t]!)}</span>
                </td>
                <td className="mx-vs-raw mx-n">{rs ? pctText(rs(t)) : "—"}</td>
                <td className="mx-vs-b mx-n">{pctText(bs(t))}</td>
                <td className="mx-vs-d" />
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </section>
  );
}
