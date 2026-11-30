"""End-to-end smoke test of the PWA against a local server (python3 scripts/e2e.py BASE_URL OUTDIR)."""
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
    # onboarding
    page.fill("#p1", "Sam Tester"); page.fill("#p2", "Maple Heights"); page.fill("#p3", "98103"); page.fill("#p4", "(206) 555-0199"); page.fill("#p5", "sam@example.com")
    page.click("#prf button.btn.primary"); page.wait_for_timeout(1500)
    shot(page, "01-feed")
    assert page.locator("article.post").count() >= 3, "feed posts"
    # add a pet
    page.goto(BASE + "/#pets"); page.wait_for_timeout(500)
    page.click("#addPet2")
    page.set_input_files("#modalBody input[type=file]", "/tmp/biscuit.jpg")
    page.wait_for_timeout(500)
    page.fill("#pn", "Hazel"); page.select_option("#ps", "dog"); page.fill("#pb", "Golden retriever"); page.fill("#pc", "golden")
    page.click("#petSave"); page.wait_for_timeout(2000)
    assert "#pet-" in page.url, page.url
    shot(page, "02-pet")
    # flyer download
    with page.expect_download() as dl: page.click("#flyerBtn")
    d = dl.value; d.save_as(f"{OUT}/flyer.pdf")
    with page.expect_download() as dl2: page.click("#qrBtn")
    dl2.value.save_as(f"{OUT}/qrtags.pdf")
    # report lost
    page.click("#lostBtn"); page.fill("#l1", "Green Lake north beach"); page.fill("#l3", "$100")
    page.uncheck("#lf input[name=flyer]")
    page.click("#lfGo"); page.wait_for_timeout(2000)
    shot(page, "03-lost-post")
    assert page.locator(".lostband").count() >= 1
    # found flow (no AI key → detail matching)
    page.goto(BASE + "/#found"); page.wait_for_timeout(500)
    page.set_input_files("#ff input[type=file]", "/tmp/found.jpg"); page.wait_for_timeout(400)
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
    tag_id = page.evaluate("fetch('/api/tags').then(r=>r.json()).then(t=>t.find(x=>x.ownerId===localStorage.getItem('tmp_uid')).id)")
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    m = ctx2.new_page()
    m.on("pageerror", lambda e: errors.append("mobile pageerror: " + str(e)))
    m.goto(BASE + "/t/" + tag_id); m.wait_for_timeout(1800)
    if not m.locator("#modal").is_hidden(): m.click("#modalClose")
    m.wait_for_timeout(300); shot(m, "08-scan-mobile")
    m.fill("#s1", "Corner of 45th & Meridian"); m.click("#sm button"); m.wait_for_timeout(1200)
    m.goto(BASE + "/#feed"); m.wait_for_timeout(1500); shot(m, "09-feed-mobile")
    # owner sees scan alert
    page.reload(); page.wait_for_timeout(1500); page.goto(BASE + "/#alerts"); page.wait_for_timeout(1500)
    assert page.locator("text=tag was just scanned").count() >= 1, "scan alert"
    # dark mode
    ctx3 = b.new_context(viewport={"width": 1280, "height": 900}, color_scheme="dark")
    dpage = ctx3.new_page(); dpage.goto(BASE + "/#feed"); dpage.wait_for_timeout(1500)
    if not dpage.locator("#modal").is_hidden(): dpage.click("#modalClose")
    shot(dpage, "10-dark")
    b.close()

print("ERRORS:", errors if errors else "none")
