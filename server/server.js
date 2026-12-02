#!/usr/bin/env node
/*
 * TrackMyPet server — zero-dependency Node 20+ (node:http).
 *
 *   node server/server.js            → http://localhost:8080
 *
 * Serves the PWA from ../public and a small JSON REST API:
 *   POST /api/auth/signup | /api/auth/login | /api/auth/logout     GET /api/auth/me
 *   GET/POST          /api/:collection            (pets, posts, notifications, profiles, tags)
 *   PUT/PATCH/DELETE  /api/:collection/:id
 *   GET  /api/ai/status        POST /api/ai          (Claude vision for photo matching)
 *   POST /api/tags/:id/ping                          (called by the collar tag firmware)
 *   GET  /t/:tagId                                   (QR code target → alerts owner, opens scan page)
 *   POST /api/stripe/webhook                         (turns Premium on after Stripe Checkout)
 *
 * Environment (all optional — features switch on when set):
 *   PORT, PUBLIC_URL
 *   DATABASE_URL        Postgres connection string (Neon, Render Postgres, Supabase…). Without it data goes to DATA_FILE (JSON).
 *   DATA_FILE           JSON database file when DATABASE_URL is not set (default data/db.json)
 *   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  browser push keys (optional: made once and saved in the database)
 *   REQUIRE_VERIFIED=0  let people post before confirming their e-mail (default: required once MAIL_FROM is set)
 *   PREMIUM_LIVE=1      sell Premium (default: shown as "coming soon" with a waitlist)
 *   BACKUPS=0           no daily JSON snapshots (default: on, kept in BACKUP_DIR, last 7)
 *   GEOCODE=0           no address look-ups for the map
 *   SEED_DEMO=0         no sample neighbourhood (removes it if it was loaded earlier)
 *   ADMIN_EMAILS        comma-separated e-mails that can review reported posts (#admin)
 *   DEMO_PASSWORD       password of the sample account maya.demo@example.com (default trackmypet-demo)
 *   ANTHROPIC_API_KEY, ANTHROPIC_MODEL (default claude-sonnet-5-5)
 *   RESEND_API_KEY or SENDGRID_API_KEY, MAIL_FROM
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM
 *   TAG_SECRET          (HMAC key the tags sign their pings with)
 *   STRIPE_PAYMENT_LINK, STRIPE_WEBHOOK_SECRET
 *   APNS_KEY (contents of the .p8, or base64 of it), APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID (default app.trackmypet),
 *   APNS_SANDBOX=1 for Xcode debug builds (TestFlight/App Store builds use production)
 *   SUPPORT_EMAIL       where admin alerts go (never shown publicly)
 *   DATA_KEY            encrypts e-mails & phone numbers at rest (keep a copy; see docs/DEPLOY.md)
 *   CORS_ORIGINS        extra allowed origins (comma-separated); the iOS/Android app origins are always allowed
 *
 * Accounts: e-mail + password (scrypt), bearer session tokens (/api/auth/*).
 * Guests can read everything public and message an owner from a QR scan; everything else needs an account.
 */
"use strict";
const http = require("node:http");
const http2 = require("node:http2");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const PORT = +process.env.PORT || 8080;
const ROOT = path.join(__dirname, "..", "public");
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "..", "data", "db.json");
const COLLECTIONS = ["pets", "posts", "notifications", "profiles", "tags"];
const MAX_BODY = 4 * 1024 * 1024;
const env = process.env;
// Forgive the usual copy-paste slips in secrets: surrounding spaces, line breaks, quotes, "KEY=" prefixes.
for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_MODEL", "RESEND_API_KEY", "SENDGRID_API_KEY", "MAIL_FROM", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"]) {
  if (env[k]) env[k] = env[k].trim().replace(/^[A-Z_]+=/, "").replace(/^["']|["']$/g, "").trim();
}

/* ----------------------------------------------------------------- storage */
// Everything lives in memory (small-to-medium scale) and is written through to Postgres or a JSON file.
const PRIVATE = ["accounts", "sessions", "tokens", "reports", "feedback", "pushsubs", "config", "tagstock", "invites", "guestfinders"];
const ALL = COLLECTIONS.concat(PRIVATE);
let db = Object.fromEntries(ALL.map((c) => [c, {}]));

/* ----------------------------------------------------------------- encryption at rest
   With DATA_KEY set, e-mail addresses, phone numbers and microchip numbers are stored encrypted
   (AES-256-GCM) in the database, the data file and the backups; account rows are keyed by a keyed hash
   instead of the e-mail. They're decrypted only in the server's memory. Keep DATA_KEY safe: without it
   the stored contact details can't be read. */
const DATA_KEY = env.DATA_KEY ? crypto.createHash("sha256").update("trackmypet-data-key\u0000" + env.DATA_KEY).digest() : null;
const SECRET_FIELDS = new Set(["email", "phone", "fromEmail", "fromPhone", "microchip"]);
const encCache = new Map(); // plaintext -> ciphertext, so unchanged values encrypt to the same text (no needless rewrites)
function encStr(v) {
  if (!DATA_KEY || typeof v !== "string" || !v || v.startsWith("enc1:")) return v;
  let c = encCache.get(v);
  if (c) return c;
  const iv = crypto.randomBytes(12), ci = crypto.createCipheriv("aes-256-gcm", DATA_KEY, iv);
  const ct = Buffer.concat([ci.update(v, "utf8"), ci.final()]);
  c = "enc1:" + Buffer.concat([iv, ci.getAuthTag(), ct]).toString("base64url");
  if (encCache.size > 200000) encCache.clear();
  encCache.set(v, c);
  return c;
}
function decStr(v) {
  if (typeof v !== "string" || !v.startsWith("enc1:")) return v;
  if (!DATA_KEY) throw new Error("Stored data is encrypted but DATA_KEY is not set on this server.");
  const b = Buffer.from(v.slice(5), "base64url");
  const d = crypto.createDecipheriv("aes-256-gcm", DATA_KEY, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  const out = Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  encCache.set(out, v);
  return out;
}
function sealVal(v, key) {
  if (typeof v === "string") return key && SECRET_FIELDS.has(key) ? encStr(v) : v;
  if (Array.isArray(v)) return v.map((x) => sealVal(x));
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = sealVal(v[k], k); return o; }
  return v;
}
function openVal(v) {
  if (typeof v === "string") return decStr(v);
  if (Array.isArray(v)) return v.map(openVal);
  if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v)) o[k] = openVal(v[k]); return o; }
  return v;
}
const acctKey = (email) => "a_" + crypto.createHmac("sha256", DATA_KEY).update(String(email)).digest("base64url").slice(0, 32);
// in-memory record -> [stored id, stored data]
function sealDoc(coll, id, d) {
  if (!DATA_KEY) return [id, d];
  if (coll === "accounts") return [acctKey(id), Object.assign(sealVal(d), { email: encStr(id) })];
  return [id, sealVal(d)];
}
function sealDb(data) {
  if (!DATA_KEY) return data;
  const out = {};
  for (const c of Object.keys(data)) { out[c] = {}; for (const [id, d] of Object.entries(data[c] || {})) { const [k, v] = sealDoc(c, id, d); out[c][k] = v; } }
  return out;
}
function openDb(data) {
  const out = {};
  for (const c of Object.keys(data || {})) {
    out[c] = {};
    for (const [id, d] of Object.entries(data[c] || {})) {
      const o = openVal(d);
      if (c === "accounts" && /^a_/.test(id) && o && o.email) { const e = o.email; delete o.email; out[c][e] = o; }
      else out[c][id] = o;
    }
  }
  return out;
}

function fileStore() {
  return {
    kind: "file",
    async load() { try { return JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (e) { return {}; } },
    async flush() {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      const tmp = DATA_FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(sealDb(db)));
      fs.renameSync(tmp, DATA_FILE);
    },
  };
}

function pgStore(url) {
  const { Pool } = require("pg");
  const host = (() => { try { return new URL(url).hostname; } catch (e) { return ""; } })();
  const local = !host.includes(".") || /^(localhost|127\.0\.0\.1)$/.test(host); // Render internal hosts have no dot
  const pool = new Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: true }, max: 5 });
  const persisted = new Map(); // "coll\u0000id" -> JSON last written
  return {
    kind: "postgres",
    async load() {
      await pool.query("CREATE TABLE IF NOT EXISTS docs (coll text NOT NULL, id text NOT NULL, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (coll, id))");
      const { rows } = await pool.query("SELECT coll, id, data FROM docs");
      const out = {};
      for (const r of rows) { (out[r.coll] = out[r.coll] || {})[r.id] = r.data; persisted.set(r.coll + "\u0000" + r.id, JSON.stringify(r.data)); }
      return out;
    },
    async flush() {
      const seen = new Set(), ups = [], dels = [];
      for (const c of ALL) for (const [rawId, raw] of Object.entries(db[c])) {
        const [id, d] = sealDoc(c, rawId, raw);
        const k = c + "\u0000" + id, j = JSON.stringify(d); seen.add(k);
        if (persisted.get(k) !== j) ups.push([c, id, j]);
      }
      for (const k of persisted.keys()) if (!seen.has(k)) dels.push(k.split("\u0000"));
      if (!ups.length && !dels.length) return;
      const cl = await pool.connect();
      try {
        await cl.query("BEGIN");
        for (const [c, id, j] of ups) await cl.query("INSERT INTO docs (coll, id, data, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (coll, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [c, id, j]);
        for (const [c, id] of dels) await cl.query("DELETE FROM docs WHERE coll = $1 AND id = $2", [c, id]);
        await cl.query("COMMIT");
        for (const [c, id, j] of ups) persisted.set(c + "\u0000" + id, j);
        for (const [c, id] of dels) persisted.delete(c + "\u0000" + id);
      } catch (e) { await cl.query("ROLLBACK").catch(() => {}); throw e; }
      finally { cl.release(); }
    },
    close: () => pool.end(),
  };
}

const store = env.DATABASE_URL ? pgStore(env.DATABASE_URL) : fileStore();
let saveT = null, saving = Promise.resolve(), dbVersion = 0;
function save() {
  dbVersion++;
  clearTimeout(saveT);
  saveT = setTimeout(() => { saving = saving.then(() => store.flush()).catch((e) => log("save failed", e.message)); }, 120);
}
async function flushNow() { clearTimeout(saveT); await saving; await store.flush(); }

const newId = () => Array.from(crypto.randomBytes(9), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
function deepMerge(a, b) {
  const out = Object.assign({}, a);
  for (const [k, v] of Object.entries(b)) out[k] = isObj(v) && isObj(a[k]) ? deepMerge(a[k], v) : v;
  return out;
}
const list = (c) => Object.entries(db[c]).map(([id, d]) => Object.assign({ id }, d));

/* ----------------------------------------------------------------- accounts */
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
function hashPassword(pw, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(String(pw), salt, 64).toString("hex") };
}
function checkPassword(acct, pw) {
  const h = crypto.scryptSync(String(pw), acct.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(acct.hash, "hex"));
}
/* ------------------------------------------------------------- Sign in with Google / Apple
   The browser gets a signed ID token from Google or Apple; we check its signature against the
   provider's published keys, that it was made for our app (aud), by them (iss), and hasn't expired. */
