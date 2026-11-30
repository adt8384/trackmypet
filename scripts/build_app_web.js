#!/usr/bin/env node
// Copies public/ into build/www for the native app and writes its config.js.
// The iPhone app ships the web files inside the app and talks to your deployed server:
//   TMP_SERVER_URL=https://yourdomain.com npm run ios:sync
const fs = require("node:fs"), path = require("node:path");
const root = path.join(__dirname, ".."), src = path.join(root, "public"), out = path.join(root, "build", "www");
const server = (process.env.TMP_SERVER_URL || "").replace(/\/$/, "");
if (!/^https:\/\//.test(server)) { console.error("Set TMP_SERVER_URL to your deployed server, e.g. https://trackmypet.fly.dev"); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter: (f) => !/seed\.json$|config\.artifact\.js$|sw\.js$/.test(f) });
const cfg = { apiBase: server, publicUrl: server, stripePaymentLink: process.env.STRIPE_PAYMENT_LINK || "", supportEmail: process.env.SUPPORT_EMAIL || "", native: true };
fs.writeFileSync(path.join(out, "config.js"), `window.TMP_CONFIG = ${JSON.stringify(cfg)};\n`);
console.log("App web bundle →", path.relative(root, out), "API:", server);
