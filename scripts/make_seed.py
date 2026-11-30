"""Builds illustrated sample pets + posts for the demo (scripts/seed.json).

Photos are drawn illustrations (SVG -> JPEG data URLs), clearly sample content.
Usage:  python3 scripts/make_seed.py   (needs rsvg-convert and Pillow)
"""
import base64, io, json, subprocess, time, os
from PIL import Image

def dog(bg, fur, ear, patch=None, patch_side=1, collar="#d62828", eye_patch=None, chest=None, spots=False, tilt=0):
    p = ""
    if patch: p += f'<ellipse cx="{300+patch_side*70}" cy="270" rx="62" ry="80" fill="{patch}"/>'
    if eye_patch: p += f'<circle cx="250" cy="275" r="44" fill="{eye_patch}"/>'
    sp = "".join(f'<circle cx="{x}" cy="{y}" r="{r}" fill="#3a2a20" opacity=".85"/>' for x, y, r in [(220,460,14),(380,480,11),(300,510,9),(260,520,12)]) if spots else ""
    ch = f'<path d="M240 420 Q300 520 360 420 L360 560 L240 560Z" fill="{chest}"/>' if chest else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{bg[0]}"/><stop offset="1" stop-color="{bg[1]}"/></linearGradient></defs>
<rect width="600" height="600" fill="url(#b)"/><ellipse cx="300" cy="590" rx="260" ry="60" fill="#000" opacity=".12"/>
<g transform="rotate({tilt} 300 330)">
<path d="M150 600 Q160 400 300 390 Q440 400 450 600Z" fill="{fur}"/>{ch}{sp}
<path d="M300 400 L300 400" />
<ellipse cx="170" cy="250" rx="55" ry="120" fill="{ear}" transform="rotate(18 170 250)"/>
<ellipse cx="430" cy="250" rx="55" ry="120" fill="{ear}" transform="rotate(-18 430 250)"/>
<ellipse cx="300" cy="285" rx="140" ry="150" fill="{fur}"/>{p}
<ellipse cx="300" cy="360" rx="78" ry="62" fill="#f3e6d6" opacity=".9"/>
<circle cx="250" cy="275" r="17" fill="#1b1410"/><circle cx="350" cy="275" r="17" fill="#1b1410"/>
<circle cx="256" cy="269" r="5" fill="#fff"/><circle cx="356" cy="269" r="5" fill="#fff"/>
<ellipse cx="300" cy="335" rx="30" ry="21" fill="#1b1410"/>
<path d="M300 356 Q300 380 278 388 M300 356 Q300 380 322 388" stroke="#1b1410" stroke-width="6" fill="none" stroke-linecap="round"/>
<path d="M190 428 Q300 470 410 428" stroke="{collar}" stroke-width="22" fill="none" stroke-linecap="round"/><circle cx="300" cy="470" r="16" fill="#e8c547"/>
</g></svg>'''

def cat(bg, fur, inner, chest=None, stripes=None, eye="#7fbf3f", collar=None, tilt=0, socks=None):
    st = "".join(f'<path d="M{x} 170 q10 40 0 70" stroke="{stripes}" stroke-width="12" fill="none" stroke-linecap="round"/>' for x in (270, 300, 330)) if stripes else ""
    st2 = "".join(f'<path d="M{170+i*14} {420+i*8} q60 20 120 0" stroke="{stripes}" stroke-width="14" fill="none" opacity=".8"/>' for i in range(4)) if stripes else ""
    ch = f'<path d="M250 400 Q300 470 350 400 Q340 560 300 580 Q260 560 250 400Z" fill="{chest}"/>' if chest else ""
    col = f'<path d="M205 408 Q300 445 395 408" stroke="{collar}" stroke-width="16" fill="none" stroke-linecap="round"/>' if collar else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{bg[0]}"/><stop offset="1" stop-color="{bg[1]}"/></linearGradient></defs>
<rect width="600" height="600" fill="url(#b)"/><ellipse cx="300" cy="595" rx="240" ry="50" fill="#000" opacity=".12"/>
<g transform="rotate({tilt} 300 330)">
<path d="M160 600 Q170 410 300 395 Q430 410 440 600Z" fill="{fur}"/>{st2}{ch}
<path d="M175 250 L190 100 L280 190Z" fill="{fur}"/><path d="M425 250 L410 100 L320 190Z" fill="{fur}"/>
<path d="M195 220 L203 135 L258 192Z" fill="{inner}"/><path d="M405 220 L397 135 L342 192Z" fill="{inner}"/>
<ellipse cx="300" cy="295" rx="135" ry="125" fill="{fur}"/>{st}
<ellipse cx="300" cy="350" rx="60" ry="42" fill="{chest or fur}" opacity=".95"/>
<ellipse cx="248" cy="285" rx="24" ry="20" fill="{eye}"/><ellipse cx="352" cy="285" rx="24" ry="20" fill="{eye}"/>
<ellipse cx="248" cy="285" rx="7" ry="17" fill="#111"/><ellipse cx="352" cy="285" rx="7" ry="17" fill="#111"/>
<path d="M288 330 L312 330 L300 344Z" fill="#e48aa0"/>
<path d="M300 344 Q300 362 284 366 M300 344 Q300 362 316 366" stroke="#222" stroke-width="4" fill="none"/>
<g stroke="#eee" stroke-width="3" opacity=".8"><path d="M240 345 L160 330"/><path d="M240 355 L162 360"/><path d="M360 345 L440 330"/><path d="M360 355 L438 360"/></g>
{col}</g></svg>'''

