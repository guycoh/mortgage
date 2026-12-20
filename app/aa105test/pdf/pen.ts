// The drawing hand of the mix PDF: text, rules and bars on A4, measured from
// the top left, written as vectors.
//
// Why not capture the screen (as the /offer PDF does): this is a document that
// gets signed, zoomed and printed, and a photograph of text goes soft at all
// three. The faces are the board's own — Inter for figures and Latin, Assistant
// for Hebrew — cut to plain TrueType by scripts/mix-pdf-fonts.py, whose
// metrics.json carries the widths, so no font library is needed here.

import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  beginText,
  endText,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  setFillingRgbColor,
  setFontAndSize,
  setTextMatrix,
  showText,
  type PDFImage,
  type PDFPage,
  type PDFRef,
} from "pdf-lib";
import { LRI, PDI, toVisual } from "./bidi";

export type FaceMetrics = {
  ps: string;
  ascent: number;
  descent: number;
  cap: number;
  bbox: number[];
  notdef: number;
  /** character → [glyph id, width in 1/1000 em] */
  glyphs: Record<string, [number, number]>;
};
export type Assets = {
  metrics: Record<string, FaceMetrics>;
  /** The bytes of public/fonts/mix-pdf/<face>.ttf */
  face: (name: string) => Promise<Uint8Array>;
  logo: Uint8Array;
};

export type Weight = "regular" | "medium" | "semi" | "bold";
const FACES: Record<Weight, { inter: number; assistant: number }> = {
  regular: { inter: 400, assistant: 400 },
  medium: { inter: 500, assistant: 600 },
  semi: { inter: 600, assistant: 600 },
  bold: { inter: 600, assistant: 700 },
};

export const A4 = { w: 595.28, h: 841.89 };

