// Run: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("node:os");
const path = require("node:path");

process.env.DATA_FILE = path.join(os.tmpdir(), "tmp-test-" + Date.now() + ".json");
process.env.SEED_DEMO = process.env.SEED_DEMO || "0";
process.env.MAIL_LOG_FILE = path.join(os.tmpdir(), "tmp-mail-" + Date.now() + ".log");
process.env.ADMIN_EMAILS = "mod@example.com";
process.env.DATA_KEY = "test-data-key-0123456789abcdef";
process.env.BACKUP_DIR = path.join(os.tmpdir(), "tmp-backups-" + Date.now());
delete process.env.TAG_SECRET;
const { server, ready } = require("./server.js");

let base;
test.before(async () => { await ready; await new Promise((r) => server.listen(0, () => { base = "http://127.0.0.1:" + server.address().port; r(); })); });
test.after(() => server.close());

const call = async (method, p, body, token, extra) => {
  const r = await fetch(base + p, { method, redirect: "manual", headers: Object.assign({ "Content-Type": "application/json" }, token ? { Authorization: "Bearer " + token } : {}, extra || {}), body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ }
  return { status: r.status, body: j, text: t, headers: r.headers };
};
const users = {};
async function user(name) {
  if (users[name]) return users[name];
  const r = await call("POST", "/api/auth/signup", { email: name + "@example.com", password: "correct-horse", displayName: name, neighborhood: "San Carlos", zip: "94070" }, null, { "X-Forwarded-For": "10.0.0." + Object.keys(users).length });
  assert.equal(r.status, 201, r.text);
  return (users[name] = r.body);
}

test("serves the app shell and runtime config", async () => {
  assert.match((await call("GET", "/")).text, /TrackMyPet/);
  assert.match((await call("GET", "/config.js")).text, /TMP_CONFIG/);
});

test("sign up, log in, me, log out", async () => {
  const a = await user("alice");
  assert.ok(a.token && a.uid);
  assert.equal((await call("GET", "/api/auth/me", null, a.token)).body.uid, a.uid);
  assert.equal((await call("POST", "/api/auth/signup", { email: "alice@example.com", password: "whatever12", displayName: "A2" })).status, 409);
  assert.equal((await call("POST", "/api/auth/login", { email: "alice@example.com", password: "nope-nope" })).status, 401);
  const l = await call("POST", "/api/auth/login", { email: "ALICE@example.com", password: "correct-horse" });
  assert.equal(l.status, 200);
  assert.equal((await call("POST", "/api/auth/logout", null, l.body.token)).status, 204);
  assert.equal((await call("GET", "/api/auth/me", null, l.body.token)).status, 401);
  const prof = await call("GET", "/api/profiles/" + a.uid, null, a.token);
  assert.equal(prof.body.email, "alice@example.com");
  const other = await user("bob");
  assert.equal((await call("GET", "/api/profiles/" + a.uid, null, other.token)).body.email, undefined, "e-mail private to its owner");
});

test("guests can read but not write", async () => {
  assert.equal((await call("GET", "/api/posts")).status, 200);
  assert.equal((await call("POST", "/api/pets", { name: "X" })).status, 401);
  assert.equal((await call("POST", "/api/pets", { name: "X" }, null, { "X-User-Id": "spoof" })).status, 401, "old header no longer trusted");
});

test("pet CRUD with ownership", async () => {
  const a = await user("alice"), m = await user("mallory");
  const c = await call("POST", "/api/pets", { name: "Biscuit", species: "dog", ownerId: "spoofed" }, a.token);
  assert.equal(c.status, 201);
  const id = c.body.id;
  const pet = (await call("GET", "/api/pets")).body.find((p) => p.id === id);
  assert.equal(pet.ownerId, a.uid, "server sets owner from the session");
  assert.equal((await call("PATCH", "/api/pets/" + id, { name: "Hacked" }, m.token)).status, 403);
  assert.equal((await call("PATCH", "/api/pets/" + id, { status: "lost" }, a.token)).status, 200);
  assert.equal((await call("DELETE", "/api/pets/" + id, null, m.token)).status, 403);
});

test("neighbours can comment on posts but not edit them", async () => {
  const a = await user("alice"), b = await user("bob");
  const id = (await call("POST", "/api/posts", { type: "lost", text: "Help", zip: "94070", createdAt: Date.now() }, a.token)).body.id;
  assert.equal((await call("PATCH", "/api/posts/" + id, { comments: [{ text: "Saw her" }] }, b.token)).status, 200);
  assert.equal((await call("PATCH", "/api/posts/" + id, { text: "spam" }, b.token)).status, 403);
});

test("notifications: only the recipient reads them; guests may message an owner", async () => {
  const a = await user("alice"), b = await user("bob");
  await call("POST", "/api/notifications", { to: a.uid, title: "Sighting", kind: "sighting" }, b.token);
  assert.ok((await call("GET", "/api/notifications", null, a.token)).body.some((n) => n.title === "Sighting" && n.from === b.uid));
  assert.equal((await call("GET", "/api/notifications", null, b.token)).body.filter((n) => n.title === "Sighting").length, 0);
  assert.equal((await call("GET", "/api/notifications")).body.length, 0, "guests see none");
  const g = await call("POST", "/api/notifications", { to: a.uid, kind: "qr", title: "I have your dog", fromPhone: "555" });
  assert.equal(g.status, 201);
  assert.ok((await call("GET", "/api/notifications", null, a.token)).body.some((n) => n.from === "guest" && n.title === "I have your dog"));
  assert.equal((await call("POST", "/api/notifications", { to: a.uid, kind: "system", title: "x" })).status, 400, "guests limited to finder messages");
});

test("tag pings update location and fire a safe-zone alert once", async () => {
  const d = await user("dana"), e = await user("eve");
  const pet = await call("POST", "/api/pets", { name: "Rocky", species: "dog" }, d.token);
  await call("PUT", "/api/tags/TMP-TEST-0001", { petId: pet.body.id, safeZone: { lat: 47.62, lng: -122.35, radius: 100 }, history: [] }, d.token);
  const inside = await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.6201, lng: -122.3501, battery: 90 });
  assert.equal(inside.body.intervalSec, 120);
  await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.625, lng: -122.35, battery: 89 });
  await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.626, lng: -122.35, battery: 88 });
  assert.equal((await call("GET", "/api/notifications", null, d.token)).body.filter((x) => x.kind === "zone").length, 1);
  await call("PATCH", "/api/tags/TMP-TEST-0001", { lostMode: true }, d.token);
  assert.equal((await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.627, lng: -122.35 })).body.intervalSec, 10);
  assert.equal((await call("PUT", "/api/tags/TMP-TEST-0001", { petId: "x" }, e.token)).status, 403, "cannot steal a registered tag");
});

