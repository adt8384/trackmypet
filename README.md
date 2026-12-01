# TrackMyPet

![TrackMyPet](brand/logo-horizontal.png)

A neighbourhood network for lost pets — Nextdoor-style feed, AI photo matching, printable flyers and a live-location collar tag.

**Hosted app:** https://claude.ai/artifact/UTwLneoXwNTk42kgt3ATz3 (Claude-hosted preview — share it from its Share menu; people need Contributor access to post)

## What it does

| Feature | Where |
|---|---|
| Pet profiles with up to 3 photos, breed/colour/markings, phone + e-mail with per-field privacy | My pets |
| **Report lost** → alert post to everyone in the same neighbourhood/ZIP, flyer, Lost Mode on the tag | Report lost |
| **I found a pet** → upload a photo → Claude vision compares it with every registered pet → owners of the **top 3 matches ≥ 90 %** are alerted with the photo and finder's contact | I found a pet |
| Reverse matching: a new lost report is checked against recent "found" posts | automatic |
| Printable **LOST flyer** (Letter PDF): big photo, details, reward, QR code, 8 tear-off phone strips | Pet page / lost post |
| **QR collar tags** — print-your-own sheet of 12, or the engraved ID Tag | Pet page / Live tags |
| QR scan → owner alerted instantly → finder lands on "Hi, I'm Luna!" page and can message the owner | `/t/<TAG-ID>` |
| Neighbourhood feed: lost / found / sightings / reunited / general posts, comments, "I saw this pet", "This is my pet", share link | Home |
| Live tags (Premium): live map + trail, distance from home, battery, safe-zone alerts, Lost Mode (10-s updates), tag simulator | Live tags |
| Alerts centre: photo matches, sightings, tag scans, safe-zone exits, new lost/found pets in your area; text/call/e-mail buttons | Alerts |
| Free vs Premium membership ($7.99/mo or $79/yr with tag included) | Membership |
| Installable on iPhone & Android (PWA), dark mode, phone layout with bottom tabs | everywhere |

## Repo layout

```
public/            the app (HTML/CSS/JS, no build step) — PWA manifest, icons, service worker
  js/platform.js   storage/AI/download adapter: Claude artifact runtime OR the Node server
  js/app.js        all views
  js/print.js      QR codes, flyer PDF, QR tag sheet (vendor/qrcode.js, vendor/jspdf — MIT)
server/server.js   zero-dependency Node server: REST API, Claude vision proxy, Twilio SMS, SendGrid e-mail,
                   tag ping endpoint (HMAC-signed), QR redirect, Stripe webhook
server/*.test.js   API tests (node --test)
hardware/          TAG_PLAN.md (BOM, manufacturing roadmap), firmware/ (Thingy:91 X live-tag firmware + prebuilt image), tag_simulator.js
ios/               iPhone app (Capacitor 9) — built and uploaded to TestFlight by .github/workflows/ios-testflight.yml
brand/             logo (colour, one-colour, wordmark, app icon) + 30 mm ID-tag engraving art and tag IDs
docs/              TESTFLIGHT.md (beta-testing checklist), APP_STORE.md (iPhone launch steps), PRICING.md (unit economics), DEPLOY.md (hosting, App Store/Play via Capacitor)
scripts/           sample data, Playwright end-to-end tests
```

## Run it

```bash
node server/server.js        # http://localhost:8080
# an empty database loads a San Carlos sample neighbourhood automatically
# demo login: maya.demo@example.com / trackmypet-demo   (SEED_DEMO=0 to skip)
npm test                     # API tests
```

Set `ANTHROPIC_API_KEY` for photo matching, `TWILIO_*` / `SENDGRID_API_KEY` for real texts and e-mails. See `docs/DEPLOY.md`.

## iPhone app & TestFlight

The iPhone app (camera, push alerts, location, share sheet, account deletion) lives in `ios/`. Run **Actions → iOS TestFlight** once the secrets in `docs/TESTFLIGHT.md` are set, and the build uploads itself to TestFlight.

## ID tags (first 10)

`brand/tags/engraving-sheet.pdf` has 10 tag fronts and backs at 1:1 scale for a 30 mm disc. Black is engraved; the red hairline is the blank's outline. `brand/tags/tag-ids.csv` lists each tag's ID and QR link. Register a tag in the app under **Live tags → Activate an ID tag**.
Point the QR codes at your own domain before engraving: `python3 scripts/make_brand.py https://yourdomain.com` (the tag IDs stay the same).

## Pricing in one line

The Live Tag lands at ≈ $48 (nRF9151 LTE-M + GPS, 10-year SIM included); running cost ≈ $1.10/member/month. **$79/year** with the tag included recovers the tag in year one and earns ≈ $62 per renewal year; **$7.99/month + $29 tag** pays back in ≈ 3 months. Details: `docs/PRICING.md`, `hardware/TAG_PLAN.md`.

## Known limits of this version
- The hosted Claude preview delivers alerts in-app; real SMS/e-mail need the Node server with Twilio/SendGrid keys.
- Accounts use e-mail + password; e-mail verification and password reset are still to do (DEPLOY.md §5).
- Set `DATABASE_URL` (free Neon Postgres works) or data is lost when the server restarts.
- Payments are a demo toggle until `STRIPE_PAYMENT_LINK` + webhook secret are set.
- Tag hardware is a design + simulator; the firmware outline is in TAG_PLAN.md.

MIT licence.
