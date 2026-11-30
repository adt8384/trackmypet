#!/usr/bin/env node
/*
 * TrackMyPet server — zero-dependency Node 20+ (node:http).
 *
 *   node server/server.js            → http://localhost:8080
 *
 * Serves the PWA from ../public and a small JSON REST API:
 *   GET/POST          /api/:collection            (pets, posts, notifications, profiles, tags)
 *   PUT/PATCH/DELETE  /api/:collection/:id
 *   GET  /api/ai/status        POST /api/ai          (Claude vision for photo matching)
 *   POST /api/tags/:id/ping                          (called by the collar tag firmware)
 *   GET  /t/:tagId                                   (QR code target → alerts owner, opens scan page)
 *   POST /api/stripe/webhook                         (turns Premium on after Stripe Checkout)
 *
 * Environment (all optional — features switch on when set):
 *   PORT, DATA_FILE, PUBLIC_URL
 *   ANTHROPIC_API_KEY, ANTHROPIC_MODEL (default claude-sonnet-5-5)
 *   SENDGRID_API_KEY, MAIL_FROM
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
 *   TAG_SECRET          (HMAC key the tags sign their pings with)
 *   STRIPE_PAYMENT_LINK, STRIPE_WEBHOOK_SECRET
 *   APNS_KEY (contents of the .p8, or base64 of it), APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID (default app.trackmypet),
 *   APNS_SANDBOX=1 for Xcode debug builds (TestFlight/App Store builds use production)
 *   SUPPORT_EMAIL       shown on the privacy & support pages
 *   CORS_ORIGINS        extra allowed origins (comma-separated); the iOS/Android app origins are always allowed
 *
 * Identity: this reference server trusts the X-User-Id header the PWA sends
 * (an id kept in the browser). Put a real auth provider in front of it
 * (Auth0, Clerk, Supabase Auth, Firebase Auth…) before a public launch —
 * see docs/DEPLOY.md.
 */
"use strict";
const http = require("node:http");
const http2 = require("node:http2");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = +process.env.PORT || 8080;
const ROOT = path.join(__dirname, "..", "public");
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "..", "data", "db.json");
const COLLECTIONS = ["pets", "posts", "notifications", "profiles", "tags"];
const MAX_BODY = 4 * 1024 * 1024;
const env = process.env;

