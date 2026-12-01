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
SC, SCZ = "San Carlos", "94070"
RC, RCZ = "Redwood City", "94063"
BE, BEZ = "Belmont", "94002"
owners = {
    "demo-maya": dict(displayName="Maya R.", neighborhood=SC, zip=SCZ, plan="premium"),
    "demo-jon": dict(displayName="Jon P.", neighborhood=SC, zip=SCZ, plan="free"),
    "demo-priya": dict(displayName="Priya S.", neighborhood=BE, zip=BEZ, plan="free"),
    "demo-leo": dict(displayName="Leo M.", neighborhood=SC, zip=SCZ, plan="free"),
    "demo-ana": dict(displayName="Ana G.", neighborhood=RC, zip=RCZ, plan="premium"),
    "demo-sam": dict(displayName="Sam K.", neighborhood=SC, zip=SCZ, plan="free"),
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
    "ziggy": dict(ownerId="demo-ana", name="Ziggy", species="cat", breed="Russian blue mix", color="solid grey", sex="male (neutered)", age="7 years", size="medium", markings="Silver-grey all over, bright green eyes, purple collar with bell.",
        photo=cat(("#efe6fb", "#d4c4f2"), "#8a909b", "#b9a3b5", eye="#5fbf3f", collar="#8b5cf6"), status="lost"),
    "coco": dict(ownerId="demo-sam", name="Coco", species="dog", breed="Chocolate labradoodle", color="chocolate brown", sex="female (spayed)", age="3 years", size="large", markings="Curly brown coat, pink collar, very friendly.",
        photo=dog(("#fff1d6", "#f7d9a4"), "#6b3f22", "#4a2a15", collar="#ec4899"), status="home"),
    "bella": dict(ownerId="demo-ana", name="Bella", species="dog", breed="Siberian husky", color="grey and white", sex="female", age="2 years", size="large", markings="Grey ears, white face and chest, orange collar. Escape artist — jumps fences.",
        photo=dog(("#dcecf7", "#a9cbe6"), "#e9ecef", "#6b7280", eye_patch=None, collar="#f97316", chest="#ffffff"), status="home"),
    "pumpkin": dict(ownerId="demo-jon", name="Pumpkin", species="cat", breed="Calico", color="white, orange and black patches", sex="female (spayed)", age="5 years", size="small", markings="Orange stripes across the forehead, orange patch on her side, green collar.",
        photo=cat(("#e6f4ea", "#bfe3c9"), "#f3efe8", "#f2b8a0", chest="#ffffff", stripes="#d97a2b", collar="#22c55e"), status="home"),
}
found_luna = cat(("#cfd8dc", "#90a4ae"), "#1e1e22", "#4a3b40", chest="#f5f5f2", tilt=-7)  # same cat, different place/pose
found_dog = dog(("#fde7d4", "#f8c9a0"), "#f6f1e7", "#d9c7ae", collar="#9ca3af", tilt=5)       # unknown small white dog

out = {"profiles": {}, "pets": {}, "posts": {}, "tags": {}, "notifications": {}}
for uid, p in owners.items():
    out["profiles"][uid] = dict(p, email="", phone="", createdAt=now - 40 * 24 * H, alertsSeenAt=now - 40 * 24 * H, sample=True)
for i, (pid, p) in enumerate(pets.items()):
    o = owners[p["ownerId"]]
    out["pets"][pid] = dict(ownerId=p["ownerId"], name=p["name"], species=p["species"], breed=p["breed"], color=p["color"], sex=p["sex"], age=p["age"], size=p["size"], markings=p["markings"],
        neighborhood=o["neighborhood"], zip=o["zip"], photos=[to_data_url(p["photo"])], status=p["status"], tagId="",
        contact=dict(name=o["displayName"], phone="(650) 555-01" + str(10 + i), email=pid + "@example.com", showPhone=True, showEmail=True),
        lostInfo=None, traits=None, createdAt=now - (30 - i) * 24 * H, updatedAt=now - 2 * H, sample=True)

def post(pid, **kw):
    base = dict(comments=[], status="open", sample=True)
    base.update(kw); out["posts"][pid] = base
def contact(pid):
    c = out["pets"][pid]["contact"]; return dict(phone=c["phone"], email=c["email"])
def lost(pid, where, when, reward, notes, hours, post_id):
    out["pets"][pid]["lostInfo"] = dict(lastSeen=where, lastSeenAt=when, reward=reward, notes=notes, since=now - hours * H, postId=post_id)

lost("luna", "Alley behind Laurel St & Arroyo Ave", "Sat evening", "$150", "Indoor cat, slipped out a window.", 26, "p-luna")
post("p-luna", type="lost", authorId="demo-jon", authorName="Jon P.", petId="luna", petName="Luna", species="cat", text="Luna slipped out a window Saturday evening. She's an indoor cat and very shy — please check garages and under decks, and call rather than chase her.", where="Alley behind Laurel St & Arroyo Ave", when="Sat evening", reward="$150", neighborhood=SC, zip=SCZ, contact=contact("luna"), createdAt=now - 26 * H,
     comments=[dict(by="demo-leo", name="Leo M.", kind="sighting", text="Sun 6:15 am — a black cat with a white chest ran under a porch on Cedar St.", where="Cedar St near Arroyo Ave", at=now - 9 * H),
               dict(by="demo-sam", name="Sam K.", kind="comment", text="Checked our garage on Elm St, no luck yet. Sharing with the Burton Park group.", at=now - 7 * H)])