def to_data_url(svg, q=78):
    png = subprocess.run(["rsvg-convert", "-w", "560", "-h", "560"], input=svg.encode(), capture_output=True, check=True).stdout
    im = Image.open(io.BytesIO(png)).convert("RGB")
    b = io.BytesIO(); im.save(b, "JPEG", quality=q, optimize=True)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()

now = int(time.time() * 1000)
H = 3600 * 1000
HOOD, ZIP = "Maple Heights", "98103"
owners = {
    "demo-maya": dict(displayName="Maya R.", neighborhood=HOOD, zip=ZIP, plan="premium"),
    "demo-jon": dict(displayName="Jon P.", neighborhood=HOOD, zip=ZIP, plan="free"),
    "demo-priya": dict(displayName="Priya S.", neighborhood="Cedar Park", zip="98115", plan="free"),
    "demo-leo": dict(displayName="Leo M.", neighborhood=HOOD, zip=ZIP, plan="free"),
}
pets = {
    "biscuit": dict(ownerId="demo-maya", name="Biscuit", species="dog", breed="Golden retriever", color="golden, cream muzzle", sex="male (neutered)", age="4 years", size="large", markings="Red collar with brass tag. Friendly but nervous around bikes.",
        photo=dog(("#cfe8f5", "#9cc7dd"), "#d9a35a", "#b9803c"), status="home"),
    "luna": dict(ownerId="demo-jon", name="Luna", species="cat", breed="Domestic shorthair", color="black with white chest", sex="female (spayed)", age="3 years", size="small", markings="White bib on chest, green eyes, no collar. Very shy — don't chase.",
        photo=cat(("#f6e3c5", "#e8c391"), "#1e1e22", "#4a3b40", chest="#f5f5f2"), status="lost"),
    "rocky": dict(ownerId="demo-priya", name="Rocky", species="dog", breed="Beagle mix", color="tricolour: brown, black, white", sex="male", age="6 years", size="medium", markings="Large black patch over left eye, white chest, blue collar.",
        photo=dog(("#e3f1df", "#b7d6ae"), "#a8692e", "#5b3a1e", patch="#2a2220", patch_side=1, collar="#2563eb", chest="#ffffff"), status="lost"),
    "mochi": dict(ownerId="demo-leo", name="Mochi", species="cat", breed="Orange tabby", color="orange with darker stripes", sex="male (neutered)", age="2 years", size="medium", markings="Striped forehead 'M', yellow collar.",
        photo=cat(("#dfe8f7", "#b8c8e8"), "#e08a3c", "#f2b8a0", stripes="#b55f1d", eye="#d9b13b", collar="#f2c200"), status="home"),
    "pepper": dict(ownerId="demo-maya", name="Pepper", species="dog", breed="Border collie", color="black and white", sex="female (spayed)", age="5 years", size="medium", markings="Black patch over right eye, black ears, brown speckles on chest.",
        photo=dog(("#fbe4e4", "#efbcbc"), "#f4f1ec", "#1d1d1d", eye_patch="#1d1d1d", collar="#16a34a", spots=True), status="home"),
}
found_luna = cat(("#cfd8dc", "#90a4ae"), "#1e1e22", "#4a3b40", chest="#f5f5f2", tilt=-7)  # same cat, different place/pose

out = {"profiles": {}, "pets": {}, "posts": {}, "tags": {}, "notifications": {}}
for uid, p in owners.items():
    out["profiles"][uid] = dict(p, email="", phone="", createdAt=now - 40 * 24 * H, alertsSeenAt=now - 40 * 24 * H, sample=True)