const hex = (c: string) => {
  const n = parseInt(c.slice(1), 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export type TextStyle = {
  size: number;
  weight?: Weight;
  color?: string;
  /** Letter-spacing, in em. */
  track?: number;
};

const isHebrew = (ch: string) => /[\u0590-\u05ff]/.test(ch);
/** Punctuation and spaces, which take the face of the words around them. */
const isSoft = (ch: string) => /[\s!"'(),\-./:;?\u2013\u2014\u2018\u2019\u201c\u201d\u2026]/.test(ch);

export class Pen {
  pages: PDFPage[] = [];
  page!: PDFPage;
  private refs: Record<string, PDFRef> = {};
  private used: Record<string, boolean> = {};
  /** Characters no face holds — the page tells the advisor. */
  missing: Record<string, true> = {};

  constructor(
    public pdf: PDFDocument,
    private assets: Assets
  ) {}

  addPage() {
    this.page = this.pdf.addPage([A4.w, A4.h]);
    this.pages.push(this.page);
    return this.page;
  }

  /* ---------------------------------------------------------------- text */

  /** The face of every character, chosen in reading order. */
  private faces(chars: string[], weight: Weight): string[] {
    const w = FACES[weight];
    const m = this.assets.metrics;
    const hebrewAt = (i: number, step: number) => {
      for (let j = i + step; j >= 0 && j < chars.length; j += step) {
        if (isSoft(chars[j]) || chars[j] === LRI || chars[j] === PDI) continue;
        return isHebrew(chars[j]);
      }
      return null;
    };
    return chars.map((ch, i) => {
      if (ch === LRI || ch === PDI) return "";
      if (isHebrew(ch)) {
        if (!m[`assistant-${w.assistant}`].glyphs[ch]) this.missing[ch] = true;
        return `assistant-${w.assistant}`;
      }
      if (isSoft(ch) && m[`assistantp-${w.assistant}`].glyphs[ch]) {
        const before = hebrewAt(i, -1);
        const after = hebrewAt(i, 1);
        if (before !== false && after !== false && (before || after)) return `assistantp-${w.assistant}`;
      }
      for (const f of [`inter-${w.inter}`, `interx-${w.inter}`, `interc-${w.inter}`]) if (m[f].glyphs[ch]) return f;
      this.missing[ch] = true;
      return `inter-${w.inter}`;
    });
  }

  private advance(face: string, ch: string, size: number) {
    const f = this.assets.metrics[face];
    return ((f.glyphs[ch]?.[1] ?? f.notdef) * size) / 1000;
  }

  width(s: string, st: TextStyle): number {
    const chars = Array.from(s);
    const faces = this.faces(chars, st.weight ?? "regular");
    const tc = (st.track ?? 0) * st.size;
    return chars.reduce((sum, ch, i) => (faces[i] ? sum + this.advance(faces[i], ch, st.size) + tc : sum), 0);
  }

  /** One line. `x` is its right edge, unless `align` says otherwise; `y` the baseline. */
  text(s: string, x: number, y: number, st: TextStyle, align: "right" | "left" | "center" = "right") {
    const chars = Array.from(s);
    const faces = this.faces(chars, st.weight ?? "regular");
    const placed = toVisual(chars, faces);
    const w = this.width(s, st);
    const tc = (st.track ?? 0) * st.size;
    let at = align === "right" ? x - w : align === "left" ? x : x - w / 2;
    const c = hex(st.color ?? "#1c1c1e");
    // Glyphs go down in the order they are seen, and that is enough: Chrome's
    // engine reads them back as sentences. Wrapping lines in /ActualText was tried
    // (2026-12-20) and made every reader that honours it copy the Hebrew reversed.
    const ops = [pushGraphicsState(), setFillingRgbColor(c.red, c.green, c.blue), beginText()];
    for (let i = 0; i < placed.length; ) {
      const face = placed[i].item;
      let run = "";
      let wide = 0;
      let j = i;
      for (; j < placed.length && placed[j].item === face; j++) {
        const g = this.assets.metrics[face].glyphs[placed[j].ch];
        run += (g ? g[0] : 0).toString(16).padStart(4, "0");
        wide += this.advance(face, placed[j].ch, st.size) + tc;
      }
      this.use(face);
      ops.push(setFontAndSize(face, st.size), setCharacterSpacing(tc), setTextMatrix(1, 0, 0, 1, at, A4.h - y), showText(PDFHexString.of(run)));
      at += wide;
      i = j;
    }
    ops.push(endText(), popGraphicsState());
    this.page.pushOperators(...ops);
    return w;
  }

  /** Break text into lines no wider than `max`. */
  wrap(s: string, max: number, st: TextStyle): string[] {
    const out: string[] = [];
    let line = "";
    for (const word of s.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (line && this.width(next, st) > max) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  /** The largest size down to `min` at which the line fits. */
  fit(s: string, max: number, st: TextStyle, min: number): TextStyle {
    let size = st.size;
    while (size > min && this.width(s, { ...st, size }) > max) size -= 0.5;
    return { ...st, size };
  }

  /** Cut to the width with an ellipsis. */
  clip(s: string, max: number, st: TextStyle): string {
    if (this.width(s, st) <= max) return s;
    const chars = Array.from(s);
    while (chars.length > 1 && this.width(`${chars.join("").trimEnd()}…`, st) > max) chars.pop();
    return `${chars.join("").trimEnd()}…`;
  }

  /* -------------------------------------------------------------- shapes */

  line(x1: number, y1: number, x2: number, y2: number, color: string, w = 0.6) {
    this.page.drawLine({ start: { x: x1, y: A4.h - y1 }, end: { x: x2, y: A4.h - y2 }, color: hex(color), thickness: w });
  }

  /** A box with its own radius per corner: top left, top right, bottom right, bottom left. */
  box(x: number, y: number, w: number, h: number, o: { fill?: string; stroke?: string; line?: number; r?: number | [number, number, number, number] }) {
    if (w <= 0 || h <= 0) return;
    const cap = Math.min(w, h) / 2;
    const [a, b, c, d] = (Array.isArray(o.r) ? o.r : [o.r ?? 0, o.r ?? 0, o.r ?? 0, o.r ?? 0]).map((v) => Math.min(v, cap));
    const path =
      `M${a},0 H${w - b} ${b ? `A${b},${b} 0 0 1 ${w},${b}` : ""} V${h - c} ${c ? `A${c},${c} 0 0 1 ${w - c},${h}` : ""} ` +
      `H${d} ${d ? `A${d},${d} 0 0 1 0,${h - d}` : ""} V${a} ${a ? `A${a},${a} 0 0 1 ${a},0` : ""} Z`;
    this.page.drawSvgPath(path, {
      x,
      y: A4.h - y,
      ...(o.fill ? { color: hex(o.fill) } : {}),
      ...(o.stroke ? { borderColor: hex(o.stroke), borderWidth: o.line ?? 0.6 } : {}),
    });
  }

  image(img: PDFImage, x: number, y: number, w: number, h: number) {
    this.page.drawImage(img, { x, y: A4.h - y - h, width: w, height: h });
  }

  /* --------------------------------------------------------------- fonts */

  private use(face: string) {
    if (!this.refs[face]) this.refs[face] = this.pdf.context.nextRef();
    const key = `${this.pages.indexOf(this.page)}|${face}`;
    if (this.used[key]) return;
    this.used[key] = true;
    this.page.node.setFontDictionary(PDFName.of(face), this.refs[face]);
  }

  /** Embed every face the pages used. Call once, before saving. */
  async finish() {
    const ctx = this.pdf.context;
    for (const face of Object.keys(this.refs)) {
      const m = this.assets.metrics[face];
      const bytes = await this.assets.face(face);
      const name = `MORGIX+${m.ps}`;
      const glyphs = Object.keys(m.glyphs)
        .map((ch) => ({ ch, id: m.glyphs[ch][0], w: m.glyphs[ch][1] }))
        .sort((a, b) => a.id - b.id);
      const u16 = (n: number) => n.toString(16).padStart(4, "0");
      // what each glyph says, for search and copy
      const lines: string[] = [];
      for (let i = 0; i < glyphs.length; i += 100) {
        const part = glyphs.slice(i, i + 100);
        lines.push(`${part.length} beginbfchar`, ...part.map((g) => `<${u16(g.id)}> <${u16(g.ch.charCodeAt(0))}>`), "endbfchar");
      }
      const toUnicode = ctx.register(
        ctx.flateStream(
          "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
            "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
            "/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n" +
            `${lines.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`
        )
      );
      const file = ctx.register(ctx.flateStream(bytes, { Length1: bytes.length }));
      const descriptor = ctx.register(
        ctx.obj({
          Type: "FontDescriptor",
          FontName: name,
          Flags: 4,
          FontBBox: m.bbox,
          ItalicAngle: 0,
          Ascent: m.ascent,
          Descent: m.descent,
          CapHeight: m.cap,
          StemV: 80,
          FontFile2: file,
        })
      );
      const widths: (number | number[])[] = [];
      for (const g of glyphs) widths.push(g.id, [g.w]);
      const cid = ctx.register(
        ctx.obj({
          Type: "Font",
          Subtype: "CIDFontType2",
          BaseFont: name,
          CIDSystemInfo: { Registry: PDFString.of("Adobe"), Ordering: PDFString.of("Identity"), Supplement: 0 },
          FontDescriptor: descriptor,
          DW: m.notdef,
          W: widths,
          CIDToGIDMap: "Identity",
        })
      );
      ctx.assign(
        this.refs[face],
        ctx.obj({ Type: "Font", Subtype: "Type0", BaseFont: name, Encoding: "Identity-H", DescendantFonts: [cid], ToUnicode: toUnicode })
      );
    }
  }
}