test("QR scan URL alerts the owner and redirects to the scan page", async () => {
  const d = await user("dana");
  const r = await call("GET", "/t/TMP-TEST-0001");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/#scan-TMP-TEST-0001");
  assert.ok((await call("GET", "/api/notifications", null, d.token)).body.some((x) => x.kind === "qr"));
});

test("CORS lets the iPhone app call the API", async () => {
  const r = await fetch(base + "/api/pets", { method: "OPTIONS", headers: { Origin: "capacitor://localhost", "Access-Control-Request-Method": "POST" } });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), "capacitor://localhost");
  assert.match(r.headers.get("access-control-allow-headers"), /Authorization/);
  assert.equal((await fetch(base + "/api/pets", { headers: { Origin: "https://evil.example" } })).headers.get("access-control-allow-origin"), null);
});

test("account deletion removes the user's data and login", async () => {
  const z = await user("zed"), amy = await user("amy");
  const pet = await call("POST", "/api/pets", { name: "Zoom", species: "dog" }, z.token);
  await call("POST", "/api/posts", { type: "general", text: "hi" }, z.token);
  await call("POST", "/api/notifications", { to: z.uid, title: "x", kind: "sighting" }, amy.token);
  assert.equal((await call("DELETE", "/api/account", null, z.token)).status, 204);
  assert.equal((await call("GET", "/api/pets/" + pet.body.id)).status, 404);
  assert.ok(!(await call("GET", "/api/posts")).body.some((p) => p.authorId === z.uid));
  assert.equal((await call("GET", "/api/profiles/" + z.uid)).status, 404);
  assert.equal((await call("POST", "/api/auth/login", { email: "zed@example.com", password: "correct-horse" })).status, 401);
});

test("health endpoint reports storage", async () => {
  const h = await call("GET", "/api/health");
  assert.equal(h.body.ok, true);
  assert.equal(h.body.storage, "file");
});

test("signed tag pings with a per-device key", async () => {
  const crypto = require("node:crypto");
  process.env.TAG_SECRET = "test-master-secret";
  try {
    const d = await user("dana"), e = await user("eve");
    const k = await call("GET", "/api/tags/TMP-TEST-0001/key", null, d.token);
    assert.equal(k.status, 200);
    assert.match(k.body.deviceKey, /^[0-9a-f]{64}$/);
    assert.equal((await call("GET", "/api/tags/TMP-TEST-0001/key", null, e.token)).status, 404, "only the owner sees the key");
    const body = JSON.stringify({ lat: 37.5, lng: -122.26, battery: 80 });
    const sig = crypto.createHmac("sha256", k.body.deviceKey).update("TMP-TEST-0001." + body).digest("hex");
    const good = await fetch(base + "/api/tags/TMP-TEST-0001/ping", { method: "POST", headers: { "Content-Type": "application/json", "X-Tag-Signature": sig }, body });
    assert.equal(good.status, 200);
    const bad = await fetch(base + "/api/tags/TMP-TEST-0001/ping", { method: "POST", headers: { "Content-Type": "application/json", "X-Tag-Signature": "0".repeat(64) }, body });
    assert.equal(bad.status, 401);
  } finally { delete process.env.TAG_SECRET; }
});

