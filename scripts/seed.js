#!/usr/bin/env node
// Loads the illustrated sample data into the server's JSON database.
// Usage: node scripts/seed.js [path/to/db.json]   (default data/db.json)
const fs = require("node:fs"), path = require("node:path");
const file = process.argv[2] || process.env.DATA_FILE || path.join(__dirname, "..", "data", "db.json");
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "seed.json"), "utf8"));
let db = {};
try { db = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { /* new */ }
for (const [coll, docs] of Object.entries(seed)) db[coll] = Object.assign(db[coll] || {}, docs);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(db));
console.log("Seeded", Object.entries(seed).map(([k, v]) => `${Object.keys(v).length} ${k}`).join(", "), "→", file);