/* ----------------------------------------------------------------- storage */
let db = Object.fromEntries(COLLECTIONS.map((c) => [c, {}]));
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA_FILE, "utf8"))); } catch (e) { /* new database */ }
let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DATA_FILE);
  }, 150);
}
const newId = () => Array.from(crypto.randomBytes(9), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepMerge(a, b) {
  const out = Object.assign({}, a);
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? deepMerge(a[k], v) : v;
  return out;
}
const list = (c) => Object.entries(db[c]).map(([id, d]) => Object.assign({ id }, d));

/* ----------------------------------------------------------------- messaging */
async function sendEmail(to, subject, text) {
  if (!env.SENDGRID_API_KEY || !to) return log("email (not configured)", to, subject);
  const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.SENDGRID_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: { email: env.MAIL_FROM || "alerts@trackmypet.app", name: "TrackMyPet" }, subject, content: [{ type: "text/plain", value: text }] }),
  });
  if (!r.ok) log("sendgrid error", r.status, await r.text());
}
async function sendSms(to, text) {
  if (!env.TWILIO_ACCOUNT_SID || !to) return log("sms (not configured)", to, text.slice(0, 60));
  const auth = Buffer.from(env.TWILIO_ACCOUNT_SID + ":" + env.TWILIO_AUTH_TOKEN).toString("base64");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, From: env.TWILIO_FROM, Body: text.slice(0, 1500) }),
  });
  if (!r.ok) log("twilio error", r.status, await r.text());
}
/* Apple push notifications (token-based auth, HTTP/2). */
let apnsJwt = { token: "", at: 0 };
function apnsKey() {
  const k = env.APNS_KEY || "";
  return k.includes("BEGIN PRIVATE KEY") ? k : Buffer.from(k, "base64").toString("utf8");
}
function apnsToken() {
  if (apnsJwt.token && Date.now() - apnsJwt.at < 40 * 60 * 1000) return apnsJwt.token;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = b64({ alg: "ES256", kid: env.APNS_KEY_ID }), body = b64({ iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  const sig = crypto.sign("sha256", Buffer.from(head + "." + body), { key: apnsKey(), dsaEncoding: "ieee-p1363" }).toString("base64url");
  apnsJwt = { token: `${head}.${body}.${sig}`, at: Date.now() };
  return apnsJwt.token;
}
function sendPush(deviceToken, title, body, hash) {
  if (!env.APNS_KEY || !env.APNS_KEY_ID || !env.APNS_TEAM_ID || !deviceToken) return log("push (not configured)", title);
  return new Promise((resolve) => {
    const client = http2.connect(env.APNS_SANDBOX ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com");
    client.on("error", (e) => { log("apns", e.message); resolve(); });
    const payload = JSON.stringify({ aps: { alert: { title, body: String(body || "").slice(0, 180) }, sound: "default" }, hash: hash || "alerts" });
    const req = client.request({ ":method": "POST", ":path": "/3/device/" + deviceToken, authorization: "bearer " + apnsToken(), "apns-topic": env.APNS_BUNDLE_ID || "app.trackmypet", "apns-push-type": "alert", "content-type": "application/json" });
    let status = 0, out = "";
    req.on("response", (h) => { status = h[":status"]; });
    req.on("data", (c) => { out += c; });
    req.on("end", () => { if (status !== 200) log("apns", status, out); client.close(); resolve(); });
    req.on("error", (e) => { log("apns", e.message); client.close(); resolve(); });
    req.end(payload);
  });
}
function pushAll(profile, title, body, hash) {
  return Promise.allSettled((profile.pushTokens || []).map((t) => sendPush(t, title, body, hash)));
}

function log(...a) { console.log(new Date().toISOString(), ...a); }
// Render and Railway tell the app its public address, so PUBLIC_URL is optional there.
const publicUrl = () => (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : "") || `http://localhost:${PORT}`).replace(/\/$/, "");

/** Deliver a notification document by SMS and e-mail to the recipient's profile. */
function deliver(n) {
  const p = db.profiles[n.to];
  if (!p) return;
  const link = publicUrl() + "/#" + (n.postId ? "post-" + n.postId : n.petId ? "pet-" + n.petId : "alerts");
  const contact = [n.fromName, n.fromPhone, n.fromEmail].filter(Boolean).join(" · ");
  const text = `TrackMyPet: ${n.title}${n.body ? "\n" + n.body : ""}${contact ? "\nContact: " + contact : ""}\n${link}`;
  const hash = n.postId ? "post-" + n.postId : n.petId ? "pet-" + n.petId : "alerts";
  Promise.allSettled([p.phone && sendSms(p.phone, text), p.email && sendEmail(p.email, n.title, text), pushAll(p, n.title, n.body || contact, hash)]).catch(() => {});
}
function addNotification(n) {
  const id = newId();
  db.notifications[id] = Object.assign({ read: false, createdAt: Date.now() }, n);
  save();
  deliver(db.notifications[id]);
  return id;
}
/** Text/e-mail neighbours in the same ZIP or neighbourhood about a new lost/found alert. */
function fanOutArea(post) {
  if (post.type !== "lost" && post.type !== "found") return;
  const norm = (s) => String(s || "").trim().toLowerCase();
  for (const [uid, p] of Object.entries(db.profiles)) {
    if (uid === post.authorId || p.areaAlerts === false) continue;
    const same = (p.zip && post.zip && String(p.zip).trim() === String(post.zip).trim()) || (p.neighborhood && norm(p.neighborhood) === norm(post.neighborhood));
    if (!same) continue;
    const title = post.type === "lost" ? `Lost ${post.species || "pet"} near you: ${post.petName || ""}` : `Found ${post.species || "pet"} near you`;
    const text = `TrackMyPet: ${title} — ${post.where || post.neighborhood || ""}\n${publicUrl()}/#post-${post.id}`;
    Promise.allSettled([p.phone && sendSms(p.phone, text), p.email && sendEmail(p.email, title, text), pushAll(p, title, post.where || post.neighborhood || "", "post-" + post.id)]).catch(() => {});
  }
}

/* ----------------------------------------------------------------- AI */
async function claude(prompt, images) {
  const content = [];
  (images || []).slice(0, 12).forEach((u, i) => {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(u || "");
    if (m) { content.push({ type: "text", text: `Image ${i + 1}:` }); content.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }); }
  });
  content.push({ type: "text", text: prompt });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.ANTHROPIC_MODEL || "claude-sonnet-5-5", max_tokens: 1500, messages: [{ role: "user", content }] }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error((j.error && j.error.message) || "AI error");
  return (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
}