const fs = require("node:fs");
const lastMail = (to) => fs.readFileSync(process.env.MAIL_LOG_FILE, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((m) => m.to === to).pop();

test("e-mail confirmation and password reset", async () => {
  const f = await user("frank");
  assert.equal((await call("GET", "/api/auth/me", null, f.token)).body.verified, false);
  const vt = /#verify-(\S+)/.exec(lastMail("frank@example.com").text)[1];
  assert.equal((await call("POST", "/api/auth/verify", { token: vt })).status, 200);
  assert.equal((await call("POST", "/api/auth/verify", { token: vt })).status, 400, "links work once");
  assert.equal((await call("GET", "/api/auth/me", null, f.token)).body.verified, true);
  assert.equal((await call("POST", "/api/auth/forgot", { email: "nobody@example.com" })).status, 200, "same answer for unknown e-mails");
  await call("POST", "/api/auth/forgot", { email: "frank@example.com" });
  const rt = /#reset-(\S+)/.exec(lastMail("frank@example.com").text)[1];
  assert.equal((await call("POST", "/api/auth/reset", { token: rt, password: "short" })).status, 400);
  const r = await call("POST", "/api/auth/reset", { token: rt, password: "brand-new-pass" });
  assert.equal(r.status, 200);
  assert.equal((await call("GET", "/api/auth/me", null, f.token)).status, 401, "old sessions are signed out");
  assert.equal((await call("POST", "/api/auth/login", { email: "frank@example.com", password: "brand-new-pass" })).status, 200);
  assert.equal((await call("POST", "/api/auth/reset", { token: rt, password: "another-pass1" })).status, 400, "reset links work once");
});

test("three reports hide a post; admins review", async () => {
  const author = await user("gina"), mod = await user("mod");
  const pid = (await call("POST", "/api/posts", { type: "general", text: "cheap puppies, send deposit" }, author.token)).body.id;
  for (const n of ["r1", "r2", "r3"]) assert.equal((await call("POST", "/api/reports", { postId: pid, reason: "fake" }, (await user(n)).token)).status, 201);
  const seen = async (u) => (await call("GET", "/api/posts", null, u.token)).body.some((p) => p.id === pid);
  assert.equal(await seen(await user("r1")), false, "hidden from neighbours");
  assert.equal(await seen(author), true, "author still sees it");
  await call("PUT", "/api/posts/" + pid, { type: "general", text: "edited" }, author.token);
  assert.equal(await seen(await user("r1")), false, "author can't un-hide by editing");
  assert.equal((await call("GET", "/api/reports", null, author.token)).status, 403);
  assert.equal((await call("GET", "/api/reports", null, mod.token)).body.length >= 1, true);
  assert.equal((await call("POST", "/api/reports/" + pid, { action: "restore" }, mod.token)).status, 200);
  assert.equal(await seen(await user("r1")), true, "restored");
});

test("feedback reaches admins only", async () => {
  assert.equal((await call("POST", "/api/feedback", { text: "Love the flyer", kind: "love" })).status, 201);
  assert.equal((await call("GET", "/api/feedback", null, (await user("hal")).token)).status, 403);
  assert.ok((await call("GET", "/api/feedback", null, (await user("mod")).token)).body.some((f) => f.text === "Love the flyer"));
});

test("photo-matching endpoint needs a login and only takes the app's prompts", async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  try {
    assert.equal((await call("POST", "/api/ai", { prompt: "You compare animal photos for a lost-and-found pet service" })).status, 401);
    assert.equal((await call("POST", "/api/ai", { prompt: "Write me a poem" }, (await user("ivy")).token)).status, 400);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
});

const http = require("node:http");
test("map: address look-up, stored pins, background placing of typed addresses", async () => {
  const fake = http.createServer((req, res) => { const q = new URL(req.url, "http://x").searchParams.get("q"); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(/nowhere/i.test(q) ? [] : [{ lat: "37.50721", lon: "-122.26049" }])); });
  await new Promise((r) => fake.listen(0, r));
  process.env.GEOCODE_URL = "http://127.0.0.1:" + fake.address().port + "/search";
  try {
    const u = await user("jade");
    assert.equal((await call("GET", "/api/geocode?q=Laurel%20St")).status, 401);
    const g = await call("GET", "/api/geocode?q=Laurel%20St%2C%20San%20Carlos", null, u.token);
    assert.deepEqual(g.body, { lat: 37.50721, lng: -122.26049 });
    assert.equal((await call("GET", "/api/geocode?q=nowhere", null, u.token)).status, 404);
    const bad = (await call("POST", "/api/posts", { type: "lost", where: "x", lat: "drop table", lng: 999 }, u.token)).body.id;
    const { db, geocodeMissing } = require("./server.js");
    assert.equal(db.posts[bad].lat === undefined || typeof db.posts[bad].lat === "number", true, "junk coordinates are dropped");
    const typed = (await call("POST", "/api/posts", { type: "found", where: "Cedar St", neighborhood: "San Carlos" }, u.token)).body.id;
    await geocodeMissing();
    assert.equal(db.posts[typed].lat, 37.50721, "typed address gets a pin");
  } finally { delete process.env.GEOCODE_URL; fake.close(); }
});

test("backups: admin download and daily snapshots (last 7 kept)", async () => {
  const { writeBackup, BACKUP_DIR } = require("./server.js");
  assert.equal((await call("GET", "/api/admin/backup", null, (await user("kim")).token)).status, 403);
  const dl = await call("GET", "/api/admin/backup", null, (await user("mod")).token);
  assert.equal(dl.status, 200);
  assert.ok(dl.body.accounts && dl.body.posts && !dl.body.sessions, "logins kept, sessions left out");
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  for (let d = 1; d <= 9; d++) fs.writeFileSync(path.join(BACKUP_DIR, `trackmypet-2026-01-0${d}.json`), "{}");
  writeBackup();
  const files = fs.readdirSync(BACKUP_DIR);
  assert.equal(files.length, 7);
  assert.ok(files.includes("trackmypet-" + new Date().toISOString().slice(0, 10) + ".json"));
});

test("share links: preview card with the pet's photo, then on to the post", async () => {
  const a = await user("sharer");
  const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
  const r = await call("POST", "/api/posts", { type: "lost", petName: "Biscuit <b>", species: "dog", where: "Burton Park", text: "Brown beagle, red collar", reward: "$200", photo: png, status: "open" }, a.token);
  assert.equal(r.status, 201, r.text);
  const id = r.body.id;
  const page = await call("GET", "/p/" + id);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(page.text, /og:title" content="LOST DOG: Biscuit &lt;b&gt; — Burton Park"/);
  assert.match(page.text, new RegExp(`og:image" content="[^"]*/p/${id}/photo"`));
  assert.match(page.text, new RegExp(`#post-${id}`));
  const img = await fetch(base + "/p/" + id + "/photo");
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await img.arrayBuffer())[1], 0x50);
  assert.equal((await call("GET", "/p/nope")).status, 302, "unknown post goes home");
});

test("Premium is 'coming soon' by default, with an admin-only waitlist", async () => {
  assert.match((await call("GET", "/config.js")).text, /"premiumLive":false/);
  const w = await user("wendy");
  assert.equal((await call("PATCH", "/api/profiles/" + w.uid, { premiumWaitlist: Date.now() }, w.token)).status, 200);
  const mine = (await call("GET", "/api/profiles", null, w.token)).body.find((p) => p.id === w.uid);
  assert.ok(mine.premiumWaitlist, "own profile shows the waitlist flag");
  assert.equal((await call("GET", "/api/admin/waitlist", null, w.token)).status, 403);
  assert.ok((await call("GET", "/api/admin/waitlist", null, (await user("mod")).token)).body.some((x) => x.email === "wendy@example.com"));
});