const OAUTH = {
  google: { jwks: "https://www.googleapis.com/oauth2/v3/certs", iss: ["accounts.google.com", "https://accounts.google.com"], aud: () => [env.GOOGLE_CLIENT_ID] },
  apple: { jwks: "https://appleid.apple.com/auth/keys", iss: ["https://appleid.apple.com"], aud: () => [env.APPLE_CLIENT_ID, env.APPLE_BUNDLE_ID] },
};
const jwksCache = new Map(); // url -> { at, keys }
async function jwksKeys(url, refresh) {
  const c = jwksCache.get(url);
  if (c && !refresh && Date.now() - c.at < 6 * 3600e3) return c.keys;
  const r = await fetch(url);
  if (!r.ok) throw new Error("couldn't load sign-in keys");
  const keys = (await r.json()).keys || [];
  jwksCache.set(url, { at: Date.now(), keys });
  return keys;
}
const b64json = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
async function verifyIdToken(provider, token) {
  const cfg = OAUTH[provider];
  const aud = cfg ? cfg.aud().filter(Boolean) : [];
  if (!aud.length) throw Object.assign(new Error(`Sign in with ${provider} isn't set up yet.`), { status: 400 });
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const head = b64json(parts[0]), claims = b64json(parts[1]);
  if (head.alg !== "RS256") throw new Error("bad token");
  let jwk = (await jwksKeys(cfg.jwks)).find((k) => k.kid === head.kid);
  if (!jwk) jwk = (await jwksKeys(cfg.jwks, true)).find((k) => k.kid === head.kid); // keys rotate
  if (!jwk) throw new Error("bad token");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  if (!ok) throw new Error("bad token");
  const now = Date.now() / 1000;
  if (!cfg.iss.includes(claims.iss)) throw new Error("bad token");
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.some((a) => aud.includes(a))) throw new Error("bad token");
  if (!(claims.exp > now - 300) || (claims.iat && claims.iat > now + 300)) throw new Error("token expired");
  const email = normEmail(claims.email);
  const emailVerified = claims.email_verified === true || claims.email_verified === "true";
  if (!email || !emailVerified) throw Object.assign(new Error(`Your ${provider === "google" ? "Google" : "Apple"} account has no confirmed e-mail address.`), { status: 400 });
  return { sub: String(claims.sub), email, name: String(claims.name || "").trim().slice(0, 60) };
}

const SESSION_DAYS = 90;
function newSession(uid) {
  const token = crypto.randomBytes(32).toString("base64url");
  db.sessions[sha(token)] = { uid, createdAt: Date.now() };
  return token;
}
function sessionUid(req) {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(String(req.headers.authorization || ""));
  if (!m) return "";
  const k = sha(m[1]), s = db.sessions[k];
  if (!s) return "";
  if (Date.now() - s.createdAt > SESSION_DAYS * 864e5) { delete db.sessions[k]; save(); return ""; }
  return s.uid;
}
const normEmail = (e) => String(e || "").trim().toLowerCase();
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;
const accountByUid = (uid) => Object.entries(db.accounts).find(([, a]) => a.uid === uid);

/* simple in-memory rate limits */
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(), arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  return arr.length > max;
}
const ipOf = (req) => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();

/* ----------------------------------------------------------------- sample data */
const DEMO_EMAIL = "maya.demo@example.com";
function seedDemo() {
  let seed;
  try { seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "scripts", "seed.json"), "utf8")); } catch (e) { return log("no seed.json"); }
  for (const [c, docs] of Object.entries(seed)) if (db[c]) Object.assign(db[c], docs);
  db.accounts[DEMO_EMAIL] = Object.assign({ uid: "demo-maya", createdAt: Date.now(), demo: true }, hashPassword(env.DEMO_PASSWORD || "trackmypet-demo"));
  log("loaded sample neighbourhood:", Object.keys(seed.pets || {}).length, "pets,", Object.keys(seed.posts || {}).length, "posts");
}

// SEED_DEMO=0 on a database that has the sample neighbourhood: take it all out (accounts, pets, posts, comments, alerts).
function removeDemo() {
  const isDemo = (u) => typeof u === "string" && u.startsWith("demo-");
  let n = 0;
  for (const [k, a] of Object.entries(db.accounts)) if (a.demo || isDemo(a.uid)) { delete db.accounts[k]; n++; }
  for (const [k, x] of Object.entries(db.sessions)) if (isDemo(x.uid)) delete db.sessions[k];
  for (const c of COLLECTIONS) for (const [id, d] of Object.entries(db[c])) {
    if (isDemo(id) || d.sample || isDemo(d.ownerId) || isDemo(d.authorId) || (c === "notifications" && (isDemo(d.to) || isDemo(d.from)))) { delete db[c][id]; n++; continue; }
    if (c === "posts" && Array.isArray(d.comments) && d.comments.some((m) => isDemo(m.by))) d.comments = d.comments.filter((m) => !isDemo(m.by));
  }
  if (n) log("removed sample neighbourhood:", n, "records");
  return n;
}

