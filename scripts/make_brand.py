"""TrackMyPet brand + ID-tag artwork generator.

  python3 scripts/make_brand.py [BASE_URL] [COUNT]

Writes to brand/:
  logo-mark.svg / .png        colour mark (navy collar tag + yellow paw-pin, two colours)
  logo-mark-mono.svg          one colour, for engraving / stamps
  logo-horizontal.svg / .png  mark + wordmark (lettering outlined, no font needed)
  tags/front.svg              30 mm ID-tag front, one colour, engraving-ready (mm units)
  tags/TMP-XXXX-XXXX-back.svg per-tag back: QR code + tag ID
  tags/engraving-sheet.pdf    all fronts + backs at 1:1 scale for the engraver
  tags/tag-ids.csv            tag ID, QR URL — register these in the app (Live tags → Activate)
Needs: rsvg-convert, Pillow, fontTools, segno (pip install segno).
"""
import os, sys, csv, secrets, subprocess
import segno
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen

ROOT = os.path.join(os.path.dirname(__file__), "..")
BRAND = os.path.join(ROOT, "brand"); TAGS = os.path.join(BRAND, "tags")
os.makedirs(TAGS, exist_ok=True)
BASE = sys.argv[1] if len(sys.argv) > 1 else "https://claude.ai/artifact/UTwLneoXwNTk42kgt3ATz3"
COUNT = int(sys.argv[2]) if len(sys.argv) > 2 else 10
BLUE, BLUE_LT, BLACK = "#1f6feb", "#6ea8ff", "#000000"
TEAL, DEEP, YELLOW, INK, NAVY, CORAL = "#00a3b4", "#00b2c3", "#ffd21f", "#073b4c", "#073b4c", "#ff6b4a"

# ------------------------------------------------------------------ outlined text
def text_path(txt, font_file, size, x=0, y=0, tracking=0):
    f = TTFont(os.path.join(BRAND, "fonts", font_file))
    gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm
    k = size / upm
    pen = SVGPathPen(gs); cx = 0; xmax = 0
    for ch in txt:
        g = cmap[ord(ch)]
        tp = TransformPen(pen, (k, 0, 0, -k, x + cx, y))
        gs[g].draw(tp)
        cx += gs[g].width * k + tracking
    return pen.getCommands(), cx - tracking

# ------------------------------------------------------------------ the mark
# White collar tag with an outlined paw whose main pad is a location pin, and a blue dot in the pin.
# TMP_LOGO_INK=blue switches the outlines from black to blue.
# Not tied to any one animal; the hole in the pad is the pin's dot.
DISC = "M100 12a88 88 0 1 1 0 176a88 88 0 1 1 0-176z M100 22a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"
PAD = ("M100 84c-21 0-37 15.5-37 35.5C63 146 100 178 100 178s37-32 37-58.5C137 99.5 121 84 100 84z"
       " M100 107a12.5 12.5 0 1 0 0 25a12.5 12.5 0 1 0 0-25z")
def _toe(cx, cy, rx, ry, a): return f'<ellipse cx="{cx}" cy="{cy}" rx="{rx}" ry="{ry}" transform="rotate({a} {cx} {cy})"/>'
TOES = _toe(57, 92, 11, 14.5, -28) + _toe(81, 64, 12, 16, -10) + _toe(119, 64, 12, 16, 10) + _toe(143, 92, 11, 14.5, 28)
def paw(fill, dot=None):
    d = f'<circle cx="100" cy="119.5" r="12.5" fill="{dot}"/>' if dot else ""
    return f'<g fill="{fill}"><path d="{PAD}" fill-rule="evenodd"/>{TOES}</g>{d}'

PAD_OUT = PAD.split(" M")[0]
INK_STYLE = os.environ.get("TMP_LOGO_INK", "black")   # "black" or "blue" paw outline

def paw_line(ink, dot, bg="#fff", sw=8):
    """Outlined paw-pin: white pads with an ink outline, and a filled pin dot."""
    return (f'<g fill="{bg}" stroke="{ink}" stroke-width="{sw}" stroke-linejoin="round">'
            f'<path d="{PAD_OUT}"/>{TOES}</g><circle cx="100" cy="119.5" r="11" fill="{dot}"/>')

def tag_line(ink, bg="#fff"):
    return (f'<circle cx="100" cy="100" r="85" fill="{bg}" stroke="{ink}" stroke-width="6"/>'
            f'<circle cx="100" cy="31" r="8" fill="none" stroke="{ink}" stroke-width="4"/>')

