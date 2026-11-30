// Run: node --test server/
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const os = require("node:os");
const path = require("node:path");

process.env.DATA_FILE = path.join(os.tmpdir(), "tmp-test-" + Date.now() + ".json");
delete process.env.TAG_SECRET;
const { server } = require("./server.js");

let base;
test.before(() => new Promise((r) => server.listen(0, () => { base = "http://127.0.0.1:" + server.address().port; r(); })));
test.after(() => server.close());

const call = async (method, p, body, uid) => {
  const r = await fetch(base + p, { method, redirect: "manual", headers: Object.assign({ "Content-Type": "application/json" }, uid ? { "X-User-Id": uid } : {}), body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) { /* text */ }
  return { status: r.status, body: j, text: t, headers: r.headers };
};

test("serves the app shell and runtime config", async () => {
  const r = await call("GET", "/");
  assert.equal(r.status, 200);
  assert.match(r.text, /TrackMyPet/);
  const c = await call("GET", "/config.js");
  assert.match(c.text, /TMP_CONFIG/);
});

test("pet CRUD with ownership", async () => {
  const c = await call("POST", "/api/pets", { name: "Biscuit", species: "dog", ownerId: "spoofed" }, "alice");
  assert.equal(c.status, 201);
  const id = c.body.id;
  const all = await call("GET", "/api/pets");
  const pet = all.body.find((p) => p.id === id);
  assert.equal(pet.ownerId, "alice", "server sets owner from the caller");
  assert.equal((await call("PATCH", "/api/pets/" + id, { name: "Hacked" }, "mallory")).status, 403);
  assert.equal((await call("PATCH", "/api/pets/" + id, { status: "lost" }, "alice")).status, 200);
  assert.equal((await call("DELETE", "/api/pets/" + id, null, "mallory")).status, 403);
});

test("neighbours can comment on posts but not edit them", async () => {
  const c = await call("POST", "/api/posts", { type: "lost", text: "Help", zip: "98101", createdAt: Date.now() }, "alice");
  const id = c.body.id;
  assert.equal((await call("PATCH", "/api/posts/" + id, { comments: [{ text: "Saw her" }] }, "bob")).status, 200);
  assert.equal((await call("PATCH", "/api/posts/" + id, { text: "spam" }, "bob")).status, 403);
});

test("notifications are filtered to the recipient", async () => {
  await call("POST", "/api/notifications", { to: "alice", title: "Sighting" }, "bob");
  const mine = await call("GET", "/api/notifications?to=alice");
  assert.ok(mine.body.some((n) => n.title === "Sighting" && n.from === "bob"));
  const other = await call("GET", "/api/notifications?to=carol");
  assert.equal(other.body.length, 0);
});

test("tag pings update location and fire a safe-zone alert once", async () => {
  const pet = await call("POST", "/api/pets", { name: "Rocky", species: "dog" }, "dana");
  await call("PUT", "/api/tags/TMP-TEST-0001", { petId: pet.body.id, safeZone: { lat: 47.62, lng: -122.35, radius: 100 }, history: [] }, "dana");
  const inside = await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.6201, lng: -122.3501, battery: 90 });
  assert.equal(inside.status, 200);
  assert.equal(inside.body.intervalSec, 120);
  await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.625, lng: -122.35, battery: 89 });
  await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.626, lng: -122.35, battery: 88 });
  const n = await call("GET", "/api/notifications?to=dana");
  assert.equal(n.body.filter((x) => x.kind === "zone").length, 1);
  await call("PATCH", "/api/tags/TMP-TEST-0001", { lostMode: true }, "dana");
  const lost = await call("POST", "/api/tags/TMP-TEST-0001/ping", { lat: 47.627, lng: -122.35 });
  assert.equal(lost.body.intervalSec, 10);
  assert.equal((await call("PUT", "/api/tags/TMP-TEST-0001", { petId: "x" }, "eve")).status, 403, "cannot steal a registered tag");
});

test("QR scan URL alerts the owner and redirects to the scan page", async () => {
  const r = await call("GET", "/t/TMP-TEST-0001");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/#scan-TMP-TEST-0001");
  const n = await call("GET", "/api/notifications?to=dana");
  assert.ok(n.body.some((x) => x.kind === "qr"));
});

test("AI endpoint reports when it is not configured", async () => {
  const s = await call("GET", "/api/ai/status");
  assert.equal(typeof s.body.enabled, "boolean");
});

test("CORS lets the iPhone app call the API", async () => {
  const r = await fetch(base + "/api/pets", { method: "OPTIONS", headers: { Origin: "capacitor://localhost", "Access-Control-Request-Method": "POST" } });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get("access-control-allow-origin"), "capacitor://localhost");
  const other = await fetch(base + "/api/pets", { headers: { Origin: "https://evil.example" } });
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});

test("account deletion removes the user's data", async () => {
  await call("PUT", "/api/profiles/zed", { displayName: "Zed", pushTokens: ["abc"] }, "zed");
  const pet = await call("POST", "/api/pets", { name: "Zoom", species: "dog" }, "zed");
  await call("POST", "/api/posts", { type: "general", text: "hi" }, "zed");
  await call("POST", "/api/notifications", { to: "zed", title: "x" }, "amy");
  assert.equal((await call("DELETE", "/api/account", null, "zed")).status, 204);
  assert.equal((await call("GET", "/api/pets/" + pet.body.id)).status, 404);
  assert.ok(!(await call("GET", "/api/posts")).body.some((p) => p.authorId === "zed"));
  assert.equal((await call("GET", "/api/notifications?to=zed")).body.length, 0);
  assert.equal((await call("GET", "/api/profiles/zed")).status, 404);
});