test("contact details: private by default on posts, owner's choice on pets", async () => {
  const o = await user("olga"), n = await user("nina");
  const priv = (await call("POST", "/api/posts", { type: "lost", petName: "Pip", contact: { phone: "650-555-0101", email: "olga@example.com", public: false } }, o.token)).body.id;
  const pub = (await call("POST", "/api/posts", { type: "lost", petName: "Pop", contact: { phone: "650-555-0102", public: true } }, o.token)).body.id;
  const seen = (await call("GET", "/api/posts", null, n.token)).body;
  const a = seen.find((p) => p.id === priv), b = seen.find((p) => p.id === pub);
  assert.equal(a.contact.phone, undefined, "number hidden from neighbours");
  assert.equal(a.contact.hasPhone, true);
  assert.equal(b.contact.phone, "650-555-0102", "shown when the owner chose to");
  assert.equal((await call("GET", "/api/posts/" + priv, null, n.token)).body.contact.phone, undefined);
  assert.equal((await call("GET", "/api/posts/" + priv, null, o.token)).body.contact.phone, "650-555-0101", "author still sees it");
  const pet = (await call("POST", "/api/pets", { name: "Pip", contact: { phone: "650-555-0101", email: "olga@example.com", showPhone: false, showEmail: true } }, o.token)).body.id;
  const pp = (await call("GET", "/api/pets/" + pet, null, n.token)).body.contact;
  assert.equal(pp.phone, "");
  assert.equal(pp.email, "olga@example.com", "a signed-in member sees what the owner chose to show");
  const anon = (await call("GET", "/api/pets/" + pet)).body.contact;
  assert.equal(anon.email, "", "people who aren't signed in never see it");
});

test("blocking drops messages; scam-like messages are flagged", async () => {
  const o = await user("olga"), m = await user("mallory"), n = await user("nina");
  await call("PATCH", "/api/profiles/" + o.uid, { blocked: [m.uid] }, o.token);
  assert.equal((await call("POST", "/api/notifications", { to: o.uid, kind: "message", title: "hi", body: "hello" }, m.token)).body.id, "blocked");
  await call("POST", "/api/notifications", { to: o.uid, kind: "message", title: "Found your dog", body: "Send a $100 deposit by Zelle first" }, n.token);
  const notes = (await call("GET", "/api/notifications", null, o.token)).body;
  assert.equal(notes.some((x) => x.from === m.uid), false);
  assert.equal(notes.find((x) => /Zelle/.test(x.body)).scamRisk, true);
  assert.deepEqual((await call("GET", "/api/profiles", null, o.token)).body.find((p) => p.id === o.uid).blocked, [m.uid]);
});