def mark(color=True, size=None, ink=None):
    w = f' width="{size}" height="{size}"' if size else ""
    if color:
        ink = ink or (BLUE if INK_STYLE == "blue" else BLACK)
        body = tag_line(ink) + paw_line(ink, BLUE)
    else:  # one colour for engraving
        body = tag_line("#000", "none") + paw_line("#000", "#000", "none")
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"{w}>{body}</svg>'

def app_icon():
    ink = BLUE if INK_STYLE == "blue" else BLACK
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#fff"/>'
            f'<g transform="translate(100 104) scale(1.18) translate(-100 -118)">{paw_line(ink, BLUE, sw=9)}</g></svg>')

def horizontal(dark=False):
    F = "fredoka-latin-700-normal.woff"
    d, w = text_path("TrackMyPet", F, 100, 224, 136)
    W = int(224 + w + 14)
    inner = mark().split(">", 1)[1].rsplit("</svg>", 1)[0]
    if dark:  # for dark backgrounds: white outlines on transparent, blue dot, light-blue type
        inner = tag_line("#fff", "none") + paw_line("#fff", BLUE_LT, "none")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 200" width="{W}" height="200">'
            f'<g>{inner}</g><path d="{d}" fill="{BLUE_LT if dark else BLUE}"/></svg>')

# ------------------------------------------------------------------ Live Tag (GPS tracker) face label
# 44 x 32 mm rounded rectangle; UV-print white (+ the small blue pin dot) on a black enclosure.
def live_tag_face(preview=False):
    F = "fredoka-latin-700-normal.woff"
    d1, w1 = text_path("TrackMyPet", F, 4.4, 0, 0)
    d2, w2 = text_path("LIVE", F, 3.0, 0, 0, tracking=0.5)
    bg = f'<rect x="0" y="0" width="44" height="32" rx="7" fill="{BLACK}"/>' if preview else \
         '<rect x="0.05" y="0.05" width="43.9" height="31.9" rx="7" fill="none" stroke="#ff0000" stroke-width="0.05"/>'
    ink = "#fff" if preview else "#000"
    waves = (f'<path d="M30.8 4.6a4.6 4.6 0 0 1 3.1 3.1M31.4 1.6a7.8 7.8 0 0 1 5.3 5.3" fill="none" stroke="{ink}" stroke-width="1" stroke-linecap="round"/>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 32" width="44mm" height="32mm">{bg}'
            f'<g transform="translate(10.5 -2.4) scale(0.115)">{paw_line(ink, BLUE if preview else ink, "none", 9)}</g>{waves}'
            f'<path transform="translate({22 - w1 / 2:.3f} 23.6)" d="{d1}" fill="{ink}"/>'
            f'<rect x="{22 - w2 / 2 - 1.4:.2f}" y="25.3" width="{w2 + 2.8:.2f}" height="4.2" rx="2.1" fill="{ink}"/>'
            f'<path transform="translate({22 - w2 / 2:.3f} 28.6)" d="{d2}" fill="{BLACK if preview else "#fff"}"/></svg>')

# ------------------------------------------------------------------ 30 mm engraving art (units = mm)
def tag_front():
    inner = mark(color=False).split(">", 1)[1].rsplit("</svg>", 1)[0]
    d, w = text_path("TrackMyPet", "fredoka-latin-700-normal.woff", 3.5, 0, 0)
    d2, w2 = text_path("SCAN IF FOUND", "figtree-latin-700-normal.woff", 2.0, 0, 0, tracking=0.25)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30" width="30mm" height="30mm">'
            f'<circle cx="15" cy="15" r="14.9" fill="none" stroke="#ff0000" stroke-width="0.05"/>'  # red hairline = cut/blank outline, not engraved
            f'<circle cx="15" cy="3.2" r="1.25" fill="none" stroke="#ff0000" stroke-width="0.05"/>'
            f'<g transform="translate(8.6 5.6) scale(0.064)">{inner}</g>'
            f'<path transform="translate({15 - w / 2:.3f} 22.4)" d="{d}" fill="#000"/>'
            f'<path transform="translate({15 - w2 / 2:.3f} 25.6)" d="{d2}" fill="#000"/></svg>')

