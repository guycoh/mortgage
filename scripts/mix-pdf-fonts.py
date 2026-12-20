"""Build the static fonts the mix PDF embeds (public/fonts/mix-pdf).

The board sets figures and Latin in Inter and Hebrew in Assistant, from the
@fontsource packages. A PDF needs plain TrueType at fixed weights, so this cuts
those same files down: Inter pinned at each weight with its tabular figures as
the default ones, Assistant's Hebrew and Latin subsets side by side. metrics.json
holds what the writer needs (glyph ids, widths, vertical metrics), so no font
library ships to the browser.

  python scripts/mix-pdf-fonts.py
"""
import io, json, os, sys
from fontTools.ttLib import TTFont
from fontTools import subset
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
SRC = os.path.join(ROOT, "node_modules")
OUT = os.path.join(ROOT, "public", "fonts", "mix-pdf")

LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AA, 0x20AC, 0x2212]
CYR = [*range(0x400, 0x460)]
PUNCT = [0x20, *map(ord, "!\"'(),-./:;?"), 0xA0, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2026]
HEB = [*range(0x5D0, 0x5EB), 0x5BE, 0x5F3, 0x5F4]


def cut(font, codes):
    opt = subset.Options()
    opt.layout_features = []
    opt.hinting = False
    opt.notdef_outline = True
    opt.name_IDs = [1, 2, 4, 6]
    opt.drop_tables += ["GPOS", "GSUB", "GDEF", "STAT", "DSIG", "meta", "MVAR", "HVAR"]
    s = subset.Subsetter(opt)
    s.populate(unicodes=codes)
    s.subset(font)
    return font


def tabular(font):
    """Make the tnum digits the ones the cmap points at."""
    gsub = font["GSUB"].table
    swaps = {}
    for rec in gsub.FeatureList.FeatureRecord:
        if rec.FeatureTag != "tnum":
            continue
        for li in rec.Feature.LookupListIndex:
            for st in gsub.LookupList.Lookup[li].SubTable:
                st = getattr(st, "ExtSubTable", st)
                swaps.update(getattr(st, "mapping", {}))
    n = 0
    for t in font["cmap"].tables:
        for code, g in list(t.cmap.items()):
            # figures only: a tabular comma or full stop leaves a hole in "2,438"
            if 0x30 <= code <= 0x39 and g in swaps:
                t.cmap[code] = swaps[g]
                n += 1
    assert n, "no tnum digits found"


def save(font, name, codes, psname, metrics):
    for rec in font["name"].names:
        if rec.nameID in (4, 6):
            rec.string = psname
    font.flavor = None
    path = os.path.join(OUT, name + ".ttf")
    font.save(path)
    f = TTFont(path)
    upm = f["head"].unitsPerEm
    k = 1000 / upm
    cmap = f.getBestCmap()
    order = {g: i for i, g in enumerate(f.getGlyphOrder())}
    hmtx = f["hmtx"]
    glyphs = {chr(c): [order[cmap[c]], round(hmtx[cmap[c]][0] * k, 2)] for c in codes if c in cmap}
    os2, head = f["OS/2"], f["head"]
    metrics[name] = {
        "ps": psname,
        "ascent": round(f["hhea"].ascent * k), "descent": round(f["hhea"].descent * k),
        "cap": round(getattr(os2, "sCapHeight", 0) * k) or 700,
        "bbox": [round(v * k) for v in (head.xMin, head.yMin, head.xMax, head.yMax)],
        "notdef": round(hmtx[".notdef"][0] * k, 2),
        "glyphs": glyphs,
    }
    print(name, os.path.getsize(path), "bytes", len(glyphs), "chars")


def main():
    os.makedirs(OUT, exist_ok=True)
    metrics = {}
    inter = os.path.join(SRC, "@fontsource-variable", "inter", "files")
    for w in (400, 500, 600):
        for part, codes in (("latin", LATIN), ("latin-ext", LATIN), ("cyrillic", CYR)):
            f = TTFont(os.path.join(inter, f"inter-{part}-wght-normal.woff2"))
            have = set(f.getBestCmap())
            want = [c for c in codes if c in have]
            if not want:
                continue
            f = instantiateVariableFont(f, {"wght": w})
            if part == "latin":
                tabular(f)
            key = {"latin": "inter", "latin-ext": "interx", "cyrillic": "interc"}[part]
            save(cut(f, want), f"{key}-{w}", want, f"MorgiInter{part.replace('-', '').title()}-{w}", metrics)
    asst = os.path.join(SRC, "@fontsource", "assistant", "files")
    for w in (400, 600, 700):
        f = TTFont(os.path.join(asst, f"assistant-hebrew-{w}-normal.woff2"))
        codes = [c for c in HEB + LATIN if c in f.getBestCmap()]
        save(cut(f, codes), f"assistant-{w}", codes, f"MorgiAssistant-{w}", metrics)
        # the punctuation inside a Hebrew sentence, in the sentence's own face
        f = TTFont(os.path.join(asst, f"assistant-latin-{w}-normal.woff2"))
        codes = [c for c in PUNCT if c in f.getBestCmap()]
        save(cut(f, codes), f"assistantp-{w}", codes, f"MorgiAssistantPunct-{w}", metrics)
    with io.open(os.path.join(OUT, "metrics.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(metrics, fh, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    sys.exit(main())
