"use client";

// Custom listbox replacing every native <select> on the sheet — the one control
// the OS was still drawing for us. The trigger is an ordinary well, so it reads
// as editable like everything else; the menu is portalled to <body> with fixed
// positioning so table overflow can never clip it.
// Keyboard: Enter/Space/arrows open, arrows move (sideways between columns), Home/End jump, a letter goes to the next name that
// starts with it, Enter picks, Esc closes.
//
// THE WHOLE LIST AT ONCE. More than six short names stand in columns, read downwards, instead of behind a scrollbar: twelve purposes are
// two columns of six, so the list is short enough to open under its own row and does not go up over the figures.

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { CaretDown, Check } from "@phosphor-icons/react";

export type Opt = {
  value: number | string;
  label: string;
  /** Swatch shown before the label (track colours). */
  dot?: string;
  /** Glyph shown before the label, in place of a swatch (debt families). */
  icon?: ReactNode;
  /** Colour the option carries into the list, so the menu looks like the row. */
  tone?: string;
  /** Quiet trailing text, e.g. a code or a count. */
  note?: string;
};

/** A row of the list, the room round its rows, and how far it stands from its field (.lgr-pop[data-list], ui/keys.css). */
const ROW = 36;
const PAD = 6;
const OFF = 6;

/** How many columns, and how many rows in each. */
function shapeOf(options: Opt[]) {
  const n = options.length;
  const longest = options.reduce((a, o) => Math.max(a, o.label.length + (o.note ? o.note.length + 2 : 0)), 0);
  const most = longest <= 5 ? 5 : longest <= 22 ? 4 : 1;
  const cols = n <= 6 ? 1 : Math.min(most, Math.ceil(n / 6));
  return { cols, rows: cols === 1 ? n : Math.max(5, Math.ceil(n / cols)) };
}

export default function Select({
  value,
  options,
  onChange,
  variant = "cell",
  placeholder = "בחר…",
  ariaLabel,
  className,
  style,
  minWidth = 176,
}: {
  value: number | string | null;
  options: Opt[];
  onChange: (value: number | string) => void;
  /** "cell" matches the grid wells, "input" the toolbar controls, "chip" the
   *  family badge that sits inside a row. */
  variant?: "cell" | "input" | "chip";
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
  minWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ up: boolean; at: number; right: number; width: number; max: number } | null>(null);
  const [mounted, setMounted] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const typed = useRef({ text: "", at: 0 });

  useEffect(() => setMounted(true), []);
  const { cols, rows } = shapeOf(options);

  const current = options.find((o) => o.value === value) ?? null;

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const page = document.documentElement.clientWidth;
    // its names stand under the field's own
    const width = Math.max(r.width + 2 * PAD, cols > 1 ? 0 : minWidth);
    const wide = Math.max(width, popRef.current?.offsetWidth ?? 0);
    const right = Math.min(Math.max(8, page - r.right - PAD), page - wide - 8);
    const need = rows * ROW + 2 * PAD + 2;
    const under = window.innerHeight - r.bottom - OFF - 8;
    const over = r.top - OFF - 8;
    // under its row; over it only when the list is whole there and is not here
    const up = need > under && over > under && (need <= over || under < 4 * ROW);
    setPos({ up, at: up ? window.innerHeight - r.top + OFF : r.bottom + OFF, right, width, max: Math.min(need, cols > 1 && rows <= 6 ? need : 8 * ROW, up ? over : under) });
  };

  const openPop = () => {
    place();
    const idx = options.findIndex((o) => o.value === value);
    setHi(idx >= 0 ? idx : 0);
    setOpen(true);
  };

  // (Again once it is drawn: its real width decides how far it may stand from the page's edge.)
  useLayoutEffect(() => {
    if (open) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  // Close on outside press, on scroll (except inside the list) and on resize.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (btnRef.current?.contains(e.target as Node)) return;
      if (popRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (popRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // keep the highlighted option in view when arrowing through a long list
  useEffect(() => {
    if (!open) return;
    popRef.current?.querySelector<HTMLElement>(`[data-idx="${hi}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hi, open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        openPop();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setHi((h) => Math.min(options.length - 1, h + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => Math.max(0, h - 1));
    } else if (cols > 1 && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const by = e.key === "ArrowLeft" ? rows : -rows;
      setHi((h) => (h + by < 0 ? h : h + by < options.length ? h + by : Math.floor(h / rows) < Math.floor((options.length - 1) / rows) ? options.length - 1 : h));
    } else if (e.key === "Home") {
      e.preventDefault();
      setHi(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setHi(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const o = options[hi];
      if (o) onChange(o.value);
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const now = Date.now();
      const more = now - typed.current.at < 700 && typed.current.text !== e.key;
      const text = more ? typed.current.text + e.key : e.key;
      typed.current = { text, at: now };
      // a letter again goes on to the next one; a word being typed stays on what already fits it
      const from = more ? hi : hi + 1;
      const found = options.findIndex((_, i) => options[(from + i) % options.length].label.startsWith(text));
      if (found >= 0) setHi((from + found) % options.length);
    }
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`${
          variant === "input" ? "lgr-input" : variant === "chip" ? "lgr-fam-sel" : "lgr-cell"
        } lgr-sel-btn${className ? ` ${className}` : ""}`}
        style={style}
        data-text="true"
        data-open={open}
        data-empty={!current}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${hi}` : undefined}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openPop())}
        onKeyDown={onKey}
      >
        {current?.icon}
        {current?.dot && <span className="lgr-dot" style={{ background: current.dot }} />}
        <span className="truncate">{current ? current.label : placeholder}</span>
        <CaretDown size={12} weight="bold" className="lgr-sel-caret" />
      </button>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={popRef}
                dir="rtl"
                id={id}
                role="listbox"
                aria-label={ariaLabel}
                className="lgr-pop lgr-vars"
                data-list=""
                data-cols={cols > 1 ? cols : undefined}
                // it comes out of its field: from the corner the two share
                style={{ [pos.up ? "bottom" : "top"]: pos.at, right: pos.right, minWidth: pos.width, maxHeight: pos.max, "--rows": rows, transformOrigin: pos.up ? "bottom right" : "top right" } as React.CSSProperties}
                initial={{ opacity: 0, scale: 0.97, y: pos.up ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.09 } }}
                transition={{ duration: 0.16, ease: [0.2, 0.75, 0.25, 1] }}
              >
                {options.map((o, i) => (
                  <button
                    key={String(o.value)}
                    type="button"
                    role="option"
                    id={`${id}-${i}`}
                    tabIndex={-1}
                    data-idx={i}
                    aria-selected={o.value === value}
                    className="lgr-sel-item"
                    style={o.tone ? ({ "--tone": o.tone } as React.CSSProperties) : undefined}
                    data-hi={i === hi || undefined}
                    data-on={o.value === value || undefined}
                    onMouseEnter={() => setHi(i)}
                    onClick={() => {
                      onChange(o.value);
                      setOpen(false);
                      btnRef.current?.focus();
                    }}
                  >
                    {o.icon}
                    {o.dot && <span className="lgr-dot" style={{ background: o.dot }} />}
                    <span className="truncate">{o.label}</span>
                    {o.note && <span className="lgr-sel-note">{o.note}</span>}
                    {o.value === value && <Check size={15} weight="bold" className={o.note ? "lgr-sel-check !ms-1.5" : "lgr-sel-check"} />}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
