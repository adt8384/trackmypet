#!/usr/bin/env node
/*
 * Pretends to be a TrackMyPet Live Tag: signs and sends position pings the same
 * way the firmware does, and follows the interval the server replies with.
 *
 *   TAG_SECRET=... node hardware/tag_simulator.js TMP-ABCD-1234 http://localhost:8080 47.6205 -122.3493
 *
 * The tag must first be activated in the app (Live tags → Activate a tag).
 */
const crypto = require("node:crypto");
const [tagId, base = "http://localhost:8080", lat0 = "47.6205", lng0 = "-122.3493"] = process.argv.slice(2);
if (!tagId) { console.error("usage: tag_simulator.js TAG-ID [baseUrl] [lat] [lng]"); process.exit(1); }

let lat = +lat0, lng = +lng0, battery = 97, heading = Math.random() * Math.PI * 2;

async function ping() {
  heading += (Math.random() - 0.5) * 0.8;
  lat += Math.sin(heading) * 0.00025; lng += Math.cos(heading) * 0.00035; battery -= 0.05;
  const body = JSON.stringify({ lat: +lat.toFixed(6), lng: +lng.toFixed(6), battery: +battery.toFixed(1) });
  const sig = process.env.TAG_SECRET ? crypto.createHmac("sha256", process.env.TAG_SECRET).update(tagId + "." + body).digest("hex") : "";
  const r = await fetch(`${base}/api/tags/${encodeURIComponent(tagId)}/ping`, { method: "POST", headers: { "Content-Type": "application/json", "X-Tag-Signature": sig }, body });
  const j = await r.json().catch(() => ({}));
  console.log(new Date().toISOString(), r.status, body, "→ next in", j.intervalSec || 120, "s");
  setTimeout(ping, Math.min(j.intervalSec || 120, 30) * 1000); // capped at 30 s so the demo moves
}
ping();