/* ----------------------------------------------------------------- tags */
const metersBetween = (a, b) => {
  const R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
function verifyTag(tagId, raw, sig) {
  if (!env.TAG_SECRET) return true; // development
  const want = crypto.createHmac("sha256", env.TAG_SECRET).update(tagId + "." + raw).digest("hex");
  return typeof sig === "string" && sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
}
function tagPing(tagId, ping) {
  const tag = db.tags[tagId];
  if (!tag) return { status: 404, body: { error: "unknown tag" } };
  const p = { lat: +ping.lat, lng: +ping.lng, at: Date.now(), battery: ping.battery != null ? +ping.battery : null };
  if (!isFinite(p.lat) || !isFinite(p.lng)) return { status: 400, body: { error: "lat/lng required" } };
  const prev = tag.lastPing;
  tag.lastPing = p;
  tag.history = (tag.history || []).concat([{ lat: p.lat, lng: p.lng, at: p.at }]).slice(-500);
  const z = tag.safeZone;
  if (z && z.lat != null) {
    const r = z.radius || 150, out = metersBetween(z, p) > r, wasOut = prev && metersBetween(z, prev) > r;
    if (out && !wasOut) {
      const pet = db.pets[tag.petId] || {};
      addNotification({ to: tag.ownerId, kind: "zone", title: `${pet.name || "Your pet"} left the safe zone`, body: `Now ${Math.round(metersBetween(z, p))} m from home. Turn on Lost Mode for 10-second updates.`, petId: tag.petId });
    }
  }
  if (p.battery != null && p.battery < 15 && !(prev && prev.battery < 15)) addNotification({ to: tag.ownerId, kind: "system", title: "Tag battery low", body: `Charge tag ${tagId} soon (${Math.round(p.battery)}%).`, petId: tag.petId });
  save();
  // The tag uses the reply to pick its next reporting interval.
  return { status: 200, body: { ok: true, intervalSec: tag.lostMode ? 10 : 120 } };
}

/* ----------------------------------------------------------------- stripe */
function verifyStripe(raw, header) {
  if (!env.STRIPE_WEBHOOK_SECRET) return false;
  const parts = Object.fromEntries(String(header || "").split(",").map((kv) => kv.split("=")));
  if (!parts.t || !parts.v1) return false;
  const want = crypto.createHmac("sha256", env.STRIPE_WEBHOOK_SECRET).update(parts.t + "." + raw).digest("hex");
  return want.length === parts.v1.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(parts.v1)) && Math.abs(Date.now() / 1000 - +parts.t) < 600;
}