// First start on an empty Postgres database: copy in everything from the JSON file this server used before.
function importFileIntoEmptyDb(data) {
  if (store.kind !== "postgres" || ALL.some((c) => data[c] && Object.keys(data[c]).length)) return false;
  let old;
  try { old = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch (e) { return false; }
  const n = ALL.reduce((t, c) => t + Object.keys(old[c] || {}).length, 0);
  if (!n) return false;
  for (const c of ALL) data[c] = old[c] || {};
  log(`copied ${n} records from ${DATA_FILE} into Postgres (the file is kept as a backup)`);
  return true;
}

// Daily JSON snapshot on the server's disk, last 7 kept. Restore = set DATA_FILE to one (no DATABASE_URL) or ask for an import.
const BACKUP_DIR = env.BACKUP_DIR || path.join(path.dirname(DATA_FILE), "backups");
function backupSnapshot() { const out = {}; for (const c of ALL) if (c !== "sessions" && c !== "tokens") out[c] = db[c]; return sealDb(out); } // contact details stay encrypted in backups
function writeBackup() {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const f = path.join(BACKUP_DIR, "trackmypet-" + new Date().toISOString().slice(0, 10) + ".json");
    fs.writeFileSync(f, JSON.stringify(backupSnapshot()));
    const old = fs.readdirSync(BACKUP_DIR).filter((x) => /^trackmypet-\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().slice(0, -7);
    old.forEach((x) => fs.unlinkSync(path.join(BACKUP_DIR, x)));
    log("backup written", f);
  } catch (e) { log("backup failed", e.message); }
}

async function init() {
  const raw = await store.load();
  const imported = importFileIntoEmptyDb(raw);
  const data = openDb(raw);
  for (const c of ALL) db[c] = Object.assign({}, data[c] || {});
  // Owners' phone numbers and e-mails are private unless they choose to show them on a pet's page (once, for existing pets).
  if (!(db.config.flags || {}).contactPrivateByDefault) {
    for (const p of Object.values(db.pets)) if (p.contact) { p.contact.showPhone = false; p.contact.showEmail = false; }
    db.config.flags = Object.assign({}, db.config.flags, { contactPrivateByDefault: Date.now() });
    await store.flush();
  }
  if (DATA_KEY && !(db.config.flags || {}).encryptedAtRest) { db.config.flags = Object.assign({}, db.config.flags, { encryptedAtRest: Date.now() }); await store.flush(); log("contact details are now stored encrypted"); }
  if (!DATA_KEY && (env.RENDER || env.RAILWAY_ENVIRONMENT)) log("WARNING: DATA_KEY is not set, so e-mails and phone numbers are stored unencrypted (see docs/DEPLOY.md).");
  if (imported) await store.flush();
  // Load the sample neighbourhood once (also into a database that already has real users), unless SEED_DEMO=0.
  if (env.SEED_DEMO !== "0" && !db.accounts[DEMO_EMAIL] && !db.profiles["demo-maya"]) { seedDemo(); await store.flush(); }
  if (env.SEED_DEMO === "0" && removeDemo()) await store.flush();
  if (store.kind === "file" && (env.RENDER || env.RAILWAY_ENVIRONMENT)) log("WARNING: no DATABASE_URL — data is kept in a file and is lost when this server restarts. Set DATABASE_URL (see docs/DEPLOY.md).");
  log(`storage: ${store.kind}`, store.kind === "file" ? DATA_FILE : "", "·", Object.keys(db.profiles).length, "profiles,", Object.keys(db.pets).length, "pets");
}
const ready = init().then(() => {
  if (env.BACKUPS !== "0" && !env.NODE_TEST_CONTEXT) {
    setTimeout(writeBackup, 5 * 60e3).unref();
    setInterval(writeBackup, 24 * 3600e3).unref();
    setInterval(pruneGuestFinders, 24 * 3600e3).unref();
  }
  if (env.GEOCODE !== "0" && !env.NODE_TEST_CONTEXT) { setTimeout(geocodeMissing, 20e3).unref(); setInterval(geocodeMissing, 15 * 60e3).unref(); }
});

/* ----------------------------------------------------------------- one-time links (password reset, e-mail check) */
function makeToken(kind, email, ttlMs) {
  const raw = crypto.randomBytes(24).toString("base64url");
  for (const [k, t] of Object.entries(db.tokens)) if ((t.kind === kind && t.email === email) || t.exp < Date.now()) delete db.tokens[k];
  db.tokens[sha(raw)] = { kind, email, exp: Date.now() + ttlMs };
  save();
  return raw;
}
function useToken(kind, raw) {
  const k = sha(String(raw || "")), t = db.tokens[k];
  if (!t || t.kind !== kind || t.exp < Date.now()) return null;
  delete db.tokens[k]; save();
  return t.email;
}
// Tag IDs: TMP-XXXX-XXXX from an alphabet without look-alikes (no 0/O, 1/I/L), so they're easy to type from a tag.
const TAG_ID = /^TMP-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;
const TAG_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/* One-time invite links: an admin makes one per Nextdoor post (or person). The first sign-up through it
   gets one free engraved QR tag, reserved from tag stock; after that the link only offers a normal sign-up. */
const INVITE_DAYS = 30;
const newInviteCode = () => Array.from(crypto.randomBytes(10), (b) => TAG_ALPHABET[b % TAG_ALPHABET.length]).join("");
function inviteStatus(inv) { return !inv ? "unknown" : inv.usedBy ? "used" : inv.expiresAt < Date.now() ? "expired" : "open"; }
function reserveTagId(code) {
  // Always a fresh ID: tags from a printed batch may already be in someone's hand at a dog park.
  let t; do { t = newTagId(); } while (db.tags[t] || db.tagstock[t]);
  db.tagstock[t] = { batch: "invites", label: "Invite links (free tags)", at: Date.now() };
  db.tagstock[t].invite = code;
  return t;
}
function redeemInvite(code, uid) {
  const inv = db.invites[String(code || "").toUpperCase()];
  if (inviteStatus(inv) !== "open") return { status: inviteStatus(inv) };
  inv.usedBy = uid; inv.usedAt = Date.now(); inv.tagId = reserveTagId(String(code).toUpperCase());
  db.profiles[uid].freeTag = { tagId: inv.tagId, at: inv.usedAt, invite: String(code).toUpperCase() };
  return { status: "redeemed", tagId: inv.tagId };
}
const newTagId = () => "TMP-" + Array.from(crypto.randomBytes(8), (b, i) => (i === 4 ? "-" : "") + TAG_ALPHABET[b % TAG_ALPHABET.length]).join("");
const isAdmin = (uid) => {
  const a = accountByUid(uid), list = String(env.ADMIN_EMAILS || env.SUPPORT_EMAIL || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  return !!(a && list.includes(a[0]));
};
const mailReady = () => !!(env.RESEND_API_KEY || env.SENDGRID_API_KEY);
function sendVerify(email) {
  const raw = makeToken("verify", email, 7 * 864e5);
  return sendEmail(email, "Confirm your TrackMyPet e-mail", `Hi! Tap to confirm this is your e-mail address, so lost-pet alerts reach you:\n\n${publicUrl()}/#verify-${raw}\n\nIf you didn't sign up for TrackMyPet, ignore this e-mail.`);
}

/* ----------------------------------------------------------------- map: address → coordinates (OpenStreetMap Nominatim) */
// Nominatim's free service allows about 1 request a second and asks for a real User-Agent; results are cached.
const geoCache = new Map();
let geoChain = Promise.resolve(), geoLast = 0;
function geocode(q) {
  q = String(q || "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (!q || env.GEOCODE === "0") return Promise.resolve(null);
  const key = q.toLowerCase();
  if (geoCache.has(key)) return Promise.resolve(geoCache.get(key));
  const run = geoChain.then(async () => {
    if (geoCache.has(key)) return geoCache.get(key);
    const wait = geoLast + 1100 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    geoLast = Date.now();
    try {
      const u = (env.GEOCODE_URL || "https://nominatim.openstreetmap.org/search") + "?format=jsonv2&limit=1&q=" + encodeURIComponent(q);
      const r = await fetch(u, { headers: { "User-Agent": `TrackMyPet/1.0 (${publicUrl() || "lost-pet alerts"})`, "Accept-Language": "en" }, signal: AbortSignal.timeout(8000) });
      const j = r.ok ? await r.json() : [];
      const hit = j && j[0] ? { lat: +(+j[0].lat).toFixed(5), lng: +(+j[0].lon).toFixed(5) } : null;
      if (geoCache.size > 2000) geoCache.clear();
      geoCache.set(key, hit);
      return hit;
    } catch (e) { log("geocode failed", e.message); return null; }
  });
  geoChain = run.catch(() => null);
  return run;
}
const placeQuery = (where, p) => [where, p.neighborhood, p.zip].filter(Boolean).join(", ");
async function geocodeMissing() {
  let changed = 0;
  for (const p of Object.values(db.posts)) {
    if (p.where && typeof p.lat !== "number" && !p.geoTried) {
      const g = await geocode(placeQuery(p.where, p)); p.geoTried = true; changed++;
      if (g) { Object.assign(p, g); fanOutWalkers(p); }
    }
    for (const c of p.comments || []) {
      if (c.kind === "sighting" && c.where && typeof c.lat !== "number" && !c.geoTried) {
        const g = await geocode(placeQuery(c.where, p)); c.geoTried = true; changed++;
        if (g) Object.assign(c, g);
      }
    }
  }
  if (changed) save();
}

/* ----------------------------------------------------------------- messaging */
/* MAIL_FROM may be a bare address (alerts@example.com) or a full one (TrackMyPet <alerts@example.com>). */
function mailFrom() {
  const f = String(env.MAIL_FROM || "").trim().replace(/^["']|["']$/g, "");
  if (!f) return { full: "TrackMyPet <onboarding@resend.dev>", email: "onboarding@resend.dev" };
  const m = /^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/.exec(f);
  if (m) return { full: `${m[1].trim().replace(/^["']|["']$/g, "") || "TrackMyPet"} <${m[2]}>`, email: m[2] };
  return { full: `TrackMyPet <${f}>`, email: f };
}
let lastMailError = "";
async function sendEmail(to, subject, text) {
  if (!to) return;
  if (env.MAIL_LOG_FILE) fs.appendFileSync(env.MAIL_LOG_FILE, JSON.stringify({ to, subject, text }) + "\n"); // development: see outgoing mail
  if (env.RESEND_API_KEY) {  // Resend: free for 3,000 e-mails/month
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: mailFrom().full, to: [to], subject, text }),
    });
    if (!r.ok) { lastMailError = `Resend ${r.status}: ${await r.text()}`; log("resend error", lastMailError); throw new Error(lastMailError); }
    lastMailError = "";
    return;
  }
  if (!env.SENDGRID_API_KEY) return log("email (not configured)", to, subject);
  const r = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: { Authorization: "Bearer " + env.SENDGRID_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ personalizations: [{ to: [{ email: to }] }], from: { email: mailFrom().email, name: "TrackMyPet" }, subject, content: [{ type: "text/plain", value: text }] }),
  });
  if (!r.ok) { lastMailError = `SendGrid ${r.status}: ${await r.text()}`; log("sendgrid error", lastMailError); throw new Error(lastMailError); }
  lastMailError = "";
}
// Twilio needs E.164 (+16505550199); people type "(650) 555-0199". Assumes US/Canada when no country code.
function e164(phone) {
  const raw = String(phone || "").trim(), d = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return "+" + d;
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d[0] === "1") return "+" + d;
  return d ? "+" + d : "";
}
async function sendSms(to, text) {
  if (!env.TWILIO_ACCOUNT_SID || !to) return log("sms (not configured)", to, text.slice(0, 60));
  const auth = Buffer.from(env.TWILIO_ACCOUNT_SID + ":" + env.TWILIO_AUTH_TOKEN).toString("base64");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: e164(to), From: e164(env.TWILIO_FROM), Body: text.slice(0, 1500) }),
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
/* Browser (Web Push) notifications. VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY, or are made once and kept in the database. */
let webpush = null;
function vapid() {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  if (!db.config.vapid) { try { db.config.vapid = require("web-push").generateVAPIDKeys(); save(); } catch (e) { return null; } }
  return db.config.vapid;
}
function sendWebPush(uid, title, body, hash) {
  const subs = Object.entries(db.pushsubs).filter(([, x]) => x.uid === uid);
  if (!subs.length) return Promise.resolve();
  const keys = vapid(); if (!keys) return Promise.resolve();
  try { webpush = webpush || require("web-push"); } catch (e) { return Promise.resolve(); }
  const payload = JSON.stringify({ title, body: String(body || "").slice(0, 180), hash: hash || "alerts" });
  const opts = { vapidDetails: { subject: "mailto:" + (env.SUPPORT_EMAIL || "alerts@trackmypet.app"), publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 6 * 3600, urgency: "high" };
  return Promise.allSettled(subs.map(([k, x]) => webpush.sendNotification(x.sub, payload, opts).catch((e) => {
    if (e.statusCode === 404 || e.statusCode === 410) { delete db.pushsubs[k]; save(); } // phone unsubscribed or app removed
    else log("web push", e.statusCode || "", e.message);
  })));
}
function pushAll(profile, title, body, hash, uid) {
  return Promise.allSettled((profile.pushTokens || []).map((t) => sendPush(t, title, body, hash)).concat(uid ? [sendWebPush(uid, title, body, hash)] : []));
}

function log(...a) { console.log(new Date().toISOString(), ...a); }
// Render and Railway tell the app its public address, so PUBLIC_URL is optional there.
const publicUrl = () => (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : "") || `http://localhost:${PORT}`).replace(/\/$/, "");

/** Deliver a notification document by SMS and e-mail to the recipient's profile. */
function deliver(n) {
  if (/^g_/.test(n.to || "")) return relayToGuest(n);
  const p = db.profiles[n.to];
  if (!p) return;
  const link = publicUrl() + "/#" + (n.postId ? "post-" + n.postId : n.petId ? "pet-" + n.petId : "alerts");
  const contact = [n.fromName, n.fromPhone, n.fromEmail].filter(Boolean).join(" · ");
  const text = `TrackMyPet: ${n.title}${n.body ? "\n" + n.body : ""}${contact ? "\nContact: " + contact : ""}\n${link}`;
  const hash = n.postId ? "post-" + n.postId : n.petId ? "pet-" + n.petId : "alerts";
  Promise.allSettled([p.phone && sendSms(p.phone, text), p.email && sendEmail(p.email, n.title, text), pushAll(p, n.title, n.body || contact, hash, n.to)]).catch(() => {});
}
const SCAM_WORDS = /\b(gift ?cards?|venmo|zelle|cash ?app|paypal|wire|western union|moneygram|bitcoin|crypto|deposit|send (me )?(the )?money|pay (me|first|upfront)|verification code|6.digit code|shipping fee|transport fee)\b/i;
/* Someone without an account reported a found pet. Owners' messages reach them by e-mail/text;
   their contact details are never shown to anyone. */
