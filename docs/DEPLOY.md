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

## 2. Easiest: Render (no command line)

`render.yaml` creates an always-on **Starter** service ($7/mo) with a **1 GB disk** at `/var/data`, so data survives restarts. Check `https://YOUR-SERVICE.onrender.com/api/health`; `"persistent":true` means you're safe.

**Optional: Postgres instead of the disk file.** Use this if you want to run on Render's free instance (no disk, sleeps when idle) or want proper database backups. Set `DATABASE_URL` and TrackMyPet stores everything in Postgres. Neon's free Postgres doesn't expire.

**A. Create the database (Neon, free)**
1. Sign up at <https://neon.com> (GitHub login works) → **Create project** → name `trackmypet`, region **AWS US West (Oregon)** (same region as Render).
2. On the project dashboard click **Connect** and copy the connection string. It looks like `postgresql://neondb_owner:…@ep-…us-west-2.aws.neon.tech/neondb?sslmode=require`.

**B. Connect it on Render**
1. Render dashboard → your **trackmypet** service → **Environment** → **Add environment variable**: `DATABASE_URL` = the Neon string → **Save, rebuild and deploy**.
   (New setup instead? **New → Blueprint** → pick this repo; `render.yaml` asks for `DATABASE_URL`, `SUPPORT_EMAIL` and `ANTHROPIC_API_KEY`.)