for pid, p in pets.items():
    o = owners[p["ownerId"]]
    lost = p["status"] == "lost"
    out["pets"][pid] = dict(ownerId=p["ownerId"], name=p["name"], species=p["species"], breed=p["breed"], color=p["color"], sex=p["sex"], age=p["age"], size=p["size"], markings=p["markings"],
        neighborhood=o["neighborhood"], zip=o["zip"], photos=[to_data_url(p["photo"])], status=p["status"], tagId="",
        contact=dict(name=o["displayName"], phone="(206) 555-01" + str(10 + len(out["pets"])), email=pid + "@example.com", showPhone=True, showEmail=True),
        lostInfo=None, traits=None, createdAt=now - 30 * 24 * H, updatedAt=now - 2 * H, sample=True)

def post(pid, **kw):
    base = dict(comments=[], status="open", sample=True)
    base.update(kw); out["posts"][pid] = base

lp = out["pets"]["luna"]
out["pets"]["luna"]["lostInfo"] = dict(lastSeen="Alley behind Linden Ave N & 42nd St", lastSeenAt="Sat evening", reward="$150", notes="Indoor cat, slipped out a window.", since=now - 26 * H, postId="p-luna")
post("p-luna", type="lost", authorId="demo-jon", authorName="Jon P.", petId="luna", petName="Luna", species="cat", text="Luna slipped out a window Saturday evening. She's an indoor cat and very shy — please check garages and under decks, and call rather than chase her.", where="Alley behind Linden Ave N & 42nd St", when="Sat evening", reward="$150", neighborhood=HOOD, zip=ZIP, contact=dict(phone=lp["contact"]["phone"], email=lp["contact"]["email"]), createdAt=now - 26 * H,
     comments=[dict(by="demo-leo", name="Leo M.", kind="sighting", text="Sun 6:15 am — a black cat with a white chest ran under the porch at 4310 Linden.", where="4310 Linden Ave N", at=now - 9 * H)])
rp = out["pets"]["rocky"]
out["pets"]["rocky"]["lostInfo"] = dict(lastSeen="Ravenna Park, east trailhead", lastSeenAt="Today 7:30 am", reward="", notes="Slipped his leash chasing a squirrel.", since=now - 5 * H, postId="p-rocky")
post("p-rocky", type="lost", authorId="demo-priya", authorName="Priya S.", petId="rocky", petName="Rocky", species="dog", text="Rocky slipped his leash chasing a squirrel. He's friendly and food-motivated — he'll come to anyone with a treat.", where="Ravenna Park, east trailhead", when="Today 7:30 am", neighborhood="Cedar Park", zip="98115", contact=dict(phone=rp["contact"]["phone"], email=rp["contact"]["email"]), createdAt=now - 5 * H)
post("p-found1", type="found", authorId="demo-leo", authorName="Leo M.", species="cat", description="Black cat, white chest, no collar", text="Pet is seen only. Hiding under the porch, wouldn't come out.", where="4310 Linden Ave N", when="Sun 6:15 am", neighborhood=HOOD, zip=ZIP, photo=to_data_url(found_luna), contact=dict(phone="(206) 555-0177", email="leo@example.com"), createdAt=now - 8 * H)
post("p-general", type="general", authorId="demo-maya", authorName="Maya R.", text="Reminder: the Maple Heights pet microchip clinic is this Saturday 10–2 at the community centre. Free QR collar tags for the first 50 pets!", neighborhood=HOOD, zip=ZIP, createdAt=now - 30 * H)
post("p-reunited", type="lost", authorId="demo-leo", authorName="Leo M.", petId="mochi", petName="Mochi", species="cat", text="Mochi got out during a delivery.", where="N 45th St & Midvale", when="Last week", neighborhood=HOOD, zip=ZIP, status="reunited", resolvedAt=now - 70 * H, createdAt=now - 96 * H,
     comments=[dict(by="demo-maya", name="Maya R.", kind="comment", text="Scanned his collar QR — he's in my yard! Messaged you.", at=now - 72 * H)])

os.makedirs("scripts", exist_ok=True)
json.dump(out, open("scripts/seed.json", "w"))
print({k: len(v) for k, v in out.items()}, os.path.getsize("scripts/seed.json") // 1024, "KB")
for pid, p in out["pets"].items(): print(pid, len(p["photos"][0]) // 1024, "KB")