lost("rocky", "Twin Pines Park, Belmont", "Today 7:30 am", "", "Slipped his leash chasing a squirrel.", 5, "p-rocky")
post("p-rocky", type="lost", authorId="demo-priya", authorName="Priya S.", petId="rocky", petName="Rocky", species="dog", text="Rocky slipped his leash chasing a squirrel. He's friendly and food-motivated — he'll come to anyone with a treat.", where="Twin Pines Park, Belmont", when="Today 7:30 am", neighborhood=BE, zip=BEZ, contact=contact("rocky"), createdAt=now - 5 * H,
     comments=[dict(by="demo-maya", name="Maya R.", kind="sighting", text="Beagle with a blue collar trotting north on Old County Rd about 20 minutes ago.", where="Old County Rd & Ralston Ave", at=now - 3 * H)])
lost("ziggy", "Hudson St near Brewster Ave, Redwood City", "Thu night", "$200", "Indoor/outdoor cat, hasn't come home for two nights.", 52, "p-ziggy")
post("p-ziggy", type="lost", authorId="demo-ana", authorName="Ana G.", petId="ziggy", petName="Ziggy", species="cat", text="Ziggy hasn't come home for two nights. He's microchipped and wears a purple collar with a bell. Please check sheds and garages!", where="Hudson St near Brewster Ave", when="Thu night", reward="$200", neighborhood=RC, zip=RCZ, contact=contact("ziggy"), createdAt=now - 52 * H)
post("p-found1", type="found", authorId="demo-leo", authorName="Leo M.", species="cat", description="Black cat, white chest, no collar", text="Pet is seen only. Hiding under a porch, wouldn't come out.", where="Cedar St near Arroyo Ave", when="Sun 6:15 am", neighborhood=SC, zip=SCZ, photo=to_data_url(found_luna), contact=dict(phone="(650) 555-0177", email="leo@example.com"), createdAt=now - 8 * H)
post("p-found2", type="found", authorId="demo-sam", authorName="Sam K.", species="dog", description="Small white dog, grey collar, no tag", text="Pet is with me. Very sweet, a little scared. Found wandering on Brittan Ave.", where="Brittan Ave & Alameda de las Pulgas", when="Today 9:10 am", neighborhood=SC, zip=SCZ, photo=to_data_url(found_dog), contact=dict(phone="(650) 555-0188", email="sam@example.com"), createdAt=now - 3 * H)
post("p-sighting1", type="sighting", authorId="demo-jon", authorName="Jon P.", species="dog", text="Medium brown dog with no collar running loose near the Caltrain station — headed toward Holly St. Didn't let me get close.", where="San Carlos Caltrain station", when="Today 8:05 am", neighborhood=SC, zip=SCZ, createdAt=now - 4 * H)
post("p-general", type="general", authorId="demo-maya", authorName="Maya R.", text="Reminder: free pet microchip & QR tag clinic this Saturday 10–2 at the San Carlos Library. Bring your pet's vaccination records!", neighborhood=SC, zip=SCZ, createdAt=now - 30 * H,
     comments=[dict(by="demo-sam", name="Sam K.", kind="comment", text="Thanks! Will bring Coco.", at=now - 28 * H)])
post("p-coyote", type="general", authorId="demo-sam", authorName="Sam K.", text="Heads up: coyote seen at dusk on the trail at Big Canyon Park two evenings in a row. Keep small pets inside after dark.", neighborhood=SC, zip=SCZ, createdAt=now - 20 * H)
post("p-reunited", type="lost", authorId="demo-leo", authorName="Leo M.", petId="mochi", petName="Mochi", species="cat", text="Mochi got out during a delivery.", where="Elm St & Holly St", when="Last week", neighborhood=SC, zip=SCZ, status="reunited", resolvedAt=now - 70 * H, createdAt=now - 96 * H,
     comments=[dict(by="demo-maya", name="Maya R.", kind="comment", text="Scanned his collar QR — he's in my yard! Messaged you.", at=now - 72 * H)])
post("p-reunited2", type="lost", authorId="demo-ana", authorName="Ana G.", petId="bella", petName="Bella", species="dog", text="Bella jumped the back fence during fireworks.", where="Stafford Park, Redwood City", when="2 weeks ago", neighborhood=RC, zip=RCZ, status="reunited", resolvedAt=now - 300 * H, createdAt=now - 310 * H,
     comments=[dict(by="demo-priya", name="Priya S.", kind="sighting", text="Husky with an orange collar at the Belmont Sports Complex!", where="Belmont Sports Complex", at=now - 306 * H)])

COORDS = {'Alley behind Laurel St & Arroyo Ave': (37.5049, -122.2629), 'Cedar St near Arroyo Ave': (37.5036, -122.2662), 'Twin Pines Park, Belmont': (37.5193, -122.2788), 'Old County Rd & Ralston Ave': (37.5201, -122.2745), 'Hudson St near Brewster Ave': (37.4876, -122.2335), 'Brittan Ave & Alameda de las Pulgas': (37.4958, -122.2703), 'San Carlos Caltrain station': (37.5076, -122.2601), 'Elm St & Holly St': (37.5003, -122.2521), 'Stafford Park, Redwood City': (37.4789, -122.2352), 'Belmont Sports Complex': (37.5139, -122.2618)}
# approximate map pins for the sample posts and sightings
for _p in out["posts"].values():
    if _p.get("where") in COORDS: _p["lat"], _p["lng"] = COORDS[_p["where"]]
    for _c in _p.get("comments", []):
        if _c.get("where") in COORDS: _c["lat"], _c["lng"] = COORDS[_c["where"]]

os.makedirs("scripts", exist_ok=True)
json.dump(out, open("scripts/seed.json", "w"))
print({k: len(v) for k, v in out.items()}, os.path.getsize("scripts/seed.json") // 1024, "KB")
for pid, p in out["pets"].items(): print(pid, len(p["photos"][0]) // 1024, "KB")