/* ----------------------------------------------------------------- http */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json", ".ico": "image/x-icon", ".pdf": "application/pdf" };
function send(res, status, body, headers) {
  const isStr = typeof body === "string" || Buffer.isBuffer(body);
  res.writeHead(status, Object.assign({ "Content-Type": isStr ? "text/plain; charset=utf-8" : "application/json", "Cache-Control": "no-store" }, headers || {}));
  res.end(isStr ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function owns(coll, doc, uid) {
  if (!doc) return true;
  if (coll === "profiles") return false; // checked by id
  if (coll === "posts") return doc.authorId === uid;
  if (coll === "notifications") return doc.to === uid;
  return doc.ownerId === uid;
}

async function api(req, res, parts, url) {
  const uid = String(req.headers["x-user-id"] || "");
  const [, coll, id, sub] = parts;

  if (coll === "ai") {
    if (id === "status" && req.method === "GET") return send(res, 200, { enabled: !!env.ANTHROPIC_API_KEY });
    if (req.method !== "POST") return send(res, 405, "method");
    if (!env.ANTHROPIC_API_KEY) return send(res, 503, { error: "AI not configured" });
    const { prompt, images } = JSON.parse(await readBody(req));
    try { return send(res, 200, { text: await claude(String(prompt || ""), images) }); }
    catch (e) { return send(res, 502, { error: e.message }); }
  }
  if (coll === "tags" && sub === "ping" && req.method === "POST") {
    const raw = await readBody(req);
    if (!verifyTag(id, raw, req.headers["x-tag-signature"])) return send(res, 401, { error: "bad signature" });
    const r = tagPing(id, JSON.parse(raw || "{}"));
    return send(res, r.status, r.body);
  }
  if (coll === "stripe" && id === "webhook" && req.method === "POST") {
    const raw = await readBody(req);
    if (!verifyStripe(raw, req.headers["stripe-signature"])) return send(res, 400, "bad signature");
    const ev = JSON.parse(raw);
    if (ev.type === "checkout.session.completed") {
      const ref = ev.data && ev.data.object && ev.data.object.client_reference_id;
      if (ref) { db.profiles[ref] = Object.assign(db.profiles[ref] || { createdAt: Date.now() }, { plan: "premium", planSince: Date.now() }); save(); }
    }
    return send(res, 200, { received: true });
  }
  if (coll === "account" && req.method === "DELETE") {
    if (!uid) return send(res, 401, "X-User-Id required");
    for (const c of COLLECTIONS) for (const [id, d] of Object.entries(db[c])) {
      if ((c === "profiles" && id === uid) || d.ownerId === uid || d.authorId === uid || (c === "notifications" && (d.to === uid || d.from === uid))) delete db[c][id];
    }
    save(); log("account deleted", uid);
    return send(res, 204, "");
  }
  if (!COLLECTIONS.includes(coll)) return send(res, 404, "not found");
  if (req.method !== "GET" && !uid) return send(res, 401, "X-User-Id required");

  if (!id) {
    if (req.method === "GET") {
      let rows = list(coll);
      if (coll === "notifications") rows = rows.filter((n) => n.to === url.searchParams.get("to"));
      if (coll === "profiles") rows = rows.map((p) => ({ id: p.id, displayName: p.displayName, neighborhood: p.neighborhood, zip: p.zip, plan: p.plan, createdAt: p.createdAt, alertsSeenAt: p.id === uid ? p.alertsSeenAt : undefined, email: p.id === uid ? p.email : undefined, phone: p.id === uid ? p.phone : undefined }));
      if (coll === "pets") rows = rows.map((p) => (p.ownerId === uid ? p : Object.assign({}, p, { microchip: undefined })));
      if (coll === "posts") rows = rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300);
      return send(res, 200, rows);
    }
    if (req.method === "POST") {
      const doc = JSON.parse(await readBody(req));
      if (!isObj(doc)) return send(res, 400, "object body required");
      if (coll === "notifications") { const nid = addNotification(Object.assign(doc, { from: uid })); return send(res, 201, { id: nid }); }
      const nid = newId();
      if (coll === "posts") doc.authorId = uid;
      if (coll === "pets" || coll === "tags") doc.ownerId = uid;
      db[coll][nid] = doc; save();
      if (coll === "posts") fanOutArea(Object.assign({ id: nid }, doc));
      return send(res, 201, { id: nid });
    }
    return send(res, 405, "method");
  }

  const cur = db[coll][id];
  if (req.method === "GET") return cur ? send(res, 200, Object.assign({ id }, cur)) : send(res, 404, "not found");
  if (req.method === "DELETE") {
    if (coll === "profiles" ? id !== uid : !owns(coll, cur, uid)) return send(res, 403, "forbidden");
    delete db[coll][id]; save(); return send(res, 204, "");
  }
  const body = JSON.parse(await readBody(req));
  if (!isObj(body)) return send(res, 400, "object body required");
  if (coll === "profiles" && id !== uid) return send(res, 403, "forbidden");
  if (coll !== "profiles" && cur && !owns(coll, cur, uid)) {
    // Neighbours may add comments to a post and record scans on a tag; nothing else.
    const allowed = coll === "posts" ? ["comments"] : coll === "tags" ? ["scans"] : [];
    if (req.method !== "PATCH" || Object.keys(body).some((k) => !allowed.includes(k))) return send(res, 403, "forbidden");
  }
  if (req.method === "PUT") {
    if (coll === "tags" && cur && cur.ownerId !== uid) return send(res, 403, "tag registered to another account");
    if (coll === "pets" || coll === "tags") body.ownerId = uid;
    if (coll === "posts") body.authorId = uid;
    if (coll === "profiles" && cur) body.plan = cur.plan; // plan changes only via Stripe (or the demo PATCH below)
    db[coll][id] = body; save(); return send(res, 200, { id });
  }
  if (req.method === "PATCH") {
    if (!cur) return send(res, 404, "not found");
    if (coll === "profiles" && body.plan === "premium" && env.STRIPE_WEBHOOK_SECRET) delete body.plan; // real billing on → ignore client upgrades
    db[coll][id] = deepMerge(cur, body); save(); return send(res, 200, { id });
  }
  return send(res, 405, "method");
}

function serveStatic(req, res, pathname) {
  if (pathname === "/config.js") {
    return send(res, 200, `window.TMP_CONFIG = ${JSON.stringify({ publicUrl: env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : ""), stripePaymentLink: env.STRIPE_PAYMENT_LINK || "", supportEmail: env.SUPPORT_EMAIL || "" }).replace(/</g, "\\u003c")};`, { "Content-Type": "text/javascript; charset=utf-8" });
  }
  let file = path.normalize(path.join(ROOT, decodeURIComponent(pathname === "/" ? "/index.html" : pathname)));
  if (!file.startsWith(ROOT)) return send(res, 403, "forbidden");
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(ROOT, "index.html");
    fs.readFile(file, (e2, buf) => {
      if (e2) return send(res, 404, "not found");
      send(res, 200, buf, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": /vendor\//.test(file) ? "public, max-age=604800" : "no-cache" });
    });
  });
}

const APP_ORIGINS = ["capacitor://localhost", "ionic://localhost", "http://localhost", "https://localhost"].concat((env.CORS_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean));
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-User-Id");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (parts[0] === "api") return await api(req, res, parts, url);
    if (parts[0] === "t" && parts[1]) {
      const tag = db.tags[parts[1]];
      if (tag) {
        tag.scans = (tag.scans || []).concat([{ at: Date.now(), ua: String(req.headers["user-agent"] || "").slice(0, 80) }]).slice(-50); save();
        const pet = db.pets[tag.petId] || {};
        addNotification({ to: tag.ownerId, kind: "qr", title: `${pet.name || "Your pet"}'s tag was just scanned`, body: "Someone scanned the QR code on the collar. If they send a message you'll get it right away.", petId: tag.petId });
      }
      res.writeHead(302, { Location: "/#scan-" + encodeURIComponent(parts[1]) }); return res.end();
    }
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    if (e instanceof SyntaxError) return send(res, 400, "invalid JSON");
    log("error", e); send(res, e.status || 500, e.status ? e.message : "server error");
  }
});
if (require.main === module) server.listen(PORT, () => log(`TrackMyPet on http://localhost:${PORT}`));
module.exports = { server, db, tagPing };
