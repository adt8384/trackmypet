"""End-to-end smoke test of the PWA against a local server (python3 scripts/e2e.py BASE_URL OUTDIR)."""
# Note: start the server with PREMIUM_LIVE=1 for this script (it walks through the Premium upgrade + live tag simulator).
import sys, os, time
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8099"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/shots"
os.makedirs(OUT, exist_ok=True)
errors = []

def shot(page, name): page.screenshot(path=f"{OUT}/{name}.png", full_page=False)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append("console: " + m.text))
    page.goto(BASE + "/#feed"); page.wait_for_timeout(1500)
    shot(page, "00-guest-feed")
    assert page.locator("#navLogin").is_visible() and not page.locator("#navLogout").is_visible(), "guest menu"
    # guest tries to post -> sign-up sheet
    page.click("#postBtn"); page.wait_for_timeout(300)
    assert page.locator("#authf").count() == 1, "auth prompt for guest"
    page.click("[data-m=signup]"); page.wait_for_selector("#au3"); page.wait_for_timeout(300)
    email = "sam%d@example.com" % int(time.time())
    page.fill("#au3", "Sam Tester"); page.fill("#au1", email); page.fill("#au2", "password123"); page.fill("#au4", "San Carlos"); page.fill("#au5", "94070"); page.fill("#au6", "(650) 555-0199")
    page.click("#authGo"); page.wait_for_timeout(2500)
    assert page.locator("#navLogout").is_visible(), "signed in menu"
    page.goto(BASE + "/#feed"); page.wait_for_timeout(1200)
    shot(page, "01-feed")
    assert page.locator("article.post").count() >= 3, "feed posts"
    # add a pet
    page.goto(BASE + "/#pets"); page.wait_for_timeout(500)
    page.click("#addPet2")
    page.set_input_files("#modalBody input[data-in=lib]", "/tmp/biscuit.jpg")
    page.wait_for_timeout(500)
    page.fill("#pn", "Hazel"); page.select_option("#ps", "dog"); page.fill("#pb", "Golden retriever"); page.fill("#pc", "golden")
    page.click("#petSave"); page.wait_for_timeout(2000)
    assert "#pet-" in page.url, page.url
    shot(page, "02-pet")
    # flyer download
    with page.expect_download() as dl: page.click("#flyerBtn")
    d = dl.value; d.save_as(f"{OUT}/flyer.pdf")
    with page.expect_download() as dl2: page.click("[data-qrsheet]")
    dl2.value.save_as(f"{OUT}/qrtags.pdf")
    # report lost
    page.click("#lostBtn"); page.fill("#l1", "Green Lake north beach"); page.fill("#l3", "$100")
    page.uncheck("#lf input[name=flyer]")
    page.click("#lfGo"); page.wait_for_timeout(2000)
    shot(page, "03-lost-post")
    assert page.locator(".flag.lost").count() >= 1 and page.locator(".poster").count() >= 1, "lost flag + poster board"
    # found flow (no AI key → detail matching)
    page.goto(BASE + "/#found"); page.wait_for_timeout(500)
    page.set_input_files("#ff input[data-in=lib]", "/tmp/found.jpg"); page.wait_for_timeout(400)
    page.select_option("#f1", "cat"); page.fill("#f2", "black cat white chest"); page.fill("#f3", "4400 Linden Ave N")
    page.click("#ffGo"); page.wait_for_timeout(3000)
    shot(page, "04-found-results")
    assert page.locator(".match").count() >= 1, "match rows"
    # plans → demo upgrade
    page.goto(BASE + "/#plans"); page.wait_for_timeout(500); shot(page, "05-plans")
    page.click("#upY"); page.click("#doUp"); page.wait_for_timeout(1500)
    # tags
    page.goto(BASE + "/#tags"); page.wait_for_timeout(800)
    page.click("#actBtn"); page.click("#demoId"); page.click("#af button.btn.primary"); page.wait_for_timeout(1500)
    page.click("text=Tag simulator (demo — no hardware needed)")
    page.click("button[data-sim=home]"); page.wait_for_timeout(1200)
    page.click("button[data-sim=escape]"); page.wait_for_timeout(2500)
    shot(page, "06-tags")
    # alerts
    page.goto(BASE + "/#alerts"); page.wait_for_timeout(1200); shot(page, "07-alerts")
    assert page.locator("text=left the safe zone").count() >= 1, "zone alert"
    # QR scan page as a different user
    tag_id = page.evaluate("fetch('/api/auth/me',{headers:{Authorization:'Bearer '+localStorage.getItem('tmp_token')}}).then(r=>r.json()).then(me=>fetch('/api/tags').then(r=>r.json()).then(t=>t.find(x=>x.ownerId===me.uid).id))")
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    m = ctx2.new_page()
    m.on("pageerror", lambda e: errors.append("mobile pageerror: " + str(e)))
    m.goto(BASE + "/t/" + tag_id); m.wait_for_timeout(1800)
    shot(m, "08-scan-mobile")
    m.fill("#s1", "Laurel St & Olive St"); m.fill("#s3", "650-555-0177"); m.click("#sm button.primary"); m.wait_for_timeout(1200)
    assert m.locator(".banner.ok").count() == 1, "guest message sent"
    m.goto(BASE + "/#feed"); m.wait_for_timeout(1500); shot(m, "09-feed-mobile")
    # owner sees scan alert + the guest's message
    page.reload(); page.wait_for_timeout(1500); page.goto(BASE + "/#alerts"); page.wait_for_timeout(1500)
    assert page.locator("text=tag was just scanned").count() >= 1, "scan alert"
    assert page.locator("text=Laurel St & Olive St").count() >= 1, "guest message delivered"
    # log out, log back in
    page.goto(BASE + "/#logout"); page.wait_for_timeout(300); page.click("#cYes"); page.wait_for_timeout(2000)
    assert page.locator("#navLogin").is_visible(), "logged out"
    page.goto(BASE + "/#login"); page.wait_for_timeout(500)
    page.fill("#au1", email); page.fill("#au2", "password123"); page.click("#authGo"); page.wait_for_timeout(2500)
    page.goto(BASE + "/#pets"); page.wait_for_timeout(1200)
    assert page.locator("text=Hazel").count() >= 1, "data back after login"
    # demo login works
    ctx4 = b.new_context(viewport={"width": 1280, "height": 900}); d4 = ctx4.new_page()
    d4.goto(BASE + "/#login"); d4.wait_for_timeout(1200); shot(d4, "11-login")
    d4.fill("#au1", "maya.demo@example.com"); d4.fill("#au2", "trackmypet-demo"); d4.click("#authGo"); d4.wait_for_timeout(2500)
    d4.goto(BASE + "/#pets"); d4.wait_for_timeout(1200)
    assert d4.locator("text=Biscuit").count() >= 1, "demo account pets"
    # dark mode
    ctx3 = b.new_context(viewport={"width": 1280, "height": 900}, color_scheme="dark")
    dpage = ctx3.new_page(); dpage.goto(BASE + "/#feed"); dpage.wait_for_timeout(1500)
    if not dpage.locator("#modal").is_hidden(): dpage.click("#modalClose")
    shot(dpage, "10-dark")
    b.close()

print("ERRORS:", errors if errors else "none")