2. When it shows **Live**, open `https://trackapet.app/api/health` and check it says `"storage":"postgres"`. (Data already in the disk file isn't copied over automatically.)
3. On first start the server loads the illustrated **San Carlos sample neighbourhood** and a demo login (`maya.demo@example.com` / `trackmypet-demo`). Set `SEED_DEMO=0` before launch to skip it, and change `DEMO_PASSWORD`, or delete the demo posts once real users arrive.

**Free vs paid:** the free web instance sleeps after 15 minutes without visitors (the next visit takes about a minute) and has no disk, so it needs `DATABASE_URL`. Starter is always on.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (Neon, Render Postgres, Supabase…) |
| `SUPPORT_EMAIL` | where admin alerts go (never shown publicly) |
| `ANTHROPIC_API_KEY` | photo matching |
| `ADMIN_EMAILS` | your e-mail (comma-separate several): shows **Review reports** to review reported posts and tester feedback. Defaults to `SUPPORT_EMAIL` |
| `SEED_DEMO` | `0` = no sample neighbourhood (also removes it if it was loaded) |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | iPhone push alerts |
| `SEED_DEMO=0`, `DEMO_PASSWORD` | control the sample data |

## 3. Other hosts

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
| `RESEND_API_KEY` (or `SENDGRID_API_KEY`), `MAIL_FROM` | E-mail alerts. Resend is free for 3,000/month; `MAIL_FROM` must be on a domain you verified there |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | Text alerts. US numbers need A2P 10DLC or toll-free verification before carriers deliver |
| `TAG_SECRET` | HMAC key that verifies Live Tag pings |
| `STRIPE_PAYMENT_LINK`, `STRIPE_WEBHOOK_SECRET` | Premium checkout; the webhook (`/api/stripe/webhook`, event `checkout.session.completed`) switches the plan on |

## 4. iPhone & Android apps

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

## 5. Before a public launch

- **Accounts:** e-mail + password accounts are built in (scrypt-hashed passwords, 90-day session tokens). Before launch add e-mail verification and "forgot password" (needs `SENDGRID_API_KEY`), and consider Sign in with Apple / Google.
- **Database:** data is kept in memory and written through to Postgres, which is fine up to a few thousand active users on one server. Beyond that, query Postgres directly (and add PostGIS for "within 2 miles" alerts).
- **Photos:** store originals in object storage (S3/R2) and keep only thumbnails in rows.
- **Matching at scale:** pre-filter candidates with image embeddings (e.g. a pet re-identification model or CLIP vectors in pgvector), then run the Claude vision comparison on the top 8 — the same two-stage flow `runFoundMatch()` uses today.
- **Abuse:** rate-limit posting and notifications; let users report posts; never show microchip numbers publicly (already hidden by the API).


## Move to Postgres (recommended before launch)

1. Render → **New → Postgres**. Same **region** as the trackmypet service. Instance type **Basic-256mb** ($6/month).
   Don't use Free: it is deleted after 30 days and has no backups.
2. When it is ready, copy its **Internal Database URL**.
3. trackmypet service → **Environment** → add `DATABASE_URL` = that URL → **Save**.
4. On the next start the server sees an empty database and **copies everything from `/var/data/db.json` into it**
   (accounts, logins, pets, posts, tags). The log says `copied N records … into Postgres`. The file stays on the disk as a backup.
5. Check `https://YOUR-SERVER/api/health` shows `"storage":"postgres"`.

Keep the disk: the server also writes a **daily JSON backup** to `/var/data/backups/` (last 7 days), and admins can
download a full backup any time from **Review reports → Download backup**.


## Alerts on phones and computers (browser push)

Nothing to set up: the server makes its push keys on first start and keeps them in the database.
People turn alerts on from the banner on the Paw Feed or **Profile & settings → Alerts on this device**.
On iPhone, web alerts only work after **Share → Add to Home Screen** (iOS 16.4+); the app explains this.
To pin your own keys instead, set `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` (`npx web-push generate-vapid-keys`).

## Safety defaults

- Phone numbers and e-mails on lost/found **posts** are private unless the poster ticks "Show my phone and e-mail";
  neighbours use **Send message** instead. Pet pages follow each pet's "Show my phone / e-mail" settings.
- Messages that mention payment, gift cards, Zelle, codes etc. are flagged with a warning to the recipient.
- Anyone can **block** a person (from a post's Report form or a message in Alerts).
- Once `MAIL_FROM` is set (your verified domain), people must confirm their e-mail before posting.
  `REQUIRE_VERIFIED=0` turns that off.
- If photo matching starts failing (key revoked, out of credit), admins get an e-mail, at most every 6 hours.

## How far one server goes

`node scripts/loadtest.js [pets] [phones] [seconds]` fills a throw-away server with pets that have real-size
photos and has simulated phones poll the way the app does. On the build machine, 1,000 pets and 2,000 phones
ran at ~270 requests/s with a 1 ms 95th-percentile response and 15% of one CPU core. Render Starter
(0.5 CPU, 512 MB) should manage roughly half that.

What keeps it cheap:
- list answers carry an ETag; an unchanged list costs an empty 304, and is cached per person until data changes;
- photos are served as `/api/photo/<hash>` links (cached by phones for a year) instead of inside the lists;
- the app checks every 15 s only while it's on screen; push notifications cover alerts in the background;
- text answers are gzipped.

The limit to watch is memory: all records (with photos) live in memory, ~0.3 MB per pet including overhead,
so plan to move photos to object storage (Cloudflare R2 / S3) or upgrade the instance past ~1,000 pets.

## Sign in with Google / Apple

The buttons appear automatically once their IDs are set on Render (Environment). Leave either unset to hide it.

**Google (free)** — console.cloud.google.com → create a project → *APIs & Services → OAuth consent screen* (External, app name TrackMyPet, support e-mail, logo optional) → *Credentials → Create credentials → OAuth client ID* → type **Web application** → Authorized JavaScript origins: `https://trackapet.app` and `https://www.trackapet.app` (no redirect URIs needed) → copy the Client ID into `GOOGLE_CLIENT_ID`.

**Apple (needs the $99/yr Apple Developer Program)** — developer.apple.com → Certificates, IDs & Profiles:
1. *Identifiers → App IDs*: an App ID (e.g. `app.trackapet`) with **Sign in with Apple** ticked.
2. *Identifiers → Services IDs*: create one (e.g. `app.trackapet.web`), tick **Sign in with Apple → Configure**: primary App ID = the one above, Domains `trackapet.app`, Return URL `https://trackapet.app/`.
3. Put the Services ID in `APPLE_CLIENT_ID`.
4. So mail reaches people who use *Hide My Email*: *Services → Sign in with Apple for Email Communication* → add `trackapet.app` and `alerts@trackapet.app`.

Accounts are matched by e-mail: someone who signed up with a password and later taps Google/Apple with the same address lands in the same account.

## Encrypting contact details (DATA_KEY)

Set `DATA_KEY` on Render to any long random text (40+ characters from a password generator). From the next start,
e-mail addresses, phone numbers and microchip numbers are stored encrypted (AES-256-GCM) in the database, the data
file and the daily backups, and account rows are keyed by a keyed hash instead of the e-mail. `/api/health` shows
`"encrypted": true`.

**Keep a copy of DATA_KEY in your password manager.** Without it nobody, including you, can read the stored e-mails
and phone numbers, so people couldn't log in. Never change it once set (there's no re-encryption tool yet).

Privacy defaults: owners' phone numbers and e-mails are hidden unless they tick "Show my phone/e-mail" on a pet, and
even then only signed-in members see them. Signed out, people can browse and report a found pet (`/api/guest-found`,
3 per hour per IP); their contact details are used only to forward owners' replies and are deleted after 90 days.
The support address (`SUPPORT_EMAIL`) is no longer published anywhere; it's only used to send you admin alerts.