/* Numbers for the admin Stats page: people, pets, and how lost/found reports are going. */
function adminStats() {
  const DAY = 86400e3, t = Date.now();
  const accts = Object.entries(db.accounts).map(([email, a]) => ({ email, a, p: db.profiles[a.uid] || {} }));
  const pets = Object.values(db.pets), posts = Object.values(db.posts);
  const count = (arr, f) => arr.filter(f).length;
  const sightings = posts.reduce((n, p) => n + (p.comments || []).filter((c) => c.kind === "sighting").length, 0) + count(posts, (p) => p.type === "sighting");
  const species = {}; pets.forEach((p) => { const k = String(p.species || "other").toLowerCase(); species[k] = (species[k] || 0) + 1; });
  const days = []; for (let i = 29; i >= 0; i--) { const start = new Date(t - i * DAY); start.setHours(0, 0, 0, 0); days.push({ day: start.toISOString().slice(0, 10), from: +start, n: 0 }); }
  accts.forEach(({ a }) => { const d = days.find((x, i) => a.createdAt >= x.from && (!days[i + 1] || a.createdAt < days[i + 1].from)); if (d) d.n++; });
  const petsBy = {}; pets.forEach((p) => (petsBy[p.ownerId] = petsBy[p.ownerId] || []).push({ id: p.id, name: p.name || "", species: p.species || "", breed: p.breed || "", status: p.status || "home", tag: p.tagId || "" }));
  const postsBy = {}; posts.forEach((p) => { postsBy[p.authorId] = (postsBy[p.authorId] || 0) + 1; });
  const scans = Object.values(db.tags).reduce((n, x) => n + ((x.scans || []).length), 0);
  return {
    at: t,
    users: { total: accts.length, confirmed: count(accts, (x) => x.a.verified), last7: count(accts, (x) => t - (x.a.createdAt || 0) < 7 * DAY), last30: count(accts, (x) => t - (x.a.createdAt || 0) < 30 * DAY),
      google: count(accts, (x) => x.a.googleSub), apple: count(accts, (x) => x.a.appleSub), premiumWaitlist: count(accts, (x) => x.p.premiumWaitlist), tagWaitlist: count(accts, (x) => x.p.tagWaitlist) },
    signupsByDay: days.map(({ day, n }) => ({ day, n })),
    pets: { total: pets.length, lostNow: count(pets, (p) => p.status === "lost"), withPhoto: count(pets, (p) => (p.photos || []).length), withTag: count(pets, (p) => p.tagId), species },
    reports: { lost: count(posts, (p) => p.type === "lost"), found: count(posts, (p) => p.type === "found"), foundNoAccount: count(posts, (p) => p.type === "found" && p.guest), sightings,
      reunited: count(posts, (p) => p.status === "reunited"), openLost: count(posts, (p) => p.type === "lost" && p.status !== "reunited"), openFound: count(posts, (p) => p.type === "found" && p.status !== "reunited"),
      other: count(posts, (p) => !["lost", "found", "sighting"].includes(p.type)), hidden: count(posts, (p) => p.hidden), sample: count(posts, (p) => p.sample) },
    tags: { linked: Object.keys(db.tags).length, scans, printedUnused: count(Object.entries(db.tagstock), ([k, x]) => !x.retired && !db.tags[k]), printedClaimed: count(Object.keys(db.tagstock), (k) => db.tags[k]) },
    accounts: accts.map(({ email, a, p }) => ({ uid: a.uid, name: p.displayName || "", email, neighborhood: p.neighborhood || "", zip: p.zip || "", joined: a.createdAt || 0, confirmed: !!a.verified,
      via: a.googleSub ? "Google" : a.appleSub ? "Apple" : "e-mail", admin: isAdmin(a.uid), pets: petsBy[a.uid] || [], posts: postsBy[a.uid] || 0 })).sort((x, y) => y.joined - x.joined),
  };
}
function pruneGuestFinders() {
  let n = 0;
  for (const [k, g] of Object.entries(db.guestfinders)) if (Date.now() - (g.at || 0) > 90 * 86400e3) { delete db.guestfinders[k]; n++; }
  if (n) { save(); log("removed", n, "old found-report contacts"); }
}
function relayToGuest(n) {
  const g = db.guestfinders[n.to];
  if (!g) return;
  const contact = [n.fromName, n.fromPhone, n.fromEmail].filter(Boolean).join(" · ");
  const text = `TrackMyPet: ${n.title}${n.body ? "\n" + n.body : ""}${contact ? "\nReach them: " + contact : ""}\n\nThis is about the found pet you reported${g.where ? " at " + g.where : ""}. Your contact details were not shared.`;
  Promise.allSettled([g.phone && sendSms(g.phone, text), g.email && sendEmail(g.email, n.title, text)]).catch(() => {});
}
function addNotification(n) {
  if (/^g_/.test(n.to || "")) { relayToGuest(n); return "relayed"; }
  const to = db.profiles[n.to];
  if (to && n.from && (to.blocked || []).includes(n.from)) return "blocked"; // silently dropped
  if (SCAM_WORDS.test([n.title, n.body].join(" "))) n.scamRisk = true;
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
    if (uid === post.authorId || p.areaAlerts === false || (p.blocked || []).includes(post.authorId)) continue;
    const same = (p.zip && post.zip && String(p.zip).trim() === String(post.zip).trim()) || (p.neighborhood && norm(p.neighborhood) === norm(post.neighborhood));
    if (!same) continue;
    const title = post.type === "lost" ? `Lost ${post.species || "pet"} near you: ${post.petName || ""}` : `Found ${post.species || "pet"} near you`;
    const text = `TrackMyPet: ${title} — ${post.where || post.neighborhood || ""}\n${publicUrl()}/p/${post.id}`;
    Promise.allSettled([p.phone && sendSms(p.phone, text), p.email && sendEmail(p.email, title, text), pushAll(p, title, post.where || post.neighborhood || "", "post-" + post.id, uid)]).catch(() => {});
  }
}

/** Walkers, sitters and trainers who are out on a walk get lost-pet alerts for wherever they are now. */
const WALK_RADIUS_M = 1600; // about a mile
function fanOutWalkers(post) {
  if (post.type !== "lost" || post.status === "reunited" || typeof post.lat !== "number" || typeof post.lng !== "number") return 0;
  const postId = post.id || Object.keys(db.posts).find((k) => db.posts[k] === post);
  const done = new Set(post.walkersAlerted || []);
  let n = 0;
  for (const [uid, p] of Object.entries(db.profiles)) {
    const w = p.onWalk;
    if (!p.proRole || !w || !(w.until > Date.now()) || typeof w.lat !== "number" || uid === post.authorId || done.has(uid) || (p.blocked || []).includes(post.authorId)) continue;
    const m = metersBetween(w, post);
    if (m > WALK_RADIUS_M) continue;
    const mi = (m / 1609.34).toFixed(1);
    addNotification({ to: uid, kind: "walk", title: `Lost ${post.species || "pet"} ${mi} mi from your walk: ${post.petName || ""}`.trim(), body: `Last seen ${post.where || "nearby"}. If you spot them, tap "I saw this pet" on the alert.`, postId, petId: post.petId || "" });
    done.add(uid); n++;
  }
  if (n) { post.walkersAlerted = Array.from(done); save(); }
  return n;
}
function cleanWalk(w) {
  if (w === null) return null;
  if (!isObj(w)) return undefined;
  const lat = +w.lat, lng = +w.lng, until = Math.min(+w.until || 0, Date.now() + 4 * 3600e3);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || !(until > Date.now())) return undefined;
  return { lat: +lat.toFixed(5), lng: +lng.toFixed(5), until, startedAt: +w.startedAt || Date.now() };
}

/* ----------------------------------------------------------------- AI */
async function claude(prompt, images, maxTokens = 1500) {
  const content = [];
  (images || []).slice(0, 12).forEach((u, i) => {
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(u || "");
    if (m) { content.push({ type: "text", text: `Image ${i + 1}:` }); content.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } }); }
  });
  content.push({ type: "text", text: prompt });
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: env.ANTHROPIC_MODEL || "claude-sonnet-5-5", max_tokens: maxTokens, messages: [{ role: "user", content }] }),
  });
  const j = await r.json();
  if (!r.ok) { console.error("Anthropic API error", r.status, j.error); throw new Error("Anthropic API: " + ((j.error && j.error.message) || r.status)); }
  return (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
}

let aiAlertAt = 0;
function alertAdminsAi(message) {
  if (Date.now() - aiAlertAt < 6 * 3600e3) return;
  aiAlertAt = Date.now();
  const to = String(env.ADMIN_EMAILS || env.SUPPORT_EMAIL || "").split(",").map((x) => x.trim()).filter(Boolean);
  log("AI failing:", message);
  to.forEach((a) => sendEmail(a, "TrackMyPet: photo matching is failing", `Photo matching just failed with:\n\n${message}\n\nUntil it's fixed, found-pet searches fall back to matching on species, colour and area only.\nCheck: ${publicUrl()}/api/ai/check\nUsual causes: the Anthropic key was changed or revoked, or the account ran out of credit (console.anthropic.com → Plans & Billing).\n\n(You'll get at most one of these every 6 hours.)`).catch(() => {}));
}
// Tiny live test of the key + model (text only, cached for a minute so it can't be used to run up the bill).
let aiCheckCache = null;
async function aiCheck() {
  const model = env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
  if (!env.ANTHROPIC_API_KEY) return { ok: false, model, error: "ANTHROPIC_API_KEY is not set" };
  if (aiCheckCache && Date.now() - aiCheckCache.at < 60000) return aiCheckCache.result;
  let result;
  try { await claude("Reply with the word ok.", [], 5); result = { ok: true, model }; }
  catch (e) {
    const k = env.ANTHROPIC_API_KEY;
    result = { ok: false, model, error: e.message, keyLooksLike: k.slice(0, 10) + "…" + " (" + k.length + " chars)",
      hint: /invalid x-api-key/i.test(e.message) ? "Anthropic doesn't recognise this key. Create a new one at console.anthropic.com → API Keys (it starts with sk-ant-api03-) and paste it into Render → Environment." : undefined };
  }
  aiCheckCache = { at: Date.now(), result };
  return result;
}

