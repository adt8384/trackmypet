"""Exercises the Claude-artifact code path (platform.js claudeAdapter) with a mocked window.claude runtime."""
import sys, os
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8099"
OUT = sys.argv[2] if len(sys.argv) > 2 else "/tmp/shots-claude"
os.makedirs(OUT, exist_ok=True)

MOCK = r"""
(() => {
  const store = {}; const subs = [];
  const coll = (path) => (store[path] = store[path] || {});
  const notify = () => subs.forEach((s) => s.fire());
  function query(path, filters = [], order = null, lim = 1000) {
    const q = {
      where: (f, op, v) => query(path, filters.concat([[f, op, v]]), order, lim),
      orderBy: (f, d) => query(path, filters, [f, d || "asc"], lim),
      limit: (n) => query(path, filters, order, n),
      docs() {
        let rows = Object.entries(coll(path)).map(([id, d]) => ({ id, exists: true, data: () => d, metadata: {} }));
        rows = rows.filter((r) => filters.every(([f, op, v]) => op === "==" ? r.data()[f] === v : true));
        if (order) rows.sort((a, b) => ((a.data()[order[0]] || 0) - (b.data()[order[0]] || 0)) * (order[1] === "desc" ? -1 : 1));
        return rows.slice(0, lim);
      },
      onSnapshot(next) { const s = { fire: () => { const d = q.docs(); setTimeout(() => next({ docs: d, size: d.length, empty: !d.length, metadata: { fromCache: false } }), 5); } }; subs.push(s); s.fire(); return () => {}; },
      get: async () => ({ docs: q.docs() }),
      doc: (id) => docRef(path, id || Math.random().toString(36).slice(2)),
      add: async (d) => { const r = docRef(path, Math.random().toString(36).slice(2)); await r.set(d); return r; },
    };
    return q;
  }
  function docRef(path, id) {
    return { id, path: path + "/" + id,
      set: async (d) => { coll(path)[id] = JSON.parse(JSON.stringify(d)); notify(); },
      update: async (d) => { if (!coll(path)[id]) throw { code: "invalid_argument" }; coll(path)[id] = Object.assign({}, coll(path)[id], JSON.parse(JSON.stringify(d))); notify(); },
      delete: async () => { delete coll(path)[id]; notify(); },
    };
  }
  const db = { collection: (p) => query(p), doc: (p) => { const i = p.lastIndexOf("/"); return docRef(p.slice(0, i), p.slice(i + 1)); } };
  const user = { id: async () => "owner-1", me: async () => ({ name: "Avery Owner" }), can: async () => true, isOwner: async () => true };
  window.__aiCalls = [];
  const sample = async () => ({ text: "x" });
  sample.limits = async () => ({ maxPromptBytes: 262144, images: { maxCount: 10, maxInputBytes: 2e7, mediaTypes: ["image/jpeg"] } });
  sample.json = async (prompt, opts) => {
    window.__aiCalls.push({ prompt: prompt.slice(0, 80), images: (opts.images || []).length });
    if (/Look at the photo of one animal/.test(prompt)) return { species: "cat", breed_guess: "domestic shorthair", colors: ["black", "white"], pattern: "tuxedo", size: "small", coat: "short", distinctive: ["white chest", "green eyes"], summary: "Black shorthair cat with white chest and green eyes." };
    const keys = [...prompt.matchAll(/candidate "([^"]+)"/g)].map((m) => m[1]);
    return { results: keys.map((k) => ({ key: k, score: k === "luna" ? 96 : 31, reason: k === "luna" ? "Same white bib shape, green eyes, black coat" : "Different colouring" })) };
  };
  window.__saved = [];
  const downloads = { save: async ({ filename, data }) => { window.__saved.push([filename, data.size]); } };
  const caps = { db, user, sample, downloads };
  window.claude = { use: async (n) => caps[n] || null };
})();
"""

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_init_script(MOCK)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "TUNNEL" not in m.text and errors.append(m.text))
    pg.goto(BASE + "/#feed"); pg.wait_for_timeout(1200)
    pg.fill("#p1", "Avery"); pg.fill("#p2", "Maple Heights"); pg.fill("#p3", "98103"); pg.click("#prf button.btn.primary"); pg.wait_for_timeout(600)
    pg.click("#seedBtn"); pg.wait_for_timeout(2500)
    assert pg.locator("article.post").count() >= 3, "seeded posts"
    pg.screenshot(path=f"{OUT}/feed.png")
    pg.goto(BASE + "/#found"); pg.wait_for_timeout(400)
    pg.set_input_files("#ff input[type=file]", "/tmp/found.jpg"); pg.wait_for_timeout(300)
    pg.select_option("#f1", "cat"); pg.fill("#f3", "4400 Linden Ave N")
    pg.click("#ffGo"); pg.wait_for_timeout(3000)
    pg.locator("#matchOut").scroll_into_view_if_needed(); pg.screenshot(path=f"{OUT}/match.png")
    txt = pg.inner_text("#matchOut")
    assert "1 owner alerted" in txt and "96%" in txt, txt[:300]
    print("AI calls:", pg.evaluate("window.__aiCalls"))
    # owner of Luna gets the notification (check store via collection)
    n = pg.evaluate("window.claude.use('db').then(db=>db.collection('notifications').get()).then(s=>s.docs.map(d=>[d.data().to,d.data().title]))")
    print("notifications:", n)
    assert any(t[0] == "demo-jon" and "Luna" in t[1] for t in n)
    pg.goto(BASE + "/#pet-luna"); pg.wait_for_timeout(500); pg.screenshot(path=f"{OUT}/pet-public.png")
    b.close()
print("ERRORS:", errors or "none")