test("browser push: subscribe, deliver, forget dead subscriptions", async () => {
  const wp = require("web-push");
  const sent = [];
  const orig = wp.sendNotification;
  wp.sendNotification = async (sub, payload) => { sent.push({ sub, payload: JSON.parse(payload) }); if (/dead/.test(sub.endpoint)) { const e = new Error("gone"); e.statusCode = 410; throw e; } return {}; };
  try {
    assert.match((await call("GET", "/config.js")).text, /"vapidKey":"[A-Za-z0-9_-]{40,}"/);
    const p = await user("pia"), q = await user("quinn");
    const keys = { p256dh: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", auth: "tBHItJI5svbpez7KI4CCXg" };
    assert.equal((await call("POST", "/api/push", { subscription: { endpoint: "http://insecure", keys } }, p.token)).status, 400);
    assert.equal((await call("POST", "/api/push", { subscription: { endpoint: "https://push.example/live", keys } }, p.token)).status, 201);
    assert.equal((await call("POST", "/api/push", { subscription: { endpoint: "https://push.example/dead", keys } }, p.token)).status, 201);
    await call("POST", "/api/notifications", { to: p.uid, kind: "message", title: "Saw your cat", body: "Near the library" }, q.token);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(sent.filter((x) => x.payload.title === "Saw your cat").length, 2);
    const { db } = require("./server.js");
    assert.equal(Object.values(db.pushsubs).some((x) => /dead/.test(x.sub.endpoint)), false, "dead subscription removed");
  } finally { wp.sendNotification = orig; }
});

test("posting needs a confirmed e-mail once MAIL_FROM is set", async () => {
  process.env.MAIL_FROM = "alerts@example.com";
  try {
    const r = await user("rita");
    const res = await call("POST", "/api/posts", { type: "general", text: "hi" }, r.token);
    assert.equal(res.status, 403);
    assert.equal(res.body.code, "verify");
    const vt = /#verify-(\S+)/.exec(lastMail("rita@example.com").text)[1];
    await call("POST", "/api/auth/verify", { token: vt });
    assert.equal((await call("POST", "/api/posts", { type: "general", text: "hi" }, r.token)).status, 201);
  } finally { delete process.env.MAIL_FROM; }
});

test("photo-matching failures e-mail the admins", async () => {
  process.env.ANTHROPIC_API_KEY = "test-key";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => (String(u).includes("api.anthropic.com") ? new Response(JSON.stringify({ error: { message: "Your credit balance is too low" } }), { status: 400 }) : realFetch(u, o));
  try {
    const r = await call("POST", "/api/ai", { prompt: "You compare animal photos for a lost-and-found pet service. Image 1 is a dog.", images: [] }, (await user("sam")).token);
    assert.equal(r.status, 502);
    assert.match(lastMail("mod@example.com").subject, /photo matching is failing/);
    assert.match(lastMail("mod@example.com").text, /credit balance is too low/);
  } finally { globalThis.fetch = realFetch; delete process.env.ANTHROPIC_API_KEY; }
});

test("pre-printed tag batches: make IDs, first scan links, location stays private", async () => {
  const mod = await user("mod"), u = await user("uma"), v = await user("vic");
  assert.equal((await call("POST", "/api/admin/tag-batch", { count: 3, label: "Market" }, u.token)).status, 403);
  const made = await call("POST", "/api/admin/tag-batch", { count: 3, label: "Market" }, mod.token);
  assert.equal(made.status, 201);
  const rows = made.text.trim().split("\n").slice(1).map((l) => l.split(","));
  assert.equal(rows.length, 3);
  const [tid, qr] = rows[0];
  assert.match(tid, /^TMP-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.match(qr, new RegExp("/t/" + tid + "$"));
  assert.deepEqual((await call("GET", "/api/tags/" + tid + "/status")).body, { id: tid, valid: true, claimed: false, mine: false, fromBatch: true, retired: false });
  const pet = (await call("POST", "/api/pets", { name: "Taco", species: "dog" }, u.token)).body.id;
  assert.equal((await call("PUT", "/api/tags/" + tid, { petId: pet, kind: "id", lastPing: { lat: 37.5, lng: -122.26, at: 1 }, history: [{ lat: 37.5, lng: -122.26 }] }, u.token)).status, 200);
  assert.equal((await call("PUT", "/api/tags/" + tid, { petId: "x" }, v.token)).status, 403, "can't take someone else's tag");
  assert.equal((await call("GET", "/api/tags/" + tid + "/status")).body.claimed, true);
  const pub = (await call("GET", "/api/tags", null, v.token)).body.find((t) => t.id === tid);
  assert.equal(pub.lastPing, undefined, "strangers never see a tag's location");
  assert.equal(pub.history, undefined);
  assert.equal(pub.petId, pet);
  assert.ok((await call("GET", "/api/tags", null, u.token)).body.find((t) => t.id === tid).lastPing, "owner does");
  const batches = (await call("GET", "/api/admin/tag-batches", null, mod.token)).body;
  assert.equal(batches[0].claimed, 1);
  const r = await call("GET", "/t/" + tid);
  assert.equal(r.status, 302);
});

test("walkers on a walk get alerts for lost pets within about a mile", async () => {
  const owner = await user("wowner"), walker = await user("wally"), far = await user("farley"), idle = await user("idlewalker");
  const until = Date.now() + 3600e3;
  await call("PATCH", "/api/profiles/" + walker.uid, { proRole: "walker", onWalk: { lat: 37.5072, lng: -122.2605, until } }, walker.token);
  await call("PATCH", "/api/profiles/" + far.uid, { proRole: "trainer", onWalk: { lat: 37.40, lng: -122.10, until } }, far.token);
  await call("PATCH", "/api/profiles/" + idle.uid, { proRole: "sitter" }, idle.token);
  assert.equal((await call("PATCH", "/api/profiles/" + walker.uid, { proRole: "astronaut" }, walker.token)).status, 200);
  const mine = (await call("GET", "/api/profiles", null, walker.token)).body.find((p) => p.id === walker.uid);
  assert.equal(mine.proRole, "walker", "unknown roles are ignored");
  assert.ok(mine.onWalk && mine.onWalk.until <= Date.now() + 4 * 3600e3);
  const other = (await call("GET", "/api/profiles", null, owner.token)).body.find((p) => p.id === walker.uid);
  assert.equal(other.onWalk, undefined, "walk location is private");
  const id = (await call("POST", "/api/posts", { type: "lost", petName: "Scout", species: "dog", where: "Burton Park", lat: 37.5101, lng: -122.2652, zip: "99999" }, owner.token)).body.id;
  const notes = async (u) => (await call("GET", "/api/notifications", null, u.token)).body.filter((n) => n.kind === "walk");
  const w = await notes(walker);
  assert.equal(w.length, 1);
  assert.equal(w[0].postId, id);
  assert.match(w[0].title, /Lost dog 0\.\d mi from your walk: Scout/);
  assert.equal((await notes(far)).length, 0, "too far away");
  assert.equal((await notes(idle)).length, 0, "not on a walk");
  await call("PATCH", "/api/profiles/" + walker.uid, { onWalk: null }, walker.token);
  assert.equal((await call("GET", "/api/profiles", null, walker.token)).body.find((p) => p.id === walker.uid).onWalk, null);
});

test("one-time invite links: one free tag for the first sign-up, then a normal sign-up", async () => {
  const mod = await user("mod"), plain = await user("plainjane");
  assert.equal((await call("POST", "/api/admin/invite", { note: "x" }, plain.token)).status, 403);
  const r = await call("POST", "/api/admin/invite", { note: "Nextdoor: lost beagle, San Carlos" }, mod.token);
  assert.equal(r.status, 201);
  assert.match(r.body.url, /\/i\/[A-Z0-9]{10}$/);
  const code = r.body.code;
  assert.equal((await call("GET", "/api/invites/" + code)).body.status, "open");
  const page = await call("GET", "/i/" + code);
  assert.match(page.text, /og:title" content="Lost your pet\?/);
  assert.match(page.text, new RegExp(`#join-${code}`));
  const a = await call("POST", "/api/auth/signup", { email: "newowner@example.com", password: "correct-horse", displayName: "Nina", neighborhood: "San Carlos", zip: "94070", invite: code.toLowerCase() }, null, { "X-Forwarded-For": "10.9.0.1" });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.invite.status, "redeemed");
  const tagId = a.body.invite.tagId;
  assert.match(tagId, /^TMP-/);
  const me = (await call("GET", "/api/profiles", null, a.body.token)).body.find((p) => p.id === a.body.uid);
  assert.equal(me.freeTag.tagId, tagId);
  assert.equal((await call("GET", "/api/invites/" + code)).body.status, "used");
  const b = await call("POST", "/api/auth/signup", { email: "second@example.com", password: "correct-horse", displayName: "Sam", neighborhood: "San Carlos", invite: code }, null, { "X-Forwarded-For": "10.9.0.2" });
  assert.equal(b.status, 201, "a used link still lets people sign up");
  assert.equal(b.body.invite.status, "used");
  await call("PATCH", "/api/profiles/" + b.body.uid, { freeTag: { tagId: "TMP-FAKE-FAKE" } }, b.body.token);
  assert.equal((await call("GET", "/api/profiles", null, b.body.token)).body.find((p) => p.id === b.body.uid).freeTag, undefined, "can't grant yourself a tag");
  const list = (await call("GET", "/api/admin/invites", null, mod.token)).body;
  const row = list.find((x) => x.code === code);
  assert.equal(row.status, "used"); assert.equal(row.email, "newowner@example.com"); assert.equal(row.tagId, tagId);
  assert.equal((await call("PUT", "/api/tags/" + tagId, { petId: "p1", kind: "id" }, a.body.token)).status, 200, "the reserved tag can be activated");
  assert.equal((await call("GET", "/api/admin/invites", null, mod.token)).body.find((x) => x.code === code).tagActivated, true);
});

test("deleting a batch cancels only its unused tags", async () => {
  const mod = await user("mod"), w = await user("wes");
  const rows = (await call("POST", "/api/admin/tag-batch", { count: 4, label: "Delete me" }, mod.token)).text.trim().split("\n").slice(1).map((l) => l.split(",")[0]);
  const batch = (await call("GET", "/api/admin/tag-batches", null, mod.token)).body.find((b) => b.label === "Delete me").batch;
  const pet = (await call("POST", "/api/pets", { name: "Roo" }, w.token)).body.id;
  await call("PUT", "/api/tags/" + rows[0], { petId: pet, kind: "id" }, w.token);
  assert.equal((await call("DELETE", "/api/admin/tag-batch?batch=" + batch, null, w.token)).status, 403);
  assert.deepEqual((await call("DELETE", "/api/admin/tag-batch?batch=" + batch, null, mod.token)).body, { removed: 3, kept: 1 });
  assert.equal((await call("GET", "/api/tags/" + rows[0] + "/status")).body.claimed, true, "used tag untouched");
  assert.equal((await call("GET", "/api/tags/" + rows[1] + "/status")).body.retired, true);
  assert.equal((await call("PUT", "/api/tags/" + rows[1], { petId: pet, kind: "id" }, w.token)).status, 410, "cancelled tag can't be linked");
  const b = (await call("GET", "/api/admin/tag-batches", null, mod.token)).body.find((x) => x.batch === batch);
  assert.deepEqual([b.count, b.claimed], [1, 1]);
});

test("photos go out as cacheable links, come back as stored photos; unchanged lists answer 304", async () => {
  const a = await user("photog");
  const jpeg = "data:image/jpeg;base64," + Buffer.alloc(3000, 7).toString("base64");
  const { body: { id } } = await call("POST", "/api/pets", { name: "Pixel", species: "dog", photos: [jpeg] }, a.token);
  const one = await call("GET", "/api/pets/" + id, null, a.token);
  const link = one.body.photos[0];
  assert.match(link, /^\/api\/photo\/[A-Za-z0-9_-]+$/);
  const ph = await fetch(base + link);
  assert.equal(ph.status, 200);
  assert.equal(ph.headers.get("content-type"), "image/jpeg");
  assert.match(ph.headers.get("cache-control"), /immutable/);
  assert.equal(Buffer.from(await ph.arrayBuffer()).length, 3000);
  // the owner saves the pet back with the link: the real photo stays stored
  await call("PATCH", "/api/pets/" + id, { name: "Pixel II", photos: [link] }, a.token);
  assert.equal(require("./server.js").db.pets[id].photos[0], jpeg);
  // lists: ETag + 304 when nothing changed, a fresh body after a change
  const l1 = await call("GET", "/api/pets", null, a.token);
  assert.ok(!l1.text.includes("base64"), "no photo data in the feed");
  const tag = l1.headers.get("etag");
  assert.ok(tag);
  assert.equal((await call("GET", "/api/pets", null, a.token, { "If-None-Match": tag })).status, 304);
  await call("PATCH", "/api/pets/" + id, { color: "brown" }, a.token);
  assert.equal((await call("GET", "/api/pets", null, a.token, { "If-None-Match": tag })).status, 200);
  // gzip for bigger text answers
  const raw = await new Promise((res) => require("node:http").get(base + "/js/app.js", { headers: { "Accept-Encoding": "gzip" } }, (r) => { r.resume(); res(r.headers); }));
  assert.equal(raw["content-encoding"], "gzip");
});

test("admin test e-mail reports the sender, and MAIL_FROM works with or without a display name", async () => {
  const fs = require("node:fs");
  const mod = await user("mod");
  const before = process.env.MAIL_FROM;
  process.env.RESEND_API_KEY = "re_test";
  const realFetch = global.fetch; let sentFrom = "";
  global.fetch = async (u, o) => { if (String(u).includes("api.resend.com")) { sentFrom = JSON.parse(o.body).from; return new Response("{}", { status: 200 }); } return realFetch(u, o); };
  try {
    process.env.MAIL_FROM = "TrackMyPet <alerts@trackapet.app>";
    let r = await call("POST", "/api/admin/mail-test", null, mod.token);
    assert.equal(r.body.ok, true); assert.equal(sentFrom, "TrackMyPet <alerts@trackapet.app>");
    process.env.MAIL_FROM = "alerts@trackapet.app";
    r = await call("POST", "/api/admin/mail-test", null, mod.token);
    assert.equal(sentFrom, "TrackMyPet <alerts@trackapet.app>");
    global.fetch = async (u, o) => String(u).includes("api.resend.com") ? new Response('{"message":"The trackapet.app domain is not verified."}', { status: 403 }) : realFetch(u, o);
    r = await call("POST", "/api/admin/mail-test", null, mod.token);
    assert.equal(r.body.ok, false); assert.match(r.body.error, /not verified/);
    assert.equal((await call("POST", "/api/admin/mail-test", null, (await user("notadmin")).token)).status, 403);
  } finally { global.fetch = realFetch; delete process.env.RESEND_API_KEY; if (before === undefined) delete process.env.MAIL_FROM; else process.env.MAIL_FROM = before; }
});

test("sign in with Google/Apple: verified tokens create or link accounts; bad tokens are refused", async () => {
  const crypto = require("node:crypto");
  const srv = require("./server.js");
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = Object.assign(publicKey.export({ format: "jwk" }), { kid: "k1", alg: "RS256", use: "sig" });
  srv.jwksCache.set("https://www.googleapis.com/oauth2/v3/certs", { at: Date.now(), keys: [jwk] });
  srv.jwksCache.set("https://appleid.apple.com/auth/keys", { at: Date.now(), keys: [jwk] });
  process.env.GOOGLE_CLIENT_ID = "gid.apps.googleusercontent.com"; process.env.APPLE_CLIENT_ID = "app.trackapet.web";
  const sign = (claims, key = privateKey) => {
    const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })).toString("base64url");
    const p = Buffer.from(JSON.stringify(Object.assign({ iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600 }, claims))).toString("base64url");
    return `${h}.${p}.${crypto.sign("RSA-SHA256", Buffer.from(h + "." + p), key).toString("base64url")}`;
  };
  let ipn = 0;
  const oc = (body) => call("POST", "/api/auth/oauth", body, null, { "X-Forwarded-For": "10.77.0." + (++ipn) });
  const oc2 = (p, body) => call("POST", p, body, null, { "X-Forwarded-For": "10.77.0." + (++ipn) });
  const g = { iss: "https://accounts.google.com", aud: "gid.apps.googleusercontent.com", sub: "g-123", email: "Gwen@Example.com", email_verified: true, name: "Gwen G" };
  try {
    // new account
    let r = await oc({ provider: "google", idToken: sign(g) });
    assert.equal(r.status, 201); assert.equal(r.body.isNew, true); assert.equal(r.body.needsProfile, true);
    const uid = r.body.uid, db = srv.db;
    assert.equal(db.accounts["gwen@example.com"].verified, true);
    assert.equal(db.profiles[uid].displayName, "Gwen G");
    // same person again -> same account
    r = await oc({ provider: "google", idToken: sign(g) });
    assert.equal(r.status, 200); assert.equal(r.body.uid, uid); assert.equal(r.body.isNew, false);
    // wrong audience, wrong issuer, expired, forged signature, unverified e-mail
    assert.equal((await oc({ provider: "google", idToken: sign(Object.assign({}, g, { aud: "someone-else" })) })).status, 401);
    assert.equal((await oc({ provider: "google", idToken: sign(Object.assign({}, g, { iss: "https://evil.example" })) })).status, 401);
    assert.equal((await oc({ provider: "google", idToken: sign(Object.assign({}, g, { exp: 1000 })) })).status, 401);
    const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    assert.equal((await oc({ provider: "google", idToken: sign(g, other) })).status, 401);
    assert.equal((await oc({ provider: "google", idToken: sign(Object.assign({}, g, { sub: "g-9", email: "x9@example.com", email_verified: false })) })).status, 400);
    // Apple links to an existing password account with the same e-mail; an unconfirmed one loses its password
    const pw = await oc2("/api/auth/signup", { email: "pat@example.com", password: "password123", displayName: "Pat", neighborhood: "San Carlos", zip: "94070" });
    r = await oc({ provider: "apple", idToken: sign({ iss: "https://appleid.apple.com", aud: "app.trackapet.web", sub: "a-1", email: "pat@example.com", email_verified: "true" }) });
    assert.equal(r.status, 200); assert.equal(r.body.uid, pw.body.uid); assert.equal(r.body.needsProfile, false);
    assert.equal((await oc2("/api/auth/login", { email: "pat@example.com", password: "password123" })).status, 401);
    // not configured -> clear message
    delete process.env.APPLE_CLIENT_ID;
    r = await oc({ provider: "apple", idToken: sign({ iss: "https://appleid.apple.com", aud: "x", sub: "a-2", email: "q@example.com", email_verified: true }) });
    assert.equal(r.status, 400); assert.match(r.body.error, /isn't set up/);
  } finally { delete process.env.GOOGLE_CLIENT_ID; delete process.env.APPLE_CLIENT_ID; }
});

