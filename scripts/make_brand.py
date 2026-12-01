"""TrackMyPet brand + ID-tag artwork generator.

  python3 scripts/make_brand.py [BASE_URL] [COUNT]

Writes to brand/:
  logo-mark.svg / .png        colour mark ("Pip": puppy-pin on a collar tag)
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
# "Pip": a puppy whose head is a location pin, sitting on a round collar tag (with its ring hole).
PINK = "#ff8fa3"
DISC = "M100 14a86 86 0 1 1 0 172a86 86 0 1 1 0-172z M100 23a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"  # disc with ring hole
HEAD = "M100 54c-27 0-47 20-47 46C53 130 100 170 100 170s47-40 47-70C147 74 127 54 100 54z"   # pin = head, point = chin
EARL = "M86 57C62 46 38 60 38 92c0 17 16 22 24 9c6-10 7-26 24-44z"
EARR = "M114 57C138 46 162 60 162 92c0 17-16 22-24 9c-6-10-7-26-24-44z"
EYES = "M77.5 93a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0z M107.5 93a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0z"
NOSE = "M91 105q9-4 18 0q-2 8-9 10q-7-2-9-10z"
MOUTH = "M100 115v4M89 119q5.5 6 11 0q5.5 6 11 0"
TILT = 'transform="rotate(-7 100 112)"'

def pup(shadow=True):
    sh = f'<path d="{HEAD}" fill="{NAVY}" opacity=".2" transform="translate(3 6)"/>' if shadow else ""
    return (f'<g {TILT}>{sh}<path d="{HEAD}" fill="{YELLOW}"/><path d="{EARL}" fill="{CORAL}"/><path d="{EARR}" fill="{CORAL}"/>'
            f'<circle cx="74" cy="110" r="7" fill="{CORAL}" opacity=".45"/><circle cx="126" cy="110" r="7" fill="{CORAL}" opacity=".45"/>'
            f'<path d="{EYES}" fill="{NAVY}"/><circle cx="87.6" cy="90.4" r="2.6" fill="#fff"/><circle cx="117.6" cy="90.4" r="2.6" fill="#fff"/>'
            f'<path d="M93.5 120.5q0 13 6.5 13q6.5 0 6.5-13z" fill="{PINK}"/><path d="M100 122v7" stroke="#e86a82" stroke-width="1.6" stroke-linecap="round"/>'
            f'<path d="{NOSE}" fill="{NAVY}"/>'
            f'<path d="{MOUTH}" fill="none" stroke="{NAVY}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></g>')

def mark(color=True, size=None):
    w = f' width="{size}" height="{size}"' if size else ""
    if color:
        body = f'<path d="{DISC}" fill="{DEEP}" fill-rule="evenodd"/>{pup()}'
    else:  # one colour for engraving: tag rim, solid head + ears, face knocked out
        body = (f'<circle cx="100" cy="100" r="82" fill="none" stroke="#000" stroke-width="8"/>'
                f'<circle cx="100" cy="32" r="9" fill="none" stroke="#000" stroke-width="4"/>'
                f'<g {TILT}><path d="{EARL} {EARR}" fill="#000"/>'
                f'<path d="{HEAD}" fill="#fff" stroke="#000" stroke-width="7" stroke-linejoin="round"/>'
                f'<path d="{EYES} {NOSE}" fill="#000"/>'
                f'<path d="{MOUTH}" fill="none" stroke="#000" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></g>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"{w}>{body}</svg>'

def app_icon():
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="ib" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="#19d3e3"/><stop offset="1" stop-color="#0096b4"/></linearGradient></defs>'
            f'<rect width="200" height="200" fill="url(#ib)"/>'
            f'<g transform="translate(100 104) scale(1.12) translate(-100 -112)">{pup()}</g></svg>')

# Bouncy wordmark: rounded Fredoka, letters hop a little, three brand colours.
HOP = [(0, -2), (-3, 1.5), (1, -1), (-2, 2), (2.5, -1.5)]
def bouncy(word, font, size, x, y, color, seed=0):
    out, cx = [], x
    for i, ch in enumerate(word):
        dy, rot = HOP[(i + seed) % len(HOP)]
        d, w = text_path(ch, font, size, 0, 0)
        out.append(f'<path d="{d}" fill="{color}" transform="translate({cx:.1f} {y + dy:.1f}) rotate({rot} {w / 2:.1f} {-size * .35:.1f})"/>')
        cx += w - size * .01
    return "".join(out), cx - x

def horizontal():
    F = "fredoka-latin-700-normal.woff"
    a, w1 = bouncy("Track", F, 96, 222, 134, NAVY)
    b, w2 = bouncy("My", F, 96, 222 + w1 + 2, 134, CORAL, 2)
    c, w3 = bouncy("Pet", F, 96, 222 + w1 + w2 + 4, 134, TEAL, 4)
    W = int(222 + w1 + w2 + w3 + 16)
    inner = mark().split(">", 1)[1].rsplit("</svg>", 1)[0]
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 200" width="{W}" height="200"><g>{inner}</g>{a}{b}{c}</svg>'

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
