#!/usr/bin/env node
/*
 * Rough load test.  Starts a throw-away server, fills it with pets that have realistic photos,
 * then has many simulated phones poll the feed the way the app does.
 *
 *   node scripts/loadtest.js [pets=300] [phones=200] [seconds=20]
 *
 * Numbers are from this machine; Render Starter has ~0.5 CPU, so expect roughly a third to half of them there.
 */
"use strict";
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const zlib = require("node:zlib");

const PETS = +process.argv[2] || 300, PHONES = +process.argv[3] || 200, SECONDS = +process.argv[4] || 20;
process.env.DATA_FILE = path.join(os.tmpdir(), "tmp-load-" + Date.now() + ".json");
process.env.SEED_DEMO = "0"; process.env.BACKUPS = "0"; process.env.GEOCODE = "0";
process.env.MAIL_LOG_FILE = path.join(os.tmpdir(), "tmp-load-mail.log");
const { server, ready } = require("../server/server.js");

const agent = new http.Agent({ keepAlive: true, maxSockets: 512 });
let base;
function call(method, p, body, token, headers) {
  return new Promise((resolve, reject) => {
    const r = http.request(base + p, { method, agent, headers: Object.assign({ "Content-Type": "application/json", "Accept-Encoding": "gzip" }, token ? { Authorization: "Bearer " + token } : {}, headers || {}) }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const raw = Buffer.concat(chunks); resolve({ status: res.statusCode, wire: raw.length, headers: res.headers, body: res.headers["content-encoding"] === "gzip" ? zlib.gunzipSync(raw) : raw }); });
    });
    r.on("error", reject); r.end(body ? JSON.stringify(body) : undefined);
  });
}
const photo = () => "data:image/jpeg;base64," + require("node:crypto").randomBytes(72000).toString("base64"); // ≈ 96 KB, like a 720px JPEG
const mb = (n) => (n < 1048576 ? (n / 1024).toFixed(0) + " KB" : (n / 1048576).toFixed(1) + " MB");

(async () => {
  await ready;
  await new Promise((r) => server.listen(0, () => { base = "http://127.0.0.1:" + server.address().port; r(); }));
  const u = JSON.parse((await call("POST", "/api/auth/signup", { email: "load@example.com", password: "password123", displayName: "Load", neighborhood: "San Carlos", zip: "94070" })).body);
  for (let i = 0; i < PETS; i++) await call("POST", "/api/pets", { name: "Pet " + i, species: i % 2 ? "cat" : "dog", photos: [photo()] }, u.token);
  for (let i = 0; i < 50; i++) await call("POST", "/api/posts", { type: "lost", text: "Lost pet " + i, neighborhood: "San Carlos" }, u.token);

  const stored = Object.values(require("../server/server.js").db.pets).reduce((n, p) => n + JSON.stringify(p).length, 0);
  const first = await call("GET", "/api/pets");
  console.log(`\n${PETS} pets with photos — photo data held by the server: ${mb(stored)}, server memory (RSS): ${mb(process.memoryUsage().rss)}`);
  console.log(`Old way, every poll: whole list with photos ≈ ${mb(stored)} each time`);
  console.log(`New way, first load: ${mb(first.body.length)} (${mb(first.wire)} gzipped on the wire); then each photo once, cached for good`);
  const tag = first.headers.etag;
  const same = await call("GET", "/api/pets", null, null, { "If-None-Match": tag });
  console.log(`New way, poll when nothing changed: HTTP ${same.status}, ${same.wire} bytes`);

  // PHONES phones, each checking pets + posts + profiles every 15 s (spread out), for SECONDS seconds,
  // with someone saving a change every 5 s so the lists really do change now and then.
  const colls = ["pets", "posts", "profiles"], tags = {};
  let reqs = 0, bytes = 0, full = 0, errors = 0; const lat = [];
  const end = Date.now() + SECONDS * 1000;
  const writer = setInterval(() => call("PATCH", "/api/profiles/" + u.uid, { neighborhood: "San Carlos " + Date.now() }, u.token).catch(() => {}), 5000);
  async function phone(n) {
    await new Promise((r) => setTimeout(r, (n * 15000) / PHONES));
    while (Date.now() < end) {
      for (const c of colls) {
        const t0 = process.hrtime.bigint();
        try {
          const r = await call("GET", "/api/" + c, null, null, tags[n + c] ? { "If-None-Match": tags[n + c] } : {});
          if (r.status === 200) { full++; tags[n + c] = r.headers.etag; } else if (r.status !== 304) errors++;
          bytes += r.wire; reqs++;
        } catch (e) { errors++; }
        lat.push(Number(process.hrtime.bigint() - t0) / 1e6);
      }
      await new Promise((r) => setTimeout(r, 15000));
    }
  }
  const cpu0 = process.cpuUsage(), t0 = Date.now();
  await Promise.all(Array.from({ length: PHONES }, (_, i) => phone(i)));
  clearInterval(writer);
  const secs = (Date.now() - t0) / 1000, cpu = process.cpuUsage(cpu0);
  lat.sort((a, b) => a - b);
  const pct = (q) => lat[Math.min(lat.length - 1, Math.floor(q * lat.length))].toFixed(1);
  console.log(`\n${PHONES} phones polling for ${secs.toFixed(0)} s: ${reqs} requests (${(reqs / secs).toFixed(0)}/s), ${full} full answers, ${errors} errors`);
  console.log(`Latency: median ${pct(0.5)} ms, 95th ${pct(0.95)} ms, 99th ${pct(0.99)} ms`);
  console.log(`Server CPU used: ${(((cpu.user + cpu.system) / 1e6 / secs) * 100).toFixed(0)}% of one core (includes the simulated phones)`);
  console.log(`Data sent: ${mb(bytes)} → about ${mb((bytes / secs) * 3600)} per hour at this load`);
  console.log(`Server memory now: ${mb(process.memoryUsage().rss)}`);
  server.close(); agent.destroy(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