test("contact details are encrypted at rest; owner phone/e-mail hidden unless shown on purpose", async () => {
  const fs = require("node:fs");
  const srv = require("./server.js");
  const u = await user("cipher");
  await call("PATCH", "/api/profiles/" + u.uid, { phone: "650-555-0142" }, u.token);
  const { body: { id: petId } } = await call("POST", "/api/pets", { name: "Mochi", species: "cat", contact: { name: "C", phone: "650-555-0142", email: "cipher@example.com" } }, u.token);
  await srv.flushNow();
  const onDisk = fs.readFileSync(process.env.DATA_FILE, "utf8");
  assert.ok(!onDisk.includes("cipher@example.com"), "e-mail not stored in plain text");
  assert.ok(!onDisk.includes("650-555-0142"), "phone not stored in plain text");
  assert.ok(onDisk.includes("enc1:"));
  assert.equal((await call("GET", "/api/health")).body.encrypted, true);
  // the owner still sees their own details; a stranger sees nothing until the owner opts in
  assert.equal((await call("GET", "/api/pets/" + petId, null, u.token)).body.contact.phone, "650-555-0142");
  const other = await user("stranger");
  assert.equal((await call("GET", "/api/pets/" + petId, null, other.token)).body.contact.phone, "");
  await call("PATCH", "/api/pets/" + petId, { contact: { showPhone: true } }, u.token);
  assert.equal((await call("GET", "/api/pets/" + petId, null, other.token)).body.contact.phone, "650-555-0142");
  // login still works with the e-mail (account rows are keyed by a hash on disk)
  assert.equal((await call("POST", "/api/auth/login", { email: "cipher@example.com", password: "correct-horse" }, null, { "X-Forwarded-For": "10.88.0.1" })).status, 200);
  // the support address isn't published
  const cfg = await (await fetch(base + "/config.js")).text();
  assert.ok(!/supportEmail/.test(cfg));
});