/* ----------------------------------------------------------------- tags */
const metersBetween = (a, b) => {
  const R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
// Each tag signs its pings with its own device key, derived from TAG_SECRET, so one leaked tag can't sign for others.
const deviceKey = (tagId) => crypto.createHmac("sha256", env.TAG_SECRET).update("tag:" + tagId).digest("hex");
function verifyTag(tagId, raw, sig) {
  if (!env.TAG_SECRET) return true; // development: signatures not checked
  if (typeof sig !== "string" || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const ok = (key) => { const want = crypto.createHmac("sha256", key).update(tagId + "." + raw).digest("hex"); return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want)); };
  return ok(deviceKey(tagId)) || ok(env.TAG_SECRET);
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
/* Every GET answer carries an ETag: a client that already has the same data gets an empty 304 instead of
   the whole thing again. Text answers over 1 KB are gzipped when the browser accepts it. */
const etagOf = (buf) => '"' + crypto.createHash("sha1").update(buf).digest("base64url") + '"';
const TEXTY = /json|text|javascript|svg|xml|manifest/;
function send(res, status, body, headers, pre) {
  const isStr = typeof body === "string" || Buffer.isBuffer(body);
  let buf = Buffer.isBuffer(body) ? body : Buffer.from(isStr ? body : JSON.stringify(body));
  const h = Object.assign({ "Content-Type": isStr ? "text/plain; charset=utf-8" : "application/json", "Cache-Control": "no-store" }, headers || {});
  const req = res.req || { headers: {} };
  if (status === 200 && (req.method === "GET" || req.method === "HEAD")) {
    h.ETag = (pre && pre.etag) || h.ETag || etagOf(buf);
    const inm = String(req.headers["if-none-match"] || "").split(",").map((x) => x.trim().replace(/^W\//, ""));
    if (inm.includes(h.ETag)) { res.writeHead(304, { ETag: h.ETag, "Cache-Control": h["Cache-Control"], Vary: "Accept-Encoding" }); return res.end(); }
  }
  if (buf.length > 1024 && TEXTY.test(h["Content-Type"]) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    buf = (pre && pre.gz) || zlib.gzipSync(buf, { level: 6 });
    h["Content-Encoding"] = "gzip"; h.Vary = "Accept-Encoding";
  }
  res.writeHead(status, h);
  res.end(req.method === "HEAD" ? undefined : buf);
}

/* ----------------------------------------------------------------- photos
   Photos are stored inside the records as small JPEG data URLs. On the way out they're swapped for
   /api/photo/<hash> links that phones download once and cache for good, so the feed stays tiny;
   on the way in, links are swapped back to the stored photo. */
const photoByHash = new Map(), hashByPhoto = new Map();
const PHOTO_LINK = /^(?:[a-z]+:\/\/[^/]+)?\/api\/photo\/([A-Za-z0-9_-]{16,40})$/;
function mapStrings(v, f) {
  if (typeof v === "string") return f(v);
  if (Array.isArray(v)) return v.map((x) => mapStrings(x, f));
  if (isObj(v)) { const o = {}; for (const k of Object.keys(v)) o[k] = mapStrings(v[k], f); return o; }
  return v;
}
const isPhoto = (s) => s.length > 300 && s.startsWith("data:image/");
function photoLink(s) {
  if (!isPhoto(s)) return s;
  let h = hashByPhoto.get(s);
  if (!h) { h = crypto.createHash("sha1").update(s).digest("base64url").slice(0, 22); hashByPhoto.set(s, h); photoByHash.set(h, s); }
  return "/api/photo/" + h;
}
const withPhotoLinks = (v) => mapStrings(v, photoLink);
const withPhotoData = (v) => mapStrings(v, (s) => { const m = PHOTO_LINK.exec(s); if (m && !photoByHash.has(m[1])) indexPhotos(); return m && photoByHash.has(m[1]) ? photoByHash.get(m[1]) : s; });
function indexPhotos() { // rebuild from what's stored (drops photos nobody uses any more)
  photoByHash.clear(); hashByPhoto.clear();
  for (const c of COLLECTIONS) for (const d of Object.values(db[c])) mapStrings(d, photoLink);
}
function servePhoto(res, h) {
  if (!photoByHash.has(h)) indexPhotos();
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(photoByHash.get(h) || "");
  if (!m) return send(res, 404, "not found");
  return send(res, 200, Buffer.from(m[2], "base64"), { "Content-Type": m[1], "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" }, { etag: '"' + h + '"' });
}

/* List answers are cached per person until the data changes, so a poll that finds nothing new costs
   almost nothing (no re-building, no re-hashing, no re-zipping). */
const listCache = new Map();
function sendList(req, res, key, build) {
  let c = listCache.get(key);
  if (!c || c.v !== dbVersion || Date.now() - c.at > 60e3) {
    const buf = Buffer.from(JSON.stringify(withPhotoLinks(build())));
    c = { v: dbVersion, at: Date.now(), buf, etag: etagOf(buf), gz: buf.length > 1024 ? zlib.gzipSync(buf, { level: 6 }) : null };
    if (listCache.size > 5000) listCache.clear();
    listCache.set(key, c);
  }
  return send(res, 200, c.buf, { "Content-Type": "application/json" }, c);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
/* What strangers may see. Owners choose per pet (showPhone / showEmail) and per post (contact.public); otherwise
   people reach them through in-app messages, so scammers can't harvest numbers from the feed. */
function publicPet(p, uid) {
  const c = p.contact || {}, member = !!uid; // people who aren't signed in never get an owner's phone or e-mail
  return Object.assign({}, p, { microchip: undefined, contact: { name: c.name, showPhone: c.showPhone, showEmail: c.showEmail, phone: member && c.showPhone === true ? c.phone : "", email: member && c.showEmail === true ? c.email : "" } });
}
const publicTag = (t) => ({ id: t.id, ownerId: t.ownerId, petId: t.petId, kind: t.kind, activatedAt: t.activatedAt });
function publicPost(p) {
  if (!p.contact) return p;
  const c = p.contact;
  return Object.assign({}, p, { contact: c.public ? c : { public: false, hasPhone: !!c.phone, hasEmail: !!c.email } });
}
function owns(coll, doc, uid) {
  if (!doc) return true;
  if (coll === "profiles") return false; // checked by id
  if (coll === "posts") return doc.authorId === uid;
  if (coll === "notifications") return doc.to === uid;
  return doc.ownerId === uid;
}

async function api(req, res, parts, url) {
  const uid = sessionUid(req);
  const [, coll, id, sub] = parts;
  if (coll === "photo" && id && (req.method === "GET" || req.method === "HEAD")) return servePhoto(res, id);

  if (coll === "auth") {
    if (id === "me" && req.method === "GET") {
      if (!uid) return send(res, 401, { error: "not signed in" });
      const a = accountByUid(uid);
      return send(res, 200, { uid, email: a ? a[0] : "", verified: !!(a && a[1].verified), admin: isAdmin(uid), mail: mailReady() });
    }
    if (req.method !== "POST") return send(res, 405, "method");
    if (id === "logout") {
      const m = /^Bearer\s+(\S+)$/.exec(String(req.headers.authorization || ""));
      if (m) { delete db.sessions[sha(m[1])]; save(); }
      return send(res, 204, "");
    }
    if (limited("auth:" + ipOf(req), 20, 10 * 60e3)) return send(res, 429, { error: "Too many attempts — try again in a few minutes." });
    const b = JSON.parse(await readBody(req) || "{}");
    const email = normEmail(b.email), pw = String(b.password || "");
    if (id === "forgot") {
      // Same answer whether or not the account exists, so this can't be used to find out who has one.
      if (db.accounts[email] && !db.accounts[email].demo) {
        const raw = makeToken("reset", email, 60 * 60e3);
        sendEmail(email, "Reset your TrackMyPet password", `Someone (hopefully you) asked to reset your TrackMyPet password. This link works for one hour:\n\n${publicUrl()}/#reset-${raw}\n\nIf it wasn't you, ignore this e-mail; your password stays the same.`).catch((e) => log("reset mail", e.message));
      }
      return send(res, 200, { ok: true, mail: mailReady() });
    }
    if (id === "reset") {
      if (pw.length < 8) return send(res, 400, { error: "Use at least 8 characters for your password." });
      const who = useToken("reset", b.token);
      if (!who || !db.accounts[who]) return send(res, 400, { error: "This reset link has expired or was already used. Ask for a new one." });
      Object.assign(db.accounts[who], hashPassword(pw), { verified: true }); // the link arrived by e-mail, so the address works
      for (const [k, x] of Object.entries(db.sessions)) if (x.uid === db.accounts[who].uid) delete db.sessions[k]; // sign out everywhere
      const token = newSession(db.accounts[who].uid); save();
      return send(res, 200, { token, uid: db.accounts[who].uid, email: who });
    }
    if (id === "verify") {
      const who = useToken("verify", b.token);
      if (!who || !db.accounts[who]) return send(res, 400, { error: "This confirmation link has expired or was already used." });
      db.accounts[who].verified = true; save();
      return send(res, 200, { ok: true, email: who });
    }
    if (id === "resend-verify") {
      if (!uid) return send(res, 401, { error: "Please log in." });
      const a = accountByUid(uid);
      if (a && !a[1].verified) sendVerify(a[0]).catch((e) => log("verify mail", e.message));
      return send(res, 200, { ok: true, mail: mailReady() });
    }
    if (id === "oauth") {
      const provider = String(b.provider || "");
      if (!OAUTH[provider]) return send(res, 400, { error: "Unknown sign-in provider." });
      let who;
      try { who = await verifyIdToken(provider, b.idToken); }
      catch (e) { log("oauth", provider, e.message); return send(res, e.status || 401, { error: e.status ? e.message : "That sign-in didn't work — try again." }); }
      const field = provider + "Sub";
      let entry = Object.entries(db.accounts).find(([, a]) => a[field] === who.sub);
      let isNew = false;
      if (!entry && db.accounts[who.email]) {
        const a = db.accounts[who.email];
        // An unconfirmed password account with this address may not belong to this person: whoever made it loses the password.
        if (!a.verified) Object.assign(a, hashPassword(crypto.randomBytes(24).toString("hex")));
        a.verified = true;
        entry = [who.email, a];
      }
      if (!entry) {
        isNew = true;
        let newUid = newId();
        const claim = String(b.claimId || "");
        if (/^u_[a-z0-9]{6,}$/.test(claim) && !accountByUid(claim)) newUid = claim;
        db.accounts[who.email] = Object.assign({ uid: newUid, createdAt: Date.now(), verified: true }, hashPassword(crypto.randomBytes(24).toString("hex")));
        const prev = db.profiles[newUid] || {};
        const name = (who.name || String(b.name || "").trim() || who.email.split("@")[0]).slice(0, 60);
        db.profiles[newUid] = Object.assign({ plan: "free", createdAt: Date.now(), alertsSeenAt: Date.now() }, prev, {
          displayName: prev.displayName || name, email: who.email, phone: prev.phone || "", neighborhood: prev.neighborhood || "", zip: prev.zip || "",
        });
        entry = [who.email, db.accounts[who.email]];
      }
      const [acctEmail, acct] = entry;
      acct[field] = who.sub;
      const invite = isNew && b.invite ? redeemInvite(b.invite, acct.uid) : null;
      const token = newSession(acct.uid); save();
      const prof = db.profiles[acct.uid] || {};
      return send(res, isNew ? 201 : 200, { token, uid: acct.uid, email: acctEmail, isNew, needsProfile: !prof.neighborhood, invite });
    }
    if (id === "login") {
      const acct = db.accounts[email];
      if (!acct || !checkPassword(acct, pw)) return send(res, 401, { error: "Wrong e-mail or password." });
      const token = newSession(acct.uid); save();
      return send(res, 200, { token, uid: acct.uid, email });
    }
    if (id === "signup") {
      if (!emailOk(email)) return send(res, 400, { error: "Enter a valid e-mail address." });
      if (pw.length < 8) return send(res, 400, { error: "Use at least 8 characters for your password." });
      if (db.accounts[email]) return send(res, 409, { error: "There's already an account with that e-mail — log in instead." });
      const name = String(b.displayName || "").trim().slice(0, 60);
      if (!name) return send(res, 400, { error: "Enter your name." });
      // Keep pets/posts made earlier as a guest on this device, if that id isn't someone's account.
      let newUid = newId();
      const claim = String(b.claimId || "");
      if (/^u_[a-z0-9]{6,}$/.test(claim) && !accountByUid(claim)) newUid = claim;
      db.accounts[email] = Object.assign({ uid: newUid, createdAt: Date.now() }, hashPassword(pw));
      const prev = db.profiles[newUid] || {};
      db.profiles[newUid] = Object.assign({ plan: "free", createdAt: Date.now(), alertsSeenAt: Date.now() }, prev, {
        displayName: name, email, phone: String(b.phone || prev.phone || "").slice(0, 40),
        neighborhood: String(b.neighborhood || prev.neighborhood || "").slice(0, 80), zip: String(b.zip || prev.zip || "").slice(0, 12),
      });
      const invite = b.invite ? redeemInvite(b.invite, newUid) : null;
      const token = newSession(newUid); save();
      sendVerify(email).catch((e) => log("verify mail", e.message));
      return send(res, 201, { token, uid: newUid, email, invite });
    }
    return send(res, 404, "not found");
  }

  if (coll === "health") return send(res, 200, { ok: true, storage: store.kind, encrypted: !!DATA_KEY, persistent: store.kind === "postgres" || !(env.RENDER || env.RAILWAY_ENVIRONMENT) || /^\/var\/data\//.test(env.DATA_FILE || ""), demoLogin: db.accounts[DEMO_EMAIL] ? DEMO_EMAIL : "", profiles: Object.keys(db.profiles).length, pets: Object.keys(db.pets).length, posts: Object.keys(db.posts).length });
  if (coll === "ai") {
    if (id === "status" && req.method === "GET") return send(res, 200, { enabled: !!env.ANTHROPIC_API_KEY });
    if (id === "check" && req.method === "GET") return send(res, 200, await aiCheck());
    if (req.method !== "POST") return send(res, 405, "method");
    if (!env.ANTHROPIC_API_KEY) return send(res, 503, { error: "AI not configured" });
    // Your API key pays for this: signed-in users only, rate-limited, and only the app's own two pet-photo prompts.
    if (!uid) return send(res, 401, { error: "Please log in to use photo matching." });
    // ~4 requests per photo search: 150/hour is ~35 searches. Admins (you, testing) aren't limited.
    if (!isAdmin(uid) && (limited("ai:" + uid, 150, 60 * 60e3) || limited("ai-ip:" + ipOf(req), 400, 60 * 60e3))) return send(res, 429, { error: "Photo matching limit reached — try again in an hour." });
    const { prompt, images } = withPhotoData(JSON.parse(await readBody(req)));
    const p = String(prompt || "");
    if (p.length > 6000 || !/^You (are helping a lost-and-found pet service|compare animal photos for a lost-and-found pet service)/.test(p) || (images || []).length > 10)
      return send(res, 400, { error: "Unsupported AI request." });
    try { return send(res, 200, { text: await claude(String(prompt || ""), images) }); }
    catch (e) { console.error("ai", e.message); alertAdminsAi(e.message); return send(res, 502, { error: e.message }); }
  }
  if (coll === "tags" && sub === "status" && req.method === "GET") {
    const tid = String(id || "").toUpperCase();
    const ok = TAG_ID.test(tid);
    return send(res, 200, { id: tid, valid: ok, claimed: !!db.tags[tid], mine: !!(uid && db.tags[tid] && db.tags[tid].ownerId === uid), fromBatch: !!db.tagstock[tid], retired: !!(db.tagstock[tid] && db.tagstock[tid].retired && !db.tags[tid]) });
  }
  if (coll === "tags" && sub === "key" && req.method === "GET") {
    const tag = db.tags[id];
    if (!uid || !tag || tag.ownerId !== uid) return send(res, 404, "not found");
    return send(res, 200, { tagId: id, deviceKey: env.TAG_SECRET ? deviceKey(id) : "", signed: !!env.TAG_SECRET, host: publicUrl().replace(/^https?:\/\//, "") });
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
    if (!uid) return send(res, 401, "sign in required");
    for (const c of COLLECTIONS) for (const [id, d] of Object.entries(db[c])) {
      if ((c === "profiles" && id === uid) || d.ownerId === uid || d.authorId === uid || (c === "notifications" && (d.to === uid || d.from === uid))) delete db[c][id];
    }
    for (const [k, a] of Object.entries(db.accounts)) if (a.uid === uid) delete db.accounts[k];
    for (const [k, x] of Object.entries(db.sessions)) if (x.uid === uid) delete db.sessions[k];
    for (const [k, x] of Object.entries(db.pushsubs)) if (x.uid === uid) delete db.pushsubs[k];
    save(); log("account deleted", uid);
    return send(res, 204, "");
  }
  if (coll === "push") {
    if (!uid) return send(res, 401, { error: "Please log in." });
    const b = JSON.parse(await readBody(req) || "{}");
    const sub = b.subscription || {};
    if (!sub.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return send(res, 400, { error: "bad subscription" });
    const k = sha(sub.endpoint);
    if (req.method === "POST") { db.pushsubs[k] = { uid, sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, ua: String(req.headers["user-agent"] || "").slice(0, 120), at: Date.now() }; save(); return send(res, 201, { ok: true }); }
    if (req.method === "DELETE") { delete db.pushsubs[k]; save(); return send(res, 204, ""); }
    return send(res, 405, "method");
  }
  if (coll === "geocode" && req.method === "GET") {
    if (!uid) return send(res, 401, { error: "Please log in." });
    if (limited("geo:" + uid, 30, 10 * 60e3)) return send(res, 429, { error: "Too many look-ups — drop the pin by hand." });
    const g = await geocode(url.searchParams.get("q"));
    return g ? send(res, 200, g) : send(res, 404, { error: "Couldn't find that place — drop the pin by hand." });
  }
  if (coll === "invites" && id && req.method === "GET") {
    const inv = db.invites[String(id).toUpperCase()];
    return send(res, 200, { status: inviteStatus(inv), freeTag: inviteStatus(inv) === "open" });
  }
  if (coll === "admin" && id === "invite" && req.method === "POST") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const b = JSON.parse(await readBody(req) || "{}");
    let code; do { code = newInviteCode(); } while (db.invites[code]);
    db.invites[code] = { createdBy: uid, at: Date.now(), note: String(b.note || "").trim().slice(0, 120), expiresAt: Date.now() + INVITE_DAYS * 864e5 };
    save();
    return send(res, 201, { code, url: `${publicUrl()}/i/${code}`, expiresAt: db.invites[code].expiresAt });
  }
  if (coll === "admin" && id === "invites" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    return send(res, 200, Object.entries(db.invites).map(([code, x]) => {
      const who = x.usedBy && db.profiles[x.usedBy];
      return { code, url: `${publicUrl()}/i/${code}`, note: x.note, at: x.at, expiresAt: x.expiresAt, status: inviteStatus(x), tagId: x.tagId || "",
        tagActivated: !!(x.tagId && db.tags[x.tagId]), usedAt: x.usedAt || null,
        name: who ? who.displayName || "" : "", email: x.usedBy ? (accountByUid(x.usedBy) || [""])[0] : "", neighborhood: who ? who.neighborhood || "" : "" };
    }).sort((a, b) => b.at - a.at));
  }
  if (coll === "admin" && id === "stats" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    return send(res, 200, adminStats());
  }
  if (coll === "admin" && id === "waitlist" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    return send(res, 200, Object.entries(db.profiles).filter(([, p]) => p.premiumWaitlist || p.tagWaitlist).map(([u, p]) => ({ name: p.displayName || "", email: (accountByUid(u) || [""])[0] || p.email || "", neighborhood: p.neighborhood || "", premium: !!p.premiumWaitlist, tag: !!p.tagWaitlist, at: Math.max(p.premiumWaitlist || 0, p.tagWaitlist || 0) })).sort((a, b) => b.at - a.at));
  }
  if (coll === "admin" && id === "tag-batch" && req.method === "POST") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const b = JSON.parse(await readBody(req) || "{}");
    const n = Math.max(1, Math.min(2000, parseInt(b.count, 10) || 0));
    const label = String(b.label || "").trim().slice(0, 60) || "Batch " + new Date().toISOString().slice(0, 10);
    const batch = newId(), ids = [];
    while (ids.length < n) { const t = newTagId(); if (!db.tags[t] && !db.tagstock[t] && !ids.includes(t)) ids.push(t); }
    ids.forEach((t) => (db.tagstock[t] = { batch, label, at: Date.now() }));
    save(); log("tag batch", label, n);
    const base = publicUrl();
    const csv = "tag_id,qr_url\n" + ids.map((t) => `${t},${base}/t/${t}`).join("\n") + "\n";
    return send(res, 201, csv, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="trackmypet-tags-${label.replace(/[^A-Za-z0-9-]+/g, "-")}.csv"` });
  }
  if (coll === "admin" && id === "tag-batches" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const by = {};
    for (const [t, x] of Object.entries(db.tagstock)) { if (x.retired) continue; const g = (by[x.batch] = by[x.batch] || { batch: x.batch, label: x.label, at: x.at, count: 0, claimed: 0, ids: [] }); g.count++; g.ids.push(t); if (db.tags[t]) g.claimed++; }
    return send(res, 200, Object.values(by).sort((a, b) => b.at - a.at));
  }
  if (coll === "admin" && id === "tag-batch" && req.method === "DELETE") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const which = url.searchParams.get("batch");
    let removed = 0, kept = 0;
    for (const [t, x] of Object.entries(db.tagstock)) {
      if ((which !== "*" && x.batch !== which) || x.retired) continue; // "*" = every batch
      if (db.tags[t]) { kept++; continue; }           // in use: never touched
      x.retired = Date.now(); removed++;            // kept as a record so a stray printed copy can't be linked
    }
    if (!removed && !kept && which !== "*") return send(res, 404, { error: "Batch not found." });
    save(); log("tag batch retired", which, removed, "unused,", kept, "kept");
    return send(res, 200, { removed, kept });
  }
  if (coll === "admin" && id === "tag-batch" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const which = url.searchParams.get("batch"), base = publicUrl();
    const ids = Object.entries(db.tagstock).filter(([, x]) => x.batch === which && !x.retired).map(([t]) => t).sort();
    if (!ids.length) return send(res, 404, "not found");
    return send(res, 200, "tag_id,qr_url\n" + ids.map((t) => `${t},${base}/t/${t}`).join("\n") + "\n", { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="trackmypet-tags-${which}.csv"` });
  }
  if (coll === "admin" && id === "mail-test" && req.method === "POST") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    const a = accountByUid(uid), to = a ? a[0] : "";
    const info = { to, from: mailFrom().full, provider: env.RESEND_API_KEY ? "Resend" : env.SENDGRID_API_KEY ? "SendGrid" : "none" };
    if (info.provider === "none") return send(res, 200, Object.assign(info, { ok: false, error: "No e-mail service set: add RESEND_API_KEY on Render." }));
    try { await sendEmail(to, "TrackMyPet test e-mail", `This is a test from ${publicUrl()}.\nIf you're reading it, e-mail works.`); return send(res, 200, Object.assign(info, { ok: true })); }
    catch (e) { return send(res, 200, Object.assign(info, { ok: false, error: e.message })); }
  }
  if (coll === "admin" && id === "backup" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    return send(res, 200, JSON.stringify(backupSnapshot()), { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="trackmypet-backup-${new Date().toISOString().slice(0, 10)}.json"` });
  }
  if (coll === "reports") {
    if (!uid) return send(res, 401, { error: "Please log in." });
    if (req.method === "POST" && !id) {
      if (limited("report:" + uid, 20, 60 * 60e3)) return send(res, 429, { error: "Too many reports — try again later." });
      const b = JSON.parse(await readBody(req) || "{}");
      const post = db.posts[b.postId];
      if (!post) return send(res, 404, { error: "Post not found." });
      const key = b.postId + ":" + uid;
      db.reports[key] = { postId: b.postId, by: uid, reason: String(b.reason || "other").slice(0, 40), note: String(b.note || "").slice(0, 500), at: Date.now() };
      const count = new Set(Object.values(db.reports).filter((r) => r.postId === b.postId).map((r) => r.by)).size;
      if (count >= 3 && !post.hidden) { post.hidden = "reports"; log("post auto-hidden after reports", b.postId); }
      save();
      const admins = String(env.ADMIN_EMAILS || env.SUPPORT_EMAIL || "").split(",").map((x) => x.trim()).filter(Boolean);
      admins.forEach((a) => sendEmail(a, `Post reported (${count}): ${post.petName || post.type}`, `Reason: ${db.reports[key].reason}\n${db.reports[key].note}\n\nReview: ${publicUrl()}/#admin`).catch(() => {}));
      return send(res, 201, { ok: true, hidden: !!post.hidden });
    }
    if (req.method === "GET" && !id) {
      if (!isAdmin(uid)) return send(res, 403, "forbidden");
      const by = {};
      for (const r of Object.values(db.reports)) (by[r.postId] = by[r.postId] || []).push(r);
      const rows = Object.entries(by).map(([postId, rs]) => ({ postId, post: db.posts[postId] ? Object.assign({ id: postId }, db.posts[postId], { photo: undefined }) : null, reports: rs.sort((a, b) => b.at - a.at) }))
        .concat(Object.entries(db.posts).filter(([pid, p]) => p.hidden && !by[pid]).map(([postId, p]) => ({ postId, post: Object.assign({ id: postId }, p, { photo: undefined }), reports: [] })));
      return send(res, 200, rows.sort((a, b) => (b.reports[0] ? b.reports[0].at : 0) - (a.reports[0] ? a.reports[0].at : 0)));
    }
    if (req.method === "POST" && id) {  // admin decision: hide | restore | delete
      if (!isAdmin(uid)) return send(res, 403, "forbidden");
      const b = JSON.parse(await readBody(req) || "{}"), post = db.posts[id];
      const clear = () => { for (const k of Object.keys(db.reports)) if (db.reports[k].postId === id) delete db.reports[k]; };
      if (b.action === "delete") { delete db.posts[id]; clear(); }
      else if (post && b.action === "hide") post.hidden = "admin";
      else if (post && b.action === "restore") { delete post.hidden; clear(); }
      else return send(res, 400, "bad action");
      save(); return send(res, 200, { ok: true });
    }
    return send(res, 405, "method");
  }
  if (coll === "feedback" && req.method === "POST") {
    if (limited("fb:" + ipOf(req), 10, 60 * 60e3)) return send(res, 429, { error: "Thanks — that's plenty for now. Try again later." });
    const b = JSON.parse(await readBody(req) || "{}");
    const text = String(b.text || "").trim().slice(0, 4000);
    if (!text) return send(res, 400, { error: "Write a few words first." });
    const a = uid && accountByUid(uid);
    const fb = { text, kind: String(b.kind || "idea").slice(0, 20), page: String(b.page || "").slice(0, 80), ua: String(req.headers["user-agent"] || "").slice(0, 200), uid: uid || "", email: a ? a[0] : String(b.email || "").slice(0, 120), at: Date.now() };
    db.feedback[newId()] = fb; save();
    const to = env.SUPPORT_EMAIL || String(env.ADMIN_EMAILS || "").split(",")[0];
    if (to) sendEmail(to, `TrackMyPet feedback (${fb.kind})`, `${text}\n\nFrom: ${fb.email || "anonymous"}\nPage: ${fb.page}\nDevice: ${fb.ua}`).catch(() => {});
    return send(res, 201, { ok: true });
  }
  if (coll === "feedback" && req.method === "GET") {
    if (!uid || !isAdmin(uid)) return send(res, 403, "forbidden");
    return send(res, 200, Object.values(db.feedback).sort((a, b) => b.at - a.at).slice(0, 200));
  }
  // Signed out, the one thing you can do is report a found pet.
  if (coll === "guest-found" && !id && req.method === "POST") {
    if (limited("gfound:" + ipOf(req), 3, 60 * 60e3)) return send(res, 429, { error: "Too many reports from here — try again later, or create a free account." });
    const b = withPhotoData(JSON.parse(await readBody(req) || "{}"));
    const species = ["dog", "cat", "bird", "rabbit", "other"].includes(b.species) ? b.species : "other";
    const where = String(b.where || "").trim().slice(0, 200), description = String(b.description || "").trim().slice(0, 300);
    const phone = String(b.phone || "").trim().slice(0, 40), email = normEmail(b.email).slice(0, 120);
    const photo = /^data:image\/(jpeg|png|webp);base64,/.test(b.photo || "") && String(b.photo).length < 600000 ? b.photo : "";
    if (!where) return send(res, 400, { error: "Tell us where you found the pet." });
    if (!photo && !description) return send(res, 400, { error: "Add a photo or describe the pet." });
    if (!(email && emailOk(email)) && phone.replace(/\D/g, "").length < 7) return send(res, 400, { error: "Leave a phone number or e-mail so the owner can reach you. It's never shown publicly." });
    const pid = newId(), gid = "g_" + newId();
    db.guestfinders[gid] = { email: emailOk(email) ? email : "", phone, where, postId: pid, at: Date.now() };
    const post = { type: "found", guest: true, authorId: gid, authorName: "A neighbour", species, description, text: `Pet is ${["with me", "seen only", "at shelter/vet"].includes(b.custody) ? b.custody : "with me"}.`,
      where, when: new Date().toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles" }), neighborhood: String(b.neighborhood || "").slice(0, 80), zip: String(b.zip || "").slice(0, 12),
      photo, contact: { public: false, hasPhone: !!phone, hasEmail: !!email }, comments: [], status: "open", createdAt: Date.now() };
    const lat = Number(b.lat), lng = Number(b.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { post.lat = lat; post.lng = lng; }
    db.posts[pid] = post; save();
    fanOutArea(Object.assign({ id: pid }, post));
    if (post.where && typeof post.lat !== "number") geocodeMissing().catch(() => {});
    if (db.guestfinders[gid].email) sendEmail(db.guestfinders[gid].email, "Your found-pet report is live", `Thank you for helping! Your report is on TrackMyPet: ${publicUrl()}/p/${pid}\n\nIf an owner recognises the pet, their message comes to you by e-mail${phone ? " or text" : ""}. Your contact details are never shown publicly.\n\nCreate a free account any time to run photo matching and alert owners straight away: ${publicUrl()}/#signup`).catch(() => {});
    return send(res, 201, { id: pid });
  }
  if (!COLLECTIONS.includes(coll)) return send(res, 404, "not found");
  // Guests may only message an owner (QR tag scan / "I found your pet"); everything else needs an account.
  if (req.method !== "GET" && !uid) {
    if (!(coll === "notifications" && !id && req.method === "POST")) return send(res, 401, { error: "Please log in." });
    if (limited("guest:" + ipOf(req), 15, 60 * 60e3)) return send(res, 429, { error: "Too many messages — try again later." });
    const doc = JSON.parse(await readBody(req) || "{}");
    if (!isObj(doc) || !db.profiles[doc.to] || !["qr", "found", "sighting"].includes(doc.kind)) return send(res, 400, "invalid message");
    const clean = { to: doc.to, kind: doc.kind, title: String(doc.title || "").slice(0, 160), body: String(doc.body || "").slice(0, 1000), petId: String(doc.petId || ""), postId: String(doc.postId || ""),
      fromName: String(doc.fromName || "Finder").slice(0, 60), fromPhone: String(doc.fromPhone || "").slice(0, 40), fromEmail: String(doc.fromEmail || "").slice(0, 120), from: "guest" };
    return send(res, 201, { id: addNotification(clean) });
  }

  if (!id) {
    if (req.method === "GET") return sendList(req, res, coll + "|" + (uid || ""), () => {
      let rows = list(coll);
      if (coll === "notifications") rows = uid ? rows.filter((n) => n.to === uid) : [];
      if (coll === "profiles") rows = rows.map((p) => ({ id: p.id, displayName: p.displayName, neighborhood: p.neighborhood, zip: p.zip, plan: p.plan, createdAt: p.createdAt, alertsSeenAt: p.id === uid ? p.alertsSeenAt : undefined, premiumWaitlist: p.id === uid ? p.premiumWaitlist : undefined, tagWaitlist: p.id === uid ? p.tagWaitlist : undefined, blocked: p.id === uid ? p.blocked : undefined, freeTag: p.id === uid ? p.freeTag : undefined, proRole: p.proRole || undefined, onWalk: p.id === uid ? p.onWalk : undefined, email: p.id === uid ? p.email : undefined, phone: p.id === uid ? p.phone : undefined, sample: p.sample }));
      if (coll === "pets") rows = rows.map((p) => (p.ownerId === uid ? p : publicPet(p, uid)));
      if (coll === "posts") rows = rows.map((p) => (p.authorId === uid ? p : publicPost(p)));
      if (coll === "tags") rows = rows.map((t) => (t.ownerId === uid ? t : publicTag(t)));
      if (coll === "posts") rows = rows.filter((p) => !p.hidden || p.authorId === uid || (uid && isAdmin(uid))).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 300);
      return rows;
    });
    if (req.method === "POST") {
      const doc = withPhotoData(JSON.parse(await readBody(req)));
      if (!isObj(doc)) return send(res, 400, "object body required");
      if (coll === "notifications") { const nid = addNotification(Object.assign(doc, { from: uid })); return send(res, 201, { id: nid }); }
      if (coll === "posts" && env.MAIL_FROM && (env.REQUIRE_VERIFIED || "1") !== "0") {
        const a = accountByUid(uid);
        if (a && !a[1].verified && !a[1].demo) return send(res, 403, { error: "Please confirm your e-mail first. Tap the link we sent you (or “Send it again” at the top of the Paw Feed).", code: "verify" });
      }
      const nid = newId();
      if (coll === "posts") doc.authorId = uid;
      if (coll === "posts" && !(Math.abs(doc.lat) <= 90 && Math.abs(doc.lng) <= 180 && typeof doc.lat === "number" && typeof doc.lng === "number")) { delete doc.lat; delete doc.lng; }
      if (coll === "pets" || coll === "tags") doc.ownerId = uid;
      db[coll][nid] = doc; save();
      if (coll === "posts") { fanOutArea(Object.assign({ id: nid }, doc)); fanOutWalkers(doc); if (doc.where && typeof doc.lat !== "number") geocodeMissing().catch(() => {}); }
      return send(res, 201, { id: nid });
    }
    return send(res, 405, "method");
  }

  const cur = db[coll][id];
  if (req.method === "GET") {
    if (!cur) return send(res, 404, "not found");
    if (coll === "notifications" && cur.to !== uid) return send(res, 404, "not found");
    if (coll === "posts" && cur.hidden && cur.authorId !== uid && !(uid && isAdmin(uid))) return send(res, 404, "not found");
    if (coll === "profiles" && id !== uid) return send(res, 200, { id, displayName: cur.displayName, neighborhood: cur.neighborhood, zip: cur.zip, plan: cur.plan });
    if (coll === "pets" && cur.ownerId !== uid) return send(res, 200, withPhotoLinks(Object.assign({ id }, publicPet(cur, uid))));
    if (coll === "tags" && cur.ownerId !== uid) return send(res, 200, withPhotoLinks(Object.assign({ id }, publicTag(cur))));
    if (coll === "posts" && cur.authorId !== uid) return send(res, 200, withPhotoLinks(Object.assign({ id }, publicPost(cur))));
    return send(res, 200, withPhotoLinks(Object.assign({ id }, cur)));
  }
  if (req.method === "DELETE") {
    if (coll === "profiles" ? id !== uid : !owns(coll, cur, uid)) return send(res, 403, "forbidden");
    delete db[coll][id]; save(); return send(res, 204, "");
  }
  const body = withPhotoData(JSON.parse(await readBody(req)));
  if (!isObj(body)) return send(res, 400, "object body required");
  if (coll === "profiles" && id !== uid) return send(res, 403, "forbidden");
  if (coll === "posts") delete body.hidden;
  if (coll === "profiles") {
    delete body.freeTag; if (req.method === "PUT" && cur && cur.freeTag) body.freeTag = cur.freeTag; // set only by an invite
    if ("proRole" in body && !["", "walker", "sitter", "trainer"].includes(body.proRole)) delete body.proRole;
    if ("onWalk" in body) { const w = cleanWalk(body.onWalk); if (w === undefined) delete body.onWalk; else body.onWalk = w; }
  }
  if (coll !== "profiles" && cur && !owns(coll, cur, uid)) {
    // Neighbours may add comments to a post and record scans on a tag; nothing else.
    const allowed = coll === "posts" ? ["comments"] : coll === "tags" ? ["scans"] : [];
    if (req.method !== "PATCH" || Object.keys(body).some((k) => !allowed.includes(k))) return send(res, 403, "forbidden");
  }
  if (req.method === "PUT") {
    if (coll === "tags" && cur && cur.ownerId !== uid) return send(res, 403, "tag registered to another account");
    if (coll === "tags" && !cur && !TAG_ID.test(id) && !/^[A-Za-z0-9-]{6,20}$/.test(id)) return send(res, 400, { error: "That isn't a TrackMyPet tag ID." });
    if (coll === "tags" && !cur && db.tagstock[id] && db.tagstock[id].retired) return send(res, 410, { error: "This tag ID was cancelled and can't be linked. Ask for a new tag." });
    if (coll === "tags" && !cur && db.tagstock[id]) { db.tagstock[id].claimedAt = Date.now(); db.tagstock[id].by = uid; }
    if (coll === "pets" || coll === "tags") body.ownerId = uid;
    if (coll === "posts") { body.authorId = uid; if (cur && cur.hidden) body.hidden = cur.hidden; }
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

/* /p/<postId>: a share link. Link-preview robots (Facebook, Nextdoor, WhatsApp, X, iMessage) don't run
   the app, so this page carries Open Graph tags with the pet's photo; people are sent on to the post. */
function htmlEsc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }
function postPhoto(post) {
  const pet = post.petId && db.pets[post.petId];
  return post.photo || (pet && (pet.photos || [])[0]) || "";
}
function sharePage(req, res, postId, wantPhoto) {
  const post = db.posts[postId];
  if (!post || post.hidden) { res.writeHead(302, { Location: "/" }); return res.end(); }
  if (wantPhoto) {
    const m = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/.exec(postPhoto(post));
    if (!m) { res.writeHead(302, { Location: "/logo-mark.png" }); return res.end(); }
    res.writeHead(200, { "Content-Type": m[1], "Cache-Control": "public, max-age=3600" });
    return res.end(Buffer.from(m[2], "base64"));
  }
  const base = (publicUrl() || ("https://" + (req.headers.host || "localhost"))).replace(/\/$/, "");
  const sp = (post.species || "pet").toUpperCase(), where = post.where || post.neighborhood || "";
  const title = post.status === "reunited" ? `${post.petName || "This pet"} is home!`
    : post.type === "lost" ? `LOST ${sp}: ${post.petName || ""}${where ? " — " + where : ""}`
    : post.type === "found" ? `FOUND ${sp}${where ? " near " + where : ""}`
    : post.type === "sighting" ? `Pet sighting${where ? " near " + where : ""}` : "TrackMyPet";
  const desc = String(post.text || post.description || "Lost & found pets in your neighbourhood.").slice(0, 200) + (post.reward ? ` Reward: ${post.reward}.` : "");
  const img = postPhoto(post) ? `${base}/p/${encodeURIComponent(postId)}/photo` : `${base}/logo-horizontal.png`;
  const dest = `/#post-${encodeURIComponent(postId)}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEsc(title)} · TrackMyPet</title>
<meta property="og:type" content="article"><meta property="og:site_name" content="TrackMyPet">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:image" content="${htmlEsc(img)}"><meta property="og:url" content="${htmlEsc(base + "/p/" + encodeURIComponent(postId))}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${htmlEsc(title)}"><meta name="twitter:description" content="${htmlEsc(desc)}"><meta name="twitter:image" content="${htmlEsc(img)}">
<meta http-equiv="refresh" content="0;url=${htmlEsc(dest)}"></head>
<body><p><a href="${htmlEsc(dest)}">${htmlEsc(title)} — open on TrackMyPet</a></p><script>location.replace(${JSON.stringify(dest)})</script></body></html>`;
  return send(res, 200, html, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
}

/* /i/<code>: an invite link. Shows a preview card when pasted on Nextdoor or Facebook, then opens the join page. */
function invitePage(req, res, code) {
  const c = String(code).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  const base = (publicUrl() || ("https://" + (req.headers.host || "localhost"))).replace(/\/$/, "");
  const title = "Lost your pet? Alert your neighbours on TrackMyPet";
  const desc = "Free lost-pet alert to everyone nearby, photo matching, and a printable flyer. Sign up with this link for a free QR collar tag.";
  const dest = `/#join-${c}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEsc(title)}</title><meta property="og:type" content="website"><meta property="og:site_name" content="TrackMyPet">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}"><meta property="og:image" content="${htmlEsc(base + "/logo-horizontal.png")}">
<meta property="og:url" content="${htmlEsc(base + "/i/" + c)}"><meta name="twitter:card" content="summary_large_image"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${htmlEsc(dest)}"></head><body><p><a href="${htmlEsc(dest)}">${htmlEsc(title)}</a></p><script>location.replace(${JSON.stringify(dest)})</script></body></html>`;
  return send(res, 200, html, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
}

const staticCache = new Map();
function serveStatic(req, res, pathname) {
  if (pathname === "/config.js") {
    return send(res, 200, `window.TMP_CONFIG = ${JSON.stringify({ publicUrl: env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || (env.RAILWAY_PUBLIC_DOMAIN ? "https://" + env.RAILWAY_PUBLIC_DOMAIN : ""), stripePaymentLink: env.STRIPE_PAYMENT_LINK || "", premiumLive: env.PREMIUM_LIVE === "1", googleClientId: env.GOOGLE_CLIENT_ID || "", appleClientId: env.APPLE_CLIENT_ID || "", vapidKey: (vapid() || {}).publicKey || "" }).replace(/</g, "\\u003c")};`, { "Content-Type": "text/javascript; charset=utf-8" });
  }
  let file = path.normalize(path.join(ROOT, decodeURIComponent(pathname === "/" ? "/index.html" : pathname)));
  if (!file.startsWith(ROOT)) return send(res, 403, "forbidden");
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(ROOT, "index.html");
    const type = TYPES[path.extname(file)] || "application/octet-stream";
    const headers = { "Content-Type": type, "Cache-Control": /vendor\//.test(file) ? "public, max-age=604800" : "no-cache" };
    const hit = staticCache.get(file);
    if (hit && st && hit.mtime === +st.mtime) return send(res, 200, hit.buf, headers, hit);
    fs.readFile(file, (e2, buf) => {
      if (e2) return send(res, 404, "not found");
      const c = { mtime: st ? +st.mtime : 0, buf, etag: etagOf(buf), gz: buf.length > 1024 && TEXTY.test(type) ? zlib.gzipSync(buf, { level: 9 }) : null };
      if (!err && st.isFile()) staticCache.set(file, c);
      send(res, 200, buf, headers, c);
    });
  });
}

const APP_ORIGINS = ["capacitor://localhost", "ionic://localhost", "http://localhost", "https://localhost"].concat((env.CORS_ORIGINS || "").split(",").map((x) => x.trim()).filter(Boolean));
const server = http.createServer(async (req, res) => {
  await ready;
  const url = new URL(req.url, "http://x");
  const origin = req.headers.origin;
  if (origin && APP_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const parts = url.pathname.split("/").filter(Boolean);
  try {
    if (parts[0] === "api") return await api(req, res, parts, url);
    if (parts[0] === "p" && parts[1]) return sharePage(req, res, parts[1], parts[2] === "photo");
    if (parts[0] === "i" && parts[1]) return invitePage(req, res, parts[1]);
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
if (require.main === module) {
  setInterval(indexPhotos, 3600e3).unref();
  ready.then(() => server.listen(PORT, () => log(`TrackMyPet on http://localhost:${PORT}`)))
    .catch((e) => { log("startup failed:", e.message); process.exit(1); });
  const stop = () => flushNow().catch(() => {}).finally(() => process.exit(0));
  process.on("SIGTERM", stop); process.on("SIGINT", stop);
}
module.exports = { server, ready, flushNow, get db() { return db; }, tagPing, writeBackup, geocodeMissing, BACKUP_DIR, jwksCache };