def tag_back(tag_id, url):
    q = segno.make(url, error="m", micro=False)
    n = q.symbol_size(border=0)[0]
    side = 15.5; m = side / n; x0 = 15 - side / 2; y0 = 6.2
    cells = "".join(f"M{x0 + c * m:.3f} {y0 + r * m:.3f}h{m:.3f}v{m:.3f}h{-m:.3f}z"
                    for r, row in enumerate(q.matrix) for c, v in enumerate(row) if v)
    d, w = text_path(tag_id, "figtree-latin-700-normal.woff", 2.1, 0, 0, tracking=0.12)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30" width="30mm" height="30mm">'
            f'<circle cx="15" cy="15" r="14.9" fill="none" stroke="#ff0000" stroke-width="0.05"/>'
            f'<circle cx="15" cy="3.2" r="1.25" fill="none" stroke="#ff0000" stroke-width="0.05"/>'
            f'<path d="{cells}" fill="#000"/>'
            f'<path transform="translate({15 - w / 2:.3f} 25.4)" d="{d}" fill="#000"/></svg>'), n

def write(name, svg):
    p = os.path.join(BRAND, name); open(p, "w").write(svg); return p

def png(svg_path, out, w):
    subprocess.run(["rsvg-convert", "-w", str(w), svg_path, "-o", out], check=True)

if __name__ == "__main__":
    png(write("logo-mark.svg", mark()), os.path.join(BRAND, "logo-mark.png"), 1024)
    write("logo-mark-mono.svg", mark(color=False))
    write("app-icon.svg", app_icon())
    hp = write("logo-horizontal.svg", horizontal())
    png(write("logo-horizontal-dark.svg", horizontal(dark=True)), os.path.join(BRAND, "logo-horizontal-dark.png"), 1600)
    os.makedirs(os.path.join(BRAND, "live-tag"), exist_ok=True)
    write("live-tag/face-print.svg", live_tag_face())
    png(write("live-tag/face-preview.svg", live_tag_face(preview=True)), os.path.join(BRAND, "live-tag", "face-preview.png"), 880)
    png(hp, os.path.join(BRAND, "logo-horizontal.png"), 1600)
    front = write("tags/front.svg", tag_front())
    ids_file = os.path.join(TAGS, "tag-ids.csv")
    rows = []
    if os.path.exists(ids_file):  # keep IDs stable between runs
        rows = [r for r in csv.DictReader(open(ids_file))][:COUNT]
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while len(rows) < COUNT:
        tid = "TMP-" + "".join(secrets.choice(alphabet) for _ in range(4)) + "-" + "".join(secrets.choice(alphabet) for _ in range(4))
        rows.append({"tag_id": tid})
    backs = []
    for r in rows:
        # Claude-hosted preview uses #scan-ID; a deployed server has the shorter /t/ID route (logs the scan server-side)
        r["qr_url"] = BASE.rstrip("/") + ("#scan-" if "claude.ai/artifact" in BASE else "/t/") + r["tag_id"]
        svg, n = tag_back(r["tag_id"], r["qr_url"])
        r["qr_modules"] = n
        backs.append(write(f"tags/{r['tag_id']}-back.svg", svg))
    with open(ids_file, "w", newline="") as f:
        wr = csv.DictWriter(f, fieldnames=["tag_id", "qr_url", "qr_modules"]); wr.writeheader(); wr.writerows(rows)
    # 1:1 engraving sheet: row of fronts, row of backs (Letter, mm)
    cols = 5; pitch = 36
    def place(path, x, y):
        inner = open(path).read().split(">", 1)[1].rsplit("</svg>", 1)[0]
        return f'<g transform="translate({x} {y})">{inner}</g>'
    parts = []
    for i, b in enumerate(backs):
        cx, cy = 14 + (i % cols) * pitch, 30 + (i // cols) * 2 * pitch
        parts.append(place(front, cx, cy)); parts.append(place(b, cx, cy + pitch))
    t, tw = text_path(f"TrackMyPet ID tags - 30 mm discs - 1:1 scale - black = engrave, red = blank outline (do not engrave) - {len(backs)} tags", "figtree-latin-700-normal.woff", 3.2, 14, 16)
    sheet = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 215.9 279.4" width="215.9mm" height="279.4mm">'
             f'<rect width="215.9" height="279.4" fill="#fff"/><path d="{t}" fill="#000"/>{"".join(parts)}</svg>')
    sp = write("tags/engraving-sheet.svg", sheet)
    subprocess.run(["rsvg-convert", "-f", "pdf", sp, "-o", os.path.join(TAGS, "engraving-sheet.pdf")], check=True)
    print("tags:", [r["tag_id"] for r in rows], "QR modules:", rows[0]["qr_modules"], "module size mm:", round(15.5 / rows[0]["qr_modules"], 3))