test("signed out, you can report a found pet; owners' replies are relayed without revealing the finder", async () => {
  const fs = require("node:fs");
  const srv = require("./server.js");
  const ip = { "X-Forwarded-For": "10.66.0.1" };
  // needs a way to reach the finder, and a photo or description
  assert.equal((await call("POST", "/api/guest-found", { species: "dog", where: "Laurel St" }, null, ip)).status, 400);
  assert.equal((await call("POST", "/api/guest-found", { species: "dog", where: "Laurel St", description: "brown lab" }, null, ip)).status, 400);
  const r = await call("POST", "/api/guest-found", { species: "dog", where: "Laurel St", description: "brown lab, red collar", email: "finder9@example.com", neighborhood: "San Carlos" }, null, ip);
  assert.equal(r.status, 201);
  const post = (await call("GET", "/api/posts")).body.find((p) => p.id === r.body.id);
  assert.equal(post.type, "found"); assert.equal(post.guest, true);
  assert.ok(!JSON.stringify(post).includes("finder9@example.com"), "finder's e-mail is not public");
  // other things still need an account
  assert.equal((await call("POST", "/api/posts", { type: "lost", text: "x" }, null, ip)).status, 401);
  // an owner's "this is my pet" reaches the finder by e-mail
  const owner = await user("relayowner");
  await call("POST", "/api/notifications", { to: post.authorId, kind: "claim", title: "I think that's my dog", body: "Call me", fromName: "Owner", fromPhone: "650-555-0100" }, owner.token);
  await new Promise((res) => setTimeout(res, 50));
  const mail = fs.readFileSync(process.env.MAIL_LOG_FILE, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(mail.some((m) => m.to === "finder9@example.com" && /my dog/.test(m.subject) && /650-555-0100/.test(m.text)));
  // rate limit for signed-out reports
  for (let i = 0; i < 3; i++) await call("POST", "/api/guest-found", { species: "cat", where: "Elm", description: "grey", phone: "6505550111" }, null, { "X-Forwarded-For": "10.66.0.9" });
  assert.equal((await call("POST", "/api/guest-found", { species: "cat", where: "Elm", description: "grey", phone: "6505550111" }, null, { "X-Forwarded-For": "10.66.0.9" })).status, 429);
});

test("admin can delete every unused QR code at once; linked ones keep working", async () => {
  const mod = await user("mod");
  const b1 = await call("POST", "/api/admin/tag-batch", { count: 3, label: "A" }, mod.token);
  const b2 = await call("POST", "/api/admin/tag-batch", { count: 2, label: "B" }, mod.token);
  assert.equal(b1.status, 201); assert.equal(b2.status, 201);
  const r = await call("DELETE", "/api/admin/tag-batch?batch=*", null, mod.token);
  assert.equal(r.status, 200); assert.ok(r.body.removed >= 5);
  const left = (await call("GET", "/api/admin/tag-batches", null, mod.token)).body;
  assert.ok(!left.some((b) => b.label === "A" || b.label === "B"));
});

test("one account can link several pre-made tags to different pets; admin stats add up", async () => {
  const mod = await user("mod");
  const batch = await call("POST", "/api/admin/tag-batch", { count: 2, label: "two-pets" }, mod.token);
  const [t1, t2] = batch.text.trim().split("\n").slice(1).map((l) => l.split(",")[0]);
  const u = await user("twopets");
  const { body: { id: p1 } } = await call("POST", "/api/pets", { name: "Pip", species: "dog" }, u.token);
  const { body: { id: p2 } } = await call("POST", "/api/pets", { name: "Pod", species: "cat" }, u.token);
  for (const [t, p] of [[t1, p1], [t2, p2]]) {
    assert.equal((await call("PUT", "/api/tags/" + t, { petId: p, kind: "id", scans: [] }, u.token)).status < 300, true);
    await call("PATCH", "/api/pets/" + p, { tagId: t }, u.token);
  }
  const st = (await call("GET", `/api/tags/${t1}/status`, null, u.token)).body;
  assert.equal(st.claimed, true); assert.equal(st.mine, true);
  assert.equal((await call("GET", `/api/tags/${t1}/status`, null, mod.token)).body.mine, false);
  const pets = (await call("GET", "/api/pets", null, u.token)).body.filter((p) => p.ownerId === u.uid);
  assert.deepEqual(pets.map((p) => p.tagId).sort(), [t1, t2].sort());
  // someone else can't take them
  const other = await user("tagthief");
  assert.equal((await call("PUT", "/api/tags/" + t1, { petId: "x" }, other.token)).status, 403);
  // stats
  assert.equal((await call("GET", "/api/admin/stats", null, u.token)).status, 403);
  const s = (await call("GET", "/api/admin/stats", null, mod.token)).body;
  assert.ok(s.users.total >= 3); assert.ok(s.pets.total >= 2); assert.ok(s.tags.printedClaimed >= 2);
  const row = s.accounts.find((a) => a.email === "twopets@example.com");
  assert.deepEqual(row.pets.map((p) => p.name).sort(), ["Pip", "Pod"]);
  assert.equal(s.signupsByDay.length, 30);
  assert.ok(["lost", "found", "sightings", "reunited"].every((k) => typeof s.reports[k] === "number"));
});
