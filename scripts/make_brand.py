"""TrackMyPet brand + ID-tag artwork generator.

  python3 scripts/make_brand.py [BASE_URL] [COUNT]

Writes to brand/:
  logo-mark.svg / .png        colour mark (collar tag + location pin + paw)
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
# A round collar tag (with its ring hole), a location pin, a paw inside the pin, and a live-signal arc.
PAW = ("M100 96c-11.5 0-20.5 10.6-20.5 18.6 0 6.6 5.9 9.6 11 9.6 4.4 0 6.2-2.5 9.5-2.5s5.1 2.5 9.5 2.5c5.1 0 11-3 11-9.6"
       " 0-8-9-18.6-20.5-18.6z M82.4 86.8a6.4 8.2 0 1 0 12.8 0a6.4 8.2 0 1 0 -12.8 0z M104.8 86.8a6.4 8.2 0 1 0 12.8 0a6.4 8.2 0 1 0 -12.8 0z"
       " M70.2 99a5.6 7.2 -20 1 0 11.2 0a5.6 7.2 -20 1 0 -11.2 0z M118.6 99a5.6 7.2 20 1 0 11.2 0a5.6 7.2 20 1 0 -11.2 0z")
PIN = "M100 52c-26 0-46 19.6-46 45.2C54 128 100 166 100 166s46-38 46-68.8C146 71.6 126 52 100 52z"
DISC = "M100 14a86 86 0 1 1 0 172a86 86 0 1 1 0-172z M100 23a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"  # disc with ring hole

def mark(color=True, size=None):
    w = f' width="{size}" height="{size}"' if size else ""
    if color:
        body = (f'<path d="{DISC}" fill="{DEEP}" fill-rule="evenodd"/>'
                f'<path d="M148 50a62 62 0 0 1 16 30" fill="none" stroke="{YELLOW}" stroke-width="7" stroke-linecap="round"/>'
                f'<path d="M154 42a76 76 0 0 1 22 40" fill="none" stroke="{CORAL}" stroke-width="7" stroke-linecap="round"/>'
                f'<path d="{PIN}" fill="{NAVY}" opacity=".18" transform="translate(3 5)"/>'
                f'<path d="{PIN}" fill="{YELLOW}"/><path d="{PAW}" fill="{NAVY}"/>')
    else:  # one colour: everything that's "ink" gets engraved
        body = (f'<path d="{DISC} M100 22a78 78 0 1 0 0.01 0z" fill="#000" fill-rule="evenodd" opacity="0"/>'
                f'<circle cx="100" cy="100" r="82" fill="none" stroke="#000" stroke-width="8"/>'
                f'<circle cx="100" cy="32" r="9" fill="none" stroke="#000" stroke-width="4"/>'
                f'<path d="M148 50a62 62 0 0 1 16 30" fill="none" stroke="#000" stroke-width="7" stroke-linecap="round"/>'
                f'<path d="{PIN} {PAW}" fill="#000" fill-rule="evenodd"/>')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"{w}>{body}</svg>'

def app_icon():
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="ib" x1="0" y1="0" x2="1" y2="1">'
            f'<stop offset="0" stop-color="#19d3e3"/><stop offset="1" stop-color="#0096b4"/></linearGradient></defs>'
            f'<rect width="200" height="200" fill="url(#ib)"/>'
            f'<g transform="translate(100 108) scale(1.08) translate(-100 -108)">'
            f'<path d="M148 50a62 62 0 0 1 16 30" fill="none" stroke="{YELLOW}" stroke-width="7" stroke-linecap="round"/>'
            f'<path d="M154 42a76 76 0 0 1 22 40" fill="none" stroke="{CORAL}" stroke-width="7" stroke-linecap="round"/>'
            f'<path d="{PIN}" fill="{NAVY}" opacity=".22" transform="translate(3 6)"/>'
            f'<path d="{PIN}" fill="{YELLOW}"/><path d="{PAW}" fill="{NAVY}"/></g></svg>')

def horizontal():
    d1, w1 = text_path("Track", "figtree-latin-800-normal.woff", 92, 218, 132)
    d2, w2 = text_path("MyPet", "figtree-latin-800-normal.woff", 92, 218 + w1, 132)
    W = int(218 + w1 + w2 + 10)
    inner = mark().split(">", 1)[1].rsplit("</svg>", 1)[0]
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 200" width="{W}" height="200">'
            f'<g>{inner}</g><path d="{d1}" fill="{NAVY}"/><path d="{d2}" fill="{TEAL}"/></svg>')

# ------------------------------------------------------------------ 30 mm engraving art (units = mm)
def tag_front():
    inner = mark(color=False).split(">", 1)[1].rsplit("</svg>", 1)[0]
    d, w = text_path("TrackMyPet", "figtree-latin-800-normal.woff", 3.4, 0, 0)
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
