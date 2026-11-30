# Deploying TrackMyPet

TrackMyPet is one front end (`public/`) that runs in two hosts:

| Host | How data is stored | Photo AI | SMS / e-mail | Who can use it |
|---|---|---|---|---|
| **Claude artifact** (the hosted preview) | Artifact database | Claude vision via the viewer's Claude account | In-app alerts only | People the artifact is shared with (Contributor access to post) |
| **Node server** (`server/server.js`) | JSON file (swap for Postgres at scale) | Anthropic API key on the server | Twilio + SendGrid | Anyone — public website + installable app |

`public/js/platform.js` picks the right adapter automatically.

## 1. Run locally

```bash
node server/server.js                 # http://localhost:8080  (Node 20+; no npm install needed)
node scripts/seed.js                  # optional: illustrated sample pets & posts
node --test server/                   # API tests
python3 scripts/e2e.py http://localhost:8080 /tmp/shots   # optional browser smoke test (Playwright)
```

## 2. Deploy (any Node host)

Render, Railway, Fly.io, a $5 VPS, or a container all work — it's one process with no dependencies.

```bash
# Fly.io example
fly launch --no-deploy        # pick a name, keep the generated fly.toml
fly volumes create data --size 1
fly secrets set PUBLIC_URL=https://trackmypet.fly.dev ANTHROPIC_API_KEY=... \
  TWILIO_ACCOUNT_SID=... TWILIO_AUTH_TOKEN=... TWILIO_FROM=+1... \
  SENDGRID_API_KEY=... MAIL_FROM=alerts@yourdomain.com TAG_SECRET=$(openssl rand -hex 32) \
  STRIPE_PAYMENT_LINK=https://buy.stripe.com/... STRIPE_WEBHOOK_SECRET=whsec_...
fly deploy
```

Mount the volume at `/app/data` (or set `DATA_FILE`). The `Dockerfile` in the repo root is ready for any container host.

| Variable | Purpose |
|---|---|
| `PUBLIC_URL` | Your site's URL — used in QR codes, flyers and SMS links |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Photo matching (`/api/ai`) |
| `TWILIO_*`, `SENDGRID_API_KEY`, `MAIL_FROM` | Real text and e-mail alerts |
| `TAG_SECRET` | HMAC key that verifies Live Tag pings |
| `STRIPE_PAYMENT_LINK`, `STRIPE_WEBHOOK_SECRET` | Premium checkout; the webhook (`/api/stripe/webhook`, event `checkout.session.completed`) switches the plan on |

## 3. iPhone & Android apps

The site is a **Progressive Web App** (manifest, icons, offline shell via `sw.js`):
- **iPhone:** Safari → Share → *Add to Home Screen*.
- **Android:** Chrome → ⋮ → *Install app*.

For App Store / Play Store listings, wrap the same `public/` folder with [Capacitor](https://capacitorjs.com):

```bash
npm i @capacitor/core @capacitor/cli @capacitor/ios @capacitor/android
npx cap init TrackMyPet app.trackmypet --web-dir public
npx cap add ios && npx cap add android
npx cap open ios        # build in Xcode
npx cap open android    # build in Android Studio
```

Point `server.url` in `capacitor.config.json` at your deployed `PUBLIC_URL`, and add `@capacitor/push-notifications` (APNs / FCM) to deliver alerts as native push in addition to SMS/e-mail.

## 4. Before a public launch

- **Accounts:** the reference server identifies users by an id stored in the browser (`X-User-Id`). Put a real auth provider in front (Clerk, Auth0, Supabase Auth, Firebase Auth) and derive the user id from the verified session.
- **Database:** move from the JSON file to Postgres (+ PostGIS for "within 2 miles" alerts) once you pass a few thousand pets.
- **Photos:** store originals in object storage (S3/R2) and keep only thumbnails in rows.
- **Matching at scale:** pre-filter candidates with image embeddings (e.g. a pet re-identification model or CLIP vectors in pgvector), then run the Claude vision comparison on the top 8 — the same two-stage flow `runFoundMatch()` uses today.
- **Abuse:** rate-limit posting and notifications; let users report posts; never show microchip numbers publicly (already hidden by the API).
